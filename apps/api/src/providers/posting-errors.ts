import { HttpException, HttpStatus } from "@nestjs/common";

/** The posting service refused because too much was posted. Nothing went out; it is safe to try again later. */
export class PostingLimitError extends HttpException {
  constructor() {
    super("The posting service is at its hourly limit. Please try again later.", HttpStatus.TOO_MANY_REQUESTS);
  }
}

/** The connection broke while posting: the post may or may not be online, so it must not be sent again by itself. */
export class PostingUnknownError extends HttpException {
  constructor() {
    super("No clear answer from the posting service. Check the account before posting again.", HttpStatus.BAD_GATEWAY);
  }
}

/** For the one request that puts a post online. */
export async function sendPost(url: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(120_000) });
  } catch {
    throw new PostingUnknownError();
  }
  if (res.status === 429) throw new PostingLimitError();
  if (res.status >= 500) throw new PostingUnknownError();
  return res;
}
