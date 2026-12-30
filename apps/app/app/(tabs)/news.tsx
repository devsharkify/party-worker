import { useTabBarSpace } from "../../src/components/GlassTabBar";
import {
  FlatList,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner-native";
import { Feather } from "@expo/vector-icons";
import { NewsRow, type NewsItem } from "../../src/components/NewsRow";
import { useApi } from "../../src/hooks";
import { useAuth } from "../../src/auth/auth-context";
import { colors, fontFamily, lh, radius } from "../../src/theme";
import { API_URL } from "../../src/config";

type PollResult = {
  id: string;
  question: string;
  optionA: string;
  optionB: string;
  endsAt: string;
  totalVotes: number;
  aCount: number;
  bCount: number;
  myChoice: "A" | "B" | null;
};

type PollListItem = {
  id: string;
  question: string;
  optionA: string;
  optionB: string;
  endsAt: string;
  _count: { votes: number };
  /** Filled in when this person has already voted. */
  myResult: PollResult | null;
};

function useTe(): boolean {
  return useTranslation().i18n.language !== "en";
}

function PollCard({ poll, onVoted }: { poll: PollListItem; onVoted: (result: PollResult) => void }) {
  const te = useTe();
  const { api } = useAuth();
  const [newResult, setResult] = useState<PollResult | null>(null);
  const result = newResult ?? poll.myResult;
  const [busy, setBusy] = useState(false);

  async function vote(choice: "A" | "B") {
    if (busy || result) return;
    setBusy(true);
    try {
      const r = await api<PollResult>(`/polls/${poll.id}/vote`, { method: "POST", body: JSON.stringify({ choice }) });
      setResult(r);
      onVoted(r);
    } catch (e) {
      // Voted earlier on another phone: show the result instead.
      const r = await api<PollResult>(`/polls/${poll.id}/results`).catch(() => null);
      if (r?.myChoice) setResult(r);
      else toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const total = result?.totalVotes ?? poll._count.votes;
  const aCount = result?.aCount ?? 0;
  const bCount = result?.bCount ?? 0;
  const aPct = total > 0 ? Math.round((aCount / total) * 100) : 0;
  const bPct = total > 0 ? Math.round((bCount / total) * 100) : 0;
  const voted = !!result?.myChoice;

  return (
    <View style={st.pollCard}>
      <Text style={st.pollQuestion}>{poll.question}</Text>
      <View style={{ gap: 8, marginTop: 10 }}>
        {(["A", "B"] as const).map((choice) => {
          const label = choice === "A" ? poll.optionA : poll.optionB;
          const pct = choice === "A" ? aPct : bPct;
          const isChosen = result?.myChoice === choice;
          return (
            <Pressable
              key={choice}
              onPress={() => vote(choice)}
              disabled={voted || busy}
              style={({ pressed }) => [st.pollOption, isChosen && st.pollOptionChosen, pressed && { opacity: 0.8 }]}
            >
              {voted && (
                <View style={[st.pollBar, { width: `${pct}%` as `${number}%` }]} />
              )}
              <Text style={[st.pollOptionText, isChosen && st.pollOptionTextChosen]}>
                {label}{voted ? `  ${pct}%` : ""}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={st.pollMeta}>{te ? `${total} ఓట్లు · ${timeLeft(poll.endsAt)} మిగిలింది` : `${total} votes · ends in ${timeLeft(poll.endsAt)}`}</Text>
    </View>
  );
}

/** Open the installed app, else its website. canOpenURL is not used because
 *  Android 11+ answers false for schemes missing from the manifest queries. */
async function openApp(appUrl: string, webUrl: string): Promise<void> {
  if (Platform.OS === "web") {
    await Linking.openURL(webUrl);
    return;
  }
  await Linking.openURL(appUrl).catch(() => Linking.openURL(webUrl));
}

function timeLeft(iso: string): string {
  const diff = Math.max(0, (new Date(iso).getTime() - Date.now()) / 1000);
  if (diff < 3600) return `${Math.ceil(diff / 60)}m`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  return `${Math.floor(diff / 86400)}d`;
}

function ShareSheet({
  item,
  onClose,
  onShareDone,
}: {
  item: NewsItem;
  onClose: () => void;
  onShareDone: () => void;
}) {
  const tabSpace = useTabBarSpace();
  const te = useTe();
  const summary = item.body.length > 220 ? `${item.body.slice(0, 220).trimEnd()}…` : item.body;
  const cardUrl = `${API_URL}/news/${item.id}/card`;
  const shareText = `📰 ${item.title}\n\n${summary}\n\n${cardUrl}`;

  function done() { onShareDone(); onClose(); }

  async function toWhatsApp() {
    const encoded = encodeURIComponent(shareText);
    await openApp(`whatsapp://send?text=${encoded}`, `https://web.whatsapp.com/send?text=${encoded}`);
    done();
  }

  async function toWhatsAppStatus() {
    if (Platform.OS !== "web" && item.imageUrl) {
      try {
        const MediaLibrary = await import("expo-media-library");
        const FileSystem = await import("expo-file-system/legacy");
        const { status } = await MediaLibrary.requestPermissionsAsync(true);
        if (status === "granted") {
          const dest = `${FileSystem.cacheDirectory}wa-status-news.jpg`;
          await FileSystem.downloadAsync(item.imageUrl, dest);
          await MediaLibrary.saveToLibraryAsync(dest);
        }
      } catch { /* non-critical */ }
    }
    await openApp("whatsapp://status", "https://web.whatsapp.com");
    done();
  }

  async function toInstagram() {
    await openApp("instagram://", "https://www.instagram.com");
    done();
  }

  async function nativeShare() {
    try {
      await Share.share({ message: shareText, title: item.title });
    } catch {}
    done();
  }

  return (
    <Pressable style={st.sheetOverlay} onPress={onClose}>
      {/* The tab bar floats over the page, so the buttons must sit above it. */}
      <Pressable style={[st.sheet, { paddingBottom: tabSpace }]} onPress={() => {}}>
        <View style={st.sheetHandle} />
        <Text style={st.sheetTitle}>{te ? "షేర్ చేయండి" : "Share"}</Text>

        <View style={st.sheetRow}>
          <Pressable style={({ pressed }) => [st.sheetBtn, pressed && { opacity: 0.75 }]} onPress={toWhatsApp}>
            <View style={[st.sheetIcon, { backgroundColor: "#25D366" }]}>
              <Feather name="message-circle" size={22} color="#fff" />
            </View>
            <Text style={st.sheetLabel}>WhatsApp</Text>
          </Pressable>

          <Pressable style={({ pressed }) => [st.sheetBtn, pressed && { opacity: 0.75 }]} onPress={toWhatsAppStatus}>
            <View style={[st.sheetIcon, { backgroundColor: "#075e54" }]}>
              <Feather name="circle" size={22} color="#fff" />
            </View>
            <Text style={st.sheetLabel}>WA Status</Text>
          </Pressable>

          <Pressable style={({ pressed }) => [st.sheetBtn, pressed && { opacity: 0.75 }]} onPress={toInstagram}>
            <View style={[st.sheetIcon, { backgroundColor: "#c13584" }]}>
              <Feather name="instagram" size={22} color="#fff" />
            </View>
            <Text style={st.sheetLabel}>Instagram</Text>
          </Pressable>

          <Pressable style={({ pressed }) => [st.sheetBtn, pressed && { opacity: 0.75 }]} onPress={nativeShare}>
            <View style={[st.sheetIcon, { backgroundColor: colors.primary }]}>
              <Feather name="share-2" size={22} color="#fff" />
            </View>
            <Text style={st.sheetLabel}>More</Text>
          </Pressable>
        </View>
      </Pressable>
    </Pressable>
  );
}

export default function News() {
  const tabSpace = useTabBarSpace();
  const te = useTe();
  const { data, loading, refreshing, error, reload, refresh } =
    useApi<NewsItem[]>("/news");
  const polls = useApi<PollListItem[]>("/polls");
  const { api } = useAuth();
  const [shareItem, setShareItem] = useState<NewsItem | null>(null);

  function handleShareDone(itemId: string) {
    void api(`/news/${itemId}/share`, { method: "POST" }).catch(() => undefined);
  }

  const items = data ?? [];
  const openPolls = polls.data ?? [];

  return (
    <View style={st.fill}>
      {loading && !data && (
        <View style={st.skeletonWrap}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <View key={i} style={st.skeletonRow}>
              <View style={[st.skeletonLine, { width: "35%", height: 12 }]} />
              <View style={[st.skeletonLine, { width: "95%", height: 16, marginTop: 10 }]} />
              <View style={[st.skeletonLine, { width: "70%", height: 16, marginTop: 8 }]} />
            </View>
          ))}
        </View>
      )}

      {error && !data && (
        <View style={st.errorWrap}>
          <Feather name="wifi-off" size={40} color={colors.textMuted} />
          <Text style={st.errorTitle}>{te ? "వార్తలు లోడ్ కాలేదు" : "Couldn't load news"}</Text>
          <Text style={st.errorMsg}>{error}</Text>
          <Pressable style={({ pressed }) => [st.retryBtn, pressed && { opacity: 0.75 }]} onPress={reload}>
            <Text style={st.retryText}>{te ? "మళ్లీ ప్రయత్నించండి" : "Retry"}</Text>
          </Pressable>
        </View>
      )}

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <NewsRow item={item} isTelugu={te} onShare={setShareItem} />}
        contentContainerStyle={{ paddingBottom: tabSpace }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
        ListFooterComponent={openPolls.length > 0 ? (
          <View style={st.pollsSection}>
            <Text style={st.pollsSectionTitle}>{te ? "మీ అభిప్రాయం" : "Your opinion"}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}>
              {openPolls.map((p) => (
                <PollCard key={p.id} poll={p} onVoted={() => polls.reload()} />
              ))}
            </ScrollView>
          </View>
        ) : null}
      />

      {shareItem && (
        <ShareSheet
          item={shareItem}
          onClose={() => setShareItem(null)}
          onShareDone={() => handleShareDone(shareItem.id)}
        />
      )}
    </View>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },

  // Skeleton
  skeletonWrap: { paddingHorizontal: 16 },
  skeletonRow: { paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  skeletonLine: { backgroundColor: colors.skeleton, borderRadius: 4 },

  // Error
  errorWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 32,
    gap: 12,
  },
  errorTitle: { fontSize: 17, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(17) },
  errorMsg: { fontSize: 14, color: colors.textMuted, textAlign: "center", fontFamily, lineHeight: lh(14) },
  retryBtn: {
    marginTop: 8,
    backgroundColor: colors.primary,
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  retryText: { color: "#fff", fontWeight: "700", fontFamily },

  // Share sheet
  sheetOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(10,21,53,0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingTop: 12,
    paddingHorizontal: 16,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: "center",
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.text,
    marginBottom: 20,
    textAlign: "center",
    fontFamily,
    lineHeight: lh(16),
  },
  sheetRow: {
    flexDirection: "row",
    justifyContent: "space-around",
  },
  sheetBtn: { alignItems: "center", gap: 8 },
  sheetIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetLabel: { fontSize: 13, color: colors.text, fontWeight: "600", fontFamily, lineHeight: lh(12) },

  pollsSection: { paddingTop: 12, paddingBottom: 20 },
  pollsSectionTitle: { fontSize: 20, fontWeight: "700", color: colors.text, paddingHorizontal: 16, marginBottom: 8, fontFamily, lineHeight: lh(13) },
  pollCard: { width: 240, backgroundColor: colors.card, borderRadius: radius.lg, padding: 14, borderWidth: 1, borderColor: colors.border },
  pollQuestion: { fontSize: 14, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(14) },
  pollOption: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    overflow: "hidden",
    position: "relative",
  },
  pollOptionChosen: { borderColor: colors.primary },
  pollBar: { position: "absolute", top: 0, left: 0, bottom: 0, backgroundColor: colors.primary + "22" },
  pollOptionText: { fontSize: 13, color: colors.text, fontFamily, lineHeight: lh(13), zIndex: 1 },
  pollOptionTextChosen: { color: colors.primary, fontWeight: "700" },
  pollMeta: { fontSize: 12, color: colors.textMuted, marginTop: 8, fontFamily, lineHeight: lh(12) },
});
