import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../auth/auth-context";
import { useDrawer } from "../context/drawer-context";
import { RemoteImage } from "./RemoteImage";
import { TRSLogo } from "./TRSLogo";
import { colors, fontFamily, HEADER_TOP_GAP, lh } from "../theme";

export function AppHeader({ title }: { title?: string }) {
  const { top } = useSafeAreaInsets();
  const { toggle } = useDrawer();
  const { user } = useAuth();
  const router = useRouter();

  return (
    <View style={[st.bar, { paddingTop: top + HEADER_TOP_GAP }]}>
      <TRSLogo size={34} showBanner={false} borderRadius={9} />
      <Text style={st.title} numberOfLines={1} accessibilityRole="header">
        {title ?? "myTRS"}
      </Text>
      <Pressable
        onPress={() => router.push("/(tabs)/updates")}
        accessibilityRole="button"
        accessibilityLabel="Updates"
        style={({ pressed }) => [st.iconBtn, pressed && st.pressed]}
      >
        <Feather name="bell" size={20} color={colors.text} />
      </Pressable>
      <Pressable
        onPress={() => router.push("/(tabs)/profile")}
        accessibilityRole="button"
        accessibilityLabel="Profile"
        style={({ pressed }) => [st.iconBtn, pressed && st.pressed]}
      >
        {user?.photoUrl ? (
          <RemoteImage uri={user.photoUrl} width={34} height={34} radius={17} placeholderColor={colors.bgDeep} />
        ) : (
          <View style={st.initialRing}>
            <Text style={st.initial}>{user?.name?.charAt(0)?.toUpperCase() ?? "?"}</Text>
          </View>
        )}
      </Pressable>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel="Menu"
        style={({ pressed }) => [st.iconBtn, pressed && st.pressed]}
      >
        <Feather name="menu" size={22} color={colors.text} />
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 16,
    paddingRight: 8,
    paddingBottom: 10,
    backgroundColor: colors.bg,
  },
  title: {
    flex: 1,
    marginLeft: 8,
    fontSize: 22,
    fontWeight: "700",
    color: colors.text,
    fontFamily,
    lineHeight: 38,
  },
  // 44 is the smallest comfortable touch target.
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  pressed: { backgroundColor: colors.bgDeep },
  initialRing: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
  },
  initial: { color: "#fff", fontSize: 15, fontWeight: "700", fontFamily, lineHeight: lh(15) },
});
