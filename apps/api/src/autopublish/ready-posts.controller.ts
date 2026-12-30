import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { approvePostSchema, type ApprovePostDto } from "@pw/shared";
import type { AuthUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { ReadyPostsService } from "./ready-posts.service";

/** Every route works only on the posts of the person who is signed in. */
@ApiTags("ready-posts")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("ready-posts")
export class ReadyPostsController {
  constructor(private readonly readyPosts: ReadyPostsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.readyPosts.list(user.id);
  }

  @Post(":creativeId/approve")
  @HttpCode(202)
  approve(
    @CurrentUser() user: AuthUser,
    @Param("creativeId") creativeId: string,
    @Body(new ZodValidationPipe(approvePostSchema)) dto: ApprovePostDto,
  ) {
    return this.readyPosts.approve(user.id, creativeId, dto);
  }

  @Post(":creativeId/cancel")
  @HttpCode(200)
  cancel(@CurrentUser() user: AuthUser, @Param("creativeId") creativeId: string) {
    return this.readyPosts.cancel(user.id, creativeId);
  }

  @Post(":creativeId/skip")
  @HttpCode(200)
  skip(@CurrentUser() user: AuthUser, @Param("creativeId") creativeId: string) {
    return this.readyPosts.skip(user.id, creativeId);
  }
}
