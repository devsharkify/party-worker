import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../src/auth/auth-context";
import { setLanguage } from "../src/i18n";
import { PrimaryButton } from "../src/components/ui";
import { TRSLogo } from "../src/components/TRSLogo";
import { colors, fontFamily, lh, radius, shadowLg } from "../src/theme";

export default function Login() {
  const { t, i18n } = useTranslation();
  const { requestOtp, login } = useAuth();
  const router = useRouter();
  const { top } = useSafeAreaInsets();

  const COUNTRY_CODE = "+91";
  const [digits, setDigits] = useState("");
  const phone = `${COUNTRY_CODE}${digits}`;
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [devHint, setDevHint] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  async function onSend() {
    setError(undefined);
    setBusy(true);
    try {
      const r = await requestOtp(phone);
      setDevHint(r.devHint);
      setStep("otp");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onVerify() {
    setError(undefined);
    setBusy(true);
    try {
      await login(phone, code);
      router.replace("/feed");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={{ flex: 1, backgroundColor: colors.bg }}
    >
      <ScrollView contentContainerStyle={st.page} keyboardShouldPersistTaps="handled" bounces={false}>
        <LinearGradient colors={[colors.primary, colors.primaryDark]} style={[st.hero, { paddingTop: top + 16 }]}>
        <View style={st.langRow}>
          {(["en", "te"] as const).map((l) => (
            <Pressable
              key={l}
              onPress={() => setLanguage(l)}
              style={[st.lang, i18n.language === l && st.langActive]}
            >
              <Text style={[st.langText, i18n.language === l && st.langTextActive]}>
                {l === "te" ? "తెలుగు" : "English"}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={st.logo}>
          <TRSLogo size={92} showBanner borderRadius={12} />
        </View>
        <Text style={st.title}>{t("common.appName")}</Text>
        <Text style={st.subtitle}>{t("auth.loginSubtitle")}</Text>
        </LinearGradient>

        <View style={st.card}>
          {step === "phone" ? (
            <>
              <Text style={st.label}>{t("auth.phoneLabel")}</Text>
              <View style={st.phoneRow}>
                <View style={st.countryCode}>
                  <Text style={st.countryCodeText}>+91</Text>
                </View>
                <TextInput
                  value={digits}
                  onChangeText={(v) => setDigits(v.replace(/\D/g, "").slice(0, 10))}
                  keyboardType="number-pad"
                  placeholder={t("auth.phonePlaceholder")}
                  placeholderTextColor={colors.textMuted}
                  style={[st.input, st.phoneInput]}
                  maxLength={10}
                  autoFocus
                />
              </View>
              <PrimaryButton
                title={t("auth.sendOtp")}
                onPress={onSend}
                loading={busy}
                disabled={digits.length < 10}
              />
            </>
          ) : (
            <>
              <Text style={st.label}>{t("auth.otpLabel")}</Text>
              <TextInput
                value={code}
                onChangeText={setCode}
                keyboardType="number-pad"
                placeholder={t("auth.otpPlaceholder")}
                placeholderTextColor={colors.textMuted}
                style={st.input}
                maxLength={6}
                autoFocus
              />
              {devHint ? <Text style={st.hint}>{t("auth.devHint", { code: devHint })}</Text> : null}
              <PrimaryButton
                title={t("auth.verify")}
                onPress={onVerify}
                loading={busy}
                disabled={code.length < 4}
              />
              <Pressable onPress={() => setStep("phone")} style={({ pressed }) => [{ marginTop: 12 }, pressed && { opacity: 0.75 }]}>
                <Text style={st.back}>{t("common.back")}</Text>
              </Pressable>
              <Text style={st.otpSent}>{t("auth.otpSentTo", { phone })}</Text>
            </>
          )}
          {error ? <Text style={st.error}>{error}</Text> : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  page: { flexGrow: 1, backgroundColor: colors.bg },
  hero: {
    alignItems: "center",
    paddingHorizontal: 24,
    paddingBottom: 72,
    borderBottomLeftRadius: 36,
    borderBottomRightRadius: 36,
  },
  langRow: {
    alignSelf: "flex-end",
    flexDirection: "row",
    padding: 4,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  lang: { height: 36, justifyContent: "center", paddingHorizontal: 16, borderRadius: 18 },
  langActive: { backgroundColor: "#fff" },
  langText: { color: "#fff", fontWeight: "600", fontSize: 14, fontFamily, lineHeight: lh(14) },
  langTextActive: { color: colors.primary },
  logo: { marginTop: 28, marginBottom: 18 },
  title: { fontSize: 32, fontWeight: "700", color: "#fff", textAlign: "center", fontFamily, lineHeight: lh(32) },
  subtitle: { fontSize: 16, color: colors.textMutedOnDark, textAlign: "center", fontFamily, lineHeight: lh(16) },
  // Rises over the navy so the form is the clear next step.
  card: {
    alignSelf: "center",
    width: "90%",
    maxWidth: 440,
    marginTop: -44,
    marginBottom: 32,
    backgroundColor: colors.card,
    borderRadius: radius.xl,
    padding: 22,
    ...shadowLg,
  },
  label: { fontSize: 14, fontWeight: "700", color: colors.text, marginBottom: 8, fontFamily, lineHeight: lh(14) },
  phoneRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 16,
  },
  countryCode: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    height: 56,
    justifyContent: "center",
    backgroundColor: colors.cardMuted,
  },
  countryCodeText: {
    fontSize: 18,
    fontWeight: "700",
    color: colors.text,
    fontFamily,
    lineHeight: lh(18),
  },
  phoneInput: {
    flex: 1,
    minWidth: 0, // browsers give inputs a fixed minimum that overflows small screens
    marginBottom: 0,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    height: 56,
    fontSize: 18,
    color: colors.text,
    marginBottom: 16,
    backgroundColor: "#fff",
    fontFamily,
  },
  hint: { color: colors.textMuted, fontSize: 13, marginBottom: 12, fontFamily, lineHeight: lh(13) },
  back: { color: colors.textMuted, textAlign: "center", fontWeight: "600", fontSize: 14, fontFamily, lineHeight: lh(14) },
  otpSent: { color: colors.textMuted, fontSize: 13, textAlign: "center", marginTop: 14, fontFamily, lineHeight: lh(13) },
  error: { color: colors.danger, marginTop: 14, textAlign: "center", fontWeight: "600", fontSize: 14, fontFamily, lineHeight: lh(14) },
});
