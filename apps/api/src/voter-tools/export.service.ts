import { once } from "node:events";
import { PassThrough, type Writable } from "node:stream";
import { BadRequestException, ForbiddenException, Injectable, Logger } from "@nestjs/common";
import ExcelJS from "exceljs";
import type { AuthUser } from "../auth/auth.types";
import { PrismaService } from "../prisma/prisma.service";
import { VotersService } from "../voters/voters.service";
import { fileSafe } from "./slips.service";

/** One constituency fits; the whole state does not. */
export const MAX_EXPORT_ROWS = 300_000;
const SURVEY_BATCH = 1_000;

type Cell = string | number | null;
interface Column {
  header: string;
  width: number;
}
interface Sheet {
  name: string;
  columns: Column[];
  batches: AsyncIterable<Cell[][]>;
}

const STATUS_WORD: Record<string, string> = { green: "Support", yellow: "Neutral", red: "Opposed", unmarked: "Not marked" };

@Injectable()
export class ExportService {
  private readonly logger = new Logger(ExportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly voters: VotersService,
  ) {}

  private assertHq(actor: AuthUser): void {
    if (actor.role !== "hq_admin" && actor.role !== "state_admin") {
      throw new ForbiddenException("Only HQ can download lists.");
    }
  }

  private async area(actor: AuthUser, orgUnitId?: string) {
    const unitIds = await this.voters.queryUnitIds(actor, orgUnitId);
    const unit = orgUnitId ? await this.prisma.orgUnit.findUnique({ where: { id: orgUnitId } }) : null;
    return { where: unitIds ? { boothId: { in: unitIds } } : {}, name: unit?.name ?? "all" };
  }

  private assertSize(count: number, what: string): void {
    if (count === 0) throw new BadRequestException(`There are no ${what} here to download.`);
    if (count > MAX_EXPORT_ROWS) {
      throw new BadRequestException(
        `That is ${count.toLocaleString("en-IN")} ${what}. Choose a smaller area (up to ${MAX_EXPORT_ROWS.toLocaleString("en-IN")}).`,
      );
    }
  }

  async votersFile(actor: AuthUser, orgUnitId?: string) {
    this.assertHq(actor);
    const area = await this.area(actor, orgUnitId);
    const counts = await this.prisma.voter.groupBy({ by: ["boothId"], where: area.where, _count: { _all: true } });
    const total = counts.reduce((n, c) => n + c._count._all, 0);
    this.assertSize(total, "voters");
    const booths = await this.prisma.orgUnit.findMany({
      where: { id: { in: counts.map((c) => c.boothId) } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    });
    // Written before the file leaves: a download must never go unrecorded.
    await this.voters.logNow(actor.id, "export_voters", { orgUnitId, detail: `${total} voters` });
    return {
      stream: this.write({ name: "Voters", columns: VOTER_COLUMNS, batches: this.voterRows(booths) }),
      filename: `voters-${fileSafe(area.name)}.xlsx`,
    };
  }

  private async *voterRows(booths: Array<{ id: string; name: string }>): AsyncGenerator<Cell[][]> {
    for (const booth of booths) {
      const rows = await this.prisma.voter.findMany({
        where: { boothId: booth.id },
        orderBy: [{ partNo: "asc" }, { serialNo: "asc" }, { id: "asc" }],
      });
      yield rows.map((v) => [
        booth.name,
        v.partNo,
        v.serialNo,
        v.epicNo,
        v.nameEn,
        v.nameTe,
        v.relationType,
        v.relationName,
        v.gender,
        v.age,
        v.houseNo,
        v.address,
        v.mobile,
        STATUS_WORD[v.votingStatus] ?? v.votingStatus,
        v.isVoted ? "Yes" : "No",
        v.notes,
      ]);
    }
  }

  async surveysFile(actor: AuthUser, orgUnitId?: string) {
    this.assertHq(actor);
    const area = await this.area(actor, orgUnitId);
    const total = await this.prisma.voterSurvey.count({ where: area.where });
    this.assertSize(total, "surveys");
    await this.voters.logNow(actor.id, "export_surveys", { orgUnitId, detail: `${total} surveys` });
    return {
      stream: this.write({ name: "Surveys", columns: SURVEY_COLUMNS, batches: this.surveyRows(area.where) }),
      filename: `surveys-${fileSafe(area.name)}.xlsx`,
    };
  }

  private async *surveyRows(where: { boothId?: { in: string[] } }): AsyncGenerator<Cell[][]> {
    let after: string | undefined;
    for (;;) {
      const rows = await this.prisma.voterSurvey.findMany({
        where,
        orderBy: { id: "asc" },
        take: SURVEY_BATCH,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        include: { worker: { select: { name: true } }, booth: { select: { name: true } } },
      });
      if (rows.length === 0) return;
      after = rows[rows.length - 1]!.id;
      yield rows.map((s) => [
        indiaTime(s.visitDate),
        s.booth.name,
        s.worker.name,
        s.householdName,
        s.mobile,
        s.address,
        s.familyMembersCount,
        s.supportLevel,
        s.currentPartySupport,
        s.servicesReceived,
        s.incomeRange,
        s.mainOccupation,
        s.housingType,
        s.issues,
        s.latitude,
        s.longitude,
      ]);
    }
  }

  /** Writes the workbook while it is being sent, so a big area does not fill the memory. */
  private write(sheet: Sheet): PassThrough {
    const out = new PassThrough();
    const book = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: out });
    const page = book.addWorksheet(sheet.name, { views: [{ state: "frozen", ySplit: 1 }] });
    page.columns = sheet.columns.map((c) => ({ header: c.header, width: c.width }));
    page.getRow(1).font = { bold: true };
    const fill = async () => {
      for await (const batch of sheet.batches) {
        if (out.destroyed) return;
        for (const row of batch) page.addRow(row).commit();
        await drained(page, out);
      }
      page.commit();
      await book.commit();
    };
    void fill().catch((e: Error) => {
      this.logger.error(`Download failed: ${e.message}`);
      out.destroy(e);
    });
    return out;
  }
}

/**
 * Wait until the rows so far are zipped and on their way. exceljs never waits
 * by itself, so without this a big file piles up in memory.
 */
async function drained(page: ExcelJS.Worksheet, out: PassThrough): Promise<void> {
  const zip = (page as unknown as { stream?: { pipes?: Writable[] } }).stream?.pipes?.[0];
  if (!zip) throw new Error("exceljs has changed: the zip stream was not found.");
  const left = new AbortController();
  // An empty write is answered only after everything before it has gone through.
  const sent = new Promise<void>((resolve) => zip.write(Buffer.alloc(0), () => resolve()));
  // A person who closes the page never empties the queue, so stop on that too.
  await Promise.race([sent, once(out, "close", { signal: left.signal }).catch(() => undefined)]);
  left.abort();
  await new Promise((resolve) => setImmediate(resolve));
}

const col = (header: string, width = 14): Column => ({ header, width });

const VOTER_COLUMNS: Column[] = [
  col("Booth", 24),
  col("Part no", 8),
  col("Serial no", 9),
  col("Voter ID"),
  col("Name", 26),
  col("Name (Telugu)", 26),
  col("Relation", 10),
  col("Relation name", 24),
  col("Gender", 8),
  col("Age", 6),
  col("House no", 12),
  col("Address", 30),
  col("Mobile"),
  col("Support", 12),
  col("Voted", 7),
  col("Notes", 30),
];

/** Religion and caste are left out: that answer should not travel in files. */
const SURVEY_COLUMNS: Column[] = [
  col("Visited", 17),
  col("Booth", 24),
  col("Worker", 22),
  col("Household", 24),
  col("Mobile"),
  col("Address", 30),
  col("Family members", 14),
  col("Support level", 13),
  col("Party", 12),
  col("Services received", 26),
  col("Income", 10),
  col("Occupation", 18),
  col("House type", 11),
  col("Issues", 34),
  col("Latitude", 11),
  col("Longitude", 11),
];

const INDIA_OFFSET_MS = 5.5 * 3600_000;
function indiaTime(d: Date): string {
  return new Date(d.getTime() + INDIA_OFFSET_MS).toISOString().slice(0, 16).replace("T", " ");
}
