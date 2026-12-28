import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { getPosition, PERMISSION_DENIED, type Position } from "../lib/location";
import { colors, fontFamily, lh, radius } from "../theme";

const TEXT = {
  en: {
    add: "Add this home's location",
    finding: "Finding your location…",
    added: "Location added",
    remove: "Remove",
    hint: "Tap while you are at the home. It puts the home on your leader's map.",
    denied: "Location is switched off for this app. Allow it in your phone settings. You can still send the survey.",
    failed: "Could not find your location. Try again outside, or send the survey without it.",
  },
  te: {
    add: "ఈ ఇంటి లొకేషన్ జోడించండి",
    finding: "మీ లొకేషన్ కనుగొంటున్నాం…",
    added: "లొకేషన్ జోడించాం",
    remove: "తీసివేయండి",
    hint: "మీరు ఇంటి దగ్గర ఉన్నప్పుడు నొక్కండి. ఈ ఇల్లు మీ నాయకుడి మ్యాప్‌లో కనిపిస్తుంది.",
    denied: "ఈ యాప్‌కు లొకేషన్ అనుమతి లేదు. ఫోన్ సెట్టింగ్స్‌లో అనుమతించండి. సర్వే అయినా పంపవచ్చు.",
    failed: "లొకేషన్ దొరకలేదు. బయట మళ్లీ ప్రయత్నించండి, లేదా లొకేషన్ లేకుండా పంపండి.",
  },
};

/** Optional: the worker chooses to add where the surveyed home is. */
export function HomeLocation({
  place,
  onChange,
  lang,
}: {
  place: Position | null;
  onChange: (place: Position | null) => void;
  lang: "te" | "en";
}) {
  const t = TEXT[lang];
  const [isFinding, setIsFinding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);

  async function find() {
    setProblem(null);
    setIsFinding(true);
    try {
      const found = await getPosition();
      if (isOpen.current) onChange(found);
    } catch (e) {
      if (isOpen.current) setProblem((e as Error).message === PERMISSION_DENIED ? t.denied : t.failed);
    } finally {
      if (isOpen.current) setIsFinding(false);
    }
  }

  if (place) {
    return (
      <View style={[st.box, st.added]}>
        <Feather name="check-circle" size={18} color={colors.green} />
        <Text style={[st.text, st.addedText]}>{t.added}</Text>
        <Pressable onPress={() => onChange(null)} accessibilityRole="button" style={st.remove}>
          <Text style={st.text}>{t.remove}</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View>
      <Pressable
        onPress={() => void find()}
        disabled={isFinding}
        accessibilityRole="button"
        style={({ pressed }) => [st.box, (pressed || isFinding) && { opacity: 0.7 }]}
      >
        <Feather name="map-pin" size={18} color={colors.primary} />
        <Text style={st.text}>{isFinding ? t.finding : t.add}</Text>
      </Pressable>
      <Text style={[st.hint, problem !== null && { color: colors.danger }]} accessibilityLiveRegion="polite">
        {problem ?? t.hint}
      </Text>
    </View>
  );
}

const st = StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 50,
    marginTop: 16,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.md,
    backgroundColor: colors.card,
  },
  added: { borderColor: colors.green, backgroundColor: colors.greenSoft, paddingRight: 4 },
  text: { fontSize: 15, fontWeight: "600", color: colors.primary, fontFamily, lineHeight: lh(15) },
  addedText: { flex: 1, color: colors.green },
  remove: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
  hint: { fontSize: 13, color: colors.textMuted, fontFamily, lineHeight: lh(13), marginTop: 6 },
});
