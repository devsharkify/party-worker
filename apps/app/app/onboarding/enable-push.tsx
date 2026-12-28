import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { SafeAreaView } from "react-native-safe-area-context";
import { Feather } from "@expo/vector-icons";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { PrimaryButton } from "../../src/components/ui";
import { markOnboarded } from "../../src/lib/onboarding";
import { colors, fontFamily, fontWeight, lh, radius, shadow } from "../../src/theme";
import { useAuth } from "../../src/auth/auth-context";

// "unavailable": permission given, but this device could not be registered.
type PermState = "idle" | "granted" | "denied" | "unavailable";

const UNAVAILABLE = {
  te: "ఈ పరికరంలో నోటిఫికేషన్లు సెటప్ కాలేదు. ప్రస్తుతానికి మీకు అలర్ట్‌లు రావు.",
  en: "Notifications could not be set up on this device. You will not get alerts for now.",
};

export default function EnablePush() {
  const { t, i18n } = useTranslation();
  const te = i18n.language === "te";
  const router = useRouter();
  const { api } = useAuth();
  const [permState, setPermState] = useState<PermState>("idle");
  const [busy, setBusy] = useState(false);

  async function onEnable() {
    setBusy(true);
    try {
      const { status } = await Notifications.requestPermissionsAsync();
      const result: PermState = status === "granted" ? "granted" : "denied";
      // There is no web push, so never claim alerts are on there.
      if (result === "granted" && Platform.OS === "web") {
        setPermState("unavailable");
        return;
      }

      // Register the Expo push token with the API before reporting success
      if (result === "granted") {
        try {
          const tokenData = await Notifications.getExpoPushTokenAsync({
            projectId:
              Constants.expoConfig?.extra?.eas?.projectId ?? "party-worker",
          });
          await api("/push/token", {
            method: "POST",
            body: JSON.stringify({ token: tokenData.data, platform: Platform.OS }),
          });
        } catch {
          // Does not block onboarding, but the worker is told the truth.
          setPermState("unavailable");
          return;
        }
      }
      setPermState(result);
    } finally {
      setBusy(false);
    }
  }

  async function onContinue() {
    await markOnboarded();
    router.replace("/(tabs)/feed");
  }

  return (
    <SafeAreaView style={st.safe}>
      <View style={st.wrap}>
        <View style={st.topSection}>
          <View style={st.iconRing}>
            <Feather name="bell" size={48} color={colors.primary} />
          </View>
          <Text style={st.titleMain}>{t(te ? "onboarding.enableNotifTitleTe" : "onboarding.enableNotifTitle")}</Text>
          <Text style={st.titleOther}>{t(te ? "onboarding.enableNotifTitle" : "onboarding.enableNotifTitleTe")}</Text>
          <Text style={st.body}>{t("onboarding.enableNotifBody")}</Text>
        </View>

        <View style={st.statusArea}>
          {permState === "granted" && (
            <View style={st.statusRow}>
              <Feather name="check" size={20} color={colors.success} />
              <Text style={st.statusTextGranted}>{t("onboarding.notifGranted")}</Text>
            </View>
          )}
          {(permState === "denied" || permState === "unavailable") && (
            <View style={[st.statusRow, st.statusRowDenied]}>
              <Text style={st.statusTextDenied}>
                {permState === "denied"
                  ? t("onboarding.notifDenied")
                  : i18n.language === "en"
                    ? UNAVAILABLE.en
                    : UNAVAILABLE.te}
              </Text>
            </View>
          )}
        </View>

        <View style={st.bottom}>
          {permState === "idle" && (
            <>
              <PrimaryButton
                title={t("onboarding.enableBtn")}
                onPress={onEnable}
                loading={busy}
              />
              <Pressable
                onPress={onContinue}
                disabled={busy}
                style={({ pressed }) => [st.skipBtn, pressed && { opacity: 0.7 }]}
              >
                <Text style={st.skipBtnText}>{t("onboarding.skipForNow")}</Text>
              </Pressable>
            </>
          )}
          {permState !== "idle" && (
            <PrimaryButton
              title={t("onboarding.continueBtn")}
              onPress={onContinue}
            />
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  wrap: {
    flex: 1,
    paddingHorizontal: 28,
    paddingTop: 40,
    paddingBottom: 32,
    justifyContent: "space-between",
    alignItems: "center",
    maxWidth: 480,
    width: "100%",
    alignSelf: "center",
  },
  topSection: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
  },
  iconRing: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: colors.goldSoft,
    borderWidth: 2,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
    ...shadow,
  },
  bell: {},
  titleMain: {
    fontSize: 26,
    fontWeight: fontWeight.heavy,
    color: colors.primary,
    textAlign: "center",
    fontFamily: fontFamily,
    lineHeight: lh(26),
  },
  titleOther: {
    fontSize: 16,
    fontWeight: fontWeight.semibold,
    color: colors.textMuted,
    textAlign: "center",
    marginTop: -6,
    fontFamily: fontFamily,
    lineHeight: lh(16),
  },
  body: {
    fontSize: 16,
    color: colors.text,
    textAlign: "center",
    lineHeight: 24,
    marginTop: 8,
    backgroundColor: colors.bgElevated,
    borderRadius: radius.lg,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    fontFamily: fontFamily,
  },
  statusArea: {
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.bgElevated,
    borderRadius: radius.md,
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderWidth: 1,
    borderColor: colors.green,
  },
  statusRowDenied: {
    borderColor: colors.border,
  },
  successIcon: {},
  statusTextGranted: {
    color: colors.success,
    fontWeight: fontWeight.bold,
    fontSize: 15,
    fontFamily: fontFamily,
    lineHeight: lh(15),
  },
  statusTextDenied: {
    color: colors.textMuted,
    fontSize: 14,
    textAlign: "center",
    fontFamily: fontFamily,
    lineHeight: lh(14),
  },
  bottom: {
    width: "100%",
    paddingTop: 16,
  },
  skipBtn: {
    marginTop: 14,
    alignSelf: "center",
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  skipBtnText: {
    color: colors.textMuted,
    fontSize: 15,
    fontWeight: "600",
    textAlign: "center",
    fontFamily: fontFamily,
    lineHeight: lh(15),
  },
});
