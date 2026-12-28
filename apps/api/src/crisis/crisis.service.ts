import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { PushService } from "../push/push.service";
import { isGlobalRole, OrgService } from "../org/org.service";
import type { AuthUser } from "../auth/auth.types";

@Injectable()
export class CrisisService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
    private readonly org: OrgService,
  ) {}

  async activate(dto: { title: string; message: string; orgUnitId?: string }, actor: AuthUser) {
    // Only HQ/state may alert everyone; other leaders alert their own area.
    const orgUnitId =
      dto.orgUnitId ?? (isGlobalRole(actor.role) ? null : await this.org.unitOf(actor.id));
    if (orgUnitId) await this.org.assertManages(actor, orgUnitId);

    const alert = await this.prisma.crisisAlert.create({
      data: { title: dto.title, message: dto.message, createdById: actor.id, orgUnitId },
    });

    const pushTitle = `🚨 CRISIS: ${dto.title}`;
    const pushBody = dto.message.slice(0, 200);
    const data = { type: "crisis_alert", alertId: alert.id };

    if (orgUnitId) {
      void this.push.pushToOrgUnit(orgUnitId, pushTitle, pushBody, data).catch(() => undefined);
    } else {
      void this.push.pushToAllUsers(pushTitle, pushBody, data).catch(() => undefined);
    }

    return alert;
  }

  async resolve(id: string, actor: AuthUser) {
    const alert = await this.prisma.crisisAlert.findUnique({ where: { id } });
    if (!alert) throw new NotFoundException("Alert not found");
    if (alert.orgUnitId) await this.org.assertManages(actor, alert.orgUnitId);
    else if (!isGlobalRole(actor.role)) {
      throw new ForbiddenException("Only HQ or state admins can resolve a party-wide alert.");
    }
    if (alert.resolvedAt) return alert;
    return this.prisma.crisisAlert.update({ where: { id }, data: { resolvedAt: new Date() } });
  }

  async listActive(actor: AuthUser) {
    const unitIds = await this.org.visibleUnitIds(actor);
    return this.prisma.crisisAlert.findMany({
      where: {
        resolvedAt: null,
        ...(unitIds ? { OR: [{ orgUnitId: null }, { orgUnitId: { in: unitIds } }] } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }
}
