import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { EventDetail, GuestStatus } from "@pw/shared";
import { colors, fontFamily, lh, radius } from "../../theme";
import { isOver } from "../../event-date";
import { AddButton, Field, part, RemoveButton, Section } from "./parts";
import { useEventAction } from "./useEventAction";

const NEXT: Record<GuestStatus, GuestStatus> = { invited: "coming", coming: "not_coming", not_coming: "invited" };
const LABEL: Record<GuestStatus, { te: string; en: string; color: string }> = {
  invited: { te: "ఆహ్వానించాం", en: "Invited", color: colors.goldDark },
  coming: { te: "వస్తున్నారు", en: "Coming", color: colors.success },
  not_coming: { te: "రావడం లేదు", en: "Not coming", color: colors.danger },
};

/** Guests of honour. Leaders edit the list; the team sees who is coming. */
export function GuestList({ event, isTelugu, onChanged }: { event: EventDetail; isTelugu: boolean; onChanged: () => Promise<void> | void }) {
  const say = (te: string, en: string) => (isTelugu ? te : en);
  const { run, isBusy } = useEventAction(event.id, onChanged);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [phone, setPhone] = useState("");
  const canEdit = event.canManage && !event.isCancelled && !isOver(event.startsAt);
  if (!canEdit && event.guests.length === 0) return null;

  async function add() {
    if (!name.trim()) return;
    const added = await run("guests", "POST", {
      name: name.trim(),
      ...(role.trim() ? { part: role.trim() } : {}),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
    });
    if (!added) return;
    setName("");
    setRole("");
    setPhone("");
  }

  return (
    <Section title={say("అతిథులు", "Guests")}>
      {event.guests.map((g) => {
        const status = LABEL[g.status];
        return (
          <View key={g.id} style={part.row}>
            <View style={part.words}>
              <Text style={part.name}>{g.name}</Text>
              {g.part || g.phone ? <Text style={part.meta}>{[g.part, g.phone].filter(Boolean).join("  ·  ")}</Text> : null}
            </View>
            <Pressable
              accessibilityRole={canEdit ? "button" : undefined}
              disabled={!canEdit || isBusy}
              onPress={() => void run(`guests/${g.id}`, "PATCH", { status: NEXT[g.status] })}
              style={[st.status, { borderColor: status.color }]}
            >
              <Text style={[st.statusText, { color: status.color }]}>{isTelugu ? status.te : status.en}</Text>
            </Pressable>
            {canEdit ? <RemoveButton label={`${say("తీసివేయండి", "Remove")} ${g.name}`} onPress={() => void run(`guests/${g.id}`, "DELETE")} /> : null}
          </View>
        );
      })}
      {canEdit ? (
        <View style={part.form}>
          <Field value={name} onChangeText={setName} placeholder={say("అతిథి పేరు", "Guest name")} maxLength={120} />
          <Field value={role} onChangeText={setRole} placeholder={say("పాత్ర (ఉదా: ముఖ్య అతిథి)", "Role (example: Chief guest)")} maxLength={80} />
          <Field value={phone} onChangeText={setPhone} placeholder={say("మొబైల్ (ఐచ్ఛికం)", "Mobile (optional)")} keyboardType="phone-pad" maxLength={16} />
          <AddButton label={say("అతిథిని చేర్చండి", "Add guest")} onPress={() => void add()} isBusy={isBusy} />
        </View>
      ) : null}
    </Section>
  );
}

const st = StyleSheet.create({
  status: { minHeight: 36, justifyContent: "center", borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 12 },
  statusText: { fontSize: 13, fontWeight: "700", fontFamily, lineHeight: lh(13) },
});
