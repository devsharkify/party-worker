import { Body, Controller, Delete, HttpCode, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  addEventGuestSchema,
  addEventPostSchema,
  addEventTaskSchema,
  updateEventGuestSchema,
  updateEventTaskSchema,
  type AddEventGuestDto,
  type AddEventPostDto,
  type AddEventTaskDto,
  type UpdateEventGuestDto,
  type UpdateEventTaskDto,
} from "@pw/shared";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth.types";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { EventPlanService } from "./event-plan.service";

/** Planning an event. The service also checks that the event is in the leader's own area. */
@ApiTags("events")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles("booth_leader", "mandal_leader", "constituency_leader", "district_leader", "state_admin", "hq_admin")
@Controller("events/:id")
export class EventPlanController {
  constructor(private readonly plan: EventPlanService) {}

  @Post("invite")
  invite(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.plan.invite(user, id);
  }

  @Post("cancel")
  cancel(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.plan.cancel(user, id);
  }

  @Post("guests")
  addGuest(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(new ZodValidationPipe(addEventGuestSchema)) dto: AddEventGuestDto) {
    return this.plan.addGuest(user, id, dto);
  }

  @Patch("guests/:guestId")
  updateGuest(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("guestId") guestId: string,
    @Body(new ZodValidationPipe(updateEventGuestSchema)) dto: UpdateEventGuestDto,
  ) {
    return this.plan.setGuestStatus(user, id, guestId, dto.status);
  }

  @Delete("guests/:guestId")
  @HttpCode(204)
  removeGuest(@CurrentUser() user: AuthUser, @Param("id") id: string, @Param("guestId") guestId: string) {
    return this.plan.removeGuest(user, id, guestId);
  }

  @Post("tasks")
  addTask(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(new ZodValidationPipe(addEventTaskSchema)) dto: AddEventTaskDto) {
    return this.plan.addTask(user, id, dto);
  }

  @Patch("tasks/:taskId")
  updateTask(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Param("taskId") taskId: string,
    @Body(new ZodValidationPipe(updateEventTaskSchema)) dto: UpdateEventTaskDto,
  ) {
    return this.plan.setTaskDone(user, id, taskId, dto.done);
  }

  @Delete("tasks/:taskId")
  @HttpCode(204)
  removeTask(@CurrentUser() user: AuthUser, @Param("id") id: string, @Param("taskId") taskId: string) {
    return this.plan.removeTask(user, id, taskId);
  }

  @Post("posts")
  addPost(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body(new ZodValidationPipe(addEventPostSchema)) dto: AddEventPostDto) {
    return this.plan.addPost(user, id, dto);
  }

  @Delete("posts/:postId")
  @HttpCode(204)
  removePost(@CurrentUser() user: AuthUser, @Param("id") id: string, @Param("postId") postId: string) {
    return this.plan.removePost(user, id, postId);
  }
}
