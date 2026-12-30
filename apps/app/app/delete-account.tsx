import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { toast } from "sonner-native";
import { useAuth } from "../src/auth/auth-context";
import { ScreenHeader } from "../src/components/ScreenHeader";
import { colors, fontFamily, lh, radius } from "../src/theme";

const COPY = {
  en: {
    title: "Delete my account",
    intro: "Your account is removed at once and cannot be brought back.",
    goneTitle: "What is deleted",
    gone: [
      "Your name, number, photo and profile",
      "Your linked Instagram and YouTube permissions",
      "Your points, badges, shares and event replies",
    ],
    keptTitle: "What the party keeps, without your name",
    kept: [
      "Voter visits, contacts and complaints you recorded",
      "The log of who opened the voter list",
      "Photos and videos you gave to the party",
      "Membership payment records",
    ],
    note: "Posts already on your own Instagram or YouTube stay there until you remove them.",
    understand: "I understand this cannot be undone",
    remove: "Delete my account",
    removing: "Deleting…",
    keep: "Keep my account",
    done: "Your account is deleted.",
  },
  te: {
    title: "నా ఖాతాను తొలగించండి",
    intro: "మీ ఖాతా వెంటనే తొలగించబడుతుంది. దాన్ని తిరిగి తీసుకురాలేము.",
    goneTitle: "తొలగించబడేవి",
    gone: [
      "మీ పేరు, నంబర్, ఫోటో, ప్రొఫైల్",
      "మీ Instagram, YouTube అనుమతులు",
      "మీ పాయింట్లు, బ్యాడ్జ్‌లు, షేర్లు, ఈవెంట్ స్పందనలు",
    ],
    keptTitle: "మీ పేరు లేకుండా పార్టీ ఉంచుకునేవి",
    kept: [
      "మీరు నమోదు చేసిన ఓటర్ల వివరాలు, పరిచయాలు, ఫిర్యాదులు",
      "ఓటర్ల జాబితాను ఎవరు తెరిచారనే రికార్డు",
      "మీరు పార్టీకి ఇచ్చిన ఫోటోలు, వీడియోలు",
      "సభ్యత్వ చెల్లింపు రికార్డులు",
    ],
    note: "మీ Instagram లేదా YouTube‌లో ఇప్పటికే ఉన్న పోస్టులను మీరే తొలగించాలి.",
    understand: "దీన్ని వెనక్కి తీసుకోలేమని నాకు తెలుసు",
    remove: "నా ఖాతాను తొలగించండి",
    removing: "తొలగిస్తోంది…",
    keep: "నా ఖాతాను ఉంచండి",
    done: "మీ ఖాతా తొలగించబడింది.",
  },
} as const;

export default function DeleteAccountScreen() {
  const { i18n } = useTranslation();
  const copy = i18n.language === "te" ? COPY.te : COPY.en;
  const { deleteAccount } = useAuth();
  const router = useRouter();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (busy || !agreed) return;
    setBusy(true);
    try {
      await deleteAccount();
      toast.success(copy.done);
      router.replace("/login");
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <View style={st.screen}>
      <ScreenHeader title={copy.title} />
      <ScrollView contentContainerStyle={st.body}>
        <Text style={st.intro}>{copy.intro}</Text>
        <Points title={copy.goneTitle} items={copy.gone} icon="x" color={colors.danger} />
        <Points title={copy.keptTitle} items={copy.kept} icon="archive" color={colors.textMuted} />
        <Text style={st.note}>{copy.note}</Text>

        <Pressable
          onPress={() => setAgreed(!agreed)}
          disabled={busy}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: agreed }}
          style={st.agree}
        >
          <Feather name={agreed ? "check-square" : "square"} size={24} color={agreed ? colors.danger : colors.textMuted} />
          <Text style={st.agreeText}>{copy.understand}</Text>
        </Pressable>
        <Pressable
          onPress={() => void remove()}
          disabled={!agreed || busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: !agreed || busy }}
          style={({ pressed }) => [st.button, st.remove, (!agreed || busy) && st.off, pressed && st.pressed]}
        >
          <Text style={[st.buttonText, { color: "#fff" }]}>{busy ? copy.removing : copy.remove}</Text>
        </Pressable>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/profile"))}
          disabled={busy}
          accessibilityRole="button"
          style={({ pressed }) => [st.button, pressed && st.pressed]}
        >
          <Text style={[st.buttonText, { color: colors.text }]}>{copy.keep}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

function Points({ title, items, icon, color }: { title: string; items: readonly string[]; icon: "x" | "archive"; color: string }) {
  return (
    <View style={st.group}>
      <Text style={st.groupTitle}>{title}</Text>
      {items.map((item) => (
        <View key={item} style={st.point}>
          <Feather name={icon} size={16} color={color} style={{ marginTop: 5 }} />
          <Text style={st.pointText}>{item}</Text>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  body: { padding: 20, paddingBottom: 48, width: "100%", maxWidth: 560, alignSelf: "center" },
  intro: { fontSize: 18, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(18) },
  group: { marginTop: 24 },
  groupTitle: { fontSize: 16, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(16), marginBottom: 4 },
  point: { flexDirection: "row", gap: 10, paddingVertical: 4 },
  pointText: { flex: 1, fontSize: 16, color: colors.text, fontFamily, lineHeight: lh(16) },
  note: { marginTop: 20, fontSize: 14, color: colors.textMuted, fontFamily, lineHeight: lh(14) },
  agree: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 24, minHeight: 48 },
  agreeText: { flex: 1, fontSize: 16, color: colors.text, fontFamily, lineHeight: lh(16) },
  button: { minHeight: 52, borderRadius: radius.md, alignItems: "center", justifyContent: "center", marginTop: 12, paddingHorizontal: 16, paddingVertical: 8 },
  remove: { backgroundColor: colors.danger },
  off: { opacity: 0.4 },
  pressed: { opacity: 0.75 },
  buttonText: { fontSize: 16, fontWeight: "700", fontFamily, lineHeight: lh(16), textAlign: "center" },
});
