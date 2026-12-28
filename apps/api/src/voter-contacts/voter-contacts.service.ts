import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { OrgService } from "../org/org.service";
import type { AuthUser } from "../auth/auth.types";

export interface CreateVoterContactDto {
  /** Defaults to the worker's own unit; the phone app never sends it. */
  boothId?: string;
  voterName: string;
  voterPhone?: string;
  address?: string;
  sentiment: "positive" | "neutral" | "negative" | "undecided";
  issue?: string;
  notes?: string;
  contactedAt?: string;
}

@Injectable()
export class VoterContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
  ) {}

  async create(dto: CreateVoterContactDto, actor: AuthUser) {
    const boothId = dto.boothId ?? (await this.org.unitOf(actor.id));
    await this.org.assertManages(actor, boothId);
    return this.prisma.voterContact.create({
      data: {
        workerId: actor.id,
        boothId,
        voterName: dto.voterName,
        voterPhone: dto.voterPhone ?? null,
        address: dto.address ?? null,
        sentiment: dto.sentiment,
        issue: dto.issue ?? null,
        notes: dto.notes ?? null,
        contactedAt: dto.contactedAt ? new Date(dto.contactedAt) : undefined,
      },
    });
  }

  mine(workerId: string) {
    return this.prisma.voterContact.findMany({
      where: { workerId },
      orderBy: { contactedAt: "desc" },
      take: 100,
    });
  }

  async boothStats(actor: AuthUser, boothId: string) {
    await this.org.assertManages(actor, boothId);
    const contacts = await this.prisma.voterContact.findMany({
      where: { boothId },
      select: { sentiment: true },
    });

    const total = contacts.length;
    const tally = { positive: 0, neutral: 0, negative: 0, undecided: 0 };
    for (const c of contacts) {
      if (c.sentiment in tally) {
        tally[c.sentiment as keyof typeof tally]++;
      }
    }

    return { boothId, total, sentimentBreakdown: tally };
  }
}
