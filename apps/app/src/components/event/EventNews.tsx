import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Feather } from "@expo/vector-icons";
import { toast } from "sonner-native";
import type { EventDetail } from "@pw/shared";
import { useAuth } from "../../auth/auth-context";
import { formatWhen } from "../../event-date";
import { colors, fontFamily, lh, radius } from "../../theme";
import { RemoteImage } from "../RemoteImage";
import { AddButton, Field, part, RemoveButton, Section } from "./parts";
import { useEventAction } from "./useEventAction";

const PICTURE = 88;

/** News the leader publishes about the event; it also appears in the area's News list. */
export function EventNews({ event, isTelugu, onChanged }: { event: EventDetail; isTelugu: boolean; onChanged: () => Promise<void> | void }) {
  const say = (te: string, en: string) => (isTelugu ? te : en);
  const { api } = useAuth();
  const { run, isBusy } = useEventAction(event.id, onChanged);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [imageKey, setImageKey] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  if (!event.canManage && event.posts.length === 0) return null;

  async function pickPhoto() {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7 });
    const asset = picked.canceled ? undefined : picked.assets[0];
    if (!asset) return;
    setIsUploading(true);
    try {
      const form = new FormData();
      if (Platform.OS === "web") form.append("file", asset.file ?? (await (await fetch(asset.uri)).blob()), "event.jpg");
      // React Native's own file shape, which the web types do not know.
      else form.append("file", { uri: asset.uri, name: "event.jpg", type: asset.mimeType ?? "image/jpeg" } as unknown as Blob);
      setImageKey((await api<{ key: string }>("/creatives/upload", { method: "POST", body: form })).key);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setIsUploading(false);
    }
  }

  async function publish() {
    if (!title.trim() || !body.trim()) return void toast.error(say("శీర్షిక, వార్త రెండూ రాయండి.", "Write both the headline and the news."));
    if (!(await run("posts", "POST", { title: title.trim(), body: body.trim(), ...(imageKey ? { imageKey } : {}) }))) return;
    setTitle("");
    setBody("");
    setImageKey(null);
  }

  return (
    <Section title={say("కార్యక్రమ వార్తలు", "Event news")}>
      {event.posts.map((p) => (
        <View key={p.id} style={part.row}>
          {p.imageUrl ? <RemoteImage uri={p.imageUrl} width={PICTURE} height={PICTURE} radius={radius.sm} /> : null}
          <View style={part.words}>
            <Text style={part.name}>{p.title}</Text>
            <Text style={part.meta}>{p.body}</Text>
            <Text style={part.meta}>{formatWhen(p.publishedAt, isTelugu)}</Text>
          </View>
          {event.canManage ? <RemoveButton label={`${say("తీసివేయండి", "Remove")} ${p.title}`} onPress={() => void run(`posts/${p.id}`, "DELETE")} /> : null}
        </View>
      ))}
      {event.canManage ? (
        <View style={part.form}>
          <Field value={title} onChangeText={setTitle} placeholder={say("శీర్షిక", "Headline")} maxLength={200} />
          <Field value={body} onChangeText={setBody} placeholder={say("ఏమి జరిగింది?", "What happened?")} maxLength={3000} multiline style={st.tall} />
          <Pressable accessibilityRole="button" disabled={isUploading} onPress={() => void pickPhoto()} style={st.photo}>
            <Feather name={imageKey ? "check" : "image"} size={16} color={colors.primary} />
            <Text style={st.photoText}>{isUploading ? say("అప్‌లోడ్ అవుతోంది...", "Uploading...") : imageKey ? say("ఫోటో చేర్చబడింది", "Photo added") : say("ఫోటో చేర్చండి", "Add photo")}</Text>
          </Pressable>
          <AddButton label={say("వార్త ప్రచురించండి", "Publish news")} onPress={() => void publish()} isBusy={isBusy || isUploading} />
        </View>
      ) : null}
    </Section>
  );
}

const st = StyleSheet.create({
  tall: { minHeight: 84, textAlignVertical: "top" },
  photo: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 46, borderRadius: radius.md, borderWidth: 1, borderColor: colors.primary },
  photoText: { fontSize: 14, fontWeight: "700", color: colors.primary, fontFamily, lineHeight: lh(14) },
});
