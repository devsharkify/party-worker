import type { Env } from "./env";

/** The deployed front ends, allowed even if WEB_APP_URL / ADMIN_URL are not set. */
const KNOWN_ORIGINS = [
  "https://mytrs-worker-app.vercel.app",
  "https://admin-zeta-gold-53.vercel.app",
];

/** Preview deployments of OUR Vercel team only (the team slug is the suffix). */
const TEAM_PREVIEW = /^https:\/\/[a-z0-9-]+-devsharkifys-projects\.vercel\.app$/;

const LOCALHOST = /^https?:\/\/(localhost|127\.0\.0\.1):\d+$/;

/**
 * Origins allowed to make credentialed requests. The refresh cookie is
 * SameSite=None, so any origin let in here can act as a signed-in user: every
 * pattern must be anchored and must not match names a stranger can register.
 */
export function allowedOrigins(
  env: Pick<Env, "WEB_APP_URL" | "ADMIN_URL" | "NODE_ENV">,
): (string | RegExp)[] {
  const configured = [env.WEB_APP_URL, env.ADMIN_URL].map((u) => u.trim().replace(/\/+$/, ""));
  return [
    ...configured,
    ...KNOWN_ORIGINS,
    TEAM_PREVIEW,
    ...(env.NODE_ENV === "production" ? [] : [LOCALHOST]),
  ];
}

export function isAllowedOrigin(origin: string, allowed: (string | RegExp)[]): boolean {
  return allowed.some((a) => (typeof a === "string" ? a === origin : a.test(origin)));
}
