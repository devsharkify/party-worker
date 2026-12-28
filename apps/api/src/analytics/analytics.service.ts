import { Injectable } from "@nestjs/common";
import type { OrgUnitType } from "@pw/shared";
import { PrismaService } from "../prisma/prisma.service";
import { rollUpCounts } from "../org/org.service";

export interface HeatmapRow {
  orgUnitId: string;
  orgUnitName: string;
  orgUnitType: string;
  parentId: string | null;
  totalReach: number;
  totalShares: number;
}

export interface TopCreativeRow {
  creativeId: string;
  title: string;
  totalReach: number;
  totalShares: number;
  publishedAt: Date | null;
}

export interface ReachByPlatform {
  platform: string;
  count: number;
}

export interface MyAnalytics {
  totalShares: number;
  totalReach: number;
  totalPoints: number;
  bestCreative: { title: string; reach: number } | null;
  reachByPlatform: ReachByPlatform[];
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Reach and shares per OrgUnit at the given level. Workers sit in booths, so
   * each unit's figure is its whole subtree, not just people attached to it.
   */
  async getHeatmap(orgUnitType: OrgUnitType = "constituency"): Promise<HeatmapRow[]> {
    const [units, direct] = await Promise.all([
      this.prisma.orgUnit.findMany({ select: { id: true, name: true, type: true, parentId: true } }),
      this.prisma.$queryRaw<{ orgUnitId: string; shares: number; reach: number }[]>`
        SELECT u."orgUnitId" AS "orgUnitId",
               COUNT(DISTINCT s."id")::int AS "shares",
               COALESCE(SUM(r."uniqueCount"), 0)::int AS "reach"
        FROM "ShareEvent" s
        JOIN "User" u ON u."id" = s."userId"
        LEFT JOIN "ReachEvent" r ON r."shareEventId" = s."id"
        GROUP BY u."orgUnitId"`,
    ]);
    const reach = rollUpCounts(units, new Map(direct.map((d) => [d.orgUnitId, d.reach])));
    const shares = rollUpCounts(units, new Map(direct.map((d) => [d.orgUnitId, d.shares])));

    return units
      .filter((u) => u.type === orgUnitType)
      .map((u) => ({
        orgUnitId: u.id,
        orgUnitName: u.name,
        orgUnitType: u.type,
        parentId: u.parentId,
        totalReach: reach.get(u.id) ?? 0,
        totalShares: shares.get(u.id) ?? 0,
      }))
      .sort((a, b) => b.totalReach - a.totalReach);
  }

  /**
   * Ranked creatives by total reach across all share events.
   */
  async getTopCreatives(limit = 10): Promise<TopCreativeRow[]> {
    // Get all creatives with their share events and reach events
    const creatives = await this.prisma.creative.findMany({
      where: { published: true },
      select: {
        id: true,
        title: true,
        publishedAt: true,
        shareEvents: {
          select: {
            reachEvents: {
              select: { uniqueCount: true },
            },
          },
        },
      },
    });

    const rows: TopCreativeRow[] = creatives.map((c) => {
      let totalReach = 0;
      let totalShares = 0;
      for (const se of c.shareEvents) {
        totalShares++;
        for (const re of se.reachEvents) {
          totalReach += re.uniqueCount;
        }
      }
      return {
        creativeId: c.id,
        title: c.title,
        totalReach,
        totalShares,
        publishedAt: c.publishedAt,
      };
    });

    return rows.sort((a, b) => b.totalReach - a.totalReach).slice(0, limit);
  }

  /**
   * Per-user analytics for the caller.
   */
  async getMyAnalytics(userId: string): Promise<MyAnalytics> {
    const [user, shareEvents, pointsAgg] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { lifetimeReputation: true },
      }),
      this.prisma.shareEvent.findMany({
        where: { userId },
        select: {
          channel: true,
          creativeId: true,
          creative: { select: { title: true } },
          reachEvents: { select: { uniqueCount: true } },
        },
      }),
      this.prisma.scoreEntry.aggregate({
        where: { userId },
        _sum: { lifetimeDelta: true },
      }),
    ]);

    const totalShares = shareEvents.length;
    let totalReach = 0;

    // Aggregate reach per creative for bestCreative
    const reachByCreative = new Map<string, { title: string; reach: number }>();
    // Aggregate reach by platform (channel)
    const reachByChannel = new Map<string, number>();

    for (const se of shareEvents) {
      let shareReach = 0;
      for (const re of se.reachEvents) {
        totalReach += re.uniqueCount;
        shareReach += re.uniqueCount;
      }

      // Accumulate per creative
      const existing = reachByCreative.get(se.creativeId);
      if (existing) {
        existing.reach += shareReach;
      } else {
        reachByCreative.set(se.creativeId, {
          title: se.creative.title,
          reach: shareReach,
        });
      }

      // Accumulate per channel (normalize to platform name)
      const platform = channelToPlatform(se.channel);
      reachByChannel.set(platform, (reachByChannel.get(platform) ?? 0) + shareReach);
    }

    // Best creative by reach
    let bestCreative: { title: string; reach: number } | null = null;
    for (const entry of reachByCreative.values()) {
      if (!bestCreative || entry.reach > bestCreative.reach) {
        bestCreative = entry;
      }
    }

    const reachByPlatform: ReachByPlatform[] = Array.from(reachByChannel.entries())
      .map(([platform, count]) => ({ platform, count }))
      .sort((a, b) => b.count - a.count);

    return {
      totalShares,
      totalReach,
      totalPoints: user.lifetimeReputation,
      bestCreative,
      reachByPlatform,
    };
  }
}

/** Map ShareChannel enum value to a human-readable platform name. */
function channelToPlatform(channel: string): string {
  if (channel.startsWith("whatsapp")) return "whatsapp";
  if (channel.startsWith("instagram")) return "instagram";
  if (channel.startsWith("facebook")) return "facebook";
  if (channel === "youtube") return "youtube";
  if (channel === "x") return "x";
  return "other";
}
