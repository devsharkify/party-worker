import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { toast } from "sonner-native";
import { POSTER_SIZES, VIDEO_MAX_SECONDS, type DeviceTier, type FeedItem } from "@pw/shared";
import { useAuth } from "../../src/auth/auth-context";
import { useApi } from "../../src/hooks";
import { PrimaryButton } from "../../src/components/ui";
import { SkeletonBlock } from "../../src/components/Skeleton";
import { StateView } from "../../src/components/StateView";
import { Poster } from "../../src/components/Poster";
import { chosenTemplate, posterStyles, sizeOptions, StylePicker } from "../../src/components/StylePicker";
import { Feather } from "@expo/vector-icons";
import { captureComposite } from "../../src/lib/composite";
import VideoPlayer from "../../src/components/VideoPlayer";
import { downloadFile } from "../../src/lib/web-file";
import { sendVideoBlob, uploadStepLabel } from "../../src/lib/video-upload";
import { colors, fontFamily, lh, radius } from "../../src/theme";

const PREVIEW_WIDTH = 340;
const PICTURES_TIMEOUT_MS = 10_000;

function detectTier(): DeviceTier {
  return Platform.OS === "web" ? "high" : "mid";
}


// ─── Main screen ──────────────────────────────────────────────────────────────
export default function Personalize() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const { user, api } = useAuth();
  const router = useRouter();
  const { data: item, loading, error, reload } = useApi<FeedItem>(`/feed/${id}`);
  const canvasRef = useRef<View>(null);

  const isTelugu = i18n.language !== "en";
  const isVideo = item?.type === "video";
  const [styleId, setStyleId] = useState<string>();
  const styles = useMemo(() => posterStyles(item?.template ?? null, isTelugu), [item?.template, isTelugu]);
  const style = styles.find((s) => s.id === styleId) ?? styles[0]!;
  // Until the worker picks a size, the design keeps its own.
  const [pickedSize, setPickedSize] = useState<string>();
  const template = useMemo(
    () => chosenTemplate(item?.template ?? null, style.id, pickedSize),
    [item?.template, style.id, pickedSize],
  );
  const sizeId = POSTER_SIZES.find((s) => s.canvasWidth === template.canvasWidth && s.canvasHeight === template.canvasHeight)?.id;
  const look = `${style.id} ${sizeId}`;
  const aiLabel = t("common.aiLabelText");
  const person = useMemo(
    () => ({
      name: user?.name ?? "",
      designation: user?.designation,
      area: user?.area ?? user?.boothName ?? user?.orgUnitName ?? "",
      aiLabel,
      title: item?.title,
    }),
    [user, aiLabel, item?.title],
  );

  const readyLook = useRef<string | null>(null);
  const markPreviewReady = useCallback(() => {
    readyLook.current = look;
  }, [look]);

  // The finished clip on our server, and the design it was made with.
  const [madeVideo, setMadeVideo] = useState<{ url: string; look: string } | null>(null);
  const [videoStatus, setVideoStatus] = useState<{ label: string; progress: number } | null>(null);
  const [videoError, setVideoError] = useState<string>();
  const cancelVideo = useRef<AbortController | null>(null);
  useEffect(() => () => cancelVideo.current?.abort(), []);
  const videoReady = madeVideo?.look === look ? madeVideo.url : null;

  // AI Caption state — 3 variants, auto-loaded, cycling
  const [captions, setCaptions] = useState<string[]>([]);
  const [captionIdx, setCaptionIdx] = useState(0);
  const [captionLoading, setCaptionLoading] = useState(false);
  const [captionError, setCaptionError] = useState(false);
  const [captionCopied, setCaptionCopied] = useState(false);
  const caption = captions[captionIdx] ?? null;

  function saveFailedMessage() {
    return isTelugu ? "మీ బ్యానర్ సేవ్ కాలేదు." : "Your banner could not be saved.";
  }

  async function isPreviewReady(): Promise<boolean> {
    const deadline = Date.now() + PICTURES_TIMEOUT_MS;
    while (readyLook.current !== look && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    return readyLook.current === look;
  }

  /** The poster in the chosen design, as a PNG data URL. */
  async function makePicture(): Promise<string | null> {
    if (!item) return null;
    // A phone photographs the preview, so every picture in it must be there first.
    if (Platform.OS !== "web" && !(await isPreviewReady())) return null;
    return captureComposite({ template, person, sourceUrl: item.sourceUrl, photoUrl: user?.photoUrl, leaderPhotoUrl: item.leaderPhotoUrl }, canvasRef);
  }

  // The poster is uploaded only when the worker goes on to share, and once per design and size.
  const uploadedLook = useRef<string | null>(null);
  const [sharePrepBusy, setSharePrepBusy] = useState(false);
  async function goToShare() {
    if (sharePrepBusy || videoStatus) return;
    const hasNewLook = styleId !== undefined || pickedSize !== undefined;
    if (isVideo && Platform.OS === "web" && hasNewLook && !videoReady) {
      // Otherwise an older video, with the previous design, would be shared.
      toast.error(isTelugu ? "ముందుగా ఈ డిజైన్‌తో మీ వీడియో తయారు చేయండి." : "Make your video in this design first.");
      return;
    }
    setSharePrepBusy(true);
    try {
      if (item?.type === "image" && uploadedLook.current !== look) {
        const dataUrl = await makePicture();
        await api(`/feed/${id}/render`, {
          method: "POST",
          body: JSON.stringify({
            deviceTier: detectTier(),
            usedServerFallback: !dataUrl,
            dataUrl: dataUrl ?? undefined,
          }),
        });
        if (dataUrl) uploadedLook.current = look;
        else toast.error(saveFailedMessage());
      }
    } catch (e) {
      // Sharing still works, but with the original poster.
      toast.error(`${saveFailedMessage()} ${(e as Error).message}`);
    } finally {
      setSharePrepBusy(false);
      // A phone adds the banner to a video on the share screen, so it needs the choice.
      router.push({ pathname: "/share/[id]", params: { id, style: style.id, ...(sizeId && { size: sizeId }) } });
    }
  }

  async function makeVideo() {
    if (!item || videoStatus) return;
    const cancel = new AbortController();
    cancelVideo.current = cancel;
    const making = isTelugu ? "వీడియో తయారవుతోంది. ఈ స్క్రీన్ మూయకండి" : "Making your video. Keep this screen open";
    setVideoError(undefined);
    setVideoStatus({ label: making, progress: 0 });
    try {
      const { captureVideoComposite } = await import("../../src/lib/composite.video.web");
      const clip = await captureVideoComposite({
        template,
        person,
        sourceUrl: item.sourceUrl,
        photoUrl: user?.photoUrl,
        leaderPhotoUrl: item.leaderPhotoUrl,
        maxDurationSec: item.videoDurationSec ?? VIDEO_MAX_SECONDS,
        signal: cancel.signal,
        onProgress: (progress) => setVideoStatus({ label: `${making} ${Math.round(progress * 100)}%`, progress }),
      });
      const video = await sendVideoBlob(api, clip, {
        edit: { personal: true },
        signal: cancel.signal,
        onStep: (step) => setVideoStatus({ label: uploadStepLabel(step, isTelugu), progress: step.progress }),
      });
      await api(`/feed/${id}/render`, {
        method: "POST",
        body: JSON.stringify({ deviceTier: detectTier(), usedServerFallback: false, videoKey: video.key }),
      });
      setMadeVideo({ url: video.url, look });
    } catch (e) {
      if (!cancel.signal.aborted) setVideoError((e as Error).message);
    } finally {
      setVideoStatus(null);
    }
  }

  async function handleDownload() {
    try {
      const url = isVideo ? videoReady : await makePicture();
      if (!url) throw new Error(saveFailedMessage());
      await downloadFile(url, `mytrs-${id}.${isVideo ? "mp4" : "png"}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const loadCaptions = async (title: string) => {
    setCaptionLoading(true);
    setCaptionError(false);
    setCaptionCopied(false);
    try {
      const result = await api<{ captions: string[] }>("/ai/captions", {
        method: "POST",
        body: JSON.stringify({ title, lang: user?.preferredLanguage ?? "en" }),
      });
      setCaptions(result.captions ?? []);
      setCaptionIdx(0);
    } catch {
      setCaptionError(true);
    } finally {
      setCaptionLoading(false);
    }
  };

  // Auto-load captions once the item arrives
  const captionLoadedRef = useRef(false);
  useEffect(() => {
    if (!item || captionLoadedRef.current) return;
    captionLoadedRef.current = true;
    void loadCaptions(item.title);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item]);

  const handleCopyCaption = async () => {
    if (!caption) return;
    await Clipboard.setStringAsync(caption);
    setCaptionCopied(true);
    setTimeout(() => setCaptionCopied(false), 2000);
  };

  const handleNextCaption = () => {
    setCaptionCopied(false);
    setCaptionIdx((i) => (i + 1) % captions.length);
  };

  if (error && !item) {
    return (
      <View style={st.center}>
        <Stack.Screen options={{ headerShown: true, title: t("personalize.title") }} />
        <StateView  tone="error" title={t("personalize.title")} message={error} retryLabel={t("common.retry")} onRetry={reload} />
      </View>
    );
  }

  if (loading || !item) {
    return (
      <View style={st.wrap}>
        <Stack.Screen options={{ headerShown: true, title: t("personalize.title") }} />
        <SkeletonBlock width={120} height={16} style={{ marginBottom: 14 }} />
        <SkeletonBlock width="100%" height={420} rounded={radius.lg} style={{ maxWidth: 340 }} />
      </View>
    );
  }

  return (
    <ScrollView style={st.scroll} contentContainerStyle={st.wrap} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ headerShown: true, title: t("personalize.title") }} />

      {/* ── Preview ── */}
      {isVideo ? (
        <VideoPlayer
          sourceUrl={videoReady ?? item.sourceUrl}
          // The finished clip shows its own first picture, with the worker's name on it.
          thumbnailUrl={videoReady ? null : item.thumbnailUrl}
          photoUrl={user?.photoUrl}
          leaderPhotoUrl={item.leaderPhotoUrl}
          template={template}
          person={person}
          width={PREVIEW_WIDTH}
          isFinished={!!videoReady}
          showControls
        />
      ) : (
        <View style={st.poster}>
          <Poster
            ref={canvasRef}
            template={template}
            person={person}
            photoUrl={user?.photoUrl}
            leaderPhotoUrl={item.leaderPhotoUrl}
            backgroundUrl={item.sourceUrl}
            onPhotoReady={markPreviewReady}
            width={PREVIEW_WIDTH}
          />
        </View>
      )}

      <StylePicker label={isTelugu ? "సైజు" : "Size"} styles={sizeOptions(isTelugu)} selectedId={sizeId} onSelect={setPickedSize} disabled={!!videoStatus || sharePrepBusy} />
      <StylePicker label={isTelugu ? "డిజైన్" : "Design"} styles={styles} selectedId={style.id} onSelect={setStyleId} disabled={!!videoStatus || sharePrepBusy} />

      <Text style={st.fallbackNote}>
        {!isVideo
          ? t("personalize.fallbackNote")
          : Platform.OS === "web"
            ? isTelugu
              ? "మీ పేరు, ఫోటోతో వీడియో తయారు చేయడానికి కింది బటన్ నొక్కండి."
              : "Press the button below to make the video with your name and photo."
            : isTelugu
              ? "షేర్ చేసినప్పుడు మీ బ్యానర్ వీడియోపై వస్తుంది."
              : "Your banner is added to the video when you share it."}
      </Text>

      {/* ── Make the video: web only. Phones do it on the share screen. ── */}
      {isVideo && Platform.OS === "web" && (
        <View style={st.captureWrap}>
          {videoStatus ? (
            <>
              <View style={st.progressWrap}>
                <View style={[st.progressBar, { width: `${Math.round(videoStatus.progress * 100)}%` }]} />
                <Text style={st.progressText}>{videoStatus.label}</Text>
              </View>
              <Pressable accessibilityRole="button" onPress={() => cancelVideo.current?.abort()} style={st.cancelBtn}>
                <Text style={st.cancelText}>{t("common.cancel")}</Text>
              </Pressable>
            </>
          ) : videoReady ? (
            <View style={[st.donePill, { flexDirection: "row", gap: 6 }]}>
              <Feather name="check" size={16} color={colors.success} />
              <Text style={st.doneText}>{isTelugu ? "మీ వీడియో సిద్ధం" : "Your video is ready to share"}</Text>
            </View>
          ) : (
            <PrimaryButton
              title={videoError ? t("common.retry") : isTelugu ? "నా వీడియో తయారు చేయండి" : "Make my video"}
              onPress={() => void makeVideo()}
            />
          )}
          {videoError ? <Text style={st.captionUnavailable}>{videoError}</Text> : null}
        </View>
      )}

      {/* ── AI Caption ── */}
      <View style={st.captionWrap}>
        {/* Header row: label + refresh */}
        <View style={st.captionHeader}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Feather name="zap" size={13} color={colors.gold} />
            <Text style={st.captionLabel}>{t("personalize.aiCaption")}</Text>
          </View>
          {captions.length > 0 && !captionLoading && (
            <Pressable
              onPress={() => void loadCaptions(item!.title)}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
            >
              <Feather name="refresh-cw" size={14} color={colors.textMuted} />
            </Pressable>
          )}
        </View>

        {captionLoading && (
          <View style={st.captionLoading}>
            <ActivityIndicator color={colors.gold} size="small" />
            <Text style={st.captionUnavailable}>Generating captions…</Text>
          </View>
        )}

        {captionError && !captionLoading && (
          <Text style={st.captionUnavailable}>Caption unavailable</Text>
        )}

        {caption && !captionLoading && !captionError && (
          <>
            <Pressable onPress={handleCopyCaption} style={st.captionTextWrap}>
              <ScrollView scrollEnabled style={st.captionScroll} nestedScrollEnabled>
                <Text style={st.captionText} selectable>{caption}</Text>
              </ScrollView>
              <Text style={st.captionCopyHint}>
                {captionCopied ? t("personalize.captionCopied") : "Tap to copy"}
              </Text>
            </Pressable>
            {captions.length > 1 && (
              <Pressable onPress={handleNextCaption} style={st.captionNextBtn}>
                <Feather name="chevron-right" size={14} color={colors.textMuted} />
                <Text style={st.captionNextText}>
                  Next variant ({captionIdx + 1}/{captions.length})
                </Text>
              </Pressable>
            )}
          </>
        )}
      </View>

      <View style={st.btnWrap}>
        <PrimaryButton
          title={sharePrepBusy ? "…" : t("common.share")}
          onPress={() => void goToShare()}
        />
        {Platform.OS === "web" && (!isVideo || videoReady) ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void handleDownload()}
            style={({ pressed }) => [st.downloadBtn, { opacity: pressed ? 0.75 : 1 }]}
          >
            <Feather name="download" size={16} color={colors.primary} />
            <Text style={st.downloadBtnText}>
              {isVideo ? (isTelugu ? "వీడియో డౌన్‌లోడ్" : "Download video") : isTelugu ? "ఫోటో డౌన్‌లోడ్" : "Download image"}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  downloadBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: radius.pill,
    paddingVertical: 12,
    marginTop: 10,
  },
  downloadBtnText: { color: colors.primary, fontWeight: "700", fontSize: 15, fontFamily: fontFamily, lineHeight: lh(15) },
  scroll: { flex: 1, backgroundColor: colors.bg },
  wrap: { padding: 16, alignItems: "center", paddingBottom: 40 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg },
  poster: { borderRadius: radius.lg, overflow: "hidden" },
  cancelBtn: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  cancelText: { color: colors.danger, fontSize: 14, fontWeight: "700", lineHeight: lh(14), fontFamily },
  fallbackNote: {
    marginTop: 12, color: colors.textMuted, fontSize: 12, marginVertical: 10, fontFamily: fontFamily, lineHeight: lh(12) },
  captureWrap: { width: "100%", maxWidth: 340, marginBottom: 12 },
  progressWrap: {
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  progressBar: {
    position: "absolute",
    left: 0, top: 0, bottom: 0,
    backgroundColor: colors.primary,
    opacity: 0.35,
  },
  progressText: { color: colors.text, fontSize: 14, fontWeight: "700", fontFamily: fontFamily, lineHeight: lh(14) },
  donePill: {
    height: 46,
    borderRadius: radius.md,
    backgroundColor: "#E3F4E8",
    borderWidth: 1,
    borderColor: colors.green,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  doneText: { color: colors.success, fontSize: 14, fontWeight: "700", fontFamily: fontFamily, lineHeight: lh(14) },
  captionWrap: { width: "100%", maxWidth: 340, marginBottom: 16 },
  captionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  captionLabel: { color: colors.goldDark, fontSize: 13, fontWeight: "700", fontFamily: fontFamily, lineHeight: lh(13) },
  captionLoading: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12 },
  captionUnavailable: { color: colors.textMuted, fontSize: 13, marginTop: 4, textAlign: "center", fontFamily: fontFamily, lineHeight: lh(13) },
  captionNextBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 8,
    paddingVertical: 4,
    alignSelf: "flex-end",
  },
  captionNextText: { color: colors.textMuted, fontSize: 12, fontFamily: fontFamily, lineHeight: lh(12) },
  captionTextWrap: {
    marginTop: 12,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  captionScroll: { maxHeight: 120 },
  captionText: { color: colors.text, fontSize: 14, lineHeight: 22, fontFamily: fontFamily },
  captionCopyHint: { color: colors.textMuted, fontSize: 12, marginTop: 8, textAlign: "right", fontFamily: fontFamily, lineHeight: lh(12) },
  btnWrap: { width: "100%", maxWidth: 340 },
});

