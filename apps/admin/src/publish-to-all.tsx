"use client";
import { useCallback, useEffect, useState } from "react";
import type { AutoPublishCount, AutoPublishStatus } from "@pw/shared";
import { useAdmin } from "./admin-auth";
import { LoadError } from "./load-error";
import { useToast } from "./ui";

const REFRESH_MS = 4000;

const accounts = (n: number) => `${n.toLocaleString("en-IN")} account${n === 1 ? "" : "s"}`;

/** Puts one post on the Instagram and YouTube of every worker who allowed it, and shows how far it is. */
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
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [waiting, load]);

  async function run(method: "POST" | "DELETE", done: string) {
    setIsBusy(true);
    try {
      setStatus(await api<AutoPublishStatus>(path, { method }));
      toast(done, "success");
      if (method === "POST") onStarted();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setIsBusy(false);
    }
  }

  const ready = status ? status.instagram.ready + status.youtube.ready : 0;
  return (
    <section aria-label={`Publish "${title}" to all`} className="mt-3 rounded-xl border border-navy/20 bg-navy/5 p-4">
      <div className="flex items-start justify-between gap-3">
        <h4 className="font-bold text-navy">Publish to all</h4>
        <button onClick={onClose} aria-label="Close" className="rounded px-2 text-lg leading-none text-slate-500 hover:bg-slate-200">×</button>
      </div>
      {loadError ? <LoadError message={loadError} onRetry={() => void load()} /> : null}
      {!status && !loadError ? <p className="mt-2 text-sm text-slate-500">Counting accounts…</p> : null}
      {status ? (
        <>
          <p className="mt-1 text-sm text-slate-600">
            Each worker&apos;s own banner goes on it, then it is posted on their account.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <PlatformCount name="Instagram" count={status.instagram} />
            {isVideo ? <PlatformCount name="YouTube" count={status.youtube} /> : null}
          </div>
          {status.notAllowed > 0 ? (
            <p className="mt-3 text-sm text-slate-600">
              {accounts(status.notAllowed)} left out: the worker has not allowed the digital team to post.
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {ready > 0 ? (
              <button
                disabled={isBusy}
                onClick={() => {
                  if (confirm(`Post "${title}" on ${accounts(ready)} now? Posts that are online cannot be taken back from here.`)) {
                    void run("POST", `Sending to ${accounts(ready)}.`);
                  }
                }}
                className="rounded-lg bg-navy px-4 py-2 text-sm font-bold text-white transition hover:opacity-90 disabled:opacity-50"
              >
                {isBusy ? "Starting…" : `Publish to ${accounts(ready)}`}
              </button>
            ) : (
              <span className="text-sm font-semibold text-slate-600">
                {waiting > 0 ? "Sending. You can close this page; it carries on." : "No more accounts to post on."}
              </span>
            )}
            {waiting > 0 ? (
              <button
                disabled={isBusy}
                onClick={() => void run("DELETE", "Stopped. Posts already sent stay online.")}
                className="rounded-lg bg-rose-100 px-4 py-2 text-sm font-bold text-rose-700 transition hover:bg-rose-200 disabled:opacity-50"
              >
                Stop the rest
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
  const total = count.waiting + count.posted + count.failed + count.check;
  const finished = total - count.waiting;
  return (
    <div className="rounded-lg bg-white p-3">
      <div className="text-sm font-bold text-slate-900">{name}</div>
      <div className="text-sm text-slate-600">{total ? `${count.posted} of ${total} sent` : accounts(count.ready)}</div>
      {total ? (
        <div role="progressbar" aria-label={name} aria-valuemin={0} aria-valuemax={total} aria-valuenow={finished} className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full origin-left bg-green-600 transition-transform" style={{ transform: `scaleX(${finished / total})` }} />
        </div>
      ) : null}
      <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-600">
        {count.waiting ? <span>{count.waiting} waiting</span> : null}
        {count.failed ? <span className="text-rose-700">{count.failed} failed, can be tried again</span> : null}
        {count.check ? <span className="text-amber-800">{count.check} to check by hand</span> : null}
      </div>
    </div>
  );
}
