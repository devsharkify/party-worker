import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { RemoteImage } from "./RemoteImage";
import { colors, fontFamily, lh, radius } from "../theme";

export interface NewsItem {
  id: string;
  handle: string;
  title: string;
  body: string;
  imageUrl: string | null;
  sourceUrl: string | null;
  publishedAt: string;
  isBreaking: boolean;
  shareCount: number;
}

const THUMB = 64;

function timeAgo(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 3600) return `${Math.max(0, Math.floor(diff / 60))}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

/** One story as a row. Tapping it opens the paper; the party's own stories have no link, so they show their text. */
export function NewsRow({ item, isTelugu, onShare }: { item: NewsItem; isTelugu: boolean; onShare: (item: NewsItem) => void }) {
  const { sourceUrl } = item;
  return (
    <View style={st.row}>
      <Pressable
        style={({ pressed }) => [st.story, pressed && { opacity: 0.6 }]}
        accessibilityRole={sourceUrl ? "link" : undefined}
        disabled={!sourceUrl}
        onPress={() => sourceUrl && void Linking.openURL(sourceUrl).catch(() => undefined)}
      >
        {item.imageUrl ? (
          <View style={st.thumb}>
            <RemoteImage uri={item.imageUrl} width={THUMB} height={THUMB} />
          </View>
        ) : null}
        <View style={st.words}>
          <View style={st.meta}>
            {item.isBreaking ? <Text style={st.breaking}>{isTelugu ? "బ్రేకింగ్" : "BREAKING"}</Text> : null}
            <Text style={st.channel}>{item.handle.replace(/^@/, "")}</Text>
            <Text style={st.time}>{timeAgo(item.publishedAt)}</Text>
          </View>
          <Text style={st.title}>{item.title}</Text>
          {sourceUrl ? null : <Text style={st.body}>{item.body}</Text>}
        </View>
      </Pressable>
      <Pressable
        style={({ pressed }) => [st.share, pressed && { opacity: 0.75 }]}
        accessibilityRole="button"
        accessibilityLabel={`${isTelugu ? "షేర్ చేయండి" : "Share"}: ${item.title}`}
        onPress={() => onShare(item)}
      >
        <Feather name="share-2" size={18} color={colors.primary} />
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginHorizontal: 16,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  story: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  thumb: { width: THUMB, height: THUMB, borderRadius: radius.md, overflow: "hidden" },
  words: { flex: 1 },
  meta: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", columnGap: 8, marginBottom: 2 },
  breaking: {
    fontSize: 11, fontWeight: "700", color: "#fff", backgroundColor: "#DC2626", borderRadius: 4, paddingHorizontal: 6,
    fontFamily, lineHeight: lh(11),
  },
  channel: { fontSize: 12, fontWeight: "700", color: colors.primary, fontFamily, lineHeight: lh(12) },
  time: { fontSize: 12, color: colors.textMuted, fontFamily, lineHeight: lh(12) },
  title: { fontSize: 15, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(15) },
  body: { fontSize: 14, color: colors.textMuted, fontFamily, lineHeight: lh(14), marginTop: 2 },
  share: {
    width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
    backgroundColor: colors.primarySoft,
  },
});
