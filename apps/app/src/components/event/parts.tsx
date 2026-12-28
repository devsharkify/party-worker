import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";
import { Feather } from "@expo/vector-icons";
import { colors, fontFamily, lh, radius } from "../../theme";

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={part.section}>
      <Text style={part.heading}>{title}</Text>
      {children}
    </View>
  );
}

export function Field(props: TextInputProps) {
  return <TextInput {...props} placeholderTextColor={colors.textMuted} style={[part.field, props.style]} />;
}

export function AddButton({ label, onPress, isBusy }: { label: string; onPress: () => void; isBusy: boolean }) {
  return (
    <Pressable accessibilityRole="button" disabled={isBusy} onPress={onPress} style={({ pressed }) => [part.add, (pressed || isBusy) && { opacity: 0.7 }]}>
      <Feather name="plus" size={16} color="#fff" />
      <Text style={part.addText}>{label}</Text>
    </Pressable>
  );
}

export function RemoveButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={({ pressed }) => [part.remove, pressed && { opacity: 0.6 }]}>
      <Feather name="x" size={16} color={colors.textMuted} />
    </Pressable>
  );
}

export const part = StyleSheet.create({
  section: { marginTop: 18 },
  heading: { fontSize: 17, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(17), marginBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  words: { flex: 1 },
  name: { fontSize: 15, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(15) },
  meta: { fontSize: 13, color: colors.textMuted, fontFamily, lineHeight: lh(13) },
  form: { gap: 8, marginTop: 10 },
  field: {
    minHeight: 46, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 15, color: colors.text, backgroundColor: colors.card, fontFamily,
  },
  add: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 46, borderRadius: radius.md, backgroundColor: colors.primary, paddingHorizontal: 14 },
  addText: { fontSize: 14, fontWeight: "700", color: "#fff", fontFamily, lineHeight: lh(14) },
  remove: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
});
