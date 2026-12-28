import { preprocessHindi } from "./hindi";
import { preprocessTelugu } from "./telugu";

/**
 * Turns a typed or spoken question, in English, Telugu, Hindi or a mix, into
 * the plain English wording parseQuestion's rules understand.
 *
 * Telugu rules run first (they rewrite Telugu script and Latin-script Telugu
 * into English), then the shared pass that handles number words, voice
 * mishearings and Hindi. If the phone's WebView can't build the Telugu rules
 * (no regex lookbehind), they are skipped and English and Hindi still work.
 */
export function preprocessQuestion(raw: string): string {
  let text = raw;
  try {
    text = preprocessTelugu(text);
  } catch {
    // keep the original text
  }
  return preprocessHindi(text);
}
