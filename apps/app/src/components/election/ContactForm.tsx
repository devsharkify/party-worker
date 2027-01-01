import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { toast } from "sonner-native";
import { createElectionContactSchema, type ElectionContactView, type SupporterStatus } from "@pw/shared";
import { useAuth } from "../../auth/auth-context";
import { PrimaryButton } from "../ui";
import { colors, fontFamily, lh, radius } from "../../theme";
import { STATUSES, type Say } from "./election-text";

/** Add one graduate or teacher, after asking them. */
export function ContactForm({ electionId, say, onAdded }: { electionId: string; say: Say; onAdded: (contact: ElectionContactView) => void }) {
  const { api } = useAuth();
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [status, setStatus] = useState<SupporterStatus>("new");
  const [isOnRoll, setIsOnRoll] = useState(false);
  const [hasAgreed, setHasAgreed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  async function save() {
    const input = createElectionContactSchema.safeParse({ name, mobile: mobile.replace(/[\s-]/g, ""), status, isOnRoll, hasAgreed });
    if (!input.success) {
      const field = input.error.issues[0]?.path[0];
      toast.error(
        field === "mobile"
          ? say("సరైన 10 అంకెల మొబైల్ నంబర్ రాయండి", "Enter a correct 10-digit mobile number")
          : field === "hasAgreed"
            ? say("ముందు వారి అనుమతి తీసుకోండి", "Ask for their permission first")
            : say("పేరు రాయండి", "Enter the name"),
      );
      return;
    }
    setIsSaving(true);
    try {
      const added = await api<ElectionContactView>(`/elections/${electionId}/contacts`, { method: "POST", body: JSON.stringify(input.data) });
      setName("");
      setMobile("");
      setStatus("new");
      setIsOnRoll(false);
      setHasAgreed(false);
      toast.success(say("చేర్చబడింది", "Added"));
      onAdded(added);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <View style={st.card}>
      <TextInput style={st.input} value={name} onChangeText={setName} maxLength={120} placeholder={say("పేరు", "Name")} placeholderTextColor={colors.textMuted} accessibilityLabel={say("పేరు", "Name")} />
      <TextInput style={st.input} value={mobile} onChangeText={setMobile} maxLength={20} keyboardType="phone-pad" placeholder={say("మొబైల్ నంబర్", "Mobile number")} placeholderTextColor={colors.textMuted} accessibilityLabel={say("మొబైల్ నంబర్", "Mobile number")} />
      <View style={st.chips}>
        {STATUSES.map((s) => (
          <Pressable
            key={s.key}
            accessibilityRole="radio"
            accessibilityState={{ checked: status === s.key }}
            onPress={() => setStatus(s.key)}
            style={[st.chip, status === s.key && { borderColor: s.color, backgroundColor: `${s.color}18` }]}
          >
            <Text style={[st.chipText, status === s.key && { color: s.color }]}>{say(s.te, s.en)}</Text>
          </Pressable>
        ))}
      </View>
      <Tick isOn={isOnRoll} onPress={() => setIsOnRoll((v) => !v)} label={say("MLC ఓటరు జాబితాలో పేరు ఉంది", "Their name is on the MLC voter list")} />
      <Tick
        isOn={hasAgreed}
        onPress={() => setHasAgreed((v) => !v)}
        label={say("వారి పేరు, నంబర్ ఈ ఎన్నిక కోసం పార్టీ ఉంచుకోవడానికి వారు ఒప్పుకున్నారు", "They agreed that the party keeps their name and number for this election")}
      />
      <PrimaryButton title={say("చేర్చండి", "Add")} onPress={() => void save()} loading={isSaving} />
    </View>
  );
}

function Tick({ isOn, onPress, label }: { isOn: boolean; onPress: () => void; label: string }) {
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: isOn }} onPress={onPress} style={st.tick}>
      <View style={[st.box, isOn && st.boxOn]}>{isOn ? <Feather name="check" size={16} color="#fff" /> : null}</View>
      <Text style={st.tickText}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  card: { gap: 12, padding: 14, borderRadius: radius.lg, backgroundColor: colors.cardMuted },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, backgroundColor: "#fff", paddingHorizontal: 14, fontSize: 16, color: colors.text, fontFamily },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 40, justifyContent: "center", paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.border, backgroundColor: "#fff" },
  chipText: { fontSize: 14, fontWeight: "700", color: colors.textMuted, fontFamily, lineHeight: lh(14) },
  tick: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  box: { width: 26, height: 26, borderRadius: 7, borderWidth: 2, borderColor: colors.primary, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: colors.primary },
  tickText: { flex: 1, fontSize: 14, color: colors.text, fontFamily, lineHeight: lh(14) },
});
