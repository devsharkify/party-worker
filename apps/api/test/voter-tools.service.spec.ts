import { ForbiddenException } from "@nestjs/common";
import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";
import { ExportService, MAX_EXPORT_ROWS } from "../src/voter-tools/export.service";
import { drawSlips, newSlipDocument, type SlipVoter, SlipsService } from "../src/voter-tools/slips.service";
import { SurveyInsightsService } from "../src/voter-tools/survey-insights.service";

const hq = { id: "hq1", role: "hq_admin" } as any;
const leader = { id: "l1", role: "booth_leader" } as any;
const worker = { id: "w1", role: "worker" } as any;

function makeVoters(canImport = true) {
  return {
    resolveScope: vi.fn().mockResolvedValue({ canImport }),
    queryUnitIds: vi.fn().mockResolvedValue(["b1"]),
    log: vi.fn(),
    logNow: vi.fn().mockResolvedValue(undefined),
  };
}

async function readAll(stream: AsyncIterable<Buffer>): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of stream) parts.push(Buffer.from(part));
  return Buffer.concat(parts);
}

const slip = (i: number): SlipVoter => ({
  epicNo: `ABC${i}`,
  serialNo: i,
  partNo: 1,
  nameEn: "Lakshmi",
  nameTe: "లక్ష్మి",
  relationName: null,
  relationType: null,
  gender: "F",
  age: 30,
  houseNo: "1-2",
});

describe("voter slips", () => {
  it.each([
    [18, 1],
    [19, 2],
  ])("puts %i slips on %i page(s)", async (count, pages) => {
    const doc = newSlipDocument();
    const pdf = readAll(doc as any);
    await drawSlips(doc, Array.from({ length: count }, (_, i) => slip(i)), { booth: "Booth 1", constituency: null });
    const text = (await pdf).toString("latin1");
    expect(text.startsWith("%PDF")).toBe(true);
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(pages);
  });

  it("draws a very long booth name and a voter with nothing filled in", async () => {
    const doc = newSlipDocument();
    const pdf = readAll(doc as any);
    const bare = { epicNo: null, serialNo: null, partNo: null, nameEn: "A", nameTe: null, relationName: null, relationType: null, gender: null, age: null, houseNo: null };
    await drawSlips(doc, [bare], { booth: "పాఠశాల ".repeat(60), constituency: null });
    expect((await pdf).length).toBeGreaterThan(1000);
  });

  it("refuses workers before reading any voter", async () => {
    const prisma = { voter: { findMany: vi.fn() } };
    const svc = new SlipsService(prisma as any, {} as any, makeVoters(false) as any);
    await expect(svc.boothPdf(worker, { boothId: "b1" })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.voter.findMany).not.toHaveBeenCalled();
  });
});

describe("Excel downloads", () => {
  function make(count = 1) {
    const voters = makeVoters();
    const prisma = {
      orgUnit: { findUnique: vi.fn().mockResolvedValue({ name: "Booth 1" }), findMany: vi.fn().mockResolvedValue([{ id: "b1", name: "Booth 1" }]) },
      voter: {
        groupBy: vi.fn().mockResolvedValue([{ boothId: "b1", _count: { _all: count } }]),
        findMany: vi.fn().mockResolvedValue([{ nameEn: "=HYPERLINK(1)", houseNo: "1-2", votingStatus: "green", isVoted: false, age: 40 }]),
      },
    };
    return { svc: new ExportService(prisma as any, voters as any), voters, prisma };
  }

  it("is for HQ only", async () => {
    const { svc, prisma } = make();
    await expect(svc.votersFile(leader, "b1")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.surveysFile(leader, "b1")).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.voter.groupBy).not.toHaveBeenCalled();
  });

  it("keeps house numbers and formulas as plain text", async () => {
    const { svc } = make();
    const { stream, filename } = await svc.votersFile(hq, "b1");
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await readAll(stream)) as any);
    const row = book.worksheets[0]!.getRow(2);
    expect(filename).toBe("voters-booth-1.xlsx");
    expect(row.getCell(5).value).toBe("=HYPERLINK(1)");
    expect(row.getCell(5).type).toBe(ExcelJS.ValueType.String);
    expect(row.getCell(11).value).toBe("1-2");
  });

  it("gives no file when the record cannot be written", async () => {
    const { svc, voters, prisma } = make();
    voters.logNow.mockRejectedValue(new Error("db down"));
    await expect(svc.votersFile(hq, "b1")).rejects.toThrow("db down");
    expect(prisma.voter.findMany).not.toHaveBeenCalled();
  });

  it("stops reading voters when the person closes the page", async () => {
    const { svc, prisma } = make();
    const booths = Array.from({ length: 200 }, (_, i) => ({ id: `b${i}`, name: `Booth ${i}` }));
    prisma.orgUnit.findMany.mockResolvedValue(booths);
    const random = () => Math.random().toString(36).repeat(5);
    prisma.voter.findMany.mockImplementation(async () =>
      Array.from({ length: 1000 }, () => ({ nameEn: random(), address: random(), votingStatus: "green", isVoted: false })),
    );
    const { stream } = await svc.votersFile(hq, "b1");
    await new Promise((resolve) => setTimeout(resolve, 300));
    // Nobody is reading, so the work must be waiting instead of filling the memory.
    const read = prisma.voter.findMany.mock.calls.length;
    expect(read).toBeLessThan(booths.length / 2);
    stream.destroy();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(prisma.voter.findMany.mock.calls.length).toBeLessThanOrEqual(read + 1);
  });

  it("refuses an area that is too big or empty", async () => {
    await expect(make(MAX_EXPORT_ROWS + 1).svc.votersFile(hq)).rejects.toThrow("Choose a smaller area");
    await expect(make(0).svc.votersFile(hq)).rejects.toThrow("no voters");
  });
});

describe("survey insights", () => {
  const row = (id: string, o: Record<string, unknown> = {}) => ({
    id,
    boothId: "b1",
    voterId: null,
    householdName: `Home ${id}`,
    mobile: null,
    supportLevel: "strong",
    latitude: 17.4,
    longitude: 78.5,
    visitDate: new Date(),
    voter: null,
    booth: { name: "Booth 1" },
    workerId: "w1",
    worker: { name: "Ravi", orgUnit: { name: "Booth 1" } },
    ...o,
  });
  const make = (rows: unknown[], voters = makeVoters()) =>
    new SurveyInsightsService({ voterSurvey: { findMany: vi.fn().mockResolvedValue(rows) } } as any, voters as any);

  it("keeps the checks away from workers", async () => {
    await expect(make([], makeVoters(false)).checks(worker, {})).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("names the worker and the reason", async () => {
    const result = await make([1, 2, 3, 4, 5].map((i) => row(`${i}`))).checks(leader, {});
    expect(result.workers[0]).toMatchObject({ name: "Ravi", surveys: 5 });
    expect(result.workers[0]!.flags.map((f) => f.kind)).toContain("same_place");
  });

  it("shows only the newest survey of a home on the map", async () => {
    const { pins } = await make([
      row("new", { householdName: "Rao", supportLevel: "opposed" }),
      row("old", { householdName: " rao " }),
      row("other", { supportLevel: null }),
    ]).map(leader);
    expect(pins.map((p) => [p.id, p.colour])).toEqual([
      ["new", "red"],
      ["other", "grey"],
    ]);
  });
});
