import { useEffect, useState } from "react";
import { AppState, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../auth/auth-context";
import { openOutbox, useOutbox } from "../lib/outbox";
import { colors, fontFamily, lh, radius } from "../theme";

const RETRY_MS = 30_000;

/** Shows work waiting on the phone and keeps trying to send it. Hidden when there is none. */
export function OutboxBar() {
  const { user, api } = useAuth();
  const { i18n } = useTranslation();
  const te = i18n.language !== "en";
  const insets = useSafeAreaInsets();
  const { waiting, refused, flush, retryRefused, discard } = useOutbox();
  const [open, setOpen] = useState(false);
  const userId = user?.id;
  const hasWork = waiting.length > 0;

  useEffect(() => (userId ? openOutbox(userId, api) : undefined), [userId, api]);

  useEffect(() => {
    if (!hasWork) return;
    const timer = setInterval(flush, RETRY_MS);
    const app = AppState.addEventListener("change", (s) => s === "active" && flush());
    const web = Platform.OS === "web" && typeof window !== "undefined" ? window : null;
    web?.addEventListener("online", flush);
    return () => {
      clearInterval(timer);
      app.remove();
      web?.removeEventListener("online", flush);
    };
    // `flush` reads the current queue itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasWork]);

  if (waiting.length + refused.length === 0) return null;

  const waitingText = te
    ? `📥 ${waiting.length} ఎంట్రీలు ఫోన్‌లో భద్రంగా ఉన్నాయి. సిగ్నల్ రాగానే పంపిస్తాం.`
    : `📥 ${waiting.length} saved on this phone. They will be sent when the signal returns.`;
  const refusedText = te
    ? `⚠️ ${refused.length} ఎంట్రీలు సర్వర్ తీసుకోలేదు. చూడటానికి నొక్కండి.`
    : `⚠️ ${refused.length} could not be saved. Tap to see why.`;

  return (
    <View style={[st.wrap, { paddingBottom: 10 + insets.bottom }]}>
      {hasWork ? (
        <View style={st.row}>
          <Text style={st.text}>{waitingText}</Text>
          <Pressable onPress={flush} hitSlop={8} style={st.btn} accessibilityRole="button">
            <Text style={st.btnText}>{te ? "ఇప్పుడే పంపు" : "Send now"}</Text>
          </Pressable>
        </View>
      ) : null}
      {refused.length > 0 ? (
        <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button">
          <Text style={st.text}>{refusedText}</Text>
        </Pressable>
      ) : null}
      {open && refused.length > 0 ? (
        <>
          {refused.slice(0, 5).map((i) => (
            <View key={i.id} style={st.row}>
              <Text style={st.detail}>
                {String(i.body.name ?? i.body.householdName ?? (te ? "ఓటరు మార్పు" : "Voter edit"))}: {i.error}
              </Text>
              <Pressable onPress={() => discard(i.id)} hitSlop={8} accessibilityRole="button">
                <Text style={st.link}>{te ? "తొలగించు" : "Delete"}</Text>
              </Pressable>
            </View>
          ))}
          <Pressable onPress={retryRefused} hitSlop={8} accessibilityRole="button">
            <Text style={st.link}>{te ? "మళ్లీ ప్రయత్నించండి" : "Try again"}</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { backgroundColor: "#FEF3C7", paddingHorizontal: 14, paddingTop: 10, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  text: { flex: 1, color: "#78350F", fontSize: 13, lineHeight: lh(13), fontFamily, fontWeight: "600" },
  detail: { flex: 1, color: "#78350F", fontSize: 12, lineHeight: lh(12), fontFamily },
  btn: { backgroundColor: colors.primary, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 8 },
  btnText: { color: "#fff", fontSize: 12, lineHeight: lh(12), fontFamily, fontWeight: "700" },
  link: { color: colors.primary, fontSize: 13, lineHeight: lh(13), fontFamily, fontWeight: "700" },
});
