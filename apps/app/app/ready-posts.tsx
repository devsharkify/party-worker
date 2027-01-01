import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import type { ReadyPost } from "@pw/shared";
import { useApi } from "../src/hooks";
import { ReadyPostCard } from "../src/components/ReadyPostCard";
import { SkeletonBlock } from "../src/components/Skeleton";
import { StateView } from "../src/components/StateView";
import { colors, fontFamily, lh } from "../src/theme";

const L = {
  title: { te: "మీ కోసం సిద్ధం", en: "Ready for you" },
  intro: {
    te: "డిజిటల్ టీమ్ మీ బ్యానర్‌తో ఈ పోస్టులు సిద్ధం చేసింది. మీరు పోస్ట్ నొక్కితేనే అవి మీ ఖాతాలో వెళ్తాయి.",
    en: "The digital team made these with your own banner. They go on your account only when you tap Post.",
  },
  empty: { te: "ఇప్పుడు ఏ పోస్టూ లేదు", en: "No posts waiting" },
  emptyMsg: { te: "కొత్త పోస్ట్ సిద్ధమైనప్పుడు ఇక్కడ కనిపిస్తుంది.", en: "New posts from the digital team show up here." },
  loadFail: { te: "పోస్టులు లోడ్ కాలేదు", en: "Couldn’t load your posts" },
};

export default function ReadyPosts() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "en" ? "en" : "te";
  const { data, loading, refreshing, error, reload, refresh } = useApi<ReadyPost[]>("/ready-posts");
  const { at } = useLocalSearchParams<{ at?: string }>();
  useEffect(() => {
    if (at) void refresh();
  }, [at, refresh]);
  // The answer of a tap is newer than the list that was read before it.
  const [answer, setAnswer] = useState<{ after: ReadyPost[] | null; posts: ReadyPost[] }>();
  const [openId, setOpenId] = useState<string | null>();

  const posts = (answer && answer.after === data ? answer.posts : data) ?? [];
  const shownId = openId === undefined ? posts[0]?.creativeId : openId;

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: L.title[lang] }} />
      <KeyboardAvoidingView style={st.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {loading && !data ? (
          <View style={st.content}><SkeletonBlock width="100%" height={320} /></View>
        ) : error && !data ? (
          <StateView tone="error" title={L.loadFail[lang]} message={error} retryLabel={t("common.retry")} onRetry={reload} />
        ) : (
          <ScrollView
            contentContainerStyle={st.content}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
          >
            {posts.length ? <Text style={st.intro}>{L.intro[lang]}</Text> : <StateView title={L.empty[lang]} message={L.emptyMsg[lang]} />}
            {posts.map((post) => (
              <ReadyPostCard
                key={post.creativeId}
                post={post}
                isOpen={post.creativeId === shownId}
                onOpen={() => setOpenId(post.creativeId === shownId ? null : post.creativeId)}
                onChanged={(next) => setAnswer({ after: data, posts: next })}
                onStale={refresh}
              />
            ))}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  content: { width: "100%", maxWidth: 520, alignSelf: "center", padding: 16, paddingBottom: 48, gap: 14 },
  intro: { fontFamily, fontSize: 14, lineHeight: lh(14), color: colors.textMuted },
});
