/* ============================================================
   BRIEFREADY — dashboard.js  (API-backed)
   ============================================================ */
(function () {
  "use strict";
  const BR = window.BR;
  if (!BR) return;

  const SLOTS = [
    { id: "overdue", label: "Overdue", hint: "needs a message today" },
    { id: "today", label: "Today", hint: "due in 24 hours" },
    { id: "week", label: "This week", hint: "next 7 days" },
    { id: "later", label: "Later", hint: "8+ days out" },
    { id: "tbc", label: "No deadline", hint: "confirm a date" },
  ];
  const BADGES = [
    { label: "First Brief", need: 1, icon: "wand" },
    { label: "Scope Guardian", need: 3, icon: "shield" },
    { label: "Closer", need: 5, icon: "trophy" },
    { label: "Consistency", need: 7, icon: "fire" },
  ];

  let STATE = { projects: [], summary: {}, user: null, sort: "deadline", a: null, report: null, live: true, tick: 0 };

  const daysLeft = (due) => {
    if (!due) return null;
    const a = new Date(due + "T00:00:00");
    const b = new Date(); b.setHours(0, 0, 0, 0);
    return Math.round((a - b) / 86400000);
  };
  const slotFor = (due) => {
    const d = daysLeft(due);
    if (d === null) return "tbc";
    if (d < 0) return "overdue";
    if (d === 0) return "today";
    if (d <= 7) return "week";
    return "later";
  };
  const greeting = () => {
    const h = new Date().getHours();
    return h < 5 ? "Still awake" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  };
  const cap = (s) => String(s || "").charAt(0).toUpperCase() + String(s || "").slice(1);

  BR.initDashboard = async function () {
    const host = BR.$("#dash");
    if (!host) return;

    if (!BR.user) {
      location.replace("auth.html?next=dashboard.html");
      return;
    }

    host.innerHTML = '<div class="ac-loading"><span class="spinner"></span><p class="tiny muted">Loading your board…</p></div>';

    try {
      await load();
      await loadSide();
    } catch (e) {
      host.innerHTML = '<div class="glass glass-pad" style="padding:28px"><h3>Couldn\'t load your board</h3><p style="margin-top:8px">' + BR.esc(e.message) + '</p><a class="btn btn-primary" style="margin-top:16px" href="dashboard.html">Retry</a></div>';
      return;
    }
    render();
  };

  async function load() {
    const [out, an] = await Promise.all([
      BR.api.get("/projects"),
      BR.api.get("/analytics").catch(() => ({ analytics: null, report: null })),
    ]);
    STATE.projects = out.projects || [];
    STATE.summary = out.summary || {};
    STATE.user = BR.user;
    STATE.a = an.analytics;
    STATE.report = an.report;
    STATE.loadedAt = Date.now();
  }

  /* reminders + leaderboard are fetched separately: a failure in either one
     must never blank the board that already loaded */
  async function loadSide() {
    const [rem, lb] = await Promise.all([
      BR.api.get("/reminders").catch(() => null),
      BR.api.get("/leaderboard?limit=10").catch(() => null),
    ]);
    STATE.reminders = rem;
    STATE.leaderboard = lb;
    if (rem) {
      window.__BR_REMINDERS__ = rem;
      /* the shell owns the badge; mirror the number it should show */
      const c = document.getElementById("bellCount");
      if (c) { c.textContent = String(rem.unread || 0); c.hidden = !rem.unread; }
    }
  }

  /* ---------- live polling: numbers refresh themselves ---------- */
  let pollTimer = null, clockTimer = null;
  function startLive() {
    stopLive();
    pollTimer = setInterval(async function () {
      if (!STATE.live || document.hidden) return;
      try {
        const [out, an] = await Promise.all([BR.api.get("/projects"), BR.api.get("/analytics")]);
        STATE.projects = out.projects || [];
        STATE.summary = out.summary || {};
        STATE.a = an.analytics; STATE.report = an.report; STATE.loadedAt = Date.now();
        paintLive();
      } catch (e) { /* keep the last good numbers on the screen */ }
    }, 8000);
    clockTimer = setInterval(() => {
      const t = BR.$("#liveAt");
      if (t) t.textContent = ago(STATE.loadedAt);
    }, 1000);
  }
  function stopLive() {
    clearInterval(pollTimer); clearInterval(clockTimer);
  }
  function ago(ts) {
    if (!ts) return "just now";
    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 60) return s + "s ago";
    return Math.round(s / 60) + "m ago";
  }

  /* repaint only the numbers — no re-layout, no flicker */
  function paintLive() {
    const a = STATE.a; if (!a) return;
    const k = a.kpis;
    const set = (sel, val) => BR.$$(sel).forEach((el) => { if (el.textContent !== String(val)) { el.textContent = val; el.classList.add("tick"); setTimeout(() => el.classList.remove("tick"), 700); } });
    set("[data-k=active]", k.active);
    set("[data-k=delivered]", k.delivered);
    set("[data-k=quoted]", BR.money(k.quoted));
    set("[data-k=margin]", k.margin + "%");
    set("[data-k=hours]", k.hoursOpen + "h");
    set("[data-k=risk]", k.riskScore);
    const ring = BR.$("#riskRing");
    if (ring) ring.style.setProperty("--p", k.riskScore + "%");
    const t = BR.$("#liveAt"); if (t) t.textContent = ago(STATE.loadedAt);
    const board = BR.$("#board"); if (board) renderBoard();
    const pt = BR.$("#ptable"); if (pt) renderTable();
    const ld = BR.$("#loadChart"); if (ld) renderLoad();
    const rp = BR.$("#reportBody"); if (rp) renderReport();
    renderReminders();
    renderLeaderboard();
  }

  function render() {
    const host = BR.$("#dash");
    const u = STATE.user;
    const realN = (STATE.projects || []).filter(function (x) { return !x.sample; }).length;
    const lv = BR.levelProgress(u.xp);
    const p = STATE.projects;
    /* one definition of "urgent" everywhere: anything due today or already late */
    const urgent = p.filter((x) => x.stage !== "Delivered" && ["overdue", "today"].includes(slotFor(x.due))).length;
    const delivered = p.filter((x) => x.stage === "Delivered");
    const quoted = p.reduce((s, x) => s + (x.fee || 0), 0);
    const net = p.reduce((s, x) => s + (x.fee || 0) - (x.cost || 0), 0);

    host.innerHTML =
      '<section class="d-head glass" data-reveal>' +
        '<div class="d-head-l">' +
          '<div class="avatar xl">' + BR.esc(BR.initials(u.name)) + "</div>" +
          "<div>" +
            '<span class="eyebrow">' + greeting() + " · " + new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) + "</span>" +
            '<h1 style="font-size:clamp(24px,3.2vw,36px);margin-top:6px">' + BR.esc(String(u.name).split(" ")[0]) + ", " +
              (urgent ? "you have " + urgent + " deadline" + (urgent === 1 ? "" : "s") + " in the next 24 hours." : "nothing is on fire today.") + "</h1>" +
            '<p style="margin-top:8px">' + p.length + " project" + (p.length === 1 ? "" : "s") +
              (realN ? "" : " (all sample)") + " · " + BR.money(quoted) + " quoted · " + BR.money(net) + " net after costs" +
              (realN ? "" : '<br><b style="color:#ffd479">Sample values, not your work.</b> Run one brief in the Studio and this board becomes yours.') + "</p>" +
          "</div>" +
        "</div>" +
        '<div class="d-head-r">' +
          '<a class="btn btn-primary" href="studio.html">' + BR.icon("plus") + " New brief</a>" +
          '<a class="btn" href="agent.html">' + BR.icon("mic") + " Ask agent</a>" +
          '<a class="btn btn-ghost" href="account.html">' + BR.icon("grid") + " Account</a>" +
        "</div>" +
      "</section>" +

      '<section class="xp-strip" data-reveal data-delay="60">' +
        '<div class="glass xp-card">' +
          '<div class="row between">' +
            '<div class="row" style="gap:11px"><span class="lvl">LV ' + lv.lv + "</span>" +
              '<div><b style="font-size:14px">' + Number(u.xp || 0).toLocaleString("en-IN") + ' XP</b>' +
              '<div class="tiny muted">' + lv.toNext + " XP to level " + (lv.lv + 1) + "</div></div></div>" +
            '<span class="chip tiny lemon">' + BR.icon("fire") + " " + (u.streak || 1) + "-day streak</span>" +
          "</div>" +
          '<div class="bar" style="margin-top:12px"><i style="width:' + lv.pct + '%"></i></div>' +
          '<div class="badges">' + BADGES.map(function (b) {
            const on = p.length >= b.need || delivered.length * 2 >= b.need;
            return '<div class="badge-t ' + (on ? "on" : "") + '">' + BR.icon(b.icon) + "<span>" + b.label + "</span></div>";
          }).join("") + "</div>" +
        "</div>" +
        '<div class="glass xp-card mini"><span class="eyebrow">This month</span>' +
          '<div class="ms-row">' +
            "<div><b>" + BR.money(quoted) + "</b><span>quoted</span></div>" +
            "<div><b>" + p.reduce((s, x) => s + (x.hours || 0), 0) + "</b><span>hours scoped</span></div>" +
            "<div><b>" + delivered.length + "</b><span>delivered</span></div>" +
          "</div>" +
        "</div>" +
      "</section>" +

      '<section class="live-strip" data-reveal data-delay="80">' +
        '<div class="glass live-card">' +
          '<div class="row between"><span class="eyebrow">Today, live</span>' +
            '<button class="live-pill" id="liveToggle" aria-pressed="true"><span class="lp-dot"></span>Live · <b id="liveAt">just now</b></button></div>' +
          '<div class="live-kpis">' +
            '<div class="lk"><b data-k="active">' + (STATE.a ? STATE.a.kpis.active : p.filter(x=>x.stage!=="Delivered").length) + "</b><span>open briefs</span></div>" +
            '<div class="lk"><b data-k="delivered">' + delivered.length + "</b><span>delivered</span></div>" +
            '<div class="lk"><b data-k="quoted">' + BR.money(STATE.a ? STATE.a.kpis.quoted : quoted) + "</b><span>quoted</span></div>" +
            '<div class="lk"><b data-k="margin">' + (STATE.a ? STATE.a.kpis.margin : 0) + "%</b><span>net margin</span></div>" +
            '<div class="lk"><b data-k="hours">' + (STATE.a ? STATE.a.kpis.hoursOpen : 0) + "h</b><span>hours left to do</span></div>" +
          "</div>" +
        "</div>" +
        '<div class="glass live-card risk-card">' +
          '<div class="row between"><span class="eyebrow">Risk today</span>' +
            '<span class="chip tiny ' + (STATE.a && STATE.a.kpis.riskScore >= 60 ? "lemon" : "mint") + '">' + (STATE.a ? STATE.a.kpis.riskLabel : "Low") + "</span></div>" +
          '<div class="risk-wrap"><div class="risk-ring" id="riskRing" style="--p:' + (STATE.a ? STATE.a.kpis.riskScore : 0) + '%"><span data-k="risk">' + (STATE.a ? STATE.a.kpis.riskScore : 0) + "</span></div>" +
            '<p class="tiny muted" style="max-width:190px">Score from overdue work, unconfirmed scope and this week\'s load.</p></div>' +
        "</div>" +
      "</section>" +

      '<section class="d-remind" data-reveal data-delay="90" id="remindStrip"></section>' +

      '<section class="report glass" data-reveal data-delay="95">' +
        '<div class="rp-head">' +
          '<div><span class="eyebrow">Daily analysis · ' + new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long" }) + "</span>" +
          '<h2 style="font-size:clamp(19px,2.2vw,25px);margin-top:8px">Your report for today</h2></div>' +
          '<div class="row" style="gap:8px">' +
            '<button class="btn btn-sm" id="printReport">' + BR.icon("file") + " Print / PDF</button>" +
            '<a class="btn btn-sm" href="agent.html?ask=' + encodeURIComponent("Explain my daily report") + '">' + BR.icon("mic") + " Ask agent</a>" +
          "</div>" +
        "</div>" +
        '<div id="reportBody"></div>' +
      "</section>" +

      '<section class="d-board" data-reveal data-delay="100">' +
        '<div class="row between" style="margin-bottom:14px"><div>' +
          '<span class="eyebrow">Multi-project triage</span>' +
          '<h2 style="font-size:clamp(20px,2.4vw,28px);margin-top:8px">Your work, split by timing</h2></div>' +
          '<div class="row" style="gap:8px"><span class="chip tiny" id="sortChip">sorted by deadline</span>' +
          '<button class="btn btn-sm" id="sortBtn">' + BR.icon("layers") + " by difficulty</button></div></div>" +
        '<div id="sampleNotice"></div>' +
        '<div class="board" id="board"></div>' +
      "</section>" +

      '<section class="d-lower" data-reveal data-delay="140">' +
        '<div class="glass glass-pad" id="collideCard"></div>' +
        '<div class="glass glass-pad"><div class="row between"><span class="eyebrow">Project list</span>' +
          '<span class="chip tiny">' + p.length + "</span></div>" +
          '<div class="ptable" id="ptable"></div></div>' +
      "</section>" +

      '<section class="glass glass-pad" data-reveal data-delay="150" id="leadCard">' +
        '<div class="row between wrap" style="gap:10px;margin-bottom:4px">' +
          '<div><span class="eyebrow">Leaderboard</span>' +
          '<h2 style="font-size:clamp(18px,2.1vw,24px);margin-top:7px">Where you stand</h2>' +
          '<p class="tiny muted" style="margin-top:5px" id="leadRule">Ranked by XP, then delivered projects, then net margin.</p></div>' +
          '<span class="chip tiny" id="leadTotal">—</span>' +
        "</div>" +
        '<div id="leadBoard"></div>' +
      "</section>" +

      '<section class="d-lower" data-reveal data-delay="180">' +
        '<div class="glass glass-pad"><div class="row between" style="margin-bottom:12px">' +
          '<span class="eyebrow">Suggested next moves</span><span class="chip tiny mint">agent</span></div>' +
          '<div class="sugg" id="sugg"></div></div>' +
        '<div class="glass glass-pad"><div class="row between" style="margin-bottom:12px">' +
          '<span class="eyebrow">XP ledger</span><span class="chip tiny">from the server</span></div>' +
          '<div class="ledger" id="ledger"></div></div>' +
      "</section>";

    BR.iconTokens(host);
    BR.initReveal();
    renderReport();
    renderLoad();
    startLive();
    const lt = BR.$("#liveToggle");
    if (lt) lt.addEventListener("click", function () {
      STATE.live = !STATE.live;
      this.classList.toggle("off", !STATE.live);
      this.setAttribute("aria-pressed", String(STATE.live));
      BR.toast(STATE.live ? "Live numbers on" : "Live numbers paused", STATE.live ? "bolt" : "pause");
    });
    const pr = BR.$("#printReport");
    if (pr) pr.addEventListener("click", () => window.print());
    renderBoard();
    renderReminders();
    renderLeaderboard();
    renderCollisions();
    renderTable();
    renderSuggestions(delivered);
    renderLedger(delivered);

    BR.$("#sortBtn").addEventListener("click", function () {
      STATE.sort = STATE.sort === "deadline" ? "difficulty" : "deadline";
      BR.$("#sortChip").textContent = STATE.sort === "deadline" ? "sorted by deadline" : "sorted by difficulty";
      renderBoard();
      renderTable();
    });
  }

  /* ---------- daily report ---------- */
  function renderReport() {
    const host = BR.$("#reportBody"); if (!host) return;
    const r = STATE.report;
    if (!r) {
      host.innerHTML = '<p class="tiny muted">Report will appear once your board loads.</p>';
      return;
    }
    const row = (l) =>
      '<div class="rp-line t-' + l.tone + '"><span class="rp-tag">' + BR.esc(l.label) + "</span><p>" + BR.esc(l.text) + "</p></div>";
    host.innerHTML =
      '<div class="rp-grid">' +
        '<div class="rp-main">' +
          '<p class="rp-headline">' + BR.esc(r.headline) + "</p>" +
          r.lines.map(row).join("") +
          '<div class="rp-advice">' +
            '<span class="eyebrow">Do this, in order</span>' +
            r.advice.map((x, i) => '<a class="rp-adv" href="' + x.href + '"><i>' + (i + 1) + "</i><span>" + BR.esc(x.text) + "</span>" + BR.icon("arrow") + "</a>").join("") +
          "</div>" +
        "</div>" +
        '<aside class="rp-side">' +
          '<div class="rp-block"><span class="eyebrow">Next 7 days</span><div class="loadchart" id="loadChart"></div></div>' +
          '<div class="rp-block"><span class="eyebrow">Focus</span>' +
            (r.focus.length
              ? r.focus.map((f) => '<a class="rp-focus" href="dashboard.html" data-open="' + f.id + '"><b>' + BR.esc(f.title) + "</b><em>" + BR.esc(f.client || "no client") + " · " + (f.due || "no date") + "</em></a>").join("")
              : '<p class="tiny muted">Nothing due — good day to prospect.</p>') +
          "</div>" +
          '<div class="rp-block"><span class="eyebrow">Money</span><div class="rp-money">' +
            "<div><b>" + BR.money(r.money.realised) + "</b><span>delivered</span></div>" +
            "<div><b>" + BR.money(r.money.pipeline) + "</b><span>in pipeline</span></div>" +
            "<div><b>" + r.money.margin + "%</b><span>margin</span></div>" +
          "</div></div>" +
        "</aside>" +
      "</div>";
    BR.iconTokens(host);
    renderLoad();
    host.querySelectorAll("[data-open]").forEach((el) => el.addEventListener("click", function (e) {
      e.preventDefault();
      const p = STATE.projects.find((x) => x.id === this.dataset.open);
      if (p) openProject(p);
    }));
  }

  /* ---------- 7-day load chart (pure CSS bars, no library) ---------- */
  function renderLoad() {
    const host = BR.$("#loadChart"); if (!host) return;
    const a = STATE.a; if (!a) return;
    const peak = Math.max(a.peak, a.capacity, 1);
    host.innerHTML =
      '<div class="lc-bars">' +
        a.load.map((d) => {
          const total = d.hours + d.overdueCarry;
          const pct = Math.max(3, Math.round((total / peak) * 100));
          const hot = total > a.capacity;
          return '<div class="lc-col' + (hot ? " hot" : "") + (total ? "" : " empty") + '" title="' + d.label + ": " + total + "h · " + d.count + ' brief(s)">' +
            '<span class="lc-val">' + (total || "") + "</span>" +
            '<span class="lc-bar" style="height:' + pct + '%"></span>' +
            '<span class="lc-day">' + d.label + "</span>" +
          "</div>";
        }).join("") +
      "</div>" +
      '<p class="tiny muted" style="margin-top:8px">Pace ' + a.capacity + "h/day · peak " + a.peak + "h · amber = over pace</p>";
  }

  /* ---------------- demo data, said out loud ----------------
     A brand-new account gets four sample projects so the board is not an empty
     grid. They are tagged "sample", this strip explains where they came from,
     and one button removes them (DELETE /api/projects/samples). Real rows are
     never touched. */
  function renderSampleNotice() {
    const host = BR.$("#sampleNotice");
    if (!host) return;
    const n = (STATE.projects || []).filter(function (p) { return p.sample; }).length;
    if (!n) { host.innerHTML = ""; return; }
    host.innerHTML =
      '<div class="glass glass-pad sample-note">' +
      '<div class="row between wrap" style="gap:10px">' +
      '<div><b style="font-size:13px">' + n + ' sample project' + (n > 1 ? "s" : "") + ' on this board</b>' +
      '<p class="tiny muted" style="margin-top:4px;max-width:60ch">Added automatically so a new account is not an empty grid. ' +
      'They are marked <b>sample</b> everywhere, they are not yours, and they do not count as real work. ' +
      'Run your own brief in the Studio and they are replaced the moment you do.</p></div>' +
      '<button class="btn btn-sm btn-ghost" id="clearSamples">' + BR.icon("x") + ' Remove samples</button>' +
      "</div></div>";
    const btn = BR.$("#clearSamples");
    if (btn) btn.addEventListener("click", async function () {
      btn.disabled = true; btn.textContent = "Removing…";
      try {
        const out = await BR.api.del("/projects/samples");
        STATE.projects = STATE.projects.filter(function (p) { return !p.sample; });
        BR.toast("Removed " + (out.removed || 0) + " sample project(s)");
        location.reload();
      } catch (e) {
        btn.disabled = false; btn.textContent = "Remove samples";
        BR.toast(e.message);
      }
    });
  }

  /* ---------- reminders strip: what the server says is close ---------- */
  function renderReminders() {
    const host = BR.$("#remindStrip"); if (!host) return;
    const out = STATE.reminders;
    if (!out) { host.innerHTML = ""; return; }
    const rows = out.reminders || [];
    const ch = out.channels || {};
    const chText = ch.email && ch.whatsapp ? "in-app + email + WhatsApp"
      : ch.email ? "in-app + email"
      : ch.whatsapp ? "in-app + WhatsApp"
      : "in-app only";
    if (!rows.length) {
      host.innerHTML = '<div class="glass glass-pad remind-empty"><span class="chip tiny mint">' + BR.icon("bell") + "Clear</span>" +
        '<p class="tiny muted">No deadline inside the reminder window (overdue · tomorrow · next 3 days · no date). Channels: ' + chText + ".</p></div>";
      return;
    }
    host.innerHTML =
      '<div class="glass glass-pad remind-card">' +
        '<div class="row between wrap" style="gap:10px;margin-bottom:10px">' +
          '<div><span class="eyebrow">Reminders · ' + rows.length + ' open</span>' +
          '<h2 style="font-size:clamp(17px,2vw,22px);margin-top:6px">Deadlines that need you</h2></div>' +
          '<div class="row" style="gap:8px"><span class="chip tiny">' + chText + '</span>' +
          '<button class="btn btn-sm btn-ghost" id="remindSeen">Mark all seen</button></div>' +
        "</div>" +
        '<div class="bell-list">' + rows.slice(0, 6).map(function (r) {
          return '<div class="bell-row">' +
            '<span class="bell-ic">' + BR.icon(r.kind === "scope" ? "flag" : "clock") + "</span>" +
            '<div class="bell-tx"><b>' + BR.esc(r.project ? r.project.title : "Project") + "</b>" +
            "<span>" + BR.esc(r.body) + "</span></div>" +
            '<button class="btn btn-sm btn-ghost" data-open-project="' + (r.project ? r.project.id : "") + '">Open</button></div>';
        }).join("") + "</div>" +
      "</div>";
    const seen = BR.$("#remindSeen");
    if (seen) seen.addEventListener("click", async function () {
      await BR.api.post("/reminders/seen", {});
      STATE.reminders.unread = 0;
      const c = document.getElementById("bellCount"); if (c) c.hidden = true;
      renderReminders();
      BR.toast("Reminders marked seen", "check");
    });
    host.querySelectorAll("[data-open-project]").forEach(function (b) {
      b.addEventListener("click", function () {
        const p = STATE.projects.find((x) => x.id === b.dataset.openProject);
        if (p) openProject(p);
      });
    });
  }

  /* ---------- leaderboard: every number comes from /api/leaderboard ---------- */
  function renderLeaderboard() {
    const host = BR.$("#leadBoard"); if (!host) return;
    const lb = STATE.leaderboard;
    if (!lb) { host.innerHTML = '<p class="tiny muted">Leaderboard unavailable right now.</p>'; return; }
    const total = BR.$("#leadTotal");
    if (total) total.textContent = lb.total_members + " ranked" + (lb.total_members === 1 ? "" : "")
      + (lb.demo_rows ? " (" + lb.demo_rows + " demo)" : "")
      + (lb.unranked_members ? " · " + lb.unranked_members + " not ranked yet" : "");
    const rule = BR.$("#leadRule");
    if (rule && lb.rule) rule.textContent = lb.rule;
    const rows = lb.leaderboard || [];
    if (!rows.length) {
      host.innerHTML = '<p class="tiny muted">Nobody is ranked yet — the board fills itself the moment an account saves real work, earns XP or posts in the community. '
        + (lb.unranked_members ? lb.unranked_members + " account(s) exist but have nothing of their own yet." : "No accounts yet.") + '</p>';
      return;
    }
    host.innerHTML =
      '<div class="lead-tbl">' +
        '<div class="lead-head"><span>#</span><span>member</span><span>XP</span><span>projects</span><span>delivered</span><span>net ₹</span></div>' +
        rows.map(function (r) {
          return '<div class="lead-row' + (r.is_me ? " me" : "") + '">' +
            '<span class="lead-rank">' + r.rank + "</span>" +
            '<span class="lead-me"><b>' + BR.esc(r.name) + "</b>" +
              (r.demo ? ' <span class="chip tiny" title="Demo account created with this install — sample content only, not a real member">demo</span>' : "") +
              '<em class="tiny muted">' + BR.esc(r.craft || "freelancer") + (r.streak ? " · " + r.streak + "d streak" : "") + "</em></span>" +
            '<span class="num">' + Number(r.xp || 0).toLocaleString("en-IN") + "</span>" +
            '<span class="num">' + (r.projects == null ? "—" : r.projects) + "</span>" +
            '<span class="num">' + (r.delivered == null ? "—" : r.delivered) + "</span>" +
            '<span class="num">' + (r.net == null ? "—" : BR.money(r.net)) + "</span>" +
          "</div>";
        }).join("") +
      "</div>" +
      (function () {
        const y = lb.you;
        if (!y) return "";
        const xp = Number(y.xp || 0).toLocaleString("en-IN");
        if (!y.ranked) {
          return '<p class="tiny muted" style="margin-top:10px">You are not ranked yet — no project of your own, no XP, no community post. '
            + 'Your first saved brief puts you on the board.</p>';
        }
        if (y.rank <= rows.length) return "";
        return '<p class="tiny muted" style="margin-top:10px">You are #' + y.rank + ' of ' + lb.total_members + " — " + xp + " XP.</p>";
      })();
  }

  function renderBoard() {
    renderSampleNotice();
    const board = BR.$("#board");
    if (!board) return;
    const tone = { overdue: "rose", today: "lemon", week: "mint", later: "", tbc: "" };
    board.innerHTML = SLOTS.map(function (s) {
      let items = STATE.projects.filter((p) => slotFor(p.due) === s.id);
      items = STATE.sort === "difficulty"
        ? items.slice().sort((a, b) => b.difficulty - a.difficulty)
        : items.slice().sort((a, b) => String(a.due || "9999").localeCompare(String(b.due || "9999")));
      return '<div class="bcol"><div class="bcol-h"><span>' + s.label + "</span><b>" + items.length + "</b></div>" +
        '<div class="bcol-hint tiny">' + s.hint + "</div>" +
        items.map(function (p) {
          const d = daysLeft(p.due);
          return '<article class="bcard" data-id="' + p.id + '">' +
            '<div class="bcard-top"><span class="dtag ' + tone[s.id] + '">' +
              (d === null ? "no date" : d < 0 ? Math.abs(d) + "d late" : d === 0 ? "today" : d + "d") + "</span>" +
              (p.sample ? '<span class="dmt tiny sample-tag" title="Demo project added so a new account is not empty">sample</span>' : "") +
              '<span class="dmt tiny">D' + p.difficulty + "</span></div>" +
            "<b>" + BR.esc(p.title) + "</b>" +
            '<span class="tiny muted">' + BR.esc(p.client || "—") + "</span>" +
            '<div class="bcard-bot"><span class="chip tiny">' + (p.hours || 0) + "h</span>" +
            '<span class="tiny muted">' + BR.money(p.fee) + "</span></div></article>";
        }).join("") +
        (items.length ? "" : '<div class="bempty">Nothing here</div>') + "</div>";
    }).join("");
    board.querySelectorAll(".bcard").forEach((c) =>
      c.addEventListener("click", () => {
        const p = STATE.projects.find((x) => x.id === c.dataset.id);
        if (p) openProject(p);
      })
    );
  }

  /* ---------- "divide the project": deliverables + money, from the audit ----------
     Nothing here is estimated. Rows come from the audit that was saved with the
     project; when a deliverable has no client price the cell says so instead of
     inventing one, and the footer counts them. */
  async function openSplit(p) {
    let back = BR.$("#splitSheet");
    if (back) back.remove();
    back = document.createElement("div");
    back.id = "splitSheet";
    back.className = "sheet-back";
    back.innerHTML = '<div class="sheet" style="width:min(620px,100%)">' +
      '<div class="ac-loading"><span class="spinner"></span><p class="tiny muted">Dividing “' + BR.esc(p.title) + '”…</p></div></div>';
    document.body.appendChild(back);
    back.addEventListener("click", (e) => { if (e.target === back) back.remove(); });

    let out;
    try { out = await BR.api.get("/projects/" + p.id + "/split"); }
    catch (e) { back.remove(); BR.toast(e.message); return; }

    const sp = out.split;
    const c = sp.counts, m = sp.money;
    const rows = sp.deliverables || [];
    back.querySelector(".sheet").innerHTML =
      '<div class="row between" style="margin-bottom:12px"><div>' +
        '<span class="eyebrow">Project, divided</span>' +
        '<h3 style="font-size:21px;margin-top:6px">' + BR.esc(p.title) + "</h3>" +
        '<p class="tiny muted" style="margin-top:4px">' + BR.esc(p.client || "—") + " · due " + BR.esc(p.due || "TBC") + " · " + BR.esc(p.stage) + "</p></div>" +
        '<button class="btn btn-sm btn-icon btn-ghost" data-x>' + BR.icon("x") + "</button></div>" +

      '<div class="split-counts">' +
        '<div><b>' + c.deliverables + '</b><span>deliverables</span></div>' +
        '<div><b>' + c.confirmed + '</b><span>confirmed</span></div>' +
        '<div><b>' + c.unclear + '</b><span>unclear</span></div>' +
        '<div><b>' + c.missing + '</b><span>missing</span></div>' +
        '<div><b>' + c.questions + '</b><span>questions</span></div>' +
      "</div>" +

      (rows.length
        ? '<div class="split-tbl">' +
            '<div class="split-head"><span>deliverable</span><span>client price</span><span>source quote</span></div>' +
            rows.map(function (d) {
              return '<div class="split-row">' +
                "<span><b>" + BR.esc(d.name) + "</b></span>" +
                '<span class="num">' + (d.client_price === null || d.client_price === undefined
                  ? '<em class="tiny">not quoted</em>' : BR.money(d.client_price)) + "</span>" +
                '<span class="tiny muted">' + (d.exact_quote ? "“" + BR.esc(d.exact_quote) + "”" : "—") + "</span></div>";
            }).join("") + "</div>"
        : '<p class="tiny muted" style="margin-top:12px">' + BR.esc(sp.note || "No deliverables saved on this project.") + "</p>") +

      '<div class="split-money">' +
        '<div><span class="eyebrow">quoted on lines</span><b class="num">' + (c.priced ? BR.money(m.confirmed_quote_total) : "—") + "</b></div>" +
        '<div><span class="eyebrow">project fee</span><b class="num">' + BR.money(m.project_fee) + "</b></div>" +
        '<div><span class="eyebrow">direct cost</span><b class="num">' + BR.money(m.project_cost) + "</b></div>" +
        '<div><span class="eyebrow">net margin</span><b class="num mint">' + BR.money(m.net_margin) + (m.margin_percent !== null ? " · " + m.margin_percent + "%" : "") + "</b></div>" +
      "</div>" +
      (c.unpriced ? '<p class="tiny" style="margin-top:10px;color:var(--warn)">' + c.unpriced + " deliverable(s) have no client price — they are counted, not estimated.</p>" : "") +
      '<div class="row wrap" style="gap:8px;margin-top:14px">' +
        '<button class="btn btn-sm" data-edit>' + BR.icon("edit") + " Edit numbers</button>" +
        '<a class="btn btn-sm btn-ghost" href="studio.html">' + BR.icon("wand") + " Re-run brief</a>" +
      "</div>";

    back.querySelector("[data-x]").addEventListener("click", () => back.remove());
    back.querySelector("[data-edit]").addEventListener("click", function () { back.remove(); openProject(p); });
  }

  function renderCollisions() {
    const el = BR.$("#collideCard");
    const collisions = STATE.summary.collisions || [];
    const dated = STATE.projects.filter((p) => p.due).slice().sort((a, b) => a.due.localeCompare(b.due));
    el.innerHTML =
      '<div class="row between"><span class="eyebrow">Schedule collisions</span>' +
      '<span class="chip tiny ' + (collisions.length ? "rose" : "mint") + '">' + collisions.length + " flagged</span></div>" +
      (collisions.length
        ? '<div class="coll-list">' + collisions.map((c) =>
            '<div class="coll"><span class="coll-ic">' + BR.icon("bolt") + "</span><div><b>" +
            BR.esc(c.a) + " → " + BR.esc(c.b) + "</b><span>Only " + c.gap + " day" + (c.gap === 1 ? "" : "s") +
            " between deadlines. Re-negotiate one before you commit.</span></div></div>").join("") + "</div>"
        : '<p class="tiny muted" style="margin-top:12px">No two deadlines land within 2 days of each other. Your calendar is honest.</p>') +
      '<div class="hr" style="margin:16px 0"></div><span class="eyebrow">Load next 7 days</span><div class="load">' +
      [0, 1, 2, 3, 4, 5, 6].map(function (i) {
        const d = new Date(); d.setDate(d.getDate() + i);
        const key = d.toISOString().slice(0, 10);
        const hrs = dated.filter((p) => p.due === key).reduce((s, p) => s + (p.hours || 0), 0);
        return '<div class="load-col"><div class="load-bar" style="height:' + Math.max(6, Math.min(100, (hrs / 30) * 100)) + '%"><span>' + (hrs || "") + "</span></div>" +
          '<span class="tiny muted">' + d.toLocaleDateString("en-GB", { weekday: "narrow" }) + "</span></div>";
      }).join("") + "</div>";
  }

  function renderTable() {
    const host = BR.$("#ptable");
    const list = STATE.projects.slice().sort((a, b) =>
      STATE.sort === "difficulty" ? b.difficulty - a.difficulty : String(a.due || "9999").localeCompare(String(b.due || "9999")));
    host.innerHTML =
      '<div class="pt-row pthead"><span>Project</span><span>Stage</span><span>Due</span><span>Margin</span></div>' +
      list.map(function (p) {
        const net = (p.fee || 0) - (p.cost || 0);
        const pct = p.fee ? Math.round((net / p.fee) * 100) : 0;
        return '<div class="pt-row" data-id="' + p.id + '">' +
          '<span class="pt-name"><b>' + BR.esc(p.title) + '</b><em class="tiny muted">' + BR.esc(p.client || "—") + "</em></span>" +
          '<span><span class="chip tiny">' + BR.esc(p.stage) + "</span></span>" +
          '<span class="tiny mono">' + BR.esc(p.due || "TBC") + "</span>" +
          '<span class="tiny ' + (pct > 60 ? "mint" : "warnc") + '">' + pct + "% · " + BR.money(net) + "</span></div>";
      }).join("");
    host.querySelectorAll("[data-id]").forEach((r) =>
      r.addEventListener("click", () => {
        const p = STATE.projects.find((x) => x.id === r.dataset.id);
        if (p) openProject(p);
      })
    );
  }

  function renderSuggestions(delivered) {
    const soon = STATE.projects.filter((p) => { const d = daysLeft(p.due); return d !== null && d <= 3; })
      .sort((a, b) => String(a.due).localeCompare(String(b.due)));
    const unpriced = STATE.projects.filter((p) => !p.fee).length;
    const items = [
      soon[0] && { icon: "flag", t: "Send the brief for " + (soon[0].client || soon[0].title) + " today",
        s: "Due in " + daysLeft(soon[0].due) + " day(s). Confirm scope before you start.", href: "studio.html", cta: "Open brief" },
      unpriced > 0 && { icon: "wallet", t: unpriced + " project(s) have no fee attached",
        s: "The margin bar can't protect work it can't price.", href: "studio.html", cta: "Price it" },
      { icon: "shield", t: "Ask for the revision limit on every open brief",
        s: "Unbounded revisions are the top cause of unpaid overtime.", href: "studio.html", cta: "Fix scope" },
      { icon: "users", t: "Someone in Community solved this exact scope",
        s: "“Client wants Salesforce but simpler, in 2 weeks” — read it before you quote.", href: "community.html", cta: "Read thread" },
    ].filter(Boolean);
    BR.$("#sugg").innerHTML = items.map((i) =>
      '<a class="sugg-row" href="' + i.href + '"><span class="tile-icon">' + BR.icon(i.icon) + "</span>" +
      "<div><b>" + BR.esc(i.t) + "</b><span>" + BR.esc(i.s) + "</span></div>" +
      '<span class="tiny">' + BR.esc(i.cta) + " " + BR.icon("arrow") + "</span></a>").join("");
  }

  function renderLedger(delivered) {
    const rows = [];
    STATE.projects.slice().sort((a, b) => b.created_at - a.created_at).slice(0, 4).forEach((p) =>
      rows.push({ t: (p.brief ? "Brief drafted · " : "Project added · ") + p.title, xp: "+" + (p.brief ? 120 : 0), when: new Date(p.created_at * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) }));
    delivered.forEach((p) => rows.push({ t: "Delivered · " + p.title, xp: "+" + (p.xp || 120), when: "delivered", done: true }));
    rows.push({ t: "Current level · LV " + BR.levelProgress(STATE.user.xp).lv, xp: STATE.user.xp + " total", when: "lifetime" });
    BR.$("#ledger").innerHTML = rows.slice(0, 6).map((r) =>
      '<div class="led-row"><span class="led-dot ' + (r.done ? "on" : "") + '"></span>' +
      "<div><b>" + BR.esc(r.t) + "</b><span>" + BR.esc(r.when) + "</span></div>" +
      '<span class="led-xp">' + BR.esc(r.xp) + "</span></div>").join("");
  }

  /* ---------------- project sheet ---------------- */
  function openProject(p) {
    let back = BR.$("#projSheet");
    if (back) back.remove();
    const d = daysLeft(p.due);
    const net = (p.fee || 0) - (p.cost || 0);
    const isDelivered = p.stage === "Delivered";
    back = document.createElement("div");
    back.id = "projSheet";
    back.className = "sheet-back";
    back.innerHTML =
      '<div class="sheet" style="width:min(600px,100%)">' +
        '<div class="row between" style="margin-bottom:14px"><span class="chip tiny">' + BR.esc(p.stage) + "</span>" +
        '<button class="btn btn-sm btn-icon btn-ghost" data-x>' + BR.icon("x") + "</button></div>" +
        '<h3 style="font-size:24px">' + BR.esc(p.title) + "</h3>" +
        '<p style="margin-top:6px">' + BR.esc(p.client || "—") + " · due " + BR.esc(p.due || "TBC") +
          (d !== null ? ' · <b style="color:var(--ink)">' + (d < 0 ? Math.abs(d) + " days late" : d + " days left") + "</b>" : "") + "</p>" +
        '<div class="pj-grid">' +
          '<div><span class="eyebrow">Difficulty</span><b>D' + p.difficulty + "</b></div>" +
          '<div><span class="eyebrow">Hours</span><b>' + (p.hours || 0) + "h</b></div>" +
          '<div><span class="eyebrow">Quoted</span><b>' + BR.money(p.fee) + "</b></div>" +
          '<div><span class="eyebrow">Net margin</span><b>' + BR.money(net) + "</b></div>" +
        "</div>" +
        '<div class="row" style="gap:8px;margin-top:12px">' +
          '<button class="btn btn-sm" id="divideBtn">' + BR.icon("layers") + " Divide this project</button>" +
        "</div>" +
        '<div class="pj-xp">' + (isDelivered
          ? '<span class="chip mint">' + BR.icon("check") + "Delivered — XP already awarded</span>"
          : '<span class="chip lemon">' + BR.icon("trophy") + "Completing this grants +" + (p.xp || 120) + " XP</span>") + "</div>" +
        '<div class="stack" style="gap:10px;margin-top:16px">' +
          '<div class="row" style="gap:9px">' +
            '<label class="rate" style="flex:1"><span>fee ₹</span><input type="number" id="edFee" value="' + (p.fee || 0) + '"></label>' +
            '<label class="rate" style="flex:1"><span>cost ₹</span><input type="number" id="edCost" value="' + (p.cost || 0) + '"></label>' +
            '<label class="rate" style="flex:1"><span>hours</span><input type="number" id="edHours" value="' + (p.hours || 0) + '"></label>' +
          "</div>" +
          '<div class="row wrap" style="gap:9px">' +
            '<button class="btn btn-sm" id="saveEdits">' + BR.icon("check") + " Save edits</button>" +
            (isDelivered ? "" : '<button class="btn btn-primary" id="markDone">' + BR.icon("trophy") + " Mark delivered</button>") +
            '<a class="btn btn-sm" href="studio.html">' + BR.icon("wand") + " New brief</a>" +
            '<a class="btn btn-sm" href="community.html">' + BR.icon("users") + " Ask community</a>" +
            '<button class="btn btn-sm btn-ghost" id="delProj" style="margin-left:auto;color:#ffb8ae">Delete</button>' +
          "</div>" +
        "</div>" +
      "</div>";
    document.body.appendChild(back);
   
    const divide = back.querySelector("#divideBtn");
    if (divide) divide.addEventListener("click", function () { back.remove(); openSplit(p); }); requestAnimationFrame(() => back.classList.add("on"));

    const close = () => { back.classList.remove("on"); setTimeout(() => back.remove(), 320); };
    back.addEventListener("click", (e) => { if (e.target === back || e.target.closest("[data-x]")) close(); });

    BR.$("#saveEdits").addEventListener("click", async () => {
      try {
        await BR.api.patch("/projects/" + p.id, {
          fee: Number(BR.$("#edFee").value) || 0,
          cost: Number(BR.$("#edCost").value) || 0,
          hours: Number(BR.$("#edHours").value) || 0,
        });
        BR.toast("Project updated", "check");
        close();
        await load(); render();
      } catch (e) { BR.toast(e.message, "x"); }
    });

    const done = BR.$("#markDone");
    if (done)
      done.addEventListener("click", async () => {
        done.disabled = true;
        done.textContent = "Saving…";
        try {
          const out = await BR.api.patch("/projects/" + p.id, { stage: "Delivered" });
          BR.user = out.user;
          BR.toast("Delivered! +" + (p.xp || 120) + " XP", "trophy");
          close();
          await load(); render();
        } catch (e) { BR.toast(e.message, "x"); done.disabled = false; }
      });

    BR.$("#delProj").addEventListener("click", async () => {
      try {
        await BR.api.del("/projects/" + p.id);
        BR.toast("Project removed", "x");
        close();
        await load(); render();
      } catch (e) { BR.toast(e.message, "x"); }
    });
  }
})();
