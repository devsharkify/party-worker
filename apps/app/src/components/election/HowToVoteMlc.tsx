import { StyleSheet, Text, View } from "react-native";
import { colors, fontFamily, lh, radius } from "../../theme";
import type { Say } from "./election-text";

/** MLC votes are written by hand, and a wrong mark makes the vote invalid. */
export function HowToVoteMlc({ candidate, say }: { candidate: string | null; say: Say }) {
  const steps = [
    say("ఇది యంత్రం కాదు, పేపర్ బ్యాలెట్.", "You vote on paper, not on a machine."),
    say("పోలింగ్ కేంద్రంలో ఇచ్చిన పెన్నుతో మాత్రమే రాయండి.", "Write only with the pen given at the polling station."),
    say("మీ మొదటి ఎంపిక పక్కన గడిలో 1 అని రాయండి. ఇది తప్పనిసరి.", "Write 1 in the box next to your first choice. This one is a must."),
    say("కావాలంటే మిగతావారికి 2, 3 అని రాయవచ్చు.", "You may write 2, 3 and so on for others, if you wish."),
    say("టిక్, క్రాస్, సంతకం లేదా పదాలు రాయవద్దు. ఓటు చెల్లదు.", "No tick, cross, signature or words. They make the vote invalid."),
  ];
  return (
    <View style={st.card}>
      <Text style={st.heading}>{say("ఓటు ఎలా వేయాలి", "How to vote")}</Text>
      <View style={st.ballot} accessible accessibilityLabel={say("ఉదాహరణ: మొదటి ఎంపిక పక్కన 1", "Example: 1 next to the first choice")}>
        <Text style={st.name}>{candidate ?? say("మీ మొదటి ఎంపిక", "Your first choice")}</Text>
        <View style={st.box}><Text style={st.one}>1</Text></View>
      </View>
      {steps.map((text, i) => (
        <View key={text} style={st.step}>
          <Text style={st.number}>{i + 1}.</Text>
          <Text style={st.text}>{text}</Text>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.goldSoft, borderRadius: radius.lg, padding: 16, gap: 8 },
  heading: { fontSize: 17, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(17) },
  ballot: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#fff", borderRadius: radius.md, padding: 12, marginVertical: 4 },
  name: { flex: 1, fontSize: 16, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(16) },
  box: { width: 52, height: 52, borderWidth: 2, borderColor: colors.text, alignItems: "center", justifyContent: "center" },
  one: { fontSize: 28, fontWeight: "700", color: "#5B2A86", fontFamily, lineHeight: lh(28) },
  step: { flexDirection: "row", gap: 8 },
  number: { fontSize: 15, fontWeight: "700", color: colors.goldDark, fontFamily, lineHeight: lh(15) },
  text: { flex: 1, fontSize: 15, color: colors.text, fontFamily, lineHeight: lh(15) },
});
