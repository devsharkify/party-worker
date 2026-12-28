import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Feather } from "@expo/vector-icons";
import { setLanguage } from "../i18n";
import { colors, fontFamily, lh, radius } from "../theme";

const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "te", name: "తెలుగు" },
] as const;

/** Language row at the bottom of the menu. */
export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  return (
    <View style={st.row}>
      <Feather name="globe" size={18} color={colors.primary} />
      <Text style={st.label}>{t("common.language")}</Text>
      <View style={st.group}>
        {LANGUAGES.map(({ code, name }) => {
          const selected = i18n.language === code;
          return (
            <Pressable
              key={code}
              onPress={() => void setLanguage(code)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              style={[st.option, selected && st.optionSelected]}
            >
              <Text style={[st.optionText, selected && st.optionTextSelected]}>{name}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { flex: 1, color: colors.text, fontSize: 14, fontWeight: "600", fontFamily, lineHeight: lh(14) },
  group: { flexDirection: "row", padding: 3, borderRadius: radius.pill, backgroundColor: colors.bgDeep },
  option: { minHeight: 38, justifyContent: "center", paddingHorizontal: 12, borderRadius: radius.pill },
  optionSelected: { backgroundColor: colors.primary },
  optionText: { color: colors.textMuted, fontSize: 13, fontWeight: "600", fontFamily, lineHeight: lh(13) },
  optionTextSelected: { color: "#fff" },
});
