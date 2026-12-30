import { describe, expect, it, vi } from "vitest";
import { approvePostSchema, sendToWorkersSchema } from "@pw/shared";
import { captionsFor, ReadyPostsService } from "../src/autopublish/ready-posts.service";

const post = (id: string, platform: string, status = "offered") => ({ id: `p-${id}`, socialAccountId: id, platform, status });

function setup({ open = [post("ig", "instagram"), post("yt", "youtube")], today = {} as Record<string, number>, moved = 1 } = {}) {
  const prisma: any = {
    $executeRaw: vi.fn(),
    $transaction: vi.fn((run: (tx: unknown) => unknown) => run(prisma)),
    user: { findUniqueOrThrow: vi.fn(async () => ({ preferredLanguage: "en" })) },
    creative: { findMany: vi.fn(async () => []) },
    partySetting: { findUnique: vi.fn(async () => null) },
    accountPost: {
      findMany: vi.fn(async (_: any) => open),
      updateMany: vi.fn(async (_: any) => ({ count: moved })),
      groupBy: vi.fn(async () => Object.entries(today).map(([socialAccountId, _count]) => ({ socialAccountId, _count }))),
    },
  };
  const autoPublish = { enqueueSoon: vi.fn(), removeJobs: vi.fn() };
  const service = new ReadyPostsService(prisma as never, autoPublish as never, { publicUrl: (k: string) => k } as never);
  return { service, prisma, autoPublish };
}
const TAP = { caption: "My own words", accountIds: ["ig", "yt"] };

describe("the worker taps Post", () => {
  it("queues the worker's own accounts with the worker's own words", async () => {
    const { service, prisma, autoPublish } = setup();
    await service.approve("u1", "c1", TAP);
    expect(prisma.accountPost.findMany.mock.calls[0]![0].where).toMatchObject({ userId: "u1", creativeId: "c1", creative: { published: true } });
    expect(prisma.accountPost.updateMany.mock.calls[0]![0]).toMatchObject({
      where: { id: { in: ["p-ig", "p-yt"] } },
      data: { status: "queued", caption: "My own words", approvedAt: expect.any(Date) },
    });
    expect(autoPublish.enqueueSoon).toHaveBeenCalledWith({ creativeId: "c1", userId: "u1" });
  });

  it("refuses a post that was taken back or already sent", async () => {
    const { service, autoPublish } = setup({ open: [] });
    await expect(service.approve("u1", "c1", TAP)).rejects.toThrow(/no longer waiting/);
    expect(autoPublish.enqueueSoon).not.toHaveBeenCalled();
  });

  it("does not say 'in line' when the post was taken back in the same moment", async () => {
    const { service, autoPublish } = setup({ moved: 0 });
    await expect(service.approve("u1", "c1", TAP)).rejects.toThrow(/no longer waiting/);
    expect(autoPublish.enqueueSoon).not.toHaveBeenCalled();
  });

  it("leaves out an account that reached its limit: 3 a day on Instagram, 1 on YouTube", async () => {
    const { service, prisma } = setup({ today: { ig: 2, yt: 1 } });
    await service.approve("u1", "c1", TAP);
    expect(prisma.accountPost.updateMany.mock.calls[0]![0].where.id).toEqual({ in: ["p-ig"] });
    const full = setup({ today: { ig: 3, yt: 1 } });
    await expect(full.service.approve("u1", "c1", TAP)).rejects.toThrow(/tomorrow/);
    expect(full.prisma.accountPost.updateMany).not.toHaveBeenCalled();
  });

  it("can be cancelled only while the post is still in line", async () => {
    const { service, prisma, autoPublish } = setup();
    await service.cancel("u1", "c1");
    expect(autoPublish.removeJobs).toHaveBeenCalledWith(["p-ig", "p-yt"]);
    expect(prisma.accountPost.updateMany.mock.calls[0]![0]).toMatchObject({ where: { userId: "u1", status: "queued" }, data: { status: "offered", approvedAt: null } });
    await expect(setup({ moved: 0 }).service.cancel("u1", "c1")).rejects.toThrow(/too late/);
  });

  it("skips only the worker's own open posts", async () => {
    const { service, prisma } = setup();
    await service.skip("u1", "c1");
    expect(prisma.accountPost.updateMany.mock.calls[0]![0]).toEqual({
      where: { userId: "u1", creativeId: "c1", status: { in: ["offered", "failed"] } },
      data: { status: "skipped" },
    });
  });

  it("needs words and an account", () => {
    expect(approvePostSchema.safeParse({ caption: "  ", accountIds: ["a"] }).success).toBe(false);
    expect(approvePostSchema.safeParse({ caption: "x", accountIds: [] }).success).toBe(false);
    expect(sendToWorkersSchema.parse({})).toEqual({ youtube: false });
  });
});

describe("captions", () => {
  const creative = { title: "T", captionVariants: { te: "తెలుగు", en: "Main" }, extraCaptions: ["Second", " Main ", "Third"] };
  it("starts different workers from different captions, without repeats", () => {
    const lists = ["a", "b", "c"].map((id) => captionsFor(id, "en", creative));
    expect(new Set(lists.map((l) => l[0]))).toEqual(new Set(["Main", "Second", "Third"]));
    lists.forEach((l) => expect([...l].sort()).toEqual(["Main", "Second", "Third"]));
  });
  it("uses the other language or the title when a caption is empty", () => {
    expect(captionsFor("a", "en", { ...creative, captionVariants: { te: "తెలుగు", en: "" }, extraCaptions: [] })).toEqual(["తెలుగు"]);
    expect(captionsFor("a", "en", { title: "T", captionVariants: null, extraCaptions: [] })).toEqual(["T"]);
  });
});
