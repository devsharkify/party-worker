import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { BadRequestException } from "@nestjs/common";

const run = promisify(execFile);

// Worker banner is a 1080-wide strip; videos/creatives are authored at 1080 wide.
const TARGET_W = 1080;
// Cap the encode so a runaway/huge clip can't pin the box. ponytail: synchronous
// encode with a hard ceiling; move to the BullMQ "jobs" queue if long clips time out.
const FFMPEG_TIMEOUT_MS = 180_000;

/** ffmpeg picks a format from file CONTENT, so a "png" holding a playlist could read other files. */
export function isPlainMedia(video: Buffer, banner: Buffer): boolean {
  const isPng = banner.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const isJpeg = banner[0] === 0xff && banner[1] === 0xd8;
  const isWebp = banner.subarray(8, 12).toString("latin1") === "WEBP";
  const isMp4 = video.subarray(4, 8).toString("latin1") === "ftyp";
  const isWebm = video.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  return (isPng || isJpeg || isWebp) && (isMp4 || isWebm);
}

/**
 * Overlay a pre-rendered banner PNG onto the bottom of a video and return the
 * re-encoded MP4. The banner is rendered on-device (real fonts/photo/Telugu),
 * so the server only does the one thing native RN can't: re-encode the video.
 */
export async function overlayBannerOnVideo(videoBuf: Buffer, bannerPng: Buffer): Promise<Buffer> {
  if (!isPlainMedia(videoBuf, bannerPng)) {
    throw new BadRequestException("The video or banner file is not in a supported format.");
  }
  const dir = await mkdtemp(join(tmpdir(), "vidbanner-"));
  const inVideo = join(dir, "in.mp4");
  const inBanner = join(dir, "banner.png");
  const out = join(dir, "out.mp4");
  try {
    await writeFile(inVideo, videoBuf);
    await writeFile(inBanner, bannerPng);
    await run(
      "ffmpeg",
      [
        "-y",
        "-i", inVideo,
        "-i", inBanner,
        // Normalise both to 1080 wide, pin the banner over the bottom of the frame.
        "-filter_complex",
        `[0:v]scale=${TARGET_W}:-2[v];[1:v]scale=${TARGET_W}:-2[b];[v][b]overlay=0:main_h-overlay_h[outv]`,
        "-map", "[outv]",
        "-map", "0:a?", // optional audio — clips without an audio track still encode
        // webm audio (opus) cannot be copied into every MP4 player; AAC plays everywhere.
        "-c:a", "aac",
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-crf", "23",
        "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        out,
      ],
      { timeout: FFMPEG_TIMEOUT_MS, maxBuffer: 1 << 24 },
    );
    return await readFile(out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
