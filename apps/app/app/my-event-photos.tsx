import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { useTranslation } from "react-i18next";
import { toast } from "sonner-native";
import type { MyEventPhotos } from "@pw/shared";
import { useAuth } from "../src/auth/auth-context";
import { useApi } from "../src/hooks";
import { photoForm } from "../src/components/event/EventAlbum";
import { RemoteImage } from "../src/components/RemoteImage";
import { ScreenHeader } from "../src/components/ScreenHeader";
import { StateView } from "../src/components/StateView";
import { PrimaryButton } from "../src/components/ui";
import { formatWhen } from "../src/event-date";
import { colors, fontFamily, lh, radius } from "../src/theme";

/** A member's own event photos, found by face, and only after they say yes. */
export default function MyPhotos() {
  const { api } = useAuth();
  const isTelugu = useTranslation().i18n.language !== "en";
  const say = (te: string, en: string) => (isTelugu ? te : en);
  const { data, loading, refreshing, error, reload, refresh } = useApi<MyEventPhotos>("/me/event-photos");
  const [isBusy, setIsBusy] = useState(false);

  async function run(work: () => Promise<unknown>, done: string) {
    setIsBusy(true);
    try {
      await work();
      toast.success(done);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setIsBusy(false);
    }
  }

  async function agree() {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== "granted") return void toast.error(say("కెమెరా అనుమతి కావాలి", "The camera is not allowed for this app"));
    const shot = await ImagePicker.launchCameraAsync({ cameraType: ImagePicker.CameraType.front, quality: 0.8 });
    const asset = shot.canceled ? null : shot.assets[0];
    if (!asset) return;
    await run(
      async () => api("/me/event-photos/face?agreed=true", { method: "POST", body: await photoForm(asset) }),
      say("వెతుకుతున్నాం. కొద్దిసేపటి తర్వాత కిందికి లాగండి.", "Looking now. Pull down in a few minutes."),
    );
  }

  return (
    <View style={st.fill}>
      <ScreenHeader title={say("నా ఫోటోలు", "My photos")} />
      {!data ? (
        error && !loading ? <StateView tone="error" title={error} retryLabel={say("మళ్లీ ప్రయత్నించండి", "Retry")} onRetry={reload} /> : <ActivityIndicator color={colors.primary} style={{ marginTop: 60 }} />
      ) : !data.isAvailable ? (
        <StateView title={say("ఇది ఇంకా ప్రారంభం కాలేదు", "This is not switched on yet")} />
      ) : (
        <ScrollView contentContainerStyle={st.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}>
          {data.hasAgreed ? (
            <>
              {data.events.length === 0 ? (
                <StateView title={say("ఇంకా ఫోటోలు దొరకలేదు", "No photos of you yet")} message={say("మీరు హాజరైన కార్యక్రమాల ఆల్బమ్‌లలో వెతుకుతాం.", "We look in the albums of events you checked in to.")} />
              ) : null}
              {data.events.map((e) => (
                <View key={e.id} style={st.event}>
                  <Text style={st.title}>{e.title}</Text>
                  <Text style={st.when}>{formatWhen(e.startsAt, isTelugu)}</Text>
                  {e.photos.map((p) => <RemoteImage key={p.id} uri={p.url} width="100%" height={240} radius={radius.md} contentFit="contain" placeholderColor={colors.bgDeep} />)}
                </View>
              ))}
              <PrimaryButton title={say("మళ్లీ వెతకండి", "Look again")} loading={isBusy} onPress={() => void run(() => api("/me/event-photos/look-again", { method: "POST" }), say("వెతుకుతున్నాం", "Looking now"))} />
              <Pressable accessibilityRole="button" disabled={isBusy} style={st.stop} onPress={() => void run(() => api("/me/event-photos/face", { method: "DELETE" }), say("తొలగించబడింది", "Deleted"))}>
                <Text style={st.stopText}>{say("ఆపివేసి నా ముఖ వివరాలు తొలగించండి", "Stop, and delete my face details")}</Text>
              </Pressable>
            </>
          ) : (
            <View style={st.event}>
              <Text style={st.title}>{say("మీరు ఉన్న ఫోటోలు కనుగొందాం", "Find the photos you are in")}</Text>
              <Text style={st.text}>{say("ఒక సెల్ఫీ తీయండి. మీరు హాజరైన కార్యక్రమాల ఫోటోలలో మీ ముఖాన్ని పోల్చుతాం.", "Take one selfie. We compare your face with photos of events you checked in to.")}</Text>
              <Text style={st.text}>{say("సెల్ఫీని ఉంచుకోము. మీ ముఖాన్ని వివరించే సంఖ్యలు మాత్రమే పార్టీ సర్వర్‌లో ఉంటాయి. ఎప్పుడైనా తొలగించవచ్చు.", "The selfie is not kept. Only numbers that describe your face stay on the party's server. You can delete them any time.")}</Text>
              <PrimaryButton title={say("ఒప్పుకుంటున్నాను, సెల్ఫీ తీయండి", "I agree, take a selfie")} loading={isBusy} onPress={() => void agree()} />
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 48, gap: 20 },
  event: { gap: 10 },
  title: { fontSize: 19, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(19) },
  when: { fontSize: 13, color: colors.textMuted, fontFamily, lineHeight: lh(13) },
  text: { fontSize: 16, color: colors.text, fontFamily, lineHeight: lh(16) },
  stop: { minHeight: 48, alignItems: "center", justifyContent: "center" },
  stopText: { fontSize: 15, fontWeight: "700", color: colors.danger, fontFamily, lineHeight: lh(15) },
});
