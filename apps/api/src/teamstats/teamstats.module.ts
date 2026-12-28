import { Module } from "@nestjs/common";
import { SecurityModule } from "../auth/security.module";
import { OrgModule } from "../org/org.module";
import { TeamStatsService } from "./teamstats.service";
import { LeagueService } from "./league.service";
import { TeamStatsController } from "./teamstats.controller";

@Module({
  imports: [SecurityModule, OrgModule],
  providers: [TeamStatsService, LeagueService],
  controllers: [TeamStatsController],
  exports: [TeamStatsService],
})
export class TeamStatsModule {}
