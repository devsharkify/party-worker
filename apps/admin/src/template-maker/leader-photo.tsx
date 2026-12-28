"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAdmin } from "../admin-auth";
import { useToast } from "../ui";
import { LEADER_PHOTO } from "./pictures";
import { smallButton } from "./properties";

interface LeaderPhoto {
  /** undefined while loading, null when HQ has not uploaded one: the built-in photo is used. */
  url: string | null | undefined;
  save: (file: File | null) => Promise<void>;
}

const Ctx = createContext<LeaderPhoto>({ url: undefined, save: async () => undefined });
export const useLeaderPhoto = () => useContext(Ctx);

const MAX_MB = 8;

export function LeaderPhotoProvider({ children }: { children: ReactNode }) {
  const { api, uploadFile } = useAdmin();
  const { toast } = useToast();
  const [url, setUrl] = useState<string | null>();

  useEffect(() => {
    api<{ url: string | null }>("/templates/leader-photo")
      .then((r) => setUrl(r.url))
      .catch((e: Error) => toast(`The leader's photo could not be loaded: ${e.message}`, "error"));
  }, [api, toast]);

  const save = useCallback(
    async (file: File | null) => {
      const imageKey = file ? (await uploadFile(file)).key : null;
      const saved = await api<{ url: string | null }>("/templates/leader-photo", { method: "PUT", body: JSON.stringify({ imageKey }) });
      setUrl(saved.url);
    },
    [api, uploadFile],
  );

  const value = useMemo(() => ({ url, save }), [url, save]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** One photo of the party leader, used on every banner that has a "Party leader" part. */
export function LeaderPhotoCard() {
  const { url, save } = useLeaderPhoto();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function change(file: File | null) {
    if (file && file.size > MAX_MB * 1024 * 1024) return toast(`Choose a picture under ${MAX_MB} MB.`, "error");
    setBusy(true);
    try {
      await save(file);
      toast(file ? "The leader's photo is now on every banner." : "Back to the standard photo.", "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-wrap items-center gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border-4 border-[#F5C518] bg-navy">
        {url === undefined ? null : <img src={url ?? LEADER_PHOTO} alt="Party leader" className="h-full w-full object-contain object-bottom" />}
      </div>
      <div className="min-w-56 flex-1">
        <h2 className="text-lg font-bold text-slate-900">Party leader: Kalvakuntla Kavitha</h2>
        <p className="mt-1 max-w-prose text-sm text-slate-600">
          This photo appears on every banner, for every worker. Change it here once and all new banners use the new one. Use a large PNG with the background already removed, so it blends into the banner.
        </p>
      </div>
      <div className="flex gap-2">
        <button type="button" className={smallButton} disabled={busy || url === undefined} onClick={() => input.current?.click()}>
          {busy ? "Saving…" : "Change photo"}
        </button>
        {url ? <button type="button" className={smallButton} disabled={busy} onClick={() => void change(null)}>Use standard photo</button> : null}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) void change(file); e.target.value = ""; }} />
    </section>
  );
}
