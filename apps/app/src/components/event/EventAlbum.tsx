import { useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { toast } from "sonner-native";
import type { EventAlbum as Album, EventPhotoView, MyEventPhotos } from "@pw/shared";
import { useAuth } from "../../auth/auth-context";
import { useApi } from "../../hooks";
import { colors, fontFamily, lh, radius } from "../../theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RemoteImage } from "../RemoteImage";

const PHOTO = 104;
const MAX_AT_ONCE = 20;

/** The event's photo album. Leaders add photos; everyone in the area can look. */
export function EventAlbum({ eventId, say }: { eventId: string; say: (te: string, en: string) => string }) {
  const { api } = useAuth();
  const router = useRouter();
  const { data: album, error, reload } = useApi<Album>(`/events/${eventId}/photos`);
  const { data: mine } = useApi<MyEventPhotos>("/me/event-photos");
  const [progress, setProgress] = useState<string>();
  const { top, bottom } = useSafeAreaInsets();
  const [openId, setOpenId] = useState<string>();

  async function add() {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsMultipleSelection: true, selectionLimit: MAX_AT_ONCE, quality: 0.8 });
    if (picked.canceled) return;
    const files = picked.assets.slice(0, MAX_AT_ONCE);
    let failed = 0;
    let reason = "";
    for (const [i, file] of files.entries()) {
      setProgress(`${i + 1} / ${files.length}`);
      try {
        await api<EventPhotoView>(`/events/${eventId}/photos`, { method: "POST", body: await photoForm(file) });
      } catch (e) {
        failed++;
        reason = (e as Error).message;
      }
    }
    setProgress(undefined);
    if (failed > 0) toast.error(`${say(`${failed} ఫోటోలు చేరలేదు.`, `${failed} of ${files.length} photos were not added.`)} ${reason}`);
    else toast.success(say("ఫోటోలు చేరాయి", "Photos added"));
    await reload();
  }

  async function remove(id: string) {
    try {
      await api(`/events/${eventId}/photos/${id}`, { method: "DELETE" });
      setOpenId(undefined);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  if (!album && error) {
    return (
      <Pressable accessibilityRole="button" onPress={() => void reload()} style={st.add}>
        <Text style={st.addText}>{say("ఆల్బమ్ లోడ్ కాలేదు. మళ్లీ ప్రయత్నించండి", "The photo album did not load. Try again")}</Text>
      </Pressable>
    );
  }
  if (!album || (album.photos.length === 0 && !album.canManage)) return null;
  const open = album.photos.find((p) => p.id === openId);
  return (
    <View style={st.section}>
      <Text style={st.heading}>{say("ఫోటో ఆల్బమ్", "Photo album")}</Text>
      {mine?.isAvailable && album.photos.length > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => router.push("/my-event-photos")} style={st.find}>
          <Text style={st.findText}>{say("నా ఫోటోలు కనుగొనండి", "Find my photos")}</Text>
        </Pressable>
      ) : null}
      {open ? (
        <Modal visible animationType="fade" onRequestClose={() => setOpenId(undefined)}>
        <View style={[st.big, { paddingTop: top + 12, paddingBottom: bottom + 12 }]}>
          <View style={{ flex: 1 }}>
            <RemoteImage uri={open.url} width="100%" height="100%" contentFit="contain" placeholderColor="#fff" />
          </View>
          <Pressable accessibilityRole="button" onPress={() => setOpenId(undefined)} style={st.add}>
            <Text style={st.addText}>{say("మూసివేయండి", "Close")}</Text>
          </Pressable>
          {album.canManage ? (
            <Pressable accessibilityRole="button" onPress={() => void remove(open.id)} style={st.add}>
              <Text style={[st.addText, { color: colors.danger }]}>{say("ఈ ఫోటో తొలగించండి", "Remove this photo")}</Text>
            </Pressable>
          ) : null}
        </View>
        </Modal>
      ) : null}
      <View style={st.grid}>
        {album.photos.map((p, i) => (
          <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`${say("ఫోటో", "Photo")} ${i + 1}`} onPress={() => setOpenId(p.id)}>
            <RemoteImage uri={p.url} width={PHOTO} height={PHOTO} radius={radius.sm} />
          </Pressable>
        ))}
      </View>
      {album.canManage ? (
        <Pressable accessibilityRole="button" disabled={progress !== undefined} onPress={() => void add()} style={st.add}>
          <Text style={st.addText}>{progress ? `${say("పంపుతోంది", "Sending")} ${progress}` : say("ఫోటోలు చేర్చండి", "Add photos")}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export async function photoForm(asset: ImagePicker.ImagePickerAsset): Promise<FormData> {
  const form = new FormData();
  if (Platform.OS === "web") form.append("file", asset.file ?? (await (await fetch(asset.uri)).blob()), "photo.jpg");
  // React Native reads the file from this shape itself.
  else form.append("file", { uri: asset.uri, name: "photo.jpg", type: asset.mimeType ?? "image/jpeg" } as unknown as Blob);
  return form;
}

const st = StyleSheet.create({
  section: { gap: 10 },
  heading: { fontSize: 17, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(17) },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  big: { flex: 1, gap: 10, paddingHorizontal: 16, backgroundColor: "#fff" },
  add: { minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.border },
  addText: { fontSize: 15, fontWeight: "700", color: colors.primary, fontFamily, lineHeight: lh(15) },
  find: { minHeight: 50, alignItems: "center", justifyContent: "center", borderRadius: radius.pill, backgroundColor: colors.gold },
  findText: { fontSize: 16, fontWeight: "700", color: colors.primaryDark, fontFamily, lineHeight: lh(16) },
});
