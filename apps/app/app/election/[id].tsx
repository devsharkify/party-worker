import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { toast } from "sonner-native";
import { isMlc, type ContactCounts, type ElectionDetail } from "@pw/shared";
import { useApi } from "../../src/hooks";
import { HowToVoteMlc } from "../../src/components/election/HowToVoteMlc";
import { candidateOf, countdownText, electionTitle, kindLabel, noteOf, pollDayText, type Say } from "../../src/components/election/election-text";
import { ScreenHeader } from "../../src/components/ScreenHeader";
import { StateView } from "../../src/components/StateView";
import { colors, fontFamily, lh, radius } from "../../src/theme";

/** The Chief Electoral Officer's site holds the graduates' and teachers' voter lists. */
const CEO_SITE = "https://ceotelangana.nic.in";

export default function ElectionPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const isTelugu = useTranslation().i18n.language !== "en";
  const say: Say = (te, en) => (isTelugu ? te : en);
  const { data: election, refreshing, loading, error, reload, refresh } = useApi<ElectionDetail>(`/elections/${id}`);

  if (!election) {
    return (
      <View style={st.fill}>
        <ScreenHeader title={say("ఎన్నిక", "Election")} />
        {error && !loading ? (
          <StateView tone="error" title={error} retryLabel={say("మళ్లీ ప్రయత్నించండి", "Retry")} onRetry={reload} />
        ) : (
          <ActivityIndicator color={colors.primary} style={st.wait} />
        )}
      </View>
    );
  }

  const candidate = candidateOf(election, isTelugu);
  const note = noteOf(election, isTelugu);
  return (
    <View style={st.fill}>
      <ScreenHeader title={kindLabel(election.kind, say)} />
      <ScrollView contentContainerStyle={st.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}>
        <View style={st.hero}>
          <Text style={st.title}>{electionTitle(election, isTelugu)}</Text>
          {candidate ? (
            <>
              <Text style={st.small}>{say("మన అభ్యర్థి", "Our candidate")}</Text>
              <Text style={st.candidate}>{candidate}</Text>
            </>
          ) : null}
          <Text style={st.countdown}>{countdownText(election.pollDate, say)}</Text>
          {election.pollDate ? (
            <Text style={st.small}>{[pollDayText(election.pollDate, isTelugu), election.pollHours].filter(Boolean).join("  ·  ")}</Text>
          ) : null}
          <Text style={st.small}>{election.areas.map((a) => a.name).join(", ")}</Text>
        </View>

        {note ? <Text style={st.note}>{note}</Text> : null}

        {isMlc(election.kind) ? (
          <>
            <Row
              icon="user-plus"
              isMain
              label={election.kind === "mlc_teachers" ? say("ఉపాధ్యాయులను చేర్చండి", "Add and call teachers") : say("పట్టభద్రులను చేర్చండి", "Add and call graduates")}
              onPress={() => router.push(`/election-contacts/${election.id}`)}
            />
            {election.mine ? <Contacts title={say("నా జాబితా", "My list")} counts={election.mine} say={say} /> : null}
            {election.team ? <Contacts title={say("మా ప్రాంతం మొత్తం", "My whole area")} counts={election.team} say={say} /> : null}
            <Row
              icon="external-link"
              label={say("ఓటరు జాబితాలో పేరు చూడండి", "Check a name on the voter list")}
              onPress={() => Linking.openURL(CEO_SITE).catch(() => toast.error(say("వెబ్‌సైట్ తెరవలేదు", "Could not open the website")))}
            />
            <HowToVoteMlc candidate={candidate} say={say} />
          </>
        ) : (
          <>
            {election.voters ? (
              <View style={st.numbers}>
                <Count value={election.voters.total} label={say("ఓటర్లు", "voters")} />
                <Count value={election.voters.supporters} label={say("మద్దతు", "with us")} />
                <Count value={election.voters.undecided} label={say("తేల్చుకోలేదు", "undecided")} />
                <Count value={election.voters.unmarked} label={say("ఇంకా అడగలేదు", "not asked yet")} />
                <Count value={election.voters.voted} label={say("ఓటు వేశారు", "voted")} />
              </View>
            ) : (
              <Text style={st.note}>{say("ఓటర్ల జాబితా చూడటానికి మీ నాయకుడి అనుమతి కావాలి.", "Ask your leader to switch on the voter list for you.")}</Text>
            )}
            <Row icon="users" isMain label={say("నా ఓటర్లను కలవండి", "Visit my voters")} onPress={() => router.push("/panna")} />
            <Row icon="list" label={say("ఓటర్ల జాబితా", "Voter list")} onPress={() => router.push("/voters")} />
            <Row icon="check-square" label={say("పోలింగ్ రోజు", "Polling day")} onPress={() => router.push("/voters/polling-day")} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Contacts({ title, counts, say }: { title: string; counts: ContactCounts; say: Say }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={st.heading}>{title}</Text>
      <View style={st.numbers}>
        <Count value={counts.total} label={say("మంది", "people")} />
        <Count value={counts.supporters} label={say("మద్దతు", "with us")} />
        <Count value={counts.undecided} label={say("తేల్చుకోలేదు", "undecided")} />
        <Count value={counts.onRoll} label={say("జాబితాలో ఉన్నారు", "on the voter list")} />
        <Count value={counts.voted} label={say("ఓటు వేశారు", "voted")} />
      </View>
    </View>
  );
}

function Count({ value, label }: { value: number; label: string }) {
  return (
    <View style={st.count}>
      <Text style={st.countValue}>{value.toLocaleString("en-IN")}</Text>
      <Text style={st.countLabel}>{label}</Text>
    </View>
  );
}

function Row({ icon, label, onPress, isMain = false }: { icon: React.ComponentProps<typeof Feather>["name"]; label: string; onPress: () => void; isMain?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [st.row, isMain && st.rowMain, pressed && { opacity: 0.85 }]}>
      <Feather name={icon} size={19} color={colors.primary} />
      <Text style={st.rowText}>{label}</Text>
      <Feather name="chevron-right" size={18} color={colors.primary} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  wait: { marginTop: 60 },
  content: { padding: 16, paddingBottom: 48, gap: 14 },
  hero: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: 18, gap: 4 },
  title: { fontSize: 22, fontWeight: "700", color: "#fff", fontFamily, lineHeight: lh(22) },
  small: { fontSize: 13, color: colors.textMutedOnDark, fontFamily, lineHeight: lh(13) },
  candidate: { fontSize: 19, fontWeight: "700", color: colors.gold, fontFamily, lineHeight: lh(19) },
  countdown: { fontSize: 17, fontWeight: "700", color: "#fff", fontFamily, lineHeight: lh(17), marginTop: 6 },
  note: { fontSize: 15, color: colors.text, fontFamily, lineHeight: lh(15) },
  heading: { fontSize: 16, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(16) },
  numbers: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  count: { flexGrow: 1, flexBasis: "30%", backgroundColor: colors.cardMuted, borderRadius: radius.md, padding: 12 },
  countValue: { fontSize: 22, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(22) },
  countLabel: { fontSize: 13, color: colors.textMuted, fontFamily, lineHeight: lh(13) },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54, paddingHorizontal: 16, paddingVertical: 8, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  rowMain: { backgroundColor: colors.gold, borderColor: colors.gold },
  rowText: { flex: 1, fontSize: 16, fontWeight: "700", color: colors.primaryDark, fontFamily, lineHeight: lh(16) },
});
