import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException } from "@nestjs/common";
import {
  computeSharePoints,
  type CaptionVariants,
  type SocialAccountInfo,
  type SocialAccountType,
  type SocialPlatform,
} from "@pw/shared";
import { APP_ENV, type Env } from "../config/env";
import { PrismaService } from "../prisma/prisma.service";
import { ScoringService } from "../scoring/scoring.service";
import { INSTAGRAM_PROVIDER, type InstagramProvider } from "../providers/posting.provider";
import { PostingLimitError, PostingUnknownError, sendPost } from "../providers/posting-errors";
import { STORAGE_PROVIDER, type StorageProvider } from "../providers/storage.provider";
import { decryptSecret, encryptSecret, sha256 } from "../auth/crypto.util";
import { RedisRateLimitStore } from "../common/redis-ratelimit.store";
import {
  channelHandle,
  claimableChannels,
  isPlatformChannel,
  parseSnapshot,
  type ChannelPlatform,
  type PostizChannel,
} from "./postiz-channels";

// ponytail: per-user lock keys so one worker's in-progress connect doesn't 409 everyone else.
const igConnectLockKey = (userId: string) => `social:instagram:connect:lock:${userId}`;
const ytConnectLockKey = (userId: string) => `social:youtube:connect:lock:${userId}`;
const IG_CONNECT_LOCK_TTL = 120;
/**
 * How long a worker has to finish the login. An abandoned connect must not stay
 * open: every channel added later, by anyone, would look like it was theirs.
 */
const PENDING_CONNECT_MS = 10 * 60_000;

export type ConnectInstagramResult = SocialAccountInfo & {
  /** "mock" = instantly connected (dev). "graph" = direct Meta OAuth. "postiz" = via Postiz channel. */
  mode: "mock" | "graph" | "postiz";
  authorizeUrl?: string;
};

interface SyncResult {
  synced: boolean;
  reason?: string;
  awarded: number;
  posts: number;
}

@Injectable()
export class SocialService {
  private readonly log = new Logger("SocialService");

  constructor(
    private readonly prisma: PrismaService,
    private readonly scoring: ScoringService,
    @Inject(INSTAGRAM_PROVIDER) private readonly ig: InstagramProvider,
    @Inject(APP_ENV) private readonly env: Env,
    private readonly lock: RedisRateLimitStore,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /**
   * Turn a stored value into an absolute media URL. Overrides and cached render
   * URLs are already absolute; a bare storage key (e.g. "uploads/x.jpg") must be
   * resolved via the storage provider, else the SSRF guard rejects it as invalid.
   */
  private resolveMediaUrl(raw: string): string {
    try {
      new URL(raw);
      return raw;
    } catch {
      return this.storage.publicUrl(raw);
    }
  }

  /** Origins we'll fetch media from server-side. Mirrors the IG provider's SSRF guard. */
  private get trustedMediaHosts(): string[] {
    return [this.env.STORAGE_PUBLIC_BASE, this.env.R2_PUBLIC_BASE ?? "", this.env.IK_URL_ENDPOINT ?? ""]
      .filter(Boolean)
      .map((b) => { try { return new URL(b).hostname; } catch { return ""; } })
      .filter(Boolean);
  }

  /**
   * Fetch media bytes for a server-side publish. Guards against SSRF (host
   * allowlist), hung upstreams (2 min timeout), and OOM (size cap). The mediaUrl
   * can be caller-supplied, so all three checks are load-bearing, not cosmetic.
   */
  private async fetchTrustedMediaBytes(mediaUrl: string): Promise<{ buf: Buffer; name: string }> {
    let hostname: string;
    try { hostname = new URL(mediaUrl).hostname; } catch { throw new BadRequestException(`Invalid media URL.`); }
    if (!this.trustedMediaHosts.includes(hostname)) {
      throw new BadRequestException(`Media URL host not permitted for server-side fetch: ${hostname}`);
    }
    const MAX_BYTES = 200 * 1024 * 1024; // ponytail: 200MB cap; raise if reels ever exceed it
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 120_000);
    try {
      const src = await fetch(mediaUrl, { signal: ctrl.signal });
      if (!src.ok) throw new BadRequestException(`Could not fetch media to share (${src.status}).`);
      const len = Number(src.headers.get("content-length") ?? 0);
      if (len > MAX_BYTES) throw new BadRequestException(`Media too large to share (${Math.round(len / 1e6)}MB).`);
      const buf = Buffer.from(await src.arrayBuffer());
      if (buf.byteLength > MAX_BYTES) throw new BadRequestException(`Media too large to share.`);
      const name = mediaUrl.split("?")[0].split("/").pop() || "video.mp4";
      return { buf, name };
    } catch (e) {
      if ((e as Error).name === "AbortError") throw new BadRequestException("Timed out fetching media to share.");
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  private get graphMode(): boolean {
    return this.env.INSTAGRAM_PROVIDER === "graph";
  }

  private get postizMode(): boolean {
    return this.env.INSTAGRAM_PROVIDER === "postiz";
  }

  private get postizBase(): string {
    return this.env.POSTIZ_BASE_URL.replace(/\/$/, "");
  }

  private get graphBase(): string {
    return `https://graph.facebook.com/${this.env.META_GRAPH_VERSION}`;
  }

  private toInfo(a: {
    id: string;
    platform: string;
    type: string;
    connected: boolean;
    handle: string | null;
    isPrimary: boolean;
  }): SocialAccountInfo {
    return {
      id: a.id,
      platform: a.platform as SocialPlatform,
      type: a.type as SocialAccountType,
      connected: a.connected,
      handle: a.handle,
      isPrimary: a.isPrimary,
      insightsAvailable: a.connected && a.type !== "personal",
    };
  }

  async list(userId: string): Promise<SocialAccountInfo[]> {
    const accounts = await this.prisma.socialAccount.findMany({ where: { userId, connected: true } });
    return accounts.map((a) => this.toInfo(a));
  }

  /**
   * Mock mode: instantly connect (dev). Graph mode: return a Meta OAuth authorize
   * URL the client opens; linking completes in handleOAuthCallback.
   */
  async connectInstagram(
    userId: string,
    type: SocialAccountType = "creator",
    handle?: string,
  ): Promise<ConnectInstagramResult> {
    if (this.graphMode) {
      return {
        id: "",
        platform: "instagram",
        type: "creator",
        connected: false,
        handle: null,
        isPrimary: false,
        insightsAvailable: false,
        mode: "graph",
        authorizeUrl: this.getAuthorizeUrl(userId),
      };
    }

    if (this.postizMode) {
      const acquired = await this.lock.acquireLock(igConnectLockKey(userId), IG_CONNECT_LOCK_TTL);
      if (!acquired) {
        const remaining = await this.lock.lockTtl(igConnectLockKey(userId));
        throw new ConflictException(
          `Another Instagram connection is already in progress. Try again in ${Math.ceil(remaining / 60)} minute(s).`,
        );
      }

      const { url, isPrimary } = await this.startPostizConnect(userId, "instagram");
      return { id: "", platform: "instagram", type: "creator", connected: false, handle: null, isPrimary, insightsAvailable: false, mode: "postiz", authorizeUrl: url };
    }

    const connected = type !== "personal";
    const resolvedHandle = handle ?? `worker_${userId.slice(-5)}`;
    const existing = await this.prisma.socialAccount.count({ where: { userId, platform: "instagram", connected: true } });
    const a = await this.prisma.socialAccount.create({
      data: {
        userId,
        platform: "instagram",
        type,
        connected,
        isPrimary: existing === 0 && connected,
        handle: connected ? resolvedHandle : null,
        accessTokenEnc: connected ? "mock-encrypted-oauth-token" : null,
      },
    });
    return { ...this.toInfo(a), mode: "mock" };
  }

  async disconnectInstagram(userId: string, accountId: string): Promise<{ id: string }> {
    return this.disconnect(userId, accountId, "instagram");
  }

  private async disconnect(userId: string, accountId: string, platform: ChannelPlatform): Promise<{ id: string }> {
    const acct = await this.prisma.socialAccount.findFirst({ where: { id: accountId, userId, platform } });
    if (!acct) throw new NotFoundException("Social account not found.");
    if (acct.remoteUserId) {
      // Keep the row (without its token) so this worker can link the same channel again.
      await this.prisma.socialAccount.update({
        where: { id: accountId },
        data: { connected: false, isPrimary: false, accessTokenEnc: null, refreshTokenEnc: null },
      });
    } else {
      await this.prisma.socialAccount.delete({ where: { id: accountId } });
    }
    // If the removed account was primary, promote the oldest remaining connected one.
    if (acct.isPrimary) {
      const next = await this.prisma.socialAccount.findFirst({ where: { userId, platform, connected: true }, orderBy: { createdAt: "asc" } });
      if (next) await this.prisma.socialAccount.update({ where: { id: next.id }, data: { isPrimary: true } });
    }
    return { id: accountId };
  }

  // --- Postiz org-level channel connect (postiz mode) -------------------------

  /** Every channel in the org workspace. Throws when Postiz is unreachable: an outage is not "no channels". */
  private async postizChannels(): Promise<PostizChannel[]> {
    let list: unknown = null;
    try {
      const res = await fetch(`${this.postizBase}/integrations`, {
        headers: { Authorization: this.env.POSTIZ_API_KEY },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) list = await res.json();
      else this.log.warn(`Postiz /integrations answered ${res.status}`);
    } catch (e) {
      this.log.warn(`Postiz /integrations failed: ${(e as Error).message}`);
    }
    if (!Array.isArray(list)) {
      throw new BadRequestException("Could not reach the posting service. Please try again.");
    }
    return list as PostizChannel[];
  }

  /** Ask Postiz for the OAuth URL that adds a channel to our org workspace. */
  private async postizConnectUrl(platform: ChannelPlatform): Promise<string> {
    const label = platform === "instagram" ? "Instagram" : "YouTube";
    try {
      const res = await fetch(`${this.postizBase}/social/${platform}`, {
        headers: { Authorization: this.env.POSTIZ_API_KEY },
        signal: AbortSignal.timeout(20_000),
      });
      const json = (await res.json()) as { url?: unknown } | null;
      if (res.ok && json?.url) return String(json.url);
      this.log.warn(`Postiz ${platform} connect answered ${res.status}`);
    } catch (e) {
      this.log.warn(`Postiz ${platform} connect failed: ${(e as Error).message}`);
    }
    throw new BadRequestException(`Could not reach Postiz to start ${label} connect.`);
  }

  private lockKey(platform: ChannelPlatform, userId: string): string {
    return platform === "instagram" ? igConnectLockKey(userId) : ytConnectLockKey(userId);
  }

  /** Save which channels exist now, then hand back the login URL. Frees the lock if any step fails. */
  private async startPostizConnect(
    userId: string,
    platform: ChannelPlatform,
  ): Promise<{ url: string; isPrimary: boolean }> {
    try {
      const snapshot = (await this.postizChannels())
        .filter((c) => isPlatformChannel(platform, c))
        .map((c) => String(c.id));
      const url = await this.postizConnectUrl(platform);
      // Remove stale pending rows so finalize always works on exactly one.
      await this.prisma.socialAccount.deleteMany({
        where: { userId, platform, connected: false, remoteUserId: null },
      });
      const isPrimary = (await this.prisma.socialAccount.count({ where: { userId, platform, connected: true } })) === 0;
      await this.prisma.socialAccount.create({
        data: { userId, platform, type: "creator", connected: false, isPrimary, handle: null, accessTokenEnc: JSON.stringify(snapshot) },
      });
      return { url, isPrimary };
    } catch (e) {
      await this.lock.releaseLock(this.lockKey(platform, userId));
      throw e;
    }
  }

  private pendingRow(userId: string, platform: ChannelPlatform) {
    return this.prisma.socialAccount.findFirst({
      where: {
        userId,
        platform,
        connected: false,
        remoteUserId: null,
        createdAt: { gte: new Date(Date.now() - PENDING_CONNECT_MS) },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /** Channels this worker may link right now. */
  private async claimable(
    userId: string,
    platform: ChannelPlatform,
    pending: { accessTokenEnc: string | null; createdAt: Date },
  ): Promise<PostizChannel[]> {
    const channels = await this.postizChannels();
    const linked = await this.prisma.socialAccount.findMany({
      where: { platform, remoteUserId: { in: channels.map((c) => String(c.id)) } },
      select: { userId: true, remoteUserId: true, connected: true },
    });
    const ids = (rows: typeof linked) => new Set(rows.map((r) => r.remoteUserId!));
    return claimableChannels({
      platform,
      channels,
      snapshot: parseSnapshot(pending.accessTokenEnc),
      startedAt: pending.createdAt,
      previouslyMine: ids(linked.filter((r) => r.userId === userId)),
      claimedByOthers: ids(linked.filter((r) => r.userId !== userId && r.connected)),
    });
  }

  private async listPending(userId: string, platform: ChannelPlatform) {
    const pending = await this.pendingRow(userId, platform);
    if (!pending) return [];
    return (await this.claimable(userId, platform, pending)).map((c) => ({
      id: String(c.id),
      handle: String(c.profile ?? "").replace(/^@/, "") || null,
      name: String(c.name ?? "") || null,
    }));
  }

  /** Instagram channels this worker can pick from after finishing the login. */
  async getPendingChannels(userId: string): Promise<{ id: string; handle: string | null; name: string | null }[]> {
    return this.listPending(userId, "instagram");
  }

  /** Link the picked channel; without an id, the first channel this worker may claim. */
  async finalizePostizConnect(userId: string, integrationId?: string): Promise<SocialAccountInfo> {
    return this.finalizeConnect(userId, "instagram", integrationId);
  }

  private async finalizeConnect(
    userId: string,
    platform: ChannelPlatform,
    integrationId?: string,
  ): Promise<SocialAccountInfo> {
    const label = platform === "instagram" ? "Instagram" : "YouTube";
    const pending = await this.pendingRow(userId, platform);
    if (!pending) throw new BadRequestException(`No pending ${label} connect found. Start again.`);
    try {
      const claimable = await this.claimable(userId, platform, pending);
      const match = integrationId
        ? claimable.find((c) => String(c.id) === integrationId)
        : claimable[0];
      if (!integrationId && claimable.length > 1) {
        throw new BadRequestException(`More than one ${label} channel was found. Please choose yours.`);
      }
      if (!match) {
        throw new BadRequestException(
          `No new ${label} channel was found for you. Finish the login in the browser that opened, then try again.`,
        );
      }
      const remoteUserId = String(match.id);
      // A row this worker already has for the channel (linked now or earlier) is reused.
      const own = await this.prisma.socialAccount.findFirst({ where: { userId, platform, remoteUserId } });
      const hasPrimary = await this.prisma.socialAccount.count({
        where: { userId, platform, connected: true, isPrimary: true },
      });
      const a = await this.prisma.socialAccount.update({
        where: { id: own?.id ?? pending.id },
        data: {
          connected: true,
          remoteUserId,
          handle: channelHandle(match),
          accessTokenEnc: null,
          isPrimary: own?.connected ? own.isPrimary : hasPrimary === 0,
        },
      });
      await this.prisma.socialAccount.deleteMany({
        where: { userId, platform, connected: false, remoteUserId: null },
      });
      return this.toInfo(a);
    } finally {
      await this.lock.releaseLock(this.lockKey(platform, userId));
    }
  }

  // --- YouTube (postiz mode) ---------------------------------------------------

  async connectYoutube(userId: string): Promise<{ authorizeUrl: string; mode: string }> {
    const acquired = await this.lock.acquireLock(ytConnectLockKey(userId), IG_CONNECT_LOCK_TTL);
    if (!acquired) {
      const remaining = await this.lock.lockTtl(ytConnectLockKey(userId));
      throw new ConflictException(
        `Another YouTube connection is in progress. Try again in ${Math.ceil(remaining / 60)} minute(s).`,
      );
    }
    const { url } = await this.startPostizConnect(userId, "youtube");
    return { authorizeUrl: url, mode: "postiz" };
  }

  async disconnectYoutube(userId: string, accountId: string): Promise<{ id: string }> {
    return this.disconnect(userId, accountId, "youtube");
  }

  async getPendingYoutubeChannels(userId: string): Promise<{ id: string; handle: string | null; name: string | null }[]> {
    return this.listPending(userId, "youtube");
  }

  async finalizeYoutubeConnect(userId: string, integrationId?: string): Promise<SocialAccountInfo> {
    if (!integrationId) throw new BadRequestException("No YouTube channel selected.");
    return this.finalizeConnect(userId, "youtube", integrationId);
  }

  async publishToYoutube(
    userId: string,
    creativeId: string,
    mediaUrlOverride?: string,
    socialAccountId?: string,
    /** The words the worker approved in the app; then the account's row is already taken for this post. */
    approvedCaption?: string,
  ): Promise<{ published: boolean; remoteId: string }> {
    const creative = await this.prisma.creative.findUnique({ where: { id: creativeId } });
    if (!creative) throw new NotFoundException("Creative not found.");
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const render = await this.prisma.personalizedRender.findUnique({ where: { userId_creativeId: { userId, creativeId } } });
    // YouTube is always video → prefer the composited banner video, like the IG path.
    const mediaUrl = this.resolveMediaUrl(mediaUrlOverride ?? render?.cachedVideoUrl ?? render?.cachedUrl ?? creative.sourceKey);
    const caption = approvedCaption ?? this.captionFor(creative.captionVariants, user.preferredLanguage);
    const acct = socialAccountId
      ? await this.prisma.socialAccount.findFirst({ where: { id: socialAccountId, userId, platform: "youtube" } })
      : await this.prisma.socialAccount.findFirst({ where: { userId, platform: "youtube", isPrimary: true, connected: true } })
        ?? await this.prisma.socialAccount.findFirst({ where: { userId, platform: "youtube", connected: true } });
    if (!acct || !acct.connected) throw new ForbiddenException("Connect a YouTube channel first.");
    const integrationId = acct.remoteUserId;
    if (!integrationId) throw new ForbiddenException("YouTube channel not linked. Reconnect.");
    // A channel can be disabled on the Postiz side (plan limits / disconnects)
    // after we linked it — surface that clearly instead of a cryptic 400. Only
    // trust an actual list from Postiz; a fetch failure returns null, and we
    // must NOT report a transient outage as "channel disabled".
    const enabledIds = await this.postizYoutubeIntegrationIds();
    if (enabledIds !== null && !enabledIds.includes(integrationId)) {
      throw new ForbiddenException("This YouTube channel is disabled in Postiz. Reconnect a different channel.");
    }
    const send = () => this.sendToYoutube(integrationId, mediaUrl, caption);
    const remoteId = approvedCaption !== undefined ? await send() : await this.sendOnce(userId, creativeId, acct, send);
    return { published: true, remoteId };
  }

  private async sendToYoutube(integrationId: string, mediaUrl: string, caption: string): Promise<string> {
    // Postiz has no "POST /media {url}" endpoint (404). The working pattern —
    // same as the Instagram provider — is: fetch the media bytes (here, the
    // banner video the PHONE rendered and uploaded to the CDN), then multipart
    // POST it to /upload, and use the returned {id, path} in the post.
    const { buf, name } = await this.fetchTrustedMediaBytes(mediaUrl);
    const form = new FormData();
    form.append("file", new Blob([buf], { type: "video/mp4" }), name);
    const mediaRes = await fetch(`${this.postizBase}/upload`, {
      method: "POST",
      headers: { Authorization: this.env.POSTIZ_API_KEY },
      body: form,
    });
    if (mediaRes.status === 429) throw new PostingLimitError();
    let media: any;
    try { media = await mediaRes.json(); } catch { media = {}; }
    if (!mediaRes.ok || !media?.id) {
      throw new BadRequestException(`YouTube media upload failed: ${media?.msg ?? media?.message ?? mediaRes.status}`);
    }
    // YouTube requires a title; Postiz rejects the post without one.
    const title = (caption.split("\n")[0] || "myTRS video").slice(0, 100);
    const publishRes = await sendPost(`${this.postizBase}/posts`, {
      method: "POST",
      headers: { Authorization: this.env.POSTIZ_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "now",
        date: new Date().toISOString(),
        shortLink: false,
        tags: [],
        posts: [{
          integration: { id: integrationId },
          value: [{ content: caption, image: [{ id: media.id, path: media.path }] }],
          settings: { __type: "youtube", title, type: "public" },
        }],
      }),
    });
    let json: any;
    try { json = await publishRes.json(); } catch { json = {}; }
    if (!publishRes.ok) throw new BadRequestException(`YouTube publish failed: ${json?.message ?? publishRes.status}`);
    return String(json?.[0]?.id ?? json?.postId ?? json?.id ?? `yt_${Date.now()}`);
  }

  /**
   * A post by hand takes the same row as a post sent by the digital team, so the two can never
   * put one post on one account twice. After "check" a person has looked, so
   * they may send it again.
   */
  private async sendOnce(
    userId: string,
    creativeId: string,
    acct: { id: string; platform: SocialPlatform },
    send: () => Promise<string>,
  ): Promise<string> {
    const row = { creativeId, socialAccountId: acct.id };
    const { count: isNew } = await this.prisma.accountPost.createMany({
      data: [{ ...row, userId, platform: acct.platform, status: "posting", approvedAt: new Date() }],
      skipDuplicates: true,
    });
    const { count: isTaken } = isNew
      ? { count: 1 }
      : await this.prisma.accountPost.updateMany({
          where: { ...row, status: { notIn: ["posting", "posted"] } },
          data: { status: "posting", error: null, approvedAt: new Date() },
        });
    if (!isTaken) throw new ConflictException("This post is already on this account, or is being posted right now.");

    const note = (data: { status: "posted" | "failed" | "check"; remoteId?: string; error?: string }) =>
      this.prisma.accountPost
        .updateMany({ where: row, data })
        .catch((e: Error) => this.log.error(`could not note the post of ${creativeId} on ${acct.id}: ${e.message}`));
    try {
      const remoteId = await send();
      await note({ status: "posted", remoteId });
      return remoteId;
    } catch (e) {
      await note({ status: e instanceof PostingUnknownError ? "check" : "failed", error: (e as Error).message.slice(0, 300) });
      throw e;
    }
  }

  /** Enabled YouTube channel ids, or null when Postiz is unreachable (an outage is not "disabled"). */
  private async postizYoutubeIntegrationIds(): Promise<string[] | null> {
    try {
      return (await this.postizChannels())
        .filter((c) => isPlatformChannel("youtube", c))
        .map((c) => String(c.id));
    } catch {
      return null;
    }
  }

  // --- Meta OAuth (graph mode) -------------------------------------------------

  private signState(userId: string): string {
    const sig = sha256(`${userId}.${this.env.SOCIAL_TOKEN_ENC_KEY}`).slice(0, 24);
    return `${Buffer.from(userId).toString("base64url")}.${sig}`;
  }

  private verifyState(state: string): string | null {
    const [b64, sig] = state.split(".");
    if (!b64 || !sig) return null;
    const userId = Buffer.from(b64, "base64url").toString("utf8");
    return sha256(`${userId}.${this.env.SOCIAL_TOKEN_ENC_KEY}`).slice(0, 24) === sig ? userId : null;
  }

  getAuthorizeUrl(userId: string): string {
    const u = new URL(`https://www.facebook.com/${this.env.META_GRAPH_VERSION}/dialog/oauth`);
    u.searchParams.set("client_id", this.env.META_APP_ID);
    u.searchParams.set("redirect_uri", this.env.META_OAUTH_REDIRECT);
    u.searchParams.set("state", this.signState(userId));
    u.searchParams.set("scope", this.env.INSTAGRAM_SCOPES);
    u.searchParams.set("response_type", "code");
    return u.toString();
  }

  /** OAuth redirect handler: exchange code, discover the IG account, store the token. */
  async handleOAuthCallback(code: string, state: string): Promise<{ redirectUrl: string }> {
    const userId = this.verifyState(state);
    const fail = (msg: string) =>
      `${this.env.SOCIAL_CONNECT_RETURN_URL}?ig=error&reason=${encodeURIComponent(msg)}`;
    if (!userId) return { redirectUrl: fail("Invalid OAuth state") };

    try {
      const shortTok = await this.exchangeCode(code);
      const longTok = await this.exchangeLongLived(shortTok);
      const account = await this.discoverIgAccount(longTok.token);
      if (!account) return { redirectUrl: fail("No Instagram Business account linked to a Page") };

      const existingGraph = await this.prisma.socialAccount.findFirst({ where: { userId, platform: "instagram", remoteUserId: account.igUserId } });
      const noneConnected = (await this.prisma.socialAccount.count({ where: { userId, platform: "instagram", connected: true } })) === 0;
      if (existingGraph) {
        await this.prisma.socialAccount.update({
          where: { id: existingGraph.id },
          data: { type: "business", connected: true, handle: account.username, remoteUserId: account.igUserId, accessTokenEnc: encryptSecret(account.pageToken, this.env.SOCIAL_TOKEN_ENC_KEY), tokenExpiresAt: longTok.expiresAt },
        });
      } else {
        await this.prisma.socialAccount.create({
          data: { userId, platform: "instagram", type: "business", connected: true, isPrimary: noneConnected, handle: account.username, remoteUserId: account.igUserId, accessTokenEnc: encryptSecret(account.pageToken, this.env.SOCIAL_TOKEN_ENC_KEY), tokenExpiresAt: longTok.expiresAt },
        });
      }
      return { redirectUrl: `${this.env.SOCIAL_CONNECT_RETURN_URL}?ig=connected` };
    } catch (e) {
      this.log.error(`IG OAuth callback failed: ${(e as Error).message}`);
      return { redirectUrl: fail((e as Error).message) };
    }
  }

  private async exchangeCode(code: string): Promise<string> {
    const u = new URL(`${this.graphBase}/oauth/access_token`);
    u.searchParams.set("client_id", this.env.META_APP_ID);
    u.searchParams.set("client_secret", this.env.META_APP_SECRET);
    u.searchParams.set("redirect_uri", this.env.META_OAUTH_REDIRECT);
    u.searchParams.set("code", code);
    const json = await this.fetchJson(u.toString());
    return json.access_token as string;
  }

  private async exchangeLongLived(shortToken: string): Promise<{ token: string; expiresAt: Date | null }> {
    const u = new URL(`${this.graphBase}/oauth/access_token`);
    u.searchParams.set("grant_type", "fb_exchange_token");
    u.searchParams.set("client_id", this.env.META_APP_ID);
    u.searchParams.set("client_secret", this.env.META_APP_SECRET);
    u.searchParams.set("fb_exchange_token", shortToken);
    const json = await this.fetchJson(u.toString());
    const expiresAt = json.expires_in ? new Date(Date.now() + Number(json.expires_in) * 1000) : null;
    return { token: json.access_token as string, expiresAt };
  }

  private async discoverIgAccount(
    userToken: string,
  ): Promise<{ igUserId: string; username: string; pageToken: string } | null> {
    const u = new URL(`${this.graphBase}/me/accounts`);
    u.searchParams.set("fields", "access_token,instagram_business_account{id,username}");
    u.searchParams.set("access_token", userToken);
    const json = await this.fetchJson(u.toString());
    const page = (json.data ?? []).find((p: any) => p.instagram_business_account?.id);
    if (!page) return null;
    return {
      igUserId: String(page.instagram_business_account.id),
      username: String(page.instagram_business_account.username ?? "instagram"),
      pageToken: String(page.access_token),
    };
  }

  private async fetchJson(url: string): Promise<any> {
    const res = await fetch(url);
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error?.message ?? `Graph request failed (${res.status})`);
    return json;
  }

  // --- Publishing + insights ---------------------------------------------------

  private tokenFor(acct: { accessTokenEnc: string | null }): string | undefined {
    if (!acct.accessTokenEnc) return undefined;
    if (!this.graphMode) return acct.accessTokenEnc; // mock token, used by MockInstagramProvider
    try {
      return decryptSecret(acct.accessTokenEnc, this.env.SOCIAL_TOKEN_ENC_KEY);
    } catch {
      return acct.accessTokenEnc;
    }
  }

  private captionFor(variants: unknown, lang: string): string {
    const cv = (variants ?? {}) as CaptionVariants;
    return cv[lang as keyof CaptionVariants] ?? cv.te ?? cv.en ?? "";
  }

  /** Publish a worker's personalized creative to their connected Instagram. */
  async publishToInstagram(
    userId: string,
    creativeId: string,
    kind: "feed" | "story" | "reel" = "feed",
    mediaUrlOverride?: string,
    socialAccountId?: string,
    /** The words the worker approved in the app; then the account's row is already taken for this post. */
    approvedCaption?: string,
  ): Promise<{ published: boolean; remoteId: string }> {
    const creative = await this.prisma.creative.findUnique({ where: { id: creativeId } });
    if (!creative) throw new NotFoundException("Creative not found.");
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const render = await this.prisma.personalizedRender.findUnique({
      where: { userId_creativeId: { userId, creativeId } },
    });
    // For videos, prefer the server-composited banner video; images use cachedUrl.
    const personalized = creative.type === "video" ? render?.cachedVideoUrl : render?.cachedUrl;
    const mediaUrl = this.resolveMediaUrl(mediaUrlOverride ?? personalized ?? creative.sourceKey);
    const caption = approvedCaption ?? this.captionFor(creative.captionVariants, user.preferredLanguage);

    const acct = socialAccountId
      ? await this.prisma.socialAccount.findFirst({ where: { id: socialAccountId, userId, platform: "instagram" } })
      : await this.prisma.socialAccount.findFirst({ where: { userId, platform: "instagram", isPrimary: true, connected: true } })
        ?? await this.prisma.socialAccount.findFirst({ where: { userId, platform: "instagram", connected: true } });
    if (!acct || !acct.connected || acct.type === "personal") {
      throw new ForbiddenException("Connect a Creator/Business Instagram account first.");
    }

    const send = async () => {
      try {
        const { remoteId } = await this.ig.publish({
          account: {
            handle: acct.handle ?? "",
            accessToken: this.postizMode ? undefined : this.tokenFor(acct),
            igUserId: this.postizMode ? undefined : acct.remoteUserId ?? undefined,
            integrationId: this.postizMode ? acct.remoteUserId ?? undefined : undefined,
          },
          mediaUrl,
          caption,
          kind,
        });
        return remoteId;
      } catch (e) {
        if (e instanceof PostingLimitError || e instanceof PostingUnknownError) throw e;
        // Provider failures (expired/missing token, API errors) are a user-fixable
        // state, not a server fault — surface a clean 400 instead of a 500.
        throw new BadRequestException(
          `Instagram publish failed: ${(e as Error).message}. Try reconnecting your Instagram account.`,
        );
      }
    };
    // A story is gone in a day, so it does not count as the post of this account.
    const remoteId = approvedCaption !== undefined || kind === "story" ? await send() : await this.sendOnce(userId, creativeId, acct, send);
    // It is online now: a failed reach record must not look like a failed post.
    await this.upsertShareReachEvent(userId, creativeId, remoteId)
      .catch((e: Error) => this.log.error(`reach record for ${remoteId}: ${e.message}`));
    return { published: true, remoteId };
  }

  private async upsertShareReachEvent(userId: string, creativeId: string, remoteId: string) {
    let share = await this.prisma.shareEvent.findFirst({ where: { userId, creativeId } });
    if (!share) {
      share = await this.prisma.shareEvent.create({
        data: {
          userId,
          creativeId,
          channel: "instagram_feed",
          trackedLinkId: `${userId.slice(-6)}-${creativeId.slice(-6)}-ig${remoteId.slice(-8)}`,
          basePointsAwarded: 0,
        },
      });
    }
    await this.prisma.reachEvent.upsert({
      where: { shareEventId_source: { shareEventId: share.id, source: "instagram_insights" } },
      create: { shareEventId: share.id, igMediaId: remoteId, source: "instagram_insights", uniqueCount: 0 },
      update: { igMediaId: remoteId },
    });
  }

  async syncInstagram(userId: string): Promise<SyncResult> {
    const acct = await this.prisma.socialAccount.findFirst({
      where: { userId, platform: "instagram", connected: true },
      orderBy: { isPrimary: "desc" },
    });
    if (!acct || !acct.connected || acct.type === "personal") {
      return {
        synced: false,
        reason:
          "Personal/unconnected Instagram earns base points only. Switch to a Creator account and connect to earn full Instagram points.",
        awarded: 0,
        posts: 0,
      };
    }
    if (this.graphMode) return this.syncGraph(userId, acct);
    // The mock provider invents reach numbers; those must never become real points.
    if (this.env.NODE_ENV === "production") {
      return { synced: false, reason: "Instagram insights are not available yet.", awarded: 0, posts: 0 };
    }
    return this.syncMock(userId, acct);
  }

  /** Graph mode: pull insights for media this worker actually published via the API. */
  private async syncGraph(
    userId: string,
    acct: { accessTokenEnc: string | null },
  ): Promise<SyncResult> {
    const token = this.tokenFor(acct);
    const events = await this.prisma.reachEvent.findMany({
      where: { source: "instagram_insights", shareEvent: { userId }, igMediaId: { not: null } },
      include: { shareEvent: true },
      take: 25,
    });
    let awarded = 0;
    for (const ev of events) {
      const insights = await this.ig
        .getInsights({ mediaId: ev.igMediaId!, accessToken: token })
        .catch((e) => {
          this.log.warn(`insights failed for ${ev.igMediaId}: ${(e as Error).message}`);
          return null;
        });
      if (!insights) continue;
      await this.prisma.reachEvent.update({
        where: { id: ev.id },
        data: {
          uniqueCount: insights.reach,
          views: insights.views,
          likes: insights.likes,
          comments: insights.comments,
        },
      });
      const target = Math.round(computeSharePoints(insights.reach));
      const delta = target - ev.awardedPoints;
      if (delta > 0) {
        await this.scoring.award(userId, "share", delta, {
          instagram: true,
          shareEventId: ev.shareEventId,
        });
        await this.prisma.reachEvent.update({ where: { id: ev.id }, data: { awardedPoints: target } });
        awarded += delta;
      }
    }
    return { synced: true, awarded, posts: events.length };
  }

  /** Dev mode: synthesize insights for the worker's recent shares (deterministic). */
  private async syncMock(
    userId: string,
    acct: { accessTokenEnc: string | null },
  ): Promise<SyncResult> {
    const shares = await this.prisma.shareEvent.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
    let awarded = 0;
    for (const s of shares) {
      const mediaId = `ig_${s.id}`;
      const insights = await this.ig.getInsights({
        mediaId,
        accessToken: acct.accessTokenEnc ?? undefined,
      });
      const existing = await this.prisma.reachEvent.findUnique({
        where: { shareEventId_source: { shareEventId: s.id, source: "instagram_insights" } },
      });
      const reachEvent = await this.prisma.reachEvent.upsert({
        where: { shareEventId_source: { shareEventId: s.id, source: "instagram_insights" } },
        create: {
          shareEventId: s.id,
          igMediaId: mediaId,
          source: "instagram_insights",
          uniqueCount: insights.reach,
          views: insights.views,
          likes: insights.likes,
          comments: insights.comments,
        },
        update: {
          uniqueCount: insights.reach,
          views: insights.views,
          likes: insights.likes,
          comments: insights.comments,
        },
      });
      const target = Math.round(computeSharePoints(reachEvent.uniqueCount));
      const prevAwarded = existing?.awardedPoints ?? 0;
      const delta = target - prevAwarded;
      if (delta > 0) {
        await this.scoring.award(userId, "share", delta, { instagram: true, shareEventId: s.id });
        await this.prisma.reachEvent.update({
          where: { id: reachEvent.id },
          data: { awardedPoints: target },
        });
        awarded += delta;
      }
    }
    return { synced: true, awarded, posts: shares.length };
  }
}
