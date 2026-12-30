import { useTabBarSpace } from "../../src/components/GlassTabBar";
import { useEffect, useRef, useState } from "react";
import { TIER_LABELS, TIER_THRESHOLDS } from "@pw/shared";
import {
  AppState,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  Dimensions,
} from "react-native";
import { useRouter } from "expo-router";
import { toast } from "sonner-native";
import { useTranslation } from "react-i18next";
import type { ConsentState, MembershipCard, OrgMemberRow, ScoreSummary, SocialAccountInfo } from "@pw/shared";
import { ConsentPurpose } from "@pw/shared";
import { useAuth } from "../../src/auth/auth-context";
import { useApi } from "../../src/hooks";
import { API_URL } from "../../src/config";
import { openRazorpayCheckout, type RazorpaySignature } from "../../src/lib/razorpay";
import { setLanguage } from "../../src/i18n";
import { PrimaryButton } from "../../src/components/ui";
import { SkeletonBlock } from "../../src/components/Skeleton";
import { QrPayload } from "../../src/components/QrPayload";
import { Feather } from "@expo/vector-icons";
import { RemoteImage } from "../../src/components/RemoteImage";
import { WorkerBanner } from "../../src/components/WorkerBanner";
import { colors, fontFamily, lh, radius, shadow, tierColorOnDark } from "../../src/theme";

type FeatherName = React.ComponentProps<typeof Feather>["name"];
const PLATFORM_ICON: Record<string, FeatherName> = {
  whatsapp: "message-circle",
  instagram: "instagram",
  facebook: "users",
  youtube: "play",
  x: "twitter",
  other: "link",
};

interface ReachByPlatform {
  platform: string;
  count: number;
}

interface MyAnalytics {
  totalShares: number;
  totalReach: number;
  totalPoints: number;
  bestCreative: { title: string; reach: number } | null;
  reachByPlatform: ReachByPlatform[];
}

// Approximate points thresholds per tier (for progress bar)
const SCREEN_W = Dimensions.get("window").width;

const L = {
  scanHint: { te: "ధృవీకరణ కోసం స్కాన్ చేయండి", en: "Scan to verify membership" },
  social: { te: "సోషల్ ఖాతాలు", en: "Social accounts" },
};

/** Same Telugu-first catalog keys as the onboarding consent screen (DPDP). */
const CONSENT_KEY: Record<ConsentPurpose, string> = {
  data_processing: "consent.dataProcessing",
  social_linking: "consent.socialLinking",
  content_resharing: "consent.contentResharing",
  location: "consent.location",
};

function toMsg(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message) return e.message;
  if (typeof e === "string" && e) return e;
  return fallback;
}

export default function Profile() {
  const tabSpace = useTabBarSpace();
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const router = useRouter();
  const { logout, api, refreshUser, user } = useAuth();
  const card = useApi<MembershipCard>("/users/me/card");
  const summary = useApi<ScoreSummary>("/scoring/summary");
  const social = useApi<SocialAccountInfo[]>("/social");
  const reach = useApi<MyAnalytics>("/me/analytics");
  const consents = useApi<ConsentState[]>("/me/consents");
  const recruits = useApi<OrgMemberRow[]>("/me/recruits");
  const badges = useApi<{ key: string; label: string; earned: boolean }[]>("/scoring/badges");
  const [busy, setBusy] = useState<string | undefined>();
  const [consentBusy, setConsentBusy] = useState<ConsentPurpose | undefined>();
  const [pendingChannels, setPendingChannels] = useState<{ id: string; handle: string | null; name: string | null }[]>([]);

  async function toggleConsent(purpose: ConsentPurpose, granted: boolean) {
    setConsentBusy(purpose);
    try {
      await api("/me/consents", {
        method: "POST",
        body: JSON.stringify({ purpose, granted }),
      });
      await consents.reload();
    } catch {
      toast.error("Failed to update consent. Please try again.");
    } finally {
      setConsentBusy(undefined);
    }
  }

  // Edit profile modal state
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDesignation, setEditDesignation] = useState("");
  const [editLang, setEditLang] = useState<"te" | "en">("te");
  const [editError, setEditError] = useState<string | undefined>();

  function openEditModal() {
    const u = card.data;
    setEditName(u?.name ?? "");
    setEditDesignation(u?.designation ?? "");
    setEditLang((lang as "te" | "en") ?? "en");
    setEditError(undefined);
    setEditOpen(true);
  }

  async function saveProfile() {
    if (!editName.trim()) {
      setEditError("Name is required.");
      return;
    }
    setBusy("edit");
    try {
      await api("/users/me", {
        method: "PATCH",
        body: JSON.stringify({
          name: editName.trim(),
          preferredLanguage: editLang,
        }),
      });
      await setLanguage(editLang);
      await refreshUser();
      await card.reload();
      setEditOpen(false);
      toast.success("Profile updated");
    } catch (e: unknown) {
      setEditError(toMsg(e, "Failed to save."));
    } finally {
      setBusy(undefined);
    }
  }

  // Photo upload — picker → downscale to 512px → POST /users/me/photo.
  // Web uses a file input + canvas; native uses expo-image-picker + manipulator.
  const [photoBusy, setPhotoBusy] = useState(false);
  const [postizPending, setPostizPending] = useState(false);
  const [ytPostizPending, setYtPostizPending] = useState(false);
  const [ytPendingChannels, setYtPendingChannels] = useState<{ id: string; handle: string | null; name: string | null }[]>([]);
  const LP = {
    updated: { te: "ఫోటో అప్‌డేట్ అయింది", en: "Photo updated" },
    failed: { te: "ఫోటో అప్‌లోడ్ విఫలమైంది", en: "Photo upload failed" },
    unreadable: { te: "ఆ ఫోటో చదవలేకపోయాం", en: "Could not read that image" },
  } as const;
  const lp = (k: keyof typeof LP) => LP[k][lang as "te" | "en"] ?? LP[k].en;

  async function pickAndUploadPhotoNative() {
    if (photoBusy) return;
    try {
      const ImagePicker = await import("expo-image-picker");
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9,
      });
      const asset = res.assets?.[0];
      if (res.canceled || !asset) return;
      setPhotoBusy(true);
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
      await card.reload();
      toast.success(lp("updated"));
    } catch (e) {
      toast.error((e as Error).message ?? lp("failed"));
    } finally {
      setPhotoBusy(false);
    }
  }

  function pickAndUploadPhoto() {
    if (photoBusy) return;
    if (Platform.OS !== "web") {
      void pickAndUploadPhotoNative();
      return;
    }
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      setPhotoBusy(true);
      const img = new window.Image();
      const url = URL.createObjectURL(file);
      img.onload = async () => {
        try {
          const max = 512;
          const ratio = Math.min(1, max / Math.max(img.width, img.height));
          const w = Math.round(img.width * ratio);
          const h = Math.round(img.height * ratio);
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
          await api("/users/me/photo", {
            method: "POST",
            body: JSON.stringify({ dataUrl }),
          });
          await refreshUser();
          await card.reload();
          toast.success(lp("updated"));
        } catch (e) {
          toast.error((e as Error).message ?? lp("failed"));
        } finally {
          URL.revokeObjectURL(url);
          setPhotoBusy(false);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        setPhotoBusy(false);
        toast.error(lp("unreadable"));
      };
      img.src = url;
    };
    input.click();
  }

  const ig = social.data?.find((s) => s.platform === "instagram");



  async function connectIg() {
    setBusy("ig");
    try {
      const result = await api<{ authorizeUrl?: string; mode?: string }>(
        "/social/instagram/connect",
        { method: "POST", body: JSON.stringify({ type: "creator" }) },
      );
      if (result?.authorizeUrl) {
        await Linking.openURL(result.authorizeUrl);
        setPostizPending(true);
        return;
      }
      await api("/social/instagram/sync", { method: "POST" });
      await Promise.all([social.reload(), summary.reload(), refreshUser()]);
    } catch (e: unknown) {
      toast.error(toMsg(e, "Could not start Instagram connection. Try again."));
    } finally {
      setBusy(undefined);
    }
  }

  async function confirmChannel(integrationId: string) {
    setBusy("ig-finalize");
    try {
      await api("/social/postiz/finalize", { method: "POST", body: JSON.stringify({ integrationId }) });
      setPostizPending(false);
      setPendingChannels([]);
      await Promise.all([social.reload(), summary.reload(), refreshUser()]);
      toast.success("Instagram connected!");
    } catch (e: unknown) {
      toast.error(toMsg(e, "Could not connect that channel. Try again."));
    } finally {
      setBusy(undefined);
    }
  }

  // When the app returns to foreground after OAuth, fetch which channels appeared.
  // The worker always confirms: another worker's channel can appear at the same moment.
  // If none appeared: show the manual button.
  async function fetchIgChannels() {
    setBusy("ig-channels");
    try {
      const channels = await api<{ id: string; handle: string | null; name: string | null }[]>(
        "/social/postiz/pending-channels",
      );
      setPendingChannels(channels);
    } catch {
      // Network error — leave postizPending=true so worker can tap "Complete Setup" manually.
    } finally {
      if (busy === "ig-channels") setBusy(undefined);
    }
  }

  const postizPendingRef = useRef(postizPending);
  postizPendingRef.current = postizPending;
  const ytPostizPendingRef = useRef(ytPostizPending);
  ytPostizPendingRef.current = ytPostizPending;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active" || busyRef.current) return;
      if (postizPendingRef.current) void fetchIgChannels();
      if (ytPostizPendingRef.current) void fetchYtChannels();
    });
    return () => sub.remove();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function disconnectIg() {
    if (!ig) return;
    setBusy("ig-disconnect");
    try {
      // socialAccountId is required by the API (disconnectSchema); without it the
      // request 400s and disconnect silently fails. Mirror disconnectYt below.
      await api("/social/instagram/disconnect", { method: "POST", body: JSON.stringify({ socialAccountId: ig.id }) });
      await Promise.all([social.reload(), summary.reload(), refreshUser()]);
    } catch (e: unknown) {
      toast.error(toMsg(e, "Failed to disconnect Instagram."));
    } finally {
      setBusy(undefined);
    }
  }

  const yt = social.data?.find((s) => s.platform === "youtube");

  async function connectYt() {
    setBusy("yt");
    try {
      const result = await api<{ authorizeUrl?: string; mode?: string }>(
        "/social/youtube/connect",
        { method: "POST" },
      );
      if (result?.authorizeUrl) {
        await Linking.openURL(result.authorizeUrl);
        setYtPostizPending(true);
      }
    } catch (e: unknown) {
      toast.error(toMsg(e, "Could not start YouTube connection. Try again."));
    } finally {
      setBusy(undefined);
    }
  }

  async function confirmYtChannel(integrationId: string) {
    setBusy("yt-finalize");
    try {
      await api("/social/youtube/finalize", { method: "POST", body: JSON.stringify({ integrationId }) });
      setYtPostizPending(false);
      setYtPendingChannels([]);
      await Promise.all([social.reload(), summary.reload(), refreshUser()]);
      toast.success("YouTube connected!");
    } catch (e: unknown) {
      toast.error(toMsg(e, "Could not connect that channel. Try again."));
    } finally {
      setBusy(undefined);
    }
  }

  async function fetchYtChannels() {
    setBusy("yt-channels");
    try {
      const channels = await api<{ id: string; handle: string | null; name: string | null }[]>(
        "/social/youtube/pending-channels",
      );
      setYtPendingChannels(channels);
    } catch {
      // leave ytPostizPending=true so worker can tap manually
    } finally {
      if (busy === "yt-channels") setBusy(undefined);
    }
  }

  async function disconnectYt() {
    if (!yt) return;
    setBusy("yt-disconnect");
    try {
      await api("/social/youtube/disconnect", { method: "POST", body: JSON.stringify({ socialAccountId: yt.id }) });
      await Promise.all([social.reload(), summary.reload(), refreshUser()]);
    } catch (e: unknown) {
      toast.error(toMsg(e, "Failed to disconnect YouTube."));
    } finally {
      setBusy(undefined);
    }
  }

  async function payMembership() {
    setBusy("pay");
    try {
      const order = await api<{
        orderId: string;
        amountInr: number;
        status: string;
        provider: "mock" | "razorpay";
        keyId: string | null;
      }>("/payments/membership/start", { method: "POST", body: JSON.stringify({}) });

      let signature: RazorpaySignature | undefined;
      if (order.provider === "razorpay") {
        if (Platform.OS !== "web") {
          toast.info(
            lang === "te"
              ? "సభ్యత్వ చెల్లింపు వెబ్‌సైట్‌లో చేయవచ్చు."
              : "Membership payment is available on the website.",
          );
          return;
        }
        if (!order.keyId) throw new Error("Payments are not configured.");
        const paid = await openRazorpayCheckout(order.keyId, order.orderId);
        if (!paid) return; // closed without paying
        signature = paid;
      }

      const result = await api<{ success: boolean }>("/payments/membership/verify", {
        method: "POST",
        body: JSON.stringify({ orderId: order.orderId, ...(signature ? { signature } : {}) }),
      });
      if (!result.success) {
        throw new Error(
          lang === "te" ? "చెల్లింపు ధృవీకరణ విఫలమైంది." : "Payment could not be verified.",
        );
      }
      await Promise.all([card.reload(), refreshUser()]);
    } catch (e: unknown) {
      toast.error(toMsg(e, "Payment failed. Please try again."));
    } finally {
      setBusy(undefined);
    }
  }

  const c = card.data;
  const sum = summary.data;
  const accent = c ? tierColorOnDark[c.tier] ?? colors.gold : colors.gold;
  const anyRefreshing = card.refreshing || summary.refreshing || social.refreshing;

  function refreshAll() {
    void Promise.all([card.refresh(), summary.refresh(), social.refresh(), reach.refresh(), consents.refresh(), recruits.refresh()]);
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, paddingBottom: tabSpace }}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={anyRefreshing}
          onRefresh={refreshAll}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
    >
      {/* ===== Membership card ===== */}
      {c ? (
        <View style={[st.memCard, shadow]}>
          {/* Party name and tier */}
          <View style={st.cardTopBar}>
            <View style={st.cardTopLeft}>
              <Text style={st.cardBrand}>myTRS</Text>
              <Text style={st.cardBrandSub}>Telangana Rakshana Sena</Text>
            </View>
            <View style={[st.tierBadge, { backgroundColor: accent }]}>
              <Text style={st.tierBadgeText}>
                {lang === "te" ? c.tierLabel.te : c.tierLabel.en}
              </Text>
            </View>
          </View>

          {/* Member info */}
          <View style={st.memTop}>
            <View style={[st.photoRing, { borderColor: accent }]}>
              <RemoteImage uri={c.photoUrl} width={68} height={68} radius={34} placeholderColor={colors.primarySoft} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={st.memName} numberOfLines={1}>
                {c.name}
              </Text>
              {c.designation ? (
                <Text style={st.memSub} numberOfLines={1}>
                  {c.designation}
                </Text>
              ) : null}
              {(user?.constituency || user?.area || c.boothName) ? (
                <View style={st.boothRow}>
                  <Feather name="map-pin" size={12} color={colors.textMutedOnDark} />
                  <Text style={st.memSub} numberOfLines={1}>
                    {user?.area
                      ? `${user.area}${user.constituency ? ` · ${user.constituency}` : ""}`
                      : c.boothName}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* QR section */}
          <View style={st.qrSection}>
            <View style={st.qrBox}>
              <QrPayload value={c.qrPayload} size={120} color={colors.primaryDark} />
            </View>
            <View style={st.qrMeta}>
              <Text style={st.scanHint}>{L.scanHint[lang as "te" | "en"] ?? L.scanHint.en}</Text>
              <View
                style={[
                  st.statusChip,
                  { backgroundColor: c.membershipActive ? "rgba(255,179,0,0.18)" : "rgba(239,68,68,0.14)" },
                ]}
              >
                <Text
                  style={[
                    st.statusText,
                    { color: c.membershipActive ? colors.gold : "#FCA5A5" },
                  ]}
                >
                  {c.membershipActive ? "● " + t("membership.paid") : "○ " + t("membership.fee")}
                </Text>
              </View>
              <Text style={st.memberId} numberOfLines={1}>
                ID: {c.userId?.slice(0, 12) ?? "—"}
              </Text>
            </View>
          </View>

          {/* Tier progress bar */}
          {sum ? <TierProgressBar sum={sum} accent={accent} /> : null}
        </View>
      ) : card.error ? (
        <View style={[st.memCard, shadow, { alignItems: "center", paddingVertical: 28 }]}>
          <Text style={st.cardErr}>{card.error}</Text>
          <Pressable onPress={card.reload} style={({ pressed }) => [st.smallRetry, pressed && { opacity: 0.75 }]}>
            <Text style={st.smallRetryText}>↻ {t("common.retry")}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={[st.memCard, { padding: 18 }]}>
          <SkeletonBlock width={140} height={18} dark />
          <View style={{ flexDirection: "row", gap: 12, marginTop: 16, alignItems: "center" }}>
            <SkeletonBlock width={68} height={68} rounded={34} dark />
            <View style={{ flex: 1 }}>
              <SkeletonBlock width="60%" height={18} dark />
              <SkeletonBlock width="40%" height={12} dark style={{ marginTop: 8 }} />
            </View>
          </View>
          <SkeletonBlock width={120} height={120} dark style={{ marginTop: 16 }} />
        </View>
      )}

      {/* ===== Edit profile button ===== */}
      <Pressable onPress={openEditModal} style={({ pressed }) => [st.editProfileBtn, pressed && { opacity: 0.75 }]}>
        <Feather name="edit-2" size={14} color={colors.primary} />
        <Text style={st.editProfileBtnText}>{lang === "te" ? "ప్రొఫైల్ సవరించండి" : "Edit Profile"}</Text>
      </Pressable>

      {/* ===== Leader Dashboard entry (leaders only) ===== */}
      {user?.isLeader && (
        <Pressable
          onPress={() => router.push("/leader-dashboard")}
          style={({ pressed }) => [st.leaderEntry, pressed && { opacity: 0.82 }]}
        >
          <View style={st.leaderEntryLeft}>
            <View style={st.leaderEntryIcon}>
              <Feather name="bar-chart-2" size={16} color={colors.gold} />
            </View>
            <View>
              <Text style={st.leaderEntryTitle}>{lang === "te" ? "నాయకుల డాష్‌బోర్డ్" : "Leader Dashboard"}</Text>
              <Text style={st.leaderEntrySub}>{lang === "te" ? "టీమ్ పనితీరు, టాప్ కార్యకర్తలు" : "Team stats, top performers & activity"}</Text>
            </View>
          </View>
          <Feather name="chevron-right" size={18} color={colors.textMuted} />
        </Pressable>
      )}

      {/* ===== My Campaign Banner ===== */}
      {c && user && (
        <View style={st.bannerSection}>
          <View style={st.bannerSectionHeader}>
            <Feather name="instagram" size={15} color={colors.primary} />
            <Text style={st.bannerSectionTitle}>{lang === "te" ? "నా ప్రచార బ్యానర్" : "My Campaign Banner"}</Text>
            <Text style={st.bannerSectionSub}>{lang === "te" ? "షేర్ చేసినప్పుడు కనిపిస్తుంది" : "Shown when you share"}</Text>
          </View>
          <View style={st.bannerPreviewRow}>
            {/* Scaled-down strip banner preview (1080×140) */}
            <View style={st.bannerPreviewWrap}>
              <WorkerBanner
                user={{
                  id: c.userId,
                  name: c.name,
                  designation: c.designation,
                  photoUrl: c.photoUrl,
                  tier: c.tier,
                  area: user?.area,
                  boothName: c.boothName,
                  orgUnitName: user.orgUnitName,
                  weeklyLeaguePoints: sum?.weeklyLeaguePoints,
                  lifetimeReputation: sum?.lifetimeReputation,
                }}
                width={Math.min(300, SCREEN_W - 72)}
              />
            </View>
            <View style={st.bannerInfoCol}>
              <Text style={st.bannerInfoTitle}>1080 × 240 px</Text>
              <Text style={st.bannerInfoDesc}>Your personalized banner is automatically composited with creatives when you share to Instagram.</Text>
              <View style={st.bannerTagRow}>
                <View style={st.bannerTag}>
                  <Text style={st.bannerTagText}>{c.tier.toUpperCase()}</Text>
                </View>
                {c.boothName ? (
                  <View style={st.bannerTag}>
                    <Text style={st.bannerTagText} numberOfLines={1}>{c.boothName}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          </View>
        </View>
      )}

      {/* ===== Edit profile modal ===== */}
      <Modal
        visible={editOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setEditOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={st.modalOverlay}
        >
          <View style={st.modalSheet}>
            <View style={st.modalHeader}>
              <Text style={st.modalTitle}>{lang === "te" ? "ప్రొఫైల్ సవరించండి" : "Edit Profile"}</Text>
              <Pressable onPress={() => setEditOpen(false)} hitSlop={8} style={({ pressed }) => pressed && { opacity: 0.75 }}>
                <Feather name="x" size={22} color={colors.textMuted} />
              </Pressable>
            </View>

            {/* Photo — used on your banner and membership card */}
            <View style={st.photoEditRow}>
              <View style={st.photoEditRing}>
                <RemoteImage uri={card.data?.photoUrl} width={56} height={56} radius={28} placeholderColor={colors.primarySoft} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={st.photoEditHint}>
                  {lang === "te" ? "మీరు షేర్ చేసే బ్యానర్‌పై కనిపిస్తుంది" : "Shown on your banner when you share"}
                </Text>
                <Pressable
                  onPress={pickAndUploadPhoto}
                  disabled={photoBusy}
                  style={({ pressed }) => [st.photoEditBtn, (pressed || photoBusy) && { opacity: 0.7 }]}
                >
                  <Feather name="camera" size={13} color={colors.primary} />
                  <Text style={st.photoEditBtnText}>
                    {photoBusy
                      ? lang === "te" ? "అప్‌లోడ్ అవుతోంది…" : "Uploading…"
                      : lang === "te" ? "ఫోటో మార్చండి" : "Change Photo"}
                  </Text>
                </Pressable>
              </View>
            </View>

            <Text style={st.modalLabel}>Full Name</Text>
            <TextInput
              value={editName}
              onChangeText={setEditName}
              placeholder="Your name"
              placeholderTextColor="#94a3b8"
              style={st.modalInput}
              returnKeyType="next"
            />

            <Text style={st.modalLabel}>Designation</Text>
            <View style={st.lockedField}>
              <Feather name="lock" size={13} color={colors.textMuted} />
              <Text style={st.lockedFieldText}>
                {editDesignation || "Not assigned yet"}
              </Text>
            </View>
            <Text style={st.lockedFieldHint}>Assigned by your leader or party admin</Text>

            <Text style={st.modalLabel}>Preferred Language</Text>
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 20 }}>
              {(["en", "te"] as const).map((l) => (
                <Pressable
                  key={l}
                  onPress={() => setEditLang(l)}
                  style={[st.lang, editLang === l && st.langActive]}
                >
                  <Text style={[st.langText, editLang === l && { color: "#fff" }]}>
                    {l === "te" ? "తెలుగు" : "English"}
                  </Text>
                </Pressable>
              ))}
            </View>

            {editError ? <Text style={st.modalError}>{editError}</Text> : null}

            <PrimaryButton
              title="Save"
              onPress={saveProfile}
              loading={busy === "edit"}
              disabled={!editName.trim()}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ===== Score summary ===== */}
      {sum ? (
        <View style={st.section}>
          <Text style={st.sectionTitle}>My Score</Text>
          <View style={st.scoreRow}>
            <Stat label={t("profile.lifetimePoints")} value={sum.lifetimeReputation} />
            <Stat label={t("profile.weeklyPoints")} value={sum.weeklyLeaguePoints} accent />
          </View>
          {sum.streakDays > 0 ? (
            <View style={st.recruitRow}>
              <Text style={st.recruitText}>
                {lang === "te"
                  ? `🔥 ${sum.streakDays} రోజుల స్ట్రీక్ — రోజూ షేర్ చేసి +5 బోనస్ పొందండి`
                  : `🔥 ${sum.streakDays}-day streak — stay active daily for +5 bonus`}
              </Text>
            </View>
          ) : null}
          {recruits.data != null ? (
            <View style={st.recruitRow}>
              <Text style={st.recruitText}>
                {lang === "te"
                  ? `👥 చేర్చిన కార్యకర్తలు: ${recruits.data.length}`
                  : `👥 Recruits brought in: ${recruits.data.length}`}
              </Text>
            </View>
          ) : null}
          <View style={st.ranks}>
            {(["booth", "mandal", "constituency", "district", "state"] as const).map((lv) =>
              sum.ranks[lv] ? (
                <View key={lv} style={st.rankChip}>
                  <Text style={st.rankChipLabel}>{t(`leaderboard.${lv}`)}</Text>
                  <Text style={st.rankChipVal}>#{sum.ranks[lv]}</Text>
                </View>
              ) : null,
            )}
          </View>
        </View>
      ) : null}

      {/* ===== Instagram ===== */}
      <View style={st.section}>
        <Text style={st.sectionTitle}>{L.social[lang as "te" | "en"] ?? L.social.en}</Text>
        {ig?.connected ? (
          <View style={st.igConnectedBlock}>
            <View style={st.connectedRow}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Feather name="check" size={14} color={colors.success} />
                <Text style={st.connected}>{t("profile.connected")}</Text>
              </View>
              {ig.handle ? <Text style={st.handle}>@{ig.handle}</Text> : null}
            </View>
            <Pressable
              onPress={disconnectIg}
              style={({ pressed }) => [st.disconnectBtn, busy === "ig-disconnect" && { opacity: 0.5 }, pressed && { opacity: 0.75 }]}
              disabled={busy === "ig-disconnect"}
            >
              <Feather name="x" size={13} color={colors.danger} />
              <Text style={st.disconnectBtnText}>Disconnect</Text>
            </Pressable>
          </View>
        ) : postizPending ? (
          <>
            {pendingChannels.length > 0 ? (
              <>
                <Text style={st.note}>
                  {pendingChannels.length === 1
                    ? "Found your Instagram channel. Tap to confirm."
                    : "Multiple channels found. Tap yours to connect."}
                </Text>
                {pendingChannels.map((ch) => (
                  <Pressable
                    key={ch.id}
                    onPress={() => confirmChannel(ch.id)}
                    disabled={busy === "ig-finalize"}
                    style={({ pressed }) => [st.channelRow, (pressed || busy === "ig-finalize") && { opacity: 0.6 }]}
                  >
                    <Feather name="instagram" size={18} color={colors.primary} />
                    <View style={{ flex: 1 }}>
                      <Text style={st.channelHandle}>
                        {ch.handle ? `@${ch.handle}` : ch.name ?? "Instagram account"}
                      </Text>
                    </View>
                    <Feather name="chevron-right" size={16} color={colors.textMuted} />
                  </Pressable>
                ))}
              </>
            ) : (
              <>
                <Text style={st.note}>
                  {busy === "ig-channels"
                    ? "Looking for your Instagram channel…"
                    : "Open Instagram, approve the request, then come back and tap below."}
                </Text>
                <PrimaryButton
                  title={busy === "ig-channels" ? "Checking…" : "I've Connected — Complete Setup"}
                  onPress={fetchIgChannels}
                  loading={busy === "ig-channels" || busy === "ig-finalize"}
                />
              </>
            )}
            <Pressable
              onPress={() => { setPostizPending(false); setPendingChannels([]); }}
              style={{ marginTop: 8, alignSelf: "center" }}
            >
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>Start over</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={st.note}>{t("profile.basePointsOnly")}</Text>
            <PrimaryButton
              title={t("profile.connectInstagram")}
              onPress={connectIg}
              loading={busy === "ig"}
            />
          </>
        )}
      </View>

      {/* ===== YouTube ===== */}
      <View style={st.section}>
        <Text style={st.sectionTitle}>YouTube</Text>
        {yt?.connected ? (
          <View style={st.igConnectedBlock}>
            <View style={st.connectedRow}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Feather name="check" size={14} color={colors.success} />
                <Text style={st.connected}>{t("profile.connected")}</Text>
              </View>
              {yt.handle ? <Text style={st.handle}>@{yt.handle}</Text> : null}
            </View>
            <Pressable
              onPress={disconnectYt}
              style={({ pressed }) => [st.disconnectBtn, busy === "yt-disconnect" && { opacity: 0.5 }, pressed && { opacity: 0.75 }]}
              disabled={busy === "yt-disconnect"}
            >
              <Feather name="x" size={13} color={colors.danger} />
              <Text style={st.disconnectBtnText}>Disconnect</Text>
            </Pressable>
          </View>
        ) : ytPostizPending ? (
          <>
            {ytPendingChannels.length > 0 ? (
              <>
                <Text style={st.note}>
                  {ytPendingChannels.length === 1
                    ? "Found your YouTube channel. Tap to confirm."
                    : "Multiple channels found. Tap yours to connect."}
                </Text>
                {ytPendingChannels.map((ch) => (
                  <Pressable
                    key={ch.id}
                    onPress={() => confirmYtChannel(ch.id)}
                    disabled={busy === "yt-finalize"}
                    style={({ pressed }) => [st.channelRow, (pressed || busy === "yt-finalize") && { opacity: 0.6 }]}
                  >
                    <Feather name="youtube" size={18} color="#FF0000" />
                    <View style={{ flex: 1 }}>
                      <Text style={st.channelHandle}>
                        {ch.handle ? `@${ch.handle}` : ch.name ?? "YouTube channel"}
                      </Text>
                    </View>
                    <Feather name="chevron-right" size={16} color={colors.textMuted} />
                  </Pressable>
                ))}
              </>
            ) : (
              <>
                <Text style={st.note}>
                  {busy === "yt-channels"
                    ? "Looking for your YouTube channel…"
                    : "Approve access in the browser, then come back and tap below."}
                </Text>
                <PrimaryButton
                  title={busy === "yt-channels" ? "Checking…" : "I've Connected — Complete Setup"}
                  onPress={fetchYtChannels}
                  loading={busy === "yt-channels" || busy === "yt-finalize"}
                />
              </>
            )}
            <Pressable
              onPress={() => { setYtPostizPending(false); setYtPendingChannels([]); }}
              style={{ marginTop: 8, alignSelf: "center" }}
            >
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>Start over</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={st.note}>
              {lang === "te"
                ? "YouTube చానెల్ కనెక్ట్ చేయండి — నేరుగా పోస్ట్ చేయండి"
                : "Connect your YouTube channel to post directly"}
            </Text>
            <PrimaryButton
              title={lang === "te" ? "YouTube కనెక్ట్ చేయండి" : "Connect YouTube"}
              onPress={connectYt}
              loading={busy === "yt"}
            />
          </>
        )}
      </View>

      {/* ===== Membership CTA ===== */}
      {c ? (
        <View style={st.section}>
          <View style={st.memCtaHeader}>
            <Text style={st.sectionTitle}>{t("membership.title")}</Text>
            {c.membershipActive ? (
              <View style={st.activeBadge}>
                <Feather name="check-circle" size={12} color="#16a34a" />
                <Text style={st.activeBadgeText}>Active</Text>
              </View>
            ) : (
              <View style={st.inactiveBadge}>
                <Text style={st.inactiveBadgeText}>Not Active</Text>
              </View>
            )}
          </View>
          {!c.membershipActive ? (
            <>
              <Text style={st.note}>{t("membership.fee")}</Text>
              <PrimaryButton
                title={t("membership.pay")}
                onPress={payMembership}
                loading={busy === "pay"}
              />
            </>
          ) : null}
        </View>
      ) : null}

      {/* ===== Language ===== */}
      <View style={st.section}>
        <Text style={st.sectionTitle}>{t("common.language")}</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {(["en", "te"] as const).map((l) => (
            <Pressable
              key={l}
              onPress={() => setLanguage(l)}
              style={[st.lang, lang === l && st.langActive]}
            >
              <Text style={[st.langText, lang === l && { color: "#fff" }]}>
                {l === "te" ? "తెలుగు" : "English"}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* ===== My Reach ===== */}
      <MyReachCard reachData={reach.data} loading={reach.loading} />

      {/* ===== Privacy & Consent ===== */}
      <PrivacyConsentSection
        consents={consents.data}
        loading={consents.loading}
        consentBusy={consentBusy}
        onToggle={toggleConsent}
      />

      {/* Badge Ladder */}
      <View style={st.section}>
        <Text style={st.sectionTitle}>{lang === "te" ? "నా బ్యాడ్జ్‌లు" : "My Badges"}</Text>
        <View style={st.badgeGrid}>
          {(badges.data ?? []).map((b) => (
            <View key={b.key} style={[st.badgeChip, !b.earned && st.badgeChipLocked]}>
              <Text style={[st.badgeLabel, !b.earned && st.badgeLabelLocked]}>{b.label}</Text>
            </View>
          ))}
        </View>
      </View>

      <Pressable onPress={logout} style={({ pressed }) => [st.logout, pressed && { opacity: 0.75 }]}>
        <Feather name="log-out" size={16} color={colors.danger} />
        <Text style={st.logoutText}>{t("common.logout")}</Text>
      </Pressable>

      <View style={st.legalLinks}>
        <Pressable onPress={() => void Linking.openURL(`${API_URL}/privacy`)} accessibilityRole="link" style={st.legalLink}>
          <Text style={st.legalLinkText}>{lang === "te" ? "గోప్యతా విధానం" : "Privacy policy"}</Text>
        </Pressable>
        <Pressable onPress={() => router.push("/delete-account")} accessibilityRole="button" style={st.legalLink}>
          <Text style={st.legalLinkText}>{lang === "te" ? "నా ఖాతాను తొలగించండి" : "Delete my account"}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const tierStart = (tier: string) => TIER_THRESHOLDS.find((x) => x.tier === tier)?.min ?? 0;

function TierProgressBar({ sum, accent }: { sum: ScoreSummary; accent: string }) {
  const te = useTranslation().i18n.language !== "en";
  const lang = te ? "te" : "en";
  const tier = sum.tier ?? "karyakarta";
  // How far from the start of this tier to the start of the next one.
  const from = tierStart(tier);
  const to = sum.nextTier ? tierStart(sum.nextTier) : from;
  const progress = to > from ? Math.min(Math.max((sum.lifetimeReputation - from) / (to - from), 0), 1) : 1;
  const pct = Math.round(progress * 100);

  return (
    <View style={st.progressWrap}>
      <View style={st.progressLabelRow}>
        <Text style={st.progressLabel}>
          {te ? "స్థాయి: " : "Tier: "}
          <Text style={[st.progressTierName, { color: accent }]}>{TIER_LABELS[tier][lang]}</Text>
        </Text>
        {sum.nextTier ? (
          <Text style={st.progressNext}>
            {te
              ? `${TIER_LABELS[sum.nextTier].te} స్థాయికి ఇంకా ${sum.pointsToNextTier}`
              : `${sum.pointsToNextTier} points to ${TIER_LABELS[sum.nextTier].en}`}
          </Text>
        ) : (
          <Text style={st.progressNext}>{te ? "అత్యున్నత స్థాయి" : "Highest tier reached"}</Text>
        )}
      </View>
      <View style={st.progressTrack}>
        <View
          style={[
            st.progressFill,
            { width: `${pct}%` as never, backgroundColor: accent },
          ]}
        />
      </View>
    </View>
  );
}

function MyReachCard({
  reachData,
  loading,
}: {
  reachData: MyAnalytics | null;
  loading: boolean;
}) {
  if (loading) {
    return (
      <View style={st.section}>
        <SkeletonBlock width={120} height={16} style={{ marginBottom: 12 }} />
        <View style={{ flexDirection: "row", gap: 12 }}>
          <SkeletonBlock width="45%" height={56} rounded={8} />
          <SkeletonBlock width="45%" height={56} rounded={8} />
        </View>
        <SkeletonBlock width="70%" height={14} style={{ marginTop: 12 }} />
      </View>
    );
  }

  if (!reachData) return null;

  const totalShares = reachData.totalShares ?? 0;
  const totalReach = reachData.totalReach ?? 0;
  const platforms = reachData.reachByPlatform ?? [];

  return (
    <View style={st.section}>
      <Text style={st.sectionTitle}>My Reach</Text>

      <View style={st.scoreRow}>
        <View style={st.stat}>
          <Text style={st.statValue}>{totalShares.toLocaleString()}</Text>
          <Text style={st.statLabel}>Total Shares</Text>
        </View>
        <View style={[st.stat, { backgroundColor: colors.primarySoft, borderColor: colors.primary + "33" }]}>
          <Text style={[st.statValue, { color: colors.primaryDark }]}>
            {totalReach.toLocaleString()}
          </Text>
          <Text style={st.statLabel}>Total Reach</Text>
        </View>
      </View>

      {reachData.bestCreative ? (
        <View style={st.reachBestCard}>
          <Text style={st.reachBestLabel}>Top Creative</Text>
          <Text style={st.reachBestTitle} numberOfLines={2}>{reachData.bestCreative.title}</Text>
          <Text style={st.reachBestReach}>{(reachData.bestCreative.reach ?? 0).toLocaleString()} reach</Text>
        </View>
      ) : null}

      {platforms.length > 0 ? (
        <View style={st.platformRow}>
          {platforms.map((p) => (
            <View key={p.platform} style={[st.platformChip, { flexDirection: "row", alignItems: "center", gap: 5 }]}>
              <Feather name={PLATFORM_ICON[p.platform] ?? "link"} size={13} color={colors.textMuted} />
              <Text style={st.platformChipText}>
                {p.platform.charAt(0).toUpperCase() + p.platform.slice(1)}{" "}
                {(p.count ?? 0).toLocaleString()}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function PrivacyConsentSection({
  consents,
  loading,
  consentBusy,
  onToggle,
}: {
  consents: ConsentState[] | null;
  loading: boolean;
  consentBusy: ConsentPurpose | undefined;
  onToggle: (purpose: ConsentPurpose, granted: boolean) => void;
}) {
  const purposes = ConsentPurpose.options;
  const { t, i18n } = useTranslation();
  const clang = (i18n.language as "te" | "en") ?? "en";

  return (
    <View style={st.section}>
      <View style={st.consentHeader}>
        <Feather name="shield" size={16} color={colors.primary} />
        <Text style={[st.sectionTitle, { marginBottom: 0, marginLeft: 6 }]}>
          {t("consent.title")}
        </Text>
      </View>
      <Text style={[st.note, { marginTop: 8 }]}>{t("consent.legalNote")}</Text>

      {loading ? (
        <View style={{ gap: 12, marginTop: 4 }}>
          <SkeletonBlock width="100%" height={56} rounded={12} />
          <SkeletonBlock width="100%" height={56} rounded={12} />
          <SkeletonBlock width="100%" height={56} rounded={12} />
          <SkeletonBlock width="100%" height={56} rounded={12} />
        </View>
      ) : (
        <View style={{ gap: 0 }}>
          {purposes.map((purpose, idx) => {
            const state = consents?.find((c) => c.purpose === purpose);
            const granted = state?.granted ?? false;
            const grantedAt = state?.grantedAt;
            const isBusy = consentBusy === purpose;
            const isLast = idx === purposes.length - 1;

            return (
              <View
                key={purpose}
                style={[st.consentRow, !isLast && st.consentRowBorder]}
              >
                <View style={st.consentText}>
                  <Text style={st.consentLabel}>{t(CONSENT_KEY[purpose])}</Text>
                  {grantedAt ? (
                    <Text style={st.consentUpdated}>
                      {clang === "te" ? "చివరి మార్పు: " : "Last updated: "}
                      {new Date(grantedAt).toLocaleDateString(clang === "te" ? "te-IN" : "en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </Text>
                  ) : null}
                </View>
                <Switch
                  value={granted}
                  onValueChange={(val) => onToggle(purpose, val)}
                  disabled={isBusy}
                  trackColor={{ false: colors.border, true: colors.primary + "88" }}
                  thumbColor={granted ? colors.primary : "#f4f4f4"}
                  ios_backgroundColor={colors.border}
                />
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <View style={[
      st.stat,
      accent && { backgroundColor: colors.primarySoft, borderColor: colors.primary + "33" },
    ]}>
      <Text style={[st.statValue, accent && { color: colors.primaryDark }]}>
        {value.toLocaleString()}
      </Text>
      <Text style={st.statLabel}>{label}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  // Membership card — dark navy with gold accents
  memCard: {
    backgroundColor: colors.navy,
    borderRadius: radius.xl,
    overflow: "hidden",
  },
  cardTopBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  cardTopLeft: { flex: 1 },
  cardBrand: { color: "#fff", fontWeight: "900", fontSize: 16, letterSpacing: 0.5, fontFamily: fontFamily, lineHeight: lh(16) },
  cardBrandSub: { color: "rgba(255,255,255,0.75)", fontSize: 12, marginTop: 1, fontFamily: fontFamily, lineHeight: lh(12) },
  tierBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  tierBadgeText: { color: "#1a1a2e", fontWeight: "900", fontSize: 12, fontFamily: fontFamily, lineHeight: lh(12) },
  memTop: {
    flexDirection: "row",
    gap: 14,
    alignItems: "center",
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 14,
  },
  photoRing: { borderRadius: 38, borderWidth: 2.5, padding: 2 },
  photoEditRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  photoEditRing: { borderRadius: 31, borderWidth: 2, borderColor: colors.gold, padding: 1, overflow: "hidden" },
  photoEditHint: { color: colors.textMuted, fontSize: 12, fontFamily, lineHeight: lh(12), marginBottom: 6 },
  photoEditBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  photoEditBtnText: { color: colors.primary, fontSize: 13, fontWeight: "700", fontFamily, lineHeight: lh(13) },
  lockedField: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.cardMuted,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  lockedFieldText: { color: colors.textMuted, fontSize: 14, fontWeight: "600", fontFamily, lineHeight: lh(14), flex: 1 },
  lockedFieldHint: { color: colors.textMuted, fontSize: 12, fontFamily, lineHeight: lh(12), marginTop: 4, marginBottom: 12, opacity: 0.8 },
  memName: { color: "#fff", fontSize: 20, fontWeight: "700", fontFamily: fontFamily, lineHeight: lh(20) },
  memSub: { color: colors.textMutedOnDark, fontSize: 13, marginTop: 1, fontFamily: fontFamily, lineHeight: lh(13) },
  boothRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 1 },
  qrSection: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 18,
    paddingBottom: 18,
  },
  qrBox: {
    backgroundColor: colors.primaryDark,
    borderRadius: radius.md,
    padding: 10,
    borderWidth: 2,
    borderColor: colors.primary,
  },
  qrMeta: { flex: 1, gap: 10 },
  scanHint: { color: colors.textMutedOnDark, fontSize: 12, lineHeight: 18, fontFamily: fontFamily },
  statusChip: {
    alignSelf: "flex-start",
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  statusText: { fontWeight: "700", fontSize: 13, fontFamily: fontFamily, lineHeight: lh(13) },
  memberId: { color: colors.textMutedOnDark, fontSize: 12, fontWeight: "600", letterSpacing: 0.3, fontFamily: fontFamily, lineHeight: lh(12) },
  cardErr: { color: colors.textMutedOnDark, textAlign: "center", marginBottom: 12, fontFamily: fontFamily },
  smallRetry: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingHorizontal: 18,
    paddingVertical: 9,
  },
  smallRetryText: { color: "#fff", fontWeight: "700", fontFamily: fontFamily },

  // Tier progress bar
  progressWrap: {
    paddingHorizontal: 18,
    paddingBottom: 18,
    paddingTop: 4,
  },
  progressLabelRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  progressLabel: { color: colors.textMutedOnDark, fontSize: 12, fontWeight: "600", fontFamily: fontFamily, lineHeight: lh(12) },
  progressTierName: { fontWeight: "700", textTransform: "capitalize", fontFamily: fontFamily },
  progressNext: { color: colors.textMutedOnDark, fontSize: 12, fontWeight: "600", fontFamily: fontFamily, lineHeight: lh(12) },
  progressTrack: {
    height: 6,
    backgroundColor: colors.borderOnDark,
    borderRadius: radius.pill,
    overflow: "hidden",
  },
  progressFill: {
    height: 6,
    borderRadius: radius.pill,
  },

  section: {
    backgroundColor: "#fff",
    borderRadius: radius.lg,
    padding: 16,
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadow,
  },
  sectionTitle: { fontWeight: "700", color: colors.text, marginBottom: 12, fontSize: 16, fontFamily: fontFamily, lineHeight: lh(16) },
  badgeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  badgeChip: { backgroundColor: colors.primary + "22", borderWidth: 1, borderColor: colors.primary + "55", borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5 },
  badgeChipLocked: { backgroundColor: colors.cardMuted, borderColor: colors.border },
  badgeLabel: { fontSize: 12, fontWeight: "600", color: colors.primary, fontFamily },
  badgeLabelLocked: { color: colors.textMuted },
  scoreRow: { flexDirection: "row", gap: 12 },
  stat: {
    flex: 1,
    alignItems: "center",
    backgroundColor: colors.cardMuted,
    borderRadius: radius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: "transparent",
  },
  statValue: { fontSize: 26, fontWeight: "700", color: colors.text, fontFamily: fontFamily, lineHeight: lh(26) },
  statLabel: { fontSize: 12, color: colors.textMuted, marginTop: 2, textAlign: "center", fontFamily: fontFamily, lineHeight: lh(12) },
  ranks: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  rankChip: {
    backgroundColor: colors.cardMuted,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
  },
  rankChipLabel: { fontSize: 12, color: colors.textMuted, fontFamily: fontFamily, lineHeight: lh(12) },
  rankChipVal: { fontSize: 15, fontWeight: "700", color: colors.navy, fontFamily: fontFamily, lineHeight: lh(15) },
  connectedRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  connected: { color: colors.success, fontWeight: "700", fontFamily: fontFamily },
  handle: { color: colors.textMuted, fontWeight: "600", fontFamily: fontFamily },
  note: { color: colors.textMuted, marginBottom: 12, lineHeight: 20, fontFamily: fontFamily },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, color: colors.text, fontFamily: fontFamily, fontSize: 14, marginBottom: 10 },
  lang: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  langActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  langText: { fontWeight: "700", color: colors.text, fontFamily: fontFamily },
  memCtaHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  activeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(22,163,74,0.12)",
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  activeBadgeText: { color: "#16a34a", fontWeight: "700", fontSize: 12, fontFamily: fontFamily, lineHeight: lh(12) },
  inactiveBadge: {
    backgroundColor: "rgba(156,163,175,0.16)",
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  inactiveBadgeText: { color: colors.textMuted, fontWeight: "700", fontSize: 12, fontFamily: fontFamily, lineHeight: lh(12) },
  logout: {
    marginTop: 20,
    marginBottom: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    padding: 14,
  },
  logoutText: { color: colors.danger, fontWeight: "700", fontSize: 16, fontFamily: fontFamily, lineHeight: lh(16) },
  legalLinks: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 16, marginBottom: 20 },
  legalLink: { minHeight: 48, justifyContent: "center", paddingHorizontal: 8 },
  legalLinkText: { color: colors.textMuted, fontSize: 14, fontFamily, lineHeight: lh(14), textDecorationLine: "underline" },
  reachBestCard: {
    marginTop: 12,
    backgroundColor: colors.cardMuted,
    borderRadius: radius.md,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reachBestLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: 2,
    fontFamily: fontFamily,
    lineHeight: lh(12),
  },
  reachBestTitle: { fontSize: 15, fontWeight: "700", color: colors.text, fontFamily: fontFamily, lineHeight: lh(15) },
  reachBestReach: { fontSize: 13, fontWeight: "600", color: colors.primaryDark, marginTop: 3, fontFamily: fontFamily, lineHeight: lh(13) },
  platformRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  platformChip: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.primary + "33",
  },
  platformChipText: { fontSize: 13, fontWeight: "700", color: colors.primaryDark, fontFamily: fontFamily, lineHeight: lh(13) },

  // Recruit count row
  recruitRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 12,
    backgroundColor: colors.cardMuted,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  recruitText: { fontSize: 14, fontWeight: "700", color: colors.text, fontFamily: fontFamily, lineHeight: lh(14) },

  // Instagram channel picker row
  channelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.primary + "33",
  },
  channelHandle: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.primaryDark,
    fontFamily: fontFamily,
    lineHeight: lh(15),
  },
  // Instagram disconnect
  igConnectedBlock: { gap: 10 },
  disconnectBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    backgroundColor: "rgba(239,68,68,0.10)",
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: colors.danger + "44",
  },
  disconnectBtnText: { color: colors.danger, fontWeight: "700", fontSize: 13, fontFamily: fontFamily, lineHeight: lh(13) },

  // Edit profile
  editProfileBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 10,
    paddingVertical: 10,
  },
  editProfileBtnText: { color: colors.primary, fontWeight: "700", fontSize: 14, fontFamily: fontFamily, lineHeight: lh(14) },

  // Leader Dashboard entry
  leaderEntry: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.navy,
    borderRadius: radius.lg,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 10,
    borderWidth: 1.5,
    borderColor: colors.gold + "55",
  },
  leaderEntryLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
  leaderEntryIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.gold + "22",
    borderWidth: 1,
    borderColor: colors.gold + "55",
    alignItems: "center",
    justifyContent: "center",
  },
  leaderEntryTitle: { fontSize: 15, fontWeight: "700", color: "#fff", fontFamily: fontFamily, lineHeight: lh(15) },
  leaderEntrySub: { fontSize: 12, color: colors.textMutedOnDark, fontFamily: fontFamily, lineHeight: lh(12), marginTop: 1 },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: 24,
    paddingBottom: 40,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
  },
  modalTitle: { fontSize: 18, fontWeight: "700", color: colors.text, fontFamily: fontFamily, lineHeight: lh(18) },
  modalLabel: { fontSize: 14, fontWeight: "700", color: colors.text, marginBottom: 8, fontFamily: fontFamily, lineHeight: lh(14) },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    height: 52,
    fontSize: 16,
    color: colors.text,
    marginBottom: 16,
    backgroundColor: "#fff",
    fontFamily: fontFamily,
  },
  modalError: { color: colors.danger, fontSize: 13, marginBottom: 12, fontWeight: "600", fontFamily: fontFamily, lineHeight: lh(13) },

  // Privacy & Consent section
  consentHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
  },
  consentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    gap: 12,
  },
  consentRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  consentText: {
    flex: 1,
    gap: 2,
  },
  consentLabel: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.text,
    fontFamily: fontFamily,
    lineHeight: lh(14),
  },
  consentDesc: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 17,
    fontFamily: fontFamily,
  },
  consentUpdated: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: "600",
    marginTop: 2,
    fontFamily: fontFamily,
    lineHeight: lh(12),
  },

  // ── Campaign Banner section ──────────────────────────────────────────────
  bannerSection: {
    marginTop: 14,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1.5,
    borderColor: colors.trsGold + "55",
    ...shadow,
  },
  bannerSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 14,
  },
  bannerSectionTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: "700",
    color: colors.text,
    fontFamily: fontFamily,
    lineHeight: lh(15),
  },
  bannerSectionSub: {
    fontSize: 12,
    color: colors.textMuted,
    fontFamily: fontFamily,
    lineHeight: lh(12),
  },
  bannerPreviewRow: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: 12,
  },
  bannerPreviewWrap: {
    borderRadius: 6,
    overflow: "hidden",
    borderWidth: 1.5,
    borderColor: colors.trsGold + "88",
    ...shadow,
  },
  bannerInfoCol: {
    flex: 1,
    gap: 8,
  },
  bannerInfoTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.text,
    fontFamily: fontFamily,
    lineHeight: lh(13),
  },
  bannerInfoDesc: {
    fontSize: 12,
    color: colors.textMuted,
    fontFamily: fontFamily,
    lineHeight: lh(12),
  },
  bannerTagRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  bannerTag: {
    backgroundColor: colors.trsNavy + "15",
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: colors.trsNavy + "30",
  },
  bannerTagText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.trsNavy,
    fontFamily: fontFamily,
    lineHeight: lh(12),
    textTransform: "uppercase",
  },
});
