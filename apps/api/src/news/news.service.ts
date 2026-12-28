import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { PushService } from "../push/push.service";
import { ScoringService } from "../scoring/scoring.service";
import { OrgService, type ScopedUser } from "../org/org.service";

const NEWS_SHARE_POINTS = 5;

@Injectable()
export class NewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
    private readonly scoring: ScoringService,
    private readonly org: OrgService,
  ) {}

  async list(user: ScopedUser, limit = 30) {
    const unitIds = await this.org.visibleUnitIds(user);
    // Breaking items always float to the top, then newest-first.
    return this.prisma.newsItem.findMany({
      // News of one area's event is for that area; everything else is for all.
      where: { status: "published", ...(unitIds ? { OR: [{ orgUnitId: null }, { orgUnitId: { in: unitIds } }] } : {}) },
      orderBy: [{ isBreaking: "desc" }, { publishedAt: "desc" }],
      take: limit,
    });
  }

  async listAll(limit = 50) {
    return this.prisma.newsItem.findMany({
      orderBy: { publishedAt: "desc" },
      take: limit,
    });
  }

  /** Published-only lookup for the public share card — never exposes drafts. */
  async findPublished(id: string) {
    return this.prisma.newsItem.findFirst({ where: { id, status: "published" } });
  }

  async create(data: {
    handle: string;
    title: string;
    body: string;
    imageUrl?: string;
    sourceUrl?: string;
    publishedAt?: Date;
    status?: "draft" | "published";
  }) {
    return this.prisma.newsItem.create({ data });
  }

  async publish(id: string) {
    const item = await this.prisma.newsItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException("News item not found");
    const updated = await this.prisma.newsItem.update({
      where: { id },
      data: { status: "published", publishedAt: new Date() },
    });
    // Push to all workers when manually published
    this.announce(updated, "📰 ", "news_item");
    return updated;
  }

  async remove(id: string) {
    await this.prisma.newsItem.delete({ where: { id } });
    return { deleted: true };
  }

  /** Mark a news item as breaking — immediately pushes to all workers and pins it at top. */
  async markBreaking(id: string) {
    const item = await this.prisma.newsItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException("News item not found");
    const updated = await this.prisma.newsItem.update({
      where: { id },
      data: { isBreaking: true, status: "published", publishedAt: new Date() },
    });
    this.announce(updated, "🔴 ", "breaking_news");
    return updated;
  }

  /** News of one area is pushed to that area only. */
  private announce(item: { id: string; title: string; body: string; orgUnitId: string | null }, mark: string, type: string): void {
    const message = [mark + item.title, item.body.slice(0, 100), { type, newsItemId: item.id }] as const;
    const sending = item.orgUnitId ? this.push.pushToOrgUnit(item.orgUnitId, ...message) : this.push.pushToAllUsers(...message);
    void Promise.resolve(sending).catch(() => undefined);
  }

  /** Record a news share (+5 pts, increment shareCount). Called by workers after sharing. */
  async logShare(id: string, userId: string) {
    const item = await this.findPublished(id);
    if (!item) throw new NotFoundException("News item not found");
    // Leaders write event news themselves, so sharing it earns nothing.
    if (item.eventId) return { pointsAwarded: 0 };
    // Points once per item per worker; otherwise repeat taps farm the league.
    const award = await this.scoring.awardOnce(userId, "news_share" as any, NEWS_SHARE_POINTS, {
      field: "newsItemId",
      value: id,
    });
    if (!award) return { pointsAwarded: 0 };
    await this.prisma.newsItem.update({
      where: { id },
      data: { shareCount: { increment: 1 } },
    });
    return award;
  }

  /** Morning Brief: push the latest published headline to all workers. */
  async sendMorningBrief(): Promise<{ sent: boolean; title?: string }> {
    const latest = await this.prisma.newsItem.findFirst({
      where: { status: "published", orgUnitId: null },
      orderBy: { publishedAt: "desc" },
    });
    if (!latest) return { sent: false };
    await this.push
      .pushToAllUsers(
        "📰 Good morning — " + latest.title,
        latest.body.slice(0, 100),
        { type: "morning_brief", newsItemId: latest.id },
      )
      .catch(() => undefined);
    return { sent: true, title: latest.title };
  }
}
