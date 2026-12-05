/* ============================================================
   lib/api.ts
   ONE place that talks to the FastAPI backend.

   Base URL comes from NEXT_PUBLIC_API_URL (Render in production,
   .env.local in dev). Every call:
     · normalises a missing trailing slash / stray spaces
     · times out (Render's free tier sleeps — 45s is honest)
     · turns FastAPI's {detail: "..."} into a real Error message
     · never invents or defaults any field the backend returns
   ============================================================ */
import type {
  AuditContract, HealthResponse, ParsedWhatsapp, ProjectTriageItem,
  RecommendToolsResponse, TriageResponse,
} from "./types";

const RAW_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export const API_BASE = RAW_BASE.replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  detail: unknown;
  constructor(message: string, status: number, detail?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function request<T>(path: string, init?: RequestInit, timeoutMs = 45000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(API_BASE + path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
      signal: ctrl.signal,
      cache: "no-store",
    });
    const text = await res.text();
    let body: unknown = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }

    if (!res.ok) {
      const detail = (body as { detail?: unknown })?.detail;
      const message =
        typeof detail === "string" ? detail
        : res.status === 502 ? "The AI layer could not return a valid audit. Try again, or shorten the input."
        : res.status === 422 ? "That file could not be read as a WhatsApp export."
        : res.status === 429 ? "Too many requests — wait a moment."
        : "Request failed (" + res.status + ").";
      throw new ApiError(message, res.status, detail);
    }
    return body as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if ((e as Error).name === "AbortError")
      throw new ApiError("The backend took too long. On Render's free tier the first request after a sleep can take ~30s — try again.", 408);
    throw new ApiError("Cannot reach " + API_BASE + ". Check the URL and that the backend is awake.", 0, e);
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- health ---------- */
export const health = () => request<HealthResponse>("/health", { method: "GET" }, 20000);

/* ---------- 1 · analyze (locked contract) ---------- */
export const analyze = (text: string) =>
  request<AuditContract>("/api/analyze", { method: "POST", body: JSON.stringify({ text }) }, 60000);

/* ---------- 2 · parse a WhatsApp export ---------- */
export const parseWhatsapp = (file: File) => {
  if (!/\.txt$/i.test(file.name)) {
    return Promise.reject(new ApiError("Unsupported file type. Upload the exported WhatsApp .txt file.", 400));
  }
  if (file.size > 2_000_000) {
    return Promise.reject(new ApiError("File too large. Maximum size is 2 MB.", 413));
  }
  const form = new FormData();
  form.append("file", file, file.name);
  return request<ParsedWhatsapp>("/api/parse-whatsapp", { method: "POST", body: form, headers: {} }, 30000);
};

/* ---------- 3 · triage ---------- */
export const triage = (projects: ProjectTriageItem[]) =>
  request<TriageResponse>("/api/triage", { method: "POST", body: JSON.stringify({ projects }) }, 30000);

/* ---------- 4 · tool advisor ---------- */
export const recommendTools = (confirmedDeliverables: string[]) =>
  request<RecommendToolsResponse>("/api/recommend-tools", {
    method: "POST",
    body: JSON.stringify({ confirmed_deliverables: confirmedDeliverables }),
  }, 30000);
