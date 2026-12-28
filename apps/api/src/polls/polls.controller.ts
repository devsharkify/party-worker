import { Controller, Get, Post, Param, Body, Query, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth.types";
import { z } from "zod";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { futureDateString, optionalText } from "../common/zod-fields";
import { PollsService } from "./polls.service";

const createPollSchema = z.object({
  question: z.string().trim().min(1).max(300),
  optionA: optionalText(120),
  optionB: optionalText(120),
  orgUnitId: z.string().min(1).optional(),
  endsAt: futureDateString,
});
const choiceSchema = z.enum(["A", "B"]);

@Controller("polls")
@UseGuards(JwtAuthGuard)
export class PollsController {
  constructor(private readonly polls: PollsService) {}

  @Post()
  @UseGuards(RolesGuard)
  @Roles("hq_admin", "state_admin", "district_leader", "constituency_leader", "mandal_leader", "booth_leader")
  create(@Body(new ZodValidationPipe(createPollSchema)) body: z.output<typeof createPollSchema>, @CurrentUser() user: AuthUser) {
    return this.polls.create(body, user);
  }

  @Get()
  list(@CurrentUser() user: AuthUser, @Query("orgUnitId") orgUnitId?: string) {
    return this.polls.list(user, orgUnitId);
  }

  @Get("all")
  @UseGuards(RolesGuard)
  @Roles("hq_admin", "state_admin")
  listAll() {
    return this.polls.listAll();
  }

  @Get(":id/results")
  results(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.polls.results(id, user);
  }

  @Post(":id/vote")
  vote(@Param("id") id: string, @Body("choice", new ZodValidationPipe(choiceSchema)) choice: "A" | "B", @CurrentUser() user: AuthUser) {
    return this.polls.vote(id, user, choice);
  }
}
