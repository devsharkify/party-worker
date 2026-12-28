import type { Filters, Gender, GroupBy, Intent, ParsedQuestion } from "./types";
import { preprocessQuestion } from "./preprocess";
import { teluguAreaWords } from "./telugu";

/**
 * Rule-based question understanding. No model, no network: the question is
 * first rewritten into plain English wording (preprocess.ts: number words,
 * Telugu, Hindi, voice mishearings), then matched against a small vocabulary,
 * so it runs instantly on the phone.
 */

const FEMALE_RE = /\b(fe-?males?|femlaes?|womens?|women|woman|ladies|lady|girls?|mahila\w*|stree)\b|ఆడ|మహిళ|महिला|स्त्री/;
const MALE_RE = /\b(males?|mails?|malse|mens?|men|man|boys?|gents?|guys?|purush\w*)\b|మగ|పురుష|पुरुष/;
const OTHER_RE = /\b(third gender|transgenders?|trans|others?)\b/;
const NEGATED_GENDER_RE =
  /\b(?:not|non|except|excluding|other than|apart from|without)\s+(?:a\s+)?(?:fe-?males?|males?|womens?|women|woman|men|man|ladies|gents?)\b/;

const STOP_WORDS = new Set(
  (
    "hain a an the of in at on to from for by is are was were be been how many much what which who whom whose " +
    "show me list find search give tell count number total all any voters voter people persons person " +
    "there here with without and or having have has named called name names like containing contains " +
    "contain start starting begins beginning matching matches match such as similar age aged years year " +
    "old older younger above below under over than between more less greater equal wise group groups " +
    "gender male female booth booths part no house houses wards ward area areas near around " +
    "within split distribution average mean oldest youngest first time new display please " +
    "do does did can you i we us my our their them they it its this that these those where when why " +
    "not only just also"
  ).split(/\s+/),
);

/** Words that describe the question itself, never a voter's name or a place. */
const NOISE_WORDS = new Set(
  (
    "sir pls plz kindly summary stats statistics overview details report data everyone everything population " +
    "strength breakdown ratio percent percentage top most highest biggest largest lowest counts citizen citizens " +
    "senior seniors elderly youth young youngsters middle transgender third other others except excluding non " +
    "apart ending ends starts dash hyphen minus slash plus least maximum minimum upto ones who whom living staying " +
    "live lives stay stays members voting vote votes registered each every per across fe"
  ).split(/\s+/),
);

/** Lowercases, keeps letters/digits/Indic scripts and a few separators. */
export function normalise(input: string): string {
  return input
    .toLowerCase()
    .replace(/[“”"‘’]/g, "'")
    .replace(/[^\p{L}\p{N}\p{M}\s'/+<>=.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface GenderRead {
  gender?: Gender;
  note?: string;
}

function parseGender(q: string): GenderRead {
  const female = FEMALE_RE.test(q);
  const male = MALE_RE.test(q);
  if (female && male) return { note: "both genders" };
  const found: Gender | undefined = female ? "F" : OTHER_RE.test(q) ? "O" : male ? "M" : undefined;
  if (!found) return {};
  if (NEGATED_GENDER_RE.test(q) && found !== "O") {
    const flipped: Gender = found === "F" ? "M" : "F";
    return { gender: flipped, note: `${flipped === "F" ? "female" : "male"} voters (not ${found === "F" ? "female" : "male"})` };
  }
  return {
    gender: found,
    note: found === "F" ? "female voters" : found === "M" ? "male voters" : "other-gender voters",
  };
}

interface AgeRange {
  min?: number;
  max?: number;
  note: string;
  /** The text to remove so its numbers aren't read again. */
  consumed: string;
}

const DECADE_WORDS: Record<string, number> = {
  twenties: 20,
  thirties: 30,
  forties: 40,
  fifties: 50,
  sixties: 60,
  seventies: 70,
  eighties: 80,
  nineties: 90,
};

function parseAge(q: string): AgeRange | undefined {
  let m = q.match(/\b(?:between|from|aged?|ages?)?\s*(\d{1,3})\s*(?:-|to|and|–|నుండి|నుంచి|से)\s*(\d{1,3})\b/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])].sort((x, y) => x - y);
    return { min: a, max: b, note: `age ${a}–${b}`, consumed: m[0] };
  }
  m = q.match(/(?:at least|minimum(?: age)?(?: of)?|not less than|no less than|>=)\s*(\d{1,3})/);
  if (m) return { min: Number(m[1]), note: `age ${m[1]} and above`, consumed: m[0] };
  m = q.match(/(?:at most|maximum(?: age)?(?: of)?|not more than|no more than|up to|upto|<=)\s*(\d{1,3})/);
  if (m) return { max: Number(m[1]), note: `age up to ${m[1]}`, consumed: m[0] };
  m = q.match(/\b(\d)0\s*'?s\b/);
  if (m) {
    const lo = Number(m[1]) * 10;
    return { min: lo, max: lo + 9, note: `age ${lo}s (${lo}–${lo + 9})`, consumed: m[0] };
  }
  m = q.match(/\b(twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties)\b/);
  if (m) {
    const lo = DECADE_WORDS[m[1]!]!;
    return { min: lo, max: lo + 9, note: `age ${lo}s (${lo}–${lo + 9})`, consumed: m[0] };
  }
  m = q.match(/\b(\d{1,3})\s*(?:\+|and above|and over|or above|or more|plus|and older)/);
  if (m) return { min: Number(m[1]), note: `age ${m[1]} and above`, consumed: m[0] };
  m = q.match(/(?:above|over|older than|more than|greater than|elder than|>)\s*(\d{1,3})/);
  if (m) return { min: Number(m[1]) + 1, note: `age above ${m[1]}`, consumed: m[0] };
  m = q.match(/(?:below|under|younger than|less than|lesser than|<)\s*(\d{1,3})/);
  if (m) return { max: Number(m[1]) - 1, note: `age below ${m[1]}`, consumed: m[0] };
  m = q.match(/(?:\baged?|వయసు|వయస్సు|उम्र)\s*(?:of|is|=|:)?\s*(\d{1,3})\b/);
  if (m) return { min: Number(m[1]), max: Number(m[1]), note: `age ${m[1]}`, consumed: m[0] };
  m = q.match(/\b(\d{1,3})\s*(?:years?|yrs?|yr|ఏళ్ళు|సంవత్సరాలు)(?:\s*old)?(?=\s|$)/);
  if (m) return { min: Number(m[1]), max: Number(m[1]), note: `age ${m[1]}`, consumed: m[0] };

  if (/\b(senior citizens?|seniors?|elderly|old age|old (?:men|man|women|woman|people|ladies))\b/.test(q)) {
    return { min: 60, note: "senior citizens (60+)", consumed: "" };
  }
  if (/\b(first[- ]time|new voters?|just turned 18)\b/.test(q)) return { min: 18, max: 19, note: "first-time voters (18–19)", consumed: "" };
  if (/\b(youth|young|youngsters?)\b/.test(q)) return { min: 18, max: 35, note: "young voters (18–35)", consumed: "" };
  if (/\bmiddle[- ]aged?\b/.test(q)) return { min: 40, max: 59, note: "middle-aged (40–59)", consumed: "" };
  return undefined;
}

const NAME_LEAD =
  /\b(?:names?\s+(?:like|containing|contains|ending with|ends with|starting with|starts with|beginning with|begins with|matching|matches|such as|similar to|with|as)|named|called|surname|first name|last name|with the name|having the name|have the name|has the name|with name|having name|name is)\s+'?([\p{L}][\p{L}\p{M}'-]*(?:\s+[\p{L}][\p{L}\p{M}'-]*)?)/u;
const NAME_STOP = new Set(["and", "in", "who", "whose", "aged", "age", "above", "below", "between", "from", "at", "near", "living", "staying", "are", "is"]);

function parseName(q: string): { words: string[]; prefix?: string } | undefined {
  const m = q.match(NAME_LEAD);
  if (!m) {
    const quoted = q.match(/'([\p{L}][\p{L}\p{M} -]+)'/u);
    return quoted ? { words: quoted[1]!.trim().split(" ") } : undefined;
  }
  const words = m[1]!.split(/\s+/).filter((w) => !NAME_STOP.has(w));
  if (words.length === 0) return undefined;
  const prefix = /(starting|starts|beginning|begins)\b/.test(m[0]) ? words[0] : undefined;
  return { words, prefix };
}

function parseIntent(q: string): Intent {
  if (
    /\b(help|what can you|what do you do|how to use|examples?)\b|\bwhat (?:questions? )?(?:can|could|should) (?:i|we) (?:ask|say|do)\b|^(?:hi|hello|hey|namaste|namaskaram)$/.test(
      q,
    )
  ) {
    return "help";
  }
  if (/\b(?:average|avg\.?|mean)\b.*\bage\b|\bage\b.*\b(?:average|avg\.?|mean)\b|\bon average\b/.test(q)) return "avgAge";
  if (/\b(oldest|eldest)\b/.test(q)) return "oldest";
  if (/\byoungest\b/.test(q)) return "youngest";
  if (/\b(how many|count|number of|total|kitne|how much)\b|ఎంత|ఎన్ని|कितने/.test(q)) return "count";
  if (/\b(list|show|find|search|who are|names? of|display|give me|get me|who (?:lives|stays|is)|members of|persons in|people in)\b/.test(q)) {
    return "list";
  }
  return "count";
}

function parseGroupBy(q: string): GroupBy | undefined {
  if (
    /\b(booth|part|polling station)[- ]?(wise|breakdown)\b|\bby (booth|part)\b|\bper booth\b|\beach booth\b|\bacross booths\b|\b(ward|area|locality|colony)[- ]?wise\b|\b(?:which|top|most|highest|biggest|largest)\b.*\bbooths?\b|\bbooths?\b.*\b(?:most|highest|top)\b/.test(
      q,
    )
  ) {
    return "booth";
  }
  if (/\bage[- ]?(group|band|range|wise|bracket|breakdown)s?\b|\bby age\b|\bage distribution\b|\bage breakup\b/.test(q)) return "ageBand";
  if (
    /\b(gender|sex)[- ]?(wise|split|ratio|breakup|breakdown|distribution)\b|\bby gender\b|\bsex ratio\b|\bmale (and|vs|versus|to)? ?female\b|\bmen (and|vs|versus|to)? ?women\b|\bmale[ -]female\b|\bmen[ -]women\b/.test(
      q,
    )
  ) {
    return "gender";
  }
  return undefined;
}

/** Words of the question that could be a place name. */
function candidateAreaWords(q: string, used: Set<string>): string[] {
  return q
    .replace(/\d+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w) && !used.has(w) && /^[\p{L}\p{M}'-]+$/u.test(w));
}

/** Leftover Latin words with no other meaning: a bare name ("how many reddy voters"). */
function leftoverNameWords(q: string, used: ReadonlySet<string>): string[] {
  return q
    .replace(/\d+/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/[.']+$/g, ""))
    .filter(
      (w) =>
        w.length >= 3 &&
        /^[a-z'-]+$/.test(w) &&
        !STOP_WORDS.has(w) &&
        !NOISE_WORDS.has(w) &&
        !used.has(w) &&
        !FEMALE_RE.test(w) &&
        !MALE_RE.test(w) &&
        !OTHER_RE.test(w),
    )
    .map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w));
}

/**
 * @param booths booth names known on this phone, so a place name in the
 *   question can be told apart from any other word.
 */
export function parseQuestion(text: string, booths: ReadonlyArray<string | null> = []): ParsedQuestion {
  const full = normalise(preprocessQuestion(text));
  // House and booth numbers (e.g. "house 8-1-2") must not be read as ages.
  const houseMatch = full.match(/\b(?:house|h\.?\s?no|hno|door|d\.?\s?no|flat)\s*(?:no\.?|number|#)?\s*([0-9][0-9a-z/-]*)/);
  const partMatch =
    full.match(/\b(?:booth|part|polling station|polling booth|ps|p\.s\.)\s*[-.]?\s*(?:no\.?|number|#)?\s*(\d{1,4})\b/) ??
    full.match(/\b(\d{1,4})\s?(?:st|nd|rd|th)\s+(?:booth|part|polling station)\b/);
  let q = full;
  for (const m of [houseMatch, partMatch]) if (m) q = q.replace(m[0], " ");
  const understood: string[] = [];
  const filters: Filters = { nameWords: [], areaWords: [] };

  const gender = parseGender(q);
  if (gender.gender) filters.gender = gender.gender;
  if (gender.note) understood.push(gender.note);

  const age = parseAge(q);
  if (age) {
    filters.ageMin = age.min;
    filters.ageMax = age.max;
    understood.push(age.note);
  }
  const afterAge = age?.consumed ? q.replace(age.consumed, " ") : q;

  const name = parseName(afterAge);
  const nameUsed = new Set<string>();
  if (name) {
    filters.nameWords = name.words;
    filters.namePrefix = name.prefix;
    name.words.forEach((w) => nameUsed.add(w));
    understood.push(name.prefix ? `name starts with "${name.prefix}"` : `name contains "${name.words.join(" ")}"`);
  }

  if (partMatch) {
    filters.partNo = Number(partMatch[1]);
    understood.push(`booth ${partMatch[1]}`);
  }
  if (houseMatch) {
    filters.houseNo = houseMatch[1]!.toUpperCase();
    understood.push(`house ${filters.houseNo}`);
  }

  const known = booths.filter((b): b is string => !!b).map((b) => b.toLowerCase());
  let areaWords = candidateAreaWords(afterAge, nameUsed).filter((w) => known.some((b) => b.includes(w)));
  if (areaWords.length === 0) {
    try {
      areaWords = teluguAreaWords(text, booths);
    } catch {
      areaWords = [];
    }
  }
  if (areaWords.length > 0) {
    filters.areaWords = areaWords;
    understood.push(`booths matching "${areaWords.join(" ")}"`);
  } else {
    const explicit = afterAge.match(/\b(?:in|at|near|from|around|of)\s+([\p{L}][\p{L}\p{M}'-]{3,})/u);
    if (
      explicit &&
      !STOP_WORDS.has(explicit[1]!) &&
      !nameUsed.has(explicit[1]!) &&
      !FEMALE_RE.test(explicit[1]!) &&
      !MALE_RE.test(explicit[1]!)
    ) {
      filters.unknownArea = explicit[1]!;
    }
  }

  if (!name && areaWords.length === 0 && !filters.unknownArea) {
    const bare = leftoverNameWords(afterAge, nameUsed);
    if (bare.length > 0) {
      filters.nameWords = bare;
      understood.push(`name contains "${bare.join(" ")}"`);
    }
  }

  return { intent: parseIntent(q), filters, groupBy: parseGroupBy(q), understood };
}
