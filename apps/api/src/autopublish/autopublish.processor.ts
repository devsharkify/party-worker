import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Logger } from "@nestjs/common";
import { type Job, RateLimitError } from "bullmq";
import { PostingLimitError } from "../providers/posting-errors";
import { ACCOUNT_POSTS_QUEUE, AutoPublishService } from "./autopublish.service";

/** How long the whole queue rests when the posting service says "too many". */
const REST_MS = 10 * 60_000;

/** One post every 45 s, about 80 an hour: spreads the posts out and stays under the posting service's 90. */
const PACE_MS = 45_000;

/**
 * One post at a time: every video is re-encoded for its worker, and other sites
 * share this server. BullMQ needs a `limiter` for rateLimit() to work.
 */
@Processor(ACCOUNT_POSTS_QUEUE, { concurrency: 1, limiter: { max: 1, duration: PACE_MS } })
export class AutoPublishProcessor extends WorkerHost {
  private readonly log = new Logger(AutoPublishProcessor.name);

  constructor(private readonly autoPublish: AutoPublishService) {
    super();
  }

  async process(job: Job<{ postId: string }>): Promise<void> {
    try {
      await this.autoPublish.postOne(job.data.postId);
    } catch (error) {
      if (!(error instanceof PostingLimitError)) throw error;
      this.log.warn(`Posting limit reached; resting for ${REST_MS / 60_000} minutes`);
      await this.worker.rateLimit(REST_MS);
      throw new RateLimitError();
    }
  }
}
