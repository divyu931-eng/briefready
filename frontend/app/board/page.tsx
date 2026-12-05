"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { triage } from "@/lib/api";
import type { ProjectTriageItem, SavedProject, TriageProject } from "@/lib/types";
import { TBC, currency, loadProjects, saveProjects } from "@/lib/util";

const DIFF = ["Low", "Medium", "High"] as const;

export default function BoardPage() {
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [ranked, setRanked] = useState<TriageProject[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => { setProjects(loadProjects<SavedProject>()); setReady(true); }, []);

  const persist = (list: SavedProject[]) => {
    setProjects(saveProjects(list));
    setRanked(null);   // rankings are stale the moment the board changes
  };

  const payload: ProjectTriageItem[] = useMemo(
    () =>
      projects.map((p) => ({
        project_id: p.project_id,
        title: p.title,
        difficulty: p.difficulty,
        deadline: p.deadline,
        confirmed_count: p.confirmed_count,
        total_scope_items: p.total_scope_items,
        deliverables: p.deliverables.map((d) => ({
          name: d.name,
          client_price: d.client_price,
          direct_cost: d.direct_cost,
          estimated_hours: d.estimated_hours,
        })),
      })),
    [projects]
  );

  const run = async () => {
    setBusy(true); setErr(null);
    try {
      const res = await triage(payload);
      setRanked(res.projects);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Triage failed.");
    } finally { setBusy(false); }
  };

  const remove = (id: string) => persist(projects.filter((p) => p.project_id !== id));
  const clearAll = () => {
    if (!confirm("Delete every project on this board? This only clears this browser.")) return;
    persist([]);
  };

  const setDiff = (id: string, difficulty: SavedProject["difficulty"]) =>
    persist(projects.map((p) => (p.project_id === id ? { ...p, difficulty } : p)));

  /* totals across the board (only when the backend has ranked) */
  const totals = ranked
    ? ranked.reduce(
        (acc, p) => ({
          quote: acc.quote + p.cost_summary.confirmed_quote_total,
          cost: acc.cost + p.cost_summary.direct_costs_total,
          margin: acc.margin + p.cost_summary.net_margin,
          unpriced: acc.unpriced + p.cost_summary.unpriced_deliverables_count,
          collisions: acc.collisions + (p.collision_warning ? 1 : 0),
        }),
        { quote: 0, cost: 0, margin: 0, unpriced: 0, collisions: 0 }
      )
    : null;

  return (
    <div className="space-y-5">
      <header className="glass glass-pad flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">stage 6 · triage</p>
          <h1 className="mt-1.5 text-[24px] font-semibold tracking-[-0.035em]">The board</h1>
          <p className="mt-2 max-w-[62ch] text-[12.5px] leading-relaxed text-[color:var(--ink-2)]">
            Saved in this browser only. Send the list to <span className="num">POST /api/triage</span> to rank by
            hours, difficulty and deadline — collisions within 3 days are flagged, not hidden.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={run} disabled={busy || projects.length === 0}>
            {busy ? "ranking…" : "Rank the board"}
          </button>
          <button className="btn btn-ghost" onClick={clearAll} disabled={projects.length === 0}>Clear board</button>
        </div>
      </header>

      {err && (
        <div role="alert" className="glass glass-pad border-[rgba(255,156,143,0.35)] text-[12.5px] text-[#ffd7d1]">{err}</div>
      )}

      {/* totals strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["projects", String(projects.length), ""],
          ["pipeline quote", totals ? currency(totals.quote) : "—", totals && totals.unpriced ? totals.unpriced + " unpriced" : ""],
          ["net margin", totals ? currency(totals.margin) : "—", totals ? "after " + currency(totals.cost) + " direct cost" : ""],
          ["deadline collisions", totals ? String(totals.collisions) : "—", totals?.collisions ? "fix before you commit" : "none flagged"],
        ].map(([k, v, note]) => (
          <div key={k} className="glass p-4">
            <p className="eyebrow">{k}</p>
            <p className="num mt-1.5 text-[20px] font-semibold tracking-[-0.03em]">{v}</p>
            {note && <p className="mt-0.5 text-[10.5px] text-[color:var(--ink-3)]">{note}</p>}
          </div>
        ))}
      </div>

      {ready && projects.length === 0 && (
        <div className="glass glass-pad text-center">
          <p className="text-[13px] text-[color:var(--ink-2)]">
            Nothing saved yet. Run an audit, open the review workspace, then hit <b>Save to triage board</b>.
          </p>
          <Link href="/" className="btn btn-primary mt-4">Start with a thread →</Link>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {(ranked ?? []).map((p, i) => {
          const src = projects.find((x) => x.project_id === p.project_id);
          return (
            <article key={p.project_id} className="glass glass-pad">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="eyebrow">rank {i + 1}</p>
                  <h2 className="mt-1 truncate text-[15px] font-semibold tracking-[-0.02em]">{p.title}</h2>
                  <p className="mt-0.5 text-[11px] text-[color:var(--ink-3)]">
                    {p.deadline} · {p.days_remaining === null ? "no date" : p.days_remaining + " days left"} · {p.total_estimated_hours.toFixed(1)} h
                  </p>
                </div>
                <div className="text-right">
                  <p className="num text-[20px] font-semibold text-[color:var(--mint)]">{p.priority_score.toFixed(2)}</p>
                  <p className="text-[10px] uppercase tracking-[0.1em] text-[color:var(--ink-3)]">priority</p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <span className="chip">{p.difficulty}</span>
                <span className="chip chip-mint">clarity {p.clarity_score_percent}%</span>
                <span className="chip">{src ? src.confirmed_count + "/" + src.total_scope_items : "—"} confirmed</span>
                {p.collision_warning && <span className="chip chip-rose">deadline collision</span>}
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 text-[11.5px]">
                <div className="rounded-lg bg-white/[0.03] px-2.5 py-2">
                  <span className="block text-[10px] uppercase tracking-[0.08em] text-[color:var(--ink-3)]">quote</span>
                  <b className="num">{currency(p.cost_summary.confirmed_quote_total)}</b>
                </div>
                <div className="rounded-lg bg-white/[0.03] px-2.5 py-2">
                  <span className="block text-[10px] uppercase tracking-[0.08em] text-[color:var(--ink-3)]">cost</span>
                  <b className="num">{currency(p.cost_summary.direct_costs_total)}</b>
                </div>
                <div className="rounded-lg bg-white/[0.03] px-2.5 py-2">
                  <span className="block text-[10px] uppercase tracking-[0.08em] text-[color:var(--ink-3)]">margin</span>
                  <b className="num text-[color:var(--mint)]">{currency(p.cost_summary.net_margin)}</b>
                </div>
              </div>

              {p.cost_summary.unpriced_deliverables_count > 0 && (
                <p className="mt-2 text-[11px] text-[color:var(--rose)]">
                  {p.cost_summary.unpriced_deliverables_count} deliverable(s) still unpriced — excluded from the quote, not estimated.
                </p>
              )}

              {src && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[color:var(--line)] pt-2.5">
                  <span className="text-[10.5px] uppercase tracking-[0.08em] text-[color:var(--ink-3)]">difficulty</span>
                  {DIFF.map((d) => (
                    <button
                      key={d}
                      onClick={() => setDiff(src.project_id, d)}
                      className={"chip " + (src.difficulty === d ? "chip-mint" : "")}
                    >
                      {d}
                    </button>
                  ))}
                  <button className="btn btn-ghost ml-auto !px-2.5 !py-1 !text-[11px]" onClick={() => remove(src.project_id)}>
                    delete
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* unranked board */}
      {!ranked && projects.length > 0 && (
        <div className="glass glass-pad">
          <p className="eyebrow">saved · not ranked yet</p>
          <ul className="mt-3 divide-y divide-[color:var(--line)]">
            {projects.map((p) => (
              <li key={p.project_id} className="flex flex-wrap items-center gap-3 py-2.5">
                <b className="text-[12.5px] font-semibold">{p.title}</b>
                <span className="text-[11px] text-[color:var(--ink-3)]">
                  {p.client === TBC ? "client TBC" : p.client} · {p.deadline ?? "no date"} · {p.difficulty}
                </span>
                <span className="chip">{p.confirmed_count}/{p.total_scope_items}</span>
                <button className="btn btn-ghost ml-auto !px-2.5 !py-1 !text-[11px]" onClick={() => remove(p.project_id)}>
                  delete
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
