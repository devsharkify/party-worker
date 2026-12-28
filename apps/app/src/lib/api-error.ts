import { isTemporaryFailure } from "@pw/shared";

/** The server answered with an error. No `ApiError` means it was never reached. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function statusOf(e: unknown): number | undefined {
  return e instanceof ApiError ? e.status : undefined;
}

/** No signal, or the server is briefly away: worth trying again later. */
export function isOffline(e: unknown): boolean {
  const status = statusOf(e);
  return status !== 401 && isTemporaryFailure(status);
}
