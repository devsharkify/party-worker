import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { AuthUser } from "../auth/auth.types";
import { PrismaService } from "../prisma/prisma.service";
import { VotersService } from "../voters/voters.service";

const PAGE_SIZE = 50;
/** Two constituencies take about two seconds; the whole state would hold up everyone else. */
const MAX_AREA_VOTERS = 600_000;
/** Junk house numbers ("NA", "0") put half a booth in one "house". */
const MAX_HOUSE_VOTERS = 40;

export interface RevisitHouse {
  key: string;
  boothId: string;
  boothName: string;
  houseNo: string | null;
  /** The oldest voter of the house, or the name given in the survey. */
  name: string;
  nameTe: string | null;
  /** Opens the voter page; null for a survey not linked to the roll. */
  voterId: string | null;
  green: number;
  yellow: number;
  red: number;
  reason: "split" | "undecided";
  lastVisitAt: Date | null;
}

@Injectable()
export class RevisitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly voters: VotersService,
  ) {}

  /**
   * Houses worth another visit: undecided, or with people on both sides.
   * Never visited comes first, then the longest wait.
   */
  async list(actor: AuthUser, q: { orgUnitId?: string; page?: number }) {
    const unitIds = await this.voters.queryUnitIds(actor, q.orgUnitId);
    const size = await this.prisma.voter.count({
      where: unitIds ? { boothId: { in: unitIds } } : {},
      take: MAX_AREA_VOTERS + 1,
    });
    if (size > MAX_AREA_VOTERS) throw new BadRequestException("This area is too big. Choose a constituency or a booth.");
    const page = Math.max(1, Math.floor(Number(q.page)) || 1);
    const inArea = (column: Prisma.Sql) => (unitIds ? Prisma.sql`${column} = ANY(${unitIds})` : Prisma.sql`TRUE`);

    const rows = await this.prisma.$queryRaw<RevisitHouse[]>`
      WITH last_survey AS (
        SELECT DISTINCT ON (s."voterId") s."voterId", s."supportLevel", s."visitDate"
        FROM "VoterSurvey" s
        WHERE s."voterId" IS NOT NULL AND ${inArea(Prisma.sql`s."boothId"`)}
        ORDER BY s."voterId", s."visitDate" DESC
      ),
      people AS (
        SELECT v.id, v."boothId", upper(trim(v."houseNo")) AS house, v."nameEn", v."nameTe", v.age,
          -- What the worker marked wins; an unmarked voter counts by the last survey.
          CASE
            WHEN v."votingStatus" <> 'unmarked' THEN v."votingStatus"
            WHEN s."supportLevel" IN ('strong', 'leaning') THEN 'green'
            WHEN s."supportLevel" = 'neutral' THEN 'yellow'
            WHEN s."supportLevel" = 'opposed' THEN 'red'
          END AS side,
          s."visitDate"
        FROM "Voter" v
        LEFT JOIN last_survey s ON s."voterId" = v.id
        WHERE ${inArea(Prisma.sql`v."boothId"`)} AND v."houseNo" ~ '[1-9]'
      ),
      roll_houses AS (
        SELECT "boothId", house,
          (array_agg("nameEn" ORDER BY age DESC NULLS LAST, id))[1] AS name,
          (array_agg("nameTe" ORDER BY age DESC NULLS LAST, id))[1] AS "nameTe",
          (array_agg(id ORDER BY age DESC NULLS LAST, id))[1] AS "voterId",
          array_agg(id) AS ids,
          count(*) FILTER (WHERE side = 'green')::int AS green,
          count(*) FILTER (WHERE side = 'yellow')::int AS yellow,
          count(*) FILTER (WHERE side = 'red')::int AS red,
          max("visitDate") AS surveyed
        FROM people
        GROUP BY "boothId", house
        HAVING count(*) <= ${MAX_HOUSE_VOTERS}
          AND (count(*) FILTER (WHERE side = 'yellow') > 0
            OR (count(*) FILTER (WHERE side = 'green') > 0 AND count(*) FILTER (WHERE side = 'red') > 0))
      ),
      loose_surveys AS (
        SELECT DISTINCT ON (s."boothId", lower(trim(s."householdName")))
          s.id, s."boothId", s."householdName", s."supportLevel", s."visitDate"
        FROM "VoterSurvey" s
        WHERE s."voterId" IS NULL AND ${inArea(Prisma.sql`s."boothId"`)}
        ORDER BY s."boothId", lower(trim(s."householdName")), s."visitDate" DESC
      ),
      found AS (
        SELECT h."boothId" || '|' || h.house AS key, h."boothId", h.house AS "houseNo", h.name, h."nameTe",
          h."voterId", h.green, h.yellow, h.red,
          CASE WHEN h.green > 0 AND h.red > 0 THEN 'split' ELSE 'undecided' END AS reason,
          GREATEST(h.surveyed, (SELECT max(c."createdAt") FROM "VoterChange" c WHERE c."voterId" = ANY(h.ids))) AS "lastVisitAt"
        FROM roll_houses h
        UNION ALL
        SELECT l.id, l."boothId", NULL, l."householdName", NULL, NULL, 0, 1, 0, 'undecided', l."visitDate"
        FROM loose_surveys l
        WHERE l."supportLevel" = 'neutral'
      )
      SELECT f.*, o.name AS "boothName"
      FROM found f JOIN "OrgUnit" o ON o.id = f."boothId"
      ORDER BY f."lastVisitAt" ASC NULLS FIRST, f.key
      LIMIT ${PAGE_SIZE + 1} OFFSET ${(page - 1) * PAGE_SIZE}`;

    this.voters.log(actor.id, "revisit_list", { orgUnitId: q.orgUnitId });
    return { items: rows.slice(0, PAGE_SIZE), page, hasMore: rows.length > PAGE_SIZE };
  }
}
