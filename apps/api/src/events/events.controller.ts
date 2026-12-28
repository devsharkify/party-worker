import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  checkInEventSchema,
  createEventSchema,
  updateEventSchema,
  rsvpEventSchema,
  type CheckInEventDto,
  type CreateEventDto,
  type UpdateEventDto,
  type RsvpEventDto,
} from "@pw/shared";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { RolesGuard } from "../auth/roles.guard";
import { Roles } from "../auth/roles.decorator";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth.types";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { EventsService } from "./events.service";

const LEADERS = ["booth_leader", "mandal_leader", "constituency_leader", "district_leader", "state_admin", "hq_admin"] as const;

@ApiTags("events")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("events")
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.events.listUpcoming(user);
  }

  @Get("past")
  past(@CurrentUser() user: AuthUser) {
    return this.events.listPast(user);
  }

  @Get(":id")
  detail(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.events.getDetail(user, id);
  }

  /** Leaders create events for their own area; HQ and state also for the whole party. */
  @Post()
  @UseGuards(RolesGuard)
  @Roles(...LEADERS)
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createEventSchema)) dto: CreateEventDto) {
    return this.events.create(user, dto);
  }

  @Patch(":id")
  @UseGuards(RolesGuard)
  @Roles(...LEADERS)
  updateEvent(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(updateEventSchema)) dto: UpdateEventDto,
  ) {
    return this.events.update(user, id, dto);
  }

  /** HQ and state only; leaders cancel instead, which keeps the record. */
  @Delete(":id")
  @HttpCode(204)
  @UseGuards(RolesGuard)
  @Roles("state_admin", "hq_admin")
  deleteEvent(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.events.delete(user, id);
  }

  @Post(":id/rsvp")
  rsvp(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(rsvpEventSchema)) dto: RsvpEventDto,
  ) {
    return this.events.rsvp(user, id, dto.status);
  }

  @Post(":id/checkin")
  checkIn(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(checkInEventSchema)) dto: CheckInEventDto,
  ) {
    return this.events.checkIn(user, id, dto.qrToken, dto.lat, dto.lng, dto.photoKey);
  }

  /** Leader/admin: attendance list for an event. */
  @Get(":id/attendance")
  @UseGuards(RolesGuard)
  @Roles(...LEADERS)
  getAttendance(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.events.getAttendance(user, id);
  }
}
