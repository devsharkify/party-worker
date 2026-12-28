import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UPLOAD_PART_BYTES, VIDEO_MAX_BYTES, type UploadStatus } from "@pw/shared";
import type { StorageProvider } from "../src/providers/storage.provider";
import { UploadsService } from "../src/uploads/uploads.service";
import { convertArgs, detectDemuxer, playsEverywhere, trimWindow, type VideoInfo } from "../src/uploads/video-tools";

const plain: VideoInfo = {
  durationSec: 10, width: 1080, height: 1920, videoCodec: "h264", pixelFormat: "yuv420p", audioCodec: "aac", bitrate: 3_000_000,
};

describe("choosing how to treat a video", () => {
  it("recognises phone files by their first bytes, and nothing else", () => {
    expect(detectDemuxer(Buffer.from("\0\0\0\x20ftypisom0000", "latin1"))).toBe("mov");
    expect(detectDemuxer(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("matroska");
    expect(detectDemuxer(Buffer.from("RIFF0000AVI LIST", "latin1"))).toBe("avi");
    expect(detectDemuxer(Buffer.from("#EXTM3U\n#EXTINF:1", "latin1"))).toBeNull();
    expect(detectDemuxer(Buffer.from("RIFF0000WAVEfmt ", "latin1"))).toBeNull();
    expect(detectDemuxer(Buffer.alloc(0))).toBeNull();
  });

  it("keeps ordinary clips and converts the ones some phones cannot play", () => {
    expect(playsEverywhere(plain)).toBe(true);
    expect(playsEverywhere({ ...plain, audioCodec: null })).toBe(true);
    expect(playsEverywhere({ ...plain, videoCodec: "hevc" })).toBe(false);
    expect(playsEverywhere({ ...plain, pixelFormat: "yuv420p10le" })).toBe(false);
    expect(playsEverywhere({ ...plain, width: 2160, height: 3840 })).toBe(false);
    expect(playsEverywhere({ ...plain, audioCodec: "opus" })).toBe(false);
  });

  it("copies a good clip, but re-encodes it when it is cut", () => {
    expect(convertArgs("mov", "in", "out", plain, null)).toContain("copy");
    expect(convertArgs("mov", "in", "out", plain, { start: 1, length: 3 })).toContain("libx264");
  });

  it("keeps a cut inside the clip", () => {
    expect(trimWindow(10, {})).toBeNull();
    expect(trimWindow(10, { trimStartSec: 2, trimEndSec: 99 })).toEqual({ start: 2, length: 8 });
    expect(() => trimWindow(10, { trimStartSec: 5, trimEndSec: 5.4 })).toThrow("at least 1 second");
    expect(() => trimWindow(10, { trimStartSec: 50 })).toThrow("at least 1 second");
  });
});

class MemoryStorage {
  readonly files = new Map<string, Buffer>();
  async put(key: string, body: Buffer) {
    this.files.set(key, body);
    return { key, url: this.publicUrl(key) };
  }
  publicUrl(key: string) {
    return `http://files/${key}`;
  }
}

const partsOf = (file: Buffer) =>
  Array.from({ length: Math.ceil(file.length / UPLOAD_PART_BYTES) }, (_, i) =>
    file.subarray(i * UPLOAD_PART_BYTES, (i + 1) * UPLOAD_PART_BYTES));

async function settled(uploads: UploadsService, id: string): Promise<UploadStatus> {
  for (;;) {
    const status = uploads.status("me", id);
    if (status.state !== "processing") return status;
    await new Promise((r) => setTimeout(r, 50));
  }
}

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;

describe("receiving a video", () => {
  const storage = new MemoryStorage();
  const uploads = new UploadsService(storage as unknown as StorageProvider);
  const dir = mkdtempSync(join(tmpdir(), "pw-spec-"));
  let clip = Buffer.alloc(0);

  beforeAll(async () => {
    if (!hasFfmpeg) return;
    const path = join(dir, "clip.mov");
    // MPEG-4 part 2 with MP3: a clip that has to be converted.
    spawnSync("ffmpeg", [
      "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=320x568:rate=15", "-f", "lavfi", "-i", "sine", "-t", "4",
      "-c:v", "mpeg4", "-c:a", "libmp3lame", "-metadata", "location=+17.3850+078.4867/", path,
    ]);
    clip = readFileSync(path);
  });
  afterAll(() => {
    uploads.onModuleDestroy();
    rmSync(dir, { recursive: true, force: true });
  });

  const send = async (file: Buffer, options = {}) => {
    const { id } = await uploads.start("me", file.length);
    for (const [i, part] of partsOf(file).entries()) await uploads.putPart("me", id, i, part);
    uploads.finish("me", id, options);
    return settled(uploads, id);
  };

  it("takes parts in any order, twice, and lists what is missing", async () => {
    const file = Buffer.alloc(UPLOAD_PART_BYTES * 2 + 7, 1);
    const [a, b, c] = partsOf(file);
    const { id, missing } = await uploads.start("me", file.length);
    expect(missing).toEqual([0, 1, 2]);
    await uploads.putPart("me", id, 2, c!);
    await uploads.putPart("me", id, 0, a!);
    expect((await uploads.putPart("me", id, 0, a!)).missing).toEqual([1]);
    expect(() => uploads.finish("me", id, {})).toThrow("missing");
    await expect(uploads.putPart("me", id, 1, b!.subarray(5))).rejects.toThrow("incomplete");
    await expect(uploads.putPart("me", id, 3, c!)).rejects.toThrow("Unknown part");
    await uploads.cancel("me", id);
    expect(() => uploads.status("me", id)).toThrow("not found");
  });

  it("hides an upload from everyone else", async () => {
    const { id } = await uploads.start("me", 100);
    expect(() => uploads.status("someone", id)).toThrow("not found");
    await expect(uploads.putPart("someone", id, 0, Buffer.alloc(100))).rejects.toThrow("not found");
    await expect(uploads.cancel("someone", id)).rejects.toThrow("not found");
    await uploads.cancel("me", id);
  });

  it("does not let many starts at once get past the limits", async () => {
    const size = 500 * 1024 * 1024;
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => uploads.start(`crowd${i}`, size)));
    const started = results.flatMap((r, i) => (r.status === "fulfilled" ? [{ user: `crowd${i}`, id: r.value.id }] : []));
    expect(started.length).toBeLessThanOrEqual(12);
    await Promise.all(started.map(({ user, id }) => uploads.cancel(user, id)));
  });

  it("refuses a file over the limit", async () => {
    await expect(uploads.start("me", VIDEO_MAX_BYTES + 1)).rejects.toThrow("too big");
  });

  it("refuses a playlist dressed up as a video", async () => {
    const status = await send(Buffer.from("#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n"));
    expect(status).toMatchObject({ state: "failed", error: expect.stringContaining("not a video") });
    expect(storage.files.size).toBe(0);
  });

  it.skipIf(!hasFfmpeg)("cuts, converts and makes a cover, without the phone's location", async () => {
    const status = await send(clip, { trimStartSec: 1, trimEndSec: 3, coverSec: 2 });
    expect(status).toMatchObject({ state: "ready", result: { durationSec: 2, width: 320, height: 568, hasSound: true } });
    const video = storage.files.get(status.result!.key)!;
    expect(video.includes("+17.3850")).toBe(false);
    expect(video.includes("avc1")).toBe(true);
    expect(storage.files.get(status.result!.thumbnailKey)!.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  }, 30_000);

  it.skipIf(!hasFfmpeg)("says so when a video is broken, and keeps working afterwards", async () => {
    const broken = await send(clip.subarray(0, 20_000));
    expect(broken).toMatchObject({ state: "failed", error: expect.stringContaining("could not be read") });
    expect((await send(clip)).state).toBe("ready");
  }, 30_000);
});

describe("limits", () => {
  it("lowers the quality of long clips so they can still be published", () => {
    const rate = (length: number) => {
      const args = convertArgs("mov", "in", "out", { ...plain, durationSec: 700 }, { start: 0, length });
      return parseInt(args[args.indexOf("-maxrate") + 1]!, 10);
    };
    expect(rate(60)).toBe(6000);
    expect(((rate(600) + 128) * 1000 * 600) / 8).toBeLessThan(200 * 1024 * 1024);
  });
});
