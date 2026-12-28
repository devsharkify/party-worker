import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import type { LeagueMember, LeagueTeam, TeamLeague as League } from "@pw/shared";
import { useApi } from "../hooks";
import { colors, fontFamily, lh, radius } from "../theme";
import { RemoteImage } from "./RemoteImage";
import { RowSkeleton } from "./Skeleton";
import { StateView } from "./StateView";

const MEDAL = [colors.gold, "#C5CCDA", "#DDA777"] as const;
const num = (n: number) => n.toLocaleString("en-IN");

function words(isTelugu: boolean) {
  return isTelugu
    ? {
        inCharge: "ఇన్‌ఛార్జ్", noLeader: "ఇంకా నాయకుడు లేరు", workers: "సభ్యులు", active: "యాక్టివ్", event: "కార్యక్రమం", events: "కార్యక్రమాలు", points: "పాయింట్లు",
        teams: "టీమ్‌ల పోటీ, ఈ వారం", people: "ఈ టీమ్ సభ్యులు", mine: "మీ టీమ్", failed: "టీమ్‌లు లోడ్ కాలేదు", retry: "మళ్లీ ప్రయత్నించండి",
        empty: "ఇక్కడ ఇంకా టీమ్‌లు లేవు", first: "మొదటి స్థానం", behind: (n: number) => `పై టీమ్ కంటే ${num(n)} వెనుక`,
      }
    : {
        inCharge: "In charge", noLeader: "No leader yet", workers: "people", active: "active", event: "event", events: "events", points: "points",
        teams: "Team race this week", people: "People in this team", mine: "Your team", failed: "Couldn't load the teams", retry: "Retry",
        empty: "No teams here yet", first: "In the lead", behind: (n: number) => `${num(n)} behind the team above`,
      };
}
type Words = ReturnType<typeof words>;

/** Leaders and their teams, ranked. Tap a team to see the teams and people below it. */
export function TeamLeague({ bottomSpace }: { bottomSpace: number }) {
  const w = words(useTranslation().i18n.language !== "en");
  const [unitId, setUnitId] = useState<string | null>(null);
  const { data, loading, refreshing, error, reload, refresh } = useApi<League>(`/team/league${unitId ? `?unitId=${unitId}` : ""}`);

  if (!data) {
    return error && !loading ? (
      <StateView tone="error" title={w.failed} message={error} retryLabel={w.retry} onRetry={reload} />
    ) : (
      <View style={st.content}>{[0, 1, 2, 3].map((i) => <RowSkeleton key={i} />)}</View>
    );
  }

  const { area, path, teams, members } = data;
  const best = Math.max(1, ...teams.map((t) => t.weeklyPoints));
  return (
    <ScrollView
      contentContainerStyle={[st.content, { paddingBottom: bottomSpace }]}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
    >
      {path.length > 0 ? (
        <View style={st.path}>
          {path.map((p) => (
            <Pressable key={p.unitId} onPress={() => setUnitId(p.unitId)} accessibilityRole="button" style={({ pressed }) => [st.pathItem, pressed && { opacity: 0.6 }]}>
              <Feather name="chevron-left" size={16} color={colors.primary} />
              <Text style={st.pathText}>{p.unitName}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={st.hero}>
        <View style={st.heroTop}>
          <RemoteImage uri={area.leader?.photoUrl} width={64} height={64} radius={32} placeholderColor={colors.borderOnDark} />
          <View style={st.grow}>
            <Text style={st.heroArea}>{area.unitName}</Text>
            <Text style={st.heroName}>{area.leader?.name ?? w.noLeader}</Text>
            {area.leader ? <Text style={st.heroRole}>{w.inCharge}</Text> : null}
          </View>
        </View>
        <View style={st.heroStats}>
          <Stat value={area.memberCount} label={w.workers} />
          <Stat value={area.activeMembers} label={w.active} />
          <Stat value={area.eventsHeld} label={w.events} />
          <Stat value={area.weeklyPoints} label={w.points} />
        </View>
      </View>

      {teams.length > 0 ? <Text style={st.heading}>{w.teams}</Text> : null}
      {teams.map((team) => (
        <TeamRow key={team.unitId} team={team} share={team.weeklyPoints / best} w={w} onOpen={() => setUnitId(team.unitId)} />
      ))}

      {teams.length === 0 && members.length > 0 ? (
        <>
          <Text style={st.heading}>{w.people}</Text>
          {members.map((m) => <MemberRow key={m.userId} member={m} w={w} />)}
        </>
      ) : null}
      {teams.length === 0 && members.length === 0 ? <StateView title={w.empty} /> : null}
    </ScrollView>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View style={st.stat}>
      <Text style={st.statValue}>{num(value)}</Text>
      <Text style={st.statLabel}>{label}</Text>
    </View>
  );
}

function Place({ rank, hasPoints }: { rank: number; hasPoints: boolean }) {
  const medal = hasPoints ? MEDAL[rank - 1] : undefined;
  return (
    <View style={[st.place, medal ? { backgroundColor: medal } : null]}>
      <Text style={st.placeText}>{rank}</Text>
    </View>
  );
}

function TeamRow({ team, share, w, onOpen }: { team: LeagueTeam; share: number; w: Words; onOpen: () => void }) {
  const isFirst = team.rank === 1 && team.weeklyPoints > 0;
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`${team.rank}. ${team.unitName}, ${team.leader?.name ?? w.noLeader}, ${team.weeklyPoints} ${w.points}`}
      style={({ pressed }) => [st.team, team.isMine && st.teamMine, pressed && { opacity: 0.8 }]}
    >
      <View style={st.teamTop}>
        <Place rank={team.rank} hasPoints={team.weeklyPoints > 0} />
        <RemoteImage uri={team.leader?.photoUrl} width={48} height={48} radius={24} placeholderColor={colors.bgDeep} />
        <View style={st.grow}>
          <Text style={st.teamLeader}>{team.leader?.name ?? w.noLeader}</Text>
          <Text style={st.teamArea}>{team.unitName}{team.isMine ? `  ·  ${w.mine}` : ""}</Text>
        </View>
        <View style={st.pointsCol}>
          <Text style={st.points}>{num(team.weeklyPoints)}</Text>
          <Text style={st.pointsLabel}>{w.points}</Text>
        </View>
      </View>
      <View style={st.track}>
        <View style={[st.fill, { width: `${Math.round(share * 100)}%` as `${number}%` }, isFirst && { backgroundColor: colors.gold }]} />
      </View>
      <View style={st.teamFoot}>
        <Text style={st.meta}>{team.activeMembers}/{team.memberCount} {w.active}  ·  {team.eventsHeld} {team.eventsHeld === 1 ? w.event : w.events}</Text>
        <Text style={[st.meta, isFirst && st.lead]}>{isFirst ? w.first : team.pointsBehind > 0 ? w.behind(team.pointsBehind) : ""}</Text>
      </View>
    </Pressable>
  );
}

function MemberRow({ member: m, w }: { member: LeagueMember; w: Words }) {
  return (
    <View style={st.member}>
      <Place rank={m.rank} hasPoints={m.weeklyPoints > 0} />
      <RemoteImage uri={m.photoUrl} width={42} height={42} radius={21} placeholderColor={colors.bgDeep} />
      <View style={st.grow}>
        <Text style={st.teamLeader}>{m.name}</Text>
        {m.isLeader ? <Text style={st.teamArea}>{w.inCharge}</Text> : null}
      </View>
      <Text style={st.points}>{num(m.weeklyPoints)}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 4 },
  grow: { flex: 1 },
  path: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, marginBottom: 4 },
  pathItem: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 40 },
  pathText: { fontSize: 14, fontWeight: "700", color: colors.primary, fontFamily, lineHeight: lh(14) },

  hero: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: 16 },
  heroTop: { flexDirection: "row", alignItems: "center", gap: 14 },
  heroArea: { fontSize: 22, fontWeight: "700", color: "#fff", fontFamily, lineHeight: lh(22) },
  heroName: { fontSize: 16, fontWeight: "700", color: colors.gold, fontFamily, lineHeight: lh(16) },
  heroRole: { fontSize: 12, color: colors.textMutedOnDark, fontFamily, lineHeight: lh(12) },
  heroStats: { flexDirection: "row", marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.borderOnDark },
  stat: { flex: 1, alignItems: "center" },
  statValue: { fontSize: 18, fontWeight: "700", color: "#fff", fontFamily, lineHeight: lh(18) },
  statLabel: { fontSize: 12, color: colors.textMutedOnDark, fontFamily, lineHeight: lh(12) },

  heading: { fontSize: 17, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(17), marginTop: 18, marginBottom: 8 },
  team: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: 14, marginBottom: 10, backgroundColor: colors.card },
  teamMine: { borderColor: colors.primary, borderWidth: 2 },
  teamTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  place: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: colors.bgDeep },
  placeText: { fontSize: 14, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(14) },
  teamLeader: { fontSize: 16, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(16) },
  teamArea: { fontSize: 13, color: colors.textMuted, fontFamily, lineHeight: lh(13) },
  pointsCol: { alignItems: "flex-end" },
  points: { fontSize: 18, fontWeight: "700", color: colors.primary, fontFamily, lineHeight: lh(18) },
  pointsLabel: { fontSize: 12, color: colors.textMuted, fontFamily, lineHeight: lh(12) },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.bgDeep, marginTop: 10, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4, backgroundColor: colors.primary },
  teamFoot: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", columnGap: 10, marginTop: 6 },
  meta: { fontSize: 12, color: colors.textMuted, fontFamily, lineHeight: lh(12) },
  lead: { color: colors.goldDark, fontWeight: "700" },
  member: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
});
