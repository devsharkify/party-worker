import { Controller, Get, Post, Patch, Param, Body, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth.types";
import { z } from "zod";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { optionalText } from "../common/zod-fields";
import { CanvassRoutesService, type AssignRouteDto, type CreateRouteDto } from "./canvass-routes.service";

const createRouteSchema = z.object({
  boothId: z.string().min(1),
  name: z.string().trim().min(1).max(160),
  areas: z
    .array(
      z.object({
        address: z.string().trim().min(1).max(300),
        landmark: optionalText(200),
        priority: z.number().int().min(0).max(1000),
      }),
    )
    .min(1)
    .max(200),
});
const assignRouteSchema = z.object({ workerId: z.string().min(1) });

@Controller("canvass-routes")
@UseGuards(JwtAuthGuard)
export class CanvassRoutesController {
  constructor(private readonly service: CanvassRoutesService) {}

  /** Admin: create a canvassing route for a booth */
  @Post()
  @UseGuards(RolesGuard)
  @Roles("hq_admin", "state_admin", "district_leader", "constituency_leader", "mandal_leader", "booth_leader")
  create(@Body(new ZodValidationPipe(createRouteSchema)) body: CreateRouteDto, @CurrentUser() user: AuthUser) {
    return this.service.create(body, user);
  }

  /** Get all routes for a booth */
  @Get("booth/:boothId")
  listByBooth(@CurrentUser() user: AuthUser, @Param("boothId") boothId: string) {
    return this.service.listByBooth(user, boothId);
  }

  /** Admin: assign route to a worker */
  @Patch(":id/assign")
  @UseGuards(RolesGuard)
  @Roles("hq_admin", "state_admin", "district_leader", "constituency_leader", "mandal_leader", "booth_leader")
  assign(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(assignRouteSchema)) body: AssignRouteDto,
  ) {
    return this.service.assign(user, id, body);
  }

  /** Worker: mark their assigned route as completed */
  @Patch(":id/complete")
  complete(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.service.complete(id, user.id);
  }
}
