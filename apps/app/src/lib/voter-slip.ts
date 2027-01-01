import type { Voter } from "./voters";

/** What a slip says, in order; empty details are left out. */
export function voterSlipRows(v: Voter, boothName: string | null, lang: "te" | "en"): Array<[string, string]> {
  const te = lang === "te";
  const rows: Array<[string, string | number | null]> = [
    [te ? "పేరు" : "Name", te && v.nameTe ? v.nameTe : v.nameEn],
    [te ? "ఓటరు కార్డు (EPIC)" : "Voter ID (EPIC)", v.epicNo],
    [te ? "పోలింగ్ బూత్" : "Polling booth", boothName],
    [te ? "భాగం నంబర్" : "Part no.", v.partNo],
    [te ? "సీరియల్ నంబర్" : "Serial no.", v.serialNo],
  ];
  return rows.flatMap(([label, value]) => (value === null || value === "" ? [] : [[label, String(value)] as [string, string]]));
}

/**
 * Text a worker sends a voter before polling day: where to vote and which line
 * to look for. No party name, symbol or appeal: unofficial slips must be plain.
 */
export function voterSlipText(v: Voter, boothName: string | null, lang: "te" | "en"): string {
  const te = lang === "te";
  const note = te
    ? "ఓటు వేయడానికి గుర్తింపు కార్డు తీసుకెళ్లండి. వివరాలు voters.eci.gov.in లో సరిచూసుకోండి."
    : "Carry a photo ID to vote. Please check these details at voters.eci.gov.in.";
  return [
    te ? "🗳️ ఓటరు వివరాలు" : "🗳️ Voter details",
    ...voterSlipRows(v, boothName, lang).map(([label, value]) => `${label}: ${value}`),
    "",
    note,
  ].join("\n");
}

/** WhatsApp link to the voter's own number when it is a valid Indian mobile, else pick a chat. */
export function whatsappLink(mobile: string | null, text: string): string {
  const digits = (mobile ?? "").replace(/\D/g, "").slice(-10);
  const to = /^[6-9]\d{9}$/.test(digits) ? `91${digits}` : "";
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}
