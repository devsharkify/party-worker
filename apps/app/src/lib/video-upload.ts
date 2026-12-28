import { uploadVideo, type ApiCall, type FinishUploadDto, type UploadedVideo, type UploadStep } from "@pw/shared";

interface SendOptions {
  edit?: FinishUploadDto;
  onStep?: (step: UploadStep) => void;
  signal?: AbortSignal;
}

/** Browser: a chosen file or a recording. */
export function sendVideoBlob(api: ApiCall, blob: Blob, options: SendOptions = {}): Promise<UploadedVideo> {
  return uploadVideo({ api, size: blob.size, readPart: async (start, end) => blob.slice(start, end), ...options });
}

/** Phone: reads the file a part at a time, so a long video never has to fit in memory. */
export async function sendVideoFile(api: ApiCall, uri: string, options: SendOptions = {}): Promise<UploadedVideo> {
  const { File } = await import("expo-file-system");
  const file = new File(uri.includes("://") ? uri : `file://${uri}`);
  const handle = file.open();
  try {
    return await uploadVideo({
      api,
      size: handle.size ?? file.size,
      readPart: async (start, end) => {
        // No await between these two lines: parts are read by several senders.
        handle.offset = start;
        return handle.readBytes(end - start);
      },
      ...options,
    });
  } finally {
    handle.close();
  }
}

export function uploadStepLabel(step: UploadStep, isTelugu: boolean): string {
  const percent = `${Math.round(step.progress * 100)}%`;
  if (step.waiting) return isTelugu ? `నెట్‌వర్క్ లేదు. ${percent} నుంచి మళ్లీ కొనసాగుతుంది…` : `No connection. Will continue from ${percent}…`;
  if (step.stage === "sending") return isTelugu ? `వీడియో పంపుతోంది ${percent}` : `Sending video ${percent}`;
  return isTelugu ? `వీడియో సిద్ధం చేస్తోంది ${percent}` : `Preparing video ${percent}`;
}
