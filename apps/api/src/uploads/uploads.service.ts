import { mkdir, open, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import type { UploadStatus, UploadedVideo } from "@pw/shared";
import { UPLOAD_PART_BYTES, VIDEO_MAX_BYTES, VIDEO_MAX_SECONDS } from "@pw/shared";
import { newId } from "../auth/crypto.util";
import { STORAGE_PROVIDER, type StorageProvider } from "../providers/storage.provider";
import {
  convertArgs,
  convertVideo,
  detectDemuxer,
  grabCover,
  probeVideo,
  trimWindow,
  type VideoEdit,
} from "./video-tools";

export interface FinishOptions extends VideoEdit {
  personal?: boolean;
  coverSec?: number;
}

interface Upload {
  readonly id: string;
  readonly userId: string;
  readonly size: number;
  readonly dir: string;
  readonly received: Set<number>;
  state: UploadStatus["state"];
  progress: number;
  touchedAt: number;
  result: UploadedVideo | null;
  error: string | null;
  abort: AbortController;
}

const ROOT = join(tmpdir(), "pw-uploads");
const MAX_OPEN_PER_USER = 3;
const MAX_TOTAL_BYTES = 6 * 1024 * 1024 * 1024;
const IDLE_LIMIT_MS = 2 * 3600_000;
const SWEEP_EVERY_MS = 10 * 60_000;
const HEAD_BYTES = 16;
const DEFAULT_COVER_SEC = 1;

/**
 * Videos arrive in small numbered parts, so a dropped connection only repeats one
 * part. Progress lives in memory: the live setup is one API process. After a
 * restart the app gets a 404 and starts that upload again by itself.
 */
@Injectable()
export class UploadsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("Uploads");
  private readonly uploads = new Map<string, Upload>();
  /** Conversions run one at a time; each is heavy on the processor. */
  private queue: Promise<void> = Promise.resolve();
  private sweeper?: NodeJS.Timeout;

  constructor(@Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider) {}

  async onModuleInit() {
    // Whatever a previous run left behind can no longer be finished.
    await rm(ROOT, { recursive: true, force: true }).catch((e: Error) => this.log.warn(e.message));
    this.sweeper = setInterval(() => void this.sweep(), SWEEP_EVERY_MS);
    this.sweeper.unref();
  }

  onModuleDestroy() {
    clearInterval(this.sweeper);
    for (const upload of this.uploads.values()) upload.abort.abort();
  }

  async start(userId: string, size: number): Promise<UploadStatus> {
    if (size > VIDEO_MAX_BYTES) {
      throw new BadRequestException(`The video is too big. The limit is ${VIDEO_MAX_BYTES / 1024 / 1024} MB.`);
    }
    const id = newId();
    const dir = join(ROOT, id);
    const upload: Upload = {
      id, userId, size, dir,
      received: new Set(),
      state: "receiving",
      progress: 0,
      touchedAt: Date.now(),
      result: null,
      error: null,
      abort: new AbortController(),
    };
    // No await between checking for room and taking it, or many starts at once would all fit.
    const replaced = this.makeRoom(userId, size);
    this.uploads.set(id, upload);
    try {
      if (replaced) await this.drop(replaced);
      await mkdir(dir, { recursive: true });
      const file = await open(join(dir, "source"), "w");
      await file.close();
    } catch (error) {
      await this.drop(upload);
      throw error;
    }
    return this.toStatus(upload);
  }

  async putPart(userId: string, id: string, part: number, data: Buffer): Promise<UploadStatus> {
    const upload = this.find(userId, id);
    if (upload.state !== "receiving") throw new BadRequestException("This upload is already complete.");
    const parts = this.partCount(upload);
    if (!Number.isInteger(part) || part < 0 || part >= parts) throw new BadRequestException("Unknown part.");
    const expected = part === parts - 1 ? upload.size - part * UPLOAD_PART_BYTES : UPLOAD_PART_BYTES;
    if (data.byteLength !== expected) throw new BadRequestException("This part is incomplete. Please send it again.");
    const file = await open(join(upload.dir, "source"), "r+");
    try {
      await file.write(data, 0, data.byteLength, part * UPLOAD_PART_BYTES);
    } finally {
      await file.close();
    }
    upload.received.add(part);
    upload.touchedAt = Date.now();
    return this.toStatus(upload);
  }

  /** All parts are here: check, convert and store in the background. Poll `status` for the result. */
  finish(userId: string, id: string, options: FinishOptions): UploadStatus {
    const upload = this.find(userId, id);
    // A retried request must not start a second conversion.
    if (upload.state !== "receiving") return this.toStatus(upload);
    if (upload.received.size !== this.partCount(upload)) {
      throw new BadRequestException("Some parts of the video are still missing.");
    }
    upload.state = "processing";
    upload.touchedAt = Date.now();
    this.queue = this.queue.then(() => this.process(upload, options));
    return this.toStatus(upload);
  }

  status(userId: string, id: string): UploadStatus {
    const upload = this.find(userId, id);
    upload.touchedAt = Date.now();
    return this.toStatus(upload);
  }

  async cancel(userId: string, id: string): Promise<{ cancelled: true }> {
    await this.drop(this.find(userId, id));
    return { cancelled: true };
  }

  private async process(upload: Upload, options: FinishOptions): Promise<void> {
    if (upload.abort.signal.aborted) return;
    try {
      upload.result = await this.convertAndStore(upload, options);
      upload.progress = 1;
      upload.state = "ready";
    } catch (error) {
      if (upload.abort.signal.aborted) return;
      upload.state = "failed";
      const isUserError = error instanceof HttpException;
      upload.error = isUserError ? error.message : "This video could not be read. Please try another one.";
      if (!isUserError) this.log.error(`Upload ${upload.id}: ${(error as Error).message}`);
    } finally {
      upload.touchedAt = Date.now();
      await rm(upload.dir, { recursive: true, force: true }).catch((e: Error) => this.log.warn(e.message));
    }
  }

  private async convertAndStore(upload: Upload, options: FinishOptions): Promise<UploadedVideo> {
    const source = join(upload.dir, "source");
    const output = join(upload.dir, "video.mp4");
    const cover = join(upload.dir, "cover.jpg");
    const demuxer = detectDemuxer(await this.head(source));
    if (!demuxer) throw new BadRequestException("This is not a video file we can read. Please choose an MP4 or MOV video.");
    const info = await probeVideo(demuxer, source);
    if (!info.durationSec) throw new BadRequestException("This video is empty. Please choose another one.");
    const trim = trimWindow(info.durationSec, options);
    const length = trim?.length ?? info.durationSec;
    if (length > VIDEO_MAX_SECONDS) {
      throw new BadRequestException(`The video is too long. Please cut it to ${VIDEO_MAX_SECONDS / 60} minutes or less.`);
    }
    await convertVideo(
      convertArgs(demuxer, source, output, info, trim),
      length,
      (fraction) => (upload.progress = fraction),
      upload.abort.signal,
    );
    const wantedCover = (options.coverSec ?? (trim?.start ?? 0) + DEFAULT_COVER_SEC) - (trim?.start ?? 0);
    await grabCover(output, cover, Math.min(Math.max(0, wantedCover), Math.max(0, length - 0.2)));
    const finished = await probeVideo("mov", output);

    const name = `${options.personal ? `renders/${upload.userId}` : "creatives"}/${newId()}`;
    const video = await this.store(`${name}.mp4`, output, "video/mp4");
    const thumbnail = await this.store(`${name}.jpg`, cover, "image/jpeg");
    return {
      key: video.key,
      url: video.url,
      thumbnailKey: thumbnail.key,
      thumbnailUrl: thumbnail.url,
      durationSec: Math.max(1, Math.round(finished.durationSec)),
      width: finished.width,
      height: finished.height,
      sizeBytes: (await stat(output)).size,
      hasSound: finished.audioCodec !== null,
    };
  }

  private async store(key: string, path: string, contentType: string) {
    if (this.storage.putFile) return this.storage.putFile(key, path, contentType);
    return this.storage.put(key, await readFile(path), contentType);
  }

  private async head(path: string): Promise<Buffer> {
    const file = await open(path, "r");
    try {
      const { buffer } = await file.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0);
      return buffer;
    } finally {
      await file.close();
    }
  }

  /** Throws when there is no room. Returns an older upload of this user that must make way. */
  private makeRoom(userId: string, size: number): Upload | undefined {
    const open = [...this.uploads.values()].filter((u) => u.state === "receiving" || u.state === "processing");
    const mine = open.filter((u) => u.userId === userId);
    let replaced: Upload | undefined;
    if (mine.length >= MAX_OPEN_PER_USER) {
      replaced = mine.filter((u) => u.state === "receiving").sort((a, b) => a.touchedAt - b.touchedAt)[0];
      if (!replaced) throw new HttpException("Your other videos are still being prepared. Please wait.", HttpStatus.TOO_MANY_REQUESTS);
    }
    if (open.reduce((sum, u) => (u === replaced ? sum : sum + u.size), 0) + size > MAX_TOTAL_BYTES) {
      throw new HttpException("Many videos are being sent right now. Please try again in a few minutes.", HttpStatus.SERVICE_UNAVAILABLE);
    }
    if (replaced) this.uploads.delete(replaced.id);
    return replaced;
  }

  private async sweep() {
    const limit = Date.now() - IDLE_LIMIT_MS;
    for (const upload of [...this.uploads.values()]) {
      if (upload.touchedAt < limit && upload.state !== "processing") await this.drop(upload);
    }
  }

  private async drop(upload: Upload) {
    upload.abort.abort();
    this.uploads.delete(upload.id);
    await rm(upload.dir, { recursive: true, force: true }).catch((e: Error) => this.log.warn(e.message));
  }

  private find(userId: string, id: string): Upload {
    const upload = this.uploads.get(id);
    if (!upload || upload.userId !== userId) throw new NotFoundException("Upload not found. Please start again.");
    return upload;
  }

  private partCount(upload: Upload): number {
    return Math.ceil(upload.size / UPLOAD_PART_BYTES);
  }

  private toStatus(upload: Upload): UploadStatus {
    const parts = this.partCount(upload);
    return {
      id: upload.id,
      state: upload.state,
      parts,
      partBytes: UPLOAD_PART_BYTES,
      missing: upload.state === "receiving"
        ? Array.from({ length: parts }, (_, i) => i).filter((i) => !upload.received.has(i))
        : [],
      progress: upload.progress,
      result: upload.result,
      error: upload.error,
    };
  }
}
