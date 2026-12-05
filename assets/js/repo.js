/* ============================================================
   BRIEFREADY — repo.js
   "Import your GitHub repository" — real GitHub facts in,
   honest scope out. Nothing here is demo data.
   ============================================================ */
(function () {
  "use strict";
  const BR = (window.BR = window.BR || {});
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const fmt = (n) => {
    n = Number(n || 0);
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    return String(n);
  };

  function skeleton() {
    return '<div class="gh-empty"><span class="gh-empty-ic">' + BR.icon("bolt") + "</span>" +
      "<b>Reading the repository…</b><span class=\"tiny muted\">Fetching metadata, language split, the full file tree and the last 30 commits.</span></div>";
  }

  function render(d) {
    const f = d.facts || {};
    const c = f.counts || {};
    const stack = (f.stack || []).slice(0, 4);
    const risks = (f.risk || []).slice(0, 4);
    const hours = (d.brief && d.brief.hours) || 0;

    return '<div class="gh-repo">' +
      '<div class="gh-repo-h"><span class="gh-ic">' + BR.icon("gh") + "</span>" +
        "<b>" + esc(f.full) + "</b>" +
        '<span class="gh-stars"><span>★ ' + fmt(f.stars) + "</span><span>⑂ " + fmt(f.forks) + "</span><span>" + esc(f.license) + "</span></span></div>" +
      '<p class="gh-desc">' + esc(f.description || "No description on the repository.") + "</p>" +
      '<div class="gh-grid">' +
        cell(fmt(c.files), "files") +
        cell(fmt(c.codeFiles), "code") +
        cell(fmt(c.pages), "pages") +
        cell(fmt(c.components), "components") +
      "</div>" +
      '<div class="gh-grid">' +
        cell(fmt(c.tests), "tests") +
        cell(fmt(c.apiRoutes), "api routes") +
        cell(fmt(f.commitCount), "recent commits") +
        cell(fmt(f.loc), "lines") +
      "</div>" +
      (stack.length ? '<div class="gh-bars">' + stack.map((s) =>
        '<div class="gh-bar"><span>' + esc(s.name) + '</span><i><em data-w="' + s.pct + '"></em></i><span>' + s.pct + "%</span></div>"
      ).join("") + "</div>" : "") +
      (risks.length ? '<div class="gh-risk">' + risks.map((r) => "<span>" + esc(r.text) + "</span>").join("") + "</div>" : "") +
      '<div class="gh-hours"><b>' + hours + "h</b><span>estimated work · " + (f.revisions ? f.revisions[0] : 2) + " revision round(s) · " + esc(String((f.lastCommit && f.lastCommit.at || "").slice(0, 10))) + " last commit</span></div>" +
      '<div class="gh-repo-cta">' +
        '<a class="btn btn-sm btn-primary" href="studio.html?repo=' + encodeURIComponent(f.full) + '">Build brief from repo ' + BR.icon("arrow") + "</a>" +
        '<a class="btn btn-sm" href="' + esc(f.url) + '" target="_blank" rel="noopener">Open on GitHub</a>' +
      "</div></div>";
  }

  const cell = (v, l) => '<div class="gh-cell"><b>' + v + "</b><span>" + l + "</span></div>";

  /* pure API call — works on any page that loads this file */
  BR.fetchRepo = async function (url) {
    const val = String(url || "").trim();
    if (!val) throw new Error("Paste a repository, e.g. github.com/owner/repo");
    const auth = !!BR.user;
    const res = await fetch("/api/github/import", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, auth ? { Authorization: "Bearer " + BR.session.token() } : {}),
      body: JSON.stringify({ url: val }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Could not read that repository");
    window.__lastRepo = data;
    return data;
  };

  async function inspect(url) {
    const out0 = document.getElementById("ghOut");
    if (!out0) return BR.fetchRepo(url);
    const out = document.getElementById("ghOut");
    const status = document.getElementById("ghStatus");
    const btn = document.getElementById("ghGo");
    const val = String(url || "").trim();
    if (!val) {
      status.className = "gh-status tiny err";
      status.textContent = "Paste a repository, e.g. github.com/owner/repo";
      return;
    }
    status.className = "gh-status tiny";
    status.textContent = "Reading " + val + "…";
    btn.disabled = true;
    out.classList.add("busy");
    // passwordless trial: guests can inspect any public repo, saving needs an account
    try {
      const data = await BR.fetchRepo(val);
      out.innerHTML = render(data);
      requestAnimationFrame(() => {
        out.querySelectorAll(".gh-bar em").forEach((e) => { e.style.width = e.dataset.w + "%"; });
      });
      status.textContent = "Read from GitHub · " + new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    } catch (e) {
      const net = /fetch|network|Failed|Can't reach/i.test(e.message);
      out.innerHTML = '<div class="gh-empty"><span class="gh-empty-ic">' + BR.icon("x") + "</span><b>Couldn't read that repo</b><span class=\"tiny muted\">" +
        esc(net ? "No server here — this is the static preview. Run START-BRIEFREADY.bat (or `node briefready.js`) and the GitHub reader works for real." : e.message) +
        "</span></div>";
      status.className = "gh-status tiny err";
      status.textContent = net ? "Static preview — GitHub reading needs the local server" : e.message;
    } finally {
      btn.disabled = false;
      out.classList.remove("busy");
    }
  }
  BR.inspectRepo = inspect;

  /* ---------- connect once, auto-import forever ---------- */
  async function api(path, opts) {
    const r = await fetch(path, Object.assign({ headers: { "Content-Type": "application/json" }, credentials: "include" }, opts || {}));
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || ("HTTP " + r.status));
    return d;
  }

  function watchRow(w) {
    const when = w.last_checked ? new Date(w.last_checked * 1000).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "not checked yet";
    const sha = w.last_seen_sha ? String(w.last_seen_sha).slice(0, 7) : "—";
    return '<li class="gh-watch-row" data-id="' + w.id + '">' +
      '<span class="gh-watch-repo">' + BR.icon("gh") + '<b>' + esc(w.repo) + "</b></span>" +
      '<span class="gh-watch-meta">' + esc(w.branch || "main") + " · " + sha + " · " + (w.imports || 0) + " import" + ((w.imports || 0) === 1 ? "" : "s") + " · " + esc(when) + "</span>" +
      '<button class="chip tiny" data-gh-off="' + w.id + '">Disconnect</button>' +
      "</li>";
  }

  async function paintWatches() {
    const host = document.getElementById("ghWatches");
    const note = document.getElementById("ghWatchNote");
    if (!host) return;
    try {
      const d = await api("/api/github/watches");
      if (d.needsAuth) {
        host.innerHTML = "";
        if (note) note.textContent = "Sign in (one click, email or WhatsApp OTP) and then connect this repo — the connection stays on your account and imports on its own.";
        return;
      }
      if (!d.watches.length) {
        host.innerHTML = "";
        if (note) note.textContent = "No repo connected yet. " + (d.token ? "A GitHub token is configured, so checks are reliable." : "Add GITHUB_TOKEN to .env to raise the GitHub rate limit.");
        host.dataset.empty = "1";
        return;
      }
      host.innerHTML = d.watches.map(watchRow).join("");
      if (note) note.textContent = "Auto-import every " + d.intervalMinutes + " min. Webhook: POST " + d.webhook + " (repo → Settings → Webhooks).";
      host.querySelectorAll("[data-gh-off]").forEach((b) =>
        b.addEventListener("click", async () => {
          b.disabled = true;
          try { await api("/api/github/watch/" + b.dataset.ghOff, { method: "DELETE" }); await paintWatches(); }
          catch (e) { b.disabled = false; b.textContent = "Sign in to disconnect"; }
        })
      );
    } catch (e) {
      host.innerHTML = "";
      if (note) note.textContent = "Sign in to connect a repo — the connection is saved to your account.";
    }
  }

  async function connect() {
    const input = document.getElementById("ghUrl");
    const note = document.getElementById("ghWatchNote");
    const url = (input && input.value || "").trim();
    if (!url) { if (note) note.textContent = "Paste a repository first."; return; }
    const b = document.getElementById("ghWatchBtn");
    if (b) { b.disabled = true; b.textContent = "Connecting…"; }
    try {
      const d = await api("/api/github/watch", { method: "POST", body: JSON.stringify({ url }) });
      if (note) note.textContent = d.already
        ? "Already connected — checks run every " + d.intervalMinutes + " min."
        : "Connected. Brief imported: " + (d.imported ? d.imported.title : "waiting for the first commit") + ". New commits land on your board automatically.";
      await paintWatches();
    } catch (e) {
      if (note) note.textContent = /401|sign in/i.test(e.message) ? "Sign in first — one click, then the repo stays connected." : e.message;
    } finally {
      if (b) { b.disabled = false; b.textContent = "Connect this repo"; }
    }
  }

  async function syncNow() {
    const note = document.getElementById("ghWatchNote");
    const b = document.getElementById("ghSyncBtn");
    if (b) { b.disabled = true; b.textContent = "Checking…"; }
    try {
      const d = await api("/api/github/sync", { method: "POST", body: "{}" });
      if (note) note.textContent = d.checked
        ? "Checked " + d.checked + " repo(s) — " + d.imported + " new brief(s) imported."
        : "No repo connected yet.";
      await paintWatches();
    } catch (e) {
      if (note) note.textContent = e.message;
    } finally {
      if (b) { b.disabled = false; b.textContent = "Check now"; }
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    const wbtn = document.getElementById("ghWatchBtn");
    const sbtn = document.getElementById("ghSyncBtn");
    if (wbtn) wbtn.addEventListener("click", connect);
    if (sbtn) sbtn.addEventListener("click", syncNow);
    if (document.getElementById("ghWatches")) paintWatches();

    const input = document.getElementById("ghUrl");
    const btn = document.getElementById("ghGo");
    if (!btn) return;
    btn.addEventListener("click", () => inspect(input.value));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") inspect(input.value); });
    document.querySelectorAll("[data-gh-try]").forEach((b) =>
      b.addEventListener("click", () => { input.value = b.dataset.ghTry; inspect(b.dataset.ghTry); })
    );
  });
})();
