import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { resources, DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES } from "@pw/shared";

const LANG_KEY = "pw_lang";

void i18n.use(initReactI18next).init({
  resources,
  lng: DEFAULT_LANGUAGE,
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

// Restore a previously chosen language.
void AsyncStorage.getItem(LANG_KEY).then((saved) => {
  if (saved && (SUPPORTED_LANGUAGES as string[]).includes(saved) && saved !== i18n.language) {
    void i18n.changeLanguage(saved);
  }
});

/** The language picked on this phone, or null when nobody has picked one yet. */
export function getChosenLanguage(): Promise<string | null> {
  return AsyncStorage.getItem(LANG_KEY);
}

export async function setLanguage(lang: string): Promise<void> {
  // Stored first: LanguageSync reads it as soon as the language changes.
  await AsyncStorage.setItem(LANG_KEY, lang);
  await i18n.changeLanguage(lang);
}

// Screen readers and browser translation go by the page language.
if (typeof document !== "undefined") {
  i18n.on("languageChanged", (lang) => {
    document.documentElement.lang = lang;
  });
}

export default i18n;
