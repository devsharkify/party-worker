import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, fontFamily, HEADER_TOP_GAP, lh } from "../theme";

/** Header of every inner page: back button, title, optional action. */
export function ScreenHeader({ title, right, onBack }: { title: string; right?: ReactNode; onBack?: () => void }) {
  const router = useRouter();
  const { top } = useSafeAreaInsets();

  function back() {
    if (onBack) onBack();
    else if (router.canGoBack()) router.back();
    // Opened from a link or notification: there is no page behind this one.
    else router.replace("/feed");
  }

  return (
    <View style={[st.bar, { paddingTop: top + HEADER_TOP_GAP }]}>
      <Pressable
        onPress={back}
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={8}
        style={({ pressed }) => [st.back, pressed && { backgroundColor: colors.bgDeep }]}
      >
        <Feather name="arrow-left" size={20} color={colors.text} />
      </Pressable>
      <Text style={st.title} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      {right}
    </View>
  );
}

const st = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: colors.bg,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: { flex: 1, fontSize: 22, fontWeight: "700", color: colors.text, fontFamily, lineHeight: 38 },
});
