import { useCallback, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { ScreenHeader } from "../../src/components/ScreenHeader";
import { StateView } from "../../src/components/StateView";
import { RowSkeleton } from "../../src/components/Skeleton";
import { useAuth } from "../../src/auth/auth-context";
import { cachedGet } from "../../src/lib/local-cache";
import { STATUS_COLORS } from "../../src/lib/voters";
import { colors, fontFamily, lh, radius } from "../../src/theme";

type Lang = "en" | "te";

interface RevisitHouse {
  key: string;
  boothName: string;
  houseNo: string | null;
  name: string;
  nameTe: string | null;
  voterId: string | null;
  green: number;
  yellow: number;
  red: number;
  reason: "split" | "undecided";
  lastVisitAt: string | null;
}
interface RevisitPage {
  items: RevisitHouse[];
  hasMore: boolean;
}

const TEXT = {
  en: {
    title: "Visit again",
    intro: "Homes that are undecided, or where the family is split. The longest wait comes first.",
    house: "House",
    split: "Family is split",
    undecided: "Undecided",
    never: "Not visited yet",
    last: "Last visit",
    saved: "No signal. Showing the copy saved on this phone.",
    emptyTitle: "No homes to visit again",
    emptyText: "Homes appear here when you mark voters or fill in surveys.",
    failed: "Could not load",
    retry: "Retry",
    counts: ["Support", "Neutral", "Opposed"],
  },
  te: {
    title: "మళ్లీ కలవాల్సిన ఇళ్లు",
    intro: "ఇంకా నిర్ణయించుకోని ఇళ్లు, కుటుంబంలో భిన్న అభిప్రాయాలు ఉన్న ఇళ్లు. ఎక్కువ కాలం వేచి ఉన్నవి ముందు.",
    house: "ఇల్లు",
    split: "కుటుంబంలో భిన్న అభిప్రాయాలు",
    undecided: "నిర్ణయించుకోలేదు",
    never: "ఇంకా కలవలేదు",
    last: "చివరిగా కలిసింది",
    saved: "సిగ్నల్ లేదు. ఈ ఫోన్‌లో ఉన్న కాపీ చూపిస్తున్నాం.",
    emptyTitle: "మళ్లీ కలవాల్సిన ఇళ్లు లేవు",
    emptyText: "మీరు ఓటర్లను గుర్తించినప్పుడు లేదా సర్వే చేసినప్పుడు ఇళ్లు ఇక్కడ కనిపిస్తాయి.",
    failed: "లోడ్ కాలేదు",
    retry: "మళ్లీ ప్రయత్నించండి",
    counts: ["మద్దతు", "తటస్థం", "వ్యతిరేకం"],
  },
};

/** Homes worth another visit, longest wait first. The first page also works without signal. */
export default function RevisitHomes() {
  const router = useRouter();
  const { api } = useAuth();
  const { i18n } = useTranslation();
  const lang: Lang = i18n.language === "te" ? "te" : "en";
  const t = TEXT[lang];

  const [homes, setHomes] = useState<RevisitHouse[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [fromPhone, setFromPhone] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isLoadingMore = useRef(false);
  /** Goes up on every fresh start, so a late page of the old list is dropped. */
  const listNumber = useRef(0);

  const load = useCallback(async () => {
    setError(null);
    try {
      const { data, fromPhone: isSaved } = await cachedGet<RevisitPage>(api, "/voters/revisit?page=1");
      listNumber.current += 1;
      setHomes(data.items);
      setNext(data.hasMore && !isSaved ? 2 : null);
      setFromPhone(isSaved);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsRefreshing(false);
    }
  }, [api]);

  // Coming back from a home, its new answer may have taken it off the list.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function loadMore() {
    if (next === null || isLoadingMore.current) return;
    isLoadingMore.current = true;
    const mine = listNumber.current;
    try {
      const data = await api<RevisitPage>(`/voters/revisit?page=${next}`);
      if (mine !== listNumber.current) return;
      setHomes((old) => {
        const seen = new Set((old ?? []).map((h) => h.key));
        return [...(old ?? []), ...data.items.filter((h) => !seen.has(h.key))];
      });
      setNext(data.hasMore ? next + 1 : null);
    } catch {
      // Scrolling again tries once more; what is already shown stays.
    } finally {
      isLoadingMore.current = false;
    }
  }

  return (
    <View style={st.fill}>
      <ScreenHeader title={t.title} />
      {error && !homes ? (
        <StateView tone="error" title={t.failed} message={error} retryLabel={t.retry} onRetry={() => void load()} />
      ) : !homes ? (
        <View style={st.content}>
          {[0, 1, 2, 3].map((i) => (
            <RowSkeleton key={i} />
          ))}
        </View>
      ) : (
        <FlatList
          data={homes}
          keyExtractor={(h) => h.key}
          contentContainerStyle={st.content}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => {
                setIsRefreshing(true);
                void load();
              }}
            />
          }
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.5}
          ListHeaderComponent={<Text style={st.intro}>{fromPhone ? t.saved : t.intro}</Text>}
          ListEmptyComponent={<StateView title={t.emptyTitle} message={t.emptyText} />}
          renderItem={({ item }) => (
            <HomeRow
              home={item}
              lang={lang}
              onPress={item.voterId ? () => router.push(`/voters/${item.voterId}`) : undefined}
            />
          )}
        />
      )}
    </View>
  );
}

function HomeRow({ home, lang, onPress }: { home: RevisitHouse; lang: Lang; onPress?: () => void }) {
  const t = TEXT[lang];
  const isSplit = home.reason === "split";
  const visited = home.lastVisitAt
    ? `${t.last}: ${new Date(home.lastVisitAt).toLocaleDateString(lang === "te" ? "te-IN" : "en-IN", { day: "numeric", month: "short", year: "numeric" })}`
    : t.never;
  const counts = [
    { label: t.counts[0], n: home.green, colour: STATUS_COLORS.green },
    { label: t.counts[1], n: home.yellow, colour: STATUS_COLORS.yellow },
    { label: t.counts[2], n: home.red, colour: STATUS_COLORS.red },
  ].filter((c) => c.n > 0);

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed }) => [st.row, pressed && { opacity: 0.75 }]}
    >
      <View style={{ flex: 1 }}>
        <Text style={st.name} numberOfLines={1}>
          {lang === "te" && home.nameTe ? home.nameTe : home.name}
        </Text>
        <Text style={st.meta} numberOfLines={1}>
          {[home.houseNo ? `${t.house} ${home.houseNo}` : null, home.boothName].filter(Boolean).join("  ·  ")}
        </Text>
        <View style={st.tags}>
          <Text style={[st.reason, isSplit ? st.split : st.undecided]}>{isSplit ? t.split : t.undecided}</Text>
          {counts.map((c) => (
            <View key={c.label} style={st.count}>
              <View style={[st.dot, { backgroundColor: c.colour }]} />
              <Text style={st.meta}>
                {c.n} {c.label}
              </Text>
            </View>
          ))}
        </View>
        <Text style={st.meta}>{visited}</Text>
      </View>
      {onPress ? <Feather name="chevron-right" size={18} color={colors.textMuted} /> : null}
    </Pressable>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40 },
  intro: { fontSize: 14, color: colors.textMuted, fontFamily, lineHeight: lh(14), marginBottom: 14 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.card,
  },
  name: { fontSize: 16, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(16) },
  meta: { fontSize: 13, color: colors.textMuted, fontFamily, lineHeight: lh(13) },
  tags: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, marginVertical: 6 },
  reason: {
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: radius.pill,
    overflow: "hidden",
    fontSize: 13,
    fontWeight: "700",
    fontFamily,
    lineHeight: lh(13),
  },
  split: { backgroundColor: "#FDE8E8", color: "#9B1C1C" },
  undecided: { backgroundColor: colors.goldSoft, color: colors.goldDark },
  count: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
