export const CERT_ID_PLACEHOLDER = "MCMC/TG/2026/0001";

/** Mirrors the server rule: at least 5 characters and not a bare prefix ending in "/". */
export function isValidCertId(value: string): boolean {
  const v = value.trim();
  return v.length >= 5 && !v.endsWith("/");
}
