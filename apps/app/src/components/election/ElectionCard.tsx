import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import type { ElectionView } from "@pw/shared";
import { colors, fontFamily, lh, radius } from "../../theme";
import { candidateOf, countdownText, electionTitle, kindLabel } from "./election-text";

export function ElectionCard({ election, isTelugu }: { election: ElectionView; isTelugu: boolean }) {
  const router = useRouter();
  const say = (te: string, en: string) => (isTelugu ? te : en);
  const candidate = candidateOf(election, isTelugu);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/election/${election.id}`)}
      style={({ pressed }) => [st.card, pressed && { opacity: 0.9 }]}
    >
      <View style={st.body}>
        <Text style={st.kind}>{kindLabel(election.kind, say)}</Text>
        <Text style={st.title}>{electionTitle(election, isTelugu)}</Text>
        {candidate ? <Text style={st.candidate}>{say("మన అభ్యర్థి", "Our candidate")}: {candidate}</Text> : null}
        <Text style={st.when}>{countdownText(election.pollDate, say)}</Text>
      </View>
      <Feather name="chevron-right" size={22} color={colors.gold} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.primary, borderRadius: radius.lg, padding: 16 },
  body: { flex: 1, gap: 2 },
  kind: { fontSize: 12, fontWeight: "700", color: colors.gold, fontFamily, lineHeight: lh(12) },
  title: { fontSize: 18, fontWeight: "700", color: "#fff", fontFamily, lineHeight: lh(18) },
  candidate: { fontSize: 14, fontWeight: "600", color: "#fff", fontFamily, lineHeight: lh(14) },
  when: { fontSize: 13, color: colors.textMutedOnDark, fontFamily, lineHeight: lh(13) },
});
