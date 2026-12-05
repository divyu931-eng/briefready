/* ============================================================
   BRIEFREADY — shell.js
   Shared state, auth (email / mobile + OTP), environment switcher,
   navigation, motion, toasts.
   ============================================================ */
(function () {
  "use strict";

  const BR = (window.BR = window.BR || {});

  /* ---------------- storage ---------------- */
  const KEY = "briefready.v1";
  const defaults = {
    theme: { scene: "morning", brightness: 100 },
    user: null,
    onboarded: false,
  };
  BR.db = {
    read() {
      try {
        return Object.assign({}, defaults, JSON.parse(localStorage.getItem(KEY) || "{}"));
      } catch (e) {
        return JSON.parse(JSON.stringify(defaults));
      }
    },
    write(patch) {
      const cur = BR.db.read();
      const next = Object.assign({}, cur, patch);
      localStorage.setItem(KEY, JSON.stringify(next));
      return next;
    },
  };
  BR.state = BR.db.read();

  /* ---------------- tiny helpers ---------------- */
  BR.$ = (s, r = document) => r.querySelector(s);
  BR.$$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  BR.esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  BR.money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
  BR.uid = () => Math.random().toString(36).slice(2, 9);

  /* ---------------- icons ---------------- */
  const P = {
    spark: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z",
    sun: "M12 4v2M12 18v2M4 12H2M22 12h-2M6.3 6.3L4.9 4.9M19.1 19.1l-1.4-1.4M17.7 6.3l1.4-1.4M4.9 19.1l1.4-1.4M12 8a4 4 0 100 8 4 4 0 000-8z",
    check: "M4 12.5l5 5L20 6.5",
    arrow: "M5 12h14M13 6l6 6-6 6",
    arrowUp: "M12 19V5M6 11l6-6 6 6",
    mic: "M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3M8 21h8",
    chat: "M21 12a8 8 0 01-8 8H8l-5 3 1.6-5A8 8 0 1121 12z",
    layers: "M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17l9 5 9-5",
    grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
    users: "M17 20v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9.5 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM22 20v-2a4 4 0 00-3-3.9M16.5 3.1a4 4 0 010 7.8",
    doc: "M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5zM14 3v5h5",
    clock: "M12 7v5l3.5 2M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
    bolt: "M13 2L4 14h6l-1 8 9-12h-6l1-8z",
    shield: "M12 3l8 3v6c0 5-3.4 8.3-8 9-4.6-.7-8-4-8-9V6l8-3zM9 12l2 2 4-4",
    eye: "M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z",
    eyeoff: "M2 12s3.6-6.5 10-6.5c2 0 3.7.6 5.1 1.5M22 12s-3.6 6.5-10 6.5c-2 0-3.7-.6-5.1-1.5M3 3l18 18",
    key: "M15 7a4 4 0 10-3.5 5.9L9 16H6v3H3v-3l6.5-6.5A4 4 0 0115 7z",
    search: "M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-4.3-4.3",
    plus: "M12 5v14M5 12h14",
    x: "M6 6l12 12M18 6L6 18",
    chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
    chev: "M9 6l6 6-6 6",
    down: "M6 9l6 6 6-6",
    logout: "M15 17l5-5-5-5M20 12H9M12 3H6a2 2 0 00-2 2v14a2 2 0 002 2h6",
    trophy: "M8 4h8v5a4 4 0 01-8 0V4zM5 6H3v1a3 3 0 003 3M19 6h2v1a3 3 0 01-3 3M9 17h6M12 13v4M8 21h8",
    copy: "M9 9h10v10H9zM5 15V5h10",
    download: "M12 3v12M7 11l5 5 5-5M4 21h16",
    globe: "M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c2.5 2.4 4 5.6 4 9s-1.5 6.6-4 9c-2.5-2.4-4-5.6-4-9s1.5-6.6 4-9z",
    play: "M7 4l13 8-13 8V4z",
    pause: "M8 4h3v16H8zM14 4h3v16h-3z",
    send: "M4 12l16-8-6 16-3-6-7-2z",
    flag: "M5 21V4h14l-2 5 2 5H5",
    edit: "M4 20h4L20 8l-4-4L4 16v4z",
    file: "M13 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V9l-6-6zM13 3v6h6",
    wand: "M15 4V2M15 10V8M11 6H9M21 6h-2M17.5 3.5l-1.4 1.4M12.5 8.5l-1.4 1.4M3 21L14 10",
    target: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 17a5 5 0 100-10 5 5 0 000 10zM12 13a1 1 0 100-2 1 1 0 000 2z",
    wallet: "M3 8a2 2 0 012-2h14a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V8zM3 10h18M16 14h2",
    fire: "M12 22c4 0 6-2.7 6-6 0-4.3-4-6-4-10-3 1.5-4 4-4 6-1-1-2-2.2-2-4-2 2.2-2 5-2 8 0 3.3 2 6 6 6z",
    bell: "M18 8a6 6 0 10-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10.3 21a2 2 0 003.4 0",
    whatsapp: "M20 12a8 8 0 01-11.9 7L4 20l1-4.1A8 8 0 1120 12zM8.5 9.5c0 3 2.5 5.5 5.5 5.5",
    gh: "M9 19c-4 1.4-4-2.2-5.5-2.8M15 21v-3.4a3 3 0 00-.9-2.4c3-.3 5.4-1.5 5.4-6a4.7 4.7 0 00-1.3-3.3 4.3 4.3 0 00-.1-3.3s-1.1-.3-3.5 1.3a11 11 0 00-5.6 0C6.6 2.5 5.5 2.8 5.5 2.8a4.3 4.3 0 00-.1 3.3A4.7 4.7 0 004 9.4c0 4.5 2.4 5.7 5.4 6a3 3 0 00-.9 2.3V21",
    sparkles3: "M12 2l1.6 4.4L18 8l-4.4 1.6L12 14l-1.6-4.4L6 8l4.4-1.6L12 2zM19 14l.8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8L19 14zM5 14l.6 1.6L7 16l-1.4.4L5 18l-.6-1.6L3 16l1.4-.4L5 14z",
  };
  BR.icon = (n, cls) =>
    '<svg class="' + (cls || "") + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    (P[n] || P.spark) + '"/></svg>';

  /* ---------------- hero photo plane ----------------
     The hero photograph is painted with background-size:cover. Hotspots use
     % of the PHOTO, so the stage box must be the cover box, not the panel. */
  BR.fitHotspots = function () {
    const host = document.querySelector(".hotspots");
    const stage = document.querySelector(".hs-stage");
    if (!host || !stage) return;
    const W = host.clientWidth, H = host.clientHeight;
    if (!W || !H) return;
    const AR = 16 / 9;                       // morning.jpg is 1600×900
    let w, h;
    if (W / H > AR) { w = W; h = W / AR; } else { h = H; w = H * AR; }
    stage.style.width = w + "px";
    stage.style.height = h + "px";
    // the source photo is cropped by "cover"; we reproduce that same box so the
    // objects always sit on the pixels where they live in the photograph
    stage.classList.toggle("fit", w >= H * AR - 1 ? false : true);
  };

  /* ---------------- hotspot dock ----------------
     One card, outside the text column. Any hotspot (hover, focus, or tap on
     touch) fills it; leaving all of them returns it to the idle line. Nothing
     is absolutely positioned next to a dot, so no card can land on the h1. */
  BR.initHotspotDock = function () {
    const dock = document.getElementById("hsDock");
    if (!dock || dock.dataset.wired) return;
    dock.dataset.wired = "1";
    const map = {
      "hs-alexa": "alexa", "hs-screen": "screen", "hs-chai": "chai", "hs-plant": "plant",
    };
    const show = (key) => {
      if (!key) return;
      dock.querySelectorAll(".hs-tip").forEach((t) => {
        const on = t.getAttribute("data-for") === key;
        t.style.opacity = on ? "1" : "0";
        t.style.visibility = on ? "visible" : "hidden";
        t.style.position = on ? "relative" : "absolute";
        t.style.transform = on ? "translateY(0)" : "translateY(6px)";
      });
      dock.classList.add("has");
    };
    const clear = () => {
      dock.classList.remove("has");
      dock.querySelectorAll(".hs-tip").forEach((t) => {
        t.style.opacity = ""; t.style.visibility = ""; t.style.position = "";
      });
    };
    Object.keys(map).forEach((cls) => {
      document.querySelectorAll("." + cls).forEach((el) => {
        el.addEventListener("mouseenter", () => show(map[cls]));
        el.addEventListener("focus", () => show(map[cls]));
        el.addEventListener("touchstart", () => show(map[cls]), { passive: true });
        el.addEventListener("mouseleave", () => {
          // only clear when the pointer is not heading into another hotspot
          setTimeout(() => { if (!document.querySelector(".hs:hover, .hs:focus")) clear(); }, 120);
        });
        el.addEventListener("blur", () => setTimeout(() => { if (!document.querySelector(".hs:hover, .hs:focus")) clear(); }, 120));
      });
    });
    if (window.matchMedia("(hover:none)").matches) {
      // touch / narrow screens: say what is tappable, in the normal flow,
      // instead of opening a card over the headline
      dock.classList.add("dock-idle-only");
    } else {
      // idle until the pointer actually lands on an object: no auto-opened card
      clear();
    }
  };

  /* ---------------- deadline reminders ----------------
     The server owns the rules (overdue / tomorrow / within 3 days / no date)
     and writes one row per reminder, so this code cannot create duplicates or
     invent a deadline that is not on a project. What it does:
       · polls /api/reminders every 60s (and on tab focus)
       · shows the unread count on the bell
       · raises a one-time toast per NEW reminder id
       · shows the OS notification ONLY if the user already granted that
         permission — nothing is ever asked for or sent silently.
     Channels that are not configured (no email/SMS provider) are shown as
     "not configured" in the panel instead of pretending something was sent. */
  BR.initReminders = function () {
    const seen = new Set();
    let first = true;
    const countEl = () => document.getElementById("bellCount");

    const paint = (n) => {
      const el = countEl();
      if (!el) return;
      el.textContent = n > 99 ? "99+" : String(n);
      el.hidden = !n;
    };

    const notify = (r) => {
      if (seen.has(r.id)) return;
      seen.add(r.id);
      BR.toast(r.body, "bell");
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        try { new Notification("BriefReady · deadline", { body: r.body, tag: r.id }); } catch (e) {}
      }
    };

    const poll = async () => {
      try {
        const out = await BR.api.get("/reminders");
        const rows = out.reminders || [];
        paint(out.unread || 0);
        /* on the very first load only the unread ones announce themselves —
           opening the app should not fire ten toasts at once */
        rows.filter((r) => (first ? r.unread : true)).forEach(notify);
        first = false;
        window.__BR_REMINDERS__ = out;
      } catch (e) { /* offline: keep the last count, try again next tick */ }
    };

    const btn = document.getElementById("bellBtn");
    if (btn) btn.addEventListener("click", function () {
      /* open FIRST with whatever we already have, then refresh in the
         background: the panel must never depend on a network round-trip
         succeeding before it can appear */
      try {
        openBell(window.__BR_REMINDERS__ || { reminders: [], channels: {} });
      } catch (e) { console.error("[bell] open failed", e); }
      BR.api.get("/reminders").then(function (out) {
        window.__BR_REMINDERS__ = out;
        paint(out.unread || 0);
        if (document.getElementById("bellSheet")) {
          try { openBell(out); } catch (e) { console.error("[bell] refresh failed", e); }
        }
        if (out.unread) {
          BR.api.post("/reminders/seen", {}).then(function () { paint(0); });
          out.reminders.forEach(function (r) { r.unread = false; });
        }
      }).catch(function () { /* keep the panel we already opened */ });
    });

    poll();
    setInterval(poll, 60000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
  };

  function openBell(out) {
    let back = BR.$("#bellSheet");
    if (back) back.remove();
    const rows = out.reminders || [];
    const ch = out.channels || {};
    const chLine = [
      '<span class="chip tiny mint">in-app · on</span>',
      ch.email ? '<span class="chip tiny mint">email · configured</span>' : '<span class="chip tiny">email · not configured</span>',
      (ch.whatsapp ? '<span class="chip tiny mint">whatsapp · configured</span>' : '<span class="chip tiny">whatsapp · not configured</span>'),
    ].join("");
    back = document.createElement("div");
    back.id = "bellSheet";
    back.className = "sheet-back";
    back.innerHTML =
      '<div class="sheet" style="width:min(560px,100%)">' +
        '<div class="row between" style="margin-bottom:12px">' +
          '<div><span class="eyebrow">Deadline reminders</span>' +
          '<h3 style="font-size:20px;margin-top:6px">' + (rows.length ? rows.length + " open" : "Nothing pending") + "</h3></div>" +
          '<button class="btn btn-sm btn-icon btn-ghost" data-x>' + BR.icon("x") + "</button></div>" +
        '<div class="row wrap" style="gap:6px;margin-bottom:12px">' + chLine + "</div>" +
        (rows.length
          ? '<div class="bell-list">' + rows.map(function (r) {
              return '<div class="bell-row" data-ack="' + r.id + '">' +
                '<span class="bell-ic">' + BR.icon(r.kind === "payment" ? "wallet" : r.kind === "scope" ? "flag" : "clock") + "</span>" +
                '<div class="bell-tx"><b>' + BR.esc(r.project ? r.project.title : "Project") + "</b>" +
                "<span>" + BR.esc(r.body) + "</span>" +
                '<em class="tiny muted">' + (r.unread ? "new" : "seen") + (r.times > 1 ? " · raised " + r.times + "×" : "") + "</em></div>" +
                '<button class="btn btn-sm btn-ghost" title="Dismiss">' + BR.icon("check") + "</button></div>";
            }).join("") + "</div>"
          : '<p class="tiny muted">No deadlines inside the reminder window right now. Rules: overdue, due tomorrow, due within 3 days, or no date at all.</p>') +
        '<div class="row" style="gap:8px;margin-top:14px">' +
          '<a class="btn btn-sm" href="dashboard.html">' + BR.icon("chart") + " Open the board</a>" +
          (typeof Notification !== "undefined" && Notification.permission !== "granted"
            ? '<button class="btn btn-sm btn-ghost" id="askNotify">Enable OS notifications</button>'
            : "") +
        "</div>" +
      "</div>";
    document.body.appendChild(back);
    /* .sheet-back starts at opacity:0 — the "on" class is what actually shows
       it (that is how every other sheet on the site animates in) */
    requestAnimationFrame(() => back.classList.add("on"));
    const closeBell = () => { back.classList.remove("on"); setTimeout(() => back.remove(), 300); };
    back.querySelector("[data-x]").addEventListener("click", closeBell);
    back.addEventListener("click", (e) => { if (e.target === back) closeBell(); });
    const ask = back.querySelector("#askNotify");
    if (ask) ask.addEventListener("click", async () => {
      try { const p = await Notification.requestPermission(); BR.toast("Notifications " + p, "bell"); } catch (e) {}
      back.remove();
    });
    back.querySelectorAll("[data-ack]").forEach((row) => {
      row.querySelector("button").addEventListener("click", async () => {
        try {
          await BR.api.post("/reminders/" + row.dataset.ack + "/ack", {});
          row.remove();
          BR.toast("Reminder dismissed", "check");
        } catch (e) { BR.toast(e.message); }
      });
    });
  }

  /* ---------------- theme / environment ---------------- */
  const SCENES = {
    morning: { label: "Morning", note: "Soft sun through the window", pct: 78, icon: "sun" },
    afternoon: { label: "Afternoon", note: "Clean daylight", pct: 82, icon: "sun" },
    thunderstorm: { label: "Thunderstorm", note: "Rain on glass", pct: 36, icon: "whatsapp" },
    sunset: { label: "Sunset", note: "Low amber light", pct: 64, icon: "sun" },
    night: { label: "Night", note: "Lamp-lit focus", pct: 22, icon: "clock" },
  };
  BR.SCENES = SCENES;

  BR.applyTheme = function () {
    const t = (BR.state.theme = BR.state.theme || defaults.theme);
    const scene = SCENES[t.scene] ? t.scene : "morning";
    const layers = BR.$$(".bg-layer");
    layers.forEach((l) => {
      l.classList.toggle("on", l.dataset.scene === scene);
    });
    // home hero paints the photograph inside its own band
    BR.$$("[data-scene-img]").forEach((l) => {
      l.classList.toggle("on", l.dataset.sceneImg === scene);
    });
    document.documentElement.style.setProperty("--bright", (t.brightness || 100) / 100);
    document.body.dataset.scene = scene;
  };

  BR.setScene = function (scene, persist = true) {
    if (!SCENES[scene]) return;
    BR.state.theme = Object.assign({}, BR.state.theme, { scene });
    if (persist) BR.db.write({ theme: BR.state.theme });
    BR.applyTheme();
    /* prove which build is live — shown inside the menu, in the footer of every page */
    (function stampBuild() {
      const el = () => document.getElementById("npBuild");
      fetch("/api/version", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (!d) return; const n = el(); if (n) n.textContent = "build " + d.build; document.documentElement.dataset.build = d.build; })
        .catch(() => { const n = el(); if (n) n.textContent = "build unknown (server?)"; });
    })();

    BR.buildEnvSwitcher();
    const lbl = SCENES[scene].label;
    BR.toast("Environment set to " + lbl, "sun");
  };

  BR.setBrightness = function (v) {
    BR.state.theme = Object.assign({}, BR.state.theme, { brightness: Number(v) });
    BR.db.write({ theme: BR.state.theme });
    document.documentElement.style.setProperty("--bright", Number(v) / 100);
    const lvl = BR.$("#brightLevel");
    const lbl = BR.$("#brightLbl");
    if (lvl) lvl.style.height = Math.max(6, (Number(v) / 140) * 100) + "%";
    if (lbl) lbl.innerHTML = "Bright<br>" + v + "%";
  };

  BR.buildEnvSwitcher = function () {
    const host = BR.$("#envSwitcher");
    if (!host) return;
    const cur = (BR.state.theme && BR.state.theme.scene) || "morning";
    const b = (BR.state.theme && BR.state.theme.brightness) || 100;
    const bg = (s) => "assets/env/" + s + "-sm.jpg";
    host.innerHTML =
      '<div class="env" id="env">' +
      '<button class="env-trigger" id="envTrigger" aria-label="Change environment" title="Change environment / brightness">' +
      '<span class="glow"></span>' + BR.icon("sun") + "</button>" +
      '<div class="env-panel" role="dialog" aria-label="Studio lighting">' +
      '<div class="env-head"><h4>Studio lighting</h4><span class="tiny muted">Background · ' +
      (SCENES[cur] ? SCENES[cur].label : "Morning") +
      "</span></div>" +
      '<div class="env-grid">' +
      '<button class="scene big ' + (cur === "morning" ? "on" : "") + '" data-scene="morning" style="background-image:url(' + bg("morning") + ')">' +
      (cur === "morning" ? '<span class="check">' + BR.icon("check") + "</span>" : '<span class="pct">78<sup>%</sup></span>') +
      '<span><span class="st">Morning</span><br><span class="ss">Soft sun through the window</span></span></button>' +
      '<button class="scene ' + (cur === "thunderstorm" ? "on" : "") + '" data-scene="thunderstorm" style="background-image:url(' + bg("thunderstorm") + ')">' +
      '<span class="pct">36<sup>%</sup></span><span class="st">Thunderstorm</span><span class="ss">Rain on glass</span></button>' +
      '<button class="scene ' + (cur === "afternoon" ? "on" : "") + '" data-scene="afternoon" style="background-image:url(' + bg("afternoon") + ')">' +
      '<span class="pct">82<sup>%</sup></span><span class="st">Afternoon</span><span class="ss">Clean daylight</span></button>' +
      '<button class="scene ' + (cur === "sunset" ? "on" : "") + '" data-scene="sunset" style="background-image:url(' + bg("sunset") + ')">' +
      '<span class="pct">64<sup>%</sup></span><span class="st">Sunset</span><span class="ss">Low amber light</span></button>' +
      '<button class="scene ' + (cur === "night" ? "on" : "") + '" data-scene="night" style="background-image:url(' + bg("night") + ')">' +
      '<span class="pct">22<sup>%</sup></span><span class="st">Night</span><span class="ss">Lamp-lit focus</span></button>' +
      '<div class="bright">' +
      '<div class="level" id="brightLevel" style="height:' + Math.max(8, (b / 140) * 100) + '%"></div>' +
      '<input type="range" min="35" max="135" value="' + b + '" id="brightRange" aria-label="Brightness">' +
      '<span class="sun">' + BR.icon("sun") + "</span>" +
      '<span class="lbl" id="brightLbl">Bright<br>' + b + "%</span>" +
      "</div>" +
      "</div>" +
      '<div class="env-foot"><span>Tap a scene to retheme the whole app</span><span class="mono">ESC to close</span></div>' +
      "</div></div>";

    const root = BR.$("#env", host);
    const trig = BR.$("#envTrigger", host);
    trig.addEventListener("click", (e) => {
      e.stopPropagation();
      root.classList.toggle("open");
    });
    BR.$$(".scene", host).forEach((b2) =>
      b2.addEventListener("click", (e) => {
        e.stopPropagation();
        BR.setScene(b2.dataset.scene);
      })
    );
    const range = BR.$("#brightRange", host);
    range.addEventListener("input", (e) => BR.setBrightness(e.target.value));
    range.addEventListener("click", (e) => e.stopPropagation());
    document.addEventListener("click", (e) => {
      if (!root.contains(e.target)) root.classList.remove("open");
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") root.classList.remove("open");
    });
  };

  /* ---------------- toasts ---------------- */
  BR.toast = function (msg, icon) {
    let host = BR.$(".toasts");
    if (!host) {
      host = document.createElement("div");
      host.className = "toasts";
      document.body.appendChild(host);
    }
    const el = document.createElement("div");
    el.className = "toast";
    el.innerHTML = '<span class="ic">' + BR.icon(icon || "check") + "</span><span>" + BR.esc(msg) + "</span>";
    host.appendChild(el);
    setTimeout(() => {
      el.classList.add("out");
      setTimeout(() => el.remove(), 420);
    }, 2900);
  };

  /* ---------------- nav ---------------- */
  const NAV = [
    { href: "index.html", label: "Home", icon: "spark", sub: "The studio" },
    { href: "studio.html", label: "Brief Studio", icon: "wand", sub: "6-stage scope pipeline" },
    { href: "dashboard.html", label: "Dashboard", icon: "chart", sub: "Live numbers · daily report" },
    { href: "agent.html", label: "Alexa · Live Agent", icon: "chat", sub: "Voice + typed, 24/7" },
    { href: "index.html#repo", label: "Import a repo", icon: "gh", sub: "GitHub → honest scope" },
    { href: "community.html", label: "Community", icon: "users", sub: "Rooms, rates, wins" },
    { href: "tools.html", label: "Tools desk", icon: "wand", sub: "20 tools · catalogue table" },
    { href: "qa.html", label: "QA & contract", icon: "shield", sub: "Self-test · 5 chats · engine" },
    { href: "pricing.html", label: "Plans", icon: "wallet", sub: "Free, Pro, Agency" },
    { href: "account.html", label: "My account", icon: "grid", sub: "Profile, plan, XP" },
  ];

  const initialsOf = (n) => String(n || "You").split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase();
  const lvOf = (xp) => Math.floor(Math.sqrt(Math.max(0, Number(xp) || 0) / 90)) + 1;

  BR.mountNav = function () {
    const here = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    const host = BR.$("#navHost");
    // sign-in / sign-up needs no navigation chrome — the way back is on the page
    if (here === "auth.html") { host.innerHTML = ""; return; }
    if (!host) return;
    const u = BR.user || null;
    const url = new URLSearchParams(location.search);
    const nextParam = url.get("next");
    // tiny icons for the panel rows (single letters would look cheap)
    const item = (n) =>
      '<a class="panel-link' + (here === n.href ? " active" : "") + '" href="' + n.href + '">' +
        '<span class="pl-ic">' + BR.icon(n.icon) + "</span>" +
        '<span class="pl-tx"><b>' + n.label + "</b><em>" + (n.sub || "") + "</em></span>" +
        '<span class="pl-go">' + BR.icon("arrow") + "</span>" +
      "</a>";

    host.innerHTML =
      '<nav class="nav" id="nav">' +
        '<a class="brand" href="index.html"><span class="mark">' + BR.icon("spark") + "</span>BriefReady</a>" +
        (u ? '<span class="nav-xp" title="Level ' + lvOf(u.xp) + '">LV ' + lvOf(u.xp) + "</span>" : "") +
        '<div class="nav-right">' +
          (u ? '<button class="bell-btn" id="bellBtn" aria-label="Deadline reminders" title="Deadline reminders">' +
                 BR.icon("bell") + '<span class="bell-count" id="bellCount" hidden>0</span></button>' : "") +
          '<button class="menu-btn" id="menuBtn" aria-label="Open menu" aria-expanded="false" aria-controls="navPanel">' +
            '<span class="mb-lines"><i></i><i></i><i></i></span>' +
            '<span class="mb-tx">Menu</span>' +
          "</button>" +
        "</div>" +
        '<aside class="nav-panel" id="navPanel" aria-hidden="true">' +
          '<div class="np-head">' +
            (u
              ? '<span class="np-av">' + BR.esc(initialsOf(u.name)) + "</span>" +
                '<span class="np-me"><b>' + BR.esc(u.name) + "</b><em>LV " + lvOf(u.xp) + " · " + Number(u.xp || 0).toLocaleString("en-IN") + " XP · " + BR.esc(u.plan || "free") + "</em></span>"
              : '<span class="np-av">?</span><span class="np-me"><b>Not signed in</b><em>Free account · email or mobile</em></span>') +
            '<button class="np-x" id="menuClose" aria-label="Close menu">' + BR.icon("x") + "</button>" +
          "</div>" +
          '<div class="np-grid">' + NAV.map(item).join("") + "</div>" +
          '<div class="np-actions">' +
            (u
              ? '<a class="btn btn-sm" href="account.html">' + BR.icon("grid") + " My account</a>" +
                '<a class="btn btn-sm" href="dashboard.html">' + BR.icon("chart") + " Dashboard</a>" +
                '<a class="btn btn-sm" href="agent.html">' + BR.icon("mic") + " Ask the agent</a>" +
                '<button class="btn btn-sm btn-ghost" id="signOut">' + BR.icon("logout") + " Sign out</button>"
              : '<a class="btn btn-sm btn-primary" href="auth.html?mode=signup&next=' + encodeURIComponent(here) + '">' + BR.icon("spark") + " Create free account</a>" +
                '<a class="btn btn-sm" href="auth.html?mode=signin&next=' + encodeURIComponent(here) + '">Sign in</a>' +
                '<a class="btn btn-sm btn-ghost" href="agent.html">' + BR.icon("mic") + " Ask the agent</a>") +
          "</div>" +
          '<div class="np-ai" id="npAi"></div>' +
          '<div class="np-foot"><span class="dot"></span>Studio lighting' +
            '<b class="np-build" id="npBuild" title="Which build is actually running">build …</b></div>' +
        "</aside>" +
      "</nav>" +
      '<div class="scrim" id="navScrim"></div>';

    /* prove which build is live — shown inside the menu, in the footer of every page */
    (function stampBuild() {
      const el = () => document.getElementById("npBuild");
      fetch("/api/version", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (!d) return; const n = el(); if (n) n.textContent = "build " + d.build; document.documentElement.dataset.build = d.build; })
        .catch(() => { const n = el(); if (n) n.textContent = "build unknown (server?)"; });
    })();

    BR.buildEnvSwitcher();
    /* the deadline bell can only work once the button exists in the DOM */
    if (u) BR.initReminders();

    const nav = BR.$("#nav");
    const panel = BR.$("#navPanel");
    const scrim = BR.$("#navScrim");
    const btn = BR.$("#menuBtn");

    const open = (on) => {
      nav.classList.toggle("menu-open", on);
      scrim.classList.toggle("on", on);
      panel.setAttribute("aria-hidden", on ? "false" : "true");
      btn.setAttribute("aria-expanded", on ? "true" : "false");
      document.body.classList.toggle("menu-lock", on);
    };
    btn.addEventListener("click", (e) => { e.stopPropagation(); open(!nav.classList.contains("menu-open")); });
    BR.$("#menuClose").addEventListener("click", () => open(false));
    if (scrim) scrim.addEventListener("click", () => open(false));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") open(false); });
    // close when navigating (transitions intercept the click, so listen early)
    panel.addEventListener("click", (e) => { if (e.target.closest("a")) open(false); });

    /* one config file → one status line, straight from the server */
    const aiHost = BR.$("#npAi");
    if (aiHost) {
      aiHost.innerHTML = '<span class="np-ai-t">AI engine</span><span class="np-ai-v">checking…</span>';
      fetch("/api/ai/status", { cache: "no-store" })
        .then((r) => r.json())
        .then((d) => {
          const live = (d.ai.providers || []).filter((p) => p.configured);
          aiHost.className = "np-ai" + (live.length ? " ok" : "");
          aiHost.innerHTML =
            '<span class="np-ai-t">AI engine</span>' +
            '<span class="np-ai-v">' +
              (live.length
                ? "<b>" + live.map((p) => p.name + " · " + p.model).join(" + ") + "</b>"
                : "<b>rule engine</b> · add a key in briefready.config.js") +
            "</span>";
        })
        .catch(() => { aiHost.innerHTML = '<span class="np-ai-t">AI engine</span><span class="np-ai-v">offline</span>'; });
    }

    const onScroll = () => nav.classList.toggle("shrunk", window.scrollY > 28);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    const doSignOut = (e) => {
      if (e) e.preventDefault();
      open(false);
      BR.toast("Signed out. See you soon.", "logout");
      setTimeout(() => (BR.signOut ? BR.signOut() : location.replace("index.html")), 450);
    };
    const so = BR.$("#signOut");
    if (so) so.addEventListener("click", doSignOut);
  };

  /* ---------------- page transitions ---------------- */
  BR.initTransitions = function () {
    document.addEventListener("click", (e) => {
      const a = e.target.closest("a");
      if (!a) return;
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("http") || a.target === "_blank") return;
      if (a.dataset.noTransition !== undefined) return;
      e.preventDefault();
      document.body.classList.add("leaving");
      setTimeout(() => (location.href = href), 210);
    });
  };

  /* ---------------- reveal ---------------- */
  let revealIO = null;
  BR.initReveal = function () {
    if (revealIO) revealIO.disconnect();
    revealIO = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            const d = en.target.dataset.delay || 0;
            setTimeout(() => en.target.classList.add("in"), Number(d));
            revealIO.unobserve(en.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -4% 0px" }
    );
    BR.$$("[data-reveal]").forEach((el) => {
      if (el.classList.contains("in")) return;
      revealIO.observe(el);
    });

    /* safety net: if the observer misses anything (old browser, weird scroll
       container, fast jump to the bottom), anything inside the viewport is
       revealed on scroll. A page must never stay blank because of an animation. */
    if (!BR._revealSweep) {
      const sweep = () => {
        BR.$$("[data-reveal]:not(.in)").forEach((el) => {
          const r = el.getBoundingClientRect();
          if (r.top < window.innerHeight + 80 && r.bottom > -80) el.classList.add("in");
        });
      };
      BR._revealSweep = sweep;
      window.addEventListener("scroll", () => requestAnimationFrame(sweep), { passive: true });
      window.addEventListener("resize", sweep);
      document.addEventListener("visibilitychange", sweep);
      setTimeout(sweep, 600);
      setTimeout(sweep, 1800);
    }
    requestAnimationFrame(BR._revealSweep);
  };

  /* ---------------- auth modal ---------------- */
  BR.openAuthSheet = function (mode) {
    let back = BR.$("#authSheet");
    if (back) back.remove();
    back = document.createElement("div");
    back.id = "authSheet";
    back.className = "sheet-back";
    back.innerHTML =
      '<div class="sheet">' +
      '<div class="row between" style="margin-bottom:18px"><div><div class="eyebrow">BriefReady account</div><h3>Save your briefs, XP and deadlines</h3></div>' +
      '<button class="btn btn-sm btn-icon btn-ghost" data-x>' + BR.icon("x") + "</button></div>" +
      '<div class="stack">' +
      '<div class="row" style="gap:8px"><button class="btn btn-sm" id="tabEmail">' + BR.icon("file") + "Email</button>" +
      '<button class="btn btn-sm btn-ghost" id="tabPhone">' + BR.icon("chat") + "Mobile</button></div>" +
      '<div class="field"><label id="idLabel">Work email</label><input class="input" id="idInput" placeholder="you@studio.com" autocomplete="email"></div>' +
      '<div class="field" id="nameField"><label>Your name</label><input class="input" id="nameInput" placeholder="Your name"></div>' +
      '<button class="btn btn-primary btn-lg" id="sendOtp" style="width:100%">Send one-time code ' + BR.icon("arrow") + "</button>" +
      '<a class="btn btn-ghost btn-lg" style="width:100%" href="auth.html?mode=signup">Email + password instead ' + BR.icon("key") + "</a>" +
      '<p class="tiny muted">Free forever for solo freelancers. No card, no trial clock.</p>' +
      "</div></div>";
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("on"));
    back.addEventListener("click", (e) => {
      if (e.target === back || e.target.closest("[data-x]")) close();
    });
    function close() {
      back.classList.remove("on");
      setTimeout(() => back.remove(), 380);
    }
    let via = "email";
    const setVia = (v) => {
      via = v;
      BR.$("#tabEmail").className = "btn btn-sm " + (v === "email" ? "" : "btn-ghost");
      BR.$("#tabPhone").className = "btn btn-sm " + (v === "phone" ? "" : "btn-ghost");
      BR.$("#idLabel").textContent = v === "email" ? "Work email" : "Mobile number";
      const inp = BR.$("#idInput");
      inp.placeholder = v === "email" ? "you@studio.com" : "+91 98XXX XXXXX";
      inp.type = v === "email" ? "email" : "tel";
    };
    BR.$("#tabEmail").addEventListener("click", () => setVia("email"));
    BR.$("#tabPhone").addEventListener("click", () => setVia("phone"));
    BR.$("#sendOtp").addEventListener("click", () => {
      const id = BR.$("#idInput").value.trim();
      const name = (BR.$("#nameInput").value || "").trim() || "Freelancer";
      if (via === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(id))
        return BR.toast("Enter a valid email address", "x");
      if (via === "phone" && id.replace(/\D/g, "").length < 10)
        return BR.toast("Enter a valid 10-digit mobile number", "x");
      close();
      setTimeout(() => BR.startOtp({ id, name, via }), 260);
    });
  };

  /* ---------------- OTP flow ---------------- */
  BR.startOtp = function ({ id, name, via }) {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    let back = BR.$("#otpSheet");
    if (back) back.remove();
    back = document.createElement("div");
    back.id = "otpSheet";
    back.className = "sheet-back";
    back.innerHTML =
      '<div class="sheet" style="width:min(480px,100%)">' +
      '<div class="row between" style="margin-bottom:16px"><div class="eyebrow">Verify ' + (via === "email" ? "email" : "mobile") + "</div>" +
      '<button class="btn btn-sm btn-icon btn-ghost" data-x>' + BR.icon("x") + "</button></div>" +
      '<h3 style="font-size:26px">Enter the 4-digit code</h3>' +
      '<p style="margin-top:8px">We sent it to <b style="color:var(--ink)">' + BR.esc(id) + "</b></p>" +
      '<div class="row" id="otpBoxes" style="gap:10px;margin:22px 0 14px">' +
      [0, 1, 2, 3]
        .map(
          (i) =>
            '<input class="input otp-digit" data-i="' + i + '" maxlength="1" inputmode="numeric" style="text-align:center;font-size:26px;font-weight:600;padding:16px 0;letter-spacing:.02em">'
        )
        .join("") +
      "</div>" +
      '<div class="glass" style="padding:12px 14px;border-radius:14px;margin-bottom:16px">' +
      '<div class="row between"><span class="tiny muted">Demo mode · your code is</span><span class="mono" style="font-size:16px;letter-spacing:.24em">' +
      code +
      "</span></div></div>" +
      '<button class="btn btn-primary btn-lg" id="verifyOtp" style="width:100%">Verify & create account ' + BR.icon("check") + "</button>" +
      '<div class="row between" style="margin-top:14px"><button class="link-quiet" id="resend" disabled>Resend in 24s</button>' +
      '<span class="tiny muted">Protected by BriefReady ID</span></div>' +
      "</div>";
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("on"));

    const inputs = BR.$$(".otp-digit", back);
    inputs[0].focus();
    inputs.forEach((inp, i) => {
      inp.addEventListener("input", () => {
        inp.value = inp.value.replace(/\D/g, "").slice(0, 1);
        if (inp.value && i < 3) inputs[i + 1].focus();
        if (inputs.every((x) => x.value)) verify();
      });
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Backspace" && !inp.value && i > 0) inputs[i - 1].focus();
      });
      inp.addEventListener("paste", (e) => {
        const t = (e.clipboardData.getData("text") || "").replace(/\D/g, "").slice(0, 4);
        if (t.length) {
          e.preventDefault();
          t.split("").forEach((c, k) => (inputs[k].value = c));
          if (t.length === 4) verify();
        }
      });
    });

    let left = 24;
    const resend = BR.$("#resend", back);
    const tick = setInterval(() => {
      left--;
      if (left <= 0) {
        clearInterval(tick);
        resend.disabled = false;
        resend.textContent = "Resend code";
      } else resend.textContent = "Resend in " + left + "s";
    }, 1000);
    resend.addEventListener("click", () => {
      if (resend.disabled) return;
      BR.toast("A fresh code is on its way", "send");
      left = 24;
      resend.disabled = true;
      const t2 = setInterval(() => {
        left--;
        if (left <= 0) {
          clearInterval(t2);
          resend.disabled = false;
          resend.textContent = "Resend code";
        } else resend.textContent = "Resend in " + left + "s";
      }, 1000);
    });

    function close() {
      clearInterval(tick);
      back.classList.remove("on");
      setTimeout(() => back.remove(), 380);
    }
    back.addEventListener("click", (e) => {
      if (e.target === back || e.target.closest("[data-x]")) close();
    });

    let done = false;
    function verify() {
      if (done) return;
      const typed = inputs.map((i) => i.value).join("");
      if (typed !== code) {
        inputs.forEach((i) => (i.value = ""));
        inputs[0].focus();
        BR.toast("That code doesn't match — try again", "x");
        return;
      }
      done = true;
      const user = {
        name: name,
        email: via === "email" ? id : "",
        phone: via === "phone" ? id : "",
        xp: 1240,
        streak: 6,
        joined: Date.now(),
      };
      BR.state.user = user;
      BR.db.write({ user });
      BR.$("#verifyOtp", back).innerHTML = "Verified " + BR.icon("check");
      setTimeout(() => {
        close();
        BR.toast("Welcome to BriefReady, " + name.split(" ")[0] + "!", "spark");
        setTimeout(() => (location.href = "dashboard.html"), 700);
      }, 620);
    }
    BR.$("#verifyOtp", back).addEventListener("click", verify);
  };

  /* ---------------- shared bits ---------------- */
  BR.requireAuth = function () {
    if (!BR.state.user) {
      BR.toast("Create a free account to open your dashboard", "shield");
      setTimeout(() => (location.href = "auth.html?mode=signup&next=dashboard.html"), 900);
      return false;
    }
    return true;
  };

  /* ---------------- icon tokens ---------------- */
  BR.iconTokens = function (root) {
    const re = /\{\{([a-zA-Z0-9]+)\}\}/;
    const walk = document.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    while (walk.nextNode()) nodes.push(walk.currentNode);
    nodes.forEach((node) => {
      let txt = node.nodeValue;
      if (!re.test(txt)) return;
      const frag = document.createDocumentFragment();
      let m, last = 0;
      const r = /\{\{([a-zA-Z0-9]+)\}\}/g;
      while ((m = r.exec(txt))) {
        if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
        const tmp = document.createElement("span");
        tmp.innerHTML = BR.icon(m[1]);
        frag.appendChild(tmp.firstChild);
        last = m.index + m[0].length;
      }
      if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
      node.parentNode.replaceChild(frag, node);
    });
  };

  /* ---------------- boot ---------------- */
  BR.boot = async function () {
    BR.state = BR.db.read();
    BR.iconTokens(document.body);
    // paint immediately with the cached token state, then reconcile with the server
    if (BR.ready) { try { await BR.ready; } catch (e) {} }
    BR.mountNav();
    /* every protected page sends guests to auth.html?next=…; the redirect keeps
       the query string, so the login page must hand control back to `next`
       instead of running its own signup flow. Do it before anything else. */
    (function honourNext() {
      try {
        const q = new URLSearchParams(location.search);
        const next = q.get("next");
        if (!next || !BR.user) return;
        const safe = /^[a-z0-9_.-]+\.html(\?[^#]*)?$/i.test(next) ? next : null;
        if (safe) location.replace(safe);
      } catch (e) { /* ignore */ }
    })();

    BR.fitHotspots();
    BR.initHotspotDock();
    window.addEventListener("resize", BR.fitHotspots);
    window.addEventListener("orientationchange", BR.fitHotspots);
    BR.initTransitions();
    BR.initReveal();
    BR.applyTheme();
  };

  window.addEventListener("DOMContentLoaded", BR.boot);
})();
