import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  createElectionContactSchema,
  createElectionSchema,
  updateElectionContactSchema,
  updateElectionSchema,
  type CreateElectionContactDto,
  type CreateElectionDto,
  type UpdateElectionContactDto,
  type UpdateElectionDto,
} from "@pw/shared";
import type { AuthUser } from "../auth/auth.types";
import { CurrentUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { Roles } from "../auth/roles.decorator";
import { RolesGuard } from "../auth/roles.guard";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { ElectionContactsService } from "./election-contacts.service";
import { ElectionsService } from "./elections.service";

@ApiTags("elections")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("elections")
export class ElectionsController {
  constructor(
    private readonly elections: ElectionsService,
    private readonly contacts: ElectionContactsService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.elections.listFor(user);
  }

  /** HQ: every election, finished ones too, with the party-wide contact counts. */
  @Get("all")
  @UseGuards(RolesGuard)
  @Roles("hq_admin", "state_admin")
  all() {
    return this.elections.listAll();
  }

  /** Polling date to print on a voter slip of this booth, when one is known. */
  @Get("poll-day")
  pollDay(@CurrentUser() user: AuthUser, @Query("boothId") boothId?: string) {
    return this.elections.pollDay(user, boothId ?? "");
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles("hq_admin", "state_admin")
  create(@Body(new ZodValidationPipe(createElectionSchema)) dto: CreateElectionDto) {
    return this.elections.create(dto);
  }

  @Patch("contacts/:contactId")
  updateContact(
    @CurrentUser() user: AuthUser,
    @Param("contactId") id: string,
    @Body(new ZodValidationPipe(updateElectionContactSchema)) dto: UpdateElectionContactDto,
  ) {
    return this.contacts.update(user, id, dto);
  }

  @Delete("contacts/:contactId")
  removeContact(@CurrentUser() user: AuthUser, @Param("contactId") id: string) {
    return this.contacts.remove(user, id);
  }

  @Get(":id")
  detail(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.elections.detail(user, id);
  }

  @Patch(":id")
  @UseGuards(RolesGuard)
  @Roles("hq_admin", "state_admin")
  update(@Param("id") id: string, @Body(new ZodValidationPipe(updateElectionSchema)) dto: UpdateElectionDto) {
    return this.elections.update(id, dto);
  }

  @Get(":id/contacts")
  listContacts(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Query("q") q?: string,
    @Query("status") status?: string,
    @Query("page") page?: string,
  ) {
    return this.contacts.list(user, id, { q, status, page });
  }

  @Post(":id/contacts")
  addContact(
    @CurrentUser() user: AuthUser,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(createElectionContactSchema)) dto: CreateElectionContactDto,
  ) {
    return this.contacts.add(user, id, dto);
  }
}
