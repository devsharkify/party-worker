import { Platform, StyleSheet, View } from "react-native";
import { BlurView } from "expo-blur";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** The bar floats over the page, so pages need to know how much room it takes. */
export const TAB_BAR_HEIGHT = 70;
export const TAB_BAR_RADIUS = 30;
const MIN_GAP = 12;

/** Distance from the bottom edge of the screen to the bar. */
export function useTabBarOffset(): number {
  return Math.max(useSafeAreaInsets().bottom, MIN_GAP);
}

/** Bottom padding that lets the last item on a tab page scroll clear of the bar. */
export function useTabBarSpace(): number {
  return useTabBarOffset() + TAB_BAR_HEIGHT + 16;
}

/** Frosted glass behind the tab buttons. The white layer keeps labels readable over navy cards. */
export function GlassBackground() {
  return (
    <View style={st.shadow}>
      <View style={st.glass}>
        {/* Live blur is slow on low-cost Android phones, so they get see-through white instead. */}
        {Platform.OS === "android" ? null : <BlurView intensity={70} tint="light" style={StyleSheet.absoluteFill} />}
        <View style={[StyleSheet.absoluteFill, st.tint]} />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  shadow: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: TAB_BAR_RADIUS,
    // Android draws elevation as a grey box behind see-through views.
    ...Platform.select({
      android: {},
      default: { boxShadow: "0px 10px 30px rgba(15, 31, 78, 0.20), 0px 2px 6px rgba(15, 31, 78, 0.10)" },
    }),
  },
  glass: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: TAB_BAR_RADIUS,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(15, 31, 78, 0.10)",
  },
  tint: { backgroundColor: Platform.OS === "android" ? "rgba(255, 255, 255, 0.92)" : "rgba(255, 255, 255, 0.40)" },
});
