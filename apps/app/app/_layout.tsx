// Must be the very first import on native: registers gesture-handler before
// any component that uses it (sonner-native Toaster, reanimated). Missing this
// crashes a release APK to a blank white screen (web is a no-op, so web worked).
import "react-native-gesture-handler";
import "../src/i18n";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Stack, usePathname, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { StatusBar } from "expo-status-bar";
import { SafeAreaInsetsContext, SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { toast, Toaster } from "sonner-native";
import { AuthProvider, useAuth } from "../src/auth/auth-context";
import { checkOnboarded, markOnboarded } from "../src/lib/onboarding";
import { useOutbox } from "../src/lib/outbox";
import { OutboxBar } from "../src/components/OutboxBar";
import { LanguageSync } from "../src/components/LanguageSync";
import { ScreenHeader } from "../src/components/ScreenHeader";
import { colors, fontFamily, fontWeight, radius, shadow } from "../src/theme";
import { useHandleDeepLink } from "../src/lib/deeplink";
import { startDutyPings, stopDutyPings, type FieldMe } from "../src/lib/field";

/**
 * Root error boundary. A render/startup crash on native shows a blank white
 * screen in a release build (no red box). This catches it and renders the
 * actual error message instead, so the app is never silently blank.
 */
class RootErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <View style={{ flex: 1, backgroundColor: colors.primaryDark, alignItems: "center", justifyContent: "center", padding: 28 }}>
          <Text style={{ color: colors.gold, fontSize: 18, fontWeight: "700", fontFamily, marginBottom: 12, textAlign: "center" }}>
            Something went wrong
          </Text>
          <Text style={{ color: "#fff", fontSize: 13, fontFamily, textAlign: "center", opacity: 0.85 }}>
            {this.state.error.message}
          </Text>
        </View>
      );
    }
    return this.props.children;
  }
}

/**
 * Runs inside the navigator (so useRouter is valid) and inside AuthProvider.
 * Redirects to onboarding only for a genuinely new user.
 *
 * Onboarding status is SERVER-AUTHORITATIVE: if the user's profile already has
 * constituency + area (set during setup-profile), they've onboarded — even on a
 * fresh install or a new device where the local flag is missing. The local flag
 * is only a fast-path cache. This is why a returning user is never asked for
 * their details (name/constituency/DOB) a second time.
 */
/** Pages that are navy or black at the top need light clock and battery icons. */
const DARK_TOP = /^\/(login|onboarding\/welcome|reels\/.*)$/;

function BarStyle() {
  return <StatusBar style={DARK_TOP.test(usePathname()) ? "light" : "dark"} />;
}

/** While the waiting-work bar sits at the bottom edge, pages above it need no bottom gap. */
function AboveOutbox({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { waiting, refused } = useOutbox();
  const barShown = waiting.length + refused.length > 0;
  return (
    <SafeAreaInsetsContext.Provider value={barShown ? { ...insets, bottom: 0 } : insets}>
      <View style={{ flex: 1 }}>{children}</View>
    </SafeAreaInsetsContext.Provider>
  );
}

const PUBLIC_PATH = /^\/(login|join\/.*|accept-invite\/.*)?$/;

const LEADER_PATH = /^\/(leader-dashboard|booth-health|compose-announcement|event-attendance\/.*|event\/new|field-team|inactive-members|invite|review-submissions|panna\/(assign|coverage))$/;

function OnboardingGuard() {
  const isTelugu = useTranslation().i18n.language !== "en";
  const { user, loading, restoreFailed } = useAuth();
  const router = useRouter();
  const redirectedRef = useRef(false);
  const hadUserRef = useRef(false);
  const pathname = usePathname();

  // An inner page opened while signed out (a saved link, an expired session).
  useEffect(() => {
    if (!loading && !user && !restoreFailed && !PUBLIC_PATH.test(pathname)) router.replace("/login");
  }, [loading, user, restoreFailed, pathname, router]);

  // A saved or forwarded link to a page that only leaders can use.
  useEffect(() => {
    if (!user || user.isLeader || !LEADER_PATH.test(pathname)) return;
    toast.info(isTelugu ? "ఈ పేజీ నాయకులకు మాత్రమే." : "This page is for leaders only.");
    router.replace("/feed");
  }, [user, pathname, router, isTelugu]);

  // Signed out (logout or expired session) from any screen: go to login.
  useEffect(() => {
    if (user) {
      hadUserRef.current = true;
    } else if (hadUserRef.current) {
      hadUserRef.current = false;
      redirectedRef.current = false;
      router.replace("/login");
    }
  }, [user, router]);

  useEffect(() => {
    if (loading || !user || redirectedRef.current) return;
    void (async () => {
      if (redirectedRef.current) return;
      const profileComplete = Boolean(user.constituency && user.area);
      const flag = await checkOnboarded();
      if (profileComplete || flag) {
        // Returning user — make the local cache consistent and never redirect.
        if (profileComplete && !flag) await markOnboarded();
        return;
      }
      // Genuinely new user — collect details once.
      redirectedRef.current = true;
      router.replace("/onboarding/welcome");
    })();
  }, [user, loading, router]);

  return null;
}

/**
 * Soft modal prompting new workers to add a profile photo.
 * Only fires on native, only when photoUrl is absent, only once per session,
 * and only after onboarding is complete (so it doesn't compete with that flow).
 */
function PhotoGateModal() {
  const { user, api, refreshUser } = useAuth();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const shownRef = useRef(false);

  useEffect(() => {
    if (Platform.OS === "web") return;
    if (!user || user.photoUrl || shownRef.current) return;
    void (async () => {
      const onboarded = await checkOnboarded();
      if (!onboarded || shownRef.current) return;
      shownRef.current = true;
      setVisible(true);
    })();
  }, [user]);

  async function upload() {
    if (busy) return;
    try {
      const ImagePicker = await import("expo-image-picker");
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        toast.error("Allow photo access in your phone settings.");
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"] as any,
        allowsEditing: true,
        aspect: [1, 1] as [number, number],
        quality: 0.9,
      });
      const asset = res.assets?.[0];
      if (res.canceled || !asset) return;
      setBusy(true);
      const { manipulateAsync, SaveFormat } = await import("expo-image-manipulator");
      const out = await manipulateAsync(asset.uri, [{ resize: { width: 512 } }], {
        compress: 0.88,
        format: SaveFormat.JPEG,
        base64: true,
      });
      await api("/users/me/photo", {
        method: "POST",
        body: JSON.stringify({ dataUrl: `data:image/jpeg;base64,${out.base64}` }),
      });
      await refreshUser();
      setVisible(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={() => setVisible(false)}>
      <View style={pg.backdrop}>
        <View style={pg.card}>
          <Text style={pg.emoji}>📸</Text>
          <Text style={pg.title}>Add your photo</Text>
          <Text style={pg.body}>
            Workers with a profile photo are recognised faster by voters and leaders. It only takes a moment.
          </Text>
          <Pressable
            style={({ pressed }) => [pg.btn, pressed && { opacity: 0.82 }, busy && { opacity: 0.6 }]}
            onPress={upload}
            disabled={busy}
          >
            {busy
              ? <ActivityIndicator color="#fff" />
              : <Text style={pg.btnText}>Upload Photo</Text>}
          </Pressable>
          <Pressable onPress={() => setVisible(false)} style={pg.skip}>
            <Text style={pg.skipText}>Skip for now</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const pg = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: radius.xl,
    padding: 28,
    width: "100%",
    maxWidth: 380,
    alignItems: "center",
    ...shadow,
  },
  emoji: { fontSize: 48, marginBottom: 16 },
  title: {
    fontSize: 22,
    fontWeight: fontWeight.bold,
    color: colors.text,
    fontFamily,
    marginBottom: 10,
    textAlign: "center",
  },
  body: {
    fontSize: 15,
    color: colors.textMuted,
    fontFamily,
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 24,
  },
  btn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    height: 52,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  btnText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: fontWeight.bold,
    fontFamily,
  },
  skip: { paddingVertical: 8 },
  skipText: {
    color: colors.textMuted,
    fontSize: 14,
    fontFamily,
  },
});

/** Covers the app while the saved session cannot be checked (offline). */
function RestoreRetry() {
  const { restoreFailed, retryRestore } = useAuth();
  const { t, i18n } = useTranslation();
  if (!restoreFailed) return null;
  const message =
    i18n.language === "en"
      ? "Can't reach the server. Check your internet connection."
      : "సర్వర్‌ను చేరలేకపోతున్నాం. మీ ఇంటర్నెట్ కనెక్షన్ చూడండి.";
  return (
    <View style={[StyleSheet.absoluteFill, rr.wrap]}>
      <Text style={rr.message}>{message}</Text>
      <Pressable style={({ pressed }) => [pg.btn, rr.btn, pressed && { opacity: 0.82 }]} onPress={retryRestore}>
        <Text style={pg.btnText}>{t("common.retry")}</Text>
      </Pressable>
    </View>
  );
}

const rr = StyleSheet.create({
  wrap: { backgroundColor: colors.bg, alignItems: "center", justifyContent: "center", padding: 28 },
  message: { fontSize: 16, color: colors.text, fontFamily, textAlign: "center", lineHeight: 24, marginBottom: 20 },
  btn: { maxWidth: 280 },
});

/** Resume field-duty location pings after an app restart; stop on sign-out. */
function FieldDutyResume() {
  const { user, api } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    if (!userId) {
      stopDutyPings();
      return;
    }
    let cancelled = false;
    api<FieldMe>("/field/me")
      .then((me) => {
        if (!cancelled && me.onDuty) startDutyPings(api, true);
      })
      .catch(() => {
        // The duty card retries when it is next opened.
      });
    return () => {
      cancelled = true;
    };
  }, [userId, api]);

  return null;
}

/** Inner component rendered inside the navigator so useRouter() is available. */
function AppNavigator() {
  useHandleDeepLink();
  return (
    <>
      <OnboardingGuard />
      <PhotoGateModal />
      <FieldDutyResume />
      <AboveOutbox>
        <Stack
          screenOptions={{
            headerShown: false,
            // Pages that ask for a header all get the same one.
            header: ({ options }) => <ScreenHeader title={options.title ?? ""} />,
            contentStyle: { backgroundColor: colors.bg },
          }}
        />
      </AboveOutbox>
      <OutboxBar />
      <LanguageSync />
      <RestoreRetry />
    </>
  );
}

export default function RootLayout() {
  useEffect(() => {
    if (Platform.OS === "web") {
      import("../src/lib/offline").then((m) => m.registerServiceWorker());
    }
  }, []);

  return (
    <RootErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <AuthProvider>
            <BarStyle />
            <AppNavigator />
            <Toaster />
          </AuthProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </RootErrorBoundary>
  );
}
