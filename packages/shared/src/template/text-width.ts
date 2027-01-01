/**
 * Widths of Anek Telugu ExtraBold, the widest banner font, in hundredths of the
 * font size. Phones cannot measure text before drawing it.
 */
const LATIN = [
  24, 27, 43, 59, 55, 80, 69, 22, 34, 34, 40, 51, 24, 37, 25, 47, 62, 38, 51, 52,
  59, 56, 59, 50, 59, 59, 26, 26, 51, 52, 51, 47, 86, 64, 62, 53, 63, 55, 53, 64,
  66, 29, 42, 62, 51, 81, 66, 65, 60, 65, 61, 55, 57, 65, 62, 87, 61, 60, 55, 32,
  47, 32, 47, 44, 36, 54, 58, 45, 58, 54, 39, 54, 58, 27, 27, 56, 27, 87, 58, 56,
  58, 58, 40, 47, 41, 58, 54, 79, 55, 54, 48, 35, 27, 35, 56,
];
const LATIN_START = 0x20;
/** A vowel sign holds only what it adds to its letter. */
const TELUGU = [
  0, 38, 66, 43, 20, 83, 83, 78, 117, 87, 130, 151, 102, 0, 78, 78, 78, 0, 79, 79,
  84, 60, 84, 64, 113, 79, 81, 81, 79, 134, 104, 83, 67, 78, 78, 87, 86, 80, 80, 80,
  77, 0, 78, 78, 81, 81, 112, 134, 66, 92, 78, 77, 92, 78, 72, 78, 78, 124, 0, 0,
  20, 67, 47, 0, 0, 35, 81, 22, 52, 0, 1, 0, 1, 0, 46, 46, 45, 0,
];
const TELUGU_START = 0xc00;
const VIRAMA = 0xc4d;
/** A letter written small below the one before it. */
const BELOW_LETTER = 25;
const UNKNOWN_LETTER = 100;
/** Joining two letters can come out slightly wider than the parts. */
const MARGIN = 1.02;

/** Close to the real width, and almost never below it. */
export function guessTextWidth(text: string, size: number): number {
  let total = 0;
  let previous = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code >= TELUGU_START && code <= VIRAMA) {
      total += previous === VIRAMA ? BELOW_LETTER : TELUGU[code - TELUGU_START]!;
    } else if (!/\p{M}|\p{Cf}/u.test(ch)) {
      total += LATIN[code - LATIN_START] ?? UNKNOWN_LETTER;
    }
    previous = code;
  }
  return (total / 100) * size * MARGIN;
}
