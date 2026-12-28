import { Controller, Get, Post, Body, UseGuards, Query } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth.types";
import { z } from "zod";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { optionalText } from "../common/zod-fields";
import { clampLimit } from "../common/limits";
import { ContactsService } from "./contacts.service";

const contactSchema = z.object({
  /** Chosen by the phone, so an entry sent twice is saved once. */
  clientId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(160),
  phone: optionalText(20),
  address: optionalText(400),
  notes: optionalText(2000),
});

@Controller("contacts")
@UseGuards(JwtAuthGuard)
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @Post()
  register(
    @Body(new ZodValidationPipe(contactSchema)) body: z.output<typeof contactSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.contacts.register(body, user.id);
  }

  @Get()
  list(@CurrentUser() user: AuthUser, @Query("limit") limit?: string) {
    return this.contacts.list(user.id, clampLimit(limit, 50, 200));
  }

  @Get("unit-count")
  unitCount(
    @CurrentUser() user: AuthUser,
    @Query("orgUnitId", new ZodValidationPipe(z.string().min(1))) orgUnitId: string,
  ) {
    return this.contacts.unitCount(user, orgUnitId);
  }
}
