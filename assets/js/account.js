/* ============================================================
   BRIEFREADY — account.js
   /account.html — real profile, stats, settings, sessions, danger zone.
   ============================================================ */
(function () {
  "use strict";
  const BR = window.BR;

  const CRAFTS = ["Web / UI designer", "Frontend developer", "Brand & graphic designer", "Copywriter",
    "Video editor / motion", "Marketing & SEO", "Product designer", "Other"];

  /* ---------- UPI payment history (real rows from /api/payments) ---------- */
  async function loadPayments() {
    const host = BR.$("#payList");
    const chip = BR.$("#payChip");
    if (!host) return;
    try {
      const out = await BR.api.get("/payments");
      const rows = out.payments || [];
      if (chip) chip.textContent = rows.length ? rows.length + " order" + (rows.length === 1 ? "" : "s") : "none yet";
      if (!rows.length) {
        host.innerHTML = '<p class="tiny muted">No UPI payment yet. Plans are paid to <b>' +
          BR.esc(out.upi_id || "") + '</b> from GPay, PhonePe, Paytm or any UPI app — the plan activates once the credit is confirmed.</p>';
        return;
      }
      const tone = { created: "", submitted: "lemon", confirmed: "mint", rejected: "rose" };
      host.innerHTML = '<div class="pay-list">' + rows.map(function (p) {
        const when = new Date(p.created_at * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
        return '<div class="pay-row">' +
          '<div class="pay-main"><b>' + BR.esc(p.plan) + " · " + BR.esc(p.cycle || "monthly") + "</b>" +
            '<span class="tiny muted">' + when + (p.utr ? " · UTR " + BR.esc(p.utr) : " · no UTR yet") + "</span></div>" +
          '<span class="num">' + BR.money(p.amount) + "</span>" +
          '<span class="chip tiny ' + (tone[p.status] || "") + '">' + BR.esc(out.statuses[p.status] || p.status) + "</span>" +
          "</div>";
      }).join("") + "</div>";
    } catch (e) {
      host.innerHTML = '<p class="tiny muted">Could not read payment history: ' + BR.esc(e.message) + "</p>";
    }
  }

  BR.initAccount = async function () {
    const host = BR.$("#account");
    if (!host) return;

    if (!BR.user) {
      location.replace("auth.html?next=account.html");
      return;
    }

    const u = BR.user;
    const lv = BR.levelProgress(u.xp);

    let projects = [], summary = {};
    try {
      const out = await BR.api.get("/projects");
      projects = out.projects || [];
      summary = out.summary || {};
    } catch (e) {
      BR.toast(e.message, "x");
    }

    const delivered = projects.filter((p) => p.stage === "Delivered");
    const active = projects.filter((p) => p.stage !== "Delivered");
    const net = projects.reduce((s, p) => s + (p.fee || 0) - (p.cost || 0), 0);
    const joined = new Date((u.created_at || 0) * 1000);
    const channel = u.email || u.phone || "";
    const isEmail = !!u.email;

    host.innerHTML =
      /* header */
      '<section class="acc-head glass" data-reveal>' +
      '<div class="acc-id">' +
      '<div class="acc-avatar">' + BR.esc(BR.initials(u.name)) + '<span class="acc-plan">' + BR.esc(String(u.plan || "free").toUpperCase()) + "</span></div>" +
      "<div>" +
      '<span class="eyebrow">Signed in as ' + BR.esc(channel) + "</span>" +
      '<h1 style="font-size:clamp(26px,3.4vw,40px);margin-top:8px">' + BR.esc(u.name) + "</h1>" +
      '<p style="margin-top:6px">' + BR.esc(u.craft || "Freelancer") + " · joined " +
      joined.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) +
      " · " + (u.has_password ? "password sign-in (scrypt hash)" : (isEmail ? "email" : "mobile") + " OTP") + "</p>" +
      "</div></div>" +
      '<div class="acc-head-r">' +
      '<a class="btn btn-primary" href="studio.html">' + BR.icon("wand") + " New brief</a>" +
      '<a class="btn" href="dashboard.html">' + BR.icon("grid") + " Dashboard</a>" +
      '<button class="btn btn-ghost" id="accSignOut">' + BR.icon("logout") + " Sign out</button>" +
      "</div></section>" +

      /* level strip */
      '<section class="acc-xp glass" data-reveal data-delay="60">' +
      '<div class="acc-lvl"><span class="lvl">LV ' + lv.lv + "</span>" +
      '<div><b>' + Number(u.xp || 0).toLocaleString("en-IN") + ' XP</b>' +
      '<div class="tiny muted">' + lv.toNext + " XP to level " + (lv.lv + 1) + "</div></div></div>" +
      '<div class="bar" style="flex:1;margin:0 4px"><i style="width:' + lv.pct + '%"></i></div>' +
      '<span class="chip tiny lemon">' + BR.icon("fire") + " " + (u.streak || 1) + "-day streak</span>" +
      "</section>" +

      /* stats */
      '<section class="acc-stats" data-reveal data-delay="80">' +
      stat("Active briefs", active.length, "in your triage board", "grid") +
      stat("Delivered", delivered.length, "signed off and closed", "check") +
      stat("Quoted value", BR.money(projects.reduce((s, p) => s + (p.fee || 0), 0)), "across all projects", "wallet") +
      stat("Net margin", BR.money(net), "after direct costs", "trophy") +
      "</section>" +

      /* grid: settings + activity */
      '<section class="acc-grid" data-reveal data-delay="100">' +
      '<div class="glass glass-pad">' +
      '<div class="row between"><span class="eyebrow">Profile settings</span><button class="btn btn-sm btn-primary" id="saveProfile" disabled>Save changes</button></div>' +
      '<div class="acc-form">' +
      '<div class="field"><label>Full name</label><input class="input" id="pName" value="' + BR.esc(u.name) + '" maxlength="60"></div>' +
      '<div class="field"><label>What you do</label><select class="input" id="pCraft">' +
      CRAFTS.map((c) => '<option ' + (c === u.craft ? "selected" : "") + ">" + BR.esc(c) + "</option>").join("") + "</select></div>" +
      '<div class="field"><label>' + (isEmail ? (u.has_password ? "Email (password sign-in)" : "Email (verified)") : (u.has_password ? "Mobile (password sign-in)" : "Mobile (verified)")) + "</label>" +
      '<input class="input" value="' + BR.esc(channel) + '" disabled>' +
      '<span class="tiny muted">Identity changes need a fresh code — <a class="link-quiet" href="auth.html?mode=signin">sign in with the new address</a>, or change the password in the Security card below.</span></div>' +
      "</div></div>" +

      '<div class="glass glass-pad">' +
      '<div class="row between"><span class="eyebrow">Workspace</span><span class="chip tiny">' + projects.length + " projects</span></div>" +
      '<div class="acc-rows">' +
      accRow("Briefs drafted", projects.filter((p) => p.brief).length, "studio.html", "wand") +
      accRow("Community threads", "Open rooms", "community.html", "users") +
      accRow("Agent conversations", "24/7 · bilingual", "agent.html", "chat") +
      accRow("Plan & billing", u.plan === "free" ? "Free — 3 briefs / month · upgrade by UPI" : cap(u.plan) + " plan · paid by UPI", "pricing.html", "wallet") +
      "</div>" +
      '<div class="hr" style="margin:16px 0"></div>' +
      '<div class="row between" style="margin-bottom:8px"><span class="eyebrow">UPI payments</span>' +
        '<span class="chip tiny" id="payChip">loading…</span></div>' +
      '<div id="payList"><p class="tiny muted">Reading your payment history…</p></div>' +
      '<div class="hr" style="margin:16px 0"></div>' +
      '<div class="row between"><span class="eyebrow">Session</span><span class="chip tiny mint"><span class="dot"></span>Active on this device</span></div>' +
      '<p class="tiny muted" style="margin-top:8px">Signed in with ' + (u.has_password ? "email + password" : (isEmail ? "email" : "mobile") + " OTP") + ". Tokens are stored on this device only — signing out revokes this session server-side.</p>" +
      "</div></section>" +

      /* recent projects */
      '<section class="glass glass-pad acc-recent" data-reveal data-delay="140">' +
      '<div class="row between" style="margin-bottom:12px"><span class="eyebrow">Recent projects</span>' +
      '<a class="link-quiet tiny" href="dashboard.html">Open dashboard ' + BR.icon("arrow") + "</a></div>" +
      (projects.length
        ? '<div class="acc-proj">' + projects.slice(0, 5).map(function (p) {
            const d = p.due ? Math.round((new Date(p.due) - new Date().setHours(0, 0, 0, 0)) / 86400000) : null;
            return '<a class="acc-prow" href="dashboard.html">' +
              '<span class="dtag ' + (d !== null && d < 0 ? "rose" : d !== null && d <= 2 ? "lemon" : "") + '">' +
              (d === null ? "no date" : d < 0 ? Math.abs(d) + "d late" : d === 0 ? "today" : d + "d") + "</span>" +
              "<b>" + BR.esc(p.title) + "</b><span class=\"tiny muted\">" + BR.esc(p.client || "—") + "</span>" +
              '<span class="chip tiny" style="margin-left:auto">' + BR.esc(p.stage) + "</span></div></a>";
          }).join("") + "</div>"
        : '<p class="tiny muted">No projects yet. <a class="link-quiet" href="studio.html">Run your first brief</a> — it lands here instantly.</p>') +
      "</section>" +

      /* API keys — live status from the single .env file */
      '<section class="glass glass-pad acc-keys" data-reveal data-delay="170">' +
      '<div class="row between wrap" style="gap:12px"><div><span class="eyebrow">API keys</span>' +
      '<h3 style="font-size:17px;margin-top:6px">One .env file, used everywhere</h3>' +
      '<p class="tiny muted" style="margin-top:4px">Add keys in <b>.env</b> next to <b>briefready.js</b>, restart, and every page picks them up automatically. Nothing is ever sent to the browser.</p></div>' +
      '<div class="row" style="gap:8px"><span class="chip tiny" id="keysMode">checking…</span><button class="btn btn-sm" id="keysReload">' + BR.icon("shield") + " Re-check</button></div></div>" +
      '<div class="acc-keys-grid" id="keysGrid"><p class="tiny muted">Reading server config…</p></div>' +
      '<p class="tiny muted" id="keysNote" style="margin-top:10px"></p>' +
      '<p class="tiny muted" id="keysOrder" style="margin-top:2px"></p>' +
      '<div class="acc-chans" id="keysCooling" style="margin-top:8px"></div>' +
      '<div class="hr" style="margin:14px 0"></div>' +
      '<span class="eyebrow">Delivered how?</span>' +
      '<p class="tiny muted" style="margin:4px 0 10px">Email sign-ups get the code by mail, mobile sign-ups get it on WhatsApp (SMS as fallback). Fill ONE provider per channel — filling all of them is also fine, they are tried in order.</p>' +
      '<div class="acc-chans" id="keysChannels"><p class="tiny muted">Reading channels…</p></div>' +
      '<div class="hr" style="margin:14px 0"></div>' +
      '<p class="tiny muted">Checked files: <span id="keysFiles">—</span></p>' +
      "</section>" +

      /* password — set or change */
      '<section class="glass glass-pad acc-pw" data-reveal data-delay="175">' +
      '<div class="row between wrap" style="gap:12px"><div><span class="eyebrow">Security</span>' +
      '<h3 style="font-size:17px;margin-top:6px">' + (u.has_password ? "Change your password" : "Set a password") + "</h3>" +
      '<p class="tiny muted" style="margin-top:4px">' +
        (u.has_password
          ? "Stored as a " + BR.esc(u.password_algo || "scrypt") + " hash with a random salt. Nobody — including us — can read the original."
          : "This account signs in with a one-time code. Add a password and you can use either.") +
      "</p></div>" +
      '<span class="chip tiny ' + (u.has_password ? "mint" : "lemon") + '">' + BR.icon("key") + " " +
        (u.has_password ? "password set" : "code only") + "</span></div>" +
      '<div class="acc-pw-form">' +
        (u.has_password ? '<div class="field" style="margin:0"><label>Current password</label>' +
          '<input class="input" id="pwCurrent" type="password" autocomplete="current-password" maxlength="200"></div>' : "") +
        '<div class="field" style="margin:0"><label>' + (u.has_password ? "New password" : "Password") + '</label>' +
          '<input class="input" id="pwNew" type="password" autocomplete="new-password" maxlength="200" placeholder="At least 8 characters"></div>' +
        '<div class="field" style="margin:0"><label>Repeat it</label>' +
          '<input class="input" id="pwAgain" type="password" autocomplete="new-password" maxlength="200"></div>' +
        '<button class="btn btn-primary" id="pwSave">' + BR.icon("shield") + " " + (u.has_password ? "Update password" : "Set password") + "</button>" +
      "</div></section>" +

      /* danger zone */
      '<section class="glass glass-pad acc-danger" data-reveal data-delay="180">' +
      '<div class="row between wrap" style="gap:12px">' +
      "<div><span class=\"eyebrow\">Danger zone</span>" +
      '<h3 style="font-size:17px;margin-top:6px">Sign out of every device</h3>' +
      '<p class="tiny muted" style="margin-top:4px">Revokes the server session on all devices. Your briefs and XP stay intact.</p></div>' +
      '<button class="btn btn-sm" id="revokeAll">' + BR.icon("shield") + " Revoke all sessions</button>" +
      "</div></section>";

    if (BR.$("#payList")) loadPayments();

    BR.iconTokens(host);

    /* --- bindings --- */
    const form = { name: BR.$("#pName"), craft: BR.$("#pCraft") };
    const saveBtn = BR.$("#saveProfile");
    const dirty = () =>
      form.name.value.trim() !== u.name || form.craft.value !== (u.craft || CRAFTS[0]);
    [form.name, form.craft].forEach((el) => el.addEventListener("input", () => (saveBtn.disabled = !dirty())));

    saveBtn.addEventListener("click", async () => {
      const name = form.name.value.trim();
      if (name.length < 2) return BR.toast("Name is too short", "x");
      saveBtn.disabled = true;
      saveBtn.textContent = "Saving…";
      try {
        const { user } = await BR.api.patch("/me", { name, craft: form.craft.value });
        BR.user = user;
        BR.toast("Profile updated", "check");
        saveBtn.textContent = "Saved ✓";
        setTimeout(() => location.reload(), 700);
      } catch (e) {
        BR.toast(e.message, "x");
        saveBtn.disabled = false;
        saveBtn.textContent = "Save changes";
      }
    });

    /* API keys panel */
    async function loadKeys() {
      const grid = BR.$("#keysGrid"), mode = BR.$("#keysMode"), files = BR.$("#keysFiles");
      if (!grid) return;
      try {
        const raw = await BR.api.get("/ai/status");
        const d = raw.ai || raw;
        mode.textContent = d.live ? "live model engine" : "rule engine (no key yet)";
        mode.className = "chip tiny " + (d.live ? "mint" : "lemon");
        files.textContent = (d.envFiles || []).length ? d.envFiles.join("  ·  ") : "no .env found — put one next to briefready.js";
        grid.innerHTML = (d.providers || []).map(function (p) {
          return '<div class="acc-key ' + (p.configured ? "on" : "") + '">' +
            '<span class="acc-key-dot"></span>' +
            "<b>" + BR.esc(p.name) + "</b>" +
            '<span class="tiny muted">' + BR.esc(p.envVar || "—") + "</span>" +
            '<span class="tiny">' + (p.configured
              ? (p.key_looks_valid === false ? "loaded but looks mistyped" : "key loaded")
              : "empty") + "</span>" +
            (p.key_source ? '<span class="tiny muted">from ' + BR.esc(p.key_source) + "</span>" : "") + "</div>";
        }).join("");
        /* one line that answers the actual question: did my keys get used, and
           in what order? (delivery channels are reported by /api/auth/channels) */
        const note = BR.$("#keysNote");
        if (note && d.note) note.textContent = d.note;
        const ord = BR.$("#keysOrder");
        if (ord && d.order) ord.textContent = "audit tries: " + d.order.audit.join(" → ") + " · agent tries: " + d.order.agent.join(" → ");
        /* a key that failed with auth/quota is parked, not deleted — show it */
        const coolHost = BR.$("#keysCooling");
        if (coolHost) {
          const cool = d.cooling || [];
          coolHost.innerHTML = cool.length
            ? cool.map(function (c) {
                return '<div class="acc-chan"><b style="color:#ffd479">' + BR.esc(c.name) + " cooling</b>" +
                  '<span class="tiny muted">' + c.seconds_left + "s left" + (c.status ? " · HTTP " + c.status : "") + "</span>" +
                  '<span class="tiny">' + BR.esc(c.reason) + "</span></div>";
              }).join("")
            : "";
        }
        /* mail / WhatsApp / SMS status, so nobody pastes 5 keys blindly */
        try {
          const ch = await BR.api.get("/auth/channels");
          const host = BR.$("#keysChannels");
          if (host) {
            const rows = [
              ["Email OTP", ch.routes && ch.routes.email, (ch.providers && ch.providers.email) || []],
              ["Phone → WhatsApp", ch.routes && ch.routes.phone, (ch.providers && ch.providers.whatsapp) || []],
              ["SMS fallback", ch.sms || "not configured", (ch.providers && ch.providers.sms) || []],
            ];
            host.innerHTML = rows.map(function (r) {
              return '<div class="acc-chan"><b>' + r[0] + "</b><span class=\"tiny muted\">" + BR.esc(String(r[1])) + "</span>" +
                '<span class="tiny">' + r[2].map(function (p) {
                  return p.label + (p.ready ? " ✓" : " — needs " + (p.missing || []).join(", "));
                }).join(" · ") + "</span></div>";
            }).join("") +
              /* a key under the wrong name is invisible everywhere else — say it here */
              ((ch.misnamed && ch.misnamed.length)
                ? '<p class="tiny" style="margin-top:10px;color:#ffd9a3">Key mili par naam galat: ' +
                  ch.misnamed.map(function (a) { return "<b>" + BR.esc(a.found) + "</b> → " + BR.esc(a.should_be); }).join(", ") +
                  ". Naam badal ke Redeploy karo.</p>" : "") +
              (ch.note ? '<p class="tiny muted" style="margin-top:8px">' + BR.esc(ch.note) + "</p>" : "") +
              /* one-click real test: makes the provider speak for itself */
              '<div style="margin-top:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
                '<input class="input" id="mailTestTo" placeholder="test email address" style="max-width:240px" value="' +
                  BR.esc(((BR.user && BR.user.email) || "")) + '">' +
                '<button class="btn btn-sm" id="mailTestBtn">Test bhejo</button>' +
                '<span class="tiny muted" id="mailTestOut"></span>' +
              "</div>";
          }
        } catch (e) {}
      } catch (e) {
        grid.innerHTML = '<p class="tiny muted">Server not reachable: ' + BR.esc(e.message) + "</p>";
        mode.textContent = "offline";
      }
    }
    /* POST /api/mail/test — the provider's own answer, in the browser */
    document.addEventListener("click", async function (ev) {
      const btn = ev.target.closest && ev.target.closest("#mailTestBtn");
      if (!btn) return;
      const out = BR.$("#mailTestOut");
      const to = (BR.$("#mailTestTo") && BR.$("#mailTestTo").value.trim()) || "";
      btn.disabled = true;
      if (out) out.textContent = "bhej raha hoon…";
      try {
        const r = await fetch("/api/mail/test", {
          method: "POST", headers: { "Content-Type": "application/json" },
          credentials: "include", body: JSON.stringify({ to: to }),
        });
        const d = await r.json();
        if (out) {
          out.innerHTML = d.ok
            ? '<span style="color:#8bd3b4">✓ ' + BR.esc(d.results && d.results[0] ? d.results[0].provider + " ne accept kar liya" : "sent") + " — inbox/spam dekho</span>"
            : '<span style="color:#ff9a9a">✕ ' + BR.esc(d.hint || "failed") + "</span>";
        }
      } catch (e) {
        if (out) out.textContent = "Network error: " + e.message;
      } finally { btn.disabled = false; }
    });

    BR.$("#keysReload").addEventListener("click", loadKeys);
    loadKeys();

    const pwSave = BR.$("#pwSave");
    if (pwSave) pwSave.addEventListener("click", async function () {
      const cur = BR.$("#pwCurrent") ? BR.$("#pwCurrent").value : "";
      const nw = BR.$("#pwNew").value;
      const again = BR.$("#pwAgain").value;
      if (nw !== again) return BR.toast("The two passwords do not match", "x");
      if (nw.length < 8) return BR.toast("Use at least 8 characters", "x");
      this.disabled = true;
      const label = this.innerHTML;
      this.innerHTML = "Saving…";
      try {
        await BR.changePassword({ current: cur, password: nw });
        BR.$("#pwNew").value = ""; BR.$("#pwAgain").value = "";
        if (BR.$("#pwCurrent")) BR.$("#pwCurrent").value = "";
        BR.toast("Password updated — stored as a hash", "shield");
      } catch (e) {
        BR.toast(e.message, "x");
      } finally {
        this.disabled = false; this.innerHTML = label;
      }
    });

    BR.$("#accSignOut").addEventListener("click", BR.signOut);
    BR.$("#revokeAll").addEventListener("click", async function () {
      this.disabled = true;
      this.textContent = "Revoking…";
      await BR.signOut();
    });

    BR.initReveal();
  };

  function stat(label, value, note, icon) {
    return '<div class="glass acc-stat">' +
      '<div class="row between"><span class="eyebrow">' + label + "</span>" + BR.icon(icon) + "</div>" +
      '<b>' + (typeof value === "number" ? value : BR.esc(value)) + "</b>" +
      '<span class="tiny muted">' + note + "</span></div>";
  }
  function accRow(label, value, href, icon) {
    return '<a class="acc-row" href="' + href + '"><span class="tile-icon">' + BR.icon(icon) + "</span>" +
      "<b>" + label + "</b><span class=\"tiny muted\">" + value + "</span>" +
      BR.icon("chev") + "</a>";
  }
  const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

  /* Which channel actually carries a code, per sign-up route.
     email sign-up → email · mobile sign-up → WhatsApp (SMS fallback). */
  async function paintNotifRoutes() {
    const host = document.getElementById("notifRoutes");
    const mode = document.getElementById("notifMode");
    if (!host) return;
    try {
      const d = await (await fetch("/api/auth/channels", { cache: "no-store", credentials: "include" })).json();
      const live = d.mode === "live";
      if (mode) { mode.textContent = live ? "live" : "demo"; mode.className = "chip tiny " + (live ? "mint" : "lemon"); }
      const row = (k, v, ok) =>
        '<div class="acc-row"><span>' + k + '</span><b style="text-transform:capitalize;color:' + (ok ? "var(--mint)" : "var(--ink-3)") + '">' + v + "</b></div>";
      host.innerHTML =
        row("Email sign-up goes to", d.routes ? d.routes.email : (d.email || "demo"), !!d.email) +
        row("Mobile sign-up goes to", d.routes ? d.routes.phone : (d.whatsapp ? "whatsapp" : d.sms || "demo"), !!(d.whatsapp || d.sms));
    } catch (e) {
      host.innerHTML = '<div class="tiny muted" style="padding:8px 0">Server not reachable — start it with START-BRIEFREADY.bat.</div>';
      if (mode) mode.textContent = "offline";
    }
  }
  window.addEventListener("load", paintNotifRoutes);
})();
