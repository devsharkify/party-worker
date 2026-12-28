import { afterEach, describe, expect, it, vi } from "vitest";
import { QueueScheduler } from "../src/queue/queue.scheduler";

describe("QueueScheduler start-up", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("does not hold up the API while Redis is unreachable", () => {
    vi.stubEnv("NODE_ENV", "development");
    const queue = { upsertJobScheduler: vi.fn(() => new Promise(() => {})) };
    expect(new QueueScheduler(queue as any).onModuleInit()).toBeUndefined();
    expect(queue.upsertJobScheduler).toHaveBeenCalled();
  });

  it("tries again after a failure, and stops once the module is destroyed", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.useFakeTimers();
    const queue = { upsertJobScheduler: vi.fn().mockRejectedValue(new Error("no redis")) };
    const svc = new QueueScheduler(queue as any);
    svc.onModuleInit();
    await vi.advanceTimersByTimeAsync(31_000);
    expect(queue.upsertJobScheduler).toHaveBeenCalledTimes(2);
    svc.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(queue.upsertJobScheduler).toHaveBeenCalledTimes(2);
  });
});
