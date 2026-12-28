import { describe, expect, it } from "vitest";
import { answerVoterQuestion, parseQuestion, type QuestionVoter } from "@pw/shared";
import en from "./fixtures/questions.en.json";
import hi from "./fixtures/questions.hi.json";
import te from "./fixtures/questions.te.json";

/**
 * Real phrasings with what must be understood from each. They were written
 * separately from the parser, so a lower pass rate means real people are
 * understood less well.
 */
const BOOTHS = [
  "1-Dammaiguda",
  "2-Tolichowki Slum",
  "3-Kukatpally Housing Board",
  "4-Ram Mandir Road",
  "5-Secunderabad Cantonment",
  "6-Jubilee Hills",
  "7-Malkajgiri",
  "8-Nacharam",
];
const MIN_RATE = 0.99;

interface Case {
  q: string;
  expect: Record<string, unknown>;
}

const isSame = (wanted: unknown, got: unknown) =>
  wanted === null ? got == null : Array.isArray(wanted) ? wanted.includes(got) : wanted === got;

function isUnderstood({ q, expect: e }: Case): boolean {
  const parsed = parseQuestion(q, BOOTHS);
  const f = parsed.filters;
  if ("intent" in e && !isSame(e.intent, parsed.intent)) return false;
  if ("groupBy" in e && !isSame(e.groupBy, parsed.groupBy)) return false;
  for (const key of ["gender", "ageMin", "ageMax", "partNo", "houseNo", "namePrefix"] as const) {
    if (key in e && !isSame(e[key], f[key])) return false;
  }
  if (Array.isArray(e.nameWords) && !/[\u0C00-\u0C7F]/.test(q)) {
    if (!(e.nameWords as string[]).every((w) => f.nameWords.includes(w))) return false;
  }
  if (typeof e.area === "string") {
    const area = e.area;
    if (!f.areaWords.some((w) => w.includes(area) || area.includes(w))) return false;
  }
  return !(e.areaNone === true && f.areaWords.length > 0);
}

describe("understanding questions", () => {
  it.each([
    ["English", en as Case[]],
    ["Telugu", te as Case[]],
    ["Hindi", hi as Case[]],
  ])("%s phrasings are understood", (_name, cases) => {
    const right = cases.filter(isUnderstood).length;
    expect(cases.length).toBeGreaterThan(50);
    expect(right / cases.length).toBeGreaterThanOrEqual(MIN_RATE);
  });
});

const voter = (id: string, name: string, age: number | null, gender: string, extra: Partial<QuestionVoter> = {}): QuestionVoter => ({
  id,
  name,
  nameTe: null,
  age,
  gender,
  house: null,
  partNo: 1,
  boothName: "1-Dammaiguda",
  ...extra,
});

const VOTERS = [
  voter("1", "Lakshmi Reddy", 34, "F", { house: "1-2", nameTe: "లక్ష్మి రెడ్డి" }),
  voter("2", "Shaik Fatima", 40, "F"),
  voter("3", "Ramesh Goud", 71, "M"),
  voter("4", "Suresh Rao", 22, "M"),
  voter("5", "Anil", null, "M"),
];

describe("answers", () => {
  const ask = (q: string, lang: "en" | "te" = "en") => answerVoterQuestion(q, VOTERS, lang);

  it.each(["How many women between 30 and 40?", "30 నుండి 40 మధ్య మహిళలు ఎంత మంది?", "30 se 40 saal ki mahilayein kitni hain"])(
    "counts both ends of the age range: %s",
    (q) => {
      expect(ask(q).answer.matched).toBe(2);
    },
  );

  it("says what it understood", () => {
    expect(ask("women above 35").understood[0]).toBe("Women");
  });

  it.each(["లక్ష్మి", "రెడ్డి పేరు ఎంత మంది", "లక్ష్మి పేరు ఉన్న వాళ్లు"])("finds a name written in Telugu: %s", (q) => {
    expect(ask(q, "te").answer.matched).toBe(1);
  });

  it("says it did not understand instead of answering about everybody", () => {
    expect(ask("సుజాత", "te").answer).toMatchObject({ matched: 0, text: expect.stringContaining("అర్థం కాలేదు") });
    expect(ask("మొత్తం ఓటర్లు ఎంత మంది", "te").answer.matched).toBe(VOTERS.length);
    expect(ask("how many voters").answer.matched).toBe(VOTERS.length);
    expect(ask("kitne log hain").answer.matched).toBe(VOTERS.length);
    expect(ask("कुल कितने वोटर हैं").answer.matched).toBe(VOTERS.length);
    expect(ask("ఈ బూత్‌లో ఎంత మంది ఉన్నారు?", "te").answer.matched).toBe(VOTERS.length);
  });

  it.each([
    "సురేష్ పేరుతో ఎంత మంది ఉన్నారు?",
    "how many సురేష్",
    "సుజాత పేరు ఉన్న మహిళలు ఎంత మంది",
    "सुरेश नाम के कितने लोग हैं",
    "how many Mahesh",
  ])("never counts everybody for a name that is not on the list: %s", (q) => {
    expect(ask(q, "te").answer.matched).toBe(0);
  });

  it("names the oldest voter and leaves out unknown ages", () => {
    expect(ask("oldest voter").answer.text).toContain("Ramesh Goud");
    expect(ask("youngest voter").answer.text).toContain("Suresh Rao");
  });

  it("adds up to every voter in an age-wise split", () => {
    const rows = ask("age wise").answer.breakdown!;
    expect(rows.reduce((n, r) => n + r.count, 0)).toBe(VOTERS.length);
    expect(rows.at(-1)!.label).toBe("Not known");
  });

  it("says so when nobody matches, and with an empty list", () => {
    expect(ask("women above 90").answer.text).toBe("No voters found.");
    expect(answerVoterQuestion("how many women", [], "en").answer.matched).toBe(0);
  });
});
