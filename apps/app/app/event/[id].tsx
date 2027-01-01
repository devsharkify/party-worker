import { useState } from "react";
import { ActivityIndicator, Platform, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Feather } from "@expo/vector-icons";
import { toast } from "sonner-native";
import { isCheckInOpen, type EventDetail } from "@pw/shared";
import { useAuth } from "../../src/auth/auth-context";
import { useApi } from "../../src/hooks";
import { EventCard } from "../../src/components/EventCard";
import { EventAlbum } from "../../src/components/event/EventAlbum";
import { GuestList } from "../../src/components/event/GuestList";
import { EventNews } from "../../src/components/event/EventNews";
import { TaskList } from "../../src/components/event/TaskList";
import { ScreenHeader } from "../../src/components/ScreenHeader";
import { RemoteImage } from "../../src/components/RemoteImage";
import { StateView } from "../../src/components/StateView";
import { formatWhen, isOver } from "../../src/event-date";
import { colors, fontFamily, lh, radius } from "../../src/theme";

const PHOTO = 104;

export default function EventPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { api } = useAuth();
  const isTelugu = useTranslation().i18n.language !== "en";
  const say = (te: string, en: string) => (isTelugu ? te : en);
  const { data: event, loading, refreshing, error, reload, refresh } = useApi<EventDetail>(`/events/${id}`);
  const [isSureToCancel, setIsSureToCancel] = useState(false);
  const [isInviting, setIsInviting] = useState(false);

  async function inviteTeam() {
    setIsInviting(true);
    try {
      await api(`/events/${id}/invite`, { method: "POST" });
      toast.success(say("ఆహ్వానం పంపబడింది.", "Invitation sent."));
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setIsInviting(false);
    }
  }

  async function shareInvite() {
    if (!event) return;
    const lines = [
      say("మీకు ఆహ్వానం", "You are invited"),
      event.title,
      formatWhen(event.startsAt, isTelugu),
      ...(event.location ? [event.location] : []),
      `TRS ${event.orgUnitName ?? ""}`.trim(),
    ];
    try {
      await Share.share({ message: lines.join("\n") });
    } catch (e) {
      // Closing the share window is not a fault; a browser without one is.
      if (Platform.OS === "web" && (e as Error).name !== "AbortError") toast.error(say("ఈ బ్రౌజర్‌లో షేర్ పనిచేయదు.", "Sharing does not work in this browser."));
    }
  }

  async function cancelEvent() {
    if (!isSureToCancel) return setIsSureToCancel(true);
    try {
      await api(`/events/${id}/cancel`, { method: "POST" });
      toast.success(say("కార్యక్రమం రద్దు చేయబడింది.", "Event cancelled."));
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setIsSureToCancel(false);
  }

  const isClosed = event ? event.isCancelled || isOver(event.startsAt) : false;
  return (
    <View style={st.fill}>
      <ScreenHeader title={say("కార్యక్రమం", "Event")} />
      {!event ? (
        error && !loading ? <StateView tone="error" title={error} retryLabel={say("మళ్లీ ప్రయత్నించండి", "Retry")} onRetry={reload} /> : <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />
      ) : (
        <ScrollView
          contentContainerStyle={st.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
        >
          <View style={st.hero}>
            <Text style={st.area}>{event.orgUnitName ?? say("పార్టీ మొత్తం", "Whole party")}</Text>
            <Text style={st.title}>{event.title}</Text>
            {event.isCancelled ? <Text style={st.cancelled}>{say("రద్దు చేయబడింది", "Cancelled")}</Text> : null}
            <Text style={st.when}>{formatWhen(event.startsAt, isTelugu)}</Text>
            {event.location ? <Text style={st.place}>{event.location}</Text> : null}
            <View style={st.numbers}>
              <Count value={event.invitedCount} label={say("ఆహ్వానితులు", "invited")} />
              <Count value={event.goingCount} label={say("వస్తున్నారు", "going")} />
              <Count value={event.attendedCount} label={say("వచ్చారు", "came")} />
            </View>
          </View>

          {event.description ? <Text style={st.details}>{event.description}</Text> : null}

          {isClosed ? null : (
            <View style={st.buttons}>
              {event.canManage ? (
                <Action icon="bell" label={say("టీమ్‌ను ఆహ్వానించండి", "Invite the team")} onPress={inviteTeam} isBusy={isInviting} isMain />
              ) : null}
              <Action icon="share-2" label={say("ఆహ్వానం షేర్", "Share invitation")} onPress={shareInvite} />
            </View>
          )}

          {event.isCancelled || (isClosed && !isCheckInOpen(event.startsAt)) ? null : <EventCard event={event} onChanged={reload} isCompact />}

          <GuestList event={event} isTelugu={isTelugu} onChanged={reload} />
          {event.canManage ? <TaskList event={event} isTelugu={isTelugu} onChanged={reload} /> : null}

          {event.photoUrls.length > 0 ? (
            <View style={st.section}>
              <Text style={st.heading}>{say("హాజరైనవారి ఫోటోలు", "Check-in photos")}</Text>
              <View style={st.photos}>
                {event.photoUrls.map((uri) => <RemoteImage key={uri} uri={uri} width={PHOTO} height={PHOTO} radius={radius.sm} />)}
              </View>
            </View>
          ) : null}

          <EventAlbum eventId={event.id} say={say} />

          <EventNews event={event} isTelugu={isTelugu} onChanged={reload} />

          {event.canManage ? (
            <View style={st.buttons}>
              <Action icon="users" label={say("ఎవరు వచ్చారు", "See who came")} onPress={() => router.push(`/event-attendance/${event.id}`)} />
              {isClosed ? null : (
                <Action
                  icon="x-circle"
                  label={isSureToCancel ? say("నిర్ధారించడానికి మళ్లీ నొక్కండి", "Tap again to cancel it") : say("కార్యక్రమం రద్దు", "Cancel event")}
                  onPress={() => void cancelEvent()}
                />
              )}
            </View>
          ) : null}
        </ScrollView>
      )}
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

function Action({ icon, label, onPress, isBusy = false, isMain = false }: {
  icon: React.ComponentProps<typeof Feather>["name"];
  label: string;
  onPress: () => void;
  isBusy?: boolean;
  isMain?: boolean;
}) {
  const color = isMain ? "#fff" : colors.primary;
  return (
    <Pressable accessibilityRole="button" disabled={isBusy} onPress={onPress} style={({ pressed }) => [st.action, isMain && st.actionMain, (pressed || isBusy) && { opacity: 0.7 }]}>
      <Feather name={icon} size={16} color={color} />
      <Text style={[st.actionText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 48 },
  hero: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: 18 },
  area: { fontSize: 13, fontWeight: "700", color: colors.gold, fontFamily, lineHeight: lh(13) },
  title: { fontSize: 22, fontWeight: "700", color: "#fff", fontFamily, lineHeight: lh(22) },
  when: { fontSize: 15, fontWeight: "600", color: "#fff", fontFamily, lineHeight: lh(15), marginTop: 4 },
  place: { fontSize: 14, color: colors.textMutedOnDark, fontFamily, lineHeight: lh(14) },
  cancelled: { fontSize: 15, fontWeight: "700", color: colors.gold, fontFamily, lineHeight: lh(15) },
  numbers: { flexDirection: "row", marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.borderOnDark },
  count: { flex: 1, alignItems: "center" },
  countValue: { fontSize: 22, fontWeight: "700", color: "#fff", fontFamily, lineHeight: lh(22) },
  countLabel: { fontSize: 12, color: colors.textMutedOnDark, fontFamily, lineHeight: lh(12) },
  details: { fontSize: 15, color: colors.text, fontFamily, lineHeight: lh(15), marginTop: 14 },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginVertical: 14 },
  action: {
    flexGrow: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 48, paddingHorizontal: 14,
    borderRadius: radius.md, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.card,
  },
  actionMain: { backgroundColor: colors.primary },
  actionText: { fontSize: 14, fontWeight: "700", fontFamily, lineHeight: lh(14) },
  section: { marginTop: 18 },
  heading: { fontSize: 17, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(17), marginBottom: 8 },
  photos: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
