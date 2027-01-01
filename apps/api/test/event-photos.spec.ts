import { createCanvas, loadImage } from "@napi-rs/canvas";
import { describe, expect, it, vi } from "vitest";
import { shrink } from "../src/event-photos/event-album.service";
import { likeness, type FaceEngine } from "../src/event-photos/face-engine";
import { FaceMatchService } from "../src/event-photos/face-match.service";

const ASHA = [1, 0, 0];
const RAVI = [0, 1, 0];
const STRANGER = [0, 0, 1];

function setup(faces: number[][], members = [{ userId: "asha", vector: ASHA }, { userId: "ravi", vector: RAVI }], hasEngine = true) {
  const prisma: any = {
    $transaction: vi.fn(async (work: any) => (typeof work === "function" ? work(prisma) : Promise.all(work))),
    // The members among these who still agree when the match is saved.
    $queryRaw: vi.fn(async (_sql: unknown, ids: string[]) => ids.map((userId) => ({ userId }))),
    faceProfile: { findMany: vi.fn(async () => members), findUnique: vi.fn(async () => ({ userId: "asha", engine: "test" })), upsert: vi.fn(async () => ({})), deleteMany: vi.fn(async () => ({})) },
    eventPhotoMatch: { createMany: vi.fn(async () => ({})), deleteMany: vi.fn(async () => ({})) },
    eventPhoto: { findMany: vi.fn(async () => []), updateMany: vi.fn(async () => ({})) },
    event: { findMany: vi.fn(async () => []) },
  };
  const engine: FaceEngine = { id: "test", threshold: 0.6, describe: vi.fn(async () => faces) };
  return { prisma, engine, service: new FaceMatchService(prisma, { publicUrl: (k: string) => k } as any, hasEngine ? engine : null) };
}

describe("finding a member in event photos", () => {
  it("matches the right members and keeps nothing about strangers", async () => {
    const { prisma, service } = setup([[0.95, 0.1, 0], STRANGER]);
    service.scanLater({ id: "p1", eventId: "e1" }, Buffer.from(""));
    await service.idle();
    expect(prisma.eventPhotoMatch.createMany.mock.calls[0][0].data).toEqual([{ photoId: "p1", userId: "asha" }]);
    expect(prisma.faceProfile.findMany.mock.calls[0][0].where.user).toEqual({ checkIns: { some: { eventId: "e1" } } });
  });

  it("does not match someone who stopped while the photo was compared", async () => {
    const { prisma, service } = setup([ASHA]);
    prisma.$queryRaw.mockResolvedValueOnce([]);
    service.scanLater({ id: "p1", eventId: "e1" }, Buffer.from(""));
    await service.idle();
    expect(prisma.eventPhotoMatch.createMany.mock.calls[0][0].data).toEqual([]);
  });

  it("gives one face to one person only", async () => {
    const { prisma, service } = setup([[0.8, 0.7, 0]]);
    service.scanLater({ id: "p1", eventId: "e1" }, Buffer.from(""));
    await service.idle();
    expect(prisma.eventPhotoMatch.createMany.mock.calls[0][0].data).toEqual([{ photoId: "p1", userId: "asha" }]);
  });

  it("carries on after a photo that cannot be read", async () => {
    const { prisma, engine, service } = setup([ASHA]);
    vi.mocked(engine.describe).mockRejectedValueOnce(new Error("broken"));
    service.scanLater({ id: "bad", eventId: "e1" }, Buffer.from(""));
    service.scanLater({ id: "good", eventId: "e1" }, Buffer.from(""));
    await service.idle();
    expect(prisma.eventPhotoMatch.createMany).toHaveBeenCalledTimes(1);
  });

  it("needs a selfie with exactly one face", async () => {
    await expect(setup([]).service.agree("asha", Buffer.from(""))).rejects.toThrow("No face");
    await expect(setup([ASHA, RAVI]).service.agree("asha", Buffer.from(""))).rejects.toThrow("alone");
  });

  it("deletes the face details and the matches when someone stops", async () => {
    const { prisma, service } = setup([]);
    await service.withdraw("asha");
    expect(prisma.faceProfile.deleteMany).toHaveBeenCalledWith({ where: { userId: "asha" } });
    expect(prisma.eventPhotoMatch.deleteMany).toHaveBeenCalledWith({ where: { userId: "asha" } });
  });

  it("stays off without an engine", async () => {
    const { prisma, service } = setup([ASHA], undefined, false);
    service.scanLater({ id: "p1", eventId: "e1" }, Buffer.from(""));
    await service.idle();
    expect(prisma.eventPhotoMatch.createMany).not.toHaveBeenCalled();
    expect(await service.mine("asha")).toEqual({ isAvailable: false, hasAgreed: false, events: [] });
    await expect(service.agree("asha", Buffer.from(""))).rejects.toThrow("not switched on");
  });

  it("compares faces", () => {
    expect(likeness(ASHA, [2, 0, 0])).toBeCloseTo(1);
    expect(likeness(ASHA, RAVI)).toBe(0);
    expect(likeness(ASHA, [1, 0])).toBe(0);
  });
});

describe("album photos", () => {
  it("are made smaller and redrawn", async () => {
    const image = await loadImage(await shrink(createCanvas(3200, 1600).toBuffer("image/png")));
    expect([image.width, image.height]).toEqual([1600, 800]);
  });

  it("refuses a small file that would unpack to a huge picture", async () => {
    const png = createCanvas(1, 1).toBuffer("image/png");
    png.writeUInt32BE(30_000, 16);
    png.writeUInt32BE(30_000, 20);
    await expect(shrink(png)).rejects.toThrow("too large");
  });

  it("must be real photos", async () => {
    await expect(shrink(Buffer.from("not a photo"))).rejects.toThrow("not a photo");
  });
});
