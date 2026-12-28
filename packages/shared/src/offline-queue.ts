/**
 * Work saved on the phone while there is no signal, sent later in order.
 * Pure logic: storage and the network call are passed in, so it can be tested.
 */

export interface QueuedRequest {
  /** Also sent as `clientId` on creates, so the server can recognise a repeat. */
  id: string;
  method: "POST" | "PATCH";
  path: string;
  body: Record<string, unknown>;
  createdAt: string;
  tries: number;
  /** Set when the server refused it; the worker decides what to do. */
  error?: string;
}

export type SendResult = { kind: "sent" } | { kind: "retry" } | { kind: "failed"; reason: string };

export interface OfflineQueueDeps {
  load: () => Promise<QueuedRequest[]>;
  save: (items: QueuedRequest[]) => Promise<void>;
  send: (item: QueuedRequest) => Promise<SendResult>;
  onChange?: (items: QueuedRequest[]) => void;
}

/** Statuses that say "not now", as opposed to "never". */
const RETRY_STATUSES = [401, 408, 425, 429, 502, 503, 504];

/** `status` is undefined when the request never reached the server. */
export function isTemporaryFailure(status: number | undefined): boolean {
  return status === undefined || RETRY_STATUSES.includes(status);
}

/** Refused edits of `path` without the fields that were just saved; edits left empty are dropped. */
function dropSaved(items: QueuedRequest[], path: string, saved: Record<string, unknown>): QueuedRequest[] {
  const isStale = (i: QueuedRequest) => i.method === "PATCH" && i.path === path && Boolean(i.error);
  if (!items.some(isStale)) return items;
  return items.flatMap((i) => {
    if (!isStale(i)) return [i];
    const body = Object.fromEntries(Object.entries(i.body).filter(([key]) => !(key in saved)));
    return Object.keys(body).length > 0 ? [{ ...i, body }] : [];
  });
}

export class OfflineQueue {
  private items: QueuedRequest[] = [];
  private sendingId: string | null = null;
  private flushing: Promise<void> | null = null;
  private closed = false;
  private opening: Promise<void> | null = null;

  constructor(private readonly deps: OfflineQueueDeps) {}

  /** Read saved work once. Everything else waits for it, or it would overwrite that work. */
  open(): Promise<void> {
    this.opening ??= this.deps
      .load()
      .then((saved) => {
        this.items = saved;
        this.deps.onChange?.(saved);
      })
      .catch((e) => {
        this.opening = null;
        throw e;
      });
    return this.opening;
  }

  /** Stop sending (signed out). Saved work stays on the phone. */
  close(): void {
    this.closed = true;
  }

  list(): QueuedRequest[] {
    return this.items;
  }

  /** True when older work for the same record is waiting, so new work must wait too. */
  hasPending(path: string): boolean {
    return this.items.some((i) => i.path === path && !i.error);
  }

  async add(req: Pick<QueuedRequest, "id" | "method" | "path" | "body">): Promise<void> {
    await this.open();
    const twin =
      req.method === "PATCH"
        ? this.items.find(
            (i) => i.method === "PATCH" && i.path === req.path && !i.error && i.id !== this.sendingId,
          )
        : undefined;
    // Several edits of one record become one request holding the latest values.
    const next = twin
      ? this.items.map((i) => (i === twin ? { ...i, body: { ...i.body, ...req.body } } : i))
      : [...this.items, { ...req, createdAt: new Date().toISOString(), tries: 0 }];
    await this.commit(next);
  }

  /** Newer values for this record reached the server: a refused older edit must not bring its own back. */
  async supersede(path: string, saved: Record<string, unknown>): Promise<void> {
    const next = dropSaved(this.items, path, saved);
    if (next !== this.items) await this.commit(next);
  }

  async discard(id: string): Promise<void> {
    await this.commit(this.items.filter((i) => i.id !== id));
  }

  /** Put refused items back in line. */
  async retryFailed(): Promise<void> {
    await this.commit(this.items.map((i) => (i.error ? { ...i, error: undefined, tries: 0 } : i)));
  }

  /** Send everything that can go now. Calls while one is running share it. */
  flush(): Promise<void> {
    this.flushing ??= this.run().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async run(): Promise<void> {
    await this.open();
    while (!this.closed) {
      const item = this.items.find((i) => !i.error);
      if (!item) return;
      this.sendingId = item.id;
      let result: SendResult;
      try {
        result = await this.deps.send(item);
      } finally {
        this.sendingId = null;
      }
      if (result.kind === "retry") {
        await this.commit(this.items.map((i) => (i.id === item.id ? { ...i, tries: i.tries + 1 } : i)));
        return;
      }
      if (result.kind === "sent") {
        const rest = this.items.filter((i) => i.id !== item.id);
        await this.commit(item.method === "PATCH" ? dropSaved(rest, item.path, item.body) : rest);
      } else {
        const { reason } = result;
        await this.commit(this.items.map((i) => (i.id === item.id ? { ...i, error: reason } : i)));
      }
    }
  }

  private async commit(next: QueuedRequest[]): Promise<void> {
    this.items = next;
    this.deps.onChange?.(next);
    await this.deps.save(next);
  }
}
