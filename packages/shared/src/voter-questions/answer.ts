import { parseQuestion } from "./parse";
import type { Answer, BreakdownRow, Filters, Gender, GroupBy, QuestionVoter } from "./types";

type Lang = "en" | "te";

const SAMPLE_SIZE = 25;
const EXTREMES = 5;
const AGE_BANDS: Array<[number, number, string]> = [
  [0, 17, "0–17"],
  [18, 25, "18–25"],
  [26, 35, "26–35"],
  [36, 45, "36–45"],
  [46, 60, "46–60"],
  [61, 200, "61+"],
];
const GENDER_WORD: Record<Gender, { en: string; te: string }> = {
  F: { en: "Women", te: "మహిళలు" },
  M: { en: "Men", te: "పురుషులు" },
  O: { en: "Other", te: "ఇతరులు" },
};
const UNKNOWN = { en: "Not known", te: "తెలియదు" };

const fmt = (n: number) => n.toLocaleString("en-IN");

export function matchesFilters(v: QuestionVoter, f: Filters): boolean {
  if (f.gender && v.gender !== f.gender) return false;
  if (f.ageMin !== undefined && (v.age === null || v.age < f.ageMin)) return false;
  if (f.ageMax !== undefined && (v.age === null || v.age > f.ageMax)) return false;
  if (f.partNo !== undefined && v.partNo !== f.partNo) return false;
  const house = (v.house ?? "").toUpperCase();
  if (f.houseNo && !(house === f.houseNo || house.startsWith(`${f.houseNo}/`))) return false;
  const names = [v.name.toLowerCase(), v.nameTe ?? ""];
  const prefix = f.namePrefix;
  if (prefix) {
    if (!names.some((n) => n.split(/\s+/).some((w) => w.startsWith(prefix)))) return false;
  } else if (!f.nameWords.every((w) => names.some((n) => n.includes(w)))) return false;
  const booth = (v.boothName ?? "").toLowerCase();
  return f.areaWords.every((w) => booth.includes(w));
}

function bandLabel(age: number | null, lang: Lang): string {
  return AGE_BANDS.find(([lo, hi]) => age !== null && age >= lo && age <= hi)?.[2] ?? UNKNOWN[lang];
}

function groupLabel(v: QuestionVoter, by: GroupBy, lang: Lang): string {
  if (by === "ageBand") return bandLabel(v.age, lang);
  if (by === "booth") return v.boothName ?? UNKNOWN[lang];
  return GENDER_WORD[v.gender as Gender]?.[lang] ?? UNKNOWN[lang];
}

function group(rows: QuestionVoter[], by: GroupBy, lang: Lang): BreakdownRow[] {
  const counts = new Map<string, number>();
  for (const v of rows) {
    const key = groupLabel(v, by, lang);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rank = (label: string) => {
    const i = AGE_BANDS.findIndex((b) => b[2] === label);
    return i < 0 ? AGE_BANDS.length : i;
  };
  return [...counts.entries()]
    .sort((a, b) => (by === "ageBand" ? rank(a[0]) - rank(b[0]) : b[1] - a[1]))
    .map(([label, count]) => ({ label, count, pct: Math.round((count / rows.length) * 1000) / 10 }));
}

function ageNote(f: Filters, te: boolean): string | null {
  const { ageMin: lo, ageMax: hi } = f;
  if (lo !== undefined && hi !== undefined) {
    if (lo === hi) return te ? `వయసు ${lo}` : `age ${lo}`;
    return te ? `వయసు ${lo}–${hi}` : `age ${lo}–${hi}`;
  }
  if (lo !== undefined) return te ? `వయసు ${lo} లేదా ఎక్కువ` : `age ${lo} or more`;
  if (hi !== undefined) return te ? `వయసు ${hi} లేదా తక్కువ` : `age ${hi} or less`;
  return null;
}

/** What the app understood, shown with every answer so a wrong reading is easy to notice. */
export function describeFilters(f: Filters, lang: Lang): string[] {
  const te = lang === "te";
  return [
    f.gender ? GENDER_WORD[f.gender][lang] : null,
    ageNote(f, te),
    f.namePrefix ? (te ? `పేరు "${f.namePrefix}"తో మొదలు` : `name starts with "${f.namePrefix}"`) : null,
    !f.namePrefix && f.nameWords.length > 0 ? (te ? `పేరులో "${f.nameWords.join(" ")}"` : `name has "${f.nameWords.join(" ")}"`) : null,
    f.partNo !== undefined ? (te ? `భాగం ${f.partNo}` : `part ${f.partNo}`) : null,
    f.houseNo ? (te ? `ఇల్లు ${f.houseNo}` : `house ${f.houseNo}`) : null,
    f.areaWords.length > 0 ? (te ? `బూత్ "${f.areaWords.join(" ")}"` : `booth "${f.areaWords.join(" ")}"`) : null,
  ].filter((x): x is string => x !== null);
}

const HELP = {
  en: "Ask about the voters saved on this phone. For example: “How many women between 30 and 40?”, “Men above 60”, “Names starting with Shaik”, “Age wise”, “Oldest voter”.",
  te: "ఈ ఫోన్‌లో ఉన్న ఓటర్ల గురించి అడగండి. ఉదాహరణకు: “30 నుండి 40 మధ్య మహిళలు ఎంత మంది?”, “60 పైన పురుషులు”, “వయసు వారీగా”, “అతి పెద్ద వయసు”.",
};

/** Everyday words that are also parts of names, such as "big" and "small". */
const NOT_A_NAME = new Set(["పెద్ద", "చిన్న", "అమ్మ", "అయ్య", "వారు", "ఇల్లు"]);
const TELUGU_WORD = /[\u0C00-\u0C7F\u200C\u200D]{3,}/g;

/**
 * Names written in Telugu. Telugu words change their endings freely, so a word
 * counts as a name only when somebody on the list really has it.
 */
function teluguNames(question: string, voters: QuestionVoter[]): string[] {
  const words = (question.match(TELUGU_WORD) ?? []).filter((w) => !NOT_A_NAME.has(w));
  if (words.length === 0) return [];
  const known = new Set(voters.flatMap((v) => v.nameTe?.split(/\s+/) ?? []));
  return words.filter((w) => known.has(w));
}

/** Words that show the person really is asking about everybody. */
const ASKS_FOR_ALL =
  /\b(how many|count|total|all|voters?|people|persons?|everyone|entha|enta|enni|mottam|kitn\w*|kul|sab|log)\b|ఎంత|ఎన్ని|మొత్తం|అందరు|అందరూ|ఓటర|कितन|कुल|सभी|सब|वोटर|मतदाता|लोग/i;
/** The question talks about a name: "named", పేరు, నామ. */
const NAME_CUE = /పేరు|పేర్ల|అనే|नाम|\b(naam|peru|named|called)\b/i;
/** Telugu and Hindi words that may stand in a question about everybody. Any other word may be a name. */
const PLAIN_WORD =
  /^(ఎంత|ఎన్ని|మంది|మొత్తం|అందర|ఓటర|ఉన్న|ఉంద|ఉంటా|ఈ|ఇక్కడ|బూత్|లో|నా|మా|మన|చెప్ప|చూపించ|చూపు|జాబితా|లెక్క|సంఖ్య|లిస్ట్|కావాలి|ఇవ్వ|कितन|कुल|सभी|सब|वोटर|मतदाता|लोग|है|हैं|हूं|इस|बूथ|में|के|की|का|को|यहा|यहां|यहाँ|मेरे|बताओ|बताइए|दिखाओ|दिखाइए|सूची|संख्या|लिस्ट)/;
const INDIAN_WORD = /[\u0900-\u097F\u0C00-\u0C7F\u200C\u200D]+/g;

/**
 * True when part of the question was left out of the reading. Answering anyway
 * would give the count of everybody as if it were the count asked for.
 */
function isUnclear(question: string, f: Filters): boolean {
  if (f.nameWords.length > 0 || f.namePrefix) return false;
  if (NAME_CUE.test(question)) return true;
  if (f.gender || f.ageMin !== undefined || f.ageMax !== undefined || f.partNo !== undefined || f.houseNo || f.areaWords.length > 0) {
    return false;
  }
  return !ASKS_FOR_ALL.test(question) || (question.match(INDIAN_WORD) ?? []).some((w) => !PLAIN_WORD.test(w));
}

export interface QuestionResult {
  answer: Answer;
  understood: string[];
}

/** Answers from the list on the phone. No internet and no AI service is used. */
export function answerVoterQuestion(question: string, voters: QuestionVoter[], lang: Lang): QuestionResult {
  const te = lang === "te";
  const { filters: read, intent, groupBy } = parseQuestion(question, [...new Set(voters.map((v) => v.boothName))]);
  const names = read.namePrefix ? [] : teluguNames(question, voters);
  const filters: Filters = names.length > 0 ? { ...read, nameWords: names } : read;
  const understood = describeFilters(filters, lang);
  const done = (answer: Answer): QuestionResult => ({ answer, understood });

  if (intent === "help") return done({ text: HELP[lang], matched: 0 });
  if (filters.unknownArea) {
    return done({
      text: te ? `ఈ ఫోన్‌లో “${filters.unknownArea}” అనే బూత్ లేదు.` : `There is no booth called “${filters.unknownArea}” on this phone.`,
      matched: 0,
    });
  }

  if (intent === "count" && !groupBy && isUnclear(question, filters)) {
    return done({ text: `${te ? "ప్రశ్న అర్థం కాలేదు." : "I did not understand that."} ${HELP[lang]}`, matched: 0 });
  }

  const rows = voters.filter((v) => matchesFilters(v, filters));
  const matched = rows.length;
  if (matched === 0) return done({ text: te ? "ఎవరూ దొరకలేదు." : "No voters found.", matched });

  const aged = rows.filter((v): v is QuestionVoter & { age: number } => v.age !== null);
  if (intent === "avgAge" || intent === "oldest" || intent === "youngest") {
    if (aged.length === 0) return done({ text: te ? "వయసు వివరాలు లేవు." : "Their ages are not in the list.", matched });
    if (intent === "avgAge") {
      const avg = (aged.reduce((n, v) => n + v.age, 0) / aged.length).toFixed(1);
      return done({ text: te ? `సగటు వయసు ${avg} సంవత్సరాలు (${fmt(aged.length)} ఓటర్లు).` : `The average age is ${avg} (${fmt(aged.length)} voters).`, matched });
    }
    const isOldest = intent === "oldest";
    const top = [...aged].sort((a, b) => (isOldest ? b.age - a.age : a.age - b.age)).slice(0, EXTREMES);
    const first = top[0]!;
    const name = te && first.nameTe ? first.nameTe : first.name;
    const text = te
      ? `${isOldest ? "అతి పెద్ద వయసు" : "అతి చిన్న వయసు"}: ${name}, ${first.age} సంవత్సరాలు.`
      : `The ${intent} voter is ${name}, age ${first.age}.`;
    return done({ text, matched, sample: top });
  }

  const share = ((matched / voters.length) * 100).toFixed(1);
  const text =
    matched === voters.length
      ? te
        ? `మొత్తం ${fmt(matched)} ఓటర్లు.`
        : `${fmt(matched)} voters in all.`
      : te
        ? `${fmt(voters.length)} మందిలో ${fmt(matched)} ఓటర్లు (${share}%).`
        : `${fmt(matched)} of ${fmt(voters.length)} voters (${share}%).`;
  if (groupBy) return done({ text, matched, breakdown: group(rows, groupBy, lang) });
  return done({ text, matched, sample: rows.slice(0, SAMPLE_SIZE) });
}
