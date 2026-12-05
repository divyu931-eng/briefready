/* The hand-off between Screen 1 (intake) and Screen 2 (review).
   Kept in sessionStorage so a refresh does not throw away a finished audit,
   but a new tab starts clean. Projects live in localStorage (see util.ts). */
import type { AuditContract, ParsedWhatsapp } from "./types";

const KEY = "briefready.audit.v1";

export interface AuditSession {
  sourceText: string;            // the exact text that was audited
  audit: AuditContract;          // locked contract, untouched
  parsed?: ParsedWhatsapp | null; // set when the input was a WhatsApp export
  createdAt: number;
}

export function putSession(s: AuditSession) {
  if (typeof window !== "undefined") sessionStorage.setItem(KEY, JSON.stringify(s));
  return s;
}

export function getSession(): AuditSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as AuditSession) : null;
  } catch { return null; }
}
