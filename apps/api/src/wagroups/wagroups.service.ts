import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { OrgService } from "../org/org.service";
import type { AuthUser } from "../auth/auth.types";

@Injectable()
export class WaGroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
  ) {}

  async upsert(actor: AuthUser, orgUnitId: string, link: string, label?: string) {
    await this.org.assertManages(actor, orgUnitId);
    return this.prisma.waGroup.upsert({
      where: { orgUnitId },
      create: { orgUnitId, link, label: label ?? null },
      update: { link, label: label ?? undefined },
    });
  }

  async getForUnit(actor: AuthUser, orgUnitId: string) {
    await this.org.assertCanSee(actor, orgUnitId);
    return this.prisma.waGroup.findUnique({ where: { orgUnitId } });
  }

  async getChain(actor: AuthUser, orgUnitId: string) {
    await this.org.assertCanSee(actor, orgUnitId);
    const chain = (await this.org.getAncestorChain(orgUnitId)).map((u) => u.id);
    return this.prisma.waGroup.findMany({ where: { orgUnitId: { in: chain } } });
  }
}
