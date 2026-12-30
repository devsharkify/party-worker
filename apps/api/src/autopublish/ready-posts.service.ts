import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import type { AccountPost, AccountPostStatus, Prisma } from "@prisma/client";
import type { ApprovePostDto, CaptionVariants, ReadyPost, ReadyPostAccount } from "@pw/shared";
import { getLeaderPhotoUrl } from "../creatives/leader-photo";
import { toRenderTemplate } from "../creatives/templates.service";
import { PrismaService } from "../prisma/prisma.service";
import { STORAGE_PROVIDER, type StorageProvider } from "../providers/storage.provider";
import { AutoPublishService } from "./autopublish.service";

const DAY_MS = 24 * 60 * 60_000;
/** Too many posts a day on one account look like spam to Instagram and YouTube. */
const DAILY_LIMIT: Record<string, number> = { instagram: 3, youtube: 1 };
const LIST_SIZE = 20;
const NOT_WAITING = "This post is no longer waiting for you.";
/** Still the worker's to decide. */
const OPEN: AccountPostStatus[] = ["offered", "failed"];
const IN_LINE: AccountPostStatus[] = ["queued", "making", "posting"];

/** The worker's side of "Send to all workers": see the post, change the words, tap Post or skip it. */
@Injectable()
export class ReadyPostsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly autoPublish: AutoPublishService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  async list(userId: string): Promise<ReadyPost[]> {
    const mine = { userId, status: { in: [...OPEN, ...IN_LINE] }, socialAccount: { connected: true } };
    const [user, creatives, leaderPhotoUrl] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { preferredLanguage: true } }),
      this.prisma.creative.findMany({
        where: { published: true, accountPosts: { some: mine } },
        orderBy: { publishedAt: "desc" },
        take: LIST_SIZE,
        include: {
          template: true,
          accountPosts: { where: mine, include: { socialAccount: { select: { handle: true } } }, orderBy: { platform: "asc" } },
        },
      }),
      getLeaderPhotoUrl(this.prisma, this.storage),
    ]);
    const full = await this.fullAccounts(creatives.flatMap((c) => c.accountPosts));
    return creatives.map((c) => ({
      creativeId: c.id,
      title: c.title,
      type: c.type,
      sourceUrl: this.address(c.sourceKey),
      thumbnailUrl: c.thumbnailKey ? this.address(c.thumbnailKey) : null,
      template: c.template ? toRenderTemplate(c.template, this.storage) : null,
      leaderPhotoUrl,
      captions: captionsFor(userId, user.preferredLanguage, c),
      accounts: c.accountPosts.map((p) => ({
        id: p.socialAccountId,
        platform: p.platform as ReadyPostAccount["platform"],
        handle: p.socialAccount.handle,
        state: IN_LINE.includes(p.status) ? "waiting" : full.has(p.socialAccountId) ? "full" : p.status === "failed" ? "failed" : "ready",
        error: p.status === "failed" ? p.error : null,
      })),
    }));
  }

  /** The tap. Only now may the post go out, with these words, on these accounts. */
  async approve(userId: string, creativeId: string, { caption, accountIds }: ApprovePostDto): Promise<ReadyPost[]> {
    await this.prisma.$transaction(async (tx) => {
      // One tap at a time per worker, so two quick taps cannot both slip under the daily limit.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
      const posts = await tx.accountPost.findMany({
        where: { userId, creativeId, socialAccountId: { in: accountIds }, status: { in: OPEN }, creative: { published: true } },
      });
      if (!posts.length) throw new ConflictException(NOT_WAITING);
      const full = await this.fullAccounts(posts, tx);
      const allowed = posts.filter((p) => !full.has(p.socialAccountId));
      if (!allowed.length) {
        throw new BadRequestException("This account already has enough posts for today. Please post this one tomorrow.");
      }
      const { count } = await tx.accountPost.updateMany({
        where: { id: { in: allowed.map((p) => p.id) }, status: { in: OPEN } },
        data: { status: "queued", caption, approvedAt: new Date(), error: null, attempts: 0 },
      });
      if (!count) throw new ConflictException(NOT_WAITING);
    });
    await this.autoPublish.enqueueSoon({ creativeId, userId });
    return this.list(userId);
  }

  /** Back to "ready", as long as the post is still in line. */
  async cancel(userId: string, creativeId: string): Promise<ReadyPost[]> {
    const inLine = await this.prisma.accountPost.findMany({ where: { userId, creativeId, status: "queued" }, select: { id: true } });
    const { count } = await this.prisma.accountPost.updateMany({
      where: { userId, creativeId, status: "queued" },
      data: { status: "offered", caption: null, approvedAt: null },
    });
    void this.autoPublish.removeJobs(inLine.map((p) => p.id));
    if (!count) throw new ConflictException("It is too late to cancel: the post is already going up.");
    return this.list(userId);
  }

  async skip(userId: string, creativeId: string): Promise<ReadyPost[]> {
    await this.prisma.accountPost.updateMany({
      where: { userId, creativeId, status: { in: OPEN } },
      data: { status: "skipped" },
    });
    return this.list(userId);
  }

  /** Accounts that reached today's limit; posts by hand count too. */
  private async fullAccounts(
    posts: Pick<AccountPost, "socialAccountId" | "platform">[],
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<Set<string>> {
    const platformOf = new Map(posts.map((p) => [p.socialAccountId, p.platform]));
    const counts = await db.accountPost.groupBy({
      by: ["socialAccountId"],
      where: {
        socialAccountId: { in: [...platformOf.keys()] },
        // Everything still in line goes up today too, however long ago it was tapped.
        OR: [
          { status: { in: IN_LINE } },
          { status: { in: ["posted", "check"] }, updatedAt: { gt: new Date(Date.now() - DAY_MS) } },
        ],
      },
      _count: true,
    });
    return new Set(
      counts.filter((c) => c._count >= (DAILY_LIMIT[platformOf.get(c.socialAccountId)!] ?? 1)).map((c) => c.socialAccountId),
    );
  }

  private address(key: string): string {
    return /^https?:\/\//.test(key) ? key : this.storage.publicUrl(key);
  }
}

/**
 * The digital team's captions, the worker's language first in the list. Each worker starts
 * from a different one; the app shows the rest behind "Another caption", and all can be edited.
 */
export function captionsFor(
  userId: string,
  language: string,
  creative: { title: string; captionVariants: unknown; extraCaptions: string[] },
): string[] {
  const variants = (creative.captionVariants ?? {}) as CaptionVariants;
  const main = variants[language as keyof CaptionVariants] || variants.te || variants.en || "";
  const all = [...new Set([main, ...creative.extraCaptions].map((c) => c.trim()).filter(Boolean))];
  if (!all.length) return [creative.title];
  const first = [...userId].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % all.length;
  return [...all.slice(first), ...all.slice(0, first)];
}
