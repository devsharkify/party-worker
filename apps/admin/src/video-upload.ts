import { uploadVideo, type ApiCall, type FinishUploadDto, type UploadedVideo, type UploadStep } from "@pw/shared";

export function sendVideo(
  api: ApiCall,
  file: File,
  options: { edit?: FinishUploadDto; onStep?: (step: UploadStep) => void; signal?: AbortSignal } = {},
): Promise<UploadedVideo> {
  return uploadVideo({
    api,
    size: file.size,
    readPart: async (start, end) => file.slice(start, end),
    ...options,
  });
}

export function stepLabel(step: UploadStep): string {
  const percent = `${Math.round(step.progress * 100)}%`;
  if (step.waiting) return `No connection. Waiting to continue from ${percent}…`;
  return step.stage === "sending" ? `Sending video ${percent}` : `Preparing video ${percent}`;
}
