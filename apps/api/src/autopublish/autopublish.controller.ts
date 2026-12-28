import { Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { AutoPublishService } from "./autopublish.service";

@ApiTags("creatives")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("hq_admin", "state_admin")
@Controller("creatives/:id/publish-all")
export class AutoPublishController {
  constructor(private readonly autoPublish: AutoPublishService) {}

  @Get()
  status(@Param("id") id: string) {
    return this.autoPublish.status(id);
  }

  @Post()
  @HttpCode(202)
  start(@Param("id") id: string) {
    return this.autoPublish.start(id);
  }

  @Delete()
  stop(@Param("id") id: string) {
    return this.autoPublish.stop(id);
  }
}
