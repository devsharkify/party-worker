import { InjectQueue } from "@nestjs/bullmq";
import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import type { AccountPost, Creative, Prisma } from "@prisma/client";
import { catalogs, DEFAULT_TEMPLATE, type AutoPublishStatus, type SendToWorkersDto } from "@pw/shared";
import type { Queue } from "bullmq";
import { ComplianceService } from "../compliance/compliance.service";
import { APP_ENV, type Env } from "../config/env";
import { getLeaderPhotoUrl } from "../creatives/leader-photo";
import { CreativesService } from "../creatives/creatives.service";
import { toRenderTemplate } from "../creatives/templates.service";
import { OrgService } from "../org/org.service";
import { PrismaService } from "../prisma/prisma.service";
import { PostingLimitError, PostingUnknownError } from "../providers/posting-errors";
import { isOwnMedia, STORAGE_PROVIDER, type StorageProvider } from "../providers/storage.provider";
import { PushService } from "../push/push.service";
import { SocialService } from "../social/social.service";
import { makeWorkerPicture, makeWorkerVideo } from "./worker-media";

export const ACCOUNT_POSTS_QUEUE = "account-posts";
/** Longer than the slowest video takes: a post still "in work" after this was cut off by a restart. */
const STUCK_MS = 30 * 60_000;
/** A file that keeps bringing the server down must not be tried for ever. */
const MAX_ATTEMPTS = 2;
const PROBLEMS_SHOWN = 50;
const NOT_OUR_MEDIA = "Upload the picture or video in the Studio first; links to other sites cannot be sent.";
/** BullMQ waits for Redis without end; the person who pressed the button must not. */
const QUEUE_WAIT_MS = 5_000;
const ADD_AT_ONCE = 500;
const PLATFORM_NAME: Record<string, string> = { instagram: "Instagram", youtube: "YouTube" };
/** Instagram and YouTube both refuse longer texts, and the column does not need them. */
const MAX_ERROR = 300;

/**
 * "Send to all workers": offers one post to every worker with a connected Instagram or
 * YouTube, and posts it on the accounts where the worker tapped Post. Each account is
 * one row (AccountPost) and one job, so one broken account never stops the others.
 */
@Injectable()
export class AutoPublishService {
  private readonly log = new Logger(AutoPublishService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
    private readonly compliance: ComplianceService,
    private readonly creatives: CreativesService,
    private readonly social: SocialService,
    private readonly push: PushService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(APP_ENV) private readonly env: Env,
    @InjectQueue(ACCOUNT_POSTS_QUEUE) private readonly queue: Queue,
  ) {}

  /**
   * Puts the post in front of the workers, each with their own banner. Nothing goes out
   * here: every worker taps Post for their own accounts (ReadyPostsService). Also puts a
   * draft in the feed. Accounts that already have the post, or said no, are left alone.
   */
  async start(creativeId: string, { youtube, extraCaptions }: SendToWorkersDto): Promise<AutoPublishStatus> {
    const creative = await this.find(creativeId);
    this.compliance.assertPublishable(creative);
    // The pretend provider answers "posted" without posting; never tell the office that on the real server.
    if (this.env.NODE_ENV === "production" && this.env.INSTAGRAM_PROVIDER === "mock") {
      throw new BadRequestException("Posting is not set up on this server yet. Add the posting account first.");
    }
    if (!isOwnMedia(this.storage, creative.sourceKey)) throw new BadRequestException(NOT_OUR_MEDIA);
    const accounts = await this.prisma.socialAccount.findMany({
      where: { AND: [await this.reachable(creative), youtube ? {} : { platform: "instagram" }] },
      select: { id: true, userId: true, platform: true, posts: { where: { creativeId }, select: { id: true } } },
    });
    if (!accounts.length) throw new BadRequestException("No worker has connected an account for this post yet.");
    await this.creatives.publish(creativeId);
    if (extraCaptions) await this.prisma.creative.update({ where: { id: creativeId }, data: { extraCaptions } });
    await this.prisma.accountPost.updateMany({ where: { creativeId, isStopped: true }, data: { isStopped: false } });

    const fresh = accounts.filter((a) => !a.posts.length);
    await this.prisma.accountPost.createMany({
      data: fresh.map(({ id, userId, platform }) => ({ creativeId, socialAccountId: id, userId, platform })),
      skipDuplicates: true,
    });
    // Thousands of phones take a while; the office does not have to wait for them.
    void this.push
      .pushToUsers([...new Set(fresh.map((a) => a.userId))], "A post is ready for you", `${creative.title}. Open the app and tap Post.`, {
        type: "post_ready",
        creativeId,
      })
      .catch((e: Error) => this.log.warn(`push for ready post ${creativeId}: ${e.message}`));
    return this.status(creativeId);
  }

  /** Takes back everything that is not being posted this very moment. Posts already online stay there. */
  async stop(creativeId: string): Promise<AutoPublishStatus> {
    const inLine = await this.prisma.accountPost.findMany({ where: { creativeId, status: "queued" }, select: { id: true } });
    // Deleting comes first: a post that starts to go up in between is then caught by the flag.
    await this.prisma.accountPost.deleteMany({
      where: { creativeId, status: { in: ["offered", "queued", "making", "failed"] } },
    });
    await this.prisma.accountPost.updateMany({ where: { creativeId, status: "posting" }, data: { isStopped: true } });
    void this.removeJobs(inLine.map((p) => p.id));
    return this.status(creativeId);
  }

  async status(creativeId: string): Promise<AutoPublishStatus> {
    const creative = await this.find(creativeId);
    const [ready, groups, problems] = await Promise.all([
      this.prisma.socialAccount.groupBy({
        by: ["platform"],
        where: { ...(await this.reachable(creative)), posts: { none: { creativeId } } },
        _count: true,
      }),
      this.prisma.accountPost.groupBy({ by: ["platform", "status"], where: { creativeId }, _count: true }),
      this.prisma.accountPost.findMany({
        where: { creativeId, status: { in: ["failed", "check"] } },
        orderBy: { updatedAt: "desc" },
        take: PROBLEMS_SHOWN,
        include: { user: { select: { name: true } }, socialAccount: { select: { handle: true } } },
      }),
    ]);
    const count = (platform: "instagram" | "youtube", ...statuses: AccountPost["status"][]) =>
      groups.filter((g) => g.platform === platform && statuses.includes(g.status)).reduce((sum, g) => sum + g._count, 0);
    const summary = (platform: "instagram" | "youtube") => ({
      ready: ready.find((r) => r.platform === platform)?._count ?? 0,
      offered: count(platform, "offered"),
      skipped: count(platform, "skipped"),
      waiting: count(platform, "queued", "making", "posting"),
      posted: count(platform, "posted"),
      failed: count(platform, "failed"),
      check: count(platform, "check"),
    });
    return {
      instagram: summary("instagram"),
      youtube: summary("youtube"),
      extraCaptions: creative.extraCaptions,
      problems: problems.map((p) => ({
        id: p.id,
        name: p.user.name,
        handle: p.socialAccount.handle,
        platform: p.platform as "instagram" | "youtube",
        needsCheck: p.status === "check",
        error: p.error ?? "",
      })),
    };
  }

  /** One job: one post on one account. Throws only PostingLimitError, after putting the post back in the queue. */
  async postOne(postId: string): Promise<void> {
    if (!(await this.move(postId, "queued", "making"))) return; // stopped, or another job has it
    const post = await this.prisma.accountPost.findUnique({ where: { id: postId }, include: { creative: true } });
    if (!post) return;
    let isSent = false;
    let owned: AccountPost["status"] = "making";
    try {
      if (!post.approvedAt || !post.caption) throw new BadRequestException("The worker has not approved this post.");
      await this.assertStillAllowed(post, post.creative);
      const mediaUrl = post.mediaUrl ?? (await this.mediaFor(post, post.creative));
      if (!(await this.move(postId, "making", "posting", { mediaUrl }))) return;
      owned = "posting";
      // Making a video takes a while: the worker or the office may have changed their mind.
      await this.assertStillAllowed(post, post.creative);
      if (await this.dropIfStopped(postId)) return;
      const { remoteId } = await this.send(post, post.creative, mediaUrl, post.caption);
      isSent = true;
      await this.finish(postId, { status: "posted", remoteId, error: null });
      await this.tellWorker(post, `Your post is going up on your ${PLATFORM_NAME[post.platform]}`);
    } catch (error) {
      if (error instanceof PostingLimitError) {
        if (await this.dropIfStopped(postId)) return;
        await this.finish(postId, { status: "queued", attempts: 0 });
        throw error;
      }
      const message = (error as Error).message.slice(0, MAX_ERROR);
      this.log.warn(`post ${postId} (${post.platform}): ${message}`);
      const isUnsure = isSent || error instanceof PostingUnknownError;
      if (isUnsure) return this.finish(postId, { status: "check", error: message });
      if (await this.dropIfStopped(postId)) return;
      // The worker may have posted it by hand meanwhile; that result must stay.
      const { count } = await this.prisma.accountPost.updateMany({
        where: { id: postId, status: owned },
        data: { status: "failed", error: message },
      });
      if (count) await this.tellWorker(post, `Your ${PLATFORM_NAME[post.platform]} post did not go up. Open the app to try again`);
    }
  }

  /** After a restart: pick up what was waiting, and flag what was cut off in the middle of posting. */
  async recover(): Promise<{ resumed: number; toCheck: number }> {
    const isStuck = { updatedAt: { lt: new Date(Date.now() - STUCK_MS) } };
    const toCheck = await this.prisma.accountPost.updateMany({
      where: { status: "posting", ...isStuck },
      data: { status: "check", error: "The server restarted while posting. Check the account before posting again." },
    });
    await this.prisma.accountPost.updateMany({
      where: { status: "making", attempts: { gte: MAX_ATTEMPTS }, ...isStuck },
      data: { status: "failed", error: "The server stopped while making this one. Check the worker's photo and the video." },
    });
    await this.prisma.accountPost.updateMany({
      where: { status: "making", ...isStuck },
      data: { status: "queued", attempts: { increment: 1 } },
    });
    return { resumed: await this.enqueueWaiting({}), toCheck: toCheck.count };
  }

  /** The rows are saved, so when Redis is away recover() sends them later. */
  async enqueueSoon(where: { creativeId: string; userId: string }): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const tooLong = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("no answer from Redis")), QUEUE_WAIT_MS);
    });
    await Promise.race([this.enqueueWaiting(where), tooLong])
      .catch((e: Error) => this.log.error(`posts of ${where.creativeId} are saved but not queued yet: ${e.message}`))
      .finally(() => clearTimeout(timer));
  }

  /** The job id is the row id, so a post that is already in the queue is not added twice. */
  private async enqueueWaiting(where: { creativeId?: string; userId?: string }): Promise<number> {
    const rows = await this.prisma.accountPost.findMany({
      where: { ...where, status: "queued" },
      // One worker's two accounts together: the second one reuses the finished video.
      orderBy: [{ approvedAt: "asc" }, { userId: "asc" }],
      select: { id: true },
    });
    for (let i = 0; i < rows.length; i += ADD_AT_ONCE) {
      await this.queue.addBulk(
        rows.slice(i, i + ADD_AT_ONCE).map(({ id }) => ({
          name: "post",
          data: { postId: id },
          opts: { jobId: id, removeOnComplete: true, removeOnFail: true },
        })),
      );
    }
    return rows.length;
  }

  private async find(creativeId: string): Promise<Creative> {
    const creative = await this.prisma.creative.findUnique({ where: { id: creativeId } });
    if (!creative) throw new NotFoundException("Post not found.");
    return creative;
  }

  // ─── Who gets it ────────────────────────────────────────────────────────────

  private async audience(creative: Creative): Promise<Prisma.UserWhereInput> {
    if (!creative.targetOrgUnitId) return {};
    return { orgUnitId: { in: await this.org.getDescendantIds(creative.targetOrgUnitId) } };
  }

  /** YouTube takes only videos; Instagram lets apps post only on creator and business accounts. */
  private usable(creative: Creative): Prisma.SocialAccountWhereInput {
    return {
      connected: true,
      OR: [
        { platform: "instagram", type: { not: "personal" } },
        ...(creative.type === "video" ? [{ platform: "youtube" as const }] : []),
      ],
    };
  }

  private async reachable(creative: Creative): Promise<Prisma.SocialAccountWhereInput> {
    return { ...this.usable(creative), user: await this.audience(creative) };
  }

  private async assertStillAllowed(post: AccountPost, { id }: Creative): Promise<void> {
    const creative = await this.find(id);
    if (!creative.published) throw new BadRequestException("The post was taken back.");
    this.compliance.assertPublishable(creative);
    const account = await this.prisma.socialAccount.findFirst({
      where: { AND: [{ id: post.socialAccountId }, await this.reachable(creative)] },
    });
    if (!account) throw new BadRequestException("The worker disconnected the account.");
  }

  // ─── Making and sending ─────────────────────────────────────────────────────

  private async mediaFor(post: AccountPost, creative: Creative): Promise<string> {
    if (!isOwnMedia(this.storage, creative.sourceKey)) {
      throw new BadRequestException(NOT_OUR_MEDIA);
    }
    const twin = await this.prisma.accountPost.findFirst({
      where: { creativeId: post.creativeId, userId: post.userId, mediaUrl: { not: null } },
    });
    if (twin?.mediaUrl) return twin.mediaUrl;

    const [user, template, leaderPhotoUrl] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: post.userId }, include: { orgUnit: { select: { name: true } } } }),
      creative.templateId ? this.prisma.template.findUnique({ where: { id: creative.templateId } }) : null,
      getLeaderPhotoUrl(this.prisma, this.storage),
    ]);
    const input = {
      template: template ? toRenderTemplate(template, this.storage) : DEFAULT_TEMPLATE,
      person: {
        name: user.name,
        designation: user.designation,
        area: user.area ?? user.orgUnit.name,
        aiLabel: catalogs[user.preferredLanguage].common.aiLabelText,
        title: creative.title,
      },
      photoUrl: user.photoUrl && isOwnMedia(this.storage, user.photoUrl) ? this.address(user.photoUrl) : null,
      leaderPhotoUrl,
      sourceUrl: this.address(creative.sourceKey),
    };
    const isVideo = creative.type === "video";
    const file = isVideo ? await makeWorkerVideo(input) : await makeWorkerPicture(input);
    const key = `renders/${post.userId}/${creative.id}_auto.${isVideo ? "mp4" : "jpg"}`;
    const { url } = await this.storage.put(key, file, isVideo ? "video/mp4" : "image/jpeg");
    // The member may have deleted their account while the picture was being made.
    if (!(await this.prisma.user.findUnique({ where: { id: post.userId }, select: { id: true } }))) {
      await this.storage.removeFolder(`renders/${post.userId}`);
      throw new BadRequestException("The worker deleted their account.");
    }
    return url;
  }

  private address(key: string): string {
    return /^https?:\/\//.test(key) ? key : this.storage.publicUrl(key);
  }

  private send(post: AccountPost, creative: Creative, mediaUrl: string, caption: string) {
    if (post.platform === "youtube") {
      return this.social.publishToYoutube(post.userId, creative.id, mediaUrl, post.socialAccountId, caption);
    }
    const kind = creative.type === "video" ? "reel" : "feed";
    return this.social.publishToInstagram(post.userId, creative.id, kind, mediaUrl, post.socialAccountId, caption);
  }

  private async tellWorker(post: AccountPost & { creative: Creative }, title: string): Promise<void> {
    await this.push
      .pushToUser(post.userId, title, post.creative.title, { type: "post_ready", creativeId: post.creativeId })
      .catch((e: Error) => this.log.warn(`push after post ${post.id}: ${e.message}`));
  }

  /** The office took the post back while it was on its way, and it is not online. */
  private async dropIfStopped(id: string): Promise<boolean> {
    const { count } = await this.prisma.accountPost.deleteMany({ where: { id, isStopped: true } });
    return count > 0;
  }

  /** Without this, posts that were taken back would still use up their turns in the line. */
  async removeJobs(ids: string[]): Promise<void> {
    try {
      for (let i = 0; i < ids.length; i += ADD_AT_ONCE) {
        await Promise.all(ids.slice(i, i + ADD_AT_ONCE).map((id) => this.queue.remove(id)));
      }
    } catch (e) {
      this.log.warn(`could not clear the line: ${(e as Error).message}`);
    }
  }

  /** Only one job can win a move, so a post is never made or sent twice. */
  private async move(id: string, from: AccountPost["status"], to: AccountPost["status"], data: { mediaUrl?: string } = {}) {
    const { count } = await this.prisma.accountPost.updateMany({ where: { id, status: from }, data: { ...data, status: to } });
    return count === 1;
  }

  /** updateMany: the row may be gone when the post was deleted meanwhile. */
  private async finish(id: string, data: Prisma.AccountPostUpdateManyMutationInput): Promise<void> {
    await this.prisma.accountPost.updateMany({ where: { id }, data });
  }
}
