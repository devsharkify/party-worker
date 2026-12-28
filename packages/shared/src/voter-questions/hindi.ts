/**
 * Rewrites a Hindi, Hinglish or voice-recognizer transcript into the plain
 * English wording parseQuestion understands: number words to digits (English,
 * Hindi, Telugu), "to" misheard as 2/too, booth "for/ate", gender homophones,
 * Hindi grammar, wake phrases. JS \b is ASCII-only, so Devanagari rules use
 * whitespace boundaries. No lookbehind (older iOS WebViews). Pure function.
 */

// ---------- 1. folding -------------------------------------------------------
/** Lowercase, NFC, strip nukta (ड़->ड, ज़->ज), chandrabindu->anusvara. */
function fold(s: string): string {
  return s
    .normalize("NFC")
    .toLowerCase()
    .replace(/़/g, "")
    .replace(/ँ/g, "ं")
    .normalize("NFC");
}
// NFC re-composes nothing after nukta removal, so keys must be folded the same way.
const F = fold;

// ---------- 2. number words --------------------------------------------------
type Kind = "u" | "teen" | "tens" | "whole" | "hund";
const NUM = new Map<string, { v: number; k: Kind }>();
function def(k: Kind, pairs: Array<[string, number]>): void {
  for (const [w, v] of pairs) NUM.set(F(w), { v, k });
}
def("u", [
  ["one", 1], ["two", 2], ["three", 3], ["four", 4], ["five", 5], ["six", 6], ["seven", 7], ["eight", 8], ["nine", 9],
  // Hindi (Devanagari): एक/दो left out on purpose, they are common non-number words
  ["तीन", 3], ["चार", 4], ["पांच", 5], ["पाँच", 5], ["छह", 6], ["छः", 6], ["छे", 6], ["सात", 7], ["आठ", 8], ["नौ", 9],
  // Hindi (Latin)
  ["teen", 3], ["char", 4], ["panch", 5], ["paanch", 5], ["chhe", 6], ["chheh", 6], ["saat", 7], ["aath", 8], ["nau", 9],
  // Telugu
  ["ఒకటి", 1], ["రెండు", 2], ["మూడు", 3], ["నాలుగు", 4], ["ఐదు", 5], ["ఆరు", 6], ["ఏడు", 7], ["ఎనిమిది", 8], ["తొమ్మిది", 9],
  ["okati", 1], ["rendu", 2], ["moodu", 3], ["nalugu", 4], ["aidu", 5], ["aaru", 6], ["edu", 7], ["enimidi", 8], ["tommidi", 9],
]);
def("teen", [
  ["ten", 10], ["eleven", 11], ["twelve", 12], ["thirteen", 13], ["fourteen", 14], ["fifteen", 15], ["sixteen", 16],
  ["seventeen", 17], ["eighteen", 18], ["nineteen", 19],
  ["दस", 10], ["ग्यारह", 11], ["बारह", 12], ["तेरह", 13], ["चौदह", 14], ["पंद्रह", 15], ["पन्द्रह", 15], ["सोलह", 16], ["सत्रह", 17], ["अठारह", 18], ["उन्नीस", 19],
  ["das", 10], ["gyarah", 11], ["barah", 12], ["terah", 13], ["chaudah", 14], ["pandrah", 15], ["solah", 16], ["satrah", 17], ["atharah", 18], ["unnis", 19],
  ["పది", 10], ["పదకొండు", 11], ["పన్నెండు", 12], ["పదమూడు", 13], ["పద్నాలుగు", 14], ["పదిహేను", 15], ["పదహారు", 16], ["పదిహేడు", 17], ["పద్దెనిమిది", 18], ["పంతొమ్మిది", 19],
]);
def("tens", [
  ["twenty", 20], ["thirty", 30], ["forty", 40], ["fourty", 40], ["fifty", 50], ["sixty", 60], ["seventy", 70], ["eighty", 80], ["ninety", 90],
  ["ఇరవై", 20], ["ముప్పై", 30], ["నలభై", 40], ["యాభై", 50], ["అరవై", 60], ["డెబ్బై", 70], ["ఎనభై", 80], ["తొంభై", 90],
  ["iravai", 20], ["muppai", 30], ["nalabhai", 40], ["yabhai", 50], ["aravai", 60], ["debbai", 70], ["enabhai", 80], ["tombhai", 90],
]);
// Hindi 20-99 are irregular, so each is a whole word (Devanagari, then common Latin spellings).
def("whole", [
  ["बीस", 20], ["इक्कीस", 21], ["बाईस", 22], ["तेईस", 23], ["चौबीस", 24], ["पच्चीस", 25], ["छब्बीस", 26], ["सत्ताईस", 27], ["अट्ठाईस", 28], ["उनतीस", 29],
  ["तीस", 30], ["इकतीस", 31], ["बत्तीस", 32], ["तैंतीस", 33], ["चौंतीस", 34], ["पैंतीस", 35], ["छत्तीस", 36], ["सैंतीस", 37], ["अड़तीस", 38], ["उनतालीस", 39],
  ["चालीस", 40], ["इकतालीस", 41], ["बयालीस", 42], ["तैंतालीस", 43], ["चौवालीस", 44], ["पैंतालीस", 45], ["छियालीस", 46], ["सैंतालीस", 47], ["अड़तालीस", 48], ["उनचास", 49],
  ["पचास", 50], ["इक्यावन", 51], ["बावन", 52], ["तिरपन", 53], ["चौवन", 54], ["पचपन", 55], ["छप्पन", 56], ["सत्तावन", 57], ["अट्ठावन", 58], ["उनसठ", 59],
  ["साठ", 60], ["इकसठ", 61], ["बासठ", 62], ["तिरसठ", 63], ["चौंसठ", 64], ["पैंसठ", 65], ["छियासठ", 66], ["सड़सठ", 67], ["अड़सठ", 68], ["उनहत्तर", 69],
  ["सत्तर", 70], ["इकहत्तर", 71], ["बहत्तर", 72], ["तिहत्तर", 73], ["चौहत्तर", 74], ["पचहत्तर", 75], ["छिहत्तर", 76], ["सतहत्तर", 77], ["अठहत्तर", 78], ["उन्यासी", 79],
  ["अस्सी", 80], ["इक्यासी", 81], ["बयासी", 82], ["तिरासी", 83], ["चौरासी", 84], ["पचासी", 85], ["छियासी", 86], ["सत्तासी", 87], ["अट्ठासी", 88], ["नवासी", 89],
  ["नब्बे", 90], ["इक्यानवे", 91], ["बानवे", 92], ["तिरानवे", 93], ["चौरानवे", 94], ["पचानवे", 95], ["छियानवे", 96], ["सत्तानवे", 97], ["अट्ठानवे", 98], ["निन्यानवे", 99],
  ["bees", 20], ["pachchis", 25], ["pachis", 25], ["tees", 30], ["pantis", 35], ["paintis", 35], ["chalis", 40], ["chaalis", 40], ["paintalis", 45], ["pentalis", 45],
  ["pachas", 50], ["pachaas", 50], ["saath", 60], ["sath", 60], ["saadh", 60], ["painsath", 65], ["sattar", 70], ["assi", 80], ["nabbe", 90],
]);
def("hund", [["hundred", 100], ["सौ", 100], ["sau", 100], ["వంద", 100]]);

const HUNDRED_AND = new Set(["and", "और"]);

/** Collapses runs of number words into digits. "thirty two" -> "32", "one hundred and five" -> "105". */
function convertNumberWords(tokens: string[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const first = NUM.get(tokens[i]!);
    if (!first) { out.push(tokens[i]!); i++; continue; }
    // "one oh five" -> 105 (spoken digit string, e.g. booth numbers)
    if (first.k === "u" && (tokens[i + 1] === "oh" || tokens[i + 1] === "zero") && NUM.get(tokens[i + 2]!)?.k === "u") {
      out.push(`${first.v}0${NUM.get(tokens[i + 2]!)!.v}`);
      i += 3;
      continue;
    }
    const pieces: Array<{ v: number; k: Kind }> = [];
    while (i < tokens.length) {
      const t = NUM.get(tokens[i]!);
      if (!t && HUNDRED_AND.has(tokens[i]!) && pieces.length > 0 && pieces[pieces.length - 1]!.k === "hund" && NUM.get(tokens[i + 1]!)) {
        i++;
        continue;
      }
      if (!t) break;
      const last = pieces[pieces.length - 1];
      if (t.k === "hund") {
        if (last && last.k === "u") { last.v *= 100; last.k = "hund"; } else pieces.push({ v: 100, k: "hund" });
      } else if (last && last.k === "tens" && t.k === "u") {
        last.v += t.v;
        last.k = "whole";
      } else if (last && last.k === "hund" && t.v < 100) {
        last.v += t.v;
        last.k = "whole"; // closed
      } else {
        pieces.push({ v: t.v, k: t.k });
      }
      i++;
    }
    for (const p of pieces) out.push(String(p.v));
  }
  return out;
}

// ---------- 3. single-token fixes -------------------------------------------
const BOOTHISH = new Set(["booth", "part", "house", "ward", "number", "no", "bhag", "बूथ", "पार्ट", "भाग", "नंबर"]);
const SPOKEN_DIGIT: Record<string, string> = {
  for: "4", fore: "4", ate: "8", to: "2", too: "2", tu: "2", won: "1", tree: "3", free: "3", fife: "5", sex: "6", nein: "9",
};
const TENS_WORDS = new Set([...NUM.entries()].filter(([, x]) => x.k === "tens" || (x.k === "whole" && x.v % 10 === 0)).map(([w]) => w));

const FEMALE_PREFIX = ["महिला", "औरत", "स्त्री", "लड़की", "लडकी", "लडकिय", "ladkiya", "mahila", "aurat", "aurten", "ladki", ];
const FEMALE_EXACT = new Set(["ladies", "lady", "feemale", "feemales", "femail", "fimale", "famale", "femal", "femael"]);
const MALE_PREFIX = ["पुरुष", "मर्द", "आदमी", "लड़के", "लड़का", "लडके", "लडका", "mard", "aadmi", "admi", "purush", "ladka", "ladke", "gents"];
const MALE_EXACT = new Set(["gents", "mail", "mails", "mael"]);
const OTHER_PREFIX = ["किन्नर", "kinnar", "hijra", "hijda"];

function mapToken(tok: string): string {
  const t = F(tok);
  if (t === "females" || t === "female" || t === "males" || t === "male") return t;
  if (OTHER_PREFIX.some((p) => t.startsWith(F(p)))) return "transgender";
  if (FEMALE_EXACT.has(t)) return "female";
  if (MALE_EXACT.has(t)) return "male";
  if (FEMALE_PREFIX.some((p) => t === F(p) || t.startsWith(F(p)))) return "female";
  if (MALE_PREFIX.some((p) => t === F(p) || t.startsWith(F(p)))) return "male";
  if (t === "howmany") return "how many";
  return t;
}

// ---------- 4. phrase rewrites (Hindi / Hinglish / Telugu grammar) ----------
const SE = "(?:se|से|nunchi|nundi|నుండి|నుంచి)";
const YEARS = "(?:saal|sal|साल|वर्ष|varshalu|years?|yrs?|ఏళ్ళు|సంవత్సరాలు)";
const UPAR = "(?:upar|oopar|ऊपर|ज्यादा|जादा|zyada|jyada|jada|adhik|अधिक|above|పైన|ఎక్కువ|zyaada)";
const KAM = "(?:kam|कम|neeche|niche|नीचे|chhote|chote|छोटे|below|under|తక్కువ|కింద)";
const D = "(\\d{1,3})";

type Rule = [RegExp, string];
/** Order matters: superlatives and group-bys first, then age bounds, then names. */
const PHRASES: Rule[] = [
  // superlatives and aggregates
  [/(?:sabse|सबसे)\s+(?:buzurg|bujurg|बुजुर्ग|bade|bada|बड़ी|बड़ा|बडी|बडा|jyada|zyada|ज्यादा|जादा|badi|vriddh|वृद्ध)(?:\s+(?:umar|umr|उम्र|age))?/g, "oldest"],
  [/(?:sabse|सबसे)\s+(?:chota|chhota|chhote|chote|choti|chhoti|छोटी|छोटा|kam|कम)(?:\s+(?:umar|umr|उम्र|age))?/g, "youngest"],
  [/(?:ausat|aussat|औसत|average|avg)\s+(?:umar|umr|उम्र|आयु|age)/g, "average age"],
  // group-bys
  [/(?:booth|बूथ|part|पार्ट)\s+(?:wise|वार|ke hisab se|के हिसाब से|ke anusar|wari)|(?:har|हर|prati|प्रति)\s+(?:booth|बूथ)|(?:booth|बूथ)\s*(?:vaar|वार)/g, "booth wise"],
  [/(?:ling|लिंग|gender|jender)\s+(?:ke hisab se|के हिसाब से|wise|वार)|male (?:aur|और) female|kitne male aur kitne female/g, "gender wise"],
  [/(?:umar|umr|उम्र|आयु|age|aayu)\s+(?:ke hisab se|के हिसाब से|wise|वार|ke anusar|के अनुसार)/g, "age wise"],
  // categories
  [/(?:varishth|वरिष्ठ)\s+(?:nagrik|नागरिक)/g, "senior citizens"],
  [/(?:pehli|pahli|पहली)\s+(?:baar|bar|बार)(?:\s+(?:vote|वोट)\s+(?:dene|देने)\s+(?:wale|वाले))?/g, "first time voters"],
  [/(?:madhyam|मध्यम)\s+(?:aayu|ayu|umar|आयु|उम्र)/g, "middle aged"],
  [/(?:yuva|युवा|jawan|जवान|nojawan|नौजवान)/g, "youth"],
  [/(?:third|थर्ड)\s+(?:gender|जेंडर)/g, "transgender"],
  // bounds: "60 se upar" -> "above 60", "40 saal se kam" -> "below 40", "60 ya usse upar" -> "60 and above"
  [new RegExp(`${D}\\s*${YEARS}?\\s*(?:${SE}|ke|के|ka|का)?\\s*${UPAR}`, "g"), "above $1"],
  [new RegExp(`${D}\\s*${YEARS}?\\s*${SE}\\s*${KAM}`, "g"), "below $1"],
  [new RegExp(`${D}\\s*${YEARS}?\\s*(?:ya|या)\\s*(?:usse|उससे)?\\s*${UPAR}`, "g"), "$1 and above"],
  [new RegExp(`${D}\\s*(?:plus|प्लस)`, "g"), "$1 +"],
  // range: "30 se 40" / "30 se 40 ke beech" / "18 se 25 tak"
  [new RegExp(`${D}\\s*${YEARS}?\\s*${SE}\\s*${D}(?:\\s*${YEARS})?(?:\\s*(?:ke beech|के बीच|ke between|tak|तक|varaku|వరకు|మధ్య))?`, "g"), "$1 to $2"],
  // names: "<name> naam wale" -> "named <name>", "jinka naam <name> hai" -> "named <name>"
  [/(?:jinka|jiska|जिनका|जिसका)\s+(?:naam|nam|नाम|name)\s+(\S+)(?:\s+(?:hai|है))?/g, "named $1"],
  [/(\S+)\s+(?:naam|nam|नाम|name|peru|పేరు)\s+(?:wale|wala|wali|ke|ki|ka|vale|वाले|वाला|वाली|के|की|का|ఉన్న)/g, "named $1"],
  // booth / house / part numbers
  [/(?:bhag|भाग)\s+(?:sankhya|संख्या)/g, "booth number"],
  [/(?:polling|पोलिंग)\s+(?:booth|बूथ)/g, "booth"],
  [/बूथ|booth/g, "booth"],
  [/(?:पार्ट|part)\s+(?:नंबर|number|no|संख्या)/g, "part number"],
  [/(?:makaan|makan|मकान|ghar|घर|ghar ka|ఇంటి)\s+(?:number|no|nambar|नंबर|संख्या|నంబర్)/g, "house number"],
  [/पार्ट/g, "part"],
  [/नंबर|nambar|sankhya|संख्या/g, "number"],
  // intent words
  [/(?:kitne|kitni|kitna|कितने|कितनी|कितना|entha|enta|ఎంత|ఎన్ని|kithne)(?:\s+(?:log|लोग|mandi|మంది))?/g, "how many"],
  [/(?:ginti|गिनती|batao|bataiye|bata do|बताओ|बताइए|cheppu|చెప్పు|bolo)\s*/g, " "],
  [/(?:dikhao|dikhaiye|दिखाओ|दिखाइए|chupinchu|చూపించు)/g, "show"],
  [/(?:suchi|soochi|सूची|list)/g, "list"],
  [/(?:umar|umr|उम्र|आयु|aayu)/g, "age"],
  [new RegExp(YEARS, "g"), "years"],
  [/(?:voter|voters|matdata|मतदाता|वोटर|votaron|वोटरों|log|लोग|mandi|మంది)/g, "voters"],
  // Hinglish glue words that only add noise
  [/(?:\bke beech\b|के बीच|\bke between\b)/g, " "],
];

/** Leading wake phrases and trailing filler from voice input. */
const LEADING = /^(?:(?:hey|hi|hello|ok|okay|ओके|हे|हेलो)\s+)+(?:assistant|google|siri|alexa|voter assistant|असिस्टेंट)?\s*/;
// "na" and "ji" are left out on purpose: they end real names ("names starting with na").
const TRAILING = /(?:\s+(?:please|pls|plz|tell me|tell|yaar|yar|bhai|bro|sir|thanks|thank you|batao|bata do|बताओ|यार|भाई|जी|कृपया))+$/;

// ---------- 5. assemble ------------------------------------------------------
export function preprocessHindi(raw: string): string {
  let s = fold(raw);
  s = s.replace(/[,;:!?()[\]"“”‘’।|]/g, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/([a-z])(\d)/g, "$1 $2").replace(/(\d)([a-z])/g, "$1 $2"); // males40, 5booth
  s = s.replace(LEADING, "").replace(TRAILING, "").trim();
  s = s.replace(/\bhowmany\b/g, "how many").replace(/\bfe male(s?)\b/g, "female$1");

  let tokens = s.split(" ").filter(Boolean).map(mapToken).flatMap((t) => t.split(" "));

  // "booth for / ate / to" -> booth 4 / 8 / 2
  tokens = tokens.map((t, i) => (i > 0 && BOOTHISH.has(tokens[i - 1]!) && SPOKEN_DIGIT[t] ? SPOKEN_DIGIT[t] : t));

  // "thirty two forty" / "30 2 40" / "30 too 40": the middle word is "to" misheard
  tokens = tokens.map((t, i) => {
    if (!(t === "two" || t === "too" || t === "tu" || t === "2")) return t;
    const prev = tokens[i - 1];
    const next = tokens[i + 1];
    if (!prev || !next) return t;
    const pv = /^\d+$/.test(prev) ? Number(prev) : NUM.get(prev)?.v;
    const nv = /^\d+$/.test(next) ? Number(next) : NUM.get(next)?.v;
    const prevIsTens = TENS_WORDS.has(prev) || (/^\d+$/.test(prev) && Number(prev) >= 10);
    const nextIsTens = TENS_WORDS.has(next) || (/^\d+$/.test(next) && Number(next) >= 10);
    return pv !== undefined && nv !== undefined && prevIsTens && nextIsTens && nv > pv ? "to" : t;
  });

  s = convertNumberWords(tokens).join(" ");
  s = s.replace(/(\d+)\s+(?:dash|hyphen|minus)\s+(?=\d)/g, "$1-").replace(/(\d+)\s+(?:slash)\s+(?=\d)/g, "$1/");

  for (const [re, rep] of PHRASES) {
    // whitespace-delimited match (JS \b is ASCII-only, useless for Devanagari/Telugu)
    const bounded = new RegExp("(^|\\s)(?:" + re.source + ")(?=\\s|$)", "g");
    s = s.replace(bounded, (_m: string, lead: string, ...caps: unknown[]) =>
      lead + rep.replace(/\$(\d)/g, (_x, n: string) => String(caps[Number(n) - 1] ?? "")),
    );
  }

  // "females 30 40" / "male 25 35": two age-sized numbers back to back (not after booth/house/number)
  s = s.replace(/(^|\s)(\S+\s+)?(\d{2,3})\s+(\d{2,3})(?=\s|$)/g, (m, lead: string, w: string | undefined, a: string, b: string) => {
    const word = (w ?? "").trim();
    const A = Number(a), B = Number(b);
    if (BOOTHISH.has(word) || A < 10 || B <= A || B > 120) return m;
    return `${lead}${w ?? ""}${a} to ${b}`;
  });

  // collapse stuttered words: "females females", "how many how many"
  s = s.replace(/\b(\w+(?: \w+)?)(?: \1\b)+/g, "$1");
  return s.replace(/\s+/g, " ").trim();
}
