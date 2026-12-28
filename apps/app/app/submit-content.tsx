import { useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Stack, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Image } from "expo-image";
import { Feather } from "@expo/vector-icons";
import { toast } from "sonner-native";
import { VIDEO_MAX_BYTES, type FinishUploadDto, type UploadStep } from "@pw/shared";
import { useAuth } from "../src/auth/auth-context";
import { VideoEditor } from "../src/components/VideoEditor";
import { sendVideoBlob, sendVideoFile, uploadStepLabel } from "../src/lib/video-upload";
import { colors, fontFamily, lh, radius, shadow } from "../src/theme";

const L = {
  title: { te: "కంటెంట్ పంపండి", en: "Submit content" },
  intro: {
    te: "మీ ప్రాంతంలో తీసిన ఫోటో/వీడియో పంపండి. ఆమోదం తర్వాత అందరి ఫీడ్‌లో కనిపిస్తుంది.",
    en: "Send a photo/video from your area. It appears in everyone's feed after approval.",
  },
  pick: { te: "ఫోటో / వీడియో ఎంచుకోండి", en: "Pick a photo / video" },
  changeMedia: { te: "మార్చండి", en: "Change" },
  titleLabel: { te: "శీర్షిక", en: "Title" },
  titlePh: { te: "ఉదా: మా వార్డ్‌లో రోడ్డు సమస్య", en: "e.g. Road issue in our ward" },
  captionLabel: { te: "క్యాప్షన్ (ఐచ్ఛికం)", en: "Caption (optional)" },
  captionPh: { te: "షేర్ చేసేటప్పుడు కనిపించే సందేశం", en: "Message shown when shared" },
  submit: { te: "సమీక్షకు పంపండి", en: "Send for review" },
  submitting: { te: "పంపుతోంది…", en: "Submitting…" },
  uploaded: { te: "పంపబడింది! ఆమోదం కోసం వేచి ఉండండి", en: "Submitted! Awaiting approval" },
  failed: { te: "పంపడం విఫలమైంది", en: "Submission failed" },
  needMedia: { te: "ముందుగా ఫోటో/వీడియో ఎంచుకోండి", en: "Pick a photo/video first" },
  needTitle: { te: "శీర్షిక రాయండి", en: "Add a title" },
  note: {
    te: "గమనిక: నాయకుడు / HQ ఆమోదించిన తర్వాతే ఫీడ్‌లో కనిపిస్తుంది.",
    en: "Note: appears in the feed only after leader/HQ approval.",
  },
  tooBig: { te: "వీడియో 500 MB కంటే తక్కువ ఉండాలి", en: "Choose a video under 500 MB" },
  cancelled: { te: "పంపడం ఆపబడింది", en: "Sending stopped" },
  cancel: { te: "ఆపండి", en: "Cancel" },
  noPermission: { te: "ఫోటోల అనుమతి ఇవ్వండి (ఫోన్ సెట్టింగ్స్)", en: "Allow photo access in your phone settings" },
  pickerFailed: { te: "గ్యాలరీ తెరవలేకపోయాం", en: "Could not open your gallery" },
  mySubs: { te: "నా సమర్పణలు చూడండి", en: "View my submissions" },
};

interface Picked {
  /** Local uri (native) or object URL (web) for preview. */
  previewUri: string;
  kind: "image" | "video";
  /** Web File object, or native {uri,name,type} descriptor for FormData. */
  file: File | { uri: string; name: string; type: string };
}

export default function SubmitContentScreen() {
  const { t, i18n } = useTranslation();
  const lang = (i18n.language as "te" | "en") ?? "en";
  const ll = (k: keyof typeof L) => L[k][lang] ?? L[k].en;
  const { api } = useAuth();
  const router = useRouter();

  const [picked, setPicked] = useState<Picked | null>(null);
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<FinishUploadDto>({});
  const [step, setStep] = useState<UploadStep | null>(null);
  const cancelSend = useRef<AbortController | null>(null);

  // Leaving the screen stops the sending.
  useEffect(() => () => cancelSend.current?.abort(), []);

  const previewUri = picked?.previewUri;
  useEffect(() => {
    if (Platform.OS !== "web" || !previewUri) return;
    return () => URL.revokeObjectURL(previewUri);
  }, [previewUri]);

  function choose(next: Picked, sizeBytes?: number) {
    if (next.kind === "video" && sizeBytes && sizeBytes > VIDEO_MAX_BYTES) return toast.error(ll("tooBig"));
    setPicked(next);
    setEdit({});
  }

  function pickWeb() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/webp,video/*,.mkv,.avi";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      choose(
        {
          previewUri: URL.createObjectURL(file),
          // Some phones give no type for .mkv and .avi files.
          kind: file.type.startsWith("image/") ? "image" : "video",
          file,
        },
        file.size,
      );
    };
    input.click();
  }

  async function pickNative() {
    try {
      const ImagePicker = await import("expo-image-picker");
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) return toast.error(ll("noPermission"));
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        quality: 0.9,
      });
      const asset = res.assets?.[0];
      if (res.canceled || !asset) return;
      const kind = asset.type === "video" ? "video" : "image";
      const ext = kind === "video" ? "mp4" : "jpg";
      choose({
        previewUri: asset.uri,
        kind,
        file: {
          uri: asset.uri,
          name: asset.fileName ?? `submission.${ext}`,
          type: asset.mimeType ?? (kind === "video" ? "video/mp4" : "image/jpeg"),
        },
      }, asset.fileSize);
    } catch {
      toast.error(ll("pickerFailed"));
    }
  }

  async function submit() {
    if (busy) return;
    if (!picked) {
      toast.error(ll("needMedia"));
      return;
    }
    if (!title.trim()) {
      toast.error(ll("needTitle"));
      return;
    }
    setBusy(true);
    const cancel = new AbortController();
    cancelSend.current = cancel;
    try {
      const media = picked.kind === "video" ? await sendVideo(picked, cancel.signal) : await sendPicture(picked);
      const cap = caption.trim();
      await api("/creatives/submit", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          type: picked.kind,
          captionVariants: { te: cap, en: cap },
          ...media,
        }),
      });
      toast.success(ll("uploaded"));
      router.replace("/my-submissions");
    } catch (e) {
      toast.error(cancel.signal.aborted ? ll("cancelled") : ((e as Error).message ?? ll("failed")));
    } finally {
      setBusy(false);
      setStep(null);
    }
  }

  async function sendVideo({ file, previewUri: uri }: Picked, signal: AbortSignal) {
    const options = { edit, signal, onStep: setStep };
    const video = await (Platform.OS === "web" ? sendVideoBlob(api, file as File, options) : sendVideoFile(api, uri, options));
    return { sourceKey: video.key, thumbnailKey: video.thumbnailKey, videoDurationSec: video.durationSec };
  }

  async function sendPicture({ file }: Picked) {
    const fd = new FormData();
    fd.append("file", file as Blob);
    // No Content-Type here: the browser or phone adds the right one with its boundary.
    const { key } = await api<{ key: string }>("/creatives/upload", { method: "POST", body: fd });
    return { sourceKey: key };
  }

  return (
    <ScrollView style={st.wrap} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      <Stack.Screen options={{ headerShown: true, title: ll("title") }} />
      <Text style={st.intro}>{ll("intro")}</Text>

      {/* Media picker / preview */}
      {picked ? (
        <View style={{ gap: 12, marginBottom: 16 }}>
          {picked.kind === "video" ? (
            <VideoEditor uri={picked.previewUri} edit={edit} onChange={setEdit} isTelugu={lang === "te"} disabled={busy} />
          ) : (
            <Image source={{ uri: picked.previewUri }} style={st.preview} contentFit="contain" />
          )}
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => (Platform.OS === "web" ? pickWeb() : void pickNative())}
            style={[st.changeBtn, busy && { opacity: 0.45 }]}
          >
            <Feather name="refresh-cw" size={14} color={colors.primary} />
            <Text style={st.changeBtnText}>{ll("changeMedia")}</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable
          onPress={() => (Platform.OS === "web" ? pickWeb() : void pickNative())}
          style={({ pressed }) => [st.pickBox, pressed && { opacity: 0.85 }]}
        >
          <Feather name="upload" size={28} color={colors.primary} />
          <Text style={st.pickText}>{ll("pick")}</Text>
        </Pressable>
      )}

      <Text style={st.label}>{ll("titleLabel")}</Text>
      <TextInput
        value={title}
        onChangeText={setTitle}
        placeholder={ll("titlePh")}
        placeholderTextColor="#94a3b8"
        style={st.input}
      />

      <Text style={st.label}>{ll("captionLabel")}</Text>
      <TextInput
        value={caption}
        onChangeText={setCaption}
        placeholder={ll("captionPh")}
        placeholderTextColor="#94a3b8"
        style={[st.input, { height: 80, textAlignVertical: "top" }]}
        multiline
      />

      <Pressable
        onPress={() => void submit()}
        disabled={busy}
        style={({ pressed }) => [st.primary, (pressed || busy) && { opacity: 0.85 }]}
      >
        <Text style={st.primaryText}>{busy ? ll("submitting") : ll("submit")}</Text>
      </Pressable>
      {step ? (
        <View style={st.sending} accessibilityLiveRegion="polite">
          <View style={st.track}>
            <View style={[st.bar, { width: `${Math.round(step.progress * 100)}%` }]} />
          </View>
          <Text style={st.sendingText}>{uploadStepLabel(step, lang === "te")}</Text>
          <Pressable accessibilityRole="button" onPress={() => cancelSend.current?.abort()} style={st.cancelBtn}>
            <Text style={st.cancelText}>{ll("cancel")}</Text>
          </Pressable>
        </View>
      ) : null}
      <Text style={st.note}>{ll("note")}</Text>

      <Pressable onPress={() => router.push("/my-submissions")} style={st.linkRow}>
        <Feather name="list" size={14} color={colors.primary} />
        <Text style={st.linkText}>{ll("mySubs")}</Text>
      </Pressable>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.bg },
  intro: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginBottom: 16, fontFamily },
  pickBox: {
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.primary,
    borderRadius: radius.lg,
    paddingVertical: 36,
    alignItems: "center",
    gap: 10,
    backgroundColor: "#fff",
    marginBottom: 16,
  },
  pickText: { color: colors.primary, fontWeight: "700", fontSize: 15, fontFamily, lineHeight: lh(15) },
  preview: { width: "100%", height: 320, borderRadius: radius.lg, backgroundColor: colors.bgDeep },
  changeBtn: {
    alignSelf: "flex-start",
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#fff",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
  },
  sending: { marginTop: 14, gap: 8 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.bgDeep, overflow: "hidden" },
  bar: { height: 8, borderRadius: 4, backgroundColor: colors.primary },
  sendingText: { color: colors.text, fontSize: 14, fontWeight: "700", textAlign: "center", lineHeight: lh(14), fontFamily },
  cancelBtn: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  cancelText: { color: colors.danger, fontSize: 14, fontWeight: "700", lineHeight: lh(14), fontFamily },
  changeBtnText: { color: colors.primary, fontWeight: "700", fontSize: 12, fontFamily },
  label: { fontWeight: "700", color: colors.textMuted, marginBottom: 6, fontFamily },
  input: {
    backgroundColor: "#fff",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
    marginBottom: 14,
    fontFamily,
  },
  primary: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
    ...shadow,
  },
  primaryText: { color: "#fff", fontWeight: "700", fontSize: 16, fontFamily, lineHeight: lh(16) },
  note: { color: colors.textMuted, fontSize: 12, textAlign: "center", marginTop: 10, lineHeight: 17, fontFamily },
  linkRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 18 },
  linkText: { color: colors.primary, fontWeight: "700", fontSize: 14, fontFamily },
});
