import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Feather } from "@expo/vector-icons";
import type { EventItem, PastEventItem } from "@pw/shared";
import { useApi } from "../../src/hooks";
import { useAuth } from "../../src/auth/auth-context";
import { useTabBarSpace } from "../../src/components/GlassTabBar";
import { EventCard } from "../../src/components/EventCard";
import { PastEventCard } from "../../src/components/PastEventCard";
import { Segments } from "../../src/components/Segments";
import { Screen } from "../../src/components/ui";
import { colors, fontFamily, lh, radius } from "../../src/theme";

type Tab = "upcoming" | "past";

export default function Events() {
  const tabSpace = useTabBarSpace();
  const router = useRouter();
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const isTelugu = i18n.language !== "en";
  const [tab, setTab] = useState<Tab>("upcoming");
  const upcoming = useApi<EventItem[]>("/events");
  const past = useApi<PastEventItem[]>(tab === "past" ? "/events/past" : null);
  const shown = tab === "past" ? past : upcoming;

  return (
    <View style={st.fill}>
      <Segments
        value={tab}
        onChange={setTab}
        options={[
          { key: "upcoming", label: isTelugu ? "రాబోయేవి" : "Upcoming" },
          { key: "past", label: isTelugu ? "జరిగినవి" : "Conducted" },
        ]}
      />
      <Screen bottomSpace={tabSpace}>
        {user?.isLeader && tab === "upcoming" ? (
          <Pressable accessibilityRole="button" onPress={() => router.push("/event/new")} style={({ pressed }) => [st.add, pressed && { opacity: 0.8 }]}>
            <Feather name="plus" size={18} color={colors.primary} />
            <Text style={st.addText}>{isTelugu ? "కొత్త కార్యక్రమం" : "Plan a new event"}</Text>
          </Pressable>
        ) : null}
        {shown.loading && !shown.data ? <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} /> : null}
        {shown.error && !shown.data ? <Text style={st.error}>{shown.error}</Text> : null}
        {tab === "upcoming" ? (
          <>
            {upcoming.data?.length === 0 ? <Text style={st.empty}>{t("events.empty")}</Text> : null}
            {(upcoming.data ?? []).map((ev) => <EventCard key={ev.id} event={ev} onChanged={upcoming.reload} />)}
          </>
        ) : (
          <>
            {past.data?.length === 0 ? <Text style={st.empty}>{isTelugu ? "ఇంకా కార్యక్రమాలు జరగలేదు." : "No events held yet."}</Text> : null}
            {(past.data ?? []).map((ev) => <PastEventCard key={ev.id} event={ev} isTelugu={isTelugu} />)}
          </>
        )}
      </Screen>
    </View>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  add: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 52, marginBottom: 14,
    borderRadius: radius.md, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.primary, backgroundColor: colors.primarySoft,
  },
  addText: { fontSize: 16, fontWeight: "700", color: colors.primary, fontFamily, lineHeight: lh(16) },
  error: { color: colors.danger, fontWeight: "700", marginBottom: 12, fontFamily },
  empty: { color: colors.textMuted, textAlign: "center", marginTop: 40, fontSize: 15, fontFamily, lineHeight: lh(15) },
});
