import { Controller, Get, Post, Put, Param, Body, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth.types";
import { z } from "zod";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { CrisisService } from "./crisis.service";

const crisisSchema = z.object({
  title: z.string().trim().min(1).max(160),
  message: z.string().trim().min(1).max(2000),
  orgUnitId: z.string().min(1).optional(),
});

@Controller("crisis")
@UseGuards(JwtAuthGuard)
export class CrisisController {
  constructor(private readonly crisis: CrisisService) {}

  @Post()
  @UseGuards(RolesGuard)
  @Roles("hq_admin", "state_admin", "district_leader", "constituency_leader")
  activate(
    @Body(new ZodValidationPipe(crisisSchema)) body: z.output<typeof crisisSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.crisis.activate(body, user);
  }

  @Put(":id/resolve")
  @UseGuards(RolesGuard)
  @Roles("hq_admin", "state_admin", "district_leader", "constituency_leader")
  resolve(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.crisis.resolve(id, user);
  }

  @Get("active")
  listActive(@CurrentUser() user: AuthUser) {
    return this.crisis.listActive(user);
  }
}
