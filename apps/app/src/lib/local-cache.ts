import AsyncStorage from "@react-native-async-storage/async-storage";
import type { UserPublic } from "@pw/shared";
import { isOffline, statusOf } from "./api-error";

/**
 * The last copy of a few screens a worker needs in places without signal.
 * Holds voter details, so it is wiped on sign-out.
 */
const PREFIX = "pw_cache:";
const USER_KEY = `${PREFIX}user`;

export type ApiFn = <T>(path: string, opts?: RequestInit) => Promise<T>;

async function read<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

async function write(key: string, value: unknown): Promise<void> {
  // A full phone must not break the screen; the copy is only a convenience.
  await AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => undefined);
}

export const readCache = <T>(path: string) => read<T>(PREFIX + path);

export async function updateCache<T>(path: string, change: (old: T) => T): Promise<void> {
  const old = await readCache<T>(path);
  if (old) await write(PREFIX + path, change(old));
}

/** Fetch and keep a copy; without signal, return the copy. */
export async function cachedGet<T>(api: ApiFn, path: string): Promise<{ data: T; fromPhone: boolean }> {
  try {
    const data = await api<T>(path);
    await write(PREFIX + path, data);
    return { data, fromPhone: false };
  } catch (e) {
    if (statusOf(e) === 403) await forgetRefused(path);
    const saved = isOffline(e) ? await readCache<T>(path) : null;
    if (!saved) throw e;
    return { data: saved, fromPhone: true };
  }
}

/** The voter list was switched off for this person, so its copies go too. */
export const forgetVoterRoll = () => forgetOthers("/voters/", "");

async function forgetRefused(path: string): Promise<void> {
  // One voter can be refused while the rest is still allowed.
  if (path.startsWith("/voters/") && !path.startsWith("/voters/detail/")) await forgetVoterRoll();
  else await AsyncStorage.removeItem(PREFIX + path);
}

/** Drop saved copies of one kind, except the one in use. */
export async function forgetOthers(startsWith: string, keepPath: string): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  const old = keys.filter((k) => k.startsWith(PREFIX + startsWith) && k !== PREFIX + keepPath);
  if (old.length > 0) await AsyncStorage.multiRemove(old);
}

export const rememberUser = (user: UserPublic) => write(USER_KEY, user);
export const rememberedUser = () => read<UserPublic>(USER_KEY);

export async function clearLocalCache(): Promise<void> {
  const keys = await AsyncStorage.getAllKeys();
  await AsyncStorage.multiRemove(keys.filter((k) => k.startsWith(PREFIX)));
}
