// Web video personalisation: plays the HQ video once, draws the worker's design on
// top of every frame, and records picture and sound together.
import { drawMedia, drawPoster } from "@pw/shared";
import type { CompositeInput } from "./composite";
import { loadPosterPictures, POSTER_FONT, posterContext } from "./poster-canvas.web";

export interface VideoCompositeInput extends CompositeInput {
  /** stop after this many seconds */
  maxDurationSec: number;
  signal?: AbortSignal;
  /** 0-1 as recording proceeds */
  onProgress?: (p: number) => void;
}

// The share screen adds the banner itself only on phones; a browser shares the
// clip made on the personalise screen. This keeps the import valid on web.
export async function compositeVideoWithDesign(): Promise<string> {
  throw new Error("Make your video on the previous screen first.");
}

const LOAD_TIMEOUT_MS = 20_000;
/** A slow phone can need seconds for the first picture; a browser that cannot tell us gets a short wait. */
const FIRST_PICTURE_LIMIT_MS = 5_000;
const FIRST_PICTURE_GUESS_MS = 500;
/** No new frame for this long means the video or the tab has stopped. */
const STALL_MS = 15_000;
const MIN_BYTES = 1024;

function recordingType(): string {
  const candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

function loadVideo(url: string): Promise<HTMLVideoElement> {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.playsInline = true;
  video.style.cssText = "position:fixed;opacity:0;pointer-events:none;width:1px;height:1px;top:-9999px";
  document.body.appendChild(video);
  return new Promise((resolve, reject) => {
    const fail = () => {
      clearTimeout(timer);
      video.remove();
      reject(new Error("The video could not be loaded."));
    };
    const timer = setTimeout(fail, LOAD_TIMEOUT_MS);
    video.oncanplay = () => {
      clearTimeout(timer);
      resolve(video);
    };
    video.onerror = fail;
    video.src = url;
  });
}

/** Records the personalised clip. The phone or tab must stay on this screen until it ends. */
export async function captureVideoComposite(input: VideoCompositeInput): Promise<Blob> {
  if (typeof MediaRecorder === "undefined") throw new Error("This browser cannot make videos. Use the app or Chrome.");
  const { template, person, photoUrl, leaderPhotoUrl, sourceUrl, maxDurationSec, signal, onProgress } = input;
  const size = { width: template.canvasWidth, height: template.canvasHeight };

  // Created first, while the tap still counts as permission to use sound.
  const audio = new AudioContext();
  let video: HTMLVideoElement | undefined;
  try {
    // Refused only when there was no real tap; playing then fails with a clear message.
    audio.resume().catch(() => undefined);
    const pictures = await loadPosterPictures(template, { photoUrl, leaderPhotoUrl });
    // The design never changes, so it is drawn once and reused for every frame.
    const overlay = Object.assign(document.createElement("canvas"), size);
    drawPoster(posterContext(overlay), template, person, pictures, { fontFamily: POSTER_FONT, transparent: true });

    video = await loadVideo(sourceUrl);
    const canvas = Object.assign(document.createElement("canvas"), size);
    const ctx = posterContext(canvas);
    // Sound goes only into the recording, not to the speaker.
    const sound = audio.createMediaStreamDestination();
    audio.createMediaElementSource(video).connect(sound);
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...sound.stream.getAudioTracks()]);

    const mimeType = recordingType();
    const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 5_000_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });

    const length = Math.min(Number.isFinite(video.duration) ? video.duration : maxDurationSec, maxDurationSec);
    const drawFrame = (source: HTMLVideoElement) => {
      drawMedia(ctx, template, { source, width: source.videoWidth, height: source.videoHeight });
      ctx.drawImage(overlay, 0, 0);
    };
    const firstPicture = nextPicture(video);
    await startPlaying(video);
    await firstPicture;
    if (signal?.aborted) throw new Error("Cancelled.");
    // Recording earlier would start on a black window, which becomes the cover in WhatsApp.
    // The clip ran on while we waited, so go back or the first words are lost.
    await backToStart(video);
    drawFrame(video);
    recorder.start(250);
    await startPlaying(video);
    await playThrough(video, length, drawFrame, { signal, onProgress });
    video.pause();
    recorder.stop();
    await stopped;
    stream.getTracks().forEach((track) => track.stop());

    const blob = new Blob(chunks, { type: recorder.mimeType });
    if (blob.size < MIN_BYTES) throw new Error("The video could not be recorded.");
    onProgress?.(1);
    return blob;
  } finally {
    video?.remove();
    void audio.close();
  }
}

/** Resolves when the video shows its next picture; older browsers simply wait a moment. */
function nextPicture(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve) => {
    const canTell = "requestVideoFrameCallback" in video;
    if (canTell) video.requestVideoFrameCallback(() => resolve());
    setTimeout(resolve, canTell ? FIRST_PICTURE_LIMIT_MS : FIRST_PICTURE_GUESS_MS);
  });
}

async function startPlaying(video: HTMLVideoElement): Promise<void> {
  await video.play().catch(() => {
    throw new Error("Your browser stopped the video from starting. Please tap again.");
  });
}

function backToStart(video: HTMLVideoElement): Promise<void> {
  video.pause();
  return new Promise((resolve) => {
    video.addEventListener("seeked", () => resolve(), { once: true });
    setTimeout(resolve, FIRST_PICTURE_LIMIT_MS);
    video.currentTime = 0;
  });
}

function playThrough(
  video: HTMLVideoElement,
  length: number,
  drawFrame: (video: HTMLVideoElement) => void,
  { signal, onProgress }: Pick<VideoCompositeInput, "signal" | "onProgress">,
): Promise<void> {
  return new Promise((resolve, reject) => {
    // A hidden tab stops drawing while the sound runs on, which would freeze the picture.
    let wasHidden = document.hidden;
    const onVisibility = () => {
      wasHidden ||= document.hidden;
    };
    document.addEventListener("visibilitychange", onVisibility);
    const finish = (error?: Error) => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (error) reject(error);
      else resolve();
    };
    let lastTime = -1;
    let lastMove = performance.now();
    const step = () => {
      if (signal?.aborted) return finish(new Error("Cancelled."));
      if (wasHidden) return finish(new Error("The screen was closed while the video was being made. Keep it open and try again."));
      if (video.ended || video.currentTime >= length) return finish();
      if (video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        lastMove = performance.now();
      } else if (performance.now() - lastMove > STALL_MS) {
        return finish(new Error("The video stopped. Keep this screen open and try again."));
      }
      try {
        drawFrame(video);
      } catch (error) {
        return finish(error as Error);
      }
      onProgress?.(Math.min(video.currentTime / length, 0.99));
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
