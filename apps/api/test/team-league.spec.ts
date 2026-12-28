import { ForbiddenException } from "@nestjs/common";
import { rankByPoints } from "@pw/shared";
import { describe, expect, it, vi } from "vitest";
import { OrgService } from "../src/org/org.service";
import { LeagueService } from "../src/teamstats/league.service";

/** state > d1 > c1 > (m1 > b1, m2 > b2), and another constituency c2 > m3. */
const UNITS = [
  { id: "state", name: "State", type: "state", parentId: null },
  { id: "d1", name: "District", type: "district", parentId: "state" },
  { id: "c1", name: "Malkajgiri", type: "constituency", parentId: "d1" },
  { id: "c2", name: "Other", type: "constituency", parentId: "d1" },
  { id: "m1", name: "Safilguda", type: "mandal", parentId: "c1" },
  { id: "m2", name: "Sainikpuri", type: "mandal", parentId: "c1" },
  { id: "m3", name: "Elsewhere", type: "mandal", parentId: "c2" },
  { id: "b1", name: "Booth 1", type: "booth", parentId: "m1" },
  { id: "b2", name: "Booth 2", type: "booth", parentId: "m2" },
];
const person = (id: string, role: string, orgUnitId: string, weeklyLeaguePoints: number, lastActiveAt: Date | null = new Date()) => ({
  id, name: id, phone: "+910000000000", photoUrl: null, role, orgUnitId, weeklyLeaguePoints, lastActiveAt,
});
const PEOPLE = [
  person("A", "constituency_leader", "c1", 5),
  person("B", "mandal_leader", "m1", 10),
  person("C", "mandal_leader", "m2", 20),
  person("w1", "worker", "b1", 70),
  person("w2", "worker", "b2", 30, null),
  person("far", "mandal_leader", "m3", 999),
  person("hq", "hq_admin", "state", 0),
];

const inside = (where: any, id: string) => !where.orgUnitId?.in || where.orgUnitId.in.includes(id);

function makeService(events: { orgUnitId: string }[] = []) {
  const groupBy = vi.fn(async ({ where }: any) =>
    PEOPLE.filter((p) => inside(where, p.orgUnitId) && (!where.lastActiveAt || p.lastActiveAt)).map((p) => ({
      orgUnitId: p.orgUnitId, _count: { _all: 1 }, _sum: { weeklyLeaguePoints: p.weeklyLeaguePoints },
    })));
  const prisma = {
    orgUnit: { findMany: vi.fn(async () => UNITS) },
    user: {
      groupBy,
      findUniqueOrThrow: vi.fn(async ({ where }: any) => PEOPLE.find((p) => p.id === where.id)),
      findUnique: vi.fn(async ({ where }: any) => PEOPLE.find((p) => p.id === where.id) ?? null),
      findMany: vi.fn(async ({ where }: any) => PEOPLE.filter((p) => (where.orgUnitId.in ? inside(where, p.orgUnitId) : p.orgUnitId === where.orgUnitId))
        .map(({ phone: _phone, ...p }) => p)),
    },
    event: { groupBy: vi.fn(async ({ where }: any) => events.filter((e) => inside(where, e.orgUnitId)).map((e) => ({ ...e, _count: { _all: 1 } }))) },
  };
  return new LeagueService(prisma as any, new OrgService(prisma as any));
}
const as = (id: string) => ({ id, role: PEOPLE.find((p) => p.id === id)!.role }) as any;

describe("rankByPoints", () => {
  it("shares a place on equal points and counts the gap to the next team up", () => {
    const ranked = rankByPoints([{ weeklyPoints: 90 }, { weeklyPoints: 60 }, { weeklyPoints: 60 }, { weeklyPoints: 10 }]);
    expect(ranked.map((r) => [r.rank, r.pointsBehind])).toEqual([[1, 0], [2, 30], [2, 30], [4, 50]]);
  });
});

describe("LeagueService", () => {
  it("shows a worker the teams of their constituency with leader, points and activity", async () => {
    const league = await makeService([{ orgUnitId: "b1" }, { orgUnitId: "m1" }]).getLeague(as("w1"));
    expect(league.area).toMatchObject({ unitName: "Malkajgiri", memberCount: 5, weeklyPoints: 135, eventsHeld: 2 });
    expect(league.area.leader?.name).toBe("A");
    expect(league.teams.map((t) => [t.rank, t.unitName, t.leader?.name, t.weeklyPoints, t.pointsBehind, t.isMine])).toEqual([
      [1, "Safilguda", "B", 80, 0, true],
      [2, "Sainikpuri", "C", 50, 30, false],
    ]);
    expect(league.teams[1]!.activeMembers).toBe(1);
  });

  it("never sends phone numbers", async () => {
    expect(JSON.stringify(await makeService().getLeague(as("w1"), "b1"))).not.toContain("+91");
  });

  it("opens teams below, with a way back up to the constituency only", async () => {
    const league = await makeService().getLeague(as("w1"), "b1");
    expect(league.path.map((p) => p.unitName)).toEqual(["Malkajgiri", "Safilguda"]);
    expect(league.members.map((m) => m.name)).toEqual(["w1"]);
  });

  it("refuses another constituency, except to HQ", async () => {
    await expect(makeService().getLeague(as("w1"), "m3")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(makeService().getLeague(as("A"), "d1")).rejects.toBeInstanceOf(ForbiddenException);
    expect((await makeService().getLeague(as("hq"), "m3")).area.unitName).toBe("Elsewhere");
  });
});
