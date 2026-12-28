import { ForbiddenException, NotFoundException, Inject, Injectable, Logger } from "@nestjs/common";
import { nanoid } from "nanoid";
import {
  SCORING,
  type CaptionVariants,
  type ShareChannel,
  type ShareConfirmResult,
  type ShareResult,
} from "@pw/shared";
import { PrismaService } from "../prisma/prisma.service";
import { ScoringService } from "../scoring/scoring.service";
import { MissionsService } from "../missions/missions.service";
import { ASSISTED_SHARE, type AssistedShareProvider } from "../providers/posting.provider";
import { STORAGE_PROVIDER, type StorageProvider } from "../providers/storage.provider";
import { APP_ENV, type Env } from "../config/env";
import { getLeaderPhotoUrl } from "../creatives/leader-photo";
import { toRenderTemplate } from "../creatives/templates.service";

export type ShareResponse = ShareResult & { deepLinks: Record<string, string> };

@Injectable()
export class ShareService {
  private readonly log = new Logger("ShareService");

  constructor(
    private readonly prisma: PrismaService,
    private readonly scoring: ScoringService,
    private readonly missions: MissionsService,
    @Inject(ASSISTED_SHARE) private readonly assisted: AssistedShareProvider,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  private captionFor(variants: unknown, lang: string): string {
    const cv = (variants ?? {}) as CaptionVariants;
    return cv[lang as keyof CaptionVariants] ?? cv.te ?? cv.en ?? "";
  }

  private mediaUrl(key: string): string {
    return /^https?:\/\//.test(key) ? key : this.storage.publicUrl(key);
  }

  /**
   * Prepare a share: one tracked "post" per (worker, creative). Creates the
   * ShareEvent + tracked link but awards NO points — points are credited only
   * when the worker actually shares (confirm below).
   */
  async share(userId: string, creativeId: string, channel?: ShareChannel): Promise<ShareResponse> {
    const creative = await this.prisma.creative.findUniqueOrThrow({ where: { id: creativeId }, include: { template: true } });
    // Drafts, pending and rejected submissions must not get a party link or points.
    if (!creative.published) throw new NotFoundException("This post is not available.");
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });

    let share = await this.prisma.shareEvent.findFirst({ where: { userId, creativeId } });

    if (!share) {
      const trackedLinkId = `${userId.slice(-6)}-${creativeId.slice(-6)}-${nanoid(6)}`;
      share = await this.prisma.shareEvent.create({
        data: {
          userId,
          creativeId,
          channel: channel ?? "whatsapp_status",
          trackedLinkId,
          basePointsAwarded: 0,
        },
      });
    }

    const render = await this.prisma.personalizedRender.findFirst({
      where: { userId, creativeId },
    });

    const trackedLink = `${this.env.PUBLIC_LINK_BASE}/r/${share.trackedLinkId}`;
    const baseCaption = this.captionFor(creative.captionVariants, user.preferredLanguage);
    const caption = `${baseCaption}\n\n${trackedLink}`;
    const mediaUrl = this.mediaUrl(creative.sourceKey);
    const personalizedUrl = (creative.type === "video" ? render?.cachedVideoUrl : render?.cachedUrl) ?? null;
    const deepLinks = this.assisted.buildDeepLinks({
      caption,
      mediaUrl: personalizedUrl ?? mediaUrl,
      channel: channel ?? "whatsapp_status",
    });

    return {
      shareEventId: share.id,
      trackedLink,
      title: creative.title,
      caption,
      basePointsAwarded: share.basePointsAwarded,
      personalizedUrl,
      mediaUrl,
      thumbnailUrl: creative.thumbnailKey ? this.mediaUrl(creative.thumbnailKey) : null,
      template: creative.template ? toRenderTemplate(creative.template, this.storage) : null,
      leaderPhotoUrl: await getLeaderPhotoUrl(this.prisma, this.storage),
      type: creative.type,
      deepLinks,
    };
  }

  /**
   * The worker actually shared (share sheet completed / channel opened).
   * Records the real channel and credits the base point exactly once per
   * (worker, creative) — repeat shares update the channel but award 0.
   */
  async confirm(userId: string, shareEventId: string, channel: ShareChannel): Promise<ShareConfirmResult> {
    const share = await this.prisma.shareEvent.findUniqueOrThrow({ where: { id: shareEventId } });
    if (share.userId !== userId) throw new ForbiddenException("Not your share");

    // One conditional write decides who gets the base point, so a double tap
    // (two requests at once) can't be credited twice.
    const claimed = await this.prisma.shareEvent.updateMany({
      where: { id: share.id, basePointsAwarded: 0 },
      data: { channel, shareIntentAt: new Date(), basePointsAwarded: SCORING.SHARE_BASE },
    });
    if (claimed.count === 0) {
      await this.prisma.shareEvent.update({
        where: { id: share.id },
        data: { channel, shareIntentAt: new Date() },
      });
      // A mission can start after the first share, so a repeat share still counts for it.
      await this.awardMissions(userId, share.creativeId);
      return { pointsAwarded: 0 };
    }

    await this.scoring.award(userId, "share", SCORING.SHARE_BASE, { shareEventId: share.id, channel });

    // Award mission bonus for any active timed missions matching this creative.
    await this.awardMissions(userId, share.creativeId);

    return { pointsAwarded: SCORING.SHARE_BASE };
  }

  private async awardMissions(userId: string, creativeId: string): Promise<void> {
    try {
      await this.missions.awardMissionBonusOnShare(userId, creativeId);
    } catch (e) {
      // The share itself is already recorded; a mission hiccup must not fail it.
      this.log.error(`Mission bonus failed for ${userId}: ${(e as Error).message}`);
    }
  }
}
