/* ============================================================
   BRIEFREADY — server/lib/github_watch.js

   "Connect your GitHub, and any repo you connect keeps importing itself."

   Two ways an import can happen without anyone clicking:
     1. the scheduler (every GITHUB_WATCH_MINUTES, default 15) asks GitHub
        for the head commit of each watched repo;
     2. a GitHub webhook (push / release / create) calls
        /api/github/webhook, which lands here immediately.

   Both go through the same syncWatch(). The rule is the same as everywhere
   else in this product: we only ever write down what GitHub can prove. A
   repo can show what exists, never what the client wants next — so every
   auto-imported brief keeps "To be confirmed" in the scope fields.
   ============================================================ */
(function () {
  "use strict";

  let db = null;
  let P = null;
  let started = false;
  let timer = null;
  const log = (...a) => console.log("[gh-watch]", ...a);

  const MINUTES = () => Math.max(3, Number(process.env.GITHUB_WATCH_MINUTES || 15));

  function init(deps) {
    db = deps.db;
    P = deps.pipeline;
  }

  function token() {
    return (process.env.GITHUB_TOKEN || "").trim();
  }

  function headers() {
    const h = { Accept: "application/vnd.github+json", "User-Agent": "BriefReady" };
    if (token()) h.Authorization = "Bearer " + token();
    return h;
  }

  async function gh(path) {
    const r = await fetch("https://api.github.com" + path, { headers: headers() });
    if (r.status === 404) return { error: "not found" };
    if (r.status === 403 || r.status === 429) {
      return { error: "GitHub rate limit — add GITHUB_TOKEN to .env to lift it", rate: true };
    }
    if (!r.ok) return { error: "GitHub responded " + r.status };
    return { json: await r.json() };
  }

  /* head commit of the watched branch, plus the checks a brief needs */
  async function head(repo, branch) {
    const b = branch || (await gh("/repos/" + repo))?.json?.default_branch || "main";
    const c = await gh("/repos/" + repo + "/commits?sha=" + encodeURIComponent(b) + "&per_page=1");
    if (c.error) return { error: c.error };
    const top = (c.json || [])[0];
    if (!top) return { error: "no commits on " + b };
    return {
      sha: top.sha,
      short: String(top.sha).slice(0, 7),
      message: (top.commit && top.commit.message || "").split("\n")[0],
      author: (top.commit && top.commit.author && top.commit.author.name) || "unknown",
      at: (top.commit && top.commit.author && top.commit.author.date) || null,
      branch: b,
    };
  }

  /* Turn one repo state into one draft project on the board.
     Nothing is invented: every row carries the GitHub evidence it came from. */
  function briefFromRepo(userId, repo, h, facts) {
    const title = repo.split("/")[1] + " · " + h.short;
    const files = facts && facts.counts ? facts.counts.files : null;
    return db.insertProject({
      user_id: userId,
      title,
      client: repo.split("/")[0],
      brief:
        "Auto-imported from " + repo + "@" + h.branch + "\n" +
        "Commit " + h.short + " — " + h.message + "\n" +
        "Author: " + h.author + " · " + (h.at ? String(h.at).slice(0, 16).replace("T", " ") : "date unknown") + "\n" +
        (files != null ? "Repo currently holds " + files + " files.\n" : "") +
        "\nScope for this round: To be confirmed.\n" +
        "Deadline: To be confirmed.\nBudget: To be confirmed.\n" +
        "A repository shows what exists, not what the client wants changed next.",
      scope: [
        { text: "Commit " + h.short + " pushed: " + h.message, quote: repo + "@" + h.sha.slice(0, 7), kind: "github" },
      ],
      unclear: [],
      questions: [
        "This import came from commit " + h.short + " — is this the change you want quoted?",
        "Which files in the repo are in scope for this round?",
        "What is the deadline for this change?",
      ],
      due: null,
      state: "Draft",
      source: "github",
      repo,
      repo_sha: h.sha,
    });
  }

  /* Sync one watch. Returns { status, project?, reason? }. */
  async function syncWatch(w) {
    const h = await head(w.repo, w.branch);
    if (h.error) {
      db.updateWatch(w.id, { last_checked: db.now() });
      return { status: "error", reason: h.error };
    }
    const same = w.last_seen_sha === h.sha;
    db.updateWatch(w.id, { last_seen_sha: h.sha, last_checked: db.now(), branch: h.branch });
    if (same) return { status: "no-change", sha: h.short };

    let facts = null;
    try {
      const r = await P.readRepo("https://github.com/" + w.repo);
      if (r && r.facts) facts = r.facts;
    } catch (e) { /* facts are a bonus, the commit is the proof */ }

    const project = briefFromRepo(w.user_id, w.repo, h, facts);
    db.updateWatch(w.id, { imports: Number(w.imports || 0) + 1 });
    log(w.repo + " → new brief from " + h.short + " (" + project.id + ")");
    return { status: "imported", project, sha: h.short };
  }

  /* Check every auto watch. Safe to call any time; it is cheap when nothing moved. */
  async function tick() {
    const watches = (db.listWatches() || []).filter((w) => Number(w.auto) !== 0);
    if (!watches.length) return { checked: 0, imported: 0 };
    let imported = 0;
    const results = [];
    for (const w of watches) {
      try {
        const r = await syncWatch(w);
        if (r.status === "imported") imported++;
        results.push({ repo: w.repo, ...r, project: undefined });
      } catch (e) {
        results.push({ repo: w.repo, status: "error", reason: e.message });
      }
    }
    if (imported) log("tick: " + imported + " new brief(s) from " + watches.length + " watched repo(s)");
    return { checked: watches.length, imported, results };
  }

  function start() {
    if (started) return;
    started = true;
    const ms = MINUTES() * 60 * 1000;
    timer = setInterval(() => { tick().catch((e) => log("tick failed:", e.message)); }, ms);
    if (timer.unref) timer.unref();
    log("auto-import every " + MINUTES() + " min" + (token() ? " · token configured" : " · no token (60 req/hr limit)"));
    setTimeout(() => { tick().catch(() => {}); }, 4000);   // one catch-up pass after boot
  }

  function stop() { if (timer) clearInterval(timer); started = false; }

  /* Webhook payload → the watch it belongs to. No signature check when no
     secret is set (local use); with GITHUB_WEBHOOK_SECRET set it is required. */
  function watchForRepo(repo) {
    return (db.listWatches() || []).find((w) => String(w.repo).toLowerCase() === String(repo).toLowerCase());
  }

  async function onWebhook(event, payload) {
    const full = (payload && payload.repository && payload.repository.full_name) || (payload && payload.repo) || "";
    if (!full) return { status: "ignored", reason: "no repository in payload" };
    const w = watchForRepo(full);
    if (!w) return { status: "ignored", reason: "repo " + full + " is not connected" };
    if (["ping"].indexOf(event) >= 0) return { status: "pong", repo: full };
    const r = await syncWatch(w);
    return { ...r, event, repo: full };
  }

  module.exports = { init, start, stop, tick, syncWatch, onWebhook, head, MINUTES };
})();
