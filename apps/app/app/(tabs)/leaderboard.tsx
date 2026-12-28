import { useTabBarSpace } from "../../src/components/GlassTabBar";
import { useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useTranslation } from "react-i18next";
import { TIER_LABELS } from "@pw/shared";
import type { LeaderboardEntry, LeaderboardView, OrgUnitType, PoolView } from "@pw/shared";
import { useApi } from "../../src/hooks";
import { Segments } from "../../src/components/Segments";
import { TeamLeague } from "../../src/components/TeamLeague";
import { RowSkeleton } from "../../src/components/Skeleton";
import { StateView } from "../../src/components/StateView";
import { RemoteImage } from "../../src/components/RemoteImage";
import { Feather } from "@expo/vector-icons";
import { colors, fontFamily, lh, radius, shadow, tierColor } from "../../src/theme";

const LEVELS: OrgUnitType[] = ["booth", "mandal", "constituency", "district", "state"];

const L = {
  errorTitle: { te: "లీడర్‌బోర్డ్ లోడ్ కాలేదు", en: "Couldn't load the leaderboard" },
  emptyTitle: { te: "ర్యాంకింగ్‌లు లేవు", en: "No rankings yet" },
  emptyMsg: { te: "షేర్ చేసి పాయింట్లు సంపాదించండి.", en: "Share content to earn points and climb." },
  rankHere: { te: "ఈ స్థాయిలో మీ ర్యాంక్", en: "Your rank" },
};

type Tab = "teams" | "people";

export default function Leaderboard() {
  const tabSpace = useTabBarSpace();
  const isTelugu = useTranslation().i18n.language !== "en";
  const [tab, setTab] = useState<Tab>("teams");
  return (
    <View style={st.fill}>
      <Segments
        value={tab}
        onChange={setTab}
        options={[
          { key: "teams", label: isTelugu ? "టీమ్‌లు" : "Teams" },
          { key: "people", label: isTelugu ? "వ్యక్తులు" : "People" },
        ]}
      />
      {tab === "teams" ? <TeamLeague bottomSpace={tabSpace} /> : <PeopleRanking />}
    </View>
  );
}

function PeopleRanking() {
  const tabSpace = useTabBarSpace();
  const { t, i18n } = useTranslation();
  const lang = i18n.language as "te" | "en";
  const [level, setLevel] = useState<OrgUnitType>("booth");
  const { data, loading, refreshing, error, reload, refresh } = useApi<LeaderboardView>(
    `/scoring/leaderboard?level=${level}`,
  );
  const pool = useApi<PoolView>("/scoring/pool");

  // A podium needs three people who have actually scored.
  const top = (data?.entries ?? []).slice(0, 3);
  const podium = top.length === 3 && top.every((e) => e.points > 0) ? top : null;

  return (
    <View style={st.fill}>
      {/* Level chips */}
      <View style={st.chipsBar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={st.chipsContent}
        >
          {LEVELS.map((l) => {
            const active = level === l;
            return (
              <Pressable
                key={l}
                onPress={() => setLevel(l)}
                style={({ pressed }) => [st.chip, active && st.chipActive, pressed && { opacity: 0.75 }]}
              >
                <Text style={[st.chipText, active && st.chipTextActive]}>
                  {t(`leaderboard.${l}`)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* My position */}
      {data ? (
        <View style={st.rankBanner}>
          <View style={st.rankBannerLeft}>
            <Feather name="map-pin" size={15} color={colors.textMutedOnDark} />
            <Text style={st.rankUnit} numberOfLines={1}>
              {data.orgUnitName}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={st.rankPill}>
              <Text style={st.rankPillLabel}>{L.rankHere[lang] ?? L.rankHere.en}</Text>
              <Text style={st.rankPillValue}>#{data.viewerRank ?? "—"}</Text>
            </View>
            {data.viewerRank != null && (
              <Pressable
                onPress={() => {
                  const me = data.entries.find((e) => e.isViewer);
                  const pts = me?.points ?? 0;
                  const tier = me?.tier ?? "";
                  const msg = lang === "te"
                    ? `🏆 నేను TRS ${data.orgUnitName} లీడర్‌బోర్డ్‌లో #${data.viewerRank} స్థానంలో ఉన్నాను! ${pts} పాయింట్లు — Tier: ${tier}\n\nKavitha TRS తో కలిసి పని చేయండి. #TRS #Kavitha`
                    : `🏆 I'm ranked #${data.viewerRank} on the TRS ${data.orgUnitName} leaderboard! ${pts} pts — Tier: ${tier}\n\nJoin Kavitha's TRS movement. #TRS #Kavitha`;
                  void Share.share({ message: msg }).catch(() => undefined);
                }}
                style={({ pressed }) => [st.shareRankBtn, pressed && { opacity: 0.75 }]}
              >
                <Feather name="share-2" size={18} color={colors.primaryDark} />
              </Pressable>
            )}
          </View>
        </View>
      ) : null}

      {loading && !data ? (
        <View style={st.listContent}>
          {[0, 1, 2, 3, 4].map((i) => (
            <RowSkeleton key={i} />
          ))}
        </View>
      ) : error && !data ? (
        <StateView
          tone="error"
          title={L.errorTitle[lang] ?? L.errorTitle.en}
          message={error}
          retryLabel={t("common.retry")}
          onRetry={reload}
        />
      ) : (
        <FlatList
          data={(data?.entries ?? []).slice(podium ? 3 : 0)}
          ListHeaderComponent={podium ? <Podium top={podium} /> : null}
          keyExtractor={(e) => e.userId}
          contentContainerStyle={[st.listContent, { paddingBottom: tabSpace }]}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
          ListEmptyComponent={
            podium ? null : <StateView
              title={L.emptyTitle[lang] ?? L.emptyTitle.en}
              message={L.emptyMsg[lang] ?? L.emptyMsg.en}
            />
          }
          renderItem={({ item }) => (
            <Row entry={item} youLabel={t("leaderboard.you")} lang={lang} />
          )}
          ListFooterComponent={
            pool.data ? <PoolCard pool={pool.data} lang={lang} /> : null
          }
        />
      )}
    </View>
  );
}

const PODIUM_ORDER = [1, 0, 2] as const;
const PODIUM_HEIGHT = [92, 64, 48] as const;
const PODIUM_COLOR = [colors.gold, "#C5CCDA", "#DDA777"] as const;

/** Second, first, third: the winner stands in the middle and highest. */
function Podium({ top }: { top: LeaderboardEntry[] }) {
  return (
    <View style={st.podium}>
      {PODIUM_ORDER.map((i) => {
        const e = top[i];
        const size = i === 0 ? 76 : 60;
        return (
          <View key={e.userId} style={st.podiumCol} accessibilityLabel={`${e.rank}. ${e.name}, ${e.points}`}>
            <View style={[st.podiumPhoto, { borderColor: PODIUM_COLOR[i] }]}>
              <RemoteImage uri={e.photoUrl} width={size} height={size} radius={size / 2} placeholderColor={colors.bgDeep} />
            </View>
            <Text style={[st.podiumName, e.isViewer && { color: colors.primary }]} numberOfLines={1}>
              {e.name}
            </Text>
            <Text style={st.podiumPoints}>{e.points.toLocaleString("en-IN")}</Text>
            <View style={[st.podiumStep, { height: PODIUM_HEIGHT[i], backgroundColor: PODIUM_COLOR[i] }]}>
              <Text style={st.podiumRank}>{e.rank}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Row({ entry: e, youLabel, lang }: { entry: LeaderboardEntry; youLabel: string; lang: "te" | "en" }) {
  const tc = tierColor[e.tier] ?? colors.textMuted;

  return (
    <View style={[st.row, e.isViewer && st.rowViewer]}>
      <Text style={st.rank}>{e.rank}</Text>
      <RemoteImage uri={e.photoUrl} width={44} height={44} radius={22} placeholderColor={colors.cardMuted} />
      <View style={{ flex: 1 }}>
        <View style={st.nameRow}>
          <Text style={[st.name, e.isViewer && st.nameViewer]} numberOfLines={1}>
            {e.name}
          </Text>
          {e.isVerified ? (
            <Feather name="check-circle" size={14} color={colors.success} />
          ) : null}
          {e.isViewer ? (
            <View style={st.youBadge}>
              <Text style={st.youBadgeText}>{youLabel}</Text>
            </View>
          ) : null}
        </View>
        <View style={[st.tierChip, { backgroundColor: tc + "22" }]}>
          <View style={[st.tierDot, { backgroundColor: tc }]} />
          <Text style={[st.tier, { color: tc }]}>{TIER_LABELS[e.tier]?.[lang] ?? e.tier}</Text>
        </View>
      </View>
      <View style={st.pointsCol}>
        <Text style={[st.points, e.isViewer && st.pointsViewer]}>
          {e.points.toLocaleString()}
        </Text>
        <Text style={st.pointsLabel}>{lang === "te" ? "పాయింట్లు" : "points"}</Text>
      </View>
    </View>
  );
}

function PoolCard({ pool, lang }: { pool: PoolView; lang: "te" | "en" }) {
  const promoteLabel = lang === "te"
    ? `టాప్ ${pool.promoteTop} ప్రమోట్`
    : `Top ${pool.promoteTop} promoted`;
  const demoteLabel = lang === "te"
    ? `బాటమ్ ${pool.demoteBottom} డిమోట్`
    : `Bottom ${pool.demoteBottom} demoted`;

  return (
    <View style={st.poolCard}>
      <View style={st.poolHeader}>
        <Text style={st.poolTitle}>{lang === "te" ? "మీ పూల్" : "Your Pool"}</Text>
        <Text style={st.poolSize}>
          {lang === "te" ? `${pool.size} మంది` : `${pool.size} members`}
        </Text>
      </View>

      {pool.viewerRank != null ? (
        <View style={st.poolRankRow}>
          <Text style={st.poolRankLabel}>{lang === "te" ? "పూల్ లో ర్యాంక్" : "Rank in pool"}</Text>
          <Text style={st.poolRankValue}>#{pool.viewerRank}</Text>
        </View>
      ) : null}

      <View style={st.poolThresholds}>
        <View style={st.poolThresholdChip}>
          <Text style={st.poolThresholdUp}>▲ {promoteLabel}</Text>
        </View>
        <View style={[st.poolThresholdChip, st.poolThresholdChipDown]}>
          <Text style={st.poolThresholdDown}>▼ {demoteLabel}</Text>
        </View>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  chipsBar: { backgroundColor: colors.bg },
  chipsContent: { paddingHorizontal: 16, paddingVertical: 8, gap: 8, alignItems: "center" },
  chip: {
    height: 40,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.text, fontWeight: "600", fontSize: 14, fontFamily, lineHeight: lh(14) },
  chipTextActive: { color: "#fff", fontFamily },
  rankBanner: {
    marginHorizontal: 16,
    marginTop: 6,
    backgroundColor: colors.primaryDark,
    borderRadius: radius.lg,
    paddingLeft: 18,
    paddingRight: 12,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  rankBannerLeft: { flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  rankUnit: { color: "#fff", fontWeight: "600", fontSize: 16, flex: 1, fontFamily, lineHeight: lh(16) },
  rankPill: { alignItems: "flex-end" },
  rankPillLabel: { color: colors.textMutedOnDark, fontSize: 12, fontFamily, lineHeight: lh(12) },
  rankPillValue: { color: colors.gold, fontWeight: "700", fontSize: 26, fontFamily, lineHeight: 32 },
  listContent: { padding: 16, paddingBottom: 32 },

  podium: { flexDirection: "row", alignItems: "flex-end", gap: 10, marginTop: 10, marginBottom: 18 },
  podiumCol: { flex: 1, alignItems: "center" },
  podiumPhoto: { borderWidth: 3, borderRadius: radius.pill, padding: 3, marginBottom: 6 },
  podiumName: { fontSize: 15, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(15) },
  podiumPoints: { fontSize: 14, color: colors.textMuted, marginBottom: 8, fontFamily, lineHeight: lh(14) },
  podiumStep: {
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
    borderTopLeftRadius: radius.md,
    borderTopRightRadius: radius.md,
  },
  podiumRank: { fontSize: 28, fontWeight: "800", color: colors.primaryDark, fontFamily, lineHeight: 36 },

  row: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#fff",
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 8,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow,
  },
  rowViewer: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  rank: { width: 26, textAlign: "center", fontWeight: "700", color: colors.textMuted, fontSize: 17, fontFamily, lineHeight: lh(17) },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { fontWeight: "700", color: colors.text, fontSize: 15, flex: 1, fontFamily, lineHeight: lh(15) },
  nameViewer: { color: colors.primaryDark, fontFamily },
  youBadge: {
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  youBadgeText: { color: "#fff", fontSize: 12, fontWeight: "900", letterSpacing: 0.5, fontFamily, lineHeight: lh(12) },
  shareRankBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.gold,
  },
  tierChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 4,
  },
  tierDot: { width: 7, height: 7, borderRadius: 4 },
  tier: { fontSize: 12, fontWeight: "700", textTransform: "capitalize", fontFamily, lineHeight: lh(12) },
  pointsCol: { alignItems: "flex-end" },
  points: { fontWeight: "700", color: colors.navy, fontSize: 18, fontFamily, lineHeight: lh(18) },
  pointsViewer: { color: colors.primaryDark, fontFamily },
  pointsLabel: { fontSize: 12, color: colors.textMuted, fontWeight: "600", fontFamily, lineHeight: lh(12) },

  // Pool card
  poolCard: {
    backgroundColor: colors.navy,
    borderRadius: radius.md,
    padding: 16,
    marginTop: 8,
    marginBottom: 8,
    ...shadow,
  },
  poolHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  poolTitle: { color: "#fff", fontWeight: "700", fontSize: 15, fontFamily, lineHeight: lh(15) },
  poolSize: { color: colors.textMutedOnDark, fontSize: 13, fontWeight: "600", fontFamily, lineHeight: lh(13) },
  poolRankRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "rgba(255,255,255,0.07)",
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  poolRankLabel: { color: colors.textMutedOnDark, fontSize: 13, fontWeight: "600", fontFamily, lineHeight: lh(13) },
  poolRankValue: { color: colors.gold, fontWeight: "900", fontSize: 20, fontFamily, lineHeight: lh(20) },
  poolThresholds: { flexDirection: "row", gap: 8 },
  poolThresholdChip: {
    flex: 1,
    backgroundColor: "rgba(34,197,94,0.14)",
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    alignItems: "center",
  },
  poolThresholdChipDown: { backgroundColor: "rgba(239,68,68,0.14)" },
  poolThresholdUp: { color: "#22c55e", fontSize: 12, fontWeight: "700", fontFamily, lineHeight: lh(12) },
  poolThresholdDown: { color: "#ef4444", fontSize: 12, fontWeight: "700", fontFamily, lineHeight: lh(12) },
});
