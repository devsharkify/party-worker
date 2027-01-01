import { Module } from "@nestjs/common";
import { SecurityModule } from "../auth/security.module";
import { ScoringModule } from "../scoring/scoring.module";
import { OrgModule } from "../org/org.module";
import { PushModule } from "../push/push.module";
import { EventsService } from "./events.service";
import { EventsController } from "./events.controller";
import { EventPlanController } from "./event-plan.controller";
import { EventPlanService } from "./event-plan.service";

@Module({
  imports: [SecurityModule, OrgModule, ScoringModule, PushModule],
  providers: [EventsService, EventPlanService],
  controllers: [EventsController, EventPlanController],
  exports: [EventPlanService, EventsService],
})
export class EventsModule {}
