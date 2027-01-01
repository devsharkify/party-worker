import { useTabBarSpace } from "../../src/components/GlassTabBar";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View, Dimensions } from "react-native";
import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

import { Skeleton as MotiSkeleton } from "moti/skeleton";
import type { ElectionView, FeedItem, MissionView, ReadyPost, UserPublic } from "@pw/shared";
import { useApi } from "../../src/hooks";
import { useAuth } from "../../src/auth/auth-context";
import { StateView } from "../../src/components/StateView";
import { RemoteImage } from "../../src/components/RemoteImage";
import { BannerShareModal } from "../../src/components/BannerShareModal";
import { ElectionCard } from "../../src/components/election/ElectionCard";
import { daysLeft } from "../../src/components/election/election-text";
import { MissionBanner } from "../../src/components/MissionBanner";
import { colors, fontFamily, lh, radius, shadowLg } from "../../src/theme";
import { useIsOnline } from "../../src/lib/offline";

const SCREEN_W = Math.min(Dimensions.get("window").width, 480);
const EDGE = 16;
const GAP = 12;
const TILE_SIZE = Math.floor((SCREEN_W - EDGE * 2 - GAP) / 2);

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function Tile({
  item,
  te,
  onPress,
  onShare,
}: {
  item: FeedItem;
  te: boolean;
  onPress: () => void;
  onShare: () => void;
}) {
  const isVideo = item.type === "video";
  const isPersonalized = !!(item.personalizedUrl || item.personalizedVideoUrl);
  const uri = item.personalizedUrl ?? item.thumbnailUrl ?? item.sourceUrl;

  return (
    <View style={st.tile}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={item.title}
        style={({ pressed }) => pressed && { opacity: 0.85 }}
      >
        <RemoteImage uri={uri} width={TILE_SIZE} height={TILE_SIZE} radius={radius.lg} />
        {item.isBreaking ? (
          <View style={[st.badge, { backgroundColor: colors.danger }]}>
            <Text style={[st.badgeText, { color: "#fff" }]}>{te ? "బ్రేకింగ్" : "Breaking"}</Text>
          </View>
        ) : isPersonalized ? (
          <View style={[st.badge, { backgroundColor: colors.card }]}>
            <Feather name="check" size={12} color={colors.success} />
            <Text style={st.badgeText}>{te ? "మీ పేరుతో" : "Yours"}</Text>
          </View>
        ) : item.isNew ? (
          <View style={[st.badge, { backgroundColor: colors.gold }]}>
            <Text style={st.badgeText}>{te ? "కొత్తది" : "New"}</Text>
          </View>
        ) : null}
        {isVideo ? (
          <View style={st.duration}>
            <Feather name="play" size={11} color="#fff" />
            {item.videoDurationSec != null ? (
              <Text style={st.durationText}>{formatDuration(item.videoDurationSec)}</Text>
            ) : null}
          </View>
        ) : null}
      </Pressable>
      <Text style={st.tileTitle} numberOfLines={2}>
        {item.title}
      </Text>
      <Pressable
        style={({ pressed }) => [st.shareBtn, pressed && { backgroundColor: colors.border }]}
        onPress={onShare}
        accessibilityRole="button"
      >
        <Feather name="share-2" size={15} color={colors.primary} />
        <Text style={st.shareText}>{te ? "షేర్ చేయండి" : "Share"}</Text>
      </Pressable>
    </View>
  );
}

function SkeletonGrid() {
  return (
    <View style={st.grid}>
      {[0, 1, 2, 3].map((i) => (
        <MotiSkeleton
          key={i}
          colorMode="light"
          width={TILE_SIZE}
          height={TILE_SIZE}
          radius={radius.lg}
        />
      ))}
    </View>
  );
}

const QUICK_ACTIONS = [
  { icon: "user-plus", te: "ఓటరు నమోదు", en: "Add voter", href: "/voter-connect" },
  { icon: "users", te: "నా ఓటర్లు", en: "My voters", href: "/panna" },
  { icon: "message-square", te: "ఫిర్యాదు", en: "Grievance", href: "/(tabs)/grievances" },
  { icon: "upload", te: "పంపండి", en: "Submit", href: "/submit-content" },
] as const;

function HomeHeader({ user, te }: { user: UserPublic | null; te: boolean }) {
  const router = useRouter();
  return (
    <View style={st.home}>
      <LinearGradient
        colors={[colors.primary, colors.primaryDark]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={st.hero}
      >
        <Text style={st.heroHello} numberOfLines={1}>
          {te ? "నమస్కారం" : "Welcome"}, {user?.name?.split(" ")[0] ?? ""}
        </Text>
        <View style={st.heroRow}>
          <Text style={st.heroPoints}>{(user?.weeklyLeaguePoints ?? 0).toLocaleString("en-IN")}</Text>
          <Text style={st.heroPointsLabel}>{te ? "ఈ వారం\nపాయింట్లు" : "points\nthis week"}</Text>
          <Pressable
            onPress={() => router.push("/(tabs)/leaderboard")}
            accessibilityRole="button"
            style={({ pressed }) => [st.heroBtn, pressed && { opacity: 0.85 }]}
          >
            <Text style={st.heroBtnText}>{te ? "నా ర్యాంక్" : "My rank"}</Text>
            <Feather name="arrow-right" size={15} color={colors.primaryDark} />
          </Pressable>
        </View>
      </LinearGradient>

      <View style={st.actions}>
        {QUICK_ACTIONS.map((a) => (
          <Pressable
            key={a.href}
            onPress={() => router.push(a.href)}
            accessibilityRole="button"
            style={({ pressed }) => [st.action, pressed && { opacity: 0.7 }]}
          >
            <View style={st.actionIcon}>
              <Feather name={a.icon} size={21} color={colors.primary} />
            </View>
            <Text style={st.actionText} numberOfLines={2}>
              {te ? a.te : a.en}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** Posts from the digital team that wait for this worker's tap. */
function ReadyPostsLink({ posts, te }: { posts: ReadyPost[]; te: boolean }) {
  const router = useRouter();
  const count = posts.filter((p) => p.accounts.some((a) => a.state === "ready" || a.state === "failed")).length;
  if (!count) return null;
  return (
    <Pressable onPress={() => router.push("/ready-posts")} accessibilityRole="button" style={({ pressed }) => [st.ready, pressed && { opacity: 0.85 }]}>
      <Feather name="send" size={20} color={colors.primary} />
      <View style={{ flex: 1 }}>
        <Text style={st.readyTitle}>
          {te ? `${count} పోస్టులు మీ కోసం సిద్ధం` : `${count} ${count === 1 ? "post is" : "posts are"} ready for you`}
        </Text>
        <Text style={st.readySub}>{te ? "చూసి, పోస్ట్ నొక్కండి" : "Check it and tap Post"}</Text>
      </View>
      <Feather name="chevron-right" size={20} color={colors.primary} />
    </Pressable>
  );
}

function PostersTitle({ count, te }: { count: number; te: boolean }) {
  return (
    <View style={st.sectionRow}>
      <Text style={st.sectionTitle}>{te ? "ప్రచార పోస్టర్లు" : "Campaign posters"}</Text>
      {count > 0 ? <Text style={st.sectionCount}>{count}</Text> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Feed (worker view)
// ---------------------------------------------------------------------------

export default function Feed() {
  const tabSpace = useTabBarSpace();
  const { t, i18n } = useTranslation();
  const lang = i18n.language as "te" | "en";
  const router = useRouter();
  const { user } = useAuth();
  const { data, loading, refreshing, error, reload, refresh } = useApi<FeedItem[]>("/feed");
  const { data: elections } = useApi<ElectionView[]>("/elections");
  const nextElection = elections?.find((e) => !e.pollDate || daysLeft(e.pollDate) >= 0);
  const { data: missions } = useApi<MissionView[]>("/missions");
  const { data: readyPosts, refresh: refreshReadyPosts } = useApi<ReadyPost[]>("/ready-posts");
  const { data: crisisAlerts } = useApi<{ id: string; title: string; message: string }[]>("/crisis/active");
  const isOnline = useIsOnline();

  const te = lang === "te";
  const [shareItem, setShareItem] = useState<FeedItem | null>(null);

  // Videos must go through the share screen, which burns the banner into the MP4
  // on-device (compositeVideoWithDesign). BannerShareModal only makes a still
  // image, so a video shared from it would have no moving banner.
  const shareTile = (item: FeedItem) => {
    if (item.type === "video") {
      router.push(`/share/${item.creativeId}`);
    } else {
      setShareItem(item);
    }
  };

  // Video tiles open the fullscreen reels player; image tiles keep the
  // personalize flow.
  const openTile = (item: FeedItem) => {
    if (item.type === "video") {
      router.push(`/reels/${item.creativeId}`);
    } else {
      router.push(`/personalize/${item.creativeId}`);
    }
  };

  if (loading && !data) {
    return (
      <View style={st.fill}>
        <HomeHeader user={user} te={te} />
        <PostersTitle count={0} te={te} />
        <SkeletonGrid />
      </View>
    );
  }

  if (error && !data) {
    return (
      <View style={st.fill}>
        <StateView
          tone="error"
          title={te ? "పోస్టర్లు లోడ్ కాలేదు" : "Couldn't load posters"}
          message={error}
          retryLabel={t("common.retry")}
          onRetry={reload}
        />
      </View>
    );
  }

  const items = data ?? [];
  const rows: [FeedItem, FeedItem | null][] = [];
  for (let i = 0; i < items.length; i += 2) {
    rows.push([items[i], items[i + 1] ?? null]);
  }

  const bannerUser = user ? {
    id: user.id,
    name: user.name,
    designation: user.designation,
    photoUrl: user.photoUrl,
    tier: user.tier,
    area: user.area,
    boothName: user.boothName,
    orgUnitName: user.orgUnitName,
    weeklyLeaguePoints: user.weeklyLeaguePoints,
    lifetimeReputation: user.lifetimeReputation,
  } : null;

  return (
    <View style={st.fill}>
      {(crisisAlerts ?? []).map((alert) => (
        <View key={alert.id} style={st.crisisBanner}>
          <Feather name="alert-triangle" size={18} color="#fff" />
          <View style={{ flex: 1 }}>
            <Text style={st.crisisTitle} numberOfLines={1}>{alert.title}</Text>
            <Text style={st.crisisMsg} numberOfLines={2}>{alert.message}</Text>
          </View>
        </View>
      ))}
      {!isOnline && (
        <View style={st.offlineBanner}>
          <Feather name="wifi-off" size={13} color={colors.goldDark} />
          <Text style={st.offlineBannerText}>{lang === "te" ? "ఆఫ్‌లైన్ — ఇంటర్నెట్ లేదు" : "Offline — no internet connection"}</Text>
        </View>
      )}
      <FlatList
        style={st.list}
        contentContainerStyle={[st.listContent, { paddingBottom: tabSpace }]}
        data={rows}
        keyExtractor={(_, i) => String(i)}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              void refresh();
              void refreshReadyPosts();
            }}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        ListHeaderComponent={
          <>
            <HomeHeader user={user} te={te} />
            {readyPosts ? <ReadyPostsLink posts={readyPosts} te={te} /> : null}
            {nextElection ? <View style={st.election}><ElectionCard election={nextElection} isTelugu={te} /></View> : null}
            {missions && missions.length > 0 ? <MissionBanner missions={missions} /> : null}
            <PostersTitle count={items.length} te={te} />
          </>
        }
        ListEmptyComponent={
          <View style={st.emptyWrap}>
            <Feather name="image" size={40} color={colors.primary} style={{ opacity: 0.5 }} />
            <Text style={st.emptyTitle}>{lang === "te" ? "ఇంకా ఏమీ లేదు" : "Nothing here yet"}</Text>
            <Text style={st.emptySub}>{t("feed.empty")}</Text>
          </View>
        }
        renderItem={({ item: [a, b] }) => (
          <View style={st.row}>
            <Tile item={a} te={te} onPress={() => openTile(a)} onShare={() => shareTile(a)} />
            {b ? <Tile item={b} te={te} onPress={() => openTile(b)} onShare={() => shareTile(b)} /> : null}
          </View>
        )}
      />

      {/* Banner share modal — shown when worker taps IG icon on a tile */}
      {bannerUser && (
        <BannerShareModal
          item={shareItem}
          visible={shareItem !== null}
          onClose={() => setShareItem(null)}
          user={bannerUser}
        />
      )}
    </View>
  );
}

const st = StyleSheet.create({
  ready: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: EDGE,
    marginTop: 16,
    padding: 14,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.primary,
    backgroundColor: colors.card,
  },
  readyTitle: { fontFamily, fontSize: 15, lineHeight: lh(15), fontWeight: "700", color: colors.text },
  readySub: { fontFamily, fontSize: 13, lineHeight: lh(13), color: colors.textMuted },
  fill: { flex: 1, backgroundColor: colors.bg },
  list: { flex: 1 },
  // Same width as the tiles on a tablet or computer.
  listContent: { flexGrow: 1, width: "100%", maxWidth: 480, alignSelf: "center", paddingBottom: 24 },
  offlineBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.goldSoft,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  offlineBannerText: { fontSize: 14, fontWeight: "600", color: colors.goldDark, fontFamily, lineHeight: lh(14) },
  crisisBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#A51B1B",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  crisisTitle: { fontSize: 15, fontWeight: "700", color: "#fff", fontFamily, lineHeight: lh(15) },
  crisisMsg: { fontSize: 13, color: "#FFE1E1", fontFamily, lineHeight: lh(13) },

  home: { paddingHorizontal: EDGE, paddingTop: 6, gap: 18 },
  hero: { borderRadius: radius.xl, paddingHorizontal: SCREEN_W < 360 ? 16 : 22, paddingTop: 18, paddingBottom: 20, ...shadowLg },
  heroHello: { fontSize: 16, fontWeight: "500", color: colors.textMutedOnDark, fontFamily, lineHeight: lh(16) },
  heroRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  heroPoints: { fontSize: SCREEN_W < 360 ? 42 : 56, fontWeight: "700", color: "#fff", letterSpacing: -1.5, fontFamily, lineHeight: 68 },
  heroPointsLabel: { flex: 1, fontSize: 14, color: colors.textMutedOnDark, fontFamily, lineHeight: 19 },
  heroBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 44,
    paddingHorizontal: SCREEN_W < 360 ? 12 : 16,
    borderRadius: 22,
    backgroundColor: colors.gold,
  },
  heroBtnText: { fontSize: 15, fontWeight: "700", color: colors.primaryDark, fontFamily, lineHeight: lh(15) },

  actions: { flexDirection: "row", gap: 8 },
  action: { flex: 1, alignItems: "center", gap: 6 },
  actionIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionText: { fontSize: 13, fontWeight: "600", color: colors.text, textAlign: "center", fontFamily, lineHeight: lh(13) },

  sectionRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    paddingHorizontal: EDGE,
    marginTop: 26,
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 20, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(20) },
  sectionCount: { fontSize: 16, fontWeight: "600", color: colors.textMuted, fontFamily, lineHeight: lh(16) },

  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP, paddingHorizontal: EDGE },
  row: { flexDirection: "row", gap: GAP, paddingHorizontal: EDGE, marginBottom: 20 },
  tile: { width: TILE_SIZE, gap: 8 },
  tileTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.text,
    fontFamily,
    lineHeight: lh(15),
    minHeight: lh(15),
    flexGrow: 1,
  },
  badge: {
    position: "absolute",
    top: 10,
    left: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  badgeText: { fontSize: 12, fontWeight: "700", color: colors.primaryDark, fontFamily, lineHeight: lh(12) },
  duration: {
    position: "absolute",
    bottom: 10,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
    backgroundColor: "rgba(10,21,53,0.78)",
  },
  durationText: { color: "#fff", fontSize: 12, fontWeight: "600", fontFamily, lineHeight: lh(12) },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
  },
  shareText: { fontSize: 15, fontWeight: "700", color: colors.primary, fontFamily, lineHeight: lh(15) },

  // Empty state
  election: { marginHorizontal: 16, marginTop: 16, marginBottom: 4 },
  emptyWrap: {
    alignItems: "center",
    paddingTop: 60,
    paddingHorizontal: 24,
    gap: 12,
  },
  emptyTitle: { fontSize: 18, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(18) },
  emptySub: { fontSize: 14, color: colors.textMuted, textAlign: "center", lineHeight: 20, fontFamily },
});
