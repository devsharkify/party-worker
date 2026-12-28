/** "Sun, 3 Jan, 5:30 pm" in the reader's language. */
export function formatWhen(iso: string, isTelugu: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(isTelugu ? "te-IN" : "en-IN", {
    weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
  });
}

export const isOver = (iso: string): boolean => new Date(iso).getTime() < Date.now();
