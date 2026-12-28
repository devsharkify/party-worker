import React from "react";
import { useWindowDimensions, View } from "react-native";
import { Redirect, Tabs } from "expo-router";
import { useTranslation } from "react-i18next";
import {
  type Icon as PhosphorIcon,
  HouseLine,
  Trophy,
  Users,
  Calendar,
  Newspaper,
} from "phosphor-react-native";
import { useAuth } from "../../src/auth/auth-context";
import { DrawerProvider } from "../../src/context/drawer-context";
import { AppHeader } from "../../src/components/AppHeader";
import { GlassBackground, TAB_BAR_HEIGHT, TAB_BAR_RADIUS, useTabBarOffset } from "../../src/components/GlassTabBar";
import { AppDrawer } from "../../src/components/AppDrawer";
import { colors, fontFamily } from "../../src/theme";

function makeHeader(title: string) {
  return function Header() {
    return <AppHeader title={title} />;
  };
}

function TabIcon({ icon: Icon, focused, color }: { icon: PhosphorIcon; focused: boolean; color: string }) {
  return <Icon weight={focused ? "fill" : "regular"} size={24} color={color} />;
}

/** Dark enough to read when a navy card passes under the glass. */
const INACTIVE = "#3F485E";
const MAX_BAR_WIDTH = 460;

export default function TabsLayout() {
  const { t, i18n } = useTranslation();
  const { user, loading } = useAuth();
  const offset = useTabBarOffset();
  const { width } = useWindowDimensions();
  const side = Math.max(12, (width - MAX_BAR_WIDTH) / 2);

  if (!loading && !user) return <Redirect href="/login" />;

  const lang = i18n.language as "te" | "en";

  return (
    <DrawerProvider>
      <View style={{ flex: 1 }}>
        <Tabs
          screenOptions={{
            headerShown: true,
            tabBarActiveTintColor: colors.primary,
            tabBarInactiveTintColor: INACTIVE,
            tabBarActiveBackgroundColor: "rgba(26, 53, 128, 0.12)",
            sceneStyle: { backgroundColor: colors.bg },
            tabBarBackground: () => <GlassBackground />,
            tabBarLabelPosition: "below-icon",
            tabBarHideOnKeyboard: true,
            tabBarStyle: {
              position: "absolute",
              bottom: offset,
              marginHorizontal: side,
              height: TAB_BAR_HEIGHT,
              paddingTop: 0,
              paddingBottom: 0,
              paddingHorizontal: 6,
              backgroundColor: "transparent",
              borderTopWidth: 0,
              elevation: 0,
            },
            tabBarItemStyle: {
              marginVertical: 6,
              paddingVertical: 0,
              paddingHorizontal: 0,
              borderRadius: TAB_BAR_RADIUS - 6,
              overflow: "hidden",
            },
            tabBarIconStyle: { height: 25 },
            tabBarLabelStyle: { fontSize: 12, fontWeight: "600", fontFamily, lineHeight: 18, height: 19 },
          }}
        >
          {/* ── The same 5 tabs for every role; role-only pages live in the drawer ── */}
          <Tabs.Screen
            name="feed"
            options={{
              title: t("feed.title"),
              tabBarIcon: ({ focused, color }) => (
                <TabIcon icon={HouseLine} focused={focused} color={color} />
              ),
              header: makeHeader(t("feed.title")),
            }}
          />
          <Tabs.Screen
            name="news"
            options={{
              title: lang === "te" ? "వార్తలు" : "News",
              tabBarIcon: ({ focused, color }) => (
                <TabIcon icon={Newspaper} focused={focused} color={color} />
              ),
              header: makeHeader(lang === "te" ? "వార్తలు" : "News"),
            }}
          />
          <Tabs.Screen
            name="events"
            options={{
              title: t("events.title"),
              tabBarIcon: ({ focused, color }) => (
                <TabIcon icon={Calendar} focused={focused} color={color} />
              ),
              header: makeHeader(t("events.title")),
            }}
          />
          <Tabs.Screen
            name="leaderboard"
            options={{
              title: t("leaderboard.title"),
              // The full word does not fit on a small phone.
              tabBarLabel: lang === "te" ? "ర్యాంక్" : "Rank",
              tabBarIcon: ({ focused, color }) => (
                <TabIcon icon={Trophy} focused={focused} color={color} />
              ),
              header: makeHeader(t("leaderboard.title")),
            }}
          />
          <Tabs.Screen
            name="panna"
            options={{
              title: lang === "te" ? "నా ఓటర్లు" : "My Voters",
              tabBarLabel: lang === "te" ? "ఓటర్లు" : "Voters",
              tabBarIcon: ({ focused, color }) => (
                <TabIcon icon={Users} focused={focused} color={color} />
              ),
              header: makeHeader(lang === "te" ? "నా ఓటర్లు" : "My Voters"),
            }}
          />

          {/* ── Hidden from tab bar — accessible via drawer ── */}
          <Tabs.Screen
            name="team"
            options={{
              href: null,
              header: makeHeader(lang === "te" ? "నా బృందం" : "My Team"),
            }}
          />
          <Tabs.Screen
            name="updates"
            options={{
              href: null,
              header: makeHeader(lang === "te" ? "అప్‌డేట్లు" : "Updates"),
            }}
          />
          <Tabs.Screen
            name="grievances"
            options={{
              href: null,
              header: makeHeader(t("grievances.title")),
            }}
          />
          <Tabs.Screen
            name="profile"
            options={{
              href: null,
              header: makeHeader(t("profile.title")),
            }}
          />
        </Tabs>

        {/* Drawer overlay — sits above tabs + tab bar */}
        <AppDrawer />
      </View>
    </DrawerProvider>
  );
}
