// Preview a chosen video, cut its start and end, and pick the cover picture.
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { FinishUploadDto } from "@pw/shared";
import { useEditorVideo } from "./editor-video";
import { colors, fontFamily, lh, radius } from "../theme";

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
const MIN_CLIP_SEC = 1;

const L = {
  help: { te: "వీడియోను ప్లే చేసి, కావలసిన చోట ఆపి, ఎంచుకోండి:", en: "Play the video, stop at a moment, then choose:" },
  start: { te: "ఇక్కడ మొదలు", en: "Start here" },
  end: { te: "ఇక్కడ ముగింపు", en: "End here" },
  cover: { te: "కవర్ ఫోటో", en: "Use as cover" },
  reset: { te: "రీసెట్", en: "Reset" },
  tooShort: { te: "వీడియో కనీసం 1 సెకను ఉండాలి.", en: "The video must be at least 1 second long." },
  cannotPlay: {
    te: "ఈ వీడియో ఇక్కడ ప్లే కాదు. పంపవచ్చు: MP4 గా మారుస్తాము.",
    en: "This video cannot play here. You can still send it: it will be changed to MP4.",
  },
};

export function VideoEditor({ uri, edit, onChange, isTelugu, disabled }: {
  uri: string;
  edit: FinishUploadDto;
  onChange: (edit: FinishUploadDto) => void;
  isTelugu: boolean;
  disabled: boolean;
}) {
  const [note, setNote] = useState("");
  const { element, currentTime, duration, failed } = useEditorVideo(uri);
  const ll = (key: keyof typeof L) => L[key][isTelugu ? "te" : "en"];
  const start = edit.trimStartSec ?? 0;
  const end = edit.trimEndSec ?? duration;

  function setTrim(next: FinishUploadDto, from: number, to: number) {
    if (to - from < MIN_CLIP_SEC) return setNote(ll("tooShort"));
    setNote("");
    onChange(next);
  }

  return (
    <View style={st.wrap}>
      <View style={st.video}>{element}</View>
      {failed ? (
        <Text style={st.help}>{ll("cannotPlay")}</Text>
      ) : (
        <>
          <Text style={st.help}>{ll("help")}</Text>
          <View style={st.row}>
            <Choice label={ll("start")} disabled={disabled} onPress={() => setTrim({ ...edit, trimStartSec: currentTime() }, currentTime(), end)} />
            <Choice label={ll("end")} disabled={disabled} onPress={() => setTrim({ ...edit, trimEndSec: currentTime() }, start, currentTime())} />
            <Choice label={ll("cover")} disabled={disabled} onPress={() => onChange({ ...edit, coverSec: currentTime() })} />
            <Choice label={ll("reset")} disabled={disabled || Object.keys(edit).length === 0} onPress={() => onChange({})} />
          </View>
          {duration > 0 ? (
            <Text style={st.summary}>
              {clock(start)} – {clock(end)} ({clock(end - start)})
              {edit.coverSec !== undefined ? ` · ${ll("cover")}: ${clock(edit.coverSec)}` : ""}
            </Text>
          ) : null}
          {note ? <Text style={st.note}>{note}</Text> : null}
        </>
      )}
    </View>
  );
}

function Choice({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [st.choice, { opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }]}
    >
      <Text style={st.choiceText}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  wrap: { gap: 10 },
  video: { width: "100%", height: 320, borderRadius: radius.lg, overflow: "hidden", backgroundColor: "#000" },
  help: { color: colors.textMuted, fontSize: 14, lineHeight: lh(14), fontFamily },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: "#fff",
  },
  choiceText: { color: colors.primary, fontSize: 14, fontWeight: "700", lineHeight: lh(14), fontFamily },
  summary: { color: colors.text, fontSize: 14, fontWeight: "700", lineHeight: lh(14), fontFamily },
  note: { color: "#B42318", fontSize: 14, lineHeight: lh(14), fontFamily },
});
