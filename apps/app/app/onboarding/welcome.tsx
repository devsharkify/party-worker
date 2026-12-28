import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { TRSLogo } from "../../src/components/TRSLogo";
import { colors, fontFamily, lh, radius } from "../../src/theme";

export default function Welcome() {
  const { t } = useTranslation();
  const router = useRouter();

  return (
    <LinearGradient colors={[colors.primary, colors.primaryDark]} style={{ flex: 1 }}>
    <SafeAreaView style={st.safe}>
      <View style={st.wrap}>
        <View style={st.logoSection}>
          <View style={st.logoWrap}>
            <TRSLogo size={120} showBanner borderRadius={10} />
          </View>
          <Text style={st.appName}>myTRS</Text>
        </View>

        <View style={st.bottom}>
          <Pressable
            onPress={() => router.push("./setup-profile")}
            accessibilityRole="button"
            style={({ pressed }) => [st.start, pressed && { opacity: 0.88 }]}
          >
            <Text style={st.startText}>{t("onboarding.getStarted")}</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
    </LinearGradient>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1 },
  wrap: {
    flex: 1,
    paddingHorizontal: 28,
    paddingTop: 40,
    paddingBottom: 32,
    justifyContent: "space-between",
    alignItems: "center",
  },
  logoSection: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  logoWrap: {
    alignSelf: "center",
    marginBottom: 8,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 8,
  },
  appName: { fontSize: 38, fontWeight: "700", color: colors.textOnDark, fontFamily, lineHeight: lh(38) },
  start: { height: 56, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: colors.gold },
  startText: { fontSize: 18, fontWeight: "700", color: colors.primaryDark, fontFamily, lineHeight: lh(18) },
  bottom: {
    width: "100%",
    paddingTop: 16,
  },
});
