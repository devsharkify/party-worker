import { Module } from "@nestjs/common";
import { SecurityModule } from "../auth/security.module";
import { ScoringModule } from "../scoring/scoring.module";
import { OrgModule } from "../org/org.module";
import { PushModule } from "../push/push.module";
import { EventsService } from "./events.service";
import { EventsController } from "./events.controller";

@Module({
  imports: [SecurityModule, OrgModule, ScoringModule, PushModule],
  providers: [EventsService],
  controllers: [EventsController],
  exports: [EventsService],
})
export class EventsModule {}
