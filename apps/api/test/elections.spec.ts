import { ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createElectionContactSchema, createElectionSchema, updateElectionContactSchema, updateElectionSchema } from "@pw/shared";
import { describe, expect, it, vi } from "vitest";
import { ElectionContactsService } from "../src/elections/election-contacts.service";
import { ElectionsService, todayInIndia } from "../src/elections/elections.service";

const election = { kind: "assembly_bypoll", title: "Khairatabad", orgUnitIds: ["c1"] };
const person = { name: "Asha", mobile: "9876543210", hasAgreed: true };
const worker = { id: "w", role: "worker" } as any;
const leader = { id: "l", role: "mandal_leader" } as any;
const row = { id: "x", name: "Asha", mobile: null, note: null, status: "new", isOnRoll: false, hasVoted: false, workerId: "w", worker: { name: "W" } };

function contacts(kind = "mlc_graduates") {
  const prisma: any = {
    electionContact: {
      create: vi.fn(async () => row), findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0), update: vi.fn(), delete: vi.fn(),
    },
  };
  const org: any = { unitOf: vi.fn(async () => "b1"), managedUnitIds: vi.fn(async () => ["m1", "b1"]) };
  const elections: any = { visible: vi.fn(async () => ({ id: "e", kind })) };
  return { prisma, service: new ElectionContactsService(prisma, org, elections) };
}

describe("election details", () => {
  it("accepts an election without a date and refuses a day that does not exist", () => {
    expect(createElectionSchema.safeParse(election).success).toBe(true);
    expect(createElectionSchema.safeParse({ ...election, pollDate: "2027-03-14" }).success).toBe(true);
    expect(createElectionSchema.safeParse({ ...election, pollDate: "2027-02-30" }).success).toBe(false);
    expect(createElectionSchema.safeParse({ ...election, orgUnitIds: [] }).success).toBe(false);
  });

  it("changes only what was sent, and empty text clears a field", () => {
    expect(updateElectionSchema.parse({ isActive: false })).toEqual({ isActive: false });
    expect(updateElectionSchema.parse({ candidateName: " " })).toEqual({ candidateName: null });
  });

  it("counts days in Indian time", () => {
    expect(todayInIndia(Date.parse("2027-01-01T19:00:00Z"))).toBe("2027-01-02");
    expect(todayInIndia(Date.parse("2027-01-01T18:00:00Z"))).toBe("2027-01-01");
  });

  it("never prints an MLC date on a booth's voter slip", async () => {
    const findFirst = vi.fn(async () => null);
    const service = new ElectionsService(
      { election: { findFirst } } as any,
      { getAncestorChain: async () => [{ id: "b1" }, { id: "c1" }] } as any,
      { queryUnitIds: async () => ["b1"] } as any,
    );
    expect(await service.pollDay(worker, "b1")).toEqual({ pollDate: null, pollHours: null });
    expect((findFirst.mock.calls as any)[0][0].where.kind).toEqual({ in: ["assembly_bypoll", "local_body"] });
  });
});

describe("MLC contacts", () => {
  it("need the person's yes", () => {
    expect(createElectionContactSchema.safeParse(person).success).toBe(true);
    expect(createElectionContactSchema.safeParse({ ...person, hasAgreed: false }).success).toBe(false);
    expect(createElectionContactSchema.parse({ ...person, mobile: "" }).mobile).toBeNull();
    expect(updateElectionContactSchema.parse({ hasVoted: true })).toEqual({ hasVoted: true });
  });

  it("show a worker only their own people and a leader the whole area", async () => {
    const { prisma, service } = contacts();
    await service.list(worker, "e", { page: "junk", status: "junk" });
    expect(prisma.electionContact.findMany.mock.calls[0][0]).toMatchObject({ skip: 0, where: { AND: [{ workerId: "w" }, {}, {}] } });
    await service.list(leader, "e", {});
    expect(prisma.electionContact.findMany.mock.calls[1][0].where.AND[0]).toEqual({ OR: [{ workerId: "l" }, { orgUnitId: { in: ["m1", "b1"] } }] });
  });

  it("cannot be changed or removed by someone else", async () => {
    const { prisma, service } = contacts();
    await expect(service.update(worker, "x", { hasVoted: true })).rejects.toThrow(NotFoundException);
    await expect(service.remove(worker, "x")).rejects.toThrow(NotFoundException);
    expect(prisma.electionContact.update).not.toHaveBeenCalled();
    expect(prisma.electionContact.delete).not.toHaveBeenCalled();
  });

  it("can be removed after the election is closed, but not changed", async () => {
    const { prisma, service } = contacts();
    prisma.electionContact.findFirst.mockImplementation(async ({ where }: any) => (where.election ? null : { id: "x" }));
    await expect(service.update(worker, "x", { hasVoted: true })).rejects.toThrow(NotFoundException);
    expect(await service.remove(worker, "x")).toEqual({ deleted: true });
  });

  it("are for MLC elections only, and one number is added once", async () => {
    const dto = createElectionContactSchema.parse(person);
    await expect(contacts("assembly_bypoll").service.add(worker, "e", dto)).rejects.toThrow("voter list");
    const { prisma, service } = contacts();
    expect(await service.add(worker, "e", dto)).toMatchObject({ isMine: true, workerName: "W" });
    expect(prisma.electionContact.create.mock.calls[0][0].data).not.toHaveProperty("hasAgreed");
    prisma.electionContact.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "6" }));
    await expect(service.add(worker, "e", dto)).rejects.toThrow(ConflictException);
  });
});
