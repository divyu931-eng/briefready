/* ============================================================
   BRIEFREADY — community.js
   ============================================================ */
(function () {
  "use strict";
  const BR = window.BR;
  if (!BR) return;

  let ROOMS = [];
  let THREADS = [];
  let SEEDED = 0;   /* how many rows are the labelled starter threads */
  let PRESENCE = { members: 0, threads: 0, replies: 0, demo_members: 0, mode: "live" };
  let LEADERBOARD = null;   /* from /api/leaderboard — never typed in here */

  let filter = "all";
  let sort = "hot";

  BR.initCommunity = async function () {
    const host = BR.$("#comm");
    if (!host) return;

    host.innerHTML = '<div class="ac-loading"><span class="spinner"></span><p class="tiny muted">Loading the rooms…</p></div>';
    try {
      const out = await BR.api.get("/community/threads");
      ROOMS = out.rooms || [];
      THREADS = out.threads || [];
      SEEDED = THREADS.filter(function (t) { return t.sample; }).length;
      if (out.presence) PRESENCE = out.presence;
      /* the same board the dashboard shows, in the room where it belongs */
      LEADERBOARD = await BR.api.get("/leaderboard?limit=10").catch(function () { return null; });
    } catch (e) {
      host.innerHTML = '<div class="glass glass-pad"><h3>Community unavailable</h3><p style="margin-top:8px">' + BR.esc(e.message) + '</p></div>';
      return;
    }

    host.innerHTML =
      '<section class="c-head" data-reveal>' +
      '<div><span class="eyebrow">The room</span>' +
      '<h1 style="font-size:clamp(30px,4.4vw,54px);margin-top:10px">Freelancers who<br>compare notes.</h1>' +
      '<p class="lede" style="margin-top:14px">Red-flag clients, real rate benchmarks, and the exact scripts that ended the argument. Sorted by craft, not by volume.</p></div>' +
      '<div class="c-head-card glass glass-pad">' +
      '<div class="row between"><span class="eyebrow">On this server</span><span class="chip tiny ' + (PRESENCE.members ? "mint" : "") + '"><span class="dot"></span>' + PRESENCE.members + " account" + (PRESENCE.members === 1 ? "" : "s") + " · " + PRESENCE.replies + " repl" + (PRESENCE.replies === 1 ? "y" : "ies") + "</span></div>" +
      '<div class="c-stats">' +
      '<div><b>' + THREADS.length + '</b><span>threads on the board</span></div>' +
      '<div><b>' + (THREADS.length - SEEDED) + '</b><span>from members</span></div>' +
      '<div><b>' + ROOMS.length + '</b><span>rooms</span></div>' +
      "</div>" +
      '<p class="tiny muted" style="margin-top:10px">Every count here is a row in this server\'s database. ' +
      'Starter threads are written by the BriefReady team and tagged <b>starter</b>; nobody else is invented' +
      (PRESENCE.demo_members ? ', and the single <b>demo</b> account used to show the board is labelled too' : '') + '.</p>' +
      "</div></section>" +

      /* rooms */
      '<section class="rooms" data-reveal data-delay="60" id="rooms"></section>' +

      /* ---- leaderboard, same numbers as the dashboard ---- */
      '<section class="glass glass-pad" data-reveal data-delay="70" id="commLead">' +
      '<div class="row between wrap" style="gap:10px;margin-bottom:6px">' +
      '<div><span class="eyebrow">Leaderboard</span>' +
      '<h2 style="font-size:clamp(19px,2.3vw,26px);margin-top:6px">Who is doing the work</h2>' +
      '<p class="tiny muted" style="margin-top:4px" id="commLeadRule">—</p></div>' +
      '<span class="chip tiny" id="commLeadTotal">—</span></div>' +
      '<div id="commLeadBoard"><p class="tiny muted">Reading the board…</p></div></section>' +

      /* ---- share your own experience: a real composer, on the page ---- */
      '<section class="glass glass-pad c-share" data-reveal data-delay="80" id="shareExp">' +
      '<div class="row between wrap" style="gap:10px">' +
      '<div><span class="eyebrow">Your story</span>' +
      '<h2 style="font-size:clamp(19px,2.3vw,26px);margin-top:6px">Share your experience</h2>' +
      '<p class="tiny muted" style="margin-top:4px">A client line that cost you money, a script that saved the project, a rate you finally held. Post it — other freelancers learn from it. <b>+15 XP</b></p></div>' +
      '<span class="chip tiny mint" id="shareWho">sign in to post</span></div>' +
      '<div class="c-share-form">' +
      '<div class="row wrap" style="gap:10px">' +
      '<div class="field" style="flex:0 0 190px;margin:0"><label>Room</label><select class="input" id="shRoom">' +
      ROOMS.map(function (r) { return '<option value="' + r.id + '">' + r.name + "</option>"; }).join("") + "</select></div>" +
      '<div class="field" style="flex:1 1 240px;margin:0"><label>Headline</label>' +
      '<input class="input" id="shTitle" maxlength="120" placeholder="Client said “just a small change” — it was 3 days of work"></div>' +
      '<div class="field" style="flex:0 0 170px;margin:0"><label>How did it end?</label><select class="input" id="shTag">' +
      '<option value="win">We sorted it (win)</option><option value="reflag">Red flag</option>' +
      '<option value="question">Still stuck</option></select></div>' +
      "</div>" +
      '<div class="field" style="margin-top:10px"><label>What happened?</label>' +
      '<textarea class="input" id="shBody" rows="4" maxlength="2000" placeholder="Paste the client\'s exact words, what you did, and what it cost. No names, no client details."></textarea>' +
      '<div class="row between" style="margin-top:8px"><span class="tiny muted"><span id="shCount">0</span> / 2000</span>' +
      '<button class="btn btn-primary" id="shPost">' + BR.icon("users") + ' Post my experience</button></div></div>' +
      "</div></section>" +

      '<section class="c-main">' +
      '<div class="c-feed" data-reveal data-delay="100">' +
      '<div class="row between wrap" style="margin-bottom:12px;gap:10px">' +
      '<div><span class="eyebrow">Threads</span><h2 style="font-size:clamp(20px,2.4vw,28px);margin-top:6px" id="feedTitle">Everything</h2></div>' +
      '<div class="row" style="gap:7px"><button class="chip" id="sortHot">Hot</button><button class="chip" id="sortNew">New</button>' +
      '<button class="chip" id="newThread">' + BR.icon("plus") + " Start a thread</button></div></div>" +
      '<div class="threads" id="threads"></div>' +
      "</div>" +

      '<aside class="c-side">' +
      '<div class="glass glass-pad">' +
      '<div class="row between"><span class="eyebrow">Win wall</span><span class="chip tiny lemon">this week</span></div>' +
      '<div class="wins">' +
      (THREADS.filter(function (t) { return t.votes > 0; }).length
        ? THREADS.filter(function (t) { return t.votes > 0; }).sort(function (a, b) { return b.votes - a.votes; }).slice(0, 3)
        : THREADS.slice(0, 3)
      ).map(function (t) {
        return '<a class="win" href="#" data-open="' + t.id + '"><span class="avatar">' + BR.esc(BR.initials(t.author)) + "</span>" +
          "<div><b>" + BR.esc(t.author) + " · " + (t.votes ? t.votes + " upvote" + (t.votes === 1 ? "" : "s") : "unvoted") + "</b><span>" + BR.esc(t.title.slice(0, 62)) + "…</span></div>" +
          '<span class="win-xp">' + (Number(t.replyCount != null ? t.replyCount : t.replies) || 0) + "💬</span></a>";
      }).join("") +
      "</div></div>" +

      '<div class="glass glass-pad">' +
      '<div class="row between"><span class="eyebrow">Rate benchmark</span><span class="chip tiny" id="rateChip">—</span></div>' +
      '<div class="bench" id="rateBench"><p class="tiny muted">Reading priced briefs…</p></div>' +
      '<p class="tiny muted" style="margin-top:12px" id="rateNote">This panel is computed from priced briefs saved on this server. No market figure is invented.</p></div>' +

      '<div class="glass glass-pad c-cta">' +
      '<span class="eyebrow">Ask privately</span>' +
      '<h3 style="font-size:18px;margin-top:8px">Not ready to post publicly?</h3>' +
      '<p class="tiny" style="margin-top:6px">The 24/7 agent answers scope, pricing and deadline questions without a single reply from a stranger.</p>' +
      '<a class="btn btn-primary btn-sm" style="margin-top:12px;width:100%" href="agent.html">' + BR.icon("chat") + " Open the agent</a>" +
      "</div>" +
      "</aside>" +
      "</section>";

    BR.iconTokens(host);
    BR.initReveal();
    renderRooms();
    renderThreads();
    renderLeaderboard();
    loadRates();

    BR.$("#sortHot").addEventListener("click", () => { sort = "hot"; BR.$("#sortHot").classList.add("on"); BR.$("#sortNew").classList.remove("on"); renderThreads(); });
    BR.$("#sortNew").addEventListener("click", () => { sort = "new"; BR.$("#sortNew").classList.add("on"); BR.$("#sortHot").classList.remove("on"); renderThreads(); });
    BR.$("#sortHot").classList.add("on");
    BR.$("#newThread").addEventListener("click", newThread);
    bindShare();
  };

  function bindShare() {
    const who = BR.$("#shareWho"), body = BR.$("#shBody"), count = BR.$("#shCount");
    if (!body) return;
    who.textContent = BR.user ? (BR.user.name || "signed in") : "sign in to post";
    body.addEventListener("input", function () { count.textContent = body.value.length; });
    BR.$("#shPost").addEventListener("click", async function () {
      const title = BR.$("#shTitle").value.trim();
      const text = body.value.trim();
      const room = BR.$("#shRoom").value;
      const tag = BR.$("#shTag").value;
      if (title.length < 6) return BR.toast("Give it a clear headline (6+ characters)", "x");
      if (text.length < 12) return BR.toast("Add a little detail so people can learn from it", "x");
      if (!BR.user) {
        BR.toast("Sign in to post your experience", "shield");
        setTimeout(() => (location.href = "auth.html?next=community.html"), 800);
        return;
      }
      this.disabled = true;
      try {
        const out = await BR.api.post("/community/threads", { room, tag, title, body: text });
        BR.user = out.user || BR.user;
        BR.toast("Posted · +" + (out.awarded || 15) + " XP", "users");
        BR.$("#shTitle").value = "";
        body.value = "";
        if (count) count.textContent = "0";
        filter = "all";
        const fresh = await BR.api.get("/community/threads");
        THREADS = fresh.threads || [];
        renderRooms();
        renderThreads();
        const t = BR.$("#threads");
        if (t) t.scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (e) {
        BR.toast(e.message, "x");
      } finally {
        this.disabled = false;
      }
    });
  }

  function renderRooms() {
    BR.$("#rooms").innerHTML = ROOMS.map(function (r) {
      return '<button class="room ' + (filter === r.id ? "on" : "") + '" data-room="' + r.id + '">' +
        '<span class="tile-icon">' + BR.icon(r.icon) + "</span>" +
        "<b>" + r.name + "</b>" +
        '<span class="tiny muted">' + (r.threads || 0) + " thread" + ((r.threads || 0) === 1 ? "" : "s") + " · " + (r.posters || 0) + " poster" + ((r.posters || 0) === 1 ? "" : "s") + "</span>" +
        "</button>";
    }).join("") + '<button class="room ' + (filter === "all" ? "on" : "") + '" data-room="all"><span class="tile-icon">' + BR.icon("grid") + "</span><b>Everything</b><span class=\"tiny muted\">All threads</span></button>";

    BR.$$("#rooms .room").forEach(function (b) {
      b.addEventListener("click", async function () {
        filter = b.dataset.room;
        BR.$$("#rooms .room").forEach((x) => x.classList.toggle("on", x === b));
        BR.$("#feedTitle").textContent = filter === "all" ? "Everything" : (ROOMS.find((r) => r.id === filter) || {}).name;
        try {
          const out = await BR.api.get("/community/threads?room=" + encodeURIComponent(filter));
          THREADS = out.threads || [];
        } catch (e) { BR.toast(e.message, "x"); }
        renderThreads();
      });
    });
    BR.$$("[data-open]").forEach((el) => el.addEventListener("click", function (e) {
      e.preventDefault();
      const t = THREADS.find((x) => x.id === el.dataset.open);
      if (t) openThread(t);
    }));
  }

  function ago(ts) {
    const s = Math.max(1, Math.floor(Date.now() / 1000 - (ts || 0)));
    if (s < 60) return s + "s";
    if (s < 3600) return Math.floor(s / 60) + "m";
    if (s < 86400) return Math.floor(s / 3600) + "h";
    return Math.floor(s / 86400) + "d";
  }

  /* ---------- leaderboard: every cell from /api/leaderboard ---------- */
  function renderLeaderboard() {
    const host = BR.$("#commLeadBoard"); if (!host) return;
    const lb = LEADERBOARD;
    if (!lb) { host.innerHTML = '<p class="tiny muted">Leaderboard unavailable right now.</p>'; return; }
    const total = BR.$("#commLeadTotal");
    if (total) total.textContent = lb.total_members + " ranked" + (lb.unranked_members ? " · " + lb.unranked_members + " not ranked yet" : "");
    const rule = BR.$("#commLeadRule"); if (rule && lb.rule) rule.textContent = lb.rule;
    const rows = lb.leaderboard || [];
    if (!rows.length) {
      host.innerHTML = '<p class="tiny muted">Nobody is ranked yet — the board fills itself the moment an account saves real work, earns XP or posts here.</p>';
      return;
    }
    host.innerHTML = '<div class="lead-tbl">' +
      '<div class="lead-head"><span>#</span><span>member</span><span>XP</span><span>projects</span><span>delivered</span><span>net ₹</span></div>' +
      rows.map(function (r) {
        return '<div class="lead-row' + (r.is_me ? " me" : "") + '">' +
          '<span class="lead-rank">' + r.rank + "</span>" +
          '<span class="lead-me"><b>' + BR.esc(r.name) + "</b>" +
            (r.demo ? ' <span class="chip tiny" title="Demo account created with this install — sample content only">demo</span>' : "") +
            '<em class="tiny muted">' + BR.esc(r.craft || "freelancer") + (r.streak ? " · " + r.streak + "d streak" : "") + "</em></span>" +
          '<span class="num">' + Number(r.xp || 0).toLocaleString("en-IN") + "</span>" +
          '<span class="num">' + (r.projects == null ? "—" : r.projects) + "</span>" +
          '<span class="num">' + (r.delivered == null ? "—" : r.delivered) + "</span>" +
          '<span class="num">' + (r.net == null ? "—" : BR.money(r.net)) + "</span>" +
        "</div>";
      }).join("") + "</div>" +
      (function () {
        const y = lb.you;
        if (!y) return '<p class="tiny muted" style="margin-top:10px">Sign in to see your own place on this board.</p>';
        if (!y.ranked) return '<p class="tiny muted" style="margin-top:10px">You are not ranked yet — no project of your own, no XP, no post. Your first saved brief puts you on the board.</p>';
        if (y.rank <= rows.length) return "";
        return '<p class="tiny muted" style="margin-top:10px">You are #' + y.rank + " of " + lb.total_members + " — " + Number(y.xp || 0).toLocaleString("en-IN") + " XP.</p>";
      })();
  }

  async function loadRates() {
    const host = BR.$("#rateBench"); if (!host) return;
    let r = null;
    try { r = await BR.api.get("/community/rates"); } catch (e) { r = null; }
    const chip = BR.$("#rateChip"), note = BR.$("#rateNote");
    if (!r || !r.samples) {
      host.innerHTML = '<p class="tiny muted">' + BR.esc((r && r.source) || "Rate benchmark unavailable right now.") + "</p>";
      if (chip) chip.textContent = "0 briefs";
      return;
    }
    if (chip) chip.textContent = r.samples + " brief" + (r.samples === 1 ? "" : "s");
    if (note) note.textContent = r.source;
    const rows = [
      ["Lowest fee", BR.money(r.min), r.max ? Math.round((r.min / r.max) * 100) : 100],
      ["Median fee", BR.money(r.median), r.max ? Math.round((r.median / r.max) * 100) : 100],
      ["Highest fee", BR.money(r.max), 100],
    ];
    host.innerHTML = rows.map(function (b) {
      return '<div class="bench-row"><div class="row between"><span>' + b[0] + "</span><b>" + b[1] + "</b></div>" +
        '<div class="bar"><i style="width:' + b[2] + '%"></i></div></div>';
    }).join("");
  }

  function renderThreads() {
    let list = THREADS.filter((t) => filter === "all" || t.room === filter);
    if (sort === "new") list = list.slice().reverse();
    else list = list.slice().sort((a, b) => b.votes - a.votes);
    BR.$("#threads").innerHTML = list
      .map(function (t) {
        return '<article class="thread glass" data-id="' + t.id + '">' +
          '<div class="th-vote"><b>' + t.votes + "</b><span>▲</span></div>" +
          '<div class="th-main">' +
          '<div class="row wrap" style="gap:6px"><span class="chip tiny">' + BR.esc((ROOMS.find((r) => r.id === t.room) || {}).name || t.room) + "</span>" +
          (t.sample ? '<span class="chip tiny" title="Written by the BriefReady team as a starting reference, not by a member">starter</span>' : "") +
          '<span class="chip tiny lemon">' + t.tag + "</span>" +
          /* "hot" is derived from real votes, never a flag typed into a row */
          (Number(t.votes) >= 10 ? '<span class="chip tiny rose">' + BR.icon("fire") + "hot</span>" : "") + "</div>" +
          "<h3>" + BR.esc(t.title) + "</h3>" +
          '<p class="th-body">' + BR.esc(t.body) + "</p>" +
          '<div class="row wrap between" style="gap:8px;margin-top:10px">' +
          '<span class="tiny muted">' + BR.esc(t.author) + " · " + BR.esc(t.craft) + " · " + ago(t.created_at) + "</span>" +
          '<span class="row" style="gap:10px"><span class="tiny muted"><b style="color:#a6e6c8">' + (t.answer ? 1 : 0) + "</b> solved</span>" +
          '<span class="tiny muted">' + (Number(t.replyCount != null ? t.replyCount : t.replies) || 0) + " repl" + ((Number(t.replyCount != null ? t.replyCount : t.replies) || 0) === 1 ? "y" : "ies") + "</span></span></div>" +
          "</div></article>";
      })
      .join("");
    BR.$$("#threads .thread").forEach((el) =>
      el.addEventListener("click", function () {
        openThread(THREADS.find((t) => t.id === el.dataset.id));
      })
    );
  }

  function openThread(t) {
    let back = BR.$("#thSheet");
    if (back) back.remove();
    back = document.createElement("div");
    back.id = "thSheet";
    back.className = "sheet-back";
    back.innerHTML =
      '<div class="sheet" style="width:min(660px,100%)">' +
      '<div class="row between" style="margin-bottom:12px"><div class="row" style="gap:6px">' +
      '<span class="chip tiny">' + BR.esc(ROOMS.find((r) => r.id === t.room).name) + "</span><span class=\"chip tiny lemon\">" + t.tag + "</span></div>" +
      '<button class="btn btn-sm btn-icon btn-ghost" data-x>' + BR.icon("x") + "</button></div>" +
      '<h3 style="font-size:23px">' + BR.esc(t.title) + "</h3>" +
      '<p style="margin-top:10px">' + BR.esc(t.body) + "</p>" +
      '<div class="row between" style="margin:16px 0 10px"><span class="eyebrow">Top answer</span>' +
      '<span class="chip tiny mint">' + BR.icon("check") + "accepted</span></div>" +
      '<div class="top-answer"><div class="row" style="gap:9px;margin-bottom:8px">' +
      '<span class="avatar">' + BR.esc(t.answerAuthor || t.author.split(" ").map((x) => x[0]).join("")) + "</span>" +
      '<div><b style="font-size:12.5px">' + BR.esc(t.author) + '</b><span class="tiny muted" style="display:block">' + BR.esc(t.craft) + "</span></div></div>" +
      "<p>" + BR.esc(t.answer) + "</p></div>" +
      '<div class="row wrap" style="gap:9px;margin-top:18px">' +
      '<button class="btn btn-primary" id="useAnswer">' + BR.icon("copy") + " Copy answer</button>" +
      '<button class="btn" id="voteBtn">▲ Upvote (' + t.votes + ")</button>" +
      '<a class="btn" href="agent.html">' + BR.icon("chat") + " Ask the agent</a>" +
      '<span class="spacer"></span><span class="tiny muted">' + (t.replies || 0) + " replies</span></div>" +
      '<div class="field" style="margin-top:14px"><label>Add a reply</label>' +
      '<textarea class="input" id="replyBox" placeholder="Share what worked — the exact wording helps most." style="min-height:80px"></textarea>' +
      '<button class="btn btn-sm btn-primary" id="sendReply" style="margin-top:8px;align-self:flex-start">Post reply (+10 XP)</button></div>' +
      "</div>";
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("on"));
    back.addEventListener("click", (e) => {
      if (e.target === back || e.target.closest("[data-x]")) {
        back.classList.remove("on");
        setTimeout(() => back.remove(), 320);
      }
    });
    BR.$("#useAnswer").addEventListener("click", function () {
      navigator.clipboard && navigator.clipboard.writeText(t.answer || "").catch(() => {});
      BR.toast("Answer copied to clipboard", "copy");
    });
    BR.$("#voteBtn").addEventListener("click", async function () {
      try {
        const out = await BR.api.post("/community/threads/" + t.id + "/vote");
        t.votes = out.votes;
        this.textContent = "▲ Upvote (" + out.votes + ")";
        BR.toast("Upvoted", "arrowUp");
      } catch (e) { BR.toast(e.message, "x"); }
    });
    BR.$("#sendReply").addEventListener("click", async function () {
      const val = BR.$("#replyBox").value.trim();
      if (val.length < 2) return BR.toast("Write a reply first", "x");
      if (!BR.user) { BR.toast("Sign in to reply", "shield"); setTimeout(() => location.href = "auth.html?next=community.html", 800); return; }
      this.disabled = true;
      try {
        await BR.api.post("/community/threads/" + t.id + "/replies", { body: val });
        BR.toast("Reply posted · +10 XP", "users");
        back.classList.remove("on");
        setTimeout(() => back.remove(), 300);
        const out = await BR.api.get("/community/threads?room=" + encodeURIComponent(filter));
        THREADS = out.threads || [];
        renderThreads();
        renderRooms();
      } catch (e) { BR.toast(e.message, "x"); this.disabled = false; }
    });
  }

  function newThread() {
    BR.openComposer();
  }

  BR.openComposer = function () {
    let back = BR.$("#composer");
    if (back) back.remove();
    back = document.createElement("div");
    back.id = "composer";
    back.className = "sheet-back";
    back.innerHTML =
      '<div class="sheet" style="width:min(560px,100%)">' +
      '<div class="row between" style="margin-bottom:14px"><div><span class="eyebrow">New thread</span>' +
      '<h3 style="font-size:22px;margin-top:6px">Post to the community</h3></div>' +
      '<button class="btn btn-sm btn-icon btn-ghost" data-x>' + BR.icon("x") + "</button></div>" +
      '<div class="stack" style="gap:12px">' +
      '<div class="field"><label>Room</label><select class="input" id="nRoom">' +
      ROOMS.map((r) => '<option value="' + r.id + '">' + r.name + "</option>").join("") + "</select></div>" +
      '<div class="field"><label>Title</label><input class="input" id="nTitle" placeholder="Client wants Salesforce “but simpler” in 2 weeks"></div>' +
      '<div class="field"><label>What happened?</label><textarea class="input" id="nBody" placeholder="Paste the client message — no names, no screenshots with personal info."></textarea></div>' +
      '<button class="btn btn-primary btn-lg" id="nPost" style="width:100%">Post thread (+15 XP) ' + BR.icon("arrow") + "</button>" +
      '<p class="tiny muted">Be specific, be kind. Red-flag threads need the client\'s own wording to be useful.</p>' +
      "</div></div>";
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("on"));
    back.addEventListener("click", (e) => {
      if (e.target === back || e.target.closest("[data-x]")) {
        back.classList.remove("on");
        setTimeout(() => back.remove(), 320);
      }
    });
    BR.$("#nPost").addEventListener("click", async function () {
      const title = BR.$("#nTitle").value.trim();
      const body = BR.$("#nBody").value.trim();
      const room = BR.$("#nRoom").value;
      if (title.length < 6) return BR.toast("Give the thread a clear title", "x");
      if (body.length < 12) return BR.toast("Add a little detail so people can help", "x");
      if (!BR.user) { BR.toast("Sign in to post", "shield"); setTimeout(() => location.href = "auth.html?next=community.html", 800); return; }
      this.disabled = true;
      try {
        const out = await BR.api.post("/community/threads", { room, title, body });
        BR.user = out.user;
        BR.toast("Thread posted · +" + (out.awarded || 15) + " XP", "users");
        filter = "all";
        const fresh = await BR.api.get("/community/threads");
        THREADS = fresh.threads || [];
        renderRooms();
        renderThreads();
        back.classList.remove("on");
        setTimeout(() => back.remove(), 320);
      } catch (e) {
        BR.toast(e.message, "x");
        this.disabled = false;
      }
    });
  };
})();
