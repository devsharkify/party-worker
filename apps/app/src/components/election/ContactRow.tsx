import { useState } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { toast } from "sonner-native";
import type { ElectionContactView, UpdateElectionContactDto } from "@pw/shared";
import { useAuth } from "../../auth/auth-context";
import { whatsappLink } from "../../lib/voter-slip";
import { colors, fontFamily, lh, radius } from "../../theme";
import { STATUSES, statusOf, type Say } from "./election-text";

/** One person: call, WhatsApp, and tap to change what we know. */
export function ContactRow({ contact, say, onChanged, onRemoved }: {
  contact: ElectionContactView;
  say: Say;
  onChanged: (contact: ElectionContactView) => void;
  onRemoved: (id: string) => void;
}) {
  const { api } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [isSure, setIsSure] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const status = statusOf(contact.status);

  async function run(work: () => Promise<void>) {
    setIsBusy(true);
    try {
      await work();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setIsBusy(false);
    }
  }
  const change = (edit: UpdateElectionContactDto) =>
    run(async () => onChanged(await api<ElectionContactView>(`/elections/contacts/${contact.id}`, { method: "PATCH", body: JSON.stringify(edit) })));
  const remove = () =>
    run(async () => {
      if (!isSure) return setIsSure(true);
      await api(`/elections/contacts/${contact.id}`, { method: "DELETE" });
      onRemoved(contact.id);
    });
  const open = (url: string) => Linking.openURL(url).catch(() => toast.error(say("తెరవలేదు", "Could not open it")));

  return (
    <View style={st.card}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }} onPress={() => {
          setIsOpen((v) => !v);
          setIsSure(false);
        }} style={st.top}>
        <View style={{ flex: 1 }}>
          <Text style={st.name}>{contact.name}</Text>
          <Text style={[st.status, { color: status.color }]}>{say(status.te, status.en)}</Text>
          {contact.isMine ? null : <Text style={st.by}>{say("చేర్చినవారు", "Added by")} {contact.workerName}</Text>}
        </View>
        {contact.mobile ? (
          <>
            <Round icon="phone" label={say("కాల్", "Call")} onPress={() => void open(`tel:${contact.mobile}`)} />
            <Round icon="message-circle" label="WhatsApp" onPress={() => void open(whatsappLink(contact.mobile, ""))} />
          </>
        ) : null}
        <Feather name={isOpen ? "chevron-up" : "chevron-down"} size={20} color={colors.textMuted} />
      </Pressable>
      {isOpen ? (
        <View style={st.more}>
          {STATUSES.map((s) => (
            <Choice key={s.key} label={say(s.te, s.en)} isOn={contact.status === s.key} isBusy={isBusy} onPress={() => void change({ status: s.key })} />
          ))}
          <Choice label={say("ఓటరు జాబితాలో ఉన్నారు", "On the voter list")} isOn={contact.isOnRoll} isBusy={isBusy} onPress={() => void change({ isOnRoll: !contact.isOnRoll })} />
          <Choice label={say("ఓటు వేశారు", "Voted")} isOn={contact.hasVoted} isBusy={isBusy} onPress={() => void change({ hasVoted: !contact.hasVoted })} />
          <Pressable accessibilityRole="button" disabled={isBusy} onPress={() => void remove()} style={st.remove}>
            <Text style={st.removeText}>{isSure ? say("తొలగించడానికి మళ్లీ నొక్కండి", "Tap again to remove") : say("తొలగించండి", "Remove")}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function Round({ icon, label, onPress }: { icon: React.ComponentProps<typeof Feather>["name"]; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [st.round, pressed && { opacity: 0.7 }]}>
      <Feather name={icon} size={18} color={colors.primary} />
    </Pressable>
  );
}

function Choice({ label, isOn, isBusy, onPress }: { label: string; isOn: boolean; isBusy: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: isOn }} disabled={isBusy} onPress={onPress} style={[st.choice, isOn && st.choiceOn]}>
      <Text style={[st.choiceText, isOn && { color: "#fff" }]}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.card },
  top: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, minHeight: 60 },
  name: { fontSize: 16, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(16) },
  status: { fontSize: 13, fontWeight: "600", fontFamily, lineHeight: lh(13) },
  by: { fontSize: 12, color: colors.textMuted, fontFamily, lineHeight: lh(12) },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  more: { flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 12, paddingTop: 0 },
  choice: { minHeight: 40, justifyContent: "center", paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  choiceOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  choiceText: { fontSize: 14, fontWeight: "600", color: colors.text, fontFamily, lineHeight: lh(14) },
  remove: { minHeight: 40, justifyContent: "center", paddingHorizontal: 8 },
  removeText: { fontSize: 14, fontWeight: "700", color: colors.danger, fontFamily, lineHeight: lh(14) },
});
