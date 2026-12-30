"use client";
import { useCallback, useEffect, useState } from "react";
import type { AutoPublishCount, AutoPublishStatus } from "@pw/shared";
import { useAdmin } from "./admin-auth";
import { LoadError } from "./load-error";
import { useToast } from "./ui";

const MAX_EXTRA_CAPTIONS = 5;

const REFRESH_MS = 10_000;

const accounts = (n: number) => `${n.toLocaleString("en-IN")} account${n === 1 ? "" : "s"}`;

/** Sends one post to every worker's app. Each worker taps Post for their own accounts; this shows how far it is. */
export function PublishToAll({ creativeId, title, isVideo, onStarted, onClose }: {
  creativeId: string;
  title: string;
  isVideo: boolean;
  /** A draft goes live in the feed too, so the list must be read again. */
  onStarted: () => void;
  onClose: () => void;
}) {
  const { api } = useAdmin();
  const { toast } = useToast();
  const [status, setStatus] = useState<AutoPublishStatus>();
  const [loadError, setLoadError] = useState<string>();
  const [isBusy, setIsBusy] = useState(false);
  const [withYoutube, setWithYoutube] = useState(false);
  const [captions, setCaptions] = useState<string[]>();
  const path = `/creatives/${creativeId}/publish-all`;

  const load = useCallback(async () => {
    try {
      setStatus(await api<AutoPublishStatus>(path));
      setLoadError(undefined);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [api, path]);

  useEffect(() => void load(), [load]);

  const waiting = status ? status.instagram.waiting + status.youtube.waiting : 0;
  const offered = status ? status.instagram.offered + status.youtube.offered : 0;
  const isMoving = waiting + offered > 0;
  useEffect(() => {
    if (!isMoving) return;
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [isMoving, load]);

  async function run(method: "POST" | "DELETE", done: string, body?: object) {
    setIsBusy(true);
    try {
      setStatus(await api<AutoPublishStatus>(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }));
      setCaptions(undefined);
      toast(done, "success");
      if (method === "POST") onStarted();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setIsBusy(false);
    }
  }

  const send = (done: string) =>
    run("POST", done, { youtube: withYoutube, extraCaptions: extra.map((c) => c.trim()).filter(Boolean) });
  const ready = status ? status.instagram.ready + (withYoutube ? status.youtube.ready : 0) : 0;
  const extra = captions ?? status?.extraCaptions ?? [];
  const setCaption = (index: number, text: string) => setCaptions(extra.map((c, i) => (i === index ? text : c)));
  return (
    <section aria-label={`Send "${title}" to all workers`} className="mt-3 rounded-xl border border-navy/20 bg-navy/5 p-4">
      <div className="flex items-start justify-between gap-3">
        <h4 className="font-bold text-navy">Send to all workers</h4>
        <button onClick={onClose} aria-label="Close" className="rounded px-2 text-lg leading-none text-slate-500 hover:bg-slate-200">×</button>
      </div>
      {loadError ? <LoadError message={loadError} onRetry={() => void load()} /> : null}
      {!status && !loadError ? <p className="mt-2 text-sm text-slate-500">Counting accounts…</p> : null}
      {status ? (
        <>
          <p className="mt-1 text-sm text-slate-600">
            Each worker gets it in the app with their own banner. It goes on their account only when they tap Post.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <PlatformCount name="Instagram" count={status.instagram} />
            {isVideo ? <PlatformCount name="YouTube" count={status.youtube} /> : null}
          </div>
          <fieldset className="mt-3 space-y-2">
            <legend className="text-sm font-bold text-slate-900">More captions</legend>
            <p className="text-sm text-slate-600">
              Each worker starts from a different one and can change it. The same words on every account look like spam.
            </p>
            {extra.map((text, i) => (
              <div key={i} className="flex items-start gap-2">
                <textarea
                  aria-label={`Caption ${i + 2}`}
                  value={text}
                  rows={2}
                  maxLength={2200}
                  onChange={(e) => setCaption(i, e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
                />
                <button onClick={() => setCaptions(extra.filter((_, at) => at !== i))} aria-label={`Remove caption ${i + 2}`} className="rounded px-2 text-lg text-slate-500 hover:bg-slate-200">×</button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              {extra.length < MAX_EXTRA_CAPTIONS ? (
                <button onClick={() => setCaptions([...extra, ""])} className="rounded-lg border border-navy/30 bg-white px-3 py-1.5 text-sm font-semibold text-navy hover:bg-slate-100">
                  Add a caption
                </button>
              ) : null}
              {captions && offered > 0 && ready === 0 ? (
                <button disabled={isBusy} onClick={() => void send("Captions saved.")} className="rounded-lg border border-navy/30 bg-white px-3 py-1.5 text-sm font-semibold text-navy hover:bg-slate-100 disabled:opacity-50">
                  Save captions
                </button>
              ) : null}
            </div>
          </fieldset>
          {isVideo && status.youtube.ready > 0 ? (
            <label className="mt-3 flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={withYoutube} onChange={(e) => setWithYoutube(e.target.checked)} className="mt-0.5" />
              <span>
                Also for YouTube ({accounts(status.youtube.ready)}). Only for important videos: YouTube can close channels that put up many near-identical videos.
              </span>
            </label>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {ready > 0 ? (
              <button
                disabled={isBusy}
                onClick={() => {
                  if (confirm(`Send "${title}" to the workers of ${accounts(ready)}? Each worker decides with one tap.`)) {
                    void send("Sent to the workers. Posts go up as they tap Post.");
                  }
                }}
                className="rounded-lg bg-navy px-4 py-2 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-50"
              >
                {isBusy ? "Sending…" : `Send to ${accounts(ready)}`}
              </button>
            ) : (
              <span className="text-sm font-semibold text-slate-600">
                {waiting > 0 ? "Posts are going up. You can close this page; it carries on." : offered > 0 ? "Waiting for the workers to tap Post." : "No more accounts to send to."}
              </span>
            )}
            {waiting + offered > 0 ? (
              <button
                disabled={isBusy}
                onClick={() => void run("DELETE", "Taken back. Posts already online stay there.")}
                className="rounded-lg bg-rose-100 px-4 py-2 text-sm font-bold text-rose-700 transition hover:bg-rose-200 disabled:opacity-50"
              >
                Take back the rest
              </button>
            ) : null}
          </div>
          {status.problems.length > 0 ? (
            <ul className="mt-3 max-h-60 space-y-2 overflow-y-auto text-sm">
              {status.problems.map((p) => (
                <li key={p.id} className="rounded-lg bg-white px-3 py-2">
                  <span className="font-semibold">{p.name}</span>
                  <span className="text-slate-500">
                    {" "}· {p.platform === "instagram" ? "Instagram" : "YouTube"}{p.handle ? ` @${p.handle}` : ""}
                  </span>
                  <div className={p.needsCheck ? "text-amber-800" : "text-rose-700"}>{p.error}</div>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function PlatformCount({ name, count }: { name: string; count: AutoPublishCount }) {
  const total = count.offered + count.skipped + count.waiting + count.posted + count.failed + count.check;
  const finished = count.posted;
  return (
    <div className="rounded-lg bg-white p-3">
      <div className="text-sm font-bold text-slate-900">{name}</div>
      <div className="text-sm text-slate-600">{total ? `${count.posted} of ${total} posted` : accounts(count.ready)}</div>
      {total ? (
        <div role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={total} aria-valuenow={finished} className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full origin-left bg-green-600 transition-transform" style={{ transform: `scaleX(${finished / total})` }} />
        </div>
      ) : null}
      <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-600">
        {count.offered ? <span>{count.offered} not tapped yet</span> : null}
        {count.waiting ? <span>{count.waiting} in line</span> : null}
        {count.skipped ? <span>{count.skipped} skipped</span> : null}
        {count.failed ? <span className="text-rose-700">{count.failed} failed, the worker can try again</span> : null}
        {count.check ? <span className="text-amber-800">{count.check} to check by hand</span> : null}
      </div>
    </div>
  );
}
