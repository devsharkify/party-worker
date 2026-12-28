import { useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { toast } from "sonner-native";
import type { EventItem } from "@pw/shared";
import { useAuth } from "../../src/auth/auth-context";
import { ScreenHeader } from "../../src/components/ScreenHeader";
import { PrimaryButton, Screen } from "../../src/components/ui";
import { colors, fontFamily, lh, radius } from "../../src/theme";

const DAYS_AHEAD = 60;
/** Every half hour from 6 in the morning to 9 at night, as minutes after midnight. */
const TIMES = Array.from({ length: 31 }, (_, i) => 6 * 60 + i * 30);
const DEFAULT_TIME = 17 * 60;

function timeLabel(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}

export default function NewEvent() {
  const router = useRouter();
  const { api, user } = useAuth();
  const isTelugu = useTranslation().i18n.language !== "en";
  const say = (te: string, en: string) => (isTelugu ? te : en);
  const [title, setTitle] = useState("");
  const [place, setPlace] = useState("");
  const [details, setDetails] = useState("");
  const [dayIndex, setDayIndex] = useState(1);
  const [time, setTime] = useState(DEFAULT_TIME);
  const timeRow = useRef<ScrollView>(null);
  // Start the row at the evening times, with the chosen one in view.
  const showTime = (x: number) => timeRow.current?.scrollTo({ x: Math.max(0, x - 16), animated: false });
  const [isSaving, setIsSaving] = useState(false);

  const days = useMemo(() => {
    const today = new Date();
    return Array.from({ length: DAYS_AHEAD }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i));
  }, []);

  async function save() {
    const day = days[dayIndex]!;
    const startsAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(time / 60), time % 60);
    if (!title.trim()) return void toast.error(say("కార్యక్రమం పేరు రాయండి.", "Write the event name."));
    if (startsAt.getTime() < Date.now()) return void toast.error(say("ఆ సమయం దాటిపోయింది.", "That time has already passed."));
    setIsSaving(true);
    try {
      const event = await api<EventItem>("/events", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          startsAt: startsAt.toISOString(),
          ...(place.trim() ? { location: place.trim() } : {}),
          ...(details.trim() ? { description: details.trim() } : {}),
        }),
      });
      router.replace(`/event/${event.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScreenHeader title={say("కొత్త కార్యక్రమం", "New event")} />
      <Screen>
        <Text style={st.label}>{say("కార్యక్రమం పేరు", "Event name")}</Text>
        <TextInput style={st.input} value={title} onChangeText={setTitle} maxLength={160} placeholder={say("ఉదా: బూత్ సమావేశం", "Example: Booth meeting")} placeholderTextColor={colors.textMuted} />

        <Text style={st.label}>{say("తేదీ", "Date")}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.chips} style={st.chipRow}>
          {days.map((d, i) => (
            <Chip key={d.toISOString()} isOn={i === dayIndex} onPress={() => setDayIndex(i)} label={d.toLocaleDateString(isTelugu ? "te-IN" : "en-IN", { weekday: "short", day: "numeric", month: "short" })} />
          ))}
        </ScrollView>

        <Text style={st.label}>{say("సమయం", "Time")}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.chips} style={st.chipRow} ref={timeRow}>
          {TIMES.map((m) => <Chip key={m} isOn={m === time} onPress={() => setTime(m)} label={timeLabel(m)} onPlaced={m === DEFAULT_TIME ? showTime : undefined} />)}
        </ScrollView>

        <Text style={st.label}>{say("స్థలం", "Place")}</Text>
        <TextInput style={st.input} value={place} onChangeText={setPlace} maxLength={200} placeholder={say("ఉదా: కమ్యూనిటీ హాల్", "Example: Community hall")} placeholderTextColor={colors.textMuted} />

        <Text style={st.label}>{say("వివరాలు (ఐచ్ఛికం)", "Details (optional)")}</Text>
        <TextInput style={[st.input, st.tall]} value={details} onChangeText={setDetails} maxLength={2000} multiline textAlignVertical="top" />

        <Text style={st.hint}>{say(`${user?.orgUnitName ?? ""} టీమ్ అందరికీ ఇది కనిపిస్తుంది. సిద్ధమయ్యాక ఆహ్వానం పంపండి.`, `Everyone in ${user?.orgUnitName ?? "your area"} can see it. Send the invitation when you are ready.`)}</Text>
        <PrimaryButton title={say("కార్యక్రమం సృష్టించండి", "Create event")} onPress={save} loading={isSaving} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

function Chip({ label, isOn, onPress, onPlaced }: { label: string; isOn: boolean; onPress: () => void; onPlaced?: (x: number) => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: isOn }} onPress={onPress} onLayout={onPlaced && ((e) => onPlaced(e.nativeEvent.layout.x))} style={[st.chip, isOn && st.chipOn]}>
      <Text style={[st.chipText, isOn && st.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  label: { fontSize: 14, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(14), marginBottom: 6 },
  input: {
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 16, color: colors.text, fontFamily, marginBottom: 16,
  },
  tall: { minHeight: 96 },
  chipRow: { marginHorizontal: -16, marginBottom: 16, flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: 16 },
  chip: { minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 14, fontWeight: "600", color: colors.text, fontFamily, lineHeight: lh(14) },
  chipTextOn: { color: "#fff" },
  hint: { fontSize: 13, color: colors.textMuted, fontFamily, lineHeight: lh(13), marginBottom: 14 },
});
