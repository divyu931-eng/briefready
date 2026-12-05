"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { analyze, parseWhatsapp } from "@/lib/api";
import type { AuditContract, ParsedWhatsapp } from "@/lib/types";
import { putSession } from "@/lib/store";

const SAMPLE = `[12/11/26, 9:12 PM] Riya (Client): Hi! Need a website for my bakery. Something modern and simple, should be quick right?
[12/11/26, 9:14 PM] You: Sure — how many pages were you thinking?
[12/11/26, 9:15 PM] Riya (Client): Not sure, maybe add more later. Budget is flexible 👍 should be live before Diwali
[12/11/26, 9:18 PM] Riya (Client): also we want online orders and a gallery, and our cousin will give photos later
[12/11/26, 9:20 PM] You: Do you need a logo too?
[12/11/26, 9:21 PM] Riya (Client): Maybe. My nephew made one, we can use that. Payment 50% advance ok?`;

type Stage = "idle" | "parsing" | "analyzing" | "done";

export default function IntakePage() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedWhatsapp | null>(null);
  const [stage, setStage] = useState<Stage>("idle");
  const [error, setError] = useState<string | null>(null);
  const [audit, setAudit] = useState<AuditContract | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const busy = stage === "parsing" || stage === "analyzing";
  const trimmed = text.trim();

  const onFile = useCallback(async (f: File) => {
    setError(null);
    setAudit(null);
    setParsed(null);
    if (!/\.txt$/i.test(f.name)) {
      setError("“" + f.name + "” is not a WhatsApp .txt export. Export the chat as “Without media” and drop that file.");
      setFile(null);
      return;
    }
    if (f.size > 2_000_000) {
      setError("That file is " + (f.size / 1_000_000).toFixed(1) + " MB. WhatsApp exports above 2 MB should be trimmed first.");
      setFile(null);
      return;
    }
    setFile(f);
    setStage("parsing");
    try {
      const p = await parseWhatsapp(f);
      setParsed(p);
      setText(p.cleaned_text);
      setStage("idle");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that export.");
      setStage("idle");
    }
  }, []);

  async function run() {
    setError(null);
    setAudit(null);
    if (!trimmed) {
      setError("Paste the client conversation first — the auditor reads only what the client wrote.");
      return;
    }
    if (trimmed.length < 40) {
      setError("That is " + trimmed.length + " characters. Even a short thread needs a few lines to audit.");
      return;
    }
    setStage("analyzing");
    try {
      const a = await analyze(trimmed);
      setAudit(a);
      putSession({
        sourceText: trimmed,
        audit: a,
        parsed: parsed ?? null,
        createdAt: Date.now(),
      });
      setStage("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The audit failed.");
      setStage("idle");
    }
  }

  useEffect(() => {
    if (!audit) return;
    const el = document.getElementById("intake-result");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [audit]);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_330px]">
      {/* ---------------- left: the input ---------------- */}
      <section className="glass glass-pad">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">Stage 1 · intake</p>
            <h1 className="mt-1.5 text-[26px] font-semibold leading-[1.1] tracking-[-0.035em]">
              Paste what the client actually said.
            </h1>
          </div>
          <span className={"chip " + (stage === "done" ? "chip-mint" : "")}>
            {stage === "idle" && (trimmed ? trimmed.length + " chars" : "empty")}
            {stage === "parsing" && "reading the export"}
            {stage === "analyzing" && "auditing scope"}
            {stage === "done" && "audit ready"}
          </span>
        </div>

        <p className="mt-3 max-w-[62ch] text-[13px] leading-relaxed text-[color:var(--ink-2)]">
          WhatsApp, email or Slack — paste it raw. Timestamps and “media omitted” lines are cleaned,
          then every requirement is sorted into confirmed, unclear and missing.
        </p>

        <div className="mt-5">
          <div className="mb-2 flex items-end justify-between">
            <label htmlFor="thread" className="label mb-0">client thread</label>
            <button
              type="button"
              className="text-[11px] font-semibold text-[color:var(--mint)] hover:underline"
              onClick={() => { setText(SAMPLE); setParsed(null); setFile(null); setError(null); }}
            >
              load a sample thread
            </button>
          </div>
          <textarea
            id="thread"
            value={text}
            onChange={(e) => { setText(e.target.value); setError(null); }}
            onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") run(); }}
            placeholder={"Riya: Hi! Need a website for my bakery…\nYou: How many pages?\nRiya: Not sure, maybe more later."}
            spellCheck={false}
            rows={12}
            className="input min-h-[240px] resize-y font-[inherit] leading-relaxed"
          />
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[color:var(--ink-3)]">
            <span className="num">{trimmed.length.toLocaleString("en-IN")} characters</span>
            <span>{trimmed ? trimmed.split("\n").filter(Boolean).length : 0} lines</span>
            <span>⌘/Ctrl + Enter to audit</span>
            {parsed && (
              <span className="text-[color:var(--mint)]">
                parsed · {parsed.message_count} messages · {parsed.speakers.length} speakers
              </span>
            )}
          </div>
        </div>

        {/* dropzone */}
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) onFile(f);
          }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") inputRef.current?.click(); }}
          className={
            "mt-4 cursor-pointer rounded-2xl border border-dashed px-4 py-4 text-center transition " +
            (dragging
              ? "border-[rgba(159,240,205,0.6)] bg-[rgba(159,240,205,0.08)]"
              : "border-[color:var(--line)] bg-white/[0.02] hover:border-[rgba(159,240,205,0.35)]")
          }
        >
          <input
            ref={inputRef}
            type="file"
            accept=".txt,text/plain"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }}
          />
          <p className="text-[12.5px] font-medium">
            {file ? file.name + " · " + (file.size / 1024).toFixed(0) + " KB" : "Drop a WhatsApp .txt export, or click to pick one"}
          </p>
          <p className="mt-1 text-[11px] text-[color:var(--ink-3)]">
            .txt only · max 2 MB · goes to <span className="num">POST /api/parse-whatsapp</span>
          </p>
        </div>

        {error && (
          <div role="alert" className="mt-4 rounded-xl border border-[rgba(255,156,143,0.35)] bg-[rgba(255,156,143,0.10)] px-3.5 py-3 text-[12.5px] leading-relaxed text-[#ffd7d1]">
            {error}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button className="btn btn-primary" onClick={run} disabled={busy || !trimmed}>
            {busy ? (
              <>
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#08110f] border-t-transparent" />
                {stage === "parsing" ? "Reading export…" : "Auditing…"}
              </>
            ) : (
              <>Audit this thread →</>
            )}
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => { setText(""); setParsed(null); setFile(null); setAudit(null); setError(null); setStage("idle"); }}
            disabled={busy}
          >
            Clear
          </button>
          {stage === "analyzing" && (
            <span className="text-[11.5px] text-[color:var(--ink-3)]">
              Render free tier can take ~30s on a cold start.
            </span>
          )}
        </div>

        {/* result */}
        {audit && (
          <div id="intake-result" className="mt-6 border-t border-[color:var(--line)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="eyebrow">audit returned · schema {audit.meta?.schema_version ?? "—"}</p>
              <div className="flex gap-2">
                <span className="chip chip-mint">{audit.confirmed.length} confirmed</span>
                <span className="chip chip-lemon">{audit.unclear.length} unclear</span>
                <span className="chip chip-rose">{audit.missing.length} missing</span>
              </div>
            </div>
            <ul className="mt-3 space-y-1.5 text-[12.5px] text-[color:var(--ink-2)]">
              {audit.confirmed.slice(0, 3).map((c) => (
                <li key={c.id} className="quote">{c.exact_quote}</li>
              ))}
            </ul>
            {audit.validation_warnings.length > 0 && (
              <p className="mt-3 text-[11.5px] text-[color:var(--lemon)]">
                {audit.validation_warnings.length} validation warning(s) — quotes were re-checked against the source.
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-3">
              <button className="btn btn-primary" onClick={() => router.push("/review")}>
                Open the review workspace →
              </button>
              <button className="btn" onClick={() => router.push("/board")}>Save to triage board</button>
            </div>
          </div>
        )}
      </section>

      {/* ---------------- right: what happens next ---------------- */}
      <aside className="space-y-5">
        <div className="glass glass-pad">
          <p className="eyebrow">the pipeline</p>
          <ol className="mt-3 space-y-3">
            {[
              ["01", "Ingest", "text, or a parsed export"],
              ["02", "Parse & pin", "timestamps stripped, quotes kept"],
              ["03", "Audit scope", "confirmed · unclear · missing"],
              ["04", "Brief & margin", "unresolved stays To be confirmed"],
              ["05", "Questions & tools", "risk-ranked, max 3 tools"],
              ["06", "Triage", "deadline collision check"],
            ].map(([n, t, d]) => (
              <li key={n} className="flex gap-3">
                <span className="num mt-0.5 grid h-6 w-6 flex-none place-items-center rounded-lg border border-[color:var(--line)] text-[10px] text-[color:var(--ink-3)]">
                  {n}
                </span>
                <span>
                  <b className="block text-[12.5px] font-semibold">{t}</b>
                  <span className="text-[11.5px] text-[color:var(--ink-3)]">{d}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div className="glass glass-pad">
          <p className="eyebrow">honest limits</p>
          <ul className="mt-2.5 space-y-2 text-[12px] leading-relaxed text-[color:var(--ink-2)]">
            <li>No price is ever assumed. If the client never wrote a number, the field stays empty.</li>
            <li>Every “confirmed” line carries the exact quote it came from — click it in review to see where.</li>
            <li>Nothing is saved to an account until you ask; this screen only calls the two endpoints.</li>
          </ul>
        </div>
      </aside>
    </div>
  );
}
