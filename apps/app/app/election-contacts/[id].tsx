import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import type { ElectionContactView } from "@pw/shared";
import { useAuth } from "../../src/auth/auth-context";
import { ContactForm } from "../../src/components/election/ContactForm";
import { ContactRow } from "../../src/components/election/ContactRow";
import type { Say } from "../../src/components/election/election-text";
import { ScreenHeader } from "../../src/components/ScreenHeader";
import { StateView } from "../../src/components/StateView";
import { colors, fontFamily, lh, radius } from "../../src/theme";

interface Page {
  items: ElectionContactView[];
  total: number;
  page: number;
}
const SEARCH_WAIT_MS = 300;
const PAGE_SIZE = 50;

/** The people a worker talks to for an MLC election. Leaders see their whole area. */
export default function ElectionContacts() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api, loading: isSigningIn } = useAuth();
  const isTelugu = useTranslation().i18n.language !== "en";
  const say: Say = (te, en) => (isTelugu ? te : en);
  const [isAdding, setIsAdding] = useState(false);
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [list, setList] = useState<Page | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string>();
  const latest = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const load = useCallback(
    async (page: number, isMore = false) => {
      const turn = ++latest.current;
      setIsLoading(true);
      try {
        const next = await api<Page>(`/elections/${id}/contacts?page=${page}&q=${encodeURIComponent(q)}`);
        if (turn !== latest.current) return;
        // Someone added while scrolling moves the pages by one: never show a person twice.
        setList((old) => {
          if (!isMore || !old) return next;
          const shown = new Set(old.items.map((c) => c.id));
          return { ...next, items: [...old.items, ...next.items.filter((c) => !shown.has(c.id))] };
        });
        setError(undefined);
      } catch (e) {
        if (turn === latest.current) setError((e as Error).message);
      } finally {
        if (turn === latest.current) setIsLoading(false);
      }
    },
    [api, id, q],
  );

  useEffect(() => {
    setList(null);
    if (!isSigningIn) void load(1);
  }, [isSigningIn, load]);

  const edit = (change: (items: ElectionContactView[]) => ElectionContactView[], added = 0) =>
    setList((old) => (old ? { ...old, items: change(old.items), total: old.total + added } : old));
  const hasMore = list !== null && list.items.length < list.total;
  // Counted from what is shown, so removing someone never skips the next person.
  const nextPage = Math.floor((list?.items.length ?? 0) / PAGE_SIZE) + 1;

  return (
    <KeyboardAvoidingView style={st.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScreenHeader title={say("నా MLC జాబితా", "My MLC list")} />
      <FlatList
        data={list?.items ?? []}
        keyExtractor={(c) => c.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={st.list}
        refreshing={false}
        onRefresh={() => void load(1)}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (hasMore && !isLoading) void load(nextPage, true);
        }}
        ListHeaderComponent={
          <View style={st.header}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: isAdding }} onPress={() => setIsAdding((v) => !v)} style={st.add}>
              <Feather name={isAdding ? "x" : "user-plus"} size={18} color={colors.primaryDark} />
              <Text style={st.addText}>{isAdding ? say("మూసివేయండి", "Close") : say("ఒకరిని చేర్చండి", "Add a person")}</Text>
            </Pressable>
            {isAdding ? <ContactForm electionId={id} say={say} onAdded={(c) => edit((items) => [c, ...items], 1)} /> : null}
            <TextInput style={st.search} value={text} onChangeText={setText} placeholder={say("పేరు లేదా నంబర్ వెతకండి", "Search name or number")} placeholderTextColor={colors.textMuted} accessibilityLabel={say("వెతకండి", "Search")} />
            {list ? <Text style={st.total}>{list.total.toLocaleString("en-IN")} {say("మంది", list.total === 1 ? "person" : "people")}</Text> : null}
            {error && list ? <Text style={st.error}>{error}</Text> : null}
          </View>
        }
        renderItem={({ item }) => (
          <ContactRow
            contact={item}
            say={say}
            onChanged={(next) => edit((items) => items.map((c) => (c.id === next.id ? next : c)))}
            onRemoved={(gone) => edit((items) => items.filter((c) => c.id !== gone), -1)}
          />
        )}
        ListEmptyComponent={
          error && !list ? (
            <StateView tone="error" title={error} retryLabel={say("మళ్లీ ప్రయత్నించండి", "Retry")} onRetry={() => void load(1)} />
          ) : !list ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
          ) : (
            <StateView
              title={q ? say("ఎవరూ దొరకలేదు", "Nobody found") : say("ఇంకా ఎవరూ లేరు", "Nobody here yet")}
              message={q ? undefined : say("మీకు తెలిసిన ఓటర్లను చేర్చండి.", "Start with the voters you know.")}
            />
          )
        }
      />
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
  list: { padding: 16, paddingBottom: 60, gap: 10 },
  header: { gap: 12 },
  add: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 50, borderRadius: radius.pill, backgroundColor: colors.gold },
  addText: { fontSize: 16, fontWeight: "700", color: colors.primaryDark, fontFamily, lineHeight: lh(16) },
  search: { minHeight: 46, borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 16, fontSize: 15, color: colors.text, fontFamily },
  total: { fontSize: 13, fontWeight: "600", color: colors.textMuted, fontFamily, lineHeight: lh(13) },
  error: { fontSize: 14, color: colors.danger, fontFamily, lineHeight: lh(14) },
});
