import { createWriteStream } from "node:fs";
import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { imageSize } from "image-size";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import {
  drawPoster, POSTER_SIZES, resizeTemplate, videoDesignFilter, videoFrame,
  type PosterContext, type PosterPerson, type PosterPicture, type PosterPictures, type TemplateShape,
} from "@pw/shared";
import { assetPath } from "../common/asset-path";
import { convertVideo, designArgs, detectDemuxer, probeVideo } from "../uploads/video-tools";

const FONT = "Anek Telugu";
const BOLD_FONT = "Anek Telugu Bold";
const FETCH_TIMEOUT_MS = 120_000;
const MAX_PICTURE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
/** A small file can unpack to gigabytes, so the size is read before the picture is. */
const MAX_PICTURE_PIXELS = 40_000_000;
const MAX_VIDEO_SIDE = 4096;
/** Instagram refuses feed pictures taller than this. */
const TALLEST_FEED_PICTURE = 5 / 4;
const JPEG_QUALITY = 90;

export interface WorkerMediaInput {
  template: TemplateShape;
  person: PosterPerson;
  /** Addresses in our own storage; null when there is none. */
  photoUrl: string | null;
  leaderPhotoUrl: string | null;
  sourceUrl: string;
}

let hasFonts = false;
function loadFonts() {
  if (hasFonts) return;
  // Under one name, the last file would be used for every weight.
  GlobalFonts.registerFromPath(assetPath("fonts/AnekTelugu-Medium.ttf"), FONT);
  GlobalFonts.registerFromPath(assetPath("fonts/AnekTelugu-ExtraBold.ttf"), BOLD_FONT);
  hasFonts = true;
}

async function fetchFile(url: string): Promise<Response> {
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok || !res.body) throw new Error(`The file could not be read (${res.status}).`);
  return res;
}

function limit(maxBytes: number): Transform {
  let size = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      done(size > maxBytes ? new Error("The file is too large.") : null, chunk);
    },
  });
}

async function toPicture(source: Buffer | string): Promise<PosterPicture> {
  const image = await loadImage(source);
  return { source: image, width: image.width, height: image.height };
}

async function fetchPicture(url: string): Promise<PosterPicture> {
  const res = await fetchFile(url);
  const chunks: Buffer[] = [];
  await pipeline(Readable.fromWeb(res.body as ReadableStream), limit(MAX_PICTURE_BYTES), async (parts) => {
    for await (const part of parts) chunks.push(part as Buffer);
  });
  const file = Buffer.concat(chunks);
  const { width, height } = imageSize(file);
  if (width * height > MAX_PICTURE_PIXELS) throw new Error("The picture is too large.");
  return toPicture(file);
}

/** A missing or broken worker photo must not stop the post, the same as in the app. */
const orNull = (picture: Promise<PosterPicture>) => picture.catch(() => null);

async function loadPictures({ template, photoUrl, leaderPhotoUrl }: WorkerMediaInput): Promise<PosterPictures> {
  const has = (kind: string) => template.zones.some((zone) => zone.kind === kind);
  const own = template.zones.filter((zone) => zone.kind === "image" && zone.imageUrl);
  const [photo, leader, logo, images] = await Promise.all([
    photoUrl && has("photo") ? orNull(fetchPicture(photoUrl)) : null,
    has("leader") ? (leaderPhotoUrl ? fetchPicture(leaderPhotoUrl) : toPicture(assetPath("images/party-leader.webp"))) : null,
    has("logo") || has("leader") ? toPicture(assetPath("images/trs-logo-square.png")) : null,
    Promise.all(own.map(async (zone) => [zone.id, await fetchPicture(zone.imageUrl!)] as const)),
  ]);
  return { photo, leader, logo, images: Object.fromEntries(images) };
}

function draw(input: WorkerMediaInput, pictures: PosterPictures, transparent: boolean) {
  loadFonts();
  const canvas = createCanvas(input.template.canvasWidth, input.template.canvasHeight);
  drawPoster(canvas.getContext("2d") as unknown as PosterContext, input.template, input.person, pictures, {
    fontFamily: `"${FONT}"`,
    boldFontFamily: `"${BOLD_FONT}"`,
    transparent,
  });
  return canvas;
}

/** HQ's picture in the worker's own banner, as a JPEG that Instagram accepts. */
export async function makeWorkerPicture(input: WorkerMediaInput): Promise<Buffer> {
  const { canvasWidth, canvasHeight } = input.template;
  const isTooTall = canvasHeight / canvasWidth > TALLEST_FEED_PICTURE;
  const template = isTooTall ? resizeTemplate(input.template, POSTER_SIZES.find((s) => s.id === "post")!) : input.template;
  const [pictures, background] = await Promise.all([loadPictures(input), fetchPicture(input.sourceUrl)]);
  return draw({ ...input, template }, { ...pictures, background }, false).encode("jpeg", JPEG_QUALITY);
}

/** A filled picture in the shape of the design's window: it cuts the clip to that shape. */
function windowShape(template: TemplateShape): Buffer | null {
  const { window } = videoFrame(template);
  if (!window) return null;
  const canvas = createCanvas(window.w, window.h);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.roundRect(0, 0, window.w, window.h, Math.min(window.radius, window.w / 2, window.h / 2));
  ctx.fill();
  return canvas.toBuffer("image/png");
}

/** HQ's video in the worker's own banner. */
export async function makeWorkerVideo(input: WorkerMediaInput): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "autopublish-"));
  const at = (name: string) => join(dir, name);
  try {
    const [pictures, source] = await Promise.all([loadPictures(input), fetchFile(input.sourceUrl)]);
    await pipeline(Readable.fromWeb(source.body as ReadableStream), limit(MAX_VIDEO_BYTES), createWriteStream(at("in")));
    const demuxer = detectDemuxer(await readHead(at("in")));
    if (!demuxer) throw new Error("This video type is not supported.");
    const shape = windowShape(input.template);
    await writeFile(at("design.png"), draw(input, pictures, true).toBuffer("image/png"));
    if (shape) await writeFile(at("shape.png"), shape);
    const { durationSec, width, height } = await probeVideo(demuxer, at("in"));
    if (Math.max(width, height) > MAX_VIDEO_SIDE) throw new Error("The video is larger than 4K.");
    const pictureFiles = [at("design.png"), ...(shape ? [at("shape.png")] : [])];
    await convertVideo(
      designArgs(demuxer, at("in"), pictureFiles, videoDesignFilter(input.template), at("out.mp4"), durationSec),
      durationSec,
      () => undefined,
    );
    return await readFile(at("out.mp4"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function readHead(path: string): Promise<Buffer> {
  const file = await open(path);
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(16), 0, 16, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}
