import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Platform } from "react-native";
import type { AuthResult, UserPublic } from "@pw/shared";
import { API_URL, isWeb } from "../config";
import { tokenStore } from "./token-store";
import { CONSTITUENCY_NAMES } from "../data/telangana";
import { clearOnboarded } from "../lib/onboarding";
import { ApiError } from "../lib/api-error";
import { clearLocalCache, rememberedUser, rememberUser } from "../lib/local-cache";


// ---------------------------------------------------------------------------

interface AuthContextValue {
  user: UserPublic | null;
  loading: boolean;
  /** Session restore failed for a non-auth reason (offline, server down). */
  restoreFailed: boolean;
  retryRestore: () => void;
  requestOtp: (phone: string) => Promise<{ sent: boolean; devHint?: string }>;
  login: (phone: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Delete the account on the server, then forget it on this device. Throws if the server refuses. */
  deleteAccount: () => Promise<void>;
  refreshUser: () => Promise<void>;
  setUser: (u: UserPublic) => void;
  api: <T>(path: string, opts?: RequestInit) => Promise<T>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function captureLocationForUser(
  userId: string,
  apiFn: <T>(path: string, opts?: RequestInit) => Promise<T>,
): Promise<void> {
  try {
    const Location = await import("expo-location");
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== "granted") return;

    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    const [addr] = await Location.reverseGeocodeAsync({
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
    });

    const candidates = [addr?.subregion, addr?.city, addr?.district, addr?.name]
      .filter((s): s is string => !!s);

    const matched = CONSTITUENCY_NAMES.find((name) =>
      candidates.some(
        (c) =>
          c.toLowerCase().includes(name.toLowerCase()) ||
          name.toLowerCase().includes(c.toLowerCase()),
      ),
    );

    if (matched) {
      await apiFn("/users/me", {
        method: "PATCH",
        body: JSON.stringify({ constituency: matched }),
      });
    }
  } catch {
    // Non-critical — location is best-effort
  }
}

async function parseError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    const issue = body?.issues?.[0];
    if (body?.message === "Validation failed" && issue?.message) {
      return issue.path ? `${issue.path}: ${issue.message}` : issue.message;
    }
    const m = body?.message ?? body?.error;
    return Array.isArray(m) ? m.join(", ") : (m ?? `Request failed (${res.status})`);
  } catch {
    return `Request failed (${res.status})`;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserPublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const accessRef = useRef<string | null>(null);
  // Single-flight guard: refresh tokens ROTATE, so concurrent 401s must share
  // one refresh call — parallel refreshes trip reuse-detection and fail.
  const refreshInFlight = useRef<Promise<string | null> | null>(null);

  const rawFetch = useCallback(
    (path: string, opts: RequestInit = {}, token?: string | null) =>
      fetch(`${API_URL}${path}`, {
        ...opts,
        credentials: "include",
        headers: {
          // Set Content-Type only when there is a body — skip for FormData (browser sets multipart+boundary)
          // and for bodyless POSTs/DELETEs to avoid NestJS rejecting empty JSON bodies.
          ...(opts.body != null && !(opts.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
          "bypass-tunnel-reminder": "true",
          ...(opts.headers ?? {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      }),
    [],
  );

  /** Forget the session on this device (explicit logout or a rejected refresh). */
  const clearSession = useCallback(async () => {
    await tokenStore.setRefresh(null).catch(() => undefined);
    await clearOnboarded().catch(() => undefined);
    await clearLocalCache().catch(() => undefined);
    // Drop anything the service worker cached for this account.
    if (isWeb && typeof caches !== "undefined") {
      await caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => undefined);
    }
    accessRef.current = null;
    setUser(null);
  }, []);

  // Resolves null only when there is no valid session. Network and server
  // failures throw, so a worker in a dead zone is never signed out.
  const doRefresh = useCallback((): Promise<string | null> => {
    if (refreshInFlight.current) return refreshInFlight.current;
    const run = (async (): Promise<string | null> => {
      try {
        const refreshToken = await tokenStore.getRefresh();
        if (!isWeb && !refreshToken) return null;
        const res = await rawFetch("/auth/refresh", {
          method: "POST",
          body: JSON.stringify(isWeb ? {} : { refreshToken }),
        });
        if (res.status === 401 || res.status === 403) {
          await clearSession();
          return null;
        }
        if (!res.ok) throw new ApiError(await parseError(res), res.status);
        const data = (await res.json()) as AuthResult;
        accessRef.current = data.accessToken;
        if (!isWeb && data.refreshToken) await tokenStore.setRefresh(data.refreshToken);
        setUser(data.user);
        return data.accessToken;
      } finally {
        refreshInFlight.current = null;
      }
    })();
    refreshInFlight.current = run;
    return run;
  }, [rawFetch, clearSession]);

  // `loading` stays true while the restore has failed, so no screen treats the
  // worker as signed out and redirects to login.
  const retryRestore = useCallback(() => {
    setRestoreFailed(false);
    doRefresh()
      .then(() => setLoading(false))
      .catch(async () => {
        // No signal: open with the last known profile. The server still checks
        // the session on the first request that gets through.
        const known = await rememberedUser();
        if (!known) {
          setRestoreFailed(true);
          return;
        }
        setUser((current) => current ?? known);
        setLoading(false);
      });
  }, [doRefresh]);

  const api = useCallback(
    async <T,>(path: string, opts: RequestInit = {}): Promise<T> => {
      let res = await rawFetch(path, opts, accessRef.current);
      if (res.status === 401) {
        const token = await doRefresh();
        if (token) res = await rawFetch(path, opts, token);
      }
      if (!res.ok) throw new ApiError(await parseError(res), res.status);
      if (res.status === 204) return undefined as T;
      return (await res.json()) as T;
    },
    [rawFetch, doRefresh],
  );

  const requestOtp = useCallback(async (phone: string) => {
    const res = await rawFetch("/auth/request-otp", {
      method: "POST",
      body: JSON.stringify({ phone }),
    });
    if (!res.ok) throw new ApiError(await parseError(res), res.status);
    return res.json();
  }, [rawFetch]);

  const login = useCallback(async (phone: string, code: string) => {
    const res = await rawFetch("/auth/verify-otp", {
      method: "POST",
      body: JSON.stringify({ phone, code, client: isWeb ? "web" : "native" }),
    });
    if (!res.ok) throw new ApiError(await parseError(res), res.status);
    const data = (await res.json()) as AuthResult;
    accessRef.current = data.accessToken;
    if (!isWeb && data.refreshToken) await tokenStore.setRefresh(data.refreshToken);
    setUser(data.user);
    setRestoreFailed(false);
    setLoading(false);

    // Silently capture GPS on native if constituency not yet set
    if (Platform.OS !== "web" && !data.user.constituency) {
      void captureLocationForUser(data.user.id, api);
    }
  }, [rawFetch, api]);

  const logout = useCallback(async () => {
    const refreshToken = await tokenStore.getRefresh();
    await rawFetch("/auth/logout", {
      method: "POST",
      body: JSON.stringify(isWeb ? {} : { refreshToken }),
    }).catch(() => undefined);
    await clearSession();
  }, [rawFetch, clearSession]);

  const deleteAccount = useCallback(async () => {
    await api("/users/me", { method: "DELETE", body: JSON.stringify({ confirm: true }) });
    await clearSession();
  }, [api, clearSession]);

  const refreshUser = useCallback(async () => {
    setUser(await api<UserPublic>("/users/me"));
  }, [api]);

  useEffect(() => {
    retryRestore();
  }, [retryRestore]);

  useEffect(() => {
    if (user) void rememberUser(user);
  }, [user]);

  // Register Expo push token whenever the user logs in (native only)
  useEffect(() => {
    if (!user || isWeb) return;

    void (async () => {
      try {
        // Dynamically import to avoid breaking the web bundle
        const Notifications = await import("expo-notifications");
        const { status: existingStatus } = await Notifications.getPermissionsAsync();
        let finalStatus = existingStatus;
        if (existingStatus !== "granted") {
          const { status } = await Notifications.requestPermissionsAsync();
          finalStatus = status;
        }
        if (finalStatus !== "granted") return;

        // The EAS projectId is required for a valid token in release builds.
        const Constants = (await import("expo-constants")).default;
        const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
        const tokenData = await Notifications.getExpoPushTokenAsync(
          projectId ? { projectId } : undefined,
        );
        const platform = Platform.OS === "ios" ? "ios" : "android";

        await api("/push/token", {
          method: "POST",
          body: JSON.stringify({ token: tokenData.data, platform }),
        });
      } catch {
        // Non-critical — silently ignore errors (simulator / web)
      }
    })();
  }, [user, api]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        restoreFailed,
        retryRestore,
        requestOtp,
        login,
        logout,
        deleteAccount,
        refreshUser,
        setUser,
        api,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
