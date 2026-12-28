import { existsSync } from "node:fs";
import { join } from "node:path";
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import PDFDocument from "pdfkit";
import type { AuthUser } from "../auth/auth.types";
import { OrgService } from "../org/org.service";
import { PrismaService } from "../prisma/prisma.service";
import { VotersService } from "../voters/voters.service";

const COLUMNS = 3;
const ROWS = 6;
export const SLIPS_PER_PAGE = COLUMNS * ROWS;
const MAX_SLIPS = 5_000;
// A4 in points.
const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 14;
const CELL = { width: (PAGE.width - MARGIN * 2) / COLUMNS, height: (PAGE.height - MARGIN * 2) / ROWS };
const PAD = 8;
const GREY = "#555555";

/** From src/voter-tools (tests) and dist/src/voter-tools (server). */
function fontPath(file: string): string {
  const found = [join(__dirname, "../../assets/fonts", file), join(__dirname, "../../../assets/fonts", file)].find(existsSync);
  if (!found) throw new Error(`Font file ${file} is missing.`);
  return found;
}

const SLIP_FIELDS = {
  id: true,
  epicNo: true,
  serialNo: true,
  partNo: true,
  nameEn: true,
  nameTe: true,
  relationName: true,
  relationType: true,
  gender: true,
  age: true,
  houseNo: true,
} as const;

export interface SlipVoter {
  epicNo: string | null;
  serialNo: number | null;
  partNo: number | null;
  nameEn: string;
  nameTe: string | null;
  relationName: string | null;
  relationType: string | null;
  gender: string | null;
  age: number | null;
  houseNo: string | null;
}

export interface SlipPlace {
  booth: string;
  constituency: string | null;
  pollDate?: string;
  pollHours?: string;
}

const RELATION: Record<string, string> = {
  father: "తండ్రి / Father",
  husband: "భర్త / Husband",
  mother: "తల్లి / Mother",
};
const GENDER: Record<string, string> = { M: "పు / M", F: "స్త్రీ / F", O: "ఇతర / O" };

@Injectable()
export class SlipsService {
  private readonly logger = new Logger(SlipsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
    private readonly voters: VotersService,
  ) {}

  /** One booth's slips as a PDF, 18 to a page. The document fills while it is being sent. */
  async boothPdf(actor: AuthUser, q: { boothId: string; pollDate?: string; pollHours?: string }) {
    const scope = await this.voters.resolveScope(actor);
    if (!scope.canImport) throw new ForbiddenException("Only leaders can print voter slips.");
    await this.voters.queryUnitIds(actor, q.boothId);
    const booth = await this.prisma.orgUnit.findUnique({ where: { id: q.boothId } });
    if (!booth) throw new NotFoundException("Booth not found.");
    if (booth.type !== "booth") throw new BadRequestException("Choose one booth.");

    const voters = await this.prisma.voter.findMany({
      where: { boothId: booth.id },
      orderBy: [{ partNo: "asc" }, { serialNo: "asc" }, { nameEn: "asc" }],
      take: MAX_SLIPS + 1,
      select: SLIP_FIELDS,
    });
    if (voters.length === 0) throw new BadRequestException("This booth has no voters yet. Import its voter list first.");
    if (voters.length > MAX_SLIPS) throw new BadRequestException(`This booth has more than ${MAX_SLIPS} voters.`);

    const chain = await this.org.getAncestorChain(booth.id);
    const place: SlipPlace = {
      booth: booth.name,
      constituency: chain.find((u) => u.type === "constituency")?.name ?? null,
      pollDate: q.pollDate,
      pollHours: q.pollHours,
    };
    await this.voters.logNow(actor.id, "slips_pdf", { orgUnitId: booth.id, detail: `${voters.length} slips` });
    const doc = newSlipDocument();
    void drawSlips(doc, voters, place).catch((e: Error) => {
      this.logger.error(`Slips failed: ${e.message}`);
      doc.destroy(e);
    });
    return { doc, filename: `voter-slips-${fileSafe(booth.name)}.pdf` };
  }
}

export function fileSafe(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "area";
}

export function newSlipDocument(): PDFKit.PDFDocument {
  const doc = new PDFDocument({ size: "A4", margin: 0, autoFirstPage: false, info: { Title: "Voter slips" } });
  doc.registerFont("body", fontPath("AnekTelugu-Regular.ttf"));
  doc.registerFont("bold", fontPath("AnekTelugu-Bold.ttf"));
  return doc;
}

export async function drawSlips(doc: PDFKit.PDFDocument, voters: SlipVoter[], place: SlipPlace): Promise<void> {
  for (let i = 0; i < voters.length; i += SLIPS_PER_PAGE) {
    doc.addPage({ size: "A4", margin: 0 });
    voters.slice(i, i + SLIPS_PER_PAGE).forEach((voter, n) => {
      drawSlip(doc, voter, place, MARGIN + (n % COLUMNS) * CELL.width, MARGIN + Math.floor(n / COLUMNS) * CELL.height);
    });
    // Drawing is not async: let the server answer other people between pages.
    await new Promise((resolve) => setImmediate(resolve));
  }
  doc.end();
}

/**
 * Plain on purpose: unofficial slips may not carry a party name, symbol or
 * candidate, so nothing here comes from the party's own branding.
 */
function drawSlip(doc: PDFKit.PDFDocument, v: SlipVoter, place: SlipPlace, x: number, y: number): void {
  const left = x + PAD;
  const width = CELL.width - PAD * 2;
  doc.lineWidth(0.5).dash(3, { space: 2 }).rect(x, y, CELL.width, CELL.height).stroke("#999999").undash();

  let top = y + PAD - 2;
  const line = (text: string, size: number, opts: { bold?: boolean; colour?: string; step?: number } = {}) => {
    doc.font(opts.bold ? "bold" : "body").fontSize(size).fillColor(opts.colour ?? "#000000");
    doc.text(shorten(doc, text, width), left, top, { lineBreak: false });
    top += opts.step ?? size * 1.5;
  };

  line([place.constituency, v.partNo !== null ? `భాగం / Part ${v.partNo}` : null].filter(Boolean).join("  ·  "), 7, { colour: GREY });
  // Telugu letters reach far below the line, so the Telugu name gets extra room.
  line(v.nameTe || v.nameEn, 11, { bold: true, step: 18.5 });
  if (v.nameTe) line(v.nameEn, 8);
  if (v.relationName) line(`${RELATION[v.relationType ?? ""] ?? "సంరక్షకులు / Guardian"}: ${v.relationName}`, 7.5);
  line(
    [
      v.age !== null ? `వయసు / Age ${v.age}` : null,
      v.gender ? (GENDER[v.gender] ?? v.gender) : null,
      v.houseNo ? `ఇల్లు / H.No ${v.houseNo}` : null,
    ]
      .filter(Boolean)
      .join("  ·  "),
    7.5,
  );
  line(`ఓటరు కార్డు / Voter ID: ${v.epicNo ?? "—"}`, 8, { bold: true });
  line(`క్రమ సంఖ్య / Serial no: ${v.serialNo ?? "—"}`, 9.5, { bold: true, step: 13.5 });
  doc.font("bold").fontSize(7.5);
  for (const part of twoLines(doc, `బూత్ / Booth: ${place.booth}`, width)) line(part, 7.5, { bold: true });
  line([place.pollDate, place.pollHours].filter(Boolean).join("  ·  "), 7, { step: 9.5 });
  line("గుర్తింపు కార్డు తీసుకెళ్లండి. Carry a photo ID.", 6, { colour: GREY });
}

/** The booth name is what the voter needs most, so it gets a second line before it is ever cut. */
function twoLines(doc: PDFKit.PDFDocument, text: string, width: number): string[] {
  const words = text.split(/\s+/);
  let first = words.shift() ?? "";
  while (words.length > 0 && doc.widthOfString(`${first} ${words[0]}`) <= width) first += ` ${words.shift()}`;
  return words.length > 0 ? [first, words.join(" ")] : [first];
}

/** Cut to one line, so a long name can never run into the next slip. */
function shorten(doc: PDFKit.PDFDocument, text: string, width: number): string {
  if (doc.widthOfString(text) <= width) return text;
  // Cut whole Telugu letters, never between a letter and its vowel sign.
  const letters = [...new Intl.Segmenter("te", { granularity: "grapheme" }).segment(text)].map((s) => s.segment);
  while (letters.length > 1 && doc.widthOfString(`${letters.join("")}…`) > width) letters.pop();
  return `${letters.join("").trimEnd()}…`;
}
