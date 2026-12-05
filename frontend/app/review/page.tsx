"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { getSession } from "@/lib/store";
import type { AuditContract, DeliverableCost, EditableBrief, SavedProject, ToolRecommendation } from "@/lib/types";
import { recommendTools } from "@/lib/api";
import { TBC, currency, difficultyFromHours, isTbc, loadProjects, saveProjects, toIsoDate, usd } from "@/lib/util";

/* ---------------------------------------------------------------- helpers */

const EMPTY_BRIEF: EditableBrief = {
  title: TBC, client: TBC, summary: TBC, objective: TBC, audience: TBC,
  deadline: TBC, budget: TBC, revisions: TBC, content: TBC, hosting: TBC,
  done: TBC, outOfScope: TBC,
};

/** Build the brief from the audit only. Anything the audit could not settle
 *  keeps the literal "To be confirmed" — nothing is guessed, not even a title. */
function briefFromAudit(audit: AuditContract): EditableBrief {
  const miss = (topic: string) => {
    const m = audit.missing.find((x) => x.topic === topic);
    return m ? TBC : TBC;
  };
  const conf = audit.confirmed.map((c) => c.requirement);
  return {
    ...EMPTY_BRIEF,
    title: conf[0] ? conf[0].replace(/\.$/, "") : TBC,
    client: audit.confirmed.find((c) => /client|you:/.test(c.speaker || ""))?.speaker || TBC,
    summary: conf.length ? conf.slice(0, 3).join(" · ") : TBC,
    objective: miss("deliverables"),
    audience: miss("design"),
    deadline: miss("deadline"),
    budget: miss("budget"),
    revisions: miss("revisions"),
    content: miss("content"),
    hosting: miss("other"),
    done: conf.length ? conf.join(" · ") : TBC,
    outOfScope: TBC,
  };
}

type Row = DeliverableCost & { id: string; quote?: string };

const num = (v: string) => {
  if (!v.trim()) return null;
  const n = Number(v.replace(/[,\s₹$]/g, ""));
  return Number.isFinite(n) ? n : null;
};

/* ---------------------------------------------------------------- page */

export default function ReviewPage() {
  const [ready, setReady] = useState(false);
  const [audit, setAudit] = useState<AuditContract | null>(null);
  const [source, setSource] = useState("");
  const [brief, setBrief] = useState<EditableBrief>(EMPTY_BRIEF);
  const [rows, setRows] = useState<Row[]>([]);
  const [active, setActive] = useState<string | null>(null);   // quote being shown
  const [copied, setCopied] = useState<number | null>(null);
  const [tools, setTools] = useState<ToolRecommendation[] | null>(null);
  const [toolErr, setToolErr] = useState<string | null>(null);
  const [toolBusy, setToolBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [edits, setEdits] = useState(0);
  const leftRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const s = getSession();
    if (!s) { setReady(true); return; }
    setAudit(s.audit);
    setSource(s.sourceText);
    setBrief(briefFromAudit(s.audit));
    setRows(
      s.audit.deliverables.map((d, i) => ({
        id: "d" + i,
        name: d.name,
        exact_quote: d.exact_quote,
        quote: d.exact_quote,
        client_price: d.client_price,
        direct_cost: undefined,
        estimated_hours: undefined,
      }))
    );
    setReady(true);
  }, []);

  /* the pinned source, one line per message / sentence group */
  const lines = useMemo(
    () => source.split("\n").map((l) => l.trim()).filter(Boolean),
    [source]
  );

  /* clicking an item scrolls the pinned pane and marks the exact quote */
  const focusQuote = useCallback((quote: string) => {
    setActive(quote);
    requestAnimationFrame(() => {
      const el = leftRef.current?.querySelector("mark.hit");
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, []);

  const norm = (s: string) => s.toLowerCase().replace(/^\[[^\]]*\]\s*/, "").replace(/[“”"]/g, "").replace(/\s+/g, " ").trim();
  const isHit = (line: string, q: string) => {
    const a = norm(line), b = norm(q);
    if (!b) return false;
    return a.includes(b) || b.includes(a.slice(0, Math.max(18, Math.floor(a.length * 0.7))));
  };

  /* live margin — only over rows that actually have a client price */
  const priced = rows.filter((r) => r.client_price !== null && r.client_price !== undefined);
  const quote = priced.reduce((s, r) => s + Number(r.client_price), 0);
  const cost = rows.reduce((s, r) => s + (r.direct_cost ?? 0), 0);
  const hours = rows.reduce((s, r) => s + (r.estimated_hours ?? 0), 0);
  const margin = priced.length ? quote - cost : null;
  const marginPct = margin !== null && quote > 0 ? Math.round((margin / quote) * 100) : null;
  const unpriced = rows.length - priced.length;

  const setRow = (id: string, patch: Partial<Row>) => {
    setEdits((n) => n + 1);
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const askTools = async () => {
    setToolBusy(true); setToolErr(null);
    try {
      const res = await recommendTools(audit ? audit.deliverables.map((d) => d.name) : []);
      setTools(res.recommendations.slice(0, 3));
    } catch (e) {
      setToolErr(e instanceof Error ? e.message : "Tool advisor unavailable.");
    } finally { setToolBusy(false); }
  };

  const copy = async (i: number, text: string) => {
    try { await navigator.clipboard.writeText(text); } catch { /* clipboard blocked */ }
    setCopied(i);
    setTimeout(() => setCopied(null), 1400);
  };

  const saveToBoard = () => {
    if (!audit) return;
    const project: SavedProject = {
      project_id: "p" + Date.now().toString(36),
      title: isTbc(brief.title) ? (audit.confirmed[0]?.requirement ?? TBC) : brief.title,
      client: isTbc(brief.client) ? TBC : brief.client,
      difficulty: difficultyFromHours(hours),
      deadline: toIsoDate(brief.deadline),
      confirmed_count: audit.confirmed.length,
      total_scope_items: audit.confirmed.length + audit.unclear.length + audit.missing.length,
      deliverables: rows.map(({ id: _i, quote: _q, ...d }) => d),
      brief,
      audit,
      saved_at: Date.now(),
    };
    saveProjects([project, ...loadProjects<SavedProject>()]);
    setSaved(project.title);
  };

  if (!ready) return <div className="glass glass-pad text-[13px] text-[color:var(--ink-2)]">Loading the last audit…</div>;

  if (!audit) {
    return (
      <div className="glass glass-pad">
        <p className="eyebrow">stage 2 · review</p>
        <h1 className="mt-1.5 text-[24px] font-semibold tracking-[-0.035em]">No audit in this tab yet.</h1>
        <p className="mt-2 max-w-[60ch] text-[13px] leading-relaxed text-[color:var(--ink-2)]">
          The review workspace works on a finished audit. Paste a client thread once and it will open here.
        </p>
        <Link href="/" className="btn btn-primary mt-4">Go to intake →</Link>
      </div>
    );
  }

  const briefField = (key: keyof EditableBrief, label: string, rows = 3) => (
    <div key={key}>
      <label className="label">{label}</label>
      <textarea
        value={brief[key]}
        rows={rows}
        onChange={(e) => { setEdits((n) => n + 1); setBrief({ ...brief, [key]: e.target.value }); }}
        className="input resize-y leading-relaxed"
        placeholder={TBC}
      />
      {isTbc(brief[key]) && (
        <p className="mt-1 text-[10.5px] text-[color:var(--lemon)]">unresolved · ask before promising</p>
      )}
    </div>
  );

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
      {/* ================= LEFT · pinned source ================= */}
      <section className="glass glass-pad xl:sticky xl:top-[84px] xl:max-h-[calc(100vh-112px)] xl:self-start xl:overflow-hidden">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">pinned original</p>
            <h2 className="mt-1 text-[17px] font-semibold tracking-[-0.03em]">What the client wrote</h2>
          </div>
          <span className="chip">{lines.length} lines</span>
        </div>
        <p className="mt-2 text-[11.5px] text-[color:var(--ink-3)]">
          Click a confirmed or unclear item on the right — the quote it came from lights up here.
        </p>

        <div ref={leftRef} className="scroll-thin mt-4 max-h-[62vh] space-y-2 overflow-y-auto pr-1">
          {lines.map((l, i) => {
            const hit = active ? isHit(l, active) : false;
            return (
              <p
                key={i}
                className={
                  "rounded-xl border px-3 py-2 text-[12.5px] leading-relaxed transition " +
                  (hit
                    ? "border-[rgba(255,217,160,0.42)] bg-[rgba(255,217,160,0.10)] text-[#fff]"
                    : "border-transparent bg-white/[0.03] text-[color:var(--ink-2)]")
                }
              >
                {hit ? <mark className="hit">{l}</mark> : l}
              </p>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[color:var(--line)] pt-3 text-[11px] text-[color:var(--ink-3)]">
          <span className="chip chip-mint">grounded</span>
          <span>{audit.meta?.model ?? "rules engine"} · schema {audit.meta?.schema_version ?? "—"}</span>
          {audit.validation_warnings.length > 0 && (
            <span className="text-[color:var(--lemon)]">· {audit.validation_warnings.length} quote warning(s)</span>
          )}
        </div>
      </section>

      {/* ================= RIGHT · workspace ================= */}
      <section className="space-y-5">
        {/* brief */}
        <div className="glass glass-pad">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="eyebrow">the brief · editable</p>
              <h1 className="mt-1 text-[20px] font-semibold tracking-[-0.035em]">Brief draft</h1>
            </div>
            <div className="flex items-center gap-2">
              {edits > 0 && <span className="chip chip-lemon">{edits} edit{edits > 1 ? "s" : ""}</span>}
              <span className="chip chip-lemon">
                {Object.values(brief).filter((v) => isTbc(v)).length} fields still TBC
              </span>
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {briefField("title", "project")}
            {briefField("client", "client")}
            {briefField("deadline", "deadline")}
            {briefField("budget", "budget")}
          </div>
          <div className="mt-4 grid gap-4">
            {briefField("summary", "summary from confirmed facts")}
            {briefField("objective", "objective")}
            {briefField("audience", "audience")}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {briefField("content", "content")}
            {briefField("revisions", "revisions")}
            {briefField("hosting", "hosting & domain")}
            {briefField("outOfScope", "explicitly out of scope")}
          </div>
          <p className="mt-3 text-[11px] text-[color:var(--ink-3)]">
            “To be confirmed” is a real answer here — it is what you send the client, not a placeholder you forget.
          </p>
        </div>

        {/* confirmed */}
        <div className="glass glass-pad">
          <div className="flex items-center justify-between">
            <p className="eyebrow">confirmed · {audit.confirmed.length}</p>
            <span className="chip chip-mint">verbatim</span>
          </div>
          <ul className="mt-3 space-y-2">
            {audit.confirmed.map((c) => (
              <li key={c.id}>
                <button
                  onClick={() => focusQuote(c.exact_quote)}
                  className="w-full rounded-xl border border-[color:var(--line)] bg-white/[0.03] px-3 py-2.5 text-left transition hover:border-[rgba(159,240,205,0.35)] hover:bg-white/[0.06]"
                >
                  <b className="block text-[12.5px] font-semibold">{c.requirement}</b>
                  <span className="mt-1 block text-[11.5px] leading-relaxed text-[color:var(--ink-3)]">
                    “{c.exact_quote}” {c.speaker ? "· " + c.speaker : ""}
                  </span>
                </button>
              </li>
            ))}
            {audit.confirmed.length === 0 && <li className="text-[12px] text-[color:var(--ink-3)]">Nothing was stated firmly enough to confirm.</li>}
          </ul>
        </div>

        {/* unclear + missing */}
        <div className="grid gap-5 md:grid-cols-2">
          <div className="glass glass-pad">
            <div className="flex items-center justify-between">
              <p className="eyebrow">unclear · {audit.unclear.length}</p>
              <span className="chip chip-lemon">scope risk</span>
            </div>
            <ul className="mt-3 space-y-2">
              {audit.unclear.map((u) => (
                <li key={u.id}>
                  <button
                    onClick={() => focusQuote(u.source_quote)}
                    className="w-full rounded-xl border border-[rgba(255,217,160,0.22)] bg-[rgba(255,217,160,0.06)] px-3 py-2.5 text-left transition hover:border-[rgba(255,217,160,0.45)]"
                  >
                    <b className="block text-[12.5px] font-semibold text-[color:var(--lemon)]">{u.term}</b>
                    <span className="mt-1 block text-[11.5px] leading-relaxed text-[color:var(--ink-2)]">
                      {u.client_perspective_hint}
                    </span>
                    <span className="mt-1 block text-[11px] leading-relaxed text-[color:var(--ink-3)]">
                      risk · {u.scope_risk}
                    </span>
                  </button>
                </li>
              ))}
              {audit.unclear.length === 0 && <li className="text-[12px] text-[color:var(--ink-3)]">No vague terms found.</li>}
            </ul>
          </div>

          <div className="glass glass-pad">
            <div className="flex items-center justify-between">
              <p className="eyebrow">missing · {audit.missing.length}</p>
              <span className="chip chip-rose">unsettled</span>
            </div>
            <ul className="mt-3 space-y-2">
              {audit.missing.map((m) => (
                <li key={m.id} className="rounded-xl border border-[rgba(255,156,143,0.22)] bg-[rgba(255,156,143,0.06)] px-3 py-2.5">
                  <b className="block text-[12.5px] font-semibold">{m.topic}</b>
                  <span className="mt-1 block text-[11.5px] leading-relaxed text-[color:var(--ink-2)]">{m.description}</span>
                  <span className="mt-1 block text-[10.5px] uppercase tracking-[0.08em] text-[color:var(--rose)]">{m.status}</span>
                </li>
              ))}
              {audit.missing.length === 0 && <li className="text-[12px] text-[color:var(--ink-3)]">Nothing critical was left unstated.</li>}
            </ul>
          </div>
        </div>

        {/* client questions */}
        <div className="glass glass-pad">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="eyebrow">client questions · ranked by risk</p>
            <span className="chip">{audit.client_questions.length} to send</span>
          </div>
          <ol className="mt-3 space-y-2">
            {audit.client_questions.map((q, i) => (
              <li key={i} className="flex items-start gap-3 rounded-xl border border-[color:var(--line)] bg-white/[0.03] px-3 py-2.5">
                <span className="num mt-0.5 grid h-5 w-5 flex-none place-items-center rounded-md bg-white/[0.06] text-[10px] text-[color:var(--ink-3)]">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] leading-relaxed">{q.question}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-[10.5px] uppercase tracking-[0.08em] text-[color:var(--ink-3)]">
                    <span className={"chip " + (q.priority === "high" ? "chip-rose" : q.priority === "medium" ? "chip-lemon" : "")} style={{ padding: "2px 7px" }}>
                      {q.priority}
                    </span>
                    {q.linked_missing_ids.length > 0 && <span>covers {q.linked_missing_ids.join(", ")}</span>}
                  </p>
                </div>
                <button className="btn btn-ghost !px-2.5 !py-1.5 !text-[11px]" onClick={() => copy(i, q.question)}>
                  {copied === i ? "copied" : "copy"}
                </button>
              </li>
            ))}
            {audit.client_questions.length === 0 && <li className="text-[12px] text-[color:var(--ink-3)]">No questions needed — the brief is complete.</li>}
          </ol>
        </div>

        {/* deliverables + margin */}
        <div className="glass glass-pad">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="eyebrow">deliverables · cost on add</p>
            <div className="flex flex-wrap gap-2">
              <span className="chip">quote <b className="num ml-1">{priced.length ? currency(quote) : "—"}</b></span>
              <span className="chip">cost <b className="num ml-1">{cost ? currency(cost) : "—"}</b></span>
              <span className={"chip " + (marginPct === null ? "" : marginPct < 35 ? "chip-rose" : "chip-mint")}>
                margin <b className="num ml-1">{margin === null ? "—" : currency(margin) + (marginPct !== null ? " · " + marginPct + "%" : "")}</b>
              </span>
            </div>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-[12px]">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-[0.1em] text-[color:var(--ink-3)]">
                  <th className="pb-2 pr-2 font-semibold">deliverable</th>
                  <th className="pb-2 pr-2 font-semibold">client price</th>
                  <th className="pb-2 pr-2 font-semibold">direct cost</th>
                  <th className="pb-2 pr-2 font-semibold">hours</th>
                  <th className="pb-2 font-semibold">margin</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const m = r.client_price !== null && r.client_price !== undefined
                    ? Number(r.client_price) - (r.direct_cost ?? 0)
                    : null;
                  return (
                    <tr key={r.id} className="border-t border-[color:var(--line)]">
                      <td className="py-2 pr-2">
                        <input
                          className="input !px-2 !py-1.5 !text-[12px]"
                          value={r.name}
                          onChange={(e) => setRow(r.id, { name: e.target.value })}
                        />
                        {r.quote && (
                          <button
                            className="mt-1 block text-left text-[10.5px] leading-snug text-[color:var(--ink-3)] hover:text-[color:var(--mint)]"
                            onClick={() => focusQuote(r.quote!)}
                          >
                            “{r.quote}”
                          </button>
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          className="input num !px-2 !py-1.5 !text-[12px]"
                          inputMode="numeric"
                          value={r.client_price === null || r.client_price === undefined ? "" : String(r.client_price)}
                          placeholder="not quoted"
                          onChange={(e) => setRow(r.id, { client_price: num(e.target.value) })}
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          className="input num !px-2 !py-1.5 !text-[12px]"
                          inputMode="numeric"
                          value={r.direct_cost === undefined ? "" : String(r.direct_cost)}
                          placeholder="0"
                          onChange={(e) => setRow(r.id, { direct_cost: num(e.target.value) ?? undefined })}
                        />
                      </td>
                      <td className="py-2 pr-2">
                        <input
                          className="input num !px-2 !py-1.5 !text-[12px]"
                          inputMode="numeric"
                          value={r.estimated_hours === undefined ? "" : String(r.estimated_hours)}
                          placeholder="—"
                          onChange={(e) => setRow(r.id, { estimated_hours: num(e.target.value) ?? undefined })}
                        />
                      </td>
                      <td className="num py-2 text-[12px]">
                        {m === null
                          ? <span className="text-[color:var(--rose)]">client never priced it</span>
                          : <span className="text-[color:var(--mint)]">{currency(m)}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[color:var(--ink-3)]">
            <span>
              {unpriced > 0
                ? unpriced + " deliverable(s) have no client price — left blank on purpose, never guessed."
                : "Every deliverable carries a price the client actually gave."}
            </span>
            <span className="num">{hours ? hours + " h estimated" : "no hours estimated yet"}</span>
          </div>
        </div>

        {/* tool advisor */}
        <div className="glass glass-pad">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="eyebrow">tool advisor · max 3</p>
            <button className="btn btn-ghost !px-3 !py-1.5 !text-[11.5px]" onClick={askTools} disabled={toolBusy}>
              {toolBusy ? "matching…" : tools ? "match again" : "match tools"}
            </button>
          </div>
          {toolErr && <p className="mt-2 text-[11.5px] text-[color:var(--rose)]">{toolErr}</p>}
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {(tools ?? []).map((t) => (
              <div key={t.name} className="rounded-xl border border-[color:var(--line)] bg-white/[0.03] p-3">
                <b className="block text-[12.5px] font-semibold">{t.name}</b>
                <span className="mt-0.5 block text-[10.5px] uppercase tracking-[0.08em] text-[color:var(--ink-3)]">{t.category} · {t.pricing_tier}</span>
                <span className="num mt-1.5 block text-[12px] text-[color:var(--mint)]">{usd(t.estimated_monthly_cost_usd)}</span>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[color:var(--ink-2)]">{t.cost_note}</p>
                <p className="mt-1 text-[10.5px] leading-relaxed text-[color:var(--ink-3)]">{t.match_reason}</p>
              </div>
            ))}
            {!tools && !toolBusy && (
              <p className="text-[12px] text-[color:var(--ink-3)]">
                Matched from the confirmed deliverables — the advisor never sells a tool the brief does not need.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-primary" onClick={saveToBoard}>Save to triage board</button>
          <Link href="/board" className="btn">Open board</Link>
          <Link href="/" className="btn btn-ghost">New thread</Link>
          {saved && <span className="text-[11.5px] text-[color:var(--mint)]">saved · “{saved}”</span>}
        </div>
      </section>
    </div>
  );
}
