import { useEffect, useRef } from "react";
import {
  Animated,
  Dimensions,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../auth/auth-context";
import { useDrawer } from "../context/drawer-context";
import { LanguageSwitch } from "./LanguageSwitch";
import { RemoteImage } from "./RemoteImage";
import { colors, fontFamily, lh, radius } from "../theme";

const SCREEN_W = Dimensions.get("window").width;
const DRAWER_W = Math.min(300, SCREEN_W * 0.8);

type FeatherName = React.ComponentProps<typeof Feather>["name"];

interface DrawerItem {
  label: string;
  labelTe: string;
  icon: FeatherName;
  href: string;
}

const ITEMS: DrawerItem[] = [
  { label: "Updates", labelTe: "అప్‌డేట్లు", icon: "bell", href: "/(tabs)/updates" },
  { label: "Grievances", labelTe: "ఫిర్యాదులు", icon: "alert-circle", href: "/(tabs)/grievances" },
  { label: "Elections", labelTe: "ఎన్నికలు", icon: "check-square", href: "/elections" },
  { label: "Voter Roll", labelTe: "ఓటర్ల జాబితా", icon: "list", href: "/voters" },
  { label: "Ready for you", labelTe: "మీ కోసం సిద్ధం", icon: "send", href: "/ready-posts" },
  { label: "My Videos", labelTe: "నా వీడియోలు", icon: "film", href: "/my-videos" },
  { label: "Submit Content", labelTe: "కంటెంట్ పంపండి", icon: "upload", href: "/submit-content" },
  { label: "My Submissions", labelTe: "నా సమర్పణలు", icon: "inbox", href: "/my-submissions" },
  { label: "Profile", labelTe: "ప్రొఫైల్", icon: "user", href: "/(tabs)/profile" },
];

const TEAM_ITEM: DrawerItem = { label: "My Team", labelTe: "నా బృందం", icon: "users", href: "/(tabs)/team" };

/** Leader-only drawer entries (shown when the role can review). */
const LEADER_ITEMS: DrawerItem[] = [
  { label: "Booth Health", labelTe: "బూత్ హెల్త్", icon: "activity", href: "/booth-health" },
  { label: "Panna Coverage", labelTe: "పన్నా కవరేజ్", icon: "grid", href: "/panna/coverage" },
  { label: "Assign Voters", labelTe: "ఓటర్లు కేటాయించు", icon: "user-check", href: "/panna/assign" },
  { label: "Review Submissions", labelTe: "సమర్పణల సమీక్ష", icon: "check-square", href: "/review-submissions" },
  { label: "Invite via Link", labelTe: "లింక్ ద్వారా ఆహ్వానం", icon: "user-plus", href: "/invite" },
  { label: "Field Team", labelTe: "ఫీల్డ్ టీమ్", icon: "map-pin", href: "/field-team" },
];

const REVIEWER_ROLES = new Set([
  "booth_leader",
  "mandal_leader",
  "constituency_leader",
  "district_leader",
  "state_admin",
  "hq_admin",
]);

export function AppDrawer() {
  const { isOpen, close } = useDrawer();
  const { user } = useAuth();
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();
  const te = useTranslation().i18n.language !== "en";
  const slideX = useRef(new Animated.Value(-DRAWER_W)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isOpen) {
      Animated.parallel([
        Animated.spring(slideX, { toValue: 0, useNativeDriver: true, bounciness: 0, speed: 14 }),
        Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(slideX, { toValue: -DRAWER_W, duration: 220, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }),
      ]).start();
    }
  }, [isOpen, slideX, opacity]);

  function navigate(href: string) {
    close();
    setTimeout(() => router.push(href as never), 50);
  }

  return (
    <View style={[StyleSheet.absoluteFill, { pointerEvents: isOpen ? "auto" : "none" } as never]}>
      {isOpen ? <StatusBar style="light" /> : null}
      {/* Scrim */}
      <Animated.View style={[st.scrim, { opacity }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
      </Animated.View>

      {/* Drawer panel */}
      <Animated.View style={[st.panel, { transform: [{ translateX: slideX }] }]}>
        {/* User card at top */}
        <View style={st.userCard}>
          {user?.photoUrl ? (
            <RemoteImage uri={user.photoUrl} width={52} height={52} radius={26} placeholderColor={colors.primaryDark} />
          ) : (
            <View style={st.avatarCircle}>
              <Text style={st.avatarInitial}>{user?.name?.charAt(0)?.toUpperCase() ?? "?"}</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={st.userName} numberOfLines={1}>{user?.name ?? "—"}</Text>
            <Text style={st.userRole} numberOfLines={1}>{user?.orgUnitName ?? user?.role ?? ""}</Text>
          </View>
        </View>


        {/* Nav items */}
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 8 }}>
        {[...(user?.isLeader ? [TEAM_ITEM] : []), ...ITEMS, ...(user && REVIEWER_ROLES.has(user.role) ? LEADER_ITEMS : [])].map((item) => (
          <Pressable
            key={item.href}
            onPress={() => navigate(item.href)}
            style={({ pressed }) => [st.item, pressed && st.itemPressed]}
          >
            <View style={st.itemIcon}>
              <Feather name={item.icon} size={18} color={colors.primary} />
            </View>
            <Text style={st.itemLabel}>{te ? item.labelTe : item.label}</Text>
            <Feather name="chevron-right" size={16} color={colors.textMuted} />
          </Pressable>
        ))}
        </ScrollView>
        <View style={[st.footer, { paddingBottom: Math.max(bottom, 12) }]}>
          <LanguageSwitch />
        </View>
      </Animated.View>
    </View>
  );
}

const st = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(10,21,53,0.45)" },
  panel: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: DRAWER_W,
    backgroundColor: colors.bg,
    borderTopRightRadius: radius.xl,
    borderBottomRightRadius: radius.xl,
    overflow: "hidden",
  },
  userCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingBottom: 22,
    paddingTop: 60,
    backgroundColor: colors.primaryDark,
  },
  footer: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, paddingHorizontal: 16 },
  avatarCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: { color: "#fff", fontSize: 20, fontWeight: "700", fontFamily, lineHeight: lh(20) },
  userName: { color: "#fff", fontSize: 18, fontWeight: "700", fontFamily, lineHeight: lh(18) },
  userRole: { color: colors.textMutedOnDark, fontSize: 13, fontFamily, lineHeight: lh(13) },
  item: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingVertical: 10 },
  itemPressed: { backgroundColor: colors.bgDeep },
  itemIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  itemLabel: { flex: 1, color: colors.text, fontSize: 16, fontWeight: "600", fontFamily, lineHeight: lh(16) },
});
