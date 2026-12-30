import { z } from "zod";

/** Videos are sent in parts of this size, so a weak signal only repeats one part. */
export const UPLOAD_PART_BYTES = 2 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 500 * 1024 * 1024;
export const VIDEO_MAX_SECONDS = 10 * 60;

export const startUploadSchema = z.object({ size: z.number().int().positive() });
export type StartUploadDto = z.infer<typeof startUploadSchema>;

export const finishUploadSchema = z.object({
  trimStartSec: z.number().min(0).optional(),
  trimEndSec: z.number().positive().optional(),
  /** Moment of the original clip to use as the cover picture. */
  coverSec: z.number().min(0).optional(),
  /** A video with the member's own banner. It is removed with their account. */
  personal: z.boolean().optional(),
});
export type FinishUploadDto = z.infer<typeof finishUploadSchema>;

export interface UploadedVideo {
  key: string;
  url: string;
  thumbnailKey: string;
  thumbnailUrl: string;
  durationSec: number;
  width: number;
  height: number;
  sizeBytes: number;
  hasSound: boolean;
}

export interface UploadStatus {
  id: string;
  state: "receiving" | "processing" | "ready" | "failed";
  parts: number;
  partBytes: number;
  /** Part numbers the server still needs. */
  missing: number[];
  /** Conversion progress, 0 to 1. */
  progress: number;
  result: UploadedVideo | null;
  error: string | null;
}

export type ApiCall = <T>(path: string, opts?: RequestInit) => Promise<T>;

export interface UploadStep {
  stage: "sending" | "preparing";
  /** 0 to 1 within this stage. */
  progress: number;
  /** True while waiting for the connection to come back. */
  waiting: boolean;
}

export interface UploadVideoInput {
  api: ApiCall;
  size: number;
  /** Bytes [start, end) of the file. */
  readPart: (start: number, end: number) => Promise<NonNullable<RequestInit["body"]>>;
  edit?: FinishUploadDto;
  onStep?: (step: UploadStep) => void;
  signal?: AbortSignal;
}

const PARALLEL_PARTS = 3;
const RETRY_WAITS_MS = [1000, 2000, 4000, 8000, 15000, 30000, 30000, 30000];
const POLL_MS = 1200;

/** Waits, but ends at once when the user cancels. */
const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done);
  });

function assertActive(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error("Upload cancelled.");
}

/** 4xx answers will not change by asking again; a lost connection or a 5xx may. */
function isPermanent(error: unknown): boolean {
  const status = (error as { status?: number }).status;
  return status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

async function withRetry<T>(job: () => Promise<T>, onWaiting: (waiting: boolean) => void, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    assertActive(signal);
    try {
      const result = await job();
      onWaiting(false);
      return result;
    } catch (error) {
      const wait = RETRY_WAITS_MS[attempt];
      if (wait === undefined || isPermanent(error)) throw error;
      onWaiting(true);
      await pause(wait, signal);
    }
  }
}

/** Sends a video in parts, waits for the server to prepare it, and returns the finished clip. */
export async function uploadVideo(input: UploadVideoInput): Promise<UploadedVideo> {
  try {
    return await sendOnce(input);
  } catch (error) {
    // The server restarted and forgot this upload: send it again, once.
    if ((error as { status?: number }).status !== 404 || input.signal?.aborted) throw error;
    return sendOnce(input);
  }
}

async function sendOnce(input: UploadVideoInput): Promise<UploadedVideo> {
  const { api, size, readPart, edit, onStep, signal } = input;
  let sent = 0;
  let waiting = false;
  const report = () => onStep?.({ stage: "sending", progress: Math.min(1, sent / size), waiting });
  const setWaiting = (value: boolean) => {
    if (waiting === value) return;
    waiting = value;
    report();
  };

  const upload = await withRetry(
    () => api<UploadStatus>("/uploads", { method: "POST", body: JSON.stringify({ size }) }),
    setWaiting,
    signal,
  );
  try {
    const todo = [...upload.missing];
    const sendParts = async () => {
      for (let part = todo.shift(); part !== undefined; part = todo.shift()) {
        const start = part * upload.partBytes;
        const end = Math.min(size, start + upload.partBytes);
        const path = `/uploads/${upload.id}/parts/${part}`;
        await withRetry(
          async () =>
            api(path, {
              method: "PUT",
              headers: { "Content-Type": "application/octet-stream" },
              body: await readPart(start, end),
            }),
          setWaiting,
          signal,
        );
        sent += end - start;
        report();
      }
    };
    report();
    await Promise.all(Array.from({ length: PARALLEL_PARTS }, sendParts)).catch((error) => {
      todo.length = 0; // stop the other senders too
      throw error;
    });

    const finishBody = JSON.stringify(edit ?? {});
    let status = await withRetry(
      () => api<UploadStatus>(`/uploads/${upload.id}/finish`, { method: "POST", body: finishBody }),
      setWaiting,
      signal,
    );
    while (status.state === "processing") {
      onStep?.({ stage: "preparing", progress: status.progress, waiting: false });
      await pause(POLL_MS, signal);
      status = await withRetry(() => api<UploadStatus>(`/uploads/${upload.id}`), () => undefined, signal);
    }
    if (status.state !== "ready" || !status.result) throw new Error(status.error ?? "The video could not be prepared.");
    return status.result;
  } catch (error) {
    // Best effort: the server also clears unfinished uploads by itself.
    if (signal?.aborted) void api(`/uploads/${upload.id}`, { method: "DELETE" }).catch(() => undefined);
    throw error;
  }
}
