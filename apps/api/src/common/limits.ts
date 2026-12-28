/** Parse a client-supplied page size: junk falls back to the default, big values are capped. */
export function clampLimit(raw: string | number | undefined, fallback: number, max: number): number {
  const n = typeof raw === "number" ? raw : Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), max);
}
