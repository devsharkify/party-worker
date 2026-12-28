import { BadRequestException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { EventPlanService } from "../src/events/event-plan.service";
import { EventsService } from "../src/events/events.service";
import { NewsService } from "../src/news/news.service";
import { OrgService } from "../src/org/org.service";

const UNITS = [
  { id: "state", name: "State", type: "state", parentId: null },
  { id: "m1", name: "Safilguda", type: "mandal", parentId: "state" },
  { id: "m2", name: "Sainikpuri", type: "mandal", parentId: "state" },
  { id: "b1", name: "Booth", type: "booth", parentId: "m1" },
];
const HOME: Record<string, string> = { B: "m1", C: "m2", w: "b1", hq: "state" };
const B = { id: "B", role: "mandal_leader" } as any;
const C = { id: "C", role: "mandal_leader" } as any;
const worker = { id: "w", role: "worker" } as any;
const hq = { id: "hq", role: "hq_admin" } as any;
const HOUR = 3600_000;

const row = (over: Record<string, unknown> = {}) => ({
  id: "e1", title: "Meeting", description: null, startsAt: new Date(Date.now() + HOUR), location: null, lat: null, lng: null,
  qrToken: "q", orgUnitId: "m1", invitedAt: null, cancelledAt: null, orgUnit: { name: "Safilguda" }, rsvps: [], checkIns: [], _count: { rsvps: 0, checkIns: 0 }, ...over,
});

function setup(event = row()) {
  const prisma: any = {
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn(async (work: any) => (typeof work === "function" ? work(prisma) : Promise.all(work))),
    orgUnit: { findMany: vi.fn(async () => UNITS), findUnique: vi.fn(async ({ where }: any) => UNITS.find((u) => u.id === where.id)) },
    user: {
      findUniqueOrThrow: vi.fn(async ({ where }: any) => ({ orgUnitId: HOME[where.id] })),
      findUnique: vi.fn(async ({ where }: any) => ({ orgUnitId: HOME[where.id] })),
      count: vi.fn(async () => 2),
    },
    event: {
      findUnique: vi.fn(async ({ where }: any) => (where.id === event.id ? event : null)),
      findUniqueOrThrow: vi.fn(async () => event),
      updateMany: vi.fn(async () => ({ count: 1 })),
      update: vi.fn(async () => event),
      create: vi.fn(async () => ({ id: event.id })),
      count: vi.fn(async () => 0),
      findMany: vi.fn(async () => [{ id: event.id, checkIns: [] }]),
      delete: vi.fn(async () => event),
    },
    eventGuest: {
      count: vi.fn(async () => 0),
      create: vi.fn(async ({ data }: any) => ({ id: "g1", status: "invited", ...data })),
      findMany: vi.fn(async () => [{ id: "g1", name: "Guest", part: null, phone: "+911234567890", status: "coming" }]),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    eventTask: { findMany: vi.fn(async () => [{ id: "t1", title: "Mic", owner: null, done: false }]) },
    newsItem: { count: vi.fn(async () => 0), updateMany: vi.fn(async () => ({ count: 0 })), create: vi.fn(async ({ data }: any) => ({ id: "n1", publishedAt: new Date(), ...data })), findMany: vi.fn(async () => []) },
    checkIn: { count: vi.fn(async () => 1), findUnique: vi.fn(async () => null), create: vi.fn(async () => ({})) },
  };
  const push = { pushToOrgUnit: vi.fn(async () => undefined), pushToAllUsers: vi.fn(async () => undefined) };
  const storage = { publicUrl: (key: string) => `http://media/${key}` };
  const org = new OrgService(prisma as any);
  const plan = new EventPlanService(prisma as any, push as any, org, storage as any);
  const events = new EventsService(...([prisma, { award: async () => ({ pointsAwarded: 10 }) }, push, storage, org, plan] as unknown as ConstructorParameters<typeof EventsService>));
  return { prisma, push, plan, events };
}

describe("who may change an event", () => {
  it("allows the area's own leader and HQ, nobody else", async () => {
    const { plan } = setup();
    await expect(plan.managedEvent(B, "e1")).resolves.toMatchObject({ id: "e1" });
    await expect(plan.managedEvent(hq, "e1")).resolves.toMatchObject({ id: "e1" });
    await expect(plan.managedEvent(C, "e1")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(plan.managedEvent(B, "missing")).rejects.toBeInstanceOf(NotFoundException);
  });

  it("keeps party-wide events for HQ", async () => {
    const { plan } = setup(row({ orgUnitId: null }));
    await expect(plan.managedEvent(B, "e1")).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("gives a leader's new event to their own area and refuses another", async () => {
    const { prisma, events } = setup();
    const dto = { title: "Meeting", startsAt: new Date(Date.now() + HOUR).toISOString() } as any;
    await events.create(B, dto);
    expect(prisma.event.create.mock.calls[0]![0].data.orgUnitId).toBe("m1");
    await expect(events.create(B, { ...dto, orgUnitId: "m2" })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(events.update(B, "e1", { orgUnitId: null } as any)).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe("what the team sees", () => {
  it("hides guest phone numbers and the to-do list from workers, also in the event's own booth", async () => {
    const { prisma, events } = setup(row({ orgUnitId: "b1" }));
    const detail = await events.getDetail(worker, "e1");
    expect(detail).toMatchObject({ canManage: false, tasks: [], guests: [{ name: "Guest", phone: null }] });
    expect(prisma.eventGuest.findMany.mock.calls[0]![0 as never]).toMatchObject({ where: { status: "coming" } });
    expect((await events.getDetail(B, "e1")).guests[0]!.phone).toBe("+911234567890");
    await expect(events.getDetail(C, "e1")).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe("no farming of points or alerts", () => {
  const dto = { title: "Meeting", startsAt: new Date(Date.now() + HOUR).toISOString() } as any;

  it("limits new events per area and refuses past dates, for leaders only", async () => {
    const { prisma, push, events } = setup();
    await expect(events.create(B, { ...dto, startsAt: new Date(Date.now() - HOUR).toISOString() })).rejects.toBeInstanceOf(BadRequestException);
    await events.create(B, dto);
    expect(push.pushToOrgUnit).not.toHaveBeenCalled();
    prisma.event.count.mockResolvedValue(5);
    await expect(events.create(B, dto)).rejects.toBeInstanceOf(BadRequestException);
    await expect(events.create(hq, { ...dto, orgUnitId: "m1" })).resolves.toBeDefined();
  });

  it.each([
    ["days before", { startsAt: new Date(Date.now() + 48 * HOUR) }],
    ["days after", { startsAt: new Date(Date.now() - 48 * HOUR) }],
    ["when cancelled", { cancelledAt: new Date() }],
  ])("refuses check-in %s", async (_when, over) => {
    const { prisma, events } = setup(row(over));
    await expect(events.checkIn(worker, "e1", "q")).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.checkIn.create).not.toHaveBeenCalled();
  });

  it("counts the daily limits per leader, whichever area they use", async () => {
    const { prisma, plan, push, events } = setup();
    await events.create(B, { ...dto, orgUnitId: "b1" });
    expect(prisma.event.count.mock.calls[0][0].where).toMatchObject({ createdById: "B" });
    expect(prisma.event.count.mock.calls[0][0].where).not.toHaveProperty("orgUnitId");
    prisma.event.count.mockResolvedValue(5);
    await expect(plan.invite(B, "e1")).rejects.toBeInstanceOf(BadRequestException);
    expect(push.pushToOrgUnit).not.toHaveBeenCalled();
  });

  it("stops paying for check-ins after two in a day", async () => {
    const { prisma, events } = setup();
    prisma.checkIn.count.mockResolvedValue(3);
    await expect(events.checkIn(worker, "e1", "q")).resolves.toEqual({ checkedIn: true, pointsAwarded: 0 });
  });

  it("limits news posts per event and pays nothing for sharing them", async () => {
    const { prisma, plan } = setup();
    prisma.newsItem.count.mockResolvedValue(20);
    await expect(plan.addPost(B, "e1", { title: "T", body: "B" })).rejects.toBeInstanceOf(BadRequestException);
    const awardOnce = vi.fn();
    const news = new NewsService(...([{ newsItem: { findFirst: async () => ({ id: "n1", eventId: "e1" }), findUnique: async () => ({ id: "n1", eventId: "e1", status: "published" }) } }, { awardOnce }, {}, {}] as unknown as ConstructorParameters<typeof NewsService>));
    await expect(news.logShare("n1", "w")).resolves.toEqual({ pointsAwarded: 0 });
    expect(awardOnce).not.toHaveBeenCalled();
  });

  it("marks an HQ event as announced, so cancelling it tells people", async () => {
    const { prisma, events } = setup();
    await events.create(hq, dto);
    expect(prisma.event.create.mock.calls[0][0].data.invitedAt).toBeInstanceOf(Date);
  });

  it("allows check-in around the event", async () => {
    await expect(setup().events.checkIn(worker, "e1", "q")).resolves.toMatchObject({ pointsAwarded: 10 });
  });
});

describe("invitations and news", () => {
  it("sends one invitation, then waits", async () => {
    const { prisma, push, plan } = setup();
    await plan.invite(B, "e1");
    expect(push.pushToOrgUnit).toHaveBeenCalledTimes(1);
    prisma.event.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(plan.invite(B, "e1")).rejects.toBeInstanceOf(BadRequestException);
    expect(push.pushToOrgUnit).toHaveBeenCalledTimes(1);
  });

  it("does not invite to an event that is over", async () => {
    const { plan } = setup(row({ startsAt: new Date(Date.now() - HOUR) }));
    await expect(plan.invite(B, "e1")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("publishes news for the event's area and refuses outside pictures", async () => {
    const { prisma, plan } = setup();
    await plan.addPost(B, "e1", { title: "T", body: "B" });
    expect(prisma.newsItem.create.mock.calls[0]![0].data).toMatchObject({ orgUnitId: "m1", eventId: "e1", handle: "TRS Safilguda" });
    await expect(plan.addPost(B, "e1", { title: "T", body: "B", imageKey: "http://evil/x.png" })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("tells invited people when an event is cancelled", async () => {
    const quiet = setup();
    await quiet.plan.cancel(B, "e1");
    expect(quiet.push.pushToOrgUnit).not.toHaveBeenCalled();
    const invited = setup(row({ invitedAt: new Date() }));
    await invited.plan.cancel(B, "e1");
    expect(invited.push.pushToOrgUnit).toHaveBeenCalledTimes(1);
    await expect(invited.plan.cancel(worker, "e1")).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("reports a guest that is no longer there", async () => {
    await expect(setup().plan.setGuestStatus(B, "e1", "gone", "coming")).rejects.toBeInstanceOf(NotFoundException);
  });
});
