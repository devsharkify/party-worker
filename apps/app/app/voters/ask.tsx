import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { answerVoterQuestion, type QuestionResult, type QuestionVoter } from "@pw/shared";
import { ScreenHeader } from "../../src/components/ScreenHeader";
import { StateView } from "../../src/components/StateView";
import { SkeletonBlock } from "../../src/components/Skeleton";
import { useAuth } from "../../src/auth/auth-context";
import { type ApiFn, cachedGet, forgetOthers } from "../../src/lib/local-cache";
import { canListen, listen, type VoiceLanguage } from "../../src/lib/speech";
import type { Voter } from "../../src/lib/voters";
import { colors, fontFamily, lh, radius } from "../../src/theme";

type Lang = "en" | "te";
type SavedVoter = Pick<Voter, "id" | "nameEn" | "nameTe" | "age" | "gender" | "houseNo" | "partNo">;

interface SavedList {
  voters: QuestionVoter[];
  fromPhone: boolean;
}

const PACK_PATH = "/voters/pack?boothId=";

const EXAMPLES: Record<Lang, string[]> = {
  en: ["How many women between 30 and 40?", "Men above 60", "Age wise", "Oldest voter"],
  te: ["30 నుండి 40 మధ్య మహిళలు ఎంత మంది?", "60 పైన పురుషులు", "వయసు వారీగా", "అతి పెద్ద వయసు ఎవరు?"],
};

const VOICES: Array<{ code: VoiceLanguage; label: string }> = [
  { code: "en-IN", label: "English" },
  { code: "te-IN", label: "తెలుగు" },
  { code: "hi-IN", label: "हिन्दी" },
];

const TEXT = {
  en: {
    title: "Ask about voters",
    mine: "My voters",
    about: (n: number, name: string) => `Asking about ${n.toLocaleString("en-IN")} voters: ${name}`,
    saved: "Using the copy saved on this phone.",
    placeholder: "Type or speak your question",
    ask: "Ask",
    speak: "Speak",
    stop: "Stop",
    listening: "Listening…",
    speakIn: "I will speak in",
    keyboard: "To speak, tap the box and use the microphone on your keyboard.",
    understood: "I understood",
    more: (n: number) => `and ${n.toLocaleString("en-IN")} more`,
    emptyTitle: "No voters to ask about",
    emptyText: "You have no voters given to you yet. Open a booth in the Voter Roll and tap Ask there.",
    failed: "Could not load",
    retry: "Retry",
    voice: {
      blocked: "The microphone is blocked. Allow it in your browser settings, or type your question.",
      offline: "Speaking needs internet. You can still type your question.",
      unheard: "I could not hear that. Please try again.",
    },
  },
  te: {
    title: "ఓటర్ల గురించి అడగండి",
    mine: "నా ఓటర్లు",
    about: (n: number, name: string) => `${name}: ${n.toLocaleString("en-IN")} ఓటర్ల గురించి`,
    saved: "ఈ ఫోన్‌లో ఉన్న కాపీ వాడుతున్నాం.",
    placeholder: "మీ ప్రశ్న టైప్ చేయండి లేదా మాట్లాడండి",
    ask: "అడగండి",
    speak: "మాట్లాడండి",
    stop: "ఆపు",
    listening: "వింటున్నాం…",
    speakIn: "నేను మాట్లాడే భాష",
    keyboard: "మాట్లాడటానికి, బాక్స్‌ను నొక్కి కీబోర్డ్‌లోని మైక్ వాడండి.",
    understood: "అర్థమైంది",
    more: (n: number) => `ఇంకా ${n.toLocaleString("en-IN")} మంది`,
    emptyTitle: "అడగడానికి ఓటర్లు లేరు",
    emptyText: "మీకు ఇంకా ఓటర్లు కేటాయించలేదు. ఓటర్ల జాబితాలో బూత్ తెరిచి అక్కడ అడగండి నొక్కండి.",
    failed: "లోడ్ కాలేదు",
    retry: "మళ్లీ ప్రయత్నించండి",
    voice: {
      blocked: "మైక్ అనుమతి లేదు. బ్రౌజర్ సెట్టింగ్స్‌లో అనుమతించండి, లేదా టైప్ చేయండి.",
      offline: "మాట్లాడటానికి ఇంటర్నెట్ కావాలి. మీరు టైప్ చేయవచ్చు.",
      unheard: "వినిపించలేదు. మళ్లీ ప్రయత్నించండి.",
    },
  },
};

function toQuestionVoter(v: SavedVoter, boothName: string | null): QuestionVoter {
  return {
    id: v.id,
    name: v.nameEn,
    nameTe: v.nameTe,
    age: v.age,
    gender: v.gender,
    house: v.houseNo,
    partNo: v.partNo === null ? null : Number(v.partNo),
    boothName,
  };
}

async function loadVoters(api: ApiFn, boothId?: string): Promise<SavedList> {
  if (!boothId) {
    const { data, fromPhone } = await cachedGet<{ voters: SavedVoter[] }>(api, "/panna/mine");
    return { voters: data.voters.map((v) => toQuestionVoter(v, null)), fromPhone };
  }
  const path = PACK_PATH + encodeURIComponent(boothId);
  const { data, fromPhone } = await cachedGet<{ boothName: string; voters: SavedVoter[] }>(api, path);
  // One booth at a time: a phone has little room, and should hold no more voter details than needed.
  if (!fromPhone) await forgetOthers(PACK_PATH, path);
  return { voters: data.voters.map((v) => toQuestionVoter(v, data.boothName)), fromPhone };
}

/** Questions about the voters saved on the phone, typed or spoken. */
export default function AskVoters() {
  const { boothId, name } = useLocalSearchParams<{ boothId?: string; name?: string }>();
  const { api } = useAuth();
  const { i18n } = useTranslation();
  const lang: Lang = i18n.language === "te" ? "te" : "en";
  const t = TEXT[lang];

  const [list, setList] = useState<SavedList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setList(await loadVoters(api, boothId));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [api, boothId]);

  useEffect(() => {
    void load();
  }, [load]);

  function ask(text: string) {
    setQuestion(text);
    if (text.trim()) setAsked(text.trim());
  }

  const result = useMemo(() => (asked && list ? answerVoterQuestion(asked, list.voters, lang) : null), [asked, list, lang]);

  return (
    <View style={st.fill}>
      <ScreenHeader title={t.title} />
      {error ? (
        <StateView tone="error" title={t.failed} message={error} retryLabel={t.retry} onRetry={() => void load()} />
      ) : !list ? (
        <View style={st.content}>
          <SkeletonBlock height={24} rounded={radius.sm} />
          <SkeletonBlock height={56} rounded={radius.lg} style={{ marginTop: 14 }} />
        </View>
      ) : list.voters.length === 0 ? (
        <StateView title={t.emptyTitle} message={t.emptyText} />
      ) : (
        <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
          <Text style={st.about}>{t.about(list.voters.length, boothId ? (name ?? "") : t.mine)}</Text>
          {list.fromPhone ? <Text style={st.hint}>{t.saved}</Text> : null}

          <View style={st.box}>
            <TextInput
              style={st.input}
              value={question}
              onChangeText={setQuestion}
              onSubmitEditing={() => ask(question)}
              returnKeyType="search"
              placeholder={t.placeholder}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t.placeholder}
            />
            <Pressable
              onPress={() => ask(question)}
              accessibilityRole="button"
              style={({ pressed }) => [st.askButton, pressed && st.pressed]}
            >
              <Text style={st.askText}>{t.ask}</Text>
            </Pressable>
          </View>
          <VoiceInput lang={lang} onText={setQuestion} onDone={ask} />

          {result ? <AnswerCard result={result} lang={lang} /> : null}

          <View style={st.examples}>
            {EXAMPLES[lang].map((example) => (
              <Pressable
                key={example}
                onPress={() => ask(example)}
                accessibilityRole="button"
                style={({ pressed }) => [st.example, pressed && st.pressed]}
              >
                <Text style={st.exampleText}>{example}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function VoiceInput({
  lang,
  onText,
  onDone,
}: {
  lang: Lang;
  onText: (text: string) => void;
  onDone: (text: string) => void;
}) {
  const t = TEXT[lang];
  const [voice, setVoice] = useState<VoiceLanguage>(lang === "te" ? "te-IN" : "en-IN");
  const [isListening, setIsListening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);

  // Never leave the microphone on after leaving the page.
  useEffect(() => () => stop.current?.(), []);

  if (!canListen()) return <Text style={st.hint}>{t.keyboard}</Text>;

  function toggle() {
    if (isListening) {
      stop.current?.();
      return;
    }
    setProblem(null);
    setIsListening(true);
    stop.current = listen(voice, {
      onText: (text, isFinal) => (isFinal ? onDone(text) : onText(text)),
      onError: (reason) => setProblem(t.voice[reason]),
      onEnd: () => setIsListening(false),
    });
  }

  return (
    <View style={st.voice}>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        style={({ pressed }) => [st.mic, isListening && st.micOn, pressed && st.pressed]}
      >
        <Feather name={isListening ? "square" : "mic"} size={20} color={colors.textOnDark} />
        <Text style={st.micText}>{isListening ? t.stop : t.speak}</Text>
      </Pressable>
      <Text style={st.hint} accessibilityLiveRegion="polite">
        {problem ?? (isListening ? t.listening : t.speakIn)}
      </Text>
      <View style={st.voices}>
        {VOICES.map((v) => (
          <Pressable
            key={v.code}
            onPress={() => setVoice(v.code)}
            disabled={isListening}
            accessibilityRole="radio"
            accessibilityState={{ checked: v.code === voice }}
            style={[st.chip, v.code === voice && st.chipOn]}
          >
            <Text style={[st.chipText, v.code === voice && st.chipTextOn]}>{v.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function AnswerCard({ result, lang }: { result: QuestionResult; lang: Lang }) {
  const router = useRouter();
  const t = TEXT[lang];
  const { answer, understood } = result;
  const more = answer.matched - (answer.sample?.length ?? 0);
  return (
    <View style={st.answer} accessibilityLiveRegion="polite">
      <Text style={st.answerText}>{answer.text}</Text>
      {understood.length > 0 ? (
        <Text style={st.hint}>
          {t.understood}: {understood.join(", ")}
        </Text>
      ) : null}
      {answer.breakdown?.map((row) => (
        <View key={row.label} style={st.barRow}>
          <View style={st.barLabels}>
            <Text style={st.barLabel}>{row.label}</Text>
            <Text style={st.barLabel}>
              {row.count.toLocaleString("en-IN")} ({row.pct}%)
            </Text>
          </View>
          <View style={st.barTrack}>
            <View style={[st.bar, { width: `${row.pct}%` }]} />
          </View>
        </View>
      ))}
      {answer.sample?.map((v) => (
        <Pressable
          key={v.id}
          onPress={() => router.push(`/voters/${v.id}`)}
          accessibilityRole="button"
          style={({ pressed }) => [st.person, pressed && st.pressed]}
        >
          <Text style={st.personName} numberOfLines={1}>
            {lang === "te" && v.nameTe ? v.nameTe : v.name}
          </Text>
          <Text style={st.personMeta}>
            {[v.age, v.gender, v.house].filter((x) => x !== null && x !== "").join(" · ")}
          </Text>
        </Pressable>
      ))}
      {answer.sample && more > 0 ? <Text style={st.hint}>{t.more(more)}</Text> : null}
    </View>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 40 },
  pressed: { opacity: 0.75 },
  about: { fontSize: 15, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(15) },
  hint: { fontSize: 13, color: colors.textMuted, fontFamily, lineHeight: lh(13), marginTop: 6 },

  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 14,
    paddingLeft: 14,
    paddingRight: 5,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.card,
  },
  input: { flex: 1, minWidth: 0, minHeight: 54, fontSize: 16, color: colors.text, fontFamily },
  askButton: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  askText: { color: colors.textOnDark, fontSize: 15, fontWeight: "700", fontFamily, lineHeight: lh(15) },

  voice: { alignItems: "center", marginTop: 18 },
  mic: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 56,
    paddingHorizontal: 28,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
  },
  micOn: { backgroundColor: colors.danger },
  micText: { color: colors.textOnDark, fontSize: 16, fontWeight: "700", fontFamily, lineHeight: lh(16) },
  voices: { flexDirection: "row", gap: 8, marginTop: 8 },
  chip: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipOn: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { fontSize: 14, color: colors.textMuted, fontFamily, lineHeight: lh(14) },
  chipTextOn: { color: colors.primary, fontWeight: "700" },

  answer: { marginTop: 20, padding: 16, borderRadius: radius.lg, backgroundColor: colors.cardMuted },
  answerText: { fontSize: 20, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(20) },
  barRow: { marginTop: 12 },
  barLabels: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  barLabel: { fontSize: 14, fontWeight: "600", color: colors.text, fontFamily, lineHeight: lh(14) },
  barTrack: { height: 8, marginTop: 4, borderRadius: 4, overflow: "hidden", backgroundColor: colors.border },
  bar: { height: 8, borderRadius: 4, backgroundColor: colors.primary },
  person: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  personName: { flexShrink: 1, fontSize: 15, fontWeight: "600", color: colors.text, fontFamily, lineHeight: lh(15) },
  personMeta: { fontSize: 13, color: colors.textMuted, fontFamily, lineHeight: lh(13) },

  examples: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 20 },
  example: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  exampleText: { fontSize: 14, color: colors.primary, fontWeight: "600", fontFamily, lineHeight: lh(14) },
});
