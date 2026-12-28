import { Platform } from "react-native";

/**
 * Speaking instead of typing, with the browser's own speech service. The
 * installed app has no such service built in, so there the keyboard's
 * microphone key is used.
 */

export type VoiceLanguage = "en-IN" | "te-IN" | "hi-IN";

export interface VoiceHandlers {
  onText: (text: string, isFinal: boolean) => void;
  onEnd: () => void;
  onError: (reason: "blocked" | "offline" | "unheard") => void;
}

interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | undefined {
  if (Platform.OS !== "web" || typeof window === "undefined") return undefined;
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const canListen = () => recognitionClass() !== undefined;

/** Starts listening; call the returned function to stop. */
export function listen(language: VoiceLanguage, handlers: VoiceHandlers): () => void {
  const Service = recognitionClass();
  if (!Service) {
    handlers.onEnd();
    return () => undefined;
  }
  const service = new Service();
  service.lang = language;
  service.interimResults = true;
  service.onresult = (e) => {
    const parts = Array.from(e.results);
    handlers.onText(parts.map((r) => r[0].transcript).join(""), parts[parts.length - 1]?.isFinal ?? false);
  };
  service.onerror = (e) => {
    // Stopping on purpose is reported as an error too.
    if (e.error === "aborted") return;
    if (e.error === "not-allowed" || e.error === "service-not-allowed") handlers.onError("blocked");
    else handlers.onError(e.error === "network" ? "offline" : "unheard");
  };
  service.onend = handlers.onEnd;
  service.start();
  return () => service.abort();
}
