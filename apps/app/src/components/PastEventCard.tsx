import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import type { PastEventItem } from "@pw/shared";
import { formatWhen } from "../event-date";
import { colors, fontFamily, lh, radius } from "../theme";
import { RemoteImage } from "./RemoteImage";

const PHOTO = 72;

/** An event already held: who held it, how many came, a few photos. */
export function PastEventCard({ event, isTelugu }: { event: PastEventItem; isTelugu: boolean }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push(`/event/${event.id}`)}
      style={({ pressed }) => [st.card, pressed && { opacity: 0.8 }]}
    >
      <View style={st.top}>
        <View style={st.words}>
          <Text style={st.title}>{event.title}</Text>
          <Text style={st.meta}>{event.orgUnitName ?? (isTelugu ? "పార్టీ మొత్తం" : "Whole party")}  ·  {formatWhen(event.startsAt, isTelugu)}</Text>
        </View>
        <View style={st.came}>
          <Text style={st.cameValue}>{event.attendedCount}</Text>
          <Text style={st.meta}>{isTelugu ? "వచ్చారు" : "came"}</Text>
        </View>
        <Feather name="chevron-right" size={18} color={colors.textMuted} />
      </View>
      {event.photoUrls.length > 0 ? (
        <View style={st.photos}>
          {event.photoUrls.map((uri) => <RemoteImage key={uri} uri={uri} width={PHOTO} height={PHOTO} radius={radius.sm} />)}
        </View>
      ) : null}
    </Pressable>
  );
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: 14, marginBottom: 10, backgroundColor: colors.card },
  top: { flexDirection: "row", alignItems: "center", gap: 10 },
  words: { flex: 1 },
  title: { fontSize: 16, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(16) },
  meta: { fontSize: 12, color: colors.textMuted, fontFamily, lineHeight: lh(12) },
  came: { alignItems: "center" },
  cameValue: { fontSize: 20, fontWeight: "700", color: colors.success, fontFamily, lineHeight: lh(20) },
  photos: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
});
