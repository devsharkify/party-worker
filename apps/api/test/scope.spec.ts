import { ForbiddenException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { OrgService, rollUpCounts } from "../src/org/org.service";
import { isOwnMedia } from "../src/providers/storage.provider";
import { BoothTasksService } from "../src/boothtasks/boothtasks.service";
import { PollsService } from "../src/polls/polls.service";
import { CrisisService } from "../src/crisis/crisis.service";

/** state > d1 > c1 > m1 > (b1, b2), and a second district d2. */
const UNITS = [
  { id: "state", name: "S", type: "state", parentId: null },
  { id: "d1", name: "D1", type: "district", parentId: "state" },
  { id: "d2", name: "D2", type: "district", parentId: "state" },
  { id: "c1", name: "C1", type: "constituency", parentId: "d1" },
  { id: "m1", name: "M1", type: "mandal", parentId: "c1" },
  { id: "b1", name: "B1", type: "booth", parentId: "m1" },
  { id: "b2", name: "B2", type: "booth", parentId: "m1" },
];
const HOME: Record<string, string> = { mandal: "m1", worker: "b1", other: "d2", hq: "state" };

function makePrisma(extra: Record<string, unknown> = {}) {
  return {
    orgUnit: { findMany: vi.fn().mockResolvedValue(UNITS) },
    user: {
      findUniqueOrThrow: vi.fn(async ({ where }: any) => ({ orgUnitId: HOME[where.id] })),
      findUnique: vi.fn(async ({ where }: any) => (HOME[where.id] ? { orgUnitId: HOME[where.id] } : null)),
    },
    ...extra,
  };
}
const mandal = { id: "mandal", role: "mandal_leader" as const };
const worker = { id: "worker", role: "worker" as const };
const other = { id: "other", role: "district_leader" as const };
const hq = { id: "hq", role: "hq_admin" as const };
const push = {
  pushToUser: vi.fn().mockResolvedValue(undefined),
  pushToOrgUnit: vi.fn().mockResolvedValue(undefined),
  pushToAllUsers: vi.fn().mockResolvedValue(undefined),
};
const scoring = { award: vi.fn().mockResolvedValue({}) };

describe("OrgService scope", () => {
  const org = new OrgService(makePrisma() as any);
  it("a leader manages the subtree only", async () => {
    await expect(org.assertManages(mandal, "b2")).resolves.toBeUndefined();
    await expect(org.assertManages(mandal, "c1")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(org.assertManages(other, "b1")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(org.assertManages(hq, "b1")).resolves.toBeUndefined();
  });
  it("a worker can read what is aimed at the units above, not at a neighbour", async () => {
    await expect(org.assertCanSee(worker, "d1")).resolves.toBeUndefined();
    await expect(org.assertCanSee(worker, null)).resolves.toBeUndefined();
    await expect(org.assertCanSee(worker, "b2")).rejects.toBeInstanceOf(ForbiddenException);
  });
  it("rollUpCounts adds booth numbers to every level above", () => {
    const t = rollUpCounts(UNITS, new Map([["b1", 3], ["b2", 4]]));
    expect([t.get("b1"), t.get("m1"), t.get("c1"), t.get("d1"), t.get("state"), t.get("d2")]).toEqual([3, 7, 7, 7, 7, undefined]);
  });
});

describe("own media check", () => {
  const storage = { publicUrl: (k: string) => `https://cdn.example/${k}` } as any;
  it.each(["creatives/a.png", "https://cdn.example/creatives/a.png"])("accepts %s", (v) => {
    expect(isOwnMedia(storage, v)).toBe(true);
  });
  it.each([
    "http://169.254.169.254/latest/meta-data",
    "https://cdn.example.evil.com/a.png",
    "https://cdn.example/../a.png",
    "../../etc/passwd",
    "/etc/passwd",
    "file:///etc/passwd",
    "",
  ])("refuses %s", (v) => expect(isOwnMedia(storage, v)).toBe(false));
});

describe("booth tasks", () => {
  const make = (task: unknown) => {
    const prisma = makePrisma({
      boothTask: { findUnique: vi.fn().mockResolvedValue(task), create: vi.fn().mockResolvedValue({ id: "t" }) },
      boothTaskCompletion: { create: vi.fn().mockResolvedValue({}) },
    });
    return new BoothTasksService(prisma as any, scoring as any, push as any, new OrgService(prisma as any));
  };
  it("refuses completing a task given to somebody else or to another unit", async () => {
    await expect(make({ assignedToId: "x", orgUnitId: "b1" }).complete("t", "worker")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(make({ assignedToId: null, orgUnitId: "b2" }).complete("t", "worker")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(make({ assignedToId: null, orgUnitId: "b1" }).complete("t", "worker")).resolves.toEqual({ done: true });
  });
  it("a leader cannot create tasks in another area or for an outsider", async () => {
    await expect(make(null).create({ title: "x" }, other, "b1")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(make(null).create({ title: "x", assignedToId: "other" }, mandal, "b1")).rejects.toThrow(/does not belong/);
  });
});

describe("polls and crisis alerts", () => {
  it("a local leader's poll without a unit stays in their own area", async () => {
    const create = vi.fn().mockResolvedValue({});
    const prisma = makePrisma({ poll: { create } });
    await new PollsService(prisma as any, scoring as any, new OrgService(prisma as any)).create(
      { question: "q", endsAt: "2030-01-01" },
      mandal,
    );
    expect(create.mock.calls[0]![0].data.orgUnitId).toBe("m1");
  });
  it("only HQ/state can alert everyone; leaders alert their own area", async () => {
    const prisma = makePrisma({
      crisisAlert: {
        create: vi.fn().mockResolvedValue({ id: "a" }),
        findUnique: vi.fn().mockResolvedValue({ id: "a", orgUnitId: null, resolvedAt: null }),
      },
    });
    const svc = new CrisisService(prisma as any, push as any, new OrgService(prisma as any));
    await svc.activate({ title: "t", message: "m" }, other);
    expect(push.pushToOrgUnit).toHaveBeenCalledWith("d2", expect.anything(), "m", expect.anything());
    expect(push.pushToAllUsers).not.toHaveBeenCalled();
    await expect(svc.resolve("a", other)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
