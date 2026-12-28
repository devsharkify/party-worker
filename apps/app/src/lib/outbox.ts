import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { isTemporaryFailure, OfflineQueue, type QueuedRequest, type SendResult } from "@pw/shared";
import { isOffline, statusOf } from "./api-error";
import type { ApiFn } from "./local-cache";

/**
 * Work done without signal: kept on the phone per worker, sent when the
 * connection returns. It survives sign-out so nobody loses a day's canvassing.
 */
const KEY = "pw_outbox:";
/** On a weak signal, give up waiting and keep the entry on the phone. */
const SEND_TIMEOUT_MS = 20_000;
/** A request that crashes the server this often is set aside, not retried forever. */
const MAX_SERVER_ERRORS = 5;

let queue: OfflineQueue | null = null;
let send: ApiFn | null = null;
let items: QueuedRequest[] = [];
const listeners = new Set<() => void>();

function publish(next: QueuedRequest[]): void {
  items = next;
  listeners.forEach((l) => l());
}

export function newId(): string {
  const native = globalThis.crypto?.randomUUID?.bind(globalThis.crypto);
  if (native) return native();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === "x" ? r : (r & 3) | 8).toString(16);
  });
}

async function call<T>(api: ApiFn, req: Pick<QueuedRequest, "method" | "path" | "body">): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), SEND_TIMEOUT_MS);
  try {
    return await api<T>(req.path, { method: req.method, body: JSON.stringify(req.body), signal: abort.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function deliver(api: ApiFn, item: QueuedRequest): Promise<SendResult> {
  try {
    await call(api, item);
    return { kind: "sent" };
  } catch (e) {
    const status = statusOf(e);
    if (isTemporaryFailure(status)) return { kind: "retry" };
    if (status === 500 && item.tries < MAX_SERVER_ERRORS) return { kind: "retry" };
    return { kind: "failed", reason: (e as Error).message };
  }
}

async function loadSaved(key: string): Promise<QueuedRequest[]> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as QueuedRequest[];
  } catch {
    // Damaged data: keep it aside for support and let new work be saved.
    await AsyncStorage.setItem(`${key}:damaged`, raw);
    return [];
  }
}

/** Start sending for the signed-in worker. Returns the stop function. */
export function openOutbox(userId: string, api: ApiFn): () => void {
  const key = KEY + userId;
  const mine: OfflineQueue = new OfflineQueue({
    load: () => loadSaved(key),
    save: (next) => AsyncStorage.setItem(key, JSON.stringify(next)),
    send: (item) => deliver(api, item),
    onChange: (next) => {
      if (queue === mine) publish(next);
    },
  });
  queue = mine;
  send = api;
  void mine
    .open()
    .then(() => mine.flush())
    .catch(() => undefined);
  return () => {
    mine.close();
    if (queue !== mine) return;
    queue = null;
    send = null;
    publish([]);
  };
}

export type SaveResult<T> = { queued: false; data: T } | { queued: true };

/**
 * Save now if possible, otherwise keep it on the phone. Throws only when the
 * server refused the entry or the phone could not store it.
 */
export async function saveOrQueue<T>(
  method: "POST" | "PATCH",
  path: string,
  body: Record<string, unknown>,
): Promise<SaveResult<T>> {
  if (!queue || !send) throw new Error("Please sign in again.");
  const target = queue;
  await target.open();
  const id = newId();
  const req = { id, method, path, body: method === "POST" ? { ...body, clientId: id } : body };

  // An older edit of this record is still waiting: sending now would let it overwrite this one.
  if (method === "PATCH" && target.hasPending(path)) {
    await target.add(req);
    void target.flush();
    return { queued: true };
  }
  let data: T;
  try {
    data = await call<T>(send, req);
  } catch (e) {
    if (!isOffline(e)) throw e;
    await target.add(req);
    return { queued: true };
  }
  // The save already worked; failing to tidy the old entry must not look like an error.
  if (method === "PATCH") await target.supersede(path, body).catch(() => undefined);
  return { queued: false, data };
}

export function useOutbox() {
  const list = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => items,
    () => items,
  );
  return {
    waiting: list.filter((i) => !i.error),
    refused: list.filter((i) => i.error),
    flush: () => void queue?.flush().catch(() => undefined),
    retryRefused: () => void queue?.retryFailed().then(() => queue?.flush()).catch(() => undefined),
    discard: (id: string) => void queue?.discard(id).catch(() => undefined),
  };
}
