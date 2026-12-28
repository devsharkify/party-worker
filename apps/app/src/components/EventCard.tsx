import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useRouter } from "expo-router";
import { toast } from "sonner-native";
import * as Location from "expo-location";
import * as ImagePicker from "expo-image-picker";
import type { CheckInResult, EventItem, RsvpResult, RsvpStatus } from "@pw/shared";
import { isCheckInOpen } from "@pw/shared";
import { formatWhen } from "../event-date";
import { useAuth } from "../auth/auth-context";
import { Feather } from "@expo/vector-icons";
import { Card, Pill, PrimaryButton } from "./ui";
import { colors, fontFamily, lh, radius } from "../theme";

const RSVP_OPTIONS: RsvpStatus[] = ["going", "maybe", "no"];

interface Props {
  event: EventItem;
  onChanged: () => void;
  /** Only the answer and check-in buttons, for the event's own page. */
  isCompact?: boolean;
}

export function EventCard({ event, onChanged, isCompact = false }: Props) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { api } = useAuth();
  const router = useRouter();
  const [rsvp, setRsvp] = useState<RsvpStatus | null>(event.rsvpStatus);
  const [checkedIn, setCheckedIn] = useState(event.checkedIn);
  const [busy, setBusy] = useState(false);
  const [awarded, setAwarded] = useState<number | null>(null);
  const [photoKey, setPhotoKey] = useState<string | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);

  async function capturePhoto() {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== "granted") return;
      const res = await ImagePicker.launchCameraAsync({ quality: 0.7, base64: false });
      if (res.canceled || !res.assets[0]) return;
      const asset = res.assets[0];
      setPhotoUploading(true);
      const form = new FormData();
      if (Platform.OS === "web") {
        const blob = asset.file ?? (await (await fetch(asset.uri)).blob());
        form.append("file", blob, "checkin.jpg");
      } else {
        form.append("file", { uri: asset.uri, name: "checkin.jpg", type: "image/jpeg" } as any);
      }
      const up = await api<{ key: string }>("/creatives/upload", { method: "POST", body: form });
      setPhotoKey(up.key);
    } catch {
      // The photo is optional, but the worker must know it is not attached.
      toast.error(
        lang === "en"
          ? "Photo upload failed. Please take it again."
          : "ఫోటో అప్‌లోడ్ విఫలమైంది. మళ్లీ తీయండి.",
      );
    } finally {
      setPhotoUploading(false);
    }
  }

  async function chooseRsvp(status: RsvpStatus) {
    setBusy(true);
    try {
      await api<RsvpResult>(`/events/${event.id}/rsvp`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      setRsvp(status);
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function checkIn() {
    setBusy(true);
    try {
      // Request GPS to satisfy the geo-fence on the server.
      let lat: number | undefined;
      let lng: number | undefined;
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === "granted") {
          const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          lat = pos.coords.latitude;
          lng = pos.coords.longitude;
        }
      } catch {
        // GPS optional — server will allow without coords but mark unverified.
      }

      const res = await api<CheckInResult>(`/events/${event.id}/checkin`, {
        method: "POST",
        body: JSON.stringify({ qrToken: event.qrToken, lat, lng, ...(photoKey ? { photoKey } : {}) }),
      });
      setCheckedIn(res.checkedIn);
      if (res.pointsAwarded > 0) setAwarded(res.pointsAwarded);
      onChanged();
    } catch (err: any) {
      // toast, not Alert: Alert does nothing on web.
      toast.error(`${t("events.checkInFailed")}: ${err?.message ?? String(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      {isCompact ? null : (
        <Pressable accessibilityRole="link" onPress={() => router.push(`/event/${event.id}`)} style={({ pressed }) => pressed && { opacity: 0.7 }}>
          <View style={st.titleRow}>
            <Text style={st.title}>{event.title}</Text>
            <Feather name="chevron-right" size={20} color={colors.textMuted} />
          </View>
          <Text style={st.when}>{formatWhen(event.startsAt, lang !== "en")}</Text>
          {event.location ? <Text style={st.location}>📍 {event.location}</Text> : null}
          <Text style={st.location}>
            {[event.orgUnitName, lang === "en" ? `${event.goingCount} going` : `${event.goingCount} మంది వస్తున్నారు`].filter(Boolean).join("  ·  ")}
          </Text>
        </Pressable>
      )}

      {event.isCancelled ? (
        <View style={st.footer}>
          <Pill label={lang === "en" ? "Cancelled" : "రద్దు చేయబడింది"} color={colors.danger} />
        </View>
      ) : (
        <>
      <Text style={[st.rsvpLabel, isCompact && { marginTop: 0 }]}>{t("events.rsvp")}</Text>
      <View style={st.rsvpRow}>
        {RSVP_OPTIONS.map((opt) => {
          const active = rsvp === opt;
          return (
            <Pressable
              key={opt}
              disabled={busy}
              onPress={() => chooseRsvp(opt)}
              style={[st.rsvpBtn, active && st.rsvpBtnActive]}
            >
              <Text style={[st.rsvpText, active && st.rsvpTextActive]}>{t(`events.${opt}`)}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={st.footer}>
        {checkedIn ? (
          <Pill label={t("events.checkedIn")} color={colors.success} />
        ) : !isCheckInOpen(event.startsAt) ? (
          <Text style={st.location}>{lang === "en" ? "Check-in opens 3 hours before the event." : "కార్యక్రమానికి 3 గంటల ముందు చెక్-ఇన్ తెరుచుకుంటుంది."}</Text>
        ) : (
          <View style={st.checkInRow}>
            <PrimaryButton title={t("events.checkIn")} onPress={checkIn} loading={busy} disabled={photoUploading} />
            <Pressable onPress={capturePhoto} style={st.cameraBtn} disabled={busy || photoUploading}>
              <Text style={st.cameraBtnText}>{photoKey ? "📷✓" : "📷"}</Text>
            </Pressable>
          </View>
        )}
      </View>
        </>
      )}
      {awarded != null ? (
        <Text style={st.points}>{t("events.pointsEarned", { points: awarded })}</Text>
      ) : null}
      {event.canManage && !isCompact ? (
        <Pressable style={st.attendanceLink} onPress={() => router.push(`/event-attendance/${event.id}` as any)}>
          <Feather name="users" size={14} color={colors.primaryDark} />
          <Text style={st.attendanceLinkText}>{t("events.viewAttendance")}</Text>
        </Pressable>
      ) : null}
    </Card>
  );
}

const st = StyleSheet.create({
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1, fontSize: 18, fontWeight: "700", color: colors.text, fontFamily: fontFamily, lineHeight: lh(18) },
  when: { fontSize: 14, color: colors.primaryDark, fontWeight: "700", marginTop: 4, fontFamily: fontFamily, lineHeight: lh(14) },
  location: { fontSize: 13, color: colors.textMuted, marginTop: 4, fontFamily: fontFamily, lineHeight: lh(13) },
  rsvpLabel: { fontSize: 13, fontWeight: "700", color: colors.text, marginTop: 14, fontFamily: fontFamily, lineHeight: lh(13) },
  rsvpRow: { flexDirection: "row", gap: 8, marginTop: 8 },
  rsvpBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.cardMuted,
  },
  rsvpBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  rsvpText: { fontWeight: "700", color: colors.text, fontSize: 14, fontFamily: fontFamily, lineHeight: lh(14) },
  rsvpTextActive: { color: "#fff", fontFamily: fontFamily },
  footer: { marginTop: 14 },
  checkInRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  cameraBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.cardMuted, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  cameraBtnText: { fontSize: 18 },
  points: { marginTop: 10, textAlign: "center", color: colors.success, fontWeight: "700", fontFamily: fontFamily },
  attendanceLink: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 12 },
  attendanceLinkText: { fontSize: 13, color: colors.primaryDark, fontWeight: "700", fontFamily: fontFamily, lineHeight: lh(13) },
});
