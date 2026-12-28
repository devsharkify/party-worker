/** One entry of Postiz `GET /integrations`. */
export type PostizChannel = Record<string, unknown>;
export type ChannelPlatform = "instagram" | "youtube";

const INSTAGRAM_IDS = new Set(["instagram", "instagram_business", "facebook_instagram"]);

export function isPlatformChannel(platform: ChannelPlatform, c: PostizChannel): boolean {
  const kind = String(c.identifier ?? "");
  const matches = platform === "instagram" ? INSTAGRAM_IDS.has(kind) : kind.includes("youtube");
  return matches && !c.disabled && Boolean(c.id);
}

/** The channel ids saved when the worker pressed Connect; null when none were saved. */
export function parseSnapshot(raw: string | null): Set<string> | null {
  try {
    const ids: unknown = JSON.parse(raw ?? "");
    return Array.isArray(ids) ? new Set(ids.map(String)) : null;
  } catch {
    return null;
  }
}

/**
 * Channels this worker may link. The Postiz workspace holds EVERY worker's
 * channels, so a channel qualifies only if it appeared after this worker pressed
 * Connect, or if this worker linked it before. Never offer the whole list.
 */
export function claimableChannels(opts: {
  platform: ChannelPlatform;
  channels: PostizChannel[];
  snapshot: Set<string> | null;
  startedAt: Date;
  previouslyMine: Set<string>;
  claimedByOthers: Set<string>;
}): PostizChannel[] {
  const { platform, channels, snapshot, startedAt, previouslyMine, claimedByOthers } = opts;
  return channels.filter((c) => {
    if (!isPlatformChannel(platform, c)) return false;
    const id = String(c.id);
    if (claimedByOthers.has(id)) return false;
    if (previouslyMine.has(id)) return true;
    if (snapshot) return !snapshot.has(id);
    const created = Date.parse(String(c.createdAt ?? ""));
    return Number.isFinite(created) && created > startedAt.getTime();
  });
}

export const channelHandle = (c: PostizChannel): string | null =>
  String(c.profile || c.name || "").replace(/^@/, "") || null;
