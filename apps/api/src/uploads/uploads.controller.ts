import { BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { finishUploadSchema, startUploadSchema, type FinishUploadDto, type StartUploadDto } from "@pw/shared";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth.types";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { UploadsService } from "./uploads.service";

/** Video uploads in parts. Open to every signed-in member; each sees only their own. */
@ApiTags("uploads")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("uploads")
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Post()
  start(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(startUploadSchema)) dto: StartUploadDto) {
    return this.uploads.start(user.id, dto.size);
  }

  @Put(":id/parts/:part")
  putPart(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("part", ParseIntPipe) part: number,
    @Body() data: unknown,
  ) {
    if (!Buffer.isBuffer(data)) throw new BadRequestException("Send the part as application/octet-stream.");
    return this.uploads.putPart(user.id, id, part, data);
  }

  @Post(":id/finish")
  finish(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(finishUploadSchema)) dto: FinishUploadDto,
  ) {
    return this.uploads.finish(user.id, id, dto);
  }

  @Get(":id")
  status(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.uploads.status(user.id, id);
  }

  @Delete(":id")
  cancel(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.uploads.cancel(user.id, id);
  }
}
