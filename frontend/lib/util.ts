/* Helpers shared by the screens. Nothing here invents a value: every fallback
   is the literal "To be confirmed" the contract requires. */

export const TBC = "To be confirmed";

export const isTbc = (v: string | null | undefined) =>
  !v || !v.trim() || v.trim().toLowerCase() === TBC.toLowerCase();

export function currency(n: number | null | undefined) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
  return "₹" + Number(n).toLocaleString("en-IN");
}

export function usd(n: number | null | undefined) {
  if (n === null || n === undefined) return "Check vendor pricing";
  return "$" + Number(n).toFixed(2) + "/mo";
}

/** ISO date from whatever the brief holds ("12 Dec 2026", "2026-12-12"). */
export function toIsoDate(input: string | null | undefined): string | null {
  if (!input) return null;
  const s = String(input).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = s.match(/\b(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{4})?/i);
  if (m) {
    const months = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
    const year = m[3] ? Number(m[3]) : new Date().getFullYear();
    const d = new Date(year, months.indexOf(m[2].toLowerCase()), Number(m[1]));
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  return null;
}

/** A brief's difficulty band from the deliverables' hour weights. */
export function difficultyFromHours(hours: number): "Low" | "Medium" | "High" {
  if (hours >= 60) return "High";
  if (hours >= 25) return "Medium";
  return "Low";
}

export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}

/** localStorage helpers — the triage board persists here, with a clear/delete. */
const KEY = "briefready.projects.v1";

export function loadProjects<T>(): T[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch { return []; }
}

export function saveProjects<T>(list: T[]): T[] {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  }
  return list;
}
