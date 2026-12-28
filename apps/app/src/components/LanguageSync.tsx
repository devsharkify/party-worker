import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { UserPublic } from "@pw/shared";
import { useAuth } from "../auth/auth-context";
import { getChosenLanguage } from "../i18n";

/**
 * Keeps the phone and the account on one language. The account's language decides
 * poster captions, so a switch on the phone must reach it; on a new phone the
 * account's language is used until the worker picks another.
 */
export function LanguageSync() {
  const { user, setUser, api } = useAuth();
  const { i18n } = useTranslation();
  const saved = user?.preferredLanguage;

  useEffect(() => {
    if (!user || !saved) return;
    let active = true;
    void (async () => {
      const chosen = await getChosenLanguage();
      if (!active) return;
      if (!chosen) {
        if (saved !== i18n.language) await i18n.changeLanguage(saved);
        return;
      }
      if (chosen === saved) return;
      const updated = await api<Partial<UserPublic>>("/users/me", {
        method: "PATCH",
        body: JSON.stringify({ preferredLanguage: chosen }),
      });
      if (active) setUser({ ...user, ...updated });
      // Offline: tried again the next time the app opens.
    })().catch(() => undefined);
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, saved, i18n.language]);

  return null;
}
