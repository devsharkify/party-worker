import { describe, expect, it, vi } from "vitest";
import { isTemporaryFailure, OfflineQueue, type QueuedRequest, type SendResult } from "@pw/shared";
import { createOnce } from "../src/common/create-once";

const SENT: SendResult = { kind: "sent" };

function make(send: (i: QueuedRequest) => Promise<SendResult>, saved: QueuedRequest[] = []) {
  let disk = saved;
  const queue = new OfflineQueue({ load: async () => disk, save: async (i) => void (disk = i), send });
  return { queue, disk: () => disk };
}
const post = (id: string) => ({ id, method: "POST" as const, path: "/contacts", body: { name: id } });
const patch = (id: string, body: Record<string, unknown>) => ({ id, method: "PATCH" as const, path: "/v/1", body });

describe("OfflineQueue", () => {
  it("sends saved work in order and empties the disk", async () => {
    const order: string[] = [];
    const { queue, disk } = make(async (i) => (order.push(i.id), SENT));
    await queue.add(post("a"));
    await queue.add(post("b"));
    await queue.flush();
    expect(order).toEqual(["a", "b"]);
    expect(disk()).toEqual([]);
  });

  it("stops at the first network failure and keeps everything", async () => {
    const send = vi.fn().mockResolvedValue({ kind: "retry" });
    const { queue, disk } = make(send);
    await queue.add(post("a"));
    await queue.add(post("b"));
    await queue.flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(disk().map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("sets a refused item aside and still sends the rest", async () => {
    const { queue, disk } = make(async (i) => (i.id === "a" ? { kind: "failed", reason: "bad" } : SENT));
    await queue.add(post("a"));
    await queue.add(post("b"));
    await queue.flush();
    expect(disk()).toMatchObject([{ id: "a", error: "bad" }]);
    expect(queue.hasPending("/contacts")).toBe(false);
  });

  it("merges edits of one record, latest value wins", async () => {
    const { queue } = make(async () => SENT);
    await queue.add(patch("a", { isVoted: true, notes: "x" }));
    await queue.add(patch("b", { isVoted: false }));
    expect(queue.list()).toMatchObject([{ id: "a", body: { isVoted: false, notes: "x" } }]);
  });

  it("does not lose an edit made while the same record is being sent", async () => {
    let release: (r: SendResult) => void = () => undefined;
    const bodies: unknown[] = [];
    const { queue } = make((i) => {
      bodies.push(i.body);
      return bodies.length === 1 ? new Promise((r) => (release = r)) : Promise.resolve(SENT);
    });
    await queue.add(patch("a", { isVoted: true }));
    const done = queue.flush();
    await queue.add(patch("b", { isVoted: false }));
    release(SENT);
    await done;
    expect(bodies).toEqual([{ isVoted: true }, { isVoted: false }]);
  });

  it("two flushes at once send each item once", async () => {
    const send = vi.fn().mockResolvedValue(SENT);
    const { queue } = make(send);
    await queue.add(post("a"));
    await Promise.all([queue.flush(), queue.flush()]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("restores work saved before a restart and stops once closed", async () => {
    const send = vi.fn().mockResolvedValue(SENT);
    const old = { ...post("old"), createdAt: "", tries: 0 };
    const { queue } = make(send, [old]);
    await queue.add(post("new"));
    expect(queue.list().map((i) => i.id)).toEqual(["old", "new"]);
    queue.close();
    await queue.flush();
    expect(send).not.toHaveBeenCalled();
  });

  it("a refused edit cannot bring back values saved later", async () => {
    const refusedOnce = vi.fn().mockResolvedValueOnce({ kind: "failed", reason: "bad" }).mockResolvedValue(SENT);
    const { queue } = make(refusedOnce);
    await queue.add(patch("old", { support: "green", phone: "1" }));
    await queue.flush();
    await queue.supersede("/v/1", { support: "red" });
    expect(queue.list().map((i) => i.body)).toEqual([{ phone: "1" }]);
    await queue.add(patch("new", { phone: "2" }));
    await queue.flush();
    expect(queue.list()).toEqual([]);
  });

  it("knows which failures are temporary", () => {
    expect([undefined, 401, 503].every(isTemporaryFailure)).toBe(true);
    expect([400, 403, 404, 409].some(isTemporaryFailure)).toBe(false);
  });
});

describe("createOnce", () => {
  const duplicate = Object.assign(new Error("dup"), { code: "P2002" });

  it("returns the saved row when the same entry arrives again", async () => {
    await expect(createOnce(() => Promise.reject(duplicate), async () => "mine")).resolves.toBe("mine");
  });
  it("refuses an id that belongs to someone else", async () => {
    await expect(createOnce(() => Promise.reject(duplicate), async () => null)).rejects.toThrow(/already in use/);
  });
  it("passes other errors through", async () => {
    await expect(createOnce(() => Promise.reject(new Error("db down")), async () => "x")).rejects.toThrow("db down");
  });
});
