import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { sendToWorkersSchema, type SendToWorkersDto } from "@pw/shared";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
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
  start(@Param("id") id: string, @Body(new ZodValidationPipe(sendToWorkersSchema)) dto: SendToWorkersDto) {
    return this.autoPublish.start(id, dto);
  }

  @Delete()
  stop(@Param("id") id: string) {
    return this.autoPublish.stop(id);
  }
}
