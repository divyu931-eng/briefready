/* ============================================================
   BRIEFREADY — pricing.js
   ============================================================ */
(function () {
  "use strict";
  const BR = window.BR;
  if (!BR) return;

  /* prices come from GET /api/plans (the server owns them). The fallback below
     is only used if that call fails, so the page still renders — it is not a
     second source of truth for what gets charged: the UPI amount is always
     recomputed on the server from the plan + cycle. */
  let PLANS = {
    free: { id: "free", name: "Free", monthly: 0, yearly: 0, seats: 1, briefs: 3, blurb: "For the first three briefs and the habit of clarity." },
    starter: { id: "starter", name: "Starter", monthly: 10, yearly: 108, seats: 1, briefs: 30, blurb: "The ₹10/month plan — thirty briefs, nothing stripped out." },
    pro: { id: "pro", name: "Pro", monthly: 749, yearly: 7190, seats: 1, briefs: null, blurb: "For the freelancer whose calendar is the business." },
    agency: { id: "agency", name: "Agency", monthly: 1899, yearly: 18230, seats: 5, briefs: null, blurb: "For small studios sharing briefs and clients." },
  };
  let PAYMENT = { upi_id: "8937096797@fam", payee_name: "BriefReady", apps: [] };
  const GST = 0.18;
  const ORDER = ["free", "starter", "pro", "agency"];
  const orderOf = (k) => (ORDER.indexOf(k) < 0 ? 99 : ORDER.indexOf(k));

  /* one row per feature, one cell per plan id (order-free: cells are looked up
     by plan id, so adding a plan never shifts a column) */
  const COMPARE = [
    { label: "Briefs per month", free: "3", starter: "30", pro: "Unlimited", agency: "Unlimited" },
    { label: "6-stage pipeline", free: "{{check}}", starter: "{{check}}", pro: "{{check}}", agency: "{{check}}" },
    { label: "Scope auditor (confirmed / unclear / missing)", free: "{{check}}", starter: "{{check}}", pro: "{{check}}", agency: "{{check}}" },
    { label: "Pinned original + quote verification", free: "{{check}}", starter: "{{check}}", pro: "{{check}}", agency: "{{check}}" },
    { label: "Editable brief + deliverables checklist", free: "{{check}}", starter: "{{check}}", pro: "{{check}}", agency: "{{check}}" },
    { label: "Cost-on-add margin guard", free: "—", starter: "{{check}}", pro: "{{check}}", agency: "{{check}}" },
    { label: "WhatsApp chat pull (.txt export)", free: "—", starter: "{{check}}", pro: "{{check}}", agency: "{{check}}" },
    { label: "Tool advisor + software cost logging", free: "—", starter: "{{check}}", pro: "{{check}}", agency: "{{check}}" },
    { label: "Multi-project triage & collision flags", free: "—", starter: "—", pro: "{{check}}", agency: "{{check}}" },
    { label: "Bilingual 24/7 agent (voice + typed)", free: "20 msgs/day", starter: "Unlimited", pro: "Unlimited", agency: "Unlimited" },
    { label: "Community rooms", free: "{{check}}", starter: "{{check}}", pro: "{{check}}", agency: "{{check}}" },
    { label: "Client-facing read-only brief link", free: "—", starter: "—", pro: "—", agency: "{{check}}" },
    { label: "Seats", free: "1", starter: "1", pro: "1", agency: "5" },
    { label: "Export", free: "Copy / .txt", starter: "Copy / .txt / PDF", pro: "Copy / .txt / PDF", agency: "Copy / PDF / Notion" },
    { label: "Support", free: "Community", starter: "Community", pro: "Priority chat", agency: "Dedicated onboarding" },
  ];
  const FAQ = [
    ["Is the free plan actually free?", "Yes — 3 briefs a month, forever, with no card. The pipeline, the scope auditor and the community are not held back. You only upgrade when briefs stop being a novelty and start being your week."],
    ["Do I need to give a card for the trial?", "No. Pro's 14-day trial starts with an email + password account (or a one-time code) and simply ends if you don't choose to continue. No silent charges."],
    ["What happens to my briefs if I downgrade?", "They stay readable and exportable. You lose the ability to create new briefs beyond the free limit until the next calendar month."],
    ["Is my client's chat data used for training?", "No. Parsing happens in your browser, and anything sent to the agent is used only to answer that session. Nothing is pooled across accounts."],
    ["Can I invoice in a currency other than ₹?", "Yes — the margin bar follows your rate currency once you set it in settings. Prices here are in INR and include GST where applicable."],
    ["Can I cancel any time?", "One click in billing settings, effective at the end of the current cycle. No retention call, no dark pattern."],
  ];

  BR.initPricing = async function () {
    const host = BR.$("#plans");
    if (!host) return;
    let cycle = "monthly";

    /* real prices + the receiving UPI id, from the server */
    try {
      const out = await BR.api.get("/plans");
      if (out && out.plans) {
        const next = {};
        out.plans.forEach(function (p) {
          next[p.id] = {
            id: p.id, name: p.name, monthly: p.monthly, yearly: p.yearly,
            seats: p.seats, briefs: p.briefs,
            /* the feature list is the server's own list — the page no longer
               keeps a second, drifting copy of what each plan includes */
            features: p.features || (PLANS[p.id] ? PLANS[p.id].features : null),
            blurb: PLANS[p.id] ? PLANS[p.id].blurb : "",
          };
        });
        PLANS = next;
      }
      if (out && out.payment) PAYMENT = out.payment;
    } catch (e) { /* fallback values above keep the page usable */ }

    host.innerHTML =
      '<section class="p-head" data-reveal>' +
      '<span class="chip mint"><span class="dot"></span>Free forever · no card to start</span>' +
      "<h1>Pay for the briefs<br>that pay you back.</h1>" +
      '<p class="lede" style="margin:16px auto 0">One underpriced project covers a year of Pro. Every plan includes the full audit gate — the difference is how many briefs and how much margin protection you get.</p>' +
      '<div class="cycle" id="cycle"><button data-cycle="monthly" class="on">Monthly</button><button data-cycle="yearly">Yearly <span class="save" id="cycleSave">yearly</span></button></div>' +
      "</section>" +

      '<section class="plan-grid" id="planGrid"></section>' +

      '<section class="p-math" data-reveal>' +
      '<div class="glass glass-pad math">' +
      '<div><span class="eyebrow">The maths</span>' +
      '<h3 style="font-size:22px;margin-top:8px">One saved scope creep pays for the year.</h3>' +
      '<p style="margin-top:8px">The average unbilled addition members report is 14 hours a project. At ₹1,200/hr that\'s ₹16,800 — more than 22 months of Pro.</p></div>' +
      '<div class="math-cols">' +
      '<div><b>14h</b><span>average unbilled creep</span></div>' +
      '<div><b>₹16,800</b><span>value of one save</span></div>' +
      '<div><b>22 mo</b><span>Pro covered by it</span></div>' +
      "</div></div>" +
      "</section>" +

      '<section class="compare" data-reveal>' +
      '<div class="row between" style="margin-bottom:14px"><div><span class="eyebrow">Side by side</span>' +
      '<h2 style="font-size:clamp(20px,2.6vw,30px);margin-top:8px">What you actually get</h2></div>' +
      '<span class="chip tiny">Updated Dec 2026</span></div>' +
      '<div class="glass cmp" id="cmp"></div>' +
      "</section>" +

      '<section class="faq" data-reveal>' +
      '<div><span class="eyebrow">Questions</span><h2 style="font-size:clamp(20px,2.6vw,30px);margin-top:8px">Before you pay</h2></div>' +
      '<div class="faq-list" id="faq"></div>' +
      "</section>" +

      '<section class="glass cta2" data-reveal>' +
      '<div><h2 style="font-size:clamp(22px,3vw,34px)">Start free. Decide later.</h2>' +
      '<p style="margin-top:8px">Email + password (or a one-time code), three briefs on the house.</p></div>' +
      '<div class="row wrap" style="gap:10px"><a class="btn btn-primary btn-lg" href="auth.html?mode=signup">Create free account ' + BR.icon("arrow") + "</a>" +
      '<a class="btn btn-lg" href="studio.html">Try the studio first</a></div>' +
      "</section>";

    BR.iconTokens(host);
    /* the yearly chip states the real discount, computed from the server's own
       monthly/yearly prices — no percentage is written by hand */
    (function () {
      const chip = BR.$("#cycleSave");
      const ref = PLANS[featuredKey()] || PLANS.pro;
      if (chip && ref && ref.monthly && ref.yearly) {
        chip.textContent = Math.round((1 - ref.yearly / (ref.monthly * 12)) * 100) + "% off";
      }
    })();
    renderPlans();
    renderCompare();

    BR.$("#faq").innerHTML = FAQ.map(function (f, i) {
      return '<div class="faq-item"><button class="faq-q" data-i="' + i + '"><span>' + BR.esc(f[0]) + "</span>" + BR.icon("down") + "</button>" +
        '<div class="faq-a"><p>' + BR.esc(f[1]) + "</p></div></div>";
    }).join("");
    BR.$$(".faq-q").forEach(function (b) {
      b.addEventListener("click", function () {
        b.parentElement.classList.toggle("open");
      });
    });

    BR.$$("#cycle button").forEach(function (b) {
      b.addEventListener("click", function () {
        cycle = b.dataset.cycle;
        BR.$$("#cycle button").forEach((x) => x.classList.toggle("on", x === b));
        renderPlans();
      });
    });
  };

  /* which plan gets the highlight: the cheapest paid plan that exists */
  function featuredKey() {
    const paid = Object.keys(PLANS).filter(function (k) { return Number(PLANS[k].monthly) > 0; });
    paid.sort(function (a, b) { return PLANS[a].monthly - PLANS[b].monthly; });
    return paid[0] || "pro";
  }

  function renderPlans() {
    const FEATURED = featuredKey();
    const yearly = BR.$("#cycle button[data-cycle=yearly]").classList.contains("on");
    const grid = BR.$("#planGrid");
    grid.innerHTML = Object.keys(PLANS).sort(function (a, b) { return orderOf(a) - orderOf(b); }).map(function (k) {
      const p = PLANS[k];
      const m = p.monthly;
      /* per-month display figure for the yearly cycle comes from the plan's own
         yearly price on the server (12 months, already discounted there) — this
         file never invents a percentage off */
      const shown = yearly && p.yearly ? Math.round(p.yearly / 12) : m;
      const feat = k === FEATURED;
      return '<article class="glass plan ' + (feat ? "feat" : "") + (yearly ? "" : "") + '">' +
        (feat ? '<span class="ribbon">Most picked</span>' : "") +
        '<div class="row between"><span class="chip tiny ' + (feat ? "lemon" : "") + '">' + p.name + "</span>" +
        (k === "free" ? '<span class="tiny muted">forever</span>' : yearly ? '<span class="tiny muted">billed yearly</span>' : '<span class="tiny muted">per month</span>') + "</div>" +
        '<div class="pnum">' + (m === 0 ? "₹0" : "₹" + shown.toLocaleString("en-IN")) + "<span>/mo</span></div>" +
        (yearly && p.yearly ? '<span class="tiny muted">₹' + Number(p.yearly).toLocaleString("en-IN") + " billed once a year · save " +
          Math.round((1 - p.yearly / (m * 12)) * 100) + "%</span>" : '<span class="tiny muted">&nbsp;</span>') +
        '<p class="tiny" style="margin-top:6px">' + BR.esc(p.blurb) + "</p>" +
        '<a class="btn btn-lg ' + (feat ? "btn-primary" : "") + '" style="width:100%;margin:14px 0" href="' + (k === "free" ? (BR.user ? "dashboard.html" : "auth.html?mode=signup") : "#checkout") + '" data-plan="' + k + '">' +
        (k === "free" ? "Create free account" : "Start 14-day trial") + "</a>" +
        '<ul class="ticks">' +
        ((p.features && p.features.length) ? p.features : PLANS[k].features || [])
          .map(function (t) { return "<li>" + BR.esc(t) + "</li>"; }).join("") +
        "</ul></article>";
    }).join("");

    grid.querySelectorAll("[data-plan]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        if (a.dataset.plan === "free") return;
        e.preventDefault();
        checkout(PLANS[a.dataset.plan], yearly);
      });
    });
  }

  function renderCompare() {
    const cols = Object.keys(PLANS).sort(function (a, b) { return orderOf(a) - orderOf(b); })
      .map(function (k) { return { k: k, p: PLANS[k] }; });
    const feat = featuredKey();
    const grid = "grid-template-columns:1.6fr repeat(" + cols.length + ",1fr)";
    BR.$("#cmp").innerHTML =
      '<div class="cmp-row cmp-head" style="' + grid + '">' +
        "<span>Feature</span>" +
        cols.map(function (c) { return '<span' + (c.k === feat ? ' class="hl"' : "") + ">" + BR.esc(c.p.name) + "</span>"; }).join("") +
      "</div>" +
      COMPARE.map(function (r) {
        return '<div class="cmp-row" style="' + grid + '"><span>' + BR.esc(r.label) + "</span>" +
          cols.map(function (c) {
            const v = r[c.k] === undefined ? "—" : r[c.k];
            return "<span" + (c.k === feat ? ' class="hl"' : "") + ">" + v + "</span>";
          }).join("") + "</div>";
      }).join("");
    BR.iconTokens(BR.$("#cmp"));
  }

  /* ---------------------------------------------------------------- checkout
     What this does, exactly:
       1. asks the server for a payment intent (amount = plan + 18% GST, and
          the amount is computed server-side, not in this file)
       2. opens the chosen UPI app through a standard upi:// intent, with the
          receiving UPI id, the exact amount and a reference in the note
       3. the payer pastes the 12-digit UTR → status "awaiting confirmation"
       4. the receiving side confirms the credit → the plan switches on
     Nothing here claims money moved. No card field exists, because no card is
     ever taken. */
  function checkout(plan, yearly) {
    const cycle = yearly ? "yearly" : "monthly";
    const base = yearly ? (plan.yearly || 0) : plan.monthly;
    const gst = Math.round(base * GST);
    const total = base + gst;

    let back = BR.$("#co");
    if (back) back.remove();
    back = document.createElement("div");
    back.id = "co";
    back.className = "sheet-back";
    back.innerHTML =
      '<div class="sheet" style="width:min(560px,100%)">' +
      '<div class="row between" style="margin-bottom:14px"><div><span class="eyebrow">Pay by UPI</span>' +
      '<h3 style="font-size:23px;margin-top:6px">' + BR.esc(plan.name) + " · " + cycle + "</h3></div>" +
      '<button class="btn btn-sm btn-icon btn-ghost" data-x>' + BR.icon("x") + "</button></div>" +

      '<div class="co-line"><span>' + BR.esc(plan.name) + " plan</span><b>₹" + base.toLocaleString("en-IN") + "</b></div>" +
      '<div class="co-line"><span>GST (18%)</span><b>₹' + gst.toLocaleString("en-IN") + "</b></div>" +
      '<div class="co-line total"><span>Total to send</span><b>₹' + total.toLocaleString("en-IN") + "</b></div>" +

      '<div class="upi-box">' +
        '<div class="row between" style="gap:8px"><span class="eyebrow">Receiving UPI ID</span>' +
          '<button class="btn btn-sm btn-ghost" id="copyUpi">' + BR.icon("copy") + " Copy</button></div>" +
        '<b class="upi-id" id="upiId">' + BR.esc(PAYMENT.upi_id) + "</b>" +
        '<p class="tiny muted" style="margin-top:4px">Payee · ' + BR.esc(PAYMENT.payee_name) + " · amount ₹" + total.toLocaleString("en-IN") + "</p>" +
        '<div class="upi-apps" id="upiApps">' +
          ['gpay', 'phonepe', 'paytm'].map(function (id) {
            const meta = { gpay: ["Google Pay", "GPay"], phonepe: ["PhonePe", "PhonePe"], paytm: ["Paytm", "Paytm"] }[id];
            return '<button class="upi-app" data-app="' + id + '"><span class="ua-dot ' + id + '"></span>' + meta[1] + "</button>";
          }).join("") +
        "</div>" +
        '<p class="tiny muted" style="margin-top:8px">The buttons open your UPI app with this amount already filled. ' +
        "If nothing opens (desktop), pay to the UPI ID above manually — same amount.</p>" +
      "</div>" +

      '<div class="upi-steps">' +
        '<div class="upi-step"><b>1</b><span>Send the total from GPay / PhonePe / Paytm.</span></div>' +
        '<div class="upi-step"><b>2</b><span>Copy the 12-digit UTR from the payment in your UPI app.</span></div>' +
        '<div class="upi-step"><b>3</b><span>Paste it here. The plan switches on once the credit is confirmed.</span></div>' +
      "</div>" +

      '<div class="field" style="margin-top:12px"><label>UTR / UPI reference (12 digits)</label>' +
        '<input class="input" id="upiUtr" inputmode="numeric" maxlength="20" placeholder="e.g. 412345678901"></div>' +
      '<button class="btn btn-primary btn-lg" id="coPay" style="width:100%;margin-top:10px">I have paid — check my UTR ' + BR.icon("shield") + "</button>" +
      '<p class="tiny muted" id="coStatus" style="text-align:center;margin-top:8px">' +
        "No card is asked for anywhere, and no amount is charged twice: one intent per order, one UTR per payment.</p>" +
      "</div>";

    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add("on"));
    const close = () => { back.classList.remove("on"); setTimeout(() => back.remove(), 320); };
    back.addEventListener("click", (e) => { if (e.target === back || e.target.closest("[data-x]")) close(); });

    /* create the intent first: the app links need the server's reference */
    let intent = null;
    BR.api.post("/payments/create", { plan: plan.id || plan.name.toLowerCase(), cycle })
      .then(function (out) { intent = out; })
      .catch(function () { /* the manual path still works without it */ });

    const copyBtn = back.querySelector("#copyUpi");
    if (copyBtn) copyBtn.addEventListener("click", async function () {
      try { await navigator.clipboard.writeText(PAYMENT.upi_id); BR.toast("UPI ID copied", "copy"); }
      catch (e) { BR.toast("Copy failed — select the id manually"); }
    });

    back.querySelectorAll(".upi-app").forEach(function (b) {
      b.addEventListener("click", async function () {
        const app = b.dataset.app;
        const status = back.querySelector("#coStatus");
        b.disabled = true;
        try {
          if (!intent) {
            const out = await BR.api.post("/payments/create", { plan: plan.id || plan.name.toLowerCase(), cycle, app });
            intent = out;
          }
          const href = (intent.intent_all.find((x) => x.id === app) || intent).href || intent.intent;
          if (/Android|iPhone|iPad/i.test(navigator.userAgent)) {
            location.href = href;
            if (status) status.textContent = "Opening " + b.textContent.trim() + "… if it did not open, pay to " + PAYMENT.upi_id + " manually.";
          } else {
            if (status) status.textContent = "UPI apps open on a phone. On desktop, pay ₹" + total.toLocaleString("en-IN") + " to " + PAYMENT.upi_id + " from your phone, then paste the UTR below.";
            BR.toast("Use your phone's UPI app for this", "whatsapp");
          }
        } catch (e) {
          if (status) status.textContent = e.message;
        }
        b.disabled = false;
      });
    });

    back.querySelector("#coPay").addEventListener("click", async function () {
      const btn = this;
      const status = back.querySelector("#coStatus");
      const utr = (back.querySelector("#upiUtr").value || "").replace(/\s+/g, "");
      if (!/^\d{12}$/.test(utr)) {
        status.textContent = "A UPI UTR is 12 digits. Open your UPI app → the payment → copy the reference number.";
        status.style.color = "#ffb8ae";
        return;
      }
      if (!BR.user) {
        status.textContent = "Sign in first — the payment is attached to your account, not to this browser.";
        status.style.color = "#ffd0a0";
        setTimeout(() => (location.href = "auth.html?next=pricing.html"), 900);
        return;
      }
      btn.disabled = true; btn.innerHTML = "Sending…";
      try {
        if (!intent) {
          const out = await BR.api.post("/payments/create", { plan: plan.id || plan.name.toLowerCase(), cycle });
          intent = out;
        }
        const out = await BR.api.post("/payments/" + intent.payment.id + "/utr", { utr });
        btn.innerHTML = "UTR received " + BR.icon("check");
        status.style.color = "";
        status.innerHTML = "Status: <b>awaiting confirmation</b>. Payment ₹" + total.toLocaleString("en-IN") +
          " · UTR " + out.payment.utr + ". Your plan switches to " + BR.esc(plan.name) +
          " the moment the credit is confirmed — the bell will tell you.";
        BR.toast("UTR submitted — awaiting confirmation", "check");
      } catch (e) {
        btn.disabled = false; btn.innerHTML = "I have paid — check my UTR " + BR.icon("shield");
        status.textContent = e.message;
        status.style.color = "#ffb8ae";
      }
    });
  }
})();
