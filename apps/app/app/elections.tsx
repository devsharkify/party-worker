import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import type { ElectionView } from "@pw/shared";
import { useApi } from "../src/hooks";
import { ElectionCard } from "../src/components/election/ElectionCard";
import { ScreenHeader } from "../src/components/ScreenHeader";
import { StateView } from "../src/components/StateView";
import { colors } from "../src/theme";

export default function Elections() {
  const isTelugu = useTranslation().i18n.language !== "en";
  const say = (te: string, en: string) => (isTelugu ? te : en);
  const { data, loading, refreshing, error, reload, refresh } = useApi<ElectionView[]>("/elections");
  return (
    <View style={st.fill}>
      <ScreenHeader title={say("ఎన్నికలు", "Elections")} />
      {!data && loading ? (
        <ActivityIndicator color={colors.primary} style={st.wait} />
      ) : !data ? (
        <StateView tone="error" title={say("ఎన్నికలు లోడ్ కాలేదు", "Couldn’t load the elections")} message={error} retryLabel={say("మళ్లీ ప్రయత్నించండి", "Retry")} onRetry={reload} />
      ) : (
        <FlatList
          data={data}
          keyExtractor={(e) => e.id}
          contentContainerStyle={st.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
          renderItem={({ item }) => <ElectionCard election={item} isTelugu={isTelugu} />}
          ListEmptyComponent={
            <StateView
              title={say("ప్రస్తుతం ఎన్నికలు లేవు", "No elections right now")}
              message={say("పార్టీ కార్యాలయం చేర్చినప్పుడు ఇక్కడ కనిపిస్తాయి.", "They show up here when the party office adds one.")}
            />
          }
        />
      )}
    </View>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  wait: { marginTop: 60 },
  list: { padding: 16, paddingBottom: 48, gap: 12 },
});
