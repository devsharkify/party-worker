import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { toast } from "sonner-native";
import { DEFAULT_TEMPLATE, type ReadyPost, type ReadyPostAccount } from "@pw/shared";
import { useAuth } from "../auth/auth-context";
import { ApiError } from "../lib/api-error";
import { colors, fontFamily, lh, radius } from "../theme";
import { Poster } from "./Poster";
import { PrimaryButton } from "./ui";
import VideoPlayer from "./VideoPlayer";

const CAPTION_MAX = 2200;
const PREVIEW_WIDTH = 260;

const L = {
  postOn: { te: "ఎక్కడ పోస్ట్ చేయాలి", en: "Post on" },
  caption: { te: "క్యాప్షన్ (మీ మాటల్లో మార్చండి)", en: "Caption (change it to your own words)" },
  another: { te: "మరో క్యాప్షన్", en: "Another caption" },
  post: { te: "పోస్ట్ చేయండి", en: "Post" },
  skip: { te: "వద్దు", en: "Skip" },
  cancel: { te: "రద్దు చేయండి", en: "Cancel" },
  inLine: { te: "వరుసలో ఉంది. కొన్ని గంటల్లో పోస్ట్ అవుతుంది.", en: "In line. It goes up within a few hours." },
  full: { te: "ఈ రోజుకు సరిపడా పోస్టులు అయ్యాయి. రేపు ప్రయత్నించండి.", en: "Enough posts for today. Try tomorrow." },
  failed: { te: "పోస్ట్ అవ్వలేదు. మళ్లీ ప్రయత్నించండి.", en: "Did not go up. Try again." },
  posted: { te: "సరే! మీ పోస్ట్ వరుసలో ఉంది.", en: "Done! Your post is in line." },
  skipped: { te: "ఈ పోస్ట్ తీసివేశాం.", en: "Post removed." },
  stale: { te: "ఈ పోస్ట్ మారింది. తాజా వివరాలు చూపిస్తున్నాం.", en: "This post has changed. Showing the latest." },
  cancelled: { te: "రద్దు చేశాం. ఇప్పటికే పోస్ట్ అయినవి అలాగే ఉంటాయి.", en: "Cancelled. Anything already online stays there." },
};

const accountName = (a: ReadyPostAccount) => `${a.platform === "instagram" ? "Instagram" : "YouTube"}${a.handle ? ` · ${a.handle}` : ""}`;

/** One post from the digital team. Nothing goes out until the worker taps Post here. */
export function ReadyPostCard({ post, isOpen, onOpen, onChanged, onStale }: {
  post: ReadyPost;
  isOpen: boolean;
  onOpen: () => void;
  onChanged: (posts: ReadyPost[]) => void;
  /** The office took the post back, or it is already going up. */
  onStale: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "en" ? "en" : "te";
  const { user, api } = useAuth();
  const [caption, setCaption] = useState(post.captions[0] ?? post.title);
  const [captionIndex, setCaptionIndex] = useState(0);
  const [left, setLeft] = useState<string[]>([]);
  const [busy, setBusy] = useState<"approve" | "skip" | "cancel">();

  const open = post.accounts.filter((a) => a.state === "ready" || a.state === "failed");
  const chosen = open.filter((a) => !left.includes(a.id));
  const isWaiting = post.accounts.some((a) => a.state === "waiting");

  async function send(action: "approve" | "skip" | "cancel", done: string) {
    setBusy(action);
    try {
      const body = action === "approve" ? { body: JSON.stringify({ caption: caption.trim(), accountIds: chosen.map((a) => a.id) }) } : {};
      const posts = await api<ReadyPost[]>(`/ready-posts/${post.creativeId}/${action}`, { method: "POST", ...body });
      toast.success(done);
      onChanged(posts);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        toast.info(L.stale[lang]);
        onStale();
      } else {
        toast.error((e as Error).message);
      }
    } finally {
      setBusy(undefined);
    }
  }

  function nextCaption() {
    const next = (captionIndex + 1) % post.captions.length;
    setCaptionIndex(next);
    setCaption(post.captions[next]!);
  }

  const template = post.template ?? DEFAULT_TEMPLATE;
  const person = {
    name: user?.name ?? "",
    designation: user?.designation,
    area: user?.area ?? user?.orgUnitName ?? "",
    aiLabel: t("common.aiLabelText"),
    title: post.title,
  };

  return (
    <View style={st.card}>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} style={st.head}>
        <Feather name={post.type === "video" ? "film" : "image"} size={20} color={colors.primary} />
        <Text style={st.title}>{post.title}</Text>
        <Feather name={isOpen ? "chevron-up" : "chevron-down"} size={20} color={colors.textMuted} />
      </Pressable>
      {isOpen ? (
        <>
          <View style={st.preview}>
            {post.type === "video" ? (
              <VideoPlayer
                sourceUrl={post.sourceUrl}
                thumbnailUrl={post.thumbnailUrl}
                photoUrl={user?.photoUrl}
                leaderPhotoUrl={post.leaderPhotoUrl}
                template={template}
                person={person}
                width={PREVIEW_WIDTH}
                isFinished={false}
                showControls
              />
            ) : (
              <Poster template={template} person={person} photoUrl={user?.photoUrl} leaderPhotoUrl={post.leaderPhotoUrl} backgroundUrl={post.sourceUrl} width={PREVIEW_WIDTH} />
            )}
          </View>

          {open.length ? (
            <>
              <View style={st.row}>
                <Text style={st.label}>{L.caption[lang]}</Text>
                {post.captions.length > 1 ? (
                  <Pressable onPress={nextCaption} accessibilityRole="button" hitSlop={10}>
                    <Text style={st.link}>{L.another[lang]}</Text>
                  </Pressable>
                ) : null}
              </View>
              <TextInput
                value={caption}
                onChangeText={setCaption}
                multiline
                maxLength={CAPTION_MAX}
                accessibilityLabel={L.caption[lang]}
                style={st.input}
              />
            </>
          ) : null}

          <Text style={st.label}>{L.postOn[lang]}</Text>
          {post.accounts.map((a) => {
            const canPick = a.state === "ready" || a.state === "failed";
            const isPicked = canPick && !left.includes(a.id);
            const note = a.state === "waiting" ? L.inLine[lang] : a.state === "full" ? L.full[lang] : a.state === "failed" ? L.failed[lang] : null;
            return (
              <Pressable
                key={a.id}
                disabled={!canPick || !!busy}
                onPress={() => setLeft((ids) => (ids.includes(a.id) ? ids.filter((x) => x !== a.id) : [...ids, a.id]))}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isPicked, disabled: !canPick }}
                style={st.account}
              >
                <Feather
                  name={a.state === "waiting" ? "clock" : isPicked ? "check-square" : "square"}
                  size={22}
                  color={isPicked || a.state === "waiting" ? colors.primary : colors.textMuted}
                />
                <View style={{ flex: 1 }}>
                  <Text style={st.accountName}>{accountName(a)}</Text>
                  {note ? <Text style={[st.note, a.state === "failed" && { color: colors.danger }]}>{note}</Text> : null}
                  {a.error ? <Text style={st.note}>{a.error}</Text> : null}
                </View>
              </Pressable>
            );
          })}

          {open.length ? (
            <View style={{ gap: 6 }}>
              <PrimaryButton title={L.post[lang]} loading={busy === "approve"} disabled={!!busy || !chosen.length || !caption.trim()} onPress={() => void send("approve", L.posted[lang])} />
              <QuietButton label={L.skip[lang]} disabled={!!busy} onPress={() => void send("skip", L.skipped[lang])} />
            </View>
          ) : null}
          {isWaiting ? <QuietButton label={L.cancel[lang]} disabled={!!busy} onPress={() => void send("cancel", L.cancelled[lang])} /> : null}
        </>
      ) : null}
    </View>
  );
}

function QuietButton({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [st.quiet, pressed && { opacity: 0.6 }]}>
      <Text style={st.quietText}>{label}</Text>
    </Pressable>
  );
}

const text = { fontFamily, color: colors.text } as const;
const st = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 12 },
  head: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 32 },
  title: { ...text, flex: 1, fontSize: 16, lineHeight: lh(16), fontWeight: "700" },
  preview: { alignItems: "center" },
  row: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  label: { ...text, fontSize: 13, lineHeight: lh(13), fontWeight: "700" },
  link: { ...text, fontSize: 13, lineHeight: lh(13), fontWeight: "700", color: colors.primary },
  input: { ...text, fontSize: 15, lineHeight: lh(15), minHeight: 96, textAlignVertical: "top", borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 12, backgroundColor: colors.bg },
  account: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
  accountName: { ...text, fontSize: 15, lineHeight: lh(15) },
  note: { ...text, fontSize: 13, lineHeight: lh(13), color: colors.textMuted },
  quiet: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  quietText: { ...text, fontSize: 15, lineHeight: lh(15), fontWeight: "700", color: colors.textMuted },
});
