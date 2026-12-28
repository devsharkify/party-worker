import { ForbiddenException, Injectable } from "@nestjs/common";
import type { AuthUser } from "../auth/auth.types";
import { PrismaService } from "../prisma/prisma.service";
import { VotersService } from "../voters/voters.service";
import { checkWorker, collectAreaFacts, phoneKey, type CheckSurvey } from "./survey-checks";

const MAX_CHECKED = 50_000;
const MAX_PINS = 5_000;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 365;
const DAY_MS = 24 * 3600_000;

/**
 * Questions that count towards "mostly blank". Religion and caste are left out:
 * a family may refuse them, and workers must not feel pushed to fill them in.
 */
const COUNTED_ANSWERS = [
  "mobile",
  "address",
  "currentPartySupport",
  "supportLevel",
  "servicesReceived",
  "incomeRange",
  "mainOccupation",
  "housingType",
  "issues",
] as const;

export type PinColour = "green" | "yellow" | "red" | "grey";

const PIN_COLOUR: Record<string, PinColour> = {
  strong: "green",
  leaning: "green",
  neutral: "yellow",
  opposed: "red",
};

/** Same house: the voter's house when linked to the roll, else the name given. */
function houseKey(s: {
  boothId: string;
  householdName: string;
  voterId: string | null;
  voter: { houseNo: string | null } | null;
}): string {
  if (s.voter?.houseNo) return `${s.boothId}|h|${s.voter.houseNo.trim().toUpperCase()}`;
  if (s.voterId) return `${s.boothId}|v|${s.voterId}`;
  return `${s.boothId}|n|${s.householdName.trim().toLowerCase().replace(/\s+/g, " ")}`;
}

@Injectable()
export class SurveyInsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly voters: VotersService,
  ) {}

  /** Workers whose surveys look wrong, most serious first. */
  async checks(actor: AuthUser, q: { orgUnitId?: string; days?: number }) {
    const scope = await this.voters.resolveScope(actor);
    if (!scope.canImport) throw new ForbiddenException("Only leaders can check surveys.");
    const unitIds = await this.voters.queryUnitIds(actor, q.orgUnitId);
    const days = Math.min(MAX_DAYS, Math.max(1, Math.floor(Number(q.days)) || DEFAULT_DAYS));
    const rows = await this.prisma.voterSurvey.findMany({
      where: {
        visitDate: { gte: new Date(Date.now() - days * DAY_MS) },
        ...(unitIds ? { boothId: { in: unitIds } } : {}),
      },
      orderBy: { visitDate: "desc" },
      take: MAX_CHECKED + 1,
      include: {
        voter: { select: { houseNo: true } },
        worker: { select: { name: true, orgUnit: { select: { name: true } } } },
      },
    });
    const isPartial = rows.length > MAX_CHECKED;
    const used = isPartial ? rows.slice(0, MAX_CHECKED) : rows;

    const surveys = used.map(
      (r): CheckSurvey => ({
        id: r.id,
        workerId: r.workerId,
        boothId: r.boothId,
        houseKey: houseKey(r),
        householdName: r.householdName,
        phone: phoneKey(r.mobile),
        latitude: r.latitude,
        longitude: r.longitude,
        visitDate: r.visitDate,
        blankShare: COUNTED_ANSWERS.filter((k) => !r[k]?.trim()).length / COUNTED_ANSWERS.length,
      }),
    );
    const area = collectAreaFacts(surveys);
    const byWorker = new Map<string, CheckSurvey[]>();
    for (const s of surveys) byWorker.set(s.workerId, [...(byWorker.get(s.workerId) ?? []), s]);
    const people = new Map(used.map((r) => [r.workerId, r.worker]));

    const workers = [...byWorker.entries()]
      .map(([workerId, own]) => ({
        workerId,
        name: people.get(workerId)!.name,
        unitName: people.get(workerId)!.orgUnit.name,
        surveys: own.length,
        flags: checkWorker(own, area).map(({ surveyIds, ...f }) => ({ ...f, surveys: surveyIds.length })),
      }))
      .filter((w) => w.flags.length > 0)
      .sort((a, b) => {
        const weight = (w: typeof a) => w.flags.reduce((n, f) => n + (f.severity === "high" ? 10 : 1), 0);
        return weight(b) - weight(a) || b.surveys - a.surveys;
      });

    this.voters.log(actor.id, "survey_checks", { orgUnitId: q.orgUnitId });
    return { days, checkedSurveys: surveys.length, checkedWorkers: byWorker.size, isPartial, workers };
  }

  /** Newest survey of each house that has a location. */
  async map(actor: AuthUser, orgUnitId?: string) {
    const unitIds = await this.voters.queryUnitIds(actor, orgUnitId);
    const rows = await this.prisma.voterSurvey.findMany({
      where: {
        latitude: { not: null },
        longitude: { not: null },
        ...(unitIds ? { boothId: { in: unitIds } } : {}),
      },
      orderBy: { visitDate: "desc" },
      take: MAX_PINS + 1,
      select: {
        id: true,
        boothId: true,
        voterId: true,
        householdName: true,
        supportLevel: true,
        latitude: true,
        longitude: true,
        visitDate: true,
        voter: { select: { houseNo: true } },
        booth: { select: { name: true } },
        worker: { select: { name: true } },
      },
    });
    const seen = new Set<string>();
    const pins = rows.slice(0, MAX_PINS).flatMap((r) => {
      const key = houseKey(r);
      if (seen.has(key)) return [];
      seen.add(key);
      return [
        {
          id: r.id,
          name: r.householdName,
          houseNo: r.voter?.houseNo ?? null,
          boothName: r.booth.name,
          workerName: r.worker.name,
          visitDate: r.visitDate,
          colour: PIN_COLOUR[r.supportLevel ?? ""] ?? ("grey" as const),
          lat: r.latitude!,
          lng: r.longitude!,
        },
      ];
    });
    this.voters.log(actor.id, "survey_map", { orgUnitId });
    return { pins, isPartial: rows.length > MAX_PINS };
  }
}
