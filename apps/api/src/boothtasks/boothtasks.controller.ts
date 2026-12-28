import { Controller, Get, Post, Param, Body, UseGuards, Query } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth.types";
import { z } from "zod";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { dateString, optionalText } from "../common/zod-fields";
import { BoothTasksService } from "./boothtasks.service";

const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: optionalText(2000),
  assignedToId: z.string().min(1).optional(),
  dueAt: dateString.optional(),
  orgUnitId: z.string().min(1),
});
const unitIdSchema = z.string().min(1, "orgUnitId is required");
const noteSchema = optionalText(1000);

@Controller("booth-tasks")
@UseGuards(JwtAuthGuard)
export class BoothTasksController {
  constructor(private readonly tasks: BoothTasksService) {}

  @Post()
  @UseGuards(RolesGuard)
  @Roles("hq_admin", "state_admin", "district_leader", "constituency_leader", "mandal_leader", "booth_leader")
  create(
    @Body(new ZodValidationPipe(createTaskSchema)) body: z.output<typeof createTaskSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tasks.create(body, user, body.orgUnitId);
  }

  @Get()
  @UseGuards(RolesGuard)
  @Roles("booth_leader", "mandal_leader", "constituency_leader", "district_leader", "state_admin", "hq_admin")
  list(@CurrentUser() user: AuthUser, @Query("orgUnitId", new ZodValidationPipe(unitIdSchema)) orgUnitId: string) {
    return this.tasks.list(user, orgUnitId);
  }

  @Get("mine")
  myTasks(@CurrentUser() user: AuthUser) {
    return this.tasks.myTasks(user.id);
  }

  @Post(":id/complete")
  complete(@Param("id") id: string, @Body("note", new ZodValidationPipe(noteSchema)) note: string | undefined, @CurrentUser() user: AuthUser) {
    return this.tasks.complete(id, user.id, note);
  }

  @Get("report")
  @UseGuards(RolesGuard)
  @Roles("booth_leader", "mandal_leader", "constituency_leader", "district_leader", "state_admin", "hq_admin")
  report(@CurrentUser() user: AuthUser, @Query("orgUnitId", new ZodValidationPipe(unitIdSchema)) orgUnitId: string) {
    return this.tasks.report(user, orgUnitId);
  }
}
