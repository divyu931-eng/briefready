/* ============================================================
   BRIEFREADY — studio.js  (client)
   Stage 1–2 UI; the pipeline itself runs on the server (/api/pipeline/run)
   so scope can't be computed in the browser.
   ============================================================ */
(function () {
  "use strict";
  const BR = window.BR;
  if (!BR) return;

  let SAMPLES = [];          // [{id,label,kind}] from /api/samples
  const TEXTS = {};          // id -> sample text (for convenience demo only)

  const S = { raw: "", parsed: null, audit: null, brief: null, questions: [], tools: [], tab: "audit", projectId: null, chips: false, engine: null };

  const stage = (i, label, sub) =>
    '<li class="pst" data-s="' + i + '"><span class="pst-n">0' + i + "</span><div><b>" + label + "</b><span>" + (sub || "") + "</span></div></li>";

  BR.initStudio = async function () {
    const root = BR.$("#studio");
    if (!root) return;

    /* ---------------- shell ---------------- */
    root.innerHTML =
      '<div class="st-head glass" data-reveal>' +
        '<div class="row between wrap" style="gap:16px">' +
          "<div>" +
            '<span class="eyebrow">Stage 1–6 · server-side pipeline</span>' +
            '<h1 style="font-size:clamp(26px,3.4vw,40px);margin-top:10px">Brief Studio</h1>' +
            '<p style="margin-top:8px;max-width:62ch">Drop the raw client inquiry — chat, email or an exported WhatsApp log. The audit, brief, questions and triage all run on the BriefReady server and are saved to your account.</p>' +
          "</div>" +
          '<div class="row" style="gap:8px">' +
            '<span class="chip mint" id="sessionChip"><span class="dot"></span>Signed out</span>' +
            '<button class="btn btn-sm" id="fsBtn" title="Full screen studio">' + BR.icon("grid") + " Focus</button>" +
          "</div>" +
        "</div>" +
      "</div>" +

      '<div class="st-grid">' +
        '<aside class="st-left">' +
          '<div class="glass glass-pad" data-reveal>' +
            '<div class="row between"><span class="eyebrow">Stage 1 · ingest</span><span class="chip tiny" id="srcChip">Empty</span></div>' +
            '<div class="seg" id="ingestTabs" style="margin:14px 0 12px">' +
              '<button data-kind="paste" class="on">Quick paste</button>' +
              '<button data-kind="whatsapp">WhatsApp .txt</button>' +
            "</div>" +
            '<div id="pastePane"><textarea class="input" id="rawInput" placeholder="Paste the client\'s email, WhatsApp message or Slack thread here…"></textarea></div>' +
            '<div id="waPane" hidden>' +
              '<label class="dropzone" id="dropzone" for="waFile">' +
                '<span class="dz-ic" id="dzIc"></span>' +
                "<b>Drop the exported .txt here</b>" +
                '<span class="tiny">WhatsApp → chat → Export chat → Without media</span>' +
                '<input type="file" id="waFile" accept=".txt,text/plain" hidden>' +
              "</label>" +
              '<textarea class="input" id="waInput" placeholder="…or paste the exported chat log" style="margin-top:10px;min-height:90px"></textarea>' +
            "</div>" +
            '<div class="repo-quick">' +
              '<span class="eyebrow">No chat yet? Import a GitHub repository</span>' +
              '<div class="row" style="gap:8px;margin-top:8px">' +
                '<input class="input" id="repoQuick" placeholder="github.com/owner/repo" style="height:42px;flex:1" aria-label="GitHub repository">' +
                '<button class="btn btn-sm" id="repoQuickGo">Read repo</button>' +
              "</div>" +
            "</div>" +
            '<div class="row wrap" style="gap:6px;margin-top:12px" id="samples"></div>' +
            '<button class="btn btn-primary btn-lg" id="runBtn" style="width:100%;margin-top:14px">Run the 6-stage pipeline ' + BR.icon("wand") + "</button>" +
            '<div class="tiny muted" style="margin-top:10px;text-align:center" id="runHint">Server parses · nothing is invented</div>' +
          "</div>" +

          '<div class="glass glass-pad pin" data-reveal data-delay="80" id="pinCard">' +
            '<div class="row between"><span class="eyebrow">Pinned original</span><span class="chip tiny" id="pinMeta">—</span></div>' +
            '<p class="tiny muted" style="margin-top:8px">Exact client wording stays here for one-click quote verification.</p>' +
            '<div class="pin-list" id="pinList"><div class="pin-empty">No source yet. Load a sample or paste a request.</div></div>' +
          "</div>" +
        "</aside>" +

        '<section class="st-right">' +
          '<div class="glass glass-pad" data-reveal data-delay="60" id="progressCard">' +
            '<div class="row between"><span class="eyebrow">Pipeline</span><span class="chip tiny lemon" id="riskChip">Awaiting input</span></div>' +
            '<div class="row" style="gap:6px;margin-top:6px;justify-content:flex-end"><span class="chip tiny" id="engineChip" title="Which engine audited this thread">Engine: checking</span></div>' +
            '<ul class="pst-list" id="pstList">' +
              stage(1, "Ingest", "raw text / chat export") +
              stage(2, "Parse & pin", "server cleans, groups, keeps quotes") +
              stage(3, "Audit scope", "confirmed · unclear · missing") +
              stage(4, "Brief & checklist", "editable, margin guard") +
              stage(5, "Questions & tools", "risk-ranked") +
              stage(6, "Triage", "deadline collision check") +
            "</ul>" +
          "</div>" +
          '<div id="workspace" class="stack" hidden>' +
            '<div class="glass" data-reveal data-delay="100">' +
              '<div class="ws-tabs" id="wsTabs">' +
                '<button data-tab="audit" class="on">Scope audit</button>' +
                '<button data-tab="brief">Brief &amp; checklist</button>' +
                '<button data-tab="questions">Questions &amp; tools</button>' +
                '<button data-tab="triage">Triage</button>' +
              "</div>" +
              '<div class="ws-body" id="wsBody"></div>' +
            "</div>" +
          "</div>" +
        "</section>" +
      "</div>";

    BR.iconTokens(root);
    BR.initReveal();
    BR.$("#dzIc").innerHTML = BR.icon("file");

    /* session chip */
    BR.ready.then((u) => {
      const chip = BR.$("#sessionChip");
      if (u) { chip.className = "chip mint"; chip.innerHTML = '<span class="dot"></span>' + BR.esc(u.name); }
      else { chip.className = "chip"; chip.textContent = "Signed out — run freely, save needs an account"; }
    });

    /* ?repo=owner/repo  →  inspect on GitHub, then run the 6-stage pipeline on the real facts */
    const repoParam = new URLSearchParams(location.search).get("repo");
    if (repoParam && BR.fetchRepo) {
      BR.$("#runHint").textContent = "Reading " + repoParam + " from GitHub…";
      runRepo(repoParam);
    }

    /* samples from the API */
    try {
      const out = await BR.api.get("/samples?full=1", { auth: false });
      SAMPLES = out.samples || [];
      SAMPLES.forEach((s) => (window.BR_SAMPLE_TEXTS = window.BR_SAMPLE_TEXTS || {}, window.BR_SAMPLE_TEXTS[s.id] = { kind: s.kind, text: s.text }));
    } catch (e) {
      SAMPLES = [];
      BR.$("#runHint").textContent = "API offline — start it with `node server/index.js`";
    }
    renderSamples();

    /* which engine is live, straight from the one config file */
    fetch("/api/ai/status", { cache: "no-store" }).then((r) => r.json()).then((d) => {
      const el = BR.$("#engineChip");
      if (!el) return;
      const live = (d.ai.providers || []).filter((p) => p.configured);
      el.className = "chip tiny " + (live.length ? "mint" : "");
      el.textContent = live.length ? "AI ready · " + live.map((p) => p.name).join(" + ") : "Rules engine · no API key";
      el.title = live.length ? "Keys loaded from " + d.ai.config : "Add a key to briefready.config.js — the app works either way";
    }).catch(() => {});

    /* ingest tabs */
    BR.$$("#ingestTabs button").forEach((b) =>
      b.addEventListener("click", () => {
        BR.$$("#ingestTabs button").forEach((x) => x.classList.remove("on"));
        b.classList.add("on");
        const wa = b.dataset.kind === "whatsapp";
        BR.$("#pastePane").hidden = wa;
        BR.$("#waPane").hidden = !wa;
      })
    );

    /* file + drop */
    const fileEl = BR.$("#waFile");
    fileEl.addEventListener("change", () => loadFile(fileEl.files[0]));
    const dz = BR.$("#dropzone");
    ["dragover", "dragenter"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add("over"); }));
    ["dragleave", "drop"].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove("over"); }));
    dz.addEventListener("drop", (e) => loadFile(e.dataTransfer.files[0]));

    /* ?repo=owner/repo dropped on the page → inspect on GitHub, fill the thread, run */
    ["dragover", "dragenter"].forEach((ev) => window.addEventListener(ev, (e) => e.preventDefault()));
    window.addEventListener("drop", (e) => {
      if (e.target.closest && e.target.closest("#dropzone")) return;
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      e.preventDefault();
      if (/\.(txt|log|md|json|csv)$/i.test(f.name)) return loadFile(f);
      BR.toast("Drop the WhatsApp .txt export, or paste a GitHub repo above", "x");
    });

    async function runRepo(url) {
      try {
        BR.toast("Reading " + url + " from GitHub…", "gh");
        const d = await BR.fetchRepo(url);
        const f = d.facts;
        const text = [
          "Repo: " + f.full + " (" + f.url + ")",
          f.description || "",
          "Stack: " + (f.stack || []).map((x) => x.name + " " + x.pct + "%").join(", "),
          "Files: " + f.counts.files + ", code " + f.counts.codeFiles + ", pages " + f.counts.pages +
            ", components " + f.counts.components + ", api routes " + f.counts.apiRoutes + ", tests " + f.counts.tests,
          "The client wants a round of work on this existing repository.",
          "Scope risks: " + (f.risk || []).map((r) => r.text).join("; "),
          "Deadline, budget and copy ownership are still to be confirmed.",
        ].filter(Boolean).join("\n");
        BR.runStudioRaw(text);
      } catch (err) {
        BR.toast("GitHub: " + err.message, "x");
      }
    }
    const repoBtn = BR.$("#repoQuickGo");
    if (repoBtn) {
      const inp = BR.$("#repoQuick");
      repoBtn.addEventListener("click", () => runRepo(inp.value));
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") runRepo(inp.value); });
    }

    function loadFile(f) {
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { BR.$("#waInput").value = String(rd.result); BR.toast("Chat log loaded: " + f.name, "file"); };
      rd.readAsText(f);
    }

    BR.$("#runBtn").addEventListener("click", runPipeline);
    BR.$("#fsBtn").addEventListener("click", function () {
      document.body.classList.toggle("studio-fs");
      this.classList.toggle("btn-primary");
      BR.toast(document.body.classList.contains("studio-fs") ? "Focus mode on" : "Focus mode off", "grid");
    });

    BR.$$("#wsTabs button").forEach((b) =>
      b.addEventListener("click", () => {
        S.tab = b.dataset.tab;
        BR.$$("#wsTabs button").forEach((x) => x.classList.toggle("on", x === b));
        renderTab();
      })
    );

    /* resume the most recent saved brief, if any */
    if (BR.user) {
      try {
        const out = await BR.api.get("/projects");
        const withBrief = (out.projects || []).find((p) => p.brief);
        if (withBrief && withBrief.brief) {
          S.brief = withBrief.brief;
          S.audit = withBrief.audit;
          S.questions = withBrief.questions || [];
          S.tools = [];
          S.projectId = withBrief.id;
          S.parsed = { messages: (withBrief.brief.messages || []), removed: 0 };
          paintPinned();
          BR.$("#workspace").hidden = false;
          BR.$("#riskChip").textContent = "Saved brief · " + withBrief.title.slice(0, 28);
          BR.$("#riskChip").className = "chip tiny mint";
          BR.$("#srcChip").textContent = (withBrief.brief.source || "Saved");
          BR.$("#pinMeta").textContent = withBrief.brief.language || "";
          BR.$$(".pst").forEach((e) => e.classList.add("done"));
          renderTab();
        }
      } catch (e) { /* signed out or empty */ }
    }
  };

  function renderSamples() {
    const host = BR.$("#samples");
    if (!host) return;
    host.innerHTML =
      '<span class="tiny muted" style="width:100%;margin-bottom:2px">Load a sample:</span>' +
      SAMPLES.map((s) => '<button class="chip" data-sample="' + s.id + '">' + BR.esc(s.label) + "</button>").join("");
    host.querySelectorAll("[data-sample]").forEach((b) =>
      b.addEventListener("click", () => applySample(b.dataset.sample))
    );
  }

  function applySample(id) {
    const sample = (window.BR_SAMPLE_TEXTS || {})[id];
    if (!sample) return BR.toast("Sample text unavailable", "x");
    BR.$$("#ingestTabs button").forEach((x) => x.classList.toggle("on", x.dataset.kind === sample.kind));
    BR.$("#pastePane").hidden = sample.kind !== "paste";
    BR.$("#waPane").hidden = sample.kind !== "whatsapp";
    (sample.kind === "whatsapp" ? BR.$("#waInput") : BR.$("#rawInput")).value = sample.text;
    BR.toast("Sample loaded — hit Run pipeline", "file");
  }

  /* ---------------- run ---------------- */
  function setPst(i, state) {
    const el = BR.$('.pst[data-s="' + i + '"]');
    if (el) { el.classList.remove("active"); el.classList.add(state); }
  }

  /* used by ?repo= : the repo facts become the client's message */
  BR.runStudioRaw = function (text) {
    ["#pastePane", "#waPane"].forEach((sel) => { const el = BR.$(sel); if (el) el.hidden = sel === "#waPane"; });
    const ta = BR.$("#rawInput");
    if (ta) ta.value = text;
    return runPipeline();
  };

  /* A real WhatsApp export carries timestamps like "12/03/26, 10:15 am - Client:".
     When we see that shape we hand it to the team's parser (/api/parse-whatsapp),
     which drops system lines, groups consecutive turns and gives us the clean
     text the auditor should read. Plain pasted text skips this step entirely. */
  async function maybeParseWhatsApp(raw) {
    if (!/^\s*\[?\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}/m.test(raw)) return null;
    try {
      const r = await fetch("/api/parse-whatsapp", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: "export.txt", text: raw }),
      });
      const d = await r.json();
      if (!r.ok || !d.cleaned_text) return null;
      S.parsed = d;
      return d;
    } catch (e) { return null; }
  }

  async function runPipeline() {
    const waPane = BR.$("#waPane");
    const waMode = waPane ? !waPane.hidden : false;
    let raw = (waMode ? BR.$("#waInput").value : BR.$("#rawInput").value).trim();
    if (raw.length < 12) return BR.toast("Paste a little more of the client's message first", "x");

    const parsed = await maybeParseWhatsApp(raw);
    if (parsed) {
      raw = parsed.cleaned_text;
      BR.toast("Parsed " + parsed.message_count + " messages from " + parsed.speakers.length + " speakers", "file");
    }

    const btn = BR.$("#runBtn");
    btn.disabled = true;
    btn.innerHTML = "Reading the request…";
    BR.$$(".pst").forEach((e) => e.classList.remove("done", "active"));
    BR.$("#workspace").hidden = true;

    setPst(1, "active");
    try {
      setPst(2, "active");
      const out = await BR.api.post("/pipeline/run", { text: raw }, { auth: false });
      S.raw = raw;
      S.parsed = out.parsed;
      S.audit = out.audit;
      S.brief = out.brief;
      S.questions = out.questions;
      S.engine = out.engine || null;
      S.tools = out.tools;
      S.projectId = null;
      [1, 2, 3, 4, 5, 6].forEach((n) => setPst(n, "done"));
      finish();
    } catch (e) {
      BR.toast(e.message, "x");
      BR.$$(".pst").forEach((el) => el.classList.remove("active"));
      if (e.network) BR.$("#runHint").textContent = "Server unreachable — run `node server/index.js`";
    } finally {
      btn.disabled = false;
      btn.innerHTML = "Re-run pipeline " + BR.icon("wand");
    }
  }

  function finish() {
    BR.$("#workspace").hidden = false;
    const risk = S.audit.risk;
    const eng = S.engine;
    const engEl = BR.$("#engineChip");
    if (engEl && eng) {
      const live = !eng.mock;
      engEl.className = "chip tiny " + (live ? "mint" : "");
      engEl.innerHTML = (live ? "AI · " : "Rules · ") + BR.esc(eng.engine || "rules") + (live && eng.model ? " · " + BR.esc(String(eng.model).replace(/^.*\//, "")) : "");
      engEl.title = live ? "Answered by " + eng.engine : "No API key yet — deterministic rule engine. Add a key in briefready.config.js";
    }
    BR.$("#riskChip").textContent = "Scope risk " + risk + "%";
    BR.$("#riskChip").className = "chip tiny " + (risk > 60 ? "rose" : risk > 35 ? "lemon" : "mint");
    BR.$("#srcChip").textContent = (S.parsed.messages.length || 0) + " messages · " + (S.parsed.removed || 0) + " cleaned";
    BR.$("#pinMeta").textContent = S.brief.language || "";
    paintPinned();
    S.tab = "audit";
    BR.$$("#wsTabs button").forEach((x) => x.classList.toggle("on", x.dataset.tab === "audit"));
    renderTab();
    BR.$("#workspace").scrollIntoView({ behavior: "smooth", block: "start" });
    BR.toast("Audit complete — nothing invented, everything quoted", "check");
  }

  function paintPinned() {
    const msgs = (S.parsed && S.parsed.messages) || [];
    BR.$("#pinList").innerHTML = msgs
      .map(
        (m, i) =>
          '<div class="pin-msg"><div class="pin-who">' + BR.esc(m.who) +
          (m.time ? ' <span class="mono">' + BR.esc(m.time) + "</span>" : "") + "</div>" +
          '<p class="pin-text" data-copy="' + i + '">' + BR.esc(m.text) + "</p></div>"
      )
      .join("") || '<div class="pin-empty">No messages parsed.</div>';
    BR.$$(".pin-text").forEach((p) =>
      p.addEventListener("click", () => {
        navigator.clipboard && navigator.clipboard.writeText(p.textContent).catch(() => {});
        p.classList.add("copied");
        setTimeout(() => p.classList.remove("copied"), 900);
        BR.toast("Quote copied", "copy");
      })
    );
  }

  /* ---------------- tabs ---------------- */
  function renderTab() {
    const body = BR.$("#wsBody");
    if (!body || !S.audit) return;
    if (S.tab === "audit") body.innerHTML = auditHTML();
    if (S.tab === "brief") body.innerHTML = briefHTML();
    if (S.tab === "questions") body.innerHTML = questionsHTML();
    if (S.tab === "triage") body.innerHTML = triageHTML();
    BR.iconTokens(body);
    bind(body);
  }

  function auditHTML() {
    const a = S.audit;
    const q = (s) => "“" + BR.esc(s) + "”";
    return (
      '<div class="ws-head"><div><span class="eyebrow">Stage 3 · anti-hallucination gate</span>' +
      '<h3 style="margin-top:6px">What is actually agreed</h3></div>' +
      '<span class="chip ' + (a.risk > 60 ? "rose" : "lemon") + '">Risk ' + a.risk + "%</span></div>" +
      '<div class="buckets">' +
        '<div class="bucket conf"><div class="bucket-h">' + BR.icon("check") + "Confirmed <b>" + a.confirmed.length + "</b></div>" +
          a.confirmed.map((c) =>
            '<div class="bkt-item"><div class="bkt-l">' + BR.esc(c.label) + "</div>" +
            '<blockquote class="bkt-q">' + q(c.quote) + "</blockquote></div>").join("") +
        "</div>" +
        '<div class="bucket unc"><div class="bucket-h">' + BR.icon("bolt") + "Unclear <b>" + a.unclear.length + "</b></div>" +
          a.unclear.map((u) =>
            '<div class="bkt-item"><div class="bkt-l">flagged: <em>' + BR.esc(u.term) + "</em></div>" +
            '<blockquote class="bkt-q">' + q(u.phrase) + "</blockquote>" +
            '<div class="hint"><span class="hint-k">' + BR.icon("users") + "Client perspective</span>" + BR.esc(u.hint) + "</div>" +
            '<div class="risk-note"><span class="risk-k">' + BR.icon("shield") + "Scope risk</span>" + BR.esc(u.risk) + "</div></div>").join("") +
        "</div>" +
        '<div class="bucket miss"><div class="bucket-h">' + BR.icon("flag") + "Missing <b>" + a.missing.length + "</b></div>" +
          a.missing.map((m) =>
            '<div class="bkt-item"><div class="bkt-l">' + BR.esc(m.label) + "</div>" +
            '<div class="miss-why">' + BR.esc(m.why) + "</div></div>").join("") +
        "</div>" +
      "</div>" +
      '<div class="ws-foot"><span class="tiny muted">Every confirmed item carries its exact source quote. Unresolved fields default to “To be confirmed”.</span>' +
      '<button class="btn btn-sm btn-primary" data-goto="brief">Draft the brief ' + BR.icon("arrow") + "</button></div>"
    );
  }

  const FIELDS = [
    ["title", "Project title"], ["client", "Client"], ["objective", "Objective"], ["audience", "Audience"],
    ["deadline", "Deadline"], ["budget", "Budget"], ["revisions", "Revision limit"],
    ["content", "Content ownership"], ["hosting", "Hosting & domain"], ["done", "Definition of done"],
    ["outOfScope", "Out of scope"],
  ];
  const isTbc = (v) => !v || /to be confirmed/i.test(v);

  function briefHTML() {
    const b = S.brief;
    return (
      '<div class="ws-head"><div><span class="eyebrow">Stage 4 · editable brief</span>' +
      '<h3 style="margin-top:6px">' + BR.esc(b.title) + "</h3></div>" +
      '<div class="row" style="gap:8px"><span class="chip tiny">' + BR.esc(b.source) + "</span>" +
      '<button class="btn btn-sm" data-export="copy">' + BR.icon("copy") + " Copy</button>" +
      '<button class="btn btn-sm" data-export="download">' + BR.icon("download") + " .txt</button>" +
      '<button class="btn btn-sm" data-export="whatsapp">' + BR.icon("whatsapp") + " WhatsApp</button></div></div>" +
      '<p class="tiny muted" style="margin-bottom:14px">Click any field to edit. Unresolved items stay <b style="color:#ffd9a3">To be confirmed</b> — the pipeline never guesses.</p>' +
      '<div class="brief-grid">' +
        FIELDS.map(([k, label]) =>
          '<label class="bfield ' + (isTbc(b[k]) ? "tbc" : "") + '"><span>' + label + "</span>" +
          '<input class="binput" data-field="' + k + '" value="' + BR.esc(b[k] || "To be confirmed") + '"></label>').join("") +
      "</div>" +
      '<div class="hr" style="margin:18px 0"></div>' +
      '<div class="row between" style="margin-bottom:10px"><span class="eyebrow">Deliverables checklist</span>' +
      '<button class="btn btn-sm" id="addDel">' + BR.icon("plus") + " Add deliverable</button></div>" +
      '<div class="dlist" id="dlist">' + deliverablesHTML() + "</div>" +
      '<div class="margin-bar" id="marginBar">' + marginHTML() + "</div>" +
      '<div class="ws-foot"><span class="tiny muted">Hours × your rate − direct costs = net margin.</span>' +
      '<button class="btn btn-sm btn-primary" data-goto="questions">Generate client questions ' + BR.icon("arrow") + "</button></div>"
    );
  }

  function deliverablesHTML() {
    return S.audit.deliverables.map((d, i) =>
      '<div class="drow" data-i="' + i + '">' +
        '<label class="dcheck"><input type="checkbox" ' + (d.done ? "checked" : "") + ' data-done="' + i + '"><span></span></label>' +
        '<div class="dmain"><input class="dname" value="' + BR.esc(d.name) + '" data-dname="' + i + '">' +
        '<span class="dquote">' + "“" + BR.esc(String(d.quote || "").slice(0, 90)) + (String(d.quote || "").length > 90 ? "…" : "") + "”</span></div>" +
        '<div class="dnum"><span>hrs</span><input type="number" min="0" value="' + (d.hours || 0) + '" data-dhours="' + i + '"></div>' +
        '<div class="dnum"><span>fee ₹</span><input type="number" min="0" value="' + (d.fee || 0) + '" data-dfee="' + i + '"></div>' +
        '<div class="dnum"><span>cost ₹</span><input type="number" min="0" value="' + (d.cost || 0) + '" data-dcost="' + i + '"></div>' +
        '<span class="ddiff" title="difficulty">D' + d.difficulty + "</span>" +
      "</div>").join("");
  }

  function totals() {
    const rate = Number((BR.$("#rateInput") || {}).value || 1200) || 1200;
    const fee = S.audit.deliverables.reduce((s, d) => s + Number(d.fee || 0), 0);
    const cost = S.audit.deliverables.reduce((s, d) => s + Number(d.cost || 0), 0);
    const hours = S.audit.deliverables.reduce((s, d) => s + Number(d.hours || 0), 0);
    const effective = fee || hours * rate;
    return { rate, fee, cost, hours, effective, net: effective - cost, pct: effective ? Math.max(0, Math.min(100, Math.round(((effective - cost) / effective) * 100))) : 0 };
  }

  function marginHTML() {
    const t = totals();
    return (
      '<div class="mb-top"><div><span class="eyebrow">Net margin</span>' +
      '<div class="mb-num">' + BR.money(t.net) + ' <span class="tiny muted">on ' + BR.money(t.effective) + "</span></div></div>" +
      '<div class="row" style="gap:8px"><label class="rate"><span>rate ₹/hr</span><input type="number" id="rateInput" value="' + t.rate + '"></label>' +
      '<span class="chip ' + (t.pct > 60 ? "mint" : t.pct > 35 ? "lemon" : "rose") + '">' + t.pct + "% margin</span></div></div>" +
      '<div class="bar" style="margin-top:10px"><i style="width:' + t.pct + '%"></i></div>' +
      '<div class="mb-facts"><span>' + t.hours + " hrs estimated</span><span>" + BR.money(t.cost) + " direct cost</span>" +
      "<span>Unpriced items: " + S.audit.deliverables.filter((d) => !Number(d.fee)).length + "</span></div>"
    );
  }

  function questionsHTML() {
    return (
      '<div class="ws-head"><div><span class="eyebrow">Stage 5 · risk-ranked</span>' +
      '<h3 style="margin-top:6px">Questions to send back</h3></div>' +
      '<button class="btn btn-sm btn-primary" id="copyAllQ">' + BR.icon("copy") + " Copy all</button></div>" +
      '<p class="tiny muted" style="margin-bottom:12px">Ordered by schedule and financial risk. Paste them straight into WhatsApp or email.</p>' +
      '<div class="qlist">' +
        S.questions.map((q, i) =>
          '<div class="qrow"><span class="qrank">' + (i + 1) + "</span>" +
          '<div class="qmain"><b>' + BR.esc(q.q) + "</b><span>" + BR.esc(q.why) + "</span></div>" +
          '<span class="chip tiny ' + (q.risk === "high" ? "rose" : q.risk === "med" ? "lemon" : "") + '">' + BR.esc(q.risk) + "</span>" +
          '<button class="btn btn-sm btn-icon btn-ghost" data-copyq="' + i + '" title="Copy question">' + BR.icon("copy") + "</button></div>").join("") +
      "</div>" +
      '<div class="hr" style="margin:18px 0"></div>' +
      '<div class="row between" style="margin-bottom:12px"><span class="eyebrow">Tool advisor</span>' +
      '<span class="chip tiny">' + (S.tools.length || 0) + " matched</span></div>" +
      (S.tools.length
        ? '<div class="tools">' + S.tools.map((t, i) =>
            '<div class="tool"><div class="row between"><b>' + BR.esc(t.name) + "</b>" +
            '<span class="chip tiny ' + (t.free ? "mint" : "lemon") + '">' + (t.free ? "free tier" : "paid") + "</span></div>" +
            '<p class="tiny">' + BR.esc(t.why) + "</p>" +
            (t.free ? "" : '<button class="link-quiet tiny" data-logtool="' + i + '">Log software cost ' + BR.icon("plus") + "</button>") +
            "</div>").join("") + "</div>"
        : '<p class="tiny muted">Re-run the pipeline to fetch tool suggestions.</p>') +
      '<div class="ws-foot"><span class="tiny muted">Tools are optional suggestions, not affiliate links.</span>' +
      '<button class="btn btn-sm btn-primary" data-goto="triage">Triage &amp; save ' + BR.icon("arrow") + "</button></div>"
    );
  }

  function triageHTML() {
    const t = totals();
    const diff = Math.round(S.audit.deliverables.reduce((s, d) => s + d.difficulty, 0) / Math.max(1, S.audit.deliverables.length));
    const due = S.brief.deadline && !isTbc(S.brief.deadline) ? S.brief.deadline : null;
    return (
      '<div class="ws-head"><div><span class="eyebrow">Stage 6 · multi-project triage</span>' +
      '<h3 style="margin-top:6px">' + (S.projectId ? "Saved to your board" : "Before you commit") + "</h3></div>" +
      '<span class="chip tiny">' + (BR.user ? (BR.user.name || "you") : "signed out") + "</span></div>" +
      '<div class="triage-grid">' +
        '<div class="tri-card"><span class="eyebrow">Difficulty</span><div class="tri-num">D' + diff + '</div><span class="tiny muted">from deliverable weights</span></div>' +
        '<div class="tri-card"><span class="eyebrow">Estimated hours</span><div class="tri-num">' + t.hours + '</div><span class="tiny muted">editable in the checklist</span></div>' +
        '<div class="tri-card"><span class="eyebrow">Deadline from text</span><div class="tri-num" style="font-size:' + (due ? 26 : 18) + 'px">' + BR.esc(due || "TBC") + '</div><span class="tiny muted">never guessed</span></div>' +
      "</div>" +
      '<div id="collisionBox" class="collide ok">' + BR.icon("check") + "<div><b>Checking your board…</b><span>Comparing this deadline against active projects.</span></div></div>" +
      '<div class="row wrap" style="gap:10px;margin-top:16px">' +
        '<button class="btn btn-primary" id="saveProj" ' + (S.projectId ? "disabled" : "") + ">" +
          (S.projectId ? "Already saved ✓" : BR.icon("plus") + " Save to my board (+120 XP)") + "</button>" +
        '<a class="btn" href="dashboard.html">Open dashboard ' + BR.icon("arrow") + "</a>" +
      "</div>" +
      '<div class="hr" style="margin:18px 0"></div><span class="eyebrow">Active briefs, ranked</span>' +
      '<div class="tri-list" id="triList"><div class="tiny muted" style="padding:10px 0">Loading your board…</div></div>' +
      '<div class="hr" style="margin:18px 0"></div>' +
      '<div class="row between" style="margin-bottom:10px"><span class="eyebrow">Priority scores · deterministic</span>' +
      '<span class="chip tiny" id="triSrc">—</span></div>' +
      '<div class="tri-score" id="triScore"><div class="tiny muted" style="padding:10px 0">Scoring this brief against your board…</div></div>' +
      '<p class="tiny muted" style="margin-top:8px">hours × difficulty ÷ days left. A non-date never scores zero-risk by accident, and a high-difficulty or 15h+ project landing within three days of another is flagged as a collision.</p>'
    );
  }

  /* Score the board with the team's /api/triage maths (the same numbers main.py
     returns), and show this brief ranked against it. */
  async function loadTriScores() {
    const host = BR.$("#triScore");
    const src = BR.$("#triSrc");
    if (!host) return;
    const t = totals();
    // "12 Dec" / "12 Dec 2026" are real dates to a human; resolve them to ISO so
    // the scorer never treats a dated brief as undated.
    const rawDue = String(S.brief.deadline || "");
    let due = /^\d{4}-\d{2}-\d{2}$/.test(rawDue) ? rawDue : null;
    if (!due) {
      const m = rawDue.match(/\b(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{4})?/i);
      if (m) {
        const mon = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"].indexOf(m[2].toLowerCase());
        const dd = new Date(m[3] ? Number(m[3]) : new Date().getFullYear(), mon, Number(m[1]));
        if (!isNaN(dd)) due = dd.toISOString().slice(0, 10);
      }
    }
    const mine = {
      project_id: S.projectId || "this-brief",
      title: (S.brief.title || "This brief"),
      difficulty: (t.diff || 2) >= 4 ? "High" : (t.diff || 2) >= 3 ? "Medium" : "Low",
      deadline: due,
      confirmed_count: (S.audit.confirmed || []).length,
      total_scope_items: (S.audit.confirmed || []).length + (S.audit.unclear || []).length + (S.audit.missing || []).length,
      deliverables: (S.audit.deliverables || []).map((d) => ({ name: d.name, client_price: d.price || null, direct_cost: d.cost || 0, estimated_hours: d.hours || 0 })),
    };
    try {
      const board = BR.user ? await BR.api.get("/projects") : { projects: [] };
      const others = (board.projects || []).slice(0, 6).map((p) => {
        const a = p.audit || {};
        const delivs = (a.deliverables || []).map((d) => ({
          name: d.name, client_price: d.clientPrice == null ? null : d.clientPrice,
          direct_cost: d.cost || 0, estimated_hours: d.hours || 0,
        }));
        // a saved board row may carry no audit blob — use its own numbers
        if (!delivs.length && (p.hours || p.fee))
          delivs.push({ name: p.title, client_price: p.fee == null ? null : p.fee, direct_cost: p.cost || 0, estimated_hours: p.hours || 0 });
        const confirmed = (a.confirmed || []).length;
        const total = confirmed + (a.unclear || []).length + (a.missing || []).length;
        return {
          project_id: p.id, title: p.title,
          difficulty: (Number(p.difficulty) >= 5 ? "High" : Number(p.difficulty) >= 3 ? "Medium" : "Low"),
          deadline: /^\d{4}-\d{2}-\d{2}$/.test(p.due || "") ? p.due : null,
          confirmed_count: confirmed,
          total_scope_items: total || (delivs.length ? Math.max(delivs.length, 4) : 0),
          deliverables: delivs,
        };
      });
      const payload = [mine].concat(others.filter((o) => o.project_id !== mine.project_id));
      const r = await fetch("/api/triage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projects: payload }) });
      if (!r.ok) throw new Error("triage HTTP " + r.status);
      const d = await r.json();
      if (src) src.textContent = d.projects.length + " scored";
      host.innerHTML = d.projects.map((p) => {
        const me = p.project_id === mine.project_id;
        return '<div class="tri-score-row' + (me ? " me" : "") + '">' +
          (p.collision_warning ? '<span class="chip tiny rose">collision</span>' : '<span class="chip tiny">' + (p.difficulty) + "</span>") +
          "<b>" + BR.esc(p.title) + (me ? " · this brief" : "") + "</b>" +
          '<span class="tiny muted">' + p.total_estimated_hours + "h · clarity " + p.clarity_score_percent + "% · margin ₹" + p.cost_summary.net_margin +
          (p.cost_summary.unpriced_deliverables_count ? " · " + p.cost_summary.unpriced_deliverables_count + " unpriced" : "") + "</span>" +
          '<span class="tri-pri">' + (p.days_remaining === null ? "—" : p.priority_score) + "</span></div>";
      }).join("");
    } catch (e) {
      host.innerHTML = '<div class="tiny muted" style="padding:10px 0">Triage scoring needs the local server: ' + BR.esc(e.message) + "</div>";
      if (src) src.textContent = "offline";
    }
  }

  /* ---------------- bindings ---------------- */
  function bind(body) {
    body.querySelectorAll("[data-goto]").forEach((b) =>
      b.addEventListener("click", () => {
        S.tab = b.dataset.goto;
        BR.$$("#wsTabs button").forEach((x) => x.classList.toggle("on", x.dataset.tab === S.tab));
        renderTab();
      })
    );

    /* brief fields */
    body.querySelectorAll(".binput").forEach((inp) =>
      inp.addEventListener("input", () => {
        S.brief[inp.dataset.field] = inp.value;
        inp.parentElement.classList.toggle("tbc", isTbc(inp.value));
      })
    );

    /* deliverables */
    body.querySelectorAll("[data-done]").forEach((c) =>
      c.addEventListener("change", () => (S.audit.deliverables[+c.dataset.done].done = c.checked))
    );
    body.querySelectorAll("[data-dname]").forEach((inp) =>
      inp.addEventListener("input", () => (S.audit.deliverables[+inp.dataset.dname].name = inp.value))
    );
    [["data-dhours", "hours"], ["data-dfee", "fee"], ["data-dcost", "cost"]].forEach(([attr, key]) =>
      body.querySelectorAll("[" + attr + "]").forEach((inp) =>
        inp.addEventListener("input", () => {
          S.audit.deliverables[+inp.getAttribute(attr)][key] = Number(inp.value) || 0;
          const mb = BR.$("#marginBar");
          if (mb) { mb.innerHTML = marginHTML(); bindRate(); }
        })
      )
    );
    bindRate();

    const addDel = body.querySelector("#addDel");
    if (addDel)
      addDel.addEventListener("click", () => {
        S.audit.deliverables.push({ name: "New deliverable", quote: "Manually added — no client quote", hours: 6, difficulty: 2, fee: 0, cost: 0, done: false });
        BR.$("#dlist").innerHTML = deliverablesHTML();
        bind(body);
        BR.$("#marginBar").innerHTML = marginHTML();
        bindRate();
        costGuard("You added a deliverable. Attach a client fee, direct cost and hours — otherwise the margin is a guess.");
      });

    /* export */
    body.querySelectorAll("[data-export]").forEach((b) =>
      b.addEventListener("click", async () => {
        const txt = briefText();
        if (b.dataset.export === "copy") {
          try { await navigator.clipboard.writeText(txt); BR.toast("Brief copied", "copy"); } catch (e) { BR.toast("Clipboard blocked by the browser", "x"); }
        } else if (b.dataset.export === "whatsapp") {
          BR.openWhatsApp(txt);
        } else {
          const blob = new Blob([txt], { type: "text/plain" });
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = (S.brief.slug || "brief") + ".txt";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          BR.toast("Brief downloaded", "download");
        }
      })
    );

    /* questions */
    const ca = body.querySelector("#copyAllQ");
    if (ca)
      ca.addEventListener("click", async () => {
        const txt = S.questions.map((q, i) => i + 1 + ". " + q.q).join("\n");
        try { await navigator.clipboard.writeText(txt); BR.toast("All " + S.questions.length + " questions copied", "copy"); } catch (e) { BR.toast("Clipboard blocked", "x"); }
      });
    body.querySelectorAll("[data-copyq]").forEach((b) =>
      b.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(S.questions[+b.dataset.copyq].q); BR.toast("Question copied", "copy"); } catch (e) {}
      })
    );
    body.querySelectorAll("[data-logtool]").forEach((b) =>
      b.addEventListener("click", () => {
        const t = S.tools[+b.dataset.logtool];
        S.audit.deliverables[0].cost = Number(S.audit.deliverables[0].cost || 0) + (t.cost || 0);
        b.textContent = "Logged ✓";
        BR.toast(t.name + " cost logged to direct costs", "wallet");
      })
    );

    /* triage: save + collisions */
    const saveBtn = body.querySelector("#saveProj");
    if (saveBtn)
      saveBtn.addEventListener("click", async () => {
        if (S.projectId) return;
        if (!BR.user) {
          BR.toast("Create a free account to save briefs", "shield");
          setTimeout(() => (location.href = "auth.html?next=studio.html"), 900);
          return;
        }
        const t = totals();
        const diff = Math.round(S.audit.deliverables.reduce((s, d) => s + d.difficulty, 0) / Math.max(1, S.audit.deliverables.length));
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving…";
        try {
          const out = await BR.api.post("/projects", {
            title: S.brief.title, client: S.brief.client, difficulty: diff,
            hours: t.hours, fee: t.fee || t.effective, cost: t.cost,
            due: /^\d{4}-\d{2}-\d{2}$/.test(S.brief.deadline) ? S.brief.deadline : null,
            source: S.brief.source,
            brief: Object.assign({}, S.brief, { messages: (S.parsed && S.parsed.messages) || [] }),
            audit: S.audit, questions: S.questions,
          });
          S.projectId = out.project.id;
          BR.user = out.user;
          saveBtn.textContent = "Saved ✓ (+" + (out.awarded || 120) + " XP)";
          BR.toast("Saved to your board · +" + (out.awarded || 120) + " XP", "trophy");
          loadTriage();
        } catch (e) {
          BR.toast(e.message, "x");
          saveBtn.disabled = false;
          saveBtn.innerHTML = BR.icon("plus") + " Save to my board (+120 XP)";
        }
      });
    if (body.querySelector("#triList")) loadTriage();
    if (body.querySelector("#triScore")) loadTriScores();
  }

  function bindRate() {
    const r = BR.$("#rateInput");
    if (!r) return;
    r.addEventListener("input", () => {
      BR.$("#marginBar").innerHTML = marginHTML();
      bindRate();
    });
  }

  async function loadTriage() {
    const list = BR.$("#triList");
    if (!list) return;
    if (!BR.user) {
      list.innerHTML = '<div class="tiny muted" style="padding:8px 0">Sign in to see your active board and collision flags.</div>';
      const box = BR.$("#collisionBox");
      if (box) box.className = "collide";
      return;
    }
    try {
      const out = await BR.api.get("/projects");
      const projects = out.projects || [];
      const due = /^\d{4}-\d{2}-\d{2}$/.test(S.brief.deadline || "") ? S.brief.deadline : null;
      const collide = (out.summary.collisions || []).filter((c) => projects.slice(0, 3).some((p) => p.title === c.a || p.title === c.b));
      const box = BR.$("#collisionBox");
      if (box) {
        box.className = "collide " + (collide.length ? "" : "ok");
        box.innerHTML = collide.length
          ? BR.icon("bolt") + "<div><b>Schedule collision detected</b><span>" +
            collide.map((c) => BR.esc(c.a) + " → " + BR.esc(c.b) + " (" + c.gap + "d apart)").join(", ") +
            ". Move one before you commit.</span></div>"
          : BR.icon("check") + "<div><b>No collision</b><span>Nothing in your board lands within 2 days of " + BR.esc(due || "this deadline") + ".</span></div>";
      }
      list.innerHTML = projects.length
        ? projects.slice(0, 6).map((p) =>
            '<div class="tri-row"><span class="tri-d">D' + p.difficulty + "</span><b>" + BR.esc(p.title) + "</b>" +
            '<span class="tiny muted">' + BR.esc(p.client || "—") + '</span><span class="spacer"></span>' +
            '<span class="chip tiny">' + (p.hours || 0) + "h</span>" +
            '<span class="tiny muted mono">' + BR.esc(p.due || "TBC") + "</span></div>").join("")
        : '<div class="tiny muted" style="padding:8px 0">No projects yet — save this brief to start the board.</div>';
    } catch (e) {
      list.innerHTML = '<div class="tiny muted" style="padding:8px 0">Could not load your board: ' + BR.esc(e.message) + "</div>";
    }
  }

  function briefText() {
    const b = S.brief, t = totals();
    return [
      "BRIEF — " + b.title,
      "Client: " + b.client + " · Source: " + b.source + " · Language: " + b.language,
      "", "SUMMARY", b.summary, "",
      "DETAIL",
      "Objective: " + b.objective,
      "Audience: " + b.audience,
      "Deadline: " + b.deadline,
      "Budget: " + b.budget,
      "Revisions: " + b.revisions,
      "Content ownership: " + b.content,
      "Hosting & domain: " + b.hosting,
      "Definition of done: " + b.done,
      "Out of scope: " + b.outOfScope,
      "", "DELIVERABLES",
      S.audit.deliverables.map((d) => "- " + d.name + " (" + d.hours + "h)" + (d.fee ? " — fee ₹" + d.fee : "") + " · quote: " + d.quote).join("\n"),
      "", "MARGIN", "Effective ₹" + t.effective + " − direct ₹" + t.cost + " = net ₹" + t.net + " (" + t.pct + "%)",
      "", "OPEN QUESTIONS (risk-ranked)",
      S.questions.map((q, i) => i + 1 + ". " + q.q).join("\n"),
    ].join("\n");
  }

  /* ---------------- cost-on-add guard ---------------- */
  function costGuard(msg) {
    let back = BR.$("#guard");
    if (back) back.remove();
    back = document.createElement("div");
    back.id = "guard";
    back.className = "sheet-back";
    back.innerHTML =
      '<div class="sheet" style="width:min(500px,100%)">' +
        '<div class="row between" style="margin-bottom:12px">' +
          '<span class="chip lemon">' + BR.icon("shield") + "Cost-on-add guard</span>" +
          '<button class="btn btn-sm btn-icon btn-ghost" data-x>' + BR.icon("x") + "</button></div>" +
        '<h3 style="font-size:23px">Don\'t guess the price</h3>' +
        '<p style="margin-top:8px">' + BR.esc(msg) + "</p>" +
        '<div class="stack" style="gap:12px;margin-top:18px">' +
          '<div class="field"><label>Client fee for this item (₹)</label><input class="input" id="gFee" type="number" placeholder="e.g. 12000"></div>' +
          '<div class="field"><label>Direct cost (₹)</label><input class="input" id="gCost" type="number" placeholder="licences, stock, freelance help"></div>' +
          '<div class="field"><label>Estimated hours</label><input class="input" id="gHours" type="number" placeholder="e.g. 8"></div>' +
          '<button class="btn btn-primary btn-lg" id="gSave" style="width:100%">Attach to margin bar ' + BR.icon("check") + "</button>" +
          '<button class="link-quiet" data-x style="align-self:center">Skip for now</button>' +
        "</div>" +
      "</div>";
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("on"));
    back.addEventListener("click", (e) => {
      if (e.target === back || e.target.closest("[data-x]")) {
        back.classList.remove("on");
        setTimeout(() => back.remove(), 300);
      }
    });
    BR.$("#gSave").addEventListener("click", () => {
      const d = S.audit.deliverables[S.audit.deliverables.length - 1];
      d.fee = Number(BR.$("#gFee").value) || d.fee;
      d.cost = Number(BR.$("#gCost").value) || d.cost;
      d.hours = Number(BR.$("#gHours").value) || d.hours;
      BR.$("#dlist").innerHTML = deliverablesHTML();
      BR.$("#marginBar").innerHTML = marginHTML();
      bind(BR.$("#wsBody"));
      BR.toast("Pricing attached — margin recalculated", "wallet");
      back.classList.remove("on");
      setTimeout(() => back.remove(), 300);
    });
  }
  BR.costGuard = costGuard;
})();

/* ============================ WhatsApp hand-off ============================
   FREE path — no Meta approval, no Twilio, no per-message cost.

   Why it can't be a true auto-send: WhatsApp has no API that lets a personal
   number send a message without either (a) the Business Cloud API with an
   approved template, or (b) the user pressing send in their own WhatsApp. So
   the honest design is: we do ALL the work (pick the wording, write the brief,
   fill the number, open the chat) and the user presses one button — Send.

   The panel below is that. It shows a live preview of the exact text, remembers
   each client's number + name locally so the second brief to the same client is
   two clicks, and works offline (the brief is already in the page).
   ========================================================================= */
BR.openWhatsApp = function (briefText) {
  const txt = String(briefText || "").trim();
  if (!txt) return BR.toast("Brief pehle banao", "x");

  /* remembered clients: [{name, number}] kept in localStorage, newest first */
  const KEY = "br_wa_clients";
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { return []; } };
  const save = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 20))); } catch (e) {} };
  let clients = load();

  /* WhatsApp truncates very long prefilled text on some clients — trim on a
     line boundary so nothing breaks mid-sentence. */
  const MAX = 1800;
  const clamp = (t) => t.length <= MAX ? t
    : (function () {
        const cut = t.lastIndexOf("\n", MAX);
        return (cut > 400 ? t.slice(0, cut) : t.slice(0, MAX)) + "\n\n…(full brief copy kar lo)";
      })();

  const body = clamp(txt);

  /* opening twice must never stack two sheets (double-click, second brief) */
  document.querySelectorAll(".wa-backdrop").forEach((n) => n.remove());

  const backdrop = document.createElement("div");
  backdrop.className = "wa-backdrop";
  backdrop.innerHTML =
    '<div class="wa-sheet" role="dialog" aria-label="WhatsApp pe bhejo">' +
      '<div class="wa-head"><div>' +
        '<span class="eyebrow">WhatsApp · free</span>' +
        '<h3 style="margin-top:4px">Client ko bhejo</h3>' +
      '</div><button class="btn btn-sm btn-icon btn-ghost" id="waClose">✕</button></div>' +

      '<div class="wa-body">' +
        '<label class="wa-field"><span>Client ka naam <em>(optional)</em></span>' +
          '<input id="waName" class="input" placeholder="Jabbar Bakery" autocomplete="off"></label>' +

        '<label class="wa-field"><span>WhatsApp number</span>' +
          '<div class="wa-num">' +
            '<span class="wa-cc">+91</span>' +
            '<input id="waPhone" class="input" inputmode="numeric" placeholder="98765 43210" autocomplete="off">' +
          '</div>' +
          '<small class="wa-hint">Country code ke bina bhi chalega — India default hai. Bahar ka number ho to code ke saath likho (971…).</small>' +
        '</label>' +

        (clients.length ? '<div class="wa-recent"><span class="eyebrow">Recent</span><div class="wa-chips">' +
          clients.map((c, i) => '<button class="wa-chip" data-i="' + i + '">' + BR.esc(c.name || c.number) + "</button>").join("") +
        "</div></div>" : "") +

        '<div class="wa-preview"><div class="wa-preview-head"><span class="eyebrow">Message preview</span>' +
          '<span class="tiny muted" id="waCount">' + body.length + " chars</span></div>" +
          '<pre class="wa-text" id="waText">' + BR.esc(body) + "</pre></div>" +

        '<label class="wa-check"><input type="checkbox" id="waCopy"> Brief .txt bhi download karo (client ko bada brief chahiye to)</label>' +

        '<div class="wa-actions">' +
          '<button class="btn" id="waCancel">Cancel</button>' +
          '<button class="btn btn-primary" id="waSend">' + BR.icon("whatsapp") + " WhatsApp kholo</button>" +
        "</div>" +
        '<p class="tiny muted wa-note">WhatsApp khulega, message pehle se likha hoga — bas <b>Send</b> dabana hai. Ye free hai kyunki tumhara hi WhatsApp use hota hai, koi company beech me nahi.</p>' +
      "</div>" +
    "</div>";

  document.body.appendChild(backdrop);
  document.body.style.overflow = "hidden";

  const $ = (s) => backdrop.querySelector(s);
  const phone = $("#waPhone"), name = $("#waName"), text = $("#waText"), count = $("#waCount");
  const close = () => { backdrop.remove(); document.body.style.overflow = ""; };

  /* live preview: prepend the client's name so the message reads human */
  const render = () => {
    const n = name.value.trim();
    const t = (n ? "Namaste " + n + " ji,\n\n" : "") + body;
    text.textContent = t;
    count.textContent = t.length + " chars";
    return t;
  };
  name.addEventListener("input", render);
  phone.addEventListener("input", () => {
    phone.value = phone.value.replace(/[^\d\s+]/g, "");
  });
  $("#waClose").addEventListener("click", close);
  $("#waCancel").addEventListener("click", close);
  backdrop.addEventListener("click", (e) => { if (e.target === backdrop) close(); });
  document.addEventListener("keydown", function esc(e) {
    if (e.key === "Escape") { close(); document.removeEventListener("keydown", esc); }
  });

  /* recent-client chips fill both fields in one tap */
  backdrop.querySelectorAll(".wa-chip").forEach((c) =>
    c.addEventListener("click", () => {
      const cl = clients[Number(c.dataset.i)] || {};
      name.value = cl.name || "";
      phone.value = (cl.number || "").replace(/^91(?=\d{10}$)/, "");
      render();
      phone.focus();
    })
  );

  $("#waSend").addEventListener("click", async () => {
    const t = render();
    let digits = phone.value.replace(/\D/g, "");
    if (digits.length === 10) digits = "91" + digits;          // India default
    if (digits.length < 8) return BR.toast("Number check karo", "x");

    /* remember this client for next time */
    const nm = name.value.trim();
    clients = [{ name: nm, number: digits }].concat(clients.filter((c) => c.number !== digits));
    save(clients);

    if ($("#waCopy").checked) {
      const blob = new Blob([txt], { type: "text/plain" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "brief-" + digits + ".txt";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }

    window.open("https://wa.me/" + digits + "?text=" + encodeURIComponent(t), "_blank", "noopener");
    BR.toast("WhatsApp khul gaya — Send dabao", "whatsapp");
    close();
  });

  render();
  phone.focus();
};
