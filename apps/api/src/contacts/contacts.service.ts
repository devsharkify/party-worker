import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { OrgService } from "../org/org.service";
import type { AuthUser } from "../auth/auth.types";
import { ScoringService } from "../scoring/scoring.service";
import { createOnce } from "../common/create-once";

const CONTACT_POINTS = 5;

@Injectable()
export class ContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scoring: ScoringService,
    private readonly org: OrgService,
  ) {}

  async register(
    dto: { clientId?: string; name: string; phone?: string; address?: string; notes?: string },
    userId: string,
  ) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { orgUnitId: true } });
    const contact = await createOnce(
      () =>
        this.prisma.contact.create({
          data: {
            ...(dto.clientId ? { id: dto.clientId } : {}),
            name: dto.name,
            phone: dto.phone ?? null,
            address: dto.address ?? null,
            notes: dto.notes ?? null,
            registeredById: userId,
            orgUnitId: user.orgUnitId,
          },
        }),
      async () =>
        dto.clientId
          ? this.prisma.contact.findFirst({ where: { id: dto.clientId, registeredById: userId } })
          : null,
    );
    void this.scoring
      .awardOnce(userId, "contact_register" as any, CONTACT_POINTS, { field: "contactId", value: contact.id })
      .catch(() => undefined);
    return contact;
  }

  async list(userId: string, limit = 50) {
    return this.prisma.contact.findMany({
      where: { registeredById: userId },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  }

  async unitCount(actor: AuthUser, orgUnitId: string): Promise<{ orgUnitId: string; total: number }> {
    await this.org.assertManages(actor, orgUnitId);
    const total = await this.prisma.contact.count({ where: { orgUnitId } });
    return { orgUnitId, total };
  }
}
