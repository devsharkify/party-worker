import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { captureRef } from "react-native-view-shot";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { toast } from "sonner-native";
import { useAuth } from "../auth/auth-context";
import { pairedDevices, printProblem, printSlips, type PairedDevice } from "../lib/slip-printer";
import { voterSlipRows } from "../lib/voter-slip";
import type { Voter } from "../lib/voters";
import { colors, fontFamily, lh, radius } from "../theme";
import { pollDayText } from "./election/election-text";
import { PrimaryButton } from "./ui";

interface PollDay {
  pollDate: string | null;
  pollHours: string | null;
}

/** Shows the slips exactly as they will be printed, then prints them on a paired pocket printer. */
export function PrintSlips({ voters, boothId, boothName, isTelugu, onClose }: {
  voters: Voter[];
  boothId: string;
  boothName: string | null;
  isTelugu: boolean;
  onClose: () => void;
}) {
  const { api } = useAuth();
  const { bottom, top } = useSafeAreaInsets();
  const say = (te: string, en: string) => (isTelugu ? te : en);
  const papers = useRef(new Map<string, View>());
  const [pollDay, setPollDay] = useState<PollDay | null>(null);
  const [devices, setDevices] = useState<PairedDevice[] | null>(null);
  const [address, setAddress] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [isPrinting, setIsPrinting] = useState(false);

  useEffect(() => {
    // Without signal the slip is still useful; it just has no polling date.
    api<PollDay>(`/elections/poll-day?boothId=${encodeURIComponent(boothId)}`)
      .then(setPollDay)
      .catch(() => setPollDay({ pollDate: null, pollHours: null }));
  }, [api, boothId]);

  async function findPrinters() {
    setDevices(null);
    setProblem(undefined);
    try {
      const found = await pairedDevices();
      setDevices(found);
      setAddress((old) => old ?? found[0]?.address);
    } catch (e) {
      setDevices([]);
      setProblem(printProblem(e, isTelugu));
    }
  }
  useEffect(() => {
    void findPrinters();
    // Once when the page opens; after that only on "Look again".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function print() {
    if (!address) return;
    setIsPrinting(true);
    setProblem(undefined);
    try {
      const files: string[] = [];
      for (const voter of voters) {
        const paper = papers.current.get(voter.id);
        if (!paper) throw new Error("A slip is missing.");
        files.push(await captureRef(paper, { format: "png", quality: 1, result: "tmpfile" }));
      }
      await printSlips(address, files);
      toast.success(say("ప్రింట్ అయింది", "Printed"));
      onClose();
    } catch (e) {
      setProblem(printProblem(e, isTelugu));
    } finally {
      setIsPrinting(false);
    }
  }

  /** Closing half way would leave part of the family without a slip. */
  const close = () => {
    if (!isPrinting) onClose();
  };

  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <View style={[st.fill, { paddingTop: top, paddingBottom: bottom }]}>
        <View style={st.bar}>
          <Text style={st.heading}>{say("ఓటరు స్లిప్ ప్రింట్", "Print voter slip")}</Text>
          <Pressable accessibilityRole="button" disabled={isPrinting} onPress={close} style={[st.close, isPrinting && { opacity: 0.4 }]}>
            <Text style={st.closeText}>{say("మూసివేయండి", "Close")}</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={st.content}>
          {voters.map((voter) => (
            <View
              key={voter.id}
              collapsable={false}
              ref={(paper) => {
                if (paper) papers.current.set(voter.id, paper);
                else papers.current.delete(voter.id);
              }}
              style={st.paper}
            >
              <Text style={st.paperTitle}>{say("ఓటరు వివరాలు", "Voter details")}</Text>
              {voterSlipRows(voter, boothName, isTelugu ? "te" : "en").map(([label, value]) => (
                <View key={label}>
                  <Text style={st.label}>{label}</Text>
                  <Text style={st.value}>{value}</Text>
                </View>
              ))}
              {pollDay?.pollDate ? (
                <View>
                  <Text style={st.label}>{say("పోలింగ్ తేదీ", "Polling day")}</Text>
                  <Text style={st.value}>{[pollDayText(pollDay.pollDate, isTelugu), pollDay.pollHours].filter(Boolean).join(", ")}</Text>
                </View>
              ) : null}
              <Text style={st.label}>{say("గుర్తింపు కార్డు తీసుకెళ్లండి.", "Carry a photo ID.")}</Text>
            </View>
          ))}

          <Text style={st.heading}>{say("ప్రింటర్", "Printer")}</Text>
          {devices === null ? <ActivityIndicator color={colors.primary} /> : null}
          {devices?.map((d) => (
            <Pressable
              key={d.address}
              accessibilityRole="radio"
              accessibilityState={{ checked: d.address === address }}
              onPress={() => setAddress(d.address)}
              style={[st.device, d.address === address && st.deviceOn]}
            >
              <Text style={st.deviceText}>{d.name}</Text>
            </Pressable>
          ))}
          {devices?.length === 0 && !problem ? (
            <Text style={st.help}>
              {say("ముందు ఫోన్ బ్లూటూత్ సెట్టింగ్స్‌లో ప్రింటర్‌ను జత చేయండి.", "First pair the printer in this phone's Bluetooth settings.")}
            </Text>
          ) : null}
          {problem ? <Text style={st.problem}>{problem}</Text> : null}
          <Pressable accessibilityRole="button" onPress={() => void findPrinters()} style={st.again}>
            <Text style={st.closeText}>{say("మళ్లీ వెతకండి", "Look again")}</Text>
          </Pressable>
        </ScrollView>
        <View style={st.foot}>
          <PrimaryButton
            title={voters.length > 1 ? say(`${voters.length} స్లిప్‌లు ప్రింట్`, `Print ${voters.length} slips`) : say("ప్రింట్", "Print")}
            onPress={() => void print()}
            loading={isPrinting}
            disabled={!address || pollDay === null}
          />
        </View>
      </View>
    </Modal>
  );
}

const PAPER_WIDTH = 288;
const st = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bgDeep },
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 16, paddingRight: 8, minHeight: 56 },
  heading: { fontSize: 18, fontWeight: "700", color: colors.text, fontFamily, lineHeight: lh(18) },
  close: { minHeight: 44, justifyContent: "center", paddingHorizontal: 10 },
  closeText: { fontSize: 15, fontWeight: "700", color: colors.primary, fontFamily, lineHeight: lh(15) },
  content: { padding: 16, gap: 12 },
  // Black on white and no party name or sign: that is the rule for unofficial slips.
  paper: { width: PAPER_WIDTH, alignSelf: "center", backgroundColor: "#fff", padding: 12, gap: 6 },
  paperTitle: { fontSize: 20, fontWeight: "700", color: "#000", textAlign: "center", fontFamily, lineHeight: lh(20) },
  label: { fontSize: 15, color: "#000", fontFamily, lineHeight: lh(15) },
  value: { fontSize: 20, fontWeight: "700", color: "#000", fontFamily, lineHeight: lh(20) },
  device: { minHeight: 50, justifyContent: "center", paddingHorizontal: 14, borderRadius: radius.md, borderWidth: 2, borderColor: colors.border, backgroundColor: "#fff" },
  deviceOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  deviceText: { fontSize: 16, fontWeight: "600", color: colors.text, fontFamily, lineHeight: lh(16) },
  help: { fontSize: 15, color: colors.textMuted, fontFamily, lineHeight: lh(15) },
  problem: { fontSize: 15, color: colors.danger, fontFamily, lineHeight: lh(15) },
  again: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  foot: { padding: 16, backgroundColor: "#fff" },
});
