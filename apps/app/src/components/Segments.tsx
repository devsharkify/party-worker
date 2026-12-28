import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, fontFamily, lh, radius } from "../theme";

/** Two or three views of one page, side by side. */
export function Segments<T extends string>({ options, value, onChange }: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
}) {
  return (
    <View style={st.bar} accessibilityRole="tablist">
      {options.map((o) => {
        const isOn = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: isOn }}
            onPress={() => onChange(o.key)}
            style={({ pressed }) => [st.item, isOn && st.itemOn, pressed && { opacity: 0.8 }]}
          >
            <Text style={[st.text, isOn && st.textOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: "row", backgroundColor: colors.bgDeep, borderRadius: radius.pill, padding: 4, marginHorizontal: 16, marginVertical: 8 },
  item: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, paddingHorizontal: 8 },
  itemOn: { backgroundColor: colors.primary },
  text: { fontSize: 14, fontWeight: "700", color: colors.textMuted, fontFamily, lineHeight: lh(14) },
  textOn: { color: "#fff" },
});
