import { Injectable } from "@nestjs/common";
import {
  applyDecay,
  nextTierProgress,
  POOL,
  SCORING,
  tierForReputation,
  type LeaderboardEntry,
  type LeaderboardView,
  type OrgUnitType,
  type PoolView,
  type ScoreReason,
  type ScoreSummary,
} from "@pw/shared";
import { Prisma } from "@prisma/client";
import { REAL_MEMBER } from "../users/account-deletion.service";
import { PrismaService } from "../prisma/prisma.service";
import { OrgService } from "../org/org.service";
import { PushService } from "../push/push.service";

const IST_OFFSET_MS = 5.5 * 3600_000;

/** Monday 00:00 IST of the current league week (the weekly reset runs in IST). */
export function mondayOf(date = new Date()): Date {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const day = (ist.getUTCDay() + 6) % 7; // Monday=0
  ist.setUTCDate(ist.getUTCDate() - day);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - IST_OFFSET_MS);
}

/** Entries that are bookkeeping, not something the worker did. */
const NON_ACTIVITY_REASONS: ScoreReason[] = [
  "decay",
  "streak",
  "fraud_reversal",
  "league_promote",
  "league_demote",
];

/** IST (UTC+5:30, no DST) calendar-day key — streaks follow the worker's day. */
function istDayKey(d: Date): string {
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export interface AwardResult {
  pointsAwarded: number;
  lifetimeReputation: number;
  weeklyLeaguePoints: number;
  tier: ReturnType<typeof tierForReputation>;
}

@Injectable()
export class ScoringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly org: OrgService,
    private readonly push: PushService,
  ) {}

  /**
   * Award points. Most reasons add to BOTH weekly (leaderboard) and lifetime
   * (reputation/tier). Decay passes negative points and touches lifetime only.
   */
  async award(
    userId: string,
    reason: ScoreReason,
    points: number,
    meta?: Record<string, unknown>,
  ): Promise<AwardResult> {
    return this.prisma.$transaction((tx) => this.awardInTx(tx, userId, reason, points, meta));
  }

  /**
   * Award only if this worker was never paid for the same reason and meta value.
   * The check runs under the worker's row lock, so parallel requests pay once.
   * Returns null when it was already paid.
   */
  async awardOnce(
    userId: string,
    reason: ScoreReason,
    points: number,
    key: { field: string; value: string },
  ): Promise<AwardResult | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      const paid = await tx.scoreEntry.findFirst({
        where: { userId, reason, meta: { path: [key.field], equals: key.value } },
        select: { id: true },
      });
      if (paid) return null;
      return this.awardInTx(tx, userId, reason, points, { [key.field]: key.value });
    });
  }

  private async awardInTx(
    tx: Prisma.TransactionClient,
    userId: string,
    reason: ScoreReason,
    points: number,
    meta?: Record<string, unknown>,
  ): Promise<AwardResult> {
    // Lock the row: totals are computed from what we read, so two awards at the
    // same moment would otherwise overwrite each other and lose points.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const isActivity = points > 0 && !NON_ACTIVITY_REASONS.includes(reason);

    // Streak maintenance: the first POSITIVE activity of each IST day extends
    // (or restarts) the streak. The bonus rewards CONTINUING a streak (day 2+).
    // Decay/streak/fraud entries are bookkeeping, not worker activity.
    let streakDays = user.streakDays ?? 0;
    let streakBonus = 0;
    if (isActivity) {
      const now = new Date();
      const today = istDayKey(now);
      // Measured from the last scored activity, not lastActiveAt: signing in also
      // touches lastActiveAt, which used to swallow that day's streak.
      const last = await tx.scoreEntry.findFirst({
        where: { userId, points: { gt: 0 }, reason: { notIn: NON_ACTIVITY_REASONS } },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      const prevKey = last ? istDayKey(last.createdAt) : null;
      if (prevKey !== today) {
        const yesterday = istDayKey(new Date(now.getTime() - 24 * 3600_000));
        streakDays = prevKey === yesterday ? streakDays + 1 : 1;
        if (streakDays >= 2) streakBonus = SCORING.STREAK_PER_DAY;
      }
    }

    const weeklyDelta = reason === "decay" ? 0 : points;
    const lifetimeDelta = points;
    const newLifetime = Math.max(0, user.lifetimeReputation + lifetimeDelta + streakBonus);
    const newWeekly = Math.max(0, user.weeklyLeaguePoints + weeklyDelta + streakBonus);
    const tier = tierForReputation(newLifetime);

    await tx.user.update({
      where: { id: userId },
      data: {
        lifetimeReputation: newLifetime,
        weeklyLeaguePoints: newWeekly,
        tier,
        // Penalties must not make an idle worker look active.
        ...(isActivity ? { lastActiveAt: new Date() } : {}),
        streakDays,
      },
    });
    await tx.scoreEntry.create({
      data: {
        userId,
        reason,
        points,
        weeklyDelta,
        lifetimeDelta,
        meta: (meta ?? undefined) as any,
      },
    });
    if (streakBonus > 0) {
      await tx.scoreEntry.create({
        data: {
          userId,
          reason: "streak",
          points: streakBonus,
          weeklyDelta: streakBonus,
          lifetimeDelta: streakBonus,
          meta: { streakDays } as any,
        },
      });
    }

    return { pointsAwarded: points, lifetimeReputation: newLifetime, weeklyLeaguePoints: newWeekly, tier };
  }

  private toEntries(
    users: { id: string; name: string; photoUrl: string | null; tier: any; weeklyLeaguePoints: number; isVerified?: boolean }[],
    viewerId: string,
  ): LeaderboardEntry[] {
    return users.map((u, i) => ({
      rank: i + 1,
      userId: u.id,
      name: u.name,
      photoUrl: u.photoUrl,
      tier: u.tier,
      points: u.weeklyLeaguePoints,
      isViewer: u.id === viewerId,
      isVerified: u.isVerified ?? false,
    }));
  }

  async getLeaderboard(userId: string, level: OrgUnitType): Promise<LeaderboardView> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const target = await this.org.getAncestorAtLevel(user.orgUnitId, level);
    if (!target) {
      return { level, orgUnitId: "", orgUnitName: "", viewerRank: null, entries: [] };
    }
    const ids = await this.org.getDescendantIds(target.id);
    const top = await this.prisma.user.findMany({
      where: { orgUnitId: { in: ids }, ...REAL_MEMBER },
      orderBy: [{ weeklyLeaguePoints: "desc" }, { lifetimeReputation: "desc" }],
      take: 50,
      select: { id: true, name: true, photoUrl: true, tier: true, weeklyLeaguePoints: true, isVerified: true },
    });
    const higher = await this.prisma.user.count({
      where: { orgUnitId: { in: ids }, weeklyLeaguePoints: { gt: user.weeklyLeaguePoints } },
    });
    return {
      level,
      orgUnitId: target.id,
      orgUnitName: target.name,
      viewerRank: higher + 1,
      entries: this.toEntries(top, userId),
    };
  }

  async getScoreSummary(userId: string): Promise<ScoreSummary> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const chain = await this.org.getAncestorChain(user.orgUnitId);
    const ranks: Partial<Record<OrgUnitType, number>> = {};
    for (const node of chain) {
      const ids = await this.org.getDescendantIds(node.id);
      const higher = await this.prisma.user.count({
        where: { orgUnitId: { in: ids }, weeklyLeaguePoints: { gt: user.weeklyLeaguePoints } },
      });
      ranks[node.type] = higher + 1;
    }
    const prog = nextTierProgress(user.lifetimeReputation);
    return {
      lifetimeReputation: user.lifetimeReputation,
      weeklyLeaguePoints: user.weeklyLeaguePoints,
      tier: user.tier,
      nextTier: prog.next,
      pointsToNextTier: prog.remaining,
      streakDays: user.streakDays,
      ranks,
    };
  }

  /** The worker's weekly league: leagueTier-matched ~30-person pool with REAL promote/demote. */
  async getPool(userId: string): Promise<PoolView> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const cohort = await this.prisma.user.findMany({
      where: { leagueTier: user.leagueTier, ...REAL_MEMBER },
      orderBy: [{ weeklyLeaguePoints: "desc" }, { lifetimeReputation: "desc" }],
      take: POOL.SIZE,
      select: { id: true, name: true, photoUrl: true, tier: true, weeklyLeaguePoints: true, isVerified: true },
    });
    const viewerIndex = cohort.findIndex((u) => u.id === userId);
    return {
      poolId: `${user.leagueTier}-${mondayOf().toISOString().slice(0, 10)}`,
      weekStart: mondayOf().toISOString(),
      size: POOL.SIZE,
      promoteTop: POOL.PROMOTE_TOP,
      demoteBottom: POOL.DEMOTE_BOTTOM,
      viewerRank: viewerIndex >= 0 ? viewerIndex + 1 : null,
      entries: this.toEntries(cohort, userId),
    };
  }

  // -------------------------------------------------------------------------
  // Maintenance — invoked by the admin endpoints and the daily interval.
  // -------------------------------------------------------------------------

  /** Reset every worker's weekly league points to 0 (start of a new league week). */
  async resetWeekly(): Promise<{ affected: number }> {
    const res = await this.prisma.user.updateMany({ data: { weeklyLeaguePoints: 0 } });
    return { affected: res.count };
  }

  private static readonly TIER_ORDER: ReadonlyArray<string> = [
    "karyakarta",
    "sevak",
    "pramukh",
    "nayak",
    "ratna",
  ];

  /**
   * League rollover — the promote/demote the PoolCard has always displayed,
   * finally executed. Per leagueTier cohort, the ~30-person pool (top of the
   * cohort by weekly points) promotes its top PROMOTE_TOP scorers (>0 pts) one
   * league up and demotes its bottom DEMOTE_BOTTOM one league down. Workers
   * outside the pool are untouched. leagueTier is competition-only — the
   * reputation-derived `tier` (badges/labels) is never touched here.
   */
  async applyLeagueRollover(): Promise<{ promoted: number; demoted: number }> {
    const ORDER = ScoringService.TIER_ORDER;
    const week = mondayOf().toISOString().slice(0, 10);

    // Snapshot ALL cohorts first so a user moved by this rollover can never be
    // re-evaluated in their destination cohort within the same rollover.
    const everyone = await this.prisma.user.findMany({
      where: REAL_MEMBER,
      select: { id: true, leagueTier: true, weeklyLeaguePoints: true, lifetimeReputation: true },
    });
    const byCohort = new Map<string, typeof everyone>();
    for (const u of everyone) {
      const arr = byCohort.get(u.leagueTier) ?? [];
      arr.push(u);
      byCohort.set(u.leagueTier, arr);
    }

    const moves: { id: string; from: string; to: string; reason: string }[] = [];
    for (let t = 0; t < ORDER.length; t++) {
      const cohort = (byCohort.get(ORDER[t]!) ?? []).sort(
        (a, b) =>
          b.weeklyLeaguePoints - a.weeklyLeaguePoints ||
          b.lifetimeReputation - a.lifetimeReputation,
      );
      const pool = cohort.slice(0, POOL.SIZE);
      // Nobody scored: the week was already settled (or idle). Without this, running
      // the rollover twice would demote the same people again.
      if (pool.length === 0 || pool[0]!.weeklyLeaguePoints <= 0) continue;

      if (t < ORDER.length - 1) {
        for (const u of pool.slice(0, POOL.PROMOTE_TOP)) {
          if (u.weeklyLeaguePoints > 0) {
            moves.push({ id: u.id, from: ORDER[t]!, to: ORDER[t + 1]!, reason: "league_promote" });
          }
        }
      }
      // Demotion only when the cohort actually filled a pool, never below floor.
      if (t > 0 && pool.length === POOL.SIZE) {
        for (const u of pool.slice(POOL.SIZE - POOL.DEMOTE_BOTTOM)) {
          moves.push({ id: u.id, from: ORDER[t]!, to: ORDER[t - 1]!, reason: "league_demote" });
        }
      }
    }

    for (const m of moves) {
      await this.prisma.$transaction([
        this.prisma.user.update({ where: { id: m.id }, data: { leagueTier: m.to as any } }),
        this.prisma.scoreEntry.create({
          data: {
            userId: m.id,
            reason: m.reason as any,
            points: 0,
            weeklyDelta: 0,
            lifetimeDelta: 0,
            meta: { from: m.from, to: m.to, week } as any,
          },
        }),
      ]);
    }

    return {
      promoted: moves.filter((m) => m.reason === "league_promote").length,
      demoted: moves.filter((m) => m.reason === "league_demote").length,
    };
  }

  /** Monday rollover: settle promotions/demotions, then open the new week at 0. */
  async runWeeklyRollover(): Promise<{ affected: number; promoted: number; demoted: number }> {
    const { promoted, demoted } = await this.applyLeagueRollover();
    const { affected } = await this.resetWeekly();
    return { affected, promoted, demoted };
  }

  /**
   * Decay lifetimeReputation for users inactive > INACTIVE_DAYS. Reduction uses
   * the shared applyDecay() for the whole weeks inactive that have NOT been charged
   * yet (this runs every 6 hours, so each week must be applied exactly once). The
   * running total is kept in the 'decay' ScoreEntry meta. Returns users adjusted.
   */
  async applyDecayForInactive(): Promise<{ affected: number }> {
    const INACTIVE_DAYS = 7;
    const DAY_MS = 24 * 3600_000;
    const cutoff = new Date(Date.now() - INACTIVE_DAYS * DAY_MS);

    const stale = await this.prisma.user.findMany({
      where: { lastActiveAt: { lt: cutoff }, lifetimeReputation: { gt: 0 } },
      select: { id: true, lifetimeReputation: true, lastActiveAt: true, tier: true },
    });

    const decayEntries = await this.prisma.scoreEntry.findMany({
      where: { reason: "decay", userId: { in: stale.map((u) => u.id) } },
      orderBy: { createdAt: "asc" },
      select: { userId: true, createdAt: true, meta: true },
    });
    const latestDecay = new Map(decayEntries.map((e) => [e.userId, e]));

    let affected = 0;
    for (const u of stale) {
      const lastActive = u.lastActiveAt ?? cutoff;
      const inactiveWeeks = Math.floor((Date.now() - lastActive.getTime()) / (7 * DAY_MS));
      const last = latestDecay.get(u.id);
      const chargedWeeks =
        last && last.createdAt > lastActive
          ? Number((last.meta as { inactiveWeeks?: number } | null)?.inactiveWeeks ?? 0)
          : 0;
      const dueWeeks = inactiveWeeks - chargedWeeks;
      if (dueWeeks <= 0) continue;

      const decayed = applyDecay(u.lifetimeReputation, dueWeeks);
      const delta = decayed - u.lifetimeReputation; // negative
      if (delta === 0) continue;

      // lastActiveAt is intentionally NOT touched, so decay doesn't reset inactivity.
      await this.award(u.id, "decay", delta, { inactiveWeeks });
      affected += 1;
    }
    return { affected };
  }

  /**
   * Worker-of-the-Week: run Sunday 23:30 IST (before Monday reset clears weekly points).
   * For each OrgUnit with active members, finds the top scorer and creates a NewsItem.
   * Also pushes a personal notification to each winner.
   */
  async pickWorkerOfWeek(): Promise<{ winners: number }> {
    const push = this.push;
    const news = this.prisma;
    const units = await this.prisma.orgUnit.findMany({ select: { id: true, name: true } });
    let winners = 0;

    for (const unit of units) {
      const top = await this.prisma.user.findFirst({
        where: { orgUnitId: unit.id, weeklyLeaguePoints: { gt: 0 } },
        orderBy: { weeklyLeaguePoints: "desc" },
        select: { id: true, name: true, weeklyLeaguePoints: true },
      });
      if (!top) continue;

      const title = `🏆 ఈ వారం ${unit.name} TRS ఛాంపియన్: ${top.name}`;
      const body = `${top.name} ఈ వారం ${top.weeklyLeaguePoints} పాయింట్లు సాధించారు! మీకు అభినందనలు 🎉 #TRS #Kavitha`;

      await news.newsItem.create({
        data: {
          handle: "@WotW",
          title: title.slice(0, 500),
          body: body.slice(0, 3000),
          status: "published",
          publishedAt: new Date(),
          orgUnitId: unit.id,
        },
      });

      // Personal push to the winner
      void push.pushToUser(top.id, "🏆 " + title, "మీరు ఈ వారం నంబర్ 1! 🎉", { type: "worker_of_week" }).catch(() => undefined);
      winners++;
    }
    return { winners };
  }

  /**
   * Verified Worker cron: daily check. Workers are "verified" when they have had
   * ≥1 share AND ≥1 grievance filed in the last 30 days, OR ≥100 lifetime points.
   */
  async runVerification(): Promise<{ verified: number; unverified: number }> {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 3600_000);

    // Workers who share
    const sharers = await this.prisma.scoreEntry.findMany({
      where: { reason: "share", createdAt: { gte: thirtyDaysAgo } },
      select: { userId: true },
      distinct: ["userId"],
    });
    const sharerIds = new Set(sharers.map((s) => s.userId));

    // Workers who filed grievances
    const filers = await this.prisma.grievance.findMany({
      where: { createdAt: { gte: thirtyDaysAgo } },
      select: { filedById: true },
      distinct: ["filedById"],
    });
    const filerIds = new Set(filers.map((f) => f.filedById));

    // High-reputation workers (100+ lifetime)
    const highRep = await this.prisma.user.findMany({
      where: { lifetimeReputation: { gte: 100 } },
      select: { id: true },
    });
    const highRepIds = new Set(highRep.map((u) => u.id));

    // All workers
    const all = await this.prisma.user.findMany({
      where: { role: "worker" },
      select: { id: true, isVerified: true },
    });

    let verified = 0;
    let unverified = 0;
    for (const u of all) {
      const shouldVerify = highRepIds.has(u.id) || (sharerIds.has(u.id) && filerIds.has(u.id));
      if (shouldVerify && !u.isVerified) {
        await this.prisma.user.update({
          where: { id: u.id },
          data: { isVerified: true, verifiedAt: new Date() },
        });
        verified++;
      } else if (!shouldVerify && u.isVerified) {
        await this.prisma.user.update({
          where: { id: u.id },
          data: { isVerified: false, verifiedAt: null },
        });
        unverified++;
      }
    }
    return { verified, unverified };
  }

  async getBadges(userId: string): Promise<{ key: string; label: string; earned: boolean }[]> {
    const [shares, grievances, recruits, checkIns, user] = await Promise.all([
      this.prisma.scoreEntry.count({ where: { userId, reason: "share" } }),
      this.prisma.grievance.count({ where: { filedById: userId } }),
      this.prisma.user.count({ where: { recruitedById: userId } }),
      this.prisma.checkIn.count({ where: { userId } }),
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { lifetimeReputation: true, isVerified: true, streakDays: true } }),
    ]);
    const pts = user.lifetimeReputation;

    return [
      { key: "first_share",   label: "First Share 🎉",          earned: shares >= 1 },
      { key: "sharer_10",     label: "10 Shares 📣",            earned: shares >= 10 },
      { key: "sharer_50",     label: "50 Shares 🔥",            earned: shares >= 50 },
      { key: "first_issue",   label: "Issue Reporter 📝",       earned: grievances >= 1 },
      { key: "issue_10",      label: "Civic Champion 🏙️",       earned: grievances >= 10 },
      { key: "first_recruit", label: "Recruiter 🤝",            earned: recruits >= 1 },
      { key: "recruit_5",     label: "Team Builder 👥",         earned: recruits >= 5 },
      { key: "checkin_1",     label: "Event Presence 📍",       earned: checkIns >= 1 },
      { key: "checkin_5",     label: "Rally Regular 🎪",        earned: checkIns >= 5 },
      { key: "pts_100",       label: "100 Points 💯",           earned: pts >= 100 },
      { key: "pts_500",       label: "500 Points ⭐",           earned: pts >= 500 },
      { key: "pts_1000",      label: "1000 Points 🌟",          earned: pts >= 1000 },
      { key: "streak_7",      label: "7-Day Streak 🗓️",         earned: user.streakDays >= 7 },
      { key: "verified",      label: "Verified Worker ✓",       earned: user.isVerified },
    ];
  }

  async postSentimentPulse(): Promise<{ posted: boolean }> {
    const yesterday = new Date(Date.now() - 24 * 3600_000);
    const items = await this.prisma.newsItem.findMany({
      where: { createdAt: { gte: yesterday }, status: "published" },
      select: { title: true, body: true, handle: true },
      take: 40,
    });
    if (items.length < 3) return { posted: false };

    const positive = ["Kavitha", "TRS", "Telangana Raksha", "development", "guarantee", "welfare", "scheme", "inauguration", "flood relief"];
    const negative = ["BJP", "Congress", "arrest", "ED", "corruption", "scam", "case", "bail", "court"];

    let posHits = 0;
    let negHits = 0;
    for (const item of items) {
      const text = `${item.title} ${item.body}`.toLowerCase();
      for (const kw of positive) if (text.includes(kw.toLowerCase())) posHits++;
      for (const kw of negative) if (text.includes(kw.toLowerCase())) negHits++;
    }

    const total = posHits + negHits || 1;
    const posPct = Math.round((posHits / total) * 100);
    const sentiment = posPct >= 60 ? "positive 🟢" : posPct >= 40 ? "mixed 🟡" : "challenging 🔴";

    const title = `📊 Daily Sentiment Pulse — TRS coverage: ${sentiment}`;
    const body = `Today's news analysis (${items.length} stories):\n• Positive signals: ${posHits} mentions (${posPct}%)\n• Opposition noise: ${negHits} mentions\n\nStay strong, keep sharing! #TRS #Kavitha`;

    await this.prisma.newsItem.create({
      data: { handle: "@SentimentPulse", title: title.slice(0, 500), body: body.slice(0, 3000), status: "published", publishedAt: new Date() },
    });
    return { posted: true };
  }

  async detectVolunteerSurge(): Promise<{ surges: number }> {
    const yesterday = new Date(Date.now() - 24 * 3600_000);
    const twoDaysAgo = new Date(Date.now() - 48 * 3600_000);

    const booths = await this.prisma.orgUnit.findMany({ where: { type: "booth" }, select: { id: true, name: true } });
    let surges = 0;

    for (const booth of booths) {
      const [todayCount, prevCount] = await Promise.all([
        this.prisma.user.count({ where: { orgUnitId: booth.id, createdAt: { gte: yesterday }, ...REAL_MEMBER } }),
        this.prisma.user.count({ where: { orgUnitId: booth.id, createdAt: { gte: twoDaysAgo, lt: yesterday }, ...REAL_MEMBER } }),
      ]);
      if (todayCount >= 2 && prevCount > 0 && todayCount >= prevCount * 2) {
        const title = `🚀 Volunteer Surge: ${booth.name} — ${todayCount} new joiners today!`;
        const body = `TRS momentum is building at ${booth.name} — ${todayCount} new workers joined in the last 24 hours! The TRS wave is real. #Kavitha #TRS #TelanganaRaksha`;
        await this.prisma.newsItem.create({
          data: { handle: "@Momentum", title: title.slice(0, 500), body: body.slice(0, 3000), status: "published", publishedAt: new Date() },
        });
        surges++;
      }
    }
    return { surges };
  }

  async postConstituencyFailureReport(): Promise<{ found: number; posted: number }> {
    // Booths hang under mandals, not directly under constituencies, so climb.
    const units = await this.prisma.orgUnit.findMany({
      select: { id: true, name: true, type: true, parentId: true },
    });
    const constituencies = units.filter((u) => u.type === "constituency");
    if (!constituencies.length) return { found: 0, posted: 0 };
    const byId = new Map(units.map((u) => [u.id, u]));
    const boothsByConstituency = new Map<string, string[]>();
    for (const booth of units.filter((u) => u.type === "booth")) {
      let cur = booth.parentId ? byId.get(booth.parentId) : undefined;
      while (cur && cur.type !== "constituency") cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      if (!cur) continue;
      boothsByConstituency.set(cur.id, [...(boothsByConstituency.get(cur.id) ?? []), booth.id]);
    }

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 3600_000);
    let posted = 0;
    const failing: string[] = [];

    for (const c of constituencies) {
      const booths = boothsByConstituency.get(c.id) ?? [];
      if (!booths.length) continue;

      const active = await this.prisma.user.groupBy({
        by: ["orgUnitId"],
        where: { orgUnitId: { in: booths }, lastActiveAt: { gte: sevenDaysAgo } },
      });
      const coveredCount = active.length;
      const coverRate = coveredCount / booths.length;
      if (coverRate < 0.5) failing.push(`${c.name} (${coveredCount}/${booths.length})`);
    }

    if (failing.length > 0) {
      const title = `⚠️ Coverage Alert: ${failing.length} constituencies below 50% booth coverage`;
      const body = `Units needing urgent worker deployment:\n${failing.slice(0, 20).join("\n")}\n\nAssign workers to uncovered booths before elections. #TRS #KavithaGuarantees`;
      await this.prisma.newsItem.create({
        data: { handle: "@FieldCommand", title: title.slice(0, 500), body: body.slice(0, 3000), status: "published", publishedAt: new Date() },
      });
      posted = 1;
    }

    return { found: failing.length, posted };
  }
}
