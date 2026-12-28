import type { Readable } from "node:stream";
import { Controller, Get, Query, StreamableFile, UseGuards } from "@nestjs/common";
import { z } from "zod";
import type { AuthUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RateLimit, RateLimitGuard } from "../auth/rate-limit.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { VotersService } from "../voters/voters.service";
import { ExportService } from "./export.service";
import { RevisitService } from "./revisit.service";
import { SlipsService } from "./slips.service";
import { SurveyInsightsService } from "./survey-insights.service";

const unitId = z.string().min(1).max(60);
const areaQuery = z.object({
  orgUnitId: unitId.optional(),
  days: z.coerce.number().int().min(1).max(365).optional(),
  page: z.coerce.number().int().min(1).max(10_000).optional(),
});
type AreaQuery = z.infer<typeof areaQuery>;

const slipsQuery = z.object({
  boothId: unitId,
  pollDate: z.string().trim().max(40).optional(),
  pollHours: z.string().trim().max(40).optional(),
});
const packQuery = z.object({ boothId: unitId });

const FILE_LIMIT = { limit: 30, windowMs: 10 * 60_000 };
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function file(stream: Readable, filename: string, type: string): StreamableFile {
  return new StreamableFile(stream, { type, disposition: `attachment; filename="${filename}"` });
}

/** Tools on top of the voter list: slips, checks, revisits, map and downloads. */
@Controller("voters")
@UseGuards(JwtAuthGuard)
export class VoterToolsController {
  constructor(
    private readonly voters: VotersService,
    private readonly slips: SlipsService,
    private readonly insights: SurveyInsightsService,
    private readonly revisits: RevisitService,
    private readonly exports: ExportService,
  ) {}

  @Get("slips")
  @UseGuards(RateLimitGuard)
  @RateLimit(FILE_LIMIT)
  async slipsPdf(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(slipsQuery)) q: z.infer<typeof slipsQuery>) {
    const { doc, filename } = await this.slips.boothPdf(user, q);
    return file(doc as unknown as Readable, filename, "application/pdf");
  }

  @Get("survey-checks")
  surveyChecks(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(areaQuery)) q: AreaQuery) {
    return this.insights.checks(user, q);
  }

  @Get("survey-map")
  surveyMap(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(areaQuery)) q: AreaQuery) {
    return this.insights.map(user, q.orgUnitId);
  }

  @Get("revisit")
  revisit(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(areaQuery)) q: AreaQuery) {
    return this.revisits.list(user, q);
  }

  @Get("pack")
  pack(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(packQuery)) q: z.infer<typeof packQuery>) {
    return this.voters.boothPack(user, q.boothId);
  }

  @Get("export/voters")
  @UseGuards(RateLimitGuard)
  @RateLimit(FILE_LIMIT)
  async exportVoters(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(areaQuery)) q: AreaQuery) {
    const { stream, filename } = await this.exports.votersFile(user, q.orgUnitId);
    return file(stream, filename, XLSX);
  }

  @Get("export/surveys")
  @UseGuards(RateLimitGuard)
  @RateLimit(FILE_LIMIT)
  async exportSurveys(@CurrentUser() user: AuthUser, @Query(new ZodValidationPipe(areaQuery)) q: AreaQuery) {
    const { stream, filename } = await this.exports.surveysFile(user, q.orgUnitId);
    return file(stream, filename, XLSX);
  }
}
