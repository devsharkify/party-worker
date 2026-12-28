import { Controller, Get, Put, Body, Param, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth.types";
import { z } from "zod";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { optionalText } from "../common/zod-fields";
import { WaGroupsService } from "./wagroups.service";

/** Workers tap this link, so only real WhatsApp group invites are accepted. */
export const waGroupSchema = z.object({
  link: z
    .string()
    .trim()
    .regex(/^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9/_-]+(\?[^\s<>"]*)?$/, "Must be a https://chat.whatsapp.com/ invite link"),
  label: optionalText(120),
});

@Controller("wa-groups")
@UseGuards(JwtAuthGuard)
export class WaGroupsController {
  constructor(private readonly waGroups: WaGroupsService) {}

  @Put(":orgUnitId")
  @UseGuards(RolesGuard)
  @Roles("hq_admin", "state_admin", "district_leader", "constituency_leader", "mandal_leader", "booth_leader")
  upsert(
    @CurrentUser() user: AuthUser,
    @Param("orgUnitId") orgUnitId: string,
    @Body(new ZodValidationPipe(waGroupSchema)) body: z.output<typeof waGroupSchema>,
  ) {
    return this.waGroups.upsert(user, orgUnitId, body.link, body.label);
  }

  @Get(":orgUnitId")
  getForUnit(@CurrentUser() user: AuthUser, @Param("orgUnitId") orgUnitId: string) {
    return this.waGroups.getForUnit(user, orgUnitId);
  }

  @Get(":orgUnitId/chain")
  getChain(@CurrentUser() user: AuthUser, @Param("orgUnitId") orgUnitId: string) {
    return this.waGroups.getChain(user, orgUnitId);
  }
}
