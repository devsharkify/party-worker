"use client";
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { AuthResult, UserPublic } from "@pw/shared";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

interface AdminAuth {
  user: UserPublic | null;
  loading: boolean;
  requestOtp: (phone: string) => Promise<{ sent: boolean; devHint?: string }>;
  login: (phone: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  api: <T>(path: string, opts?: RequestInit) => Promise<T>;
  uploadFile: (file: File) => Promise<{ key: string; url: string }>;
  /** Fetch a file with the signed-in session and save it on this computer. */
  download: (path: string, filename: string) => Promise<void>;
}

const Ctx = createContext<AdminAuth | null>(null);

async function errMsg(res: Response): Promise<string> {
  try {
    const b = await res.json();
    const m = b?.message;
    const base: string = Array.isArray(m) ? m.join(", ") : (m ?? `Error ${res.status}`);
    // Validation failures carry the offending fields in `issues`.
    const issues: { path?: string; message?: string }[] = Array.isArray(b?.issues) ? b.issues : [];
    const detail = issues
      .slice(0, 3)
      .map((i) => [i.path, i.message].filter(Boolean).join(": "))
      .join("; ");
    return detail ? `${base}: ${detail}` : base;
  } catch {
    return `Error ${res.status}`;
  }
}

export function AdminAuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const access = useRef<string | null>(null);
  /** The in-flight refresh, shared so parallel 401s rotate the token only once. */
  const refreshing = useRef<Promise<string | null> | null>(null);

  const raw = useCallback(
    (path: string, opts: RequestInit = {}, token?: string | null) =>
      fetch(`${API}${path}`, {
        ...opts,
        credentials: "include",
        headers: {
          ...(opts.body && !(opts.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
          ...(opts.headers ?? {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      }),
    [],
  );

  const doRefresh = useCallback(() => {
    refreshing.current ??= (async () => {
      const res = await raw("/auth/refresh", { method: "POST", body: JSON.stringify({}) });
      if (!res.ok) {
        // The session is gone: go back to login. A 5xx or rate limit is not a sign-out.
        if (res.status === 401 || res.status === 403) {
          access.current = null;
          setUser(null);
        }
        return null;
      }
      const data = (await res.json()) as AuthResult;
      access.current = data.accessToken;
      setUser(data.user);
      return data.accessToken;
    })().finally(() => {
      refreshing.current = null;
    });
    return refreshing.current;
  }, [raw]);

  /** Send with the current token; on 401, refresh (once) and resend. */
  const send = useCallback(
    async (path: string, opts: RequestInit) => {
      const used = access.current;
      const res = await raw(path, opts, used);
      if (res.status !== 401) return res;
      // Another request may already have refreshed while this one was in flight.
      const tok = access.current !== used ? access.current : await doRefresh();
      return tok ? raw(path, opts, tok) : res;
    },
    [raw, doRefresh],
  );

  const api = useCallback(
    async <T,>(path: string, opts: RequestInit = {}): Promise<T> => {
      const res = await send(path, opts);
      // The status tells the video sender whether trying again can help.
      if (!res.ok) throw Object.assign(new Error(await errMsg(res)), { status: res.status });
      if (res.status === 204) return undefined as T;
      return (await res.json()) as T;
    },
    [send],
  );

  const uploadFile = useCallback(
    async (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      const res = await send("/creatives/upload", { method: "POST", body: fd });
      if (!res.ok) throw new Error(await errMsg(res));
      return res.json();
    },
    [send],
  );

  const download = useCallback(
    async (path: string, filename: string) => {
      const res = await send(path, {});
      if (!res.ok) throw new Error(await errMsg(res));
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      // Some browsers read the address a moment after the click.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    [send],
  );

  const requestOtp = useCallback(
    async (phone: string) => {
      const res = await raw("/auth/request-otp", { method: "POST", body: JSON.stringify({ phone }) });
      if (!res.ok) throw new Error(await errMsg(res));
      return res.json();
    },
    [raw],
  );

  const login = useCallback(
    async (phone: string, code: string) => {
      const res = await raw("/auth/verify-otp", {
        method: "POST",
        body: JSON.stringify({ phone, code, client: "web" }),
      });
      if (!res.ok) throw new Error(await errMsg(res));
      const data = (await res.json()) as AuthResult;
      access.current = data.accessToken;
      setUser(data.user);
    },
    [raw],
  );

  const logout = useCallback(async () => {
    await raw("/auth/logout", { method: "POST", body: JSON.stringify({}) }).catch(() => undefined);
    access.current = null;
    setUser(null);
  }, [raw]);

  useEffect(() => {
    void doRefresh().finally(() => setLoading(false));
  }, [doRefresh]);

  return (
    <Ctx.Provider value={{ user, loading, requestOtp, login, logout, api, uploadFile, download }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAdmin(): AdminAuth {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAdmin outside provider");
  return c;
}
