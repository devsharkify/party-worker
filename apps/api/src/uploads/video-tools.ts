import { spawn } from "node:child_process";
import { BadRequestException } from "@nestjs/common";

export interface VideoInfo {
  durationSec: number;
  width: number;
  height: number;
  videoCodec: string;
  pixelFormat: string;
  /** null when the clip has no sound. */
  audioCodec: string | null;
  bitrate: number;
}

export interface VideoEdit {
  trimStartSec?: number;
  trimEndSec?: number;
}

/** ffmpeg input format, chosen from the first bytes so a playlist can never be opened as a "video". */
export type Demuxer = "mov" | "matroska" | "avi";

const PROBE_TIMEOUT_MS = 30_000;
const CONVERT_TIMEOUT_MS = 15 * 60_000;
const COVER_WIDTH = 720;
/** Phones and WhatsApp play this size everywhere; anything larger only costs mobile data. */
const MAX_LONG_SIDE = 1920;
const MAX_SHORT_SIDE = 1088;
const MAX_COPY_BITRATE = 8_000_000;

/** Two threads: other sites share this server, so a conversion must not take every core. */
const THREADS = "2";

export function detectDemuxer(head: Buffer): Demuxer | null {
  const box = head.subarray(4, 8).toString("latin1");
  if (["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(box)) return "mov";
  if (head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "matroska";
  const isRiff = head.subarray(0, 4).toString("latin1") === "RIFF";
  if (isRiff && head.subarray(8, 12).toString("latin1") === "AVI ") return "avi";
  return null;
}

/** True when the clip already plays on every phone, so it can be kept as it is. */
export function playsEverywhere(info: VideoInfo): boolean {
  const longSide = Math.max(info.width, info.height);
  const shortSide = Math.min(info.width, info.height);
  return (
    info.videoCodec === "h264" &&
    info.pixelFormat === "yuv420p" &&
    (info.audioCodec === null || info.audioCodec === "aac") &&
    longSide <= MAX_LONG_SIDE &&
    shortSide <= MAX_SHORT_SIDE &&
    info.bitrate <= MAX_COPY_BITRATE
  );
}

/** Keep the requested part inside the clip. Null when nothing needs cutting. */
export function trimWindow(durationSec: number, edit: VideoEdit): { start: number; length: number } | null {
  const start = Math.min(Math.max(0, edit.trimStartSec ?? 0), durationSec);
  const end = Math.min(edit.trimEndSec ?? durationSec, durationSec);
  if (end - start < 1) throw new BadRequestException("The video must be at least 1 second long.");
  if (start < 0.1 && durationSec - end < 0.1) return null;
  return { start, length: end - start };
}

const inputArgs = (demuxer: Demuxer, path: string) => ["-protocol_whitelist", "file", "-f", demuxer, "-i", path];

/** YouTube and Instagram publishing takes files up to 200 MB; stay a little under it. */
const TARGET_MAX_BITS = 185 * 1024 * 1024 * 8;
const TOP_KBPS = 6000;
const AUDIO_KBPS = 128;

/** The highest picture quality at which a clip of this length still fits. */
const maxVideoKbps = (seconds: number) =>
  Math.min(TOP_KBPS, Math.floor(TARGET_MAX_BITS / Math.max(1, seconds) / 1000) - AUDIO_KBPS);

export function convertArgs(
  demuxer: Demuxer,
  input: string,
  output: string,
  info: VideoInfo,
  trim: { start: number; length: number } | null,
): string[] {
  const source = [
    ...(trim ? ["-ss", trim.start.toFixed(3)] : []),
    ...inputArgs(demuxer, input),
    ...(trim ? ["-t", trim.length.toFixed(3)] : []),
    "-map", "0:v:0",
    "-map", "0:a:0?",
    // Phones write the GPS position and the owner's name into the file.
    "-map_metadata", "-1",
    "-movflags", "+faststart",
  ];
  // A cut has to be re-encoded, or it would start at the nearest key frame instead of where the user asked.
  const kbps = maxVideoKbps(trim?.length ?? info.durationSec);
  const isSmallEnough = kbps === TOP_KBPS;
  if (!trim && isSmallEnough && playsEverywhere(info)) return [...source, "-c", "copy", "-f", "mp4", output];
  const box = `scale=w='if(gte(iw,ih),${MAX_LONG_SIDE},${MAX_SHORT_SIDE - 8})':h='if(gte(iw,ih),${MAX_SHORT_SIDE - 8},${MAX_LONG_SIDE})'`;
  return [
    ...source,
    "-vf", `${box}:force_original_aspect_ratio=decrease:force_divisible_by=2,scale=w='min(iw,${Math.max(2, info.width - (info.width % 2))})':h=-2,format=yuv420p`,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-maxrate", `${kbps}k`, "-bufsize", `${kbps * 2}k`,
    "-fpsmax", "30",
    "-c:a", "aac", "-b:a", `${AUDIO_KBPS}k`, "-ac", "2",
    "-threads", THREADS,
    "-f", "mp4", output,
  ];
}

/** Lays a worker's design (pictures, kept for the whole clip) over the clip. The filter's output is [outv]. */
export function designArgs(
  demuxer: Demuxer,
  input: string,
  pictures: string[],
  filter: string,
  output: string,
  durationSec: number,
): string[] {
  const kbps = maxVideoKbps(durationSec);
  return [
    ...inputArgs(demuxer, input),
    ...pictures.flatMap((path) => ["-loop", "1", "-f", "image2", "-i", path]),
    "-filter_complex", filter,
    "-map", "[outv]",
    "-map", "0:a:0?",
    "-map_metadata", "-1",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-maxrate", `${kbps}k`, "-bufsize", `${kbps * 2}k`,
    "-pix_fmt", "yuv420p", "-fpsmax", "30",
    "-c:a", "aac", "-b:a", `${AUDIO_KBPS}k`, "-ac", "2",
    "-t", durationSec.toFixed(3),
    "-threads", THREADS, "-filter_complex_threads", THREADS,
    "-movflags", "+faststart",
    "-f", "mp4", output,
  ];
}

interface RunOptions {
  timeoutMs: number;
  signal?: AbortSignal;
  onLine?: (line: string) => void;
}

function run(command: "ffmpeg" | "ffprobe", args: string[], options: RunOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], signal: options.signal });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), options.timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      if (options.onLine) chunk.split("\n").forEach(options.onLine);
      else stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-2000);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`${command} stopped with code ${code}: ${stderr}`));
    });
  });
}

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  pix_fmt?: string;
  width?: number;
  height?: number;
  side_data_list?: { rotation?: number }[];
}

export async function probeVideo(demuxer: Demuxer, path: string): Promise<VideoInfo> {
  const raw = await run(
    "ffprobe",
    ["-v", "error", ...inputArgs(demuxer, path), "-show_streams", "-show_format", "-of", "json"],
    { timeoutMs: PROBE_TIMEOUT_MS },
  );
  const parsed = JSON.parse(raw) as {
    streams?: ProbeStream[];
    format?: { duration?: string; bit_rate?: string };
  };
  const video = parsed.streams?.find((s) => s.codec_type === "video");
  const audio = parsed.streams?.find((s) => s.codec_type === "audio");
  if (!video?.width || !video.height) throw new BadRequestException("This file has no picture in it.");
  const sideways = Math.abs(video.side_data_list?.find((d) => d.rotation)?.rotation ?? 0) % 180 === 90;
  return {
    durationSec: Number(parsed.format?.duration) || (await measureDuration(demuxer, path)),
    width: sideways ? video.height : video.width,
    height: sideways ? video.width : video.height,
    videoCodec: video.codec_name ?? "unknown",
    pixelFormat: video.pix_fmt ?? "unknown",
    audioCodec: audio?.codec_name ?? null,
    bitrate: Number(parsed.format?.bit_rate) || 0,
  };
}

/** Browser recordings (webm) carry no length, so read through the file once to find it. */
async function measureDuration(demuxer: Demuxer, path: string): Promise<number> {
  let seconds = 0;
  await run(
    "ffmpeg",
    ["-v", "error", ...inputArgs(demuxer, path), "-map", "0:v:0", "-c", "copy", "-f", "null", "-progress", "pipe:1", "-"],
    { timeoutMs: PROBE_TIMEOUT_MS, onLine: (line) => (seconds = progressSeconds(line) ?? seconds) },
  );
  return seconds;
}

export function progressSeconds(line: string): number | null {
  const match = /^out_time_us=(\d+)/.exec(line);
  return match ? Number(match[1]) / 1_000_000 : null;
}

export async function convertVideo(
  args: string[],
  lengthSec: number,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  await run("ffmpeg", ["-y", "-v", "error", "-nostats", "-progress", "pipe:1", ...args], {
    timeoutMs: CONVERT_TIMEOUT_MS,
    signal,
    onLine: (line) => {
      const done = progressSeconds(line);
      if (done !== null) onProgress(Math.min(1, done / Math.max(1, lengthSec)));
    },
  });
}

/** One still picture from the finished clip, for the feed. */
export async function grabCover(video: string, output: string, atSec: number): Promise<void> {
  await run(
    "ffmpeg",
    [
      "-y", "-v", "error",
      "-ss", atSec.toFixed(3),
      ...inputArgs("mov", video),
      "-frames:v", "1",
      "-vf", `scale='min(${COVER_WIDTH},iw)':-2`,
      "-q:v", "4", "-f", "image2", output,
    ],
    { timeoutMs: PROBE_TIMEOUT_MS },
  );
}
