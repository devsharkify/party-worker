import { Module } from "@nestjs/common";
import { SecurityModule } from "../auth/security.module";
import { OrgModule } from "../org/org.module";
import { VotersModule } from "../voters/voters.module";
import { ExportService } from "./export.service";
import { RevisitService } from "./revisit.service";
import { SlipsService } from "./slips.service";
import { SurveyInsightsService } from "./survey-insights.service";
import { VoterToolsController } from "./voter-tools.controller";

@Module({
  imports: [SecurityModule, OrgModule, VotersModule],
  providers: [SlipsService, SurveyInsightsService, RevisitService, ExportService],
  controllers: [VoterToolsController],
})
export class VoterToolsModule {}
