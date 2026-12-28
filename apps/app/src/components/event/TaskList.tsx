import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import type { EventDetail } from "@pw/shared";
import { isOver } from "../../event-date";
import { colors } from "../../theme";
import { AddButton, Field, part, RemoveButton, Section } from "./parts";
import { useEventAction } from "./useEventAction";

/** The leader's to-do list before the event. */
export function TaskList({ event, isTelugu, onChanged }: { event: EventDetail; isTelugu: boolean; onChanged: () => Promise<void> | void }) {
  const say = (te: string, en: string) => (isTelugu ? te : en);
  const { run, isBusy } = useEventAction(event.id, onChanged);
  const [title, setTitle] = useState("");
  const [owner, setOwner] = useState("");
  const canEdit = !event.isCancelled && !isOver(event.startsAt);
  if (!canEdit && event.tasks.length === 0) return null;
  const doneCount = event.tasks.filter((t) => t.done).length;

  async function add() {
    if (!title.trim()) return;
    if (!(await run("tasks", "POST", { title: title.trim(), ...(owner.trim() ? { owner: owner.trim() } : {}) }))) return;
    setTitle("");
    setOwner("");
  }

  return (
    <Section title={`${say("ప్లానింగ్", "Planning")}${event.tasks.length > 0 ? `  ${doneCount}/${event.tasks.length}` : ""}`}>
      {event.tasks.map((t) => (
        <View key={t.id} style={part.row}>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: t.done }}
            accessibilityLabel={t.title}
            disabled={isBusy || !canEdit}
            onPress={() => void run(`tasks/${t.id}`, "PATCH", { done: !t.done })}
            style={st.tick}
          >
            <Feather name={t.done ? "check-square" : "square"} size={24} color={t.done ? colors.success : colors.textMuted} />
          </Pressable>
          <View style={part.words}>
            <Text style={[part.name, t.done && st.done]}>{t.title}</Text>
            {t.owner ? <Text style={part.meta}>{t.owner}</Text> : null}
          </View>
          {canEdit ? <RemoveButton label={`${say("తీసివేయండి", "Remove")} ${t.title}`} onPress={() => void run(`tasks/${t.id}`, "DELETE")} /> : null}
        </View>
      ))}
      {canEdit ? <View style={part.form}>
        <Field value={title} onChangeText={setTitle} placeholder={say("పని (ఉదా: మైక్, కుర్చీలు)", "Work (example: Mic and chairs)")} maxLength={160} />
        <Field value={owner} onChangeText={setOwner} placeholder={say("ఎవరు చేస్తారు (ఐచ్ఛికం)", "Who will do it (optional)")} maxLength={80} />
        <AddButton label={say("పని చేర్చండి", "Add work")} onPress={() => void add()} isBusy={isBusy} />
      </View> : null}
    </Section>
  );
}

const st = StyleSheet.create({
  tick: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  done: { color: colors.textMuted, textDecorationLine: "line-through" },
});
