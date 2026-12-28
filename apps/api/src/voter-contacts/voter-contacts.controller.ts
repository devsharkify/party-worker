import { Controller, Get, Post, Param, Body, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AuthUser } from "../auth/auth.types";
import { z } from "zod";
import { ZodValidationPipe } from "../common/zod-validation.pipe";
import { dateString, optionalText } from "../common/zod-fields";
import { VoterContactsService } from "./voter-contacts.service";

const createContactSchema = z.object({
  boothId: z.string().min(1).optional(),
  voterName: z.string().trim().min(1).max(160),
  voterPhone: optionalText(20),
  address: optionalText(400),
  sentiment: z.enum(["positive", "neutral", "negative", "undecided"]),
  issue: optionalText(300),
  notes: optionalText(2000),
  contactedAt: dateString.optional(),
});

@Controller("voter-contacts")
@UseGuards(JwtAuthGuard)
export class VoterContactsController {
  constructor(private readonly service: VoterContactsService) {}

  @Post()
  create(@Body(new ZodValidationPipe(createContactSchema)) body: z.output<typeof createContactSchema>, @CurrentUser() user: AuthUser) {
    return this.service.create(body, user);
  }

  @Get("mine")
  mine(@CurrentUser() user: AuthUser) {
    return this.service.mine(user.id);
  }

  @Get("booth/:boothId/stats")
  boothStats(@CurrentUser() user: AuthUser, @Param("boothId") boothId: string) {
    return this.service.boothStats(user, boothId);
  }
}
