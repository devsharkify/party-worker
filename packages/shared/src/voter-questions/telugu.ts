/**
 * Rewrites Telugu-script and Latin-script Telugu ("Tenglish") phrasing into the
 * English wording parseQuestion understands, and gives Telugu place words a
 * phonetic key so they can match Latin booth names. Call it inside try/catch:
 * it builds regexes with lookbehind, which very old WebViews reject.
 */


const TE_DIGITS = "౦౧౨౩౪౫౬౭౮౯";
// Letter-run boundary that works for Telugu (JS \b does not: Telugu letters/marks are not \w).
const L = "[\\p{L}\\p{M}]";
const W = (alts: string) => new RegExp(`(?<!${L})(?:${alts})(?!${L})`, "gu");

const TENS: Record<string, number> = {
  ఇరవై: 20, ముప్పై: 30, నలభై: 40, యాభై: 50, అరవై: 60, డెబ్బై: 70, ఎనభై: 80, తొంభై: 90,
  iravai: 20, muppai: 30, nalabhai: 40, nalubhai: 40, yabhai: 50, yaabhai: 50, aravai: 60, debbhai: 70, enabhai: 80, tombhai: 90,
};
const TEENS: Record<string, number> = {
  పది: 10, పదకొండు: 11, పన్నెండు: 12, పదమూడు: 13, పద్నాలుగు: 14, పదిహేను: 15, పదహారు: 16, పదిహేడు: 17, పద్దెనిమిది: 18, పంతొమ్మిది: 19, వంద: 100,
  padi: 10, padakondu: 11, pannendu: 12, padamoodu: 13, padinaalugu: 14, padihenu: 15, padahaaru: 16, padihedu: 17, paddenimidi: 18, pantommidi: 19,
};
const ONES: Record<string, number> = {
  ఒకటి: 1, రెండు: 2, మూడు: 3, నాలుగు: 4, ఐదు: 5, ఆరు: 6, ఏడు: 7, ఎనిమిది: 8, తొమ్మిది: 9,
  okati: 1, rendu: 2, moodu: 3, naalugu: 4, aidu: 5, aaru: 6, edu: 7, enimidi: 8, tommidi: 9,
};

/** "ముప్పై ఐదు" -> "35", "అరవై" -> "60", "paddenimidi" -> "18". Token based. */
function numberWords(text: string): string {
  const toks = text.split(" ");
  const out: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    if (t in TENS) {
      const next = ONES[toks[i + 1] ?? ""];
      if (next) { out.push(String(TENS[t]! + next)); i++; } else out.push(String(TENS[t]!));
    } else if (t in TEENS) out.push(String(TEENS[t]!));
    else out.push(t);
  }
  return out.join(" ");
}

const YEARS = "సంవత్సరాలు|సంవత్సరాల|సంవత్సరాలు|ఏళ్ళు|ఏళ్లు|ఏళ్ళ|ఏళ్ల|ellu|ella|years?";
const ABOVE = "కంటే\\s*ఎక్కువ|పైబడిన|పైన|పై|paina|kante\\s*ekkuva|kanna\\s*ekkuva";
const BELOW = "కంటే\\s*తక్కువ|లోపు|కింద|క్రింద|lopu|kinda|krinda|kante\\s*takkuva|kanna\\s*takkuva";
const AGEW = "వయసు|వయస్సు|vayasu|vayassu";

const FEMALE = "ఆడవాళ్ళు|ఆడవాళ్లు|ఆడవారు|ఆడవాళ్ళ|ఆడపిల్లలు|ఆడ|స్త్రీలు|స్త్రీ|మహిళలు|మహిళల|మహిళా|మహిళ|aadavallu|aadavaru|adavallu|aadapillalu|streelu|mahilalu|mahilala|mahila|ladies";
const MALE = "మగవాళ్ళు|మగవాళ్లు|మగవారు|మగవాడు|మగ|పురుషులు|పురుషుడు|పురుష|magavallu|magavaru|magavari|magavaadu|magavadu|mogavallu|purushulu|purushudu|gents";

export function teKey(word: string): string {
  const MAP: Record<string, string> = {
    క: "k", ఖ: "k", గ: "g", ఘ: "g", చ: "k", ఛ: "k", జ: "j", ఝ: "j", ట: "t", ఠ: "t", డ: "d", ఢ: "d", ణ: "n", త: "t", థ: "t",
    ద: "d", ధ: "d", న: "n", ప: "p", ఫ: "p", బ: "b", భ: "b", మ: "m", ర: "r", ఱ: "r", ల: "l", ళ: "l", వ: "v", శ: "s", ష: "s", స: "s",
  };
  let s = "";
  const chars = [...word];
  chars.forEach((ch, i) => {
    if (MAP[ch]) s += MAP[ch];
    else if (ch === "ం") s += i === chars.length - 1 ? "m" : "n"; // anusvara: -m at end, n before a consonant
  });
  return squash(s);
}
/** Latin side of the same key: drop vowels/h/y, unify c/k/q, v/w, s/z, collapse doubles. */
export function latinKey(word: string): string {
  const s = word
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/ksh|x/g, "ks")
    .replace(/[kcgjtdpb]h/g, (m) => m[0]!)
    .replace(/sh/g, "s")
    .replace(/q|c/g, "k")
    .replace(/ow|aw/g, "o").replace(/w/g, "v")
    .replace(/z/g, "s")
    .replace(/[aeiouyh]/g, "");
  return squash(s);
}
const squash = (s: string) => s.replace(/(.)\1+/g, "$1");
const TE_SUFFIX = /(?:లోనే|లోని|లొ|లో|నుండి|నుంచి|కు|కి|ను|ని)$/u;
export const stripTeSuffix = (w: string) => w.replace(TE_SUFFIX, "");

/** edit distance <= 1 */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 3) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Telugu-script words in the question whose skeleton matches a word of a (Latin) booth name. */
export function teluguAreaWords(rawQuestion: string, booths: ReadonlyArray<string | null>): string[] {
  const boothWords = new Set<string>();
  for (const b of booths) if (b) for (const w of b.toLowerCase().split(/[^a-z]+/)) if (w.length >= 4) boothWords.add(w);
  const found: string[] = [];
  const toks = rawQuestion.split(/[\s,?.]+/).filter((t) => /\p{Script=Telugu}/u.test(t));
  for (let n = 0; n < toks.length; n++) {
    for (const cand of [stripTeSuffix(toks[n]!), stripTeSuffix(toks[n]!) + (toks[n + 1] ? teMerge(toks[n + 1]!) : "")]) {
      const k = teKey(cand);
      if (k.length < 3) continue;
      for (const bw of boothWords) if (near(k, latinKey(bw))) found.push(bw);
    }
  }
  return [...new Set(found)];
}
const teMerge = (w: string) => stripTeSuffix(w);

export function preprocessTelugu(raw: string): string {
  let t = raw
    .toLowerCase()
    .replace(/[‌‍]/g, "") // ZWNJ/ZWJ are Cf, normalise() turns them into spaces and splits words
    .replace(/[౦-౯]/g, (d) => String(TE_DIGITS.indexOf(d)))
    .replace(/[,?!;:]/g, " ")
    .replace(/\s+/g, " ");
  t = numberWords(t);
  const r = (re: RegExp, to: string) => { t = t.replace(re, to); };
  // booth / part / house number (before ages so the number is not read as an age)
  r(new RegExp(`(?<!${L})(?:బూత్|పార్ట్|booth|part)\\s*(?:నంబర్|నెంబర్|number|no)?\\s*(\\d{1,4})`, "gu"), " booth $1 ");
  r(new RegExp(`(?<!${L})(?:ఇంటి|ఇల్లు|inti|illu|house)\\s*(?:నంబర్|నెంబర్|number|no)\\s*([0-9][0-9a-z/-]*)`, "gu"), " house $1 ");
  // age comparators: "60 పైన" -> "above 60"
  r(new RegExp(`(\\d{1,3})\\s*(?:(?:${YEARS})\\s*)?(?:${ABOVE})(?:\\s*(?:${AGEW}))?(?!${L})`, "gu"), " above $1 ");
  r(new RegExp(`(\\d{1,3})\\s*(?:(?:${YEARS})\\s*)?(?:${BELOW})(?:\\s*(?:${AGEW}))?(?!${L})`, "gu"), " below $1 ");
  r(new RegExp(`(\\d{1,3})\\s*(?:(?:${YEARS})\\s*)?(?:నుండి|నుంచి|nundi|nunchi|to)\\s*(\\d{1,3})\\s*(?:(?:${YEARS})\\s*)?(?:మధ్యలో|మధ్య|వరకు|వరకూ|madhya|varaku)?`, "gu"), " $1 to $2 ");
  r(new RegExp(`(?<!${L})(?:${AGEW})\\s*(\\d{1,3})(?!\\d)`, "gu"), " age $1 ");
  r(new RegExp(`(\\d{1,3})\\s*(?:${YEARS})(?!${L})`, "gu"), " $1 years ");
  // group by
  r(new RegExp(`(?<!${L})(?:బూత్|booth|part|పార్ట్)\\s*(?:వారీగా|vaaree|variga|vaari)`, "gu"), " booth wise ");
  r(new RegExp(`(?<!${L})(?:${AGEW})\\s*(?:వారీగా|vaaree|variga|vaari)|age\\s*wise`, "gu"), " age wise ");
  r(new RegExp(`(?<!${L})(?:gender|జెండర్|లింగ)\\s*(?:వారీగా|vaaree|variga|vaari)`, "gu"), " gender wise ");
  // intents with a number-less age meaning
  r(new RegExp(`(?<!${L})(?:అతి|అత్యధిక|ఈ)?\\s*(?:పెద్ద|ఎక్కువ|అత్యధిక|yekkuva|ekkuva|pedda)\\s*(?:${AGEW})|అత్యధిక వయసు`, "gu"), " oldest ");
  r(new RegExp(`(?<!${L})(?:అతి)?\\s*(?:చిన్న|తక్కువ|takkuva|chinna)\\s*(?:${AGEW})`, "gu"), " youngest ");
  r(new RegExp(`(?:సగటు|sagatu|average)\\s*(?:${AGEW})`, "gu"), " average age ");
  r(W("యువత|యువకులు|యువతి|yuvatha|yuvakulu|yuvathi"), " youth ");
  r(W("వృద్ధులు|పెద్దవారు|సీనియర్ సిటిజన్లు|సీనియర్|vruddhulu|vruddhudu|seniors?"), " senior citizens ");
  r(W("కొత్త ఓటర్లు|కొత్త|మొదటిసారి|మొదటి సారి|kotha|kothaga"), " new voters ");
  // genders; both present -> gender split
  const hasF = new RegExp(FEMALE, "u").test(t), hasM = new RegExp(MALE, "u").test(t);
  if (hasF && hasM) { r(W(FEMALE), " "); r(W(MALE), " "); t += " gender wise "; }
  else { r(W(FEMALE), " female "); r(W(MALE), " male "); }
  // names
  r(new RegExp(`(\\S+)\\s+(?:అనే|ఆనే|ane|ani)\\s+(?:పేరు|peru)`, "gu"), " named $1 ");
  r(new RegExp(`(?:పేరు|peru)\\s+(\\S+)\\s+(?:తో|tho)\\s+(?:మొదలయ్యే|modalaiyye|modalayye)`, "gu"), " names starting with $1 ");
  r(new RegExp(`(\\S+)\\s+(?:పేరు గల|పేరు ఉన్న|peru unna)`, "gu"), " named $1 ");
  r(new RegExp(`(\\S+)\\s+తో మొదలయ్యే`, "gu"), " names starting with $1 ");
  // intents
  const count = /ఎంతమంది|ఎంత మంది|ఎంత|ఎన్ని|లెక్క|సంఖ్య|(?:entha|enni)\s*mandi|entha|enni|lekka|sankhya|\bmandi\b/u;
  const counted = count.test(t);
  r(new RegExp(count.source, "gu"), " how many ");
  r(W("మొత్తం|motham"), " total ");
  r(W("చూపించు|జాబితా|chupinchu|jabita|chupinchandi"), " list ");
  if (!counted && /చెప్పు|cheppu/u.test(t) && !/total/.test(t)) t += " list ";
  return t.replace(/\s+/g, " ").trim();
}
