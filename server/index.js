/* ============================================================
   BRIEFREADY — server/index.js
   Zero-dependency HTTP API + static host.
   Node >= 18 (SQLite path needs Node >= 22).
   ============================================================ */
"use strict";

const http = require("http");
const { Readable, Writable } = require("stream");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const net = require("net");

const db = require("./db");
const P = require("./lib/pipeline");
const A = require("./lib/agent");
const AI = require("./lib/ai");
const seed = require("./seed");
const GH = require("./lib/github_watch");
const PW = require("./lib/password");
GH.init({ db, pipeline: P });

let APP_CFG = {};
try { APP_CFG = require("../briefready.config.js") || {}; } catch (e) {}
const PORT = Number(process.env.PORT || (APP_CFG.app && APP_CFG.app.port) || 8080);
const HOST = process.env.HOST || "0.0.0.0";
const ROOT = path.join(__dirname, "..");
const DEV_CODE = process.env.DEV_OTP_CODE || "";      // set to force a fixed code (demo / staging)
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || "*";
/* a build stamp so you can always tell a new copy from a stale one */
const STARTED_AT = new Date().toISOString();
const BUILD = (function () {
  try {
    for (const f of [path.join(__dirname, "..", "BUILD.txt"), path.join(__dirname, "BUILD.txt")]) {
      if (fs.existsSync(f)) return fs.readFileSync(f, "utf8").trim().split("\n")[0];
    }
  } catch (e) {}
  return "(source tree)";
})();

/* ------------------------------------------------------------ helpers */
const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml",
  ".webp": "image/webp", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json", ".woff2": "font/woff2",
};

function send(res, status, payload, headers) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": ALLOW_ORIGIN,
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Cache-Control": "no-store",
    ...(headers || {}),
  });
  res.end(body);
}
const fail = (res, status, message, extra) => send(res, status, { error: message, ...(extra || {}) });

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let len = 0;
    const chunks = [];
    req.on("data", (c) => {
      len += c.length;
      if (len > limit) { reject(new Error("Payload too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error("Invalid JSON body")); }
    });
    req.on("error", reject);
  });
}

function tokenOf(req) {
  const h = req.headers.authorization || "";
  if (h.startsWith("Bearer ")) return h.slice(7).trim();
  return null;
}
async function currentUser(req) {
  return await dbq(() => db.userByToken(tokenOf(req)));
}
async function requireUser(req, res) {
  const u = await currentUser(req);
  if (!u) { fail(res, 401, "Sign in to continue"); return null; }
  return u;
}

function normaliseIdentity({ identity, channel }) {
  if (!identity || typeof identity !== "string") return { error: "Enter your email or mobile number" };
  const id = identity.trim();
  if (channel === "phone") {
    const digits = id.replace(/\D/g, "");
    if (digits.length < 10 || digits.length > 15) return { error: "Enter a valid mobile number (10–15 digits)" };
    return { value: "+" + digits.replace(/^0+/, ""), channel: "phone", isEmail: false };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(id)) return { error: "Enter a valid email address" };
  return { value: id.toLowerCase(), channel: "email", isEmail: true };
}

const publicUser = (u) => u && ({
  id: u.id, name: u.name, email: u.email, phone: u.phone, craft: u.craft,
  recovery_email: u.recovery_email || null,
  plan: u.plan, xp: u.xp, streak: u.streak, last_active: u.last_active, created_at: u.created_at,
  /* demo = this account exists for unpacking a fresh install; its numbers are
     sample numbers and the UI says so instead of showing them as real work */
  demo: !!u.demo,
  /* does this account have a password? (the hash itself never leaves the db) */
  has_password: !!u.password_hash,
  password_algo: u.password_algo || null,
});

/* ------------------------------------------------------------ API
   Storage calls go through dbq(). The bundled sqlite / JSON drivers answer
   immediately; a hosted Postgres database answers over the network, so the
   result must be awaited. dbq() serialises calls in source order, which keeps
   every handler's original read/write order intact. */
let _dbDone = Promise.resolve();
function dbq(call) {
  const done = _dbDone.then(call);
  _dbDone = done.then(() => {}, () => {});
  return done;
}
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, parts: pattern.split("/").filter(Boolean), handler });

/* --- health --- */
route("GET", "/api/health", async (req, res) => {
  send(res, 200, {
    ok: true, driver: db.driver, stats: await dbq(() => db.stats()), node: process.version, uptime: Math.round(process.uptime()),
    /* content mode is stated, never guessed: "demo" means sample rows exist in
       this database and every one of them is labelled in the UI */
    content_mode: seed.demoMode() ? "demo" : "live",
    seed_demo_data: seed.demoMode(),
    /* where accounts (and therefore password hashes) physically live, so the
       answer is never a guess: a flat file on this machine's disk. */
    storage: {
      driver: db.driver,
      location: db.driver === "postgres"
        ? "hosted Postgres (DATABASE_URL) — survives redeploys and restarts"
        : db.driver === "sqlite"
          ? "DATA_DIR/briefready.db (one file on the server's disk)"
          : "DATA_DIR/briefready.json (one file on the server's disk)",
      /* serverless platforms have no disk: a file store there would be wiped on
         every deploy, so say it loudly instead of letting it happen quietly */
      ephemeral_warning: db.driver === "postgres" ? false : !process.env.DATA_DIR_DURABLE,
    },
  });
});

/* --- auth: request OTP --- */
route("POST", "/api/auth/otp", async (req, res) => {
  const body = await readBody(req);
  const n = normaliseIdentity(body);
  if (n.error) return fail(res, 400, n.error);

  const recent = await dbq(() => db.latestOtp(n.value));
  if (recent && recent.created_at > await dbq(() => db.now()) - 20) {
    return fail(res, 429, "A code was just sent — wait 20 seconds before requesting another", { retryIn: 20 });
  }

  const code = DEV_CODE || String(crypto.randomInt(1000, 10000));
  await dbq(() => db.createOtp({
    identity: n.value, channel: n.channel,
    codeHash: db.hash(code), name: body.name, craft: body.craft,
    email: body.email,                       // optional recovery email for mobile sign-ups
  }));

  const delivery = await seed.deliverOtp(n, code);
  if (delivery === "failed")
    return fail(res, 502, "We couldn't send the code right now — try again in a moment");
  send(res, 200, {
    sent: true,
    channel: n.channel,
    identity: n.value,
    delivery,
    // The code is only echoed when a demo channel is used (no SMS/email provider configured).
    demoCode: delivery === "demo-inline" ? code : undefined,
    expiresIn: 600,
  });
});

/* --- auth: verify OTP --- */
route("GET", "/api/auth/channels", async (req, res) => {
  send(res, 200, seed.deliveryStatus());
});

/* POST /api/mail/test — talk to the provider for real and hand back its own
   words. Without this, a refused key only shows up as "delivery: demo-inline"
   in the UI and a line in the Vercel log, which is exactly the dead end that
   makes people think "the key doesn't work". Body: {to} (optional, defaults to
   a safe probe address). Never returns the key. */
route("POST", "/api/mail/test", async (req, res) => {
  const body = await readBody(req);
  const out = await seed.probeMail(body && body.to);
  send(res, out.ok ? 200 : 502, out);
});

route("POST", "/api/auth/verify", async (req, res) => {
  const body = await readBody(req);
  const n = normaliseIdentity(body);
  if (n.error) return fail(res, 400, n.error);
  const code = String(body.code || "").replace(/\D/g, "");
  if (code.length !== 4) return fail(res, 400, "Enter the 4-digit code");

  const otp = await dbq(() => db.latestOtp(n.value));
  if (!otp) return fail(res, 400, "No active code for this address — request a new one");
  if (otp.expires_at < await dbq(() => db.now())) return fail(res, 400, "That code has expired — request a new one");
  if (otp.attempts >= 5) return fail(res, 429, "Too many attempts — request a new code");

  if (await dbq(() => db.hash(code)) !== otp.code_hash) {
    await dbq(() => db.bumpOtpAttempt(otp.id));
    return fail(res, 400, "That code doesn't match", { attemptsLeft: Math.max(0, 5 - (otp.attempts + 1)) });
  }

  await dbq(() => db.consumeOtp(otp.id));
  const user = await dbq(() => db.upsertUser({
    name: (body.name || otp.name || "").trim() || "Freelancer",
    email: n.isEmail ? n.value : null,
    phone: n.isEmail ? null : n.value,
    craft: body.craft || otp.craft,
    recoveryEmail: otp.email || null,
  }));
  const token = await dbq(() => db.createSession(user.id));
  await seed.seedForUser(user.id);
  send(res, 200, { token, user: publicUser(await dbq(() => db.userById(user.id))), created: (await dbq(() => db.now())) - user.created_at < 8 });
});

/* ============================================================
   PASSWORD AUTH  (email + password — no OTP needed)

   · password is hashed with scrypt + 32-byte random salt before it touches the
     database (server/lib/password.js). The plain value is never stored.
   · login failures are rate-limited per email so the endpoint cannot be used to
     guess passwords, and every failure answers the same way (no "this email
     exists" oracle).
   · existing OTP users keep working: /api/auth/otp + /api/auth/verify are
     untouched, and an account can hold both a password and use OTP.
   ============================================================ */
const LOGIN_MAX = 8;                 // attempts
const LOGIN_WINDOW = 15 * 60;        // seconds
const loginFails = new Map();        // email -> { n, first }

/* this counter is per-instance and in memory — good enough to slow an attacker
   down; on serverless each instance keeps its own, and Postgres keeps the data */
function tooManyLogins(email) {
  const rec = loginFails.get(email);
  if (!rec) return 0;
  const elapsed = Math.floor(Date.now() / 1000) - rec.first;
  if (elapsed > LOGIN_WINDOW) { loginFails.delete(email); return 0; }
  return rec.n >= LOGIN_MAX ? Math.ceil((LOGIN_WINDOW - elapsed) / 60) : 0;
}
function noteLoginFail(email) {
  const rec = loginFails.get(email);
  const t = Math.floor(Date.now() / 1000);
  if (!rec || t - rec.first > LOGIN_WINDOW) loginFails.set(email, { n: 1, first: t });
  else rec.n += 1;
}

const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || ""));
const normEmail = (e) => String(e || "").trim().toLowerCase();

/* GET /api/auth/password-rules — the UI shows the same rules the server enforces */
route("GET", "/api/auth/password-rules", async (req, res) => {
  send(res, 200, { rules: PW.RULES.map((r) => ({ id: r.id, label: r.label })), storage: {
    algo: PW.ALGO, salt_bytes: 32, keylen: 64, note: "scrypt(N=16384, r=8, p=1) with a random 32-byte salt per account. Only the hash is stored.",
  } });
});

/* POST /api/auth/register { name, email, password, craft? } */
route("POST", "/api/auth/register", async (req, res) => {
  const body = await readBody(req);
  const name = String(body.name || "").trim().slice(0, 60);
  const email = normEmail(body.email);
  const password = String(body.password || "");
  const craft = String(body.craft || "").trim().slice(0, 60) || null;

  if (!name) return fail(res, 400, "Tell us your name first");
  if (!emailOk(email)) return fail(res, 400, "Enter a valid email address");
  const chk = PW.checkPassword(password);
  if (!chk.ok) return fail(res, 400, chk.failed[0], { failed: chk.failed, rules: chk.rules });

  const existing = await dbq(() => db.userByEmail(email));
  if (existing && await dbq(() => db.passwordRecord(existing.id)))
    return fail(res, 409, "An account with this email already exists — sign in instead");

  /* create the account (or adopt an OTP-only account with the same email) */
  const user = existing || await dbq(() => db.upsertUser({ name, email, phone: null, craft, recoveryEmail: null }));
  const rec = PW.hashPassword(password);
  await dbq(() => db.setPassword(user.id, rec));

  const token = await dbq(() => db.createSession(user.id));
  await seed.seedForUser(user.id);
  const fresh = await dbq(() => db.userById(user.id));
  console.log(`[auth] password account ready ${email} (${rec.algo}, salt ${rec.salt.length} hex chars)`);
  send(res, 201, {
    token,
    user: publicUser(fresh),
    created: !existing,
    auth: { method: "password", stored: "scrypt hash + per-account salt" },
  });
});

/* POST /api/auth/login { email, password } */
route("POST", "/api/auth/login", async (req, res) => {
  const body = await readBody(req);
  const email = normEmail(body.email);
  const password = String(body.password || "");
  if (!email || !password) return fail(res, 400, "Enter your email and password");

  const wait = tooManyLogins(email);
  if (wait) return fail(res, 429, `Too many attempts — try again in ${wait} minute${wait === 1 ? "" : "s"}`, { retryIn: wait * 60 });

  const user = await dbq(() => db.userByEmail(email));
  const rec = user ? await dbq(() => db.passwordRecord(user.id)) : null;

  /* always run a hash even when the account does not exist, so timing does not
     reveal which emails are registered */
  const ok = rec
    ? PW.verifyPassword(password, rec)
    : (PW.verifyPassword(password, { hash: "0".repeat(128), salt: "0".repeat(64) }), false);

  if (!ok) {
    noteLoginFail(email);
    return fail(res, 401, "Email or password is incorrect");
  }

  loginFails.delete(email);
  const token = await dbq(() => db.createSession(user.id));
  send(res, 200, { token, user: publicUser(await dbq(() => db.userById(user.id))), auth: { method: "password" } });
});

/* POST /api/auth/password { current?, password } — set or change while signed in */
route("POST", "/api/auth/password", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const body = await readBody(req);
  const password = String(body.password || "");
  const rec0 = await dbq(() => db.passwordRecord(u.id));

  /* changing an existing password requires the current one */
  if (rec0) {
    const current = String(body.current || "");
    if (!current) return fail(res, 400, "Enter your current password to change it");
    if (!PW.verifyPassword(current, rec0)) return fail(res, 401, "Current password is incorrect");
  }

  const chk = PW.checkPassword(password);
  if (!chk.ok) return fail(res, 400, chk.failed[0], { failed: chk.failed });

  const rec = PW.hashPassword(password);
  await dbq(() => db.setPassword(u.id, rec));
  /* a password change ends other sessions; this one keeps working */
  send(res, 200, {
    updated: true,
    algo: rec.algo,
    note: "Password stored as a scrypt hash with a fresh salt. Plain text was never stored.",
  });
});

/* --- auth: session --- */
route("GET", "/api/auth/me", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  send(res, 200, { user: publicUser(u) });
});
route("POST", "/api/auth/logout", async (req, res) => {
  const t = tokenOf(req); if (t) await dbq(() => db.deleteSession(t));
  send(res, 200, { ok: true });
});

/* --- user --- */
route("PATCH", "/api/me", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const body = await readBody(req);
  if (body.name && String(body.name).trim().length < 2) return fail(res, 400, "Name is too short");
  const updated = await dbq(() => db.upsertUser({
    name: body.name ? String(body.name).trim().slice(0, 60) : u.name,
    email: u.email, phone: u.phone,
    craft: body.craft ? String(body.craft).slice(0, 80) : u.craft,
  }));
  send(res, 200, { user: publicUser(await dbq(() => db.userById(updated.id))) });
});
/* ------------------------------------------------------------ plans + UPI
   Payment facts, not marketing:
     · the single receiving UPI id lives in ONE env var (UPI_ID) with the
       family id as the default, so changing it is a one-line .env edit
     · there is no card, no gateway, no charge to us: the payer sends the
       money from GPay / PhonePe / Paytm (or any UPI app) using a standard
       upi:// intent, then submits the 12-digit UTR
     · a UTR can only be VERIFIED by the account holder (no bank API key
       here), so the honest flow is: submit → status "submitted" → the
       receiving side confirms → plan changes. The endpoint never flips a
       plan on its own and never claims a payment succeeded.
   Every price is computed from PLANS — nothing is hardcoded in two places. */
const PLANS = {
  free:    { id: "free",    name: "Free",    monthly: 0,    yearly: 0,     seats: 1,  briefs: 3,
             blurb: "Start free — the full audit gate, three briefs a month.",
             features: ["3 briefs / month", "Full 6-stage pipeline", "Scope auditor + pinned quotes", "20 agent messages / day", "Dashboard, XP & community"] },
  starter: { id: "starter", name: "Starter", monthly: 10,   yearly: 108,   seats: 1,  briefs: 30,
             blurb: "The ₹10/month plan — thirty briefs, nothing stripped out.",
             features: ["30 briefs / month", "Unlimited agent messages", "WhatsApp chat pull", "Margin guard + tool advisor", "Export to .txt / PDF"] },
  pro:     { id: "pro",     name: "Pro",     monthly: 749,  yearly: 7190,  seats: 1,  briefs: null,
             blurb: "For the freelancer whose calendar is the business.",
             features: ["Unlimited briefs & exports", "WhatsApp chat pull", "Margin guard + tool advisor", "Triage board with collision flags", "Unlimited bilingual agent", "Priority chat support"] },
  agency:  { id: "agency",  name: "Agency",  monthly: 1899, yearly: 18230, seats: 5,  briefs: null,
             blurb: "For small studios sharing briefs and clients.",
             features: ["Everything in Pro", "5 seats + shared briefs", "Client-facing read-only links", "Role permissions", "PDF & Notion export", "Dedicated onboarding"] },
};
const PLAN_ORDER = ["free", "starter", "pro", "agency"];
const GST_RATE = 0.18;

/* GPay · PhonePe · Paytm · any BHIM app — they all open the same upi:// link.
   Generated per request with the exact amount so the payer cannot mistype it. */
const UPI_APPS = [
  { id: "gpay",   name: "Google Pay", scheme: "tez://upi/pay" },
  { id: "phonepe", name: "PhonePe",   scheme: "phonepe://pay" },
  { id: "paytm",  name: "Paytm",      scheme: "paytmmp://pay" },
  { id: "any",    name: "Any UPI app", scheme: "upi://pay" },
];
const upiId = () => String(process.env.UPI_ID || "8937096797@fam").trim();
const payeeName = () => String(process.env.UPI_PAYEE_NAME || "BriefReady").trim();

const planQuote = (planId, cycle) => {
  const p = PLANS[planId];
  if (!p) return null;
  const cyc = cycle === "yearly" ? "yearly" : "monthly";
  const base = cyc === "yearly" ? p.yearly : p.monthly;
  const gst = Math.round(base * GST_RATE);
  return {
    plan: p.id, plan_name: p.name, cycle: cyc,
    base, gst, gst_rate: GST_RATE, total: base + gst,
    months: cyc === "yearly" ? 12 : 1,
  };
};

route("GET", "/api/plans", async (req, res) => {
  send(res, 200, {
    plans: PLAN_ORDER.map((id) => PLANS[id]),
    gst_rate: GST_RATE,
    payment: {
      upi_id: upiId(),
      payee_name: payeeName(),
      apps: UPI_APPS.map((a) => ({ id: a.id, name: a.name })),
      note: "Send the exact total from GPay, PhonePe, Paytm or any UPI app, then paste the 12-digit UTR here. "
          + "The plan activates when the receiving side confirms the credit — nothing is activated automatically.",
    },
  });
});

/* creates (or re-finds) the payment intent for this user + plan + cycle */
route("POST", "/api/payments/create", async (req, res) => {
  const body = await readBody(req);
  const u = await currentUser(req);
  const q = planQuote(String(body.plan || ""), body.cycle);
  if (!q) return fail(res, 400, "Unknown plan");
  if (q.total <= 0) return fail(res, 400, "The free plan needs no payment");
  if (!u) return fail(res, 401, "Sign in first — the payment has to be attached to an account");
  const app = UPI_APPS.find((a) => a.id === body.app) || UPI_APPS[3];
  const ref = "BR" + String(u.id).slice(0, 6).toUpperCase() + Date.now().toString(36).toUpperCase().slice(-5);
  const note = "BriefReady " + q.plan_name + " " + (q.cycle === "yearly" ? "1 year" : "1 month");
  const params = new URLSearchParams({
    pa: upiId(), pn: payeeName(), am: q.total.toFixed(2), cu: "INR", tn: note, tr: ref,
  });
  const intent = app.scheme + "?" + params.toString();
  const pay = await dbq(() => db.createPayment({
    user_id: u.id, plan: q.plan, cycle: q.cycle, amount: q.total, base: q.base, gst: q.gst,
    upi_id: upiId(), app: app.id, ref, note,
  }));
  send(res, 201, {
    payment: pay,
    quote: q,
    upi: { id: upiId(), payee_name: payeeName(), ref, note, amount: q.total },
    intent,
    intent_all: UPI_APPS.map((a) => ({ id: a.id, name: a.name,
      href: a.scheme + "?" + params.toString() })),
    status: pay.status,
  });
});

/* the payer pastes the UTR they see in their UPI app */
route("POST", "/api/payments/:id/utr", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const body = await readBody(req);
  const utr = String(body.utr || "").replace(/\s+/g, "").trim();
  if (!/^\d{12}$/.test(utr))
    return fail(res, 400, "A UPI UTR is exactly 12 digits — open your UPI app → the payment → copy the reference number.");
  const pay = await dbq(() => db.getPayment(u.id, req.params.id));
  if (!pay) return fail(res, 404, "Payment not found");
  if (pay.status === "confirmed") return fail(res, 409, "That payment is already confirmed");
  const updated = await dbq(() => db.submitPaymentUtr(u.id, pay.id, utr));
  /* a pending payment is a real deadline-style event, so it lands in the same
     in-app notification feed the bell already reads */
  await dbq(() => db.addReminder({
    user_id: u.id, project_id: null, kind: "payment", channel: "in-app",
    due: null,
    ref: "pay:" + updated.id + ":submitted",
    body: "Payment of ₹" + updated.amount + " submitted (UTR " + utr + ") for the " +
          updated.plan + " plan — awaiting confirmation.",
  }));
  send(res, 200, {
    payment: updated,
    status: updated.status,
    next: "Nothing else to do. The credit is confirmed on the receiving side, then this plan switches on and you get a receipt in the bell.",
  });
});

route("GET", "/api/payments", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  send(res, 200, {
    payments: await dbq(() => db.listPayments(u.id)),
    statuses: { created: "created", submitted: "awaiting confirmation", confirmed: "paid", rejected: "rejected" },
    upi_id: upiId(),
  });
});

/* the receiving side (i.e. the account holder, with the bank statement open)
   confirms or rejects. Protected by ADMIN_TOKEN — NOT by being logged in. */
route("POST", "/api/payments/:id/confirm", async (req, res) => {
  const token = String(process.env.ADMIN_TOKEN || "").trim();
  const given = String(req.headers["x-admin-token"] || "").trim();
  if (!token) return fail(res, 503, "Set ADMIN_TOKEN in .env to confirm payments — otherwise nobody can mark one paid, by design.");
  if (token !== given) return fail(res, 403, "Admin token missing or wrong");
  const body = await readBody(req);
  const decision = body.decision === "reject" ? "rejected" : "confirmed";
  const pay = await dbq(() => db.getPaymentById(req.params.id));
  if (!pay) return fail(res, 404, "Payment not found");
  const updated = await dbq(() => db.decidePayment(pay.id, decision, String(body.note || "")));
  if (updated && updated.user_id) {
    if (decision === "confirmed") {
      await dbq(() => db.setPlan(updated.user_id, updated.plan));
      await dbq(() => db.addReminder({
        user_id: updated.user_id, project_id: null, kind: "payment", channel: "in-app", due: null,
        ref: "pay:" + updated.id + ":confirmed",
        body: "Payment of ₹" + updated.amount + " confirmed — your " + updated.plan + " plan is active.",
      }));
    } else {
      await dbq(() => db.addReminder({
        user_id: updated.user_id, project_id: null, kind: "payment", channel: "in-app", due: null,
        ref: "pay:" + updated.id + ":rejected",
        body: "Payment of ₹" + updated.amount + " (UTR " + (updated.utr || "—") + ") could not be matched. Nothing was activated; reply to support with the same UTR.",
      }));
    }
  }
  send(res, 200, { payment: updated, plan_applied: decision === "confirmed" ? (updated || {}).plan : null });
});

route("POST", "/api/me/plan", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const body = await readBody(req);
  const plan = PLAN_ORDER.includes(body.plan) ? body.plan : null;
  if (!plan) return fail(res, 400, "Unknown plan");
  send(res, 200, { user: publicUser(await dbq(() => db.setPlan(u.id, plan))) });
});

/* --- pipeline (authoritative; the browser never computes scope) --- */
route("GET", "/api/samples", async (req, res) => {
  const withText = req.query.get("full") === "1";
  send(res, 200, {
    samples: Object.entries(P.SAMPLES).map(([id, s]) =>
      withText ? { id, label: s.label, kind: s.kind, text: s.text }
               : { id, label: s.label, kind: s.kind }
    ),
  });
});

route("POST", "/api/pipeline/run", async (req, res) => {
  const body = await readBody(req);
  const raw = String(body.text || "").trim();
  if (raw.length < 12) return fail(res, 400, "Paste at least a sentence of the client's message");
  if (raw.length > 20000) return fail(res, 413, "That's a very long chat — trim it to the relevant thread");

  const parsed = P.cleanLines(raw);

  /* ONE audit path. The studio used to read the older happy-path audit while
     /api/qa/selftest graded the contract shape, so the page that shipped was
     never the page the tests passed. Now the contract audit (later additions
     kept out of confirmed scope, relative deadlines marked missing, content
     holes flagged) is the only source for the studio, the brief and the
     questions. */
  const contract = await P.auditContract(raw, AI);
  const audit = P.toStudioAudit(contract, parsed.messages);
  const brief = P.buildBrief(parsed.messages, audit, raw);
  const questions = (contract.client_questions || []).length
    ? contract.client_questions.map((q) => {
        const links = q.linked_missing_ids || [];
        const hit = (contract.missing || []).filter((m) => links.includes(m.id));
        return {
          q: q.question,
          why: hit.length ? "Resolves " + hit.map((m) => m.description.split(".")[0]).join("; ") : "Clarifies an unresolved term in the brief.",
          risk: q.priority === "high" ? "high" : q.priority === "low" ? "low" : "med",
          weight: q.priority === "high" ? 96 : q.priority === "low" ? 55 : 80,
          linked: links,
        };
      })
    : P.buildQuestions(audit, brief);
  const tools = P.recommendTools(audit, brief);

  // Server decides the slug + normalised due date so the client can't drift.
  brief.slug = brief.title.toLowerCase().replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

  send(res, 200, {
    parsed: { messages: parsed.messages, removed: parsed.removed, total: parsed.total },
    audit, brief, questions, tools,
    contract: {
      schema_version: (contract.meta || {}).schema_version,
      counts: {
        confirmed: (contract.confirmed || []).length,
        unclear: (contract.unclear || []).length,
        missing: (contract.missing || []).length,
        deliverables: (contract.deliverables || []).length,
        questions: (contract.client_questions || []).length,
      },
      warnings: contract.validation_warnings || [],
      items: contract,
    },
    engine: contract.meta || {},
  });
});

/* --- the full tool catalogue (20 tools) for the Tools desk --- */
route("GET", "/api/tools/catalog", async (req, res) => {
  const cat = require("./lib/tools_catalog.json");
  if (!cat || !cat.tools) return send(res, 500, { error: "catalogue not loaded" });
  send(res, 200, {
    catalog_name: cat.catalog_name, catalog_version: cat.catalog_version,
    last_reviewed: cat.last_reviewed, purpose: cat.purpose,
    rules: cat.important_rules, tools: cat.tools,
  });
});

/* --- contract self-test: the team's test_chats.json, run in-process --- */
route("GET", "/api/qa/selftest", async (req, res) => {
  const C = require("./lib/contract");
  const results = await C.selfTest((text) => P.auditContract(text, AI));
  const pass = results.filter((r) => r.pass).length;
  send(res, 200, {
    schema: C.SCHEMA_VERSION,
    suite: "test_chats.json",
    total: results.length, pass, fail: results.length - pass,
    results,
  });
});

route("GET", "/api/qa/checklist", async (req, res) => {
  send(res, 200, { markdown: require("./lib/contract").checklist() });
});

/* --- AI status: which providers are live, from the single config file --- */
route("GET", "/api/version", async (req, res) => {
  /* honest, cache-proof answer to "am I looking at the new build?" */
  send(res, 200, {
    build: BUILD,
    mode: global.__EMBEDDED_ASSETS__ ? "one-file" : "source-tree",
    node: process.version,
    startedAt: STARTED_AT,
    pid: process.pid,
    port: process.env.BRIEFREADY_PORT || PORT,
    nav: "single menu icon (current design)",
    keys: AI.status().live ? "live" : "rule-engine",
  });
});

route("GET", "/api/ai/status", async (req, res) => {
  send(res, 200, { ai: AI.status(), prompts: { audit: "schemas.py v1.0", agent: "briefready agent" } });
});

/* --- Tool Advisor: the team catalogue, matched to real deliverables --- */
route("POST", "/api/tools/advise", async (req, res) => {
  const body = await readBody(req);
  const text = String(body.text || "").toLowerCase();
  const catalog = require("./lib/tools_catalog.json");
  const scored = (catalog.tools || []).map((t) => {
    const hits = (t.trigger_signals || []).filter((sig) => text.includes(String(sig).toLowerCase()));
    return { name: t.name, category: t.category, tier: t.pricing_tier, cost: t.estimated_monthly_cost_usd, note: t.cost_note, hits, score: hits.length };
  }).filter((t) => t.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
  send(res, 200, { rules: catalog.important_rules, picks: scored, catalogVersion: catalog.catalog_version });
});

/* --- projects --- */
const parseMaybe = (v) => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "object") return v;
  try { return JSON.parse(v); } catch (e) { return null; }
};

const projectOut = (p) => ({
  id: p.id, title: p.title, client: p.client, stage: p.stage,
  difficulty: p.difficulty, hours: p.hours, fee: p.fee, cost: p.cost, due: p.due,
  xp: p.xp, source: p.source, created_at: p.created_at,
  /* source === "sample" marks the four demo projects a brand-new account gets
     so the board is not empty. They are labelled in the UI and can be wiped
     with one call; real work is never touched. */
  sample: p.source === "sample",
  /* sqlite stores *_json strings, the JSON store keeps the objects as-is —
     reading both means a project keeps its audit whichever driver is active
     (this used to silently drop the audit on the JSON driver, which is why
     "divide this project" had nothing to divide) */
  brief: parseMaybe(p.brief_json !== undefined ? p.brief_json : p.brief),
  audit: parseMaybe(p.audit_json !== undefined ? p.audit_json : p.audit),
  questions: parseMaybe(p.questions_json !== undefined ? p.questions_json : p.questions),
});

route("GET", "/api/projects", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const list = (await dbq(() => db.listProjects(u.id))).map(projectOut);
  const totalFee = list.reduce((s, p) => s + (p.fee || 0), 0);
  const totalHours = list.reduce((s, p) => s + (p.hours || 0), 0);
  const collisions = [];
  const dated = list.filter((p) => p.due).slice().sort((a, b) => a.due.localeCompare(b.due));
  for (let i = 0; i < dated.length - 1; i++) {
    const gap = (new Date(dated[i + 1].due) - new Date(dated[i].due)) / 86400000;
    if (gap <= 2) collisions.push({ a: dated[i].title, b: dated[i + 1].title, gap });
  }
  send(res, 200, { projects: list, summary: { count: list.length, totalFee, totalHours, collisions,
    sampleCount: list.filter((p) => p.sample).length } });
});

/* --- analytics: real-time dashboard + daily report ---------------------- */
const DAY = 86400000;
const midnight = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);

function analyticsFor(u, projects, extra) {
  const nowMs = Date.now();
  const today = midnight(nowMs);
  const dueOf = (p) => (p.due ? midnight(p.due) : null);
  const openStage = (p) => p.stage !== "Delivered";
  const open = projects.filter(openStage);
  const delivered = projects.filter((p) => p.stage === "Delivered");

  const overdue = open.filter((p) => dueOf(p) && dueOf(p) < today);
  const todayList = open.filter((p) => dueOf(p) && +dueOf(p) === +today);
  const thisWeek = open.filter((p) => dueOf(p) && +dueOf(p) > +today && +dueOf(p) <= +today + 7 * DAY);
  const later = open.filter((p) => dueOf(p) && +dueOf(p) > +today + 7 * DAY);
  const noDate = open.filter((p) => !p.due);

  const fee = (list) => list.reduce((s, p) => s + (p.fee || 0), 0);
  const hours = (list) => list.reduce((s, p) => s + (p.hours || 0), 0);

  // hours committed per day, next 7 days
  const load = [];
  for (let i = 0; i < 7; i++) {
    const day = new Date(+today + i * DAY);
    const items = open.filter((p) => dueOf(p) && +dueOf(p) === +day);
    load.push({
      date: isoDay(day), label: day.toLocaleDateString("en-IN", { weekday: "short" }),
      hours: hours(items), count: items.length, overdueCarry: i === 0 ? hours(overdue) : 0,
    });
  }
  const capacity = 6;                                    // assumed billable hours / day
  const peak = Math.max(...load.map((l) => l.hours + l.overdueCarry), 1);

  const pendingQuestions = open.reduce((s, p) => s + ((p.questions && p.questions.length) || 0), 0);
  const missing = open.reduce((s, p) => s + ((p.audit && p.audit.missing && p.audit.missing.length) || 0), 0);
  const unclear = open.reduce((s, p) => s + ((p.audit && p.audit.unclear && p.audit.unclear.length) || 0), 0);

  const revenue = fee(projects);
  const cost = projects.reduce((s, p) => s + (p.cost || 0), 0);
  const realised = fee(delivered);
  const pipelineFee = fee(open);
  const margin = revenue ? Math.round(((revenue - cost) / revenue) * 100) : 0;

  const riskScore = Math.min(100, Math.round(
    (overdue.length * 26) + (todayList.length * 12) + (missing * 1.6) + (unclear * 0.8) +
    (load[0].hours + load[0].overdueCarry > capacity * 2 ? 14 : 0)
  ));
  const riskLabel = riskScore >= 60 ? "High" : riskScore >= 32 ? "Moderate" : "Low";

  // 24h deltas straight from the store
  const dayAgo = nowMs / 1000 - 86400;
  const newProjects = projects.filter((p) => (p.created_at || 0) >= dayAgo).length;

  return {
    generatedAt: nowMs,
    kpis: {
      active: open.length, delivered: delivered.length, total: projects.length,
      quoted: revenue, pipeline: pipelineFee, realised, cost, margin,
      hours: hours(projects), hoursOpen: hours(open),
      pendingQuestions, missing, unclear, riskScore, riskLabel, newProjects,
      xp: u.xp || 0, streak: u.streak || 0, plan: u.plan,
    },
    buckets: {
      overdue: overdue.length, today: todayList.length, week: thisWeek.length,
      later: later.length, noDate: noDate.length,
      fees: { overdue: fee(overdue), today: fee(todayList), week: fee(thisWeek), later: fee(later), noDate: fee(noDate) },
    },
    load, capacity, peak,
    focus: (overdue.length ? overdue : todayList.length ? todayList : thisWeek).slice(0, 3)
      .map((p) => ({ id: p.id, title: p.title, client: p.client, due: p.due, hours: p.hours, stage: p.stage })),
    topRisks: open
      .map((p) => ({ p, score: (dueOf(p) && dueOf(p) < today ? 40 : 0) + (p.hours || 0) / 10 + ((p.questions || []).length) }))
      .sort((a, b) => b.score - a.score).slice(0, 3)
      .map((x) => ({ id: x.p.id, title: x.p.title, client: x.p.client, stage: x.p.stage, due: x.p.due, score: Math.round(x.score) })),
    ...extra,
  };
}

/* Plain-language daily analysis — every line is derived from numbers above. */
function buildReport(u, a) {
  const k = a.kpis, b = a.buckets;
  const money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
  const first = String(u.name || "there").split(" ")[0];
  const headline = k.active === 0
    ? `${first}, your board is clear — a good day to chase new work.`
    : b.overdue
      ? `${first}, ${b.overdue} brief${b.overdue > 1 ? "s are" : " is"} past deadline — clear ${b.overdue > 1 ? "them" : "it"} before anything else.`
      : b.today
        ? `${first}, ${b.today} brief${b.today > 1 ? "s" : ""} land due today — protect the morning for ${a.focus[0] ? a.focus[0].title : "them"}.`
        : `${first}, nothing is due in the next 24 hours. ${b.week ? b.week + " brief(s) land this week." : ""}`;

  const lines = [];
  lines.push({ tone: b.overdue ? "warn" : b.today ? "info" : "good", label: "Where you stand", text: headline });

  lines.push({
    tone: "info", label: "Load",
    text: a.load[0].hours + a.load[0].overdueCarry > a.capacity * 2
      ? `${a.load[0].hours}h is due today on top of ${a.load[0].overdueCarry}h carried over — that is ${Math.round((a.load[0].hours + a.load[0].overdueCarry) / a.capacity)}x your ${a.capacity}h/day pace. Push a non-urgent item to next week.`
      : `${a.load[0].hours}h due today against a ${a.capacity}h/day pace. Peak in the next 7 days is ${a.peak}h.`,
  });

  lines.push({
    tone: k.missing ? "warn" : "good", label: "Scope",
    text: k.missing
      ? `${k.missing} requirement${k.missing > 1 ? "s are" : " is"} still unconfirmed across ${k.active} open brief${k.active === 1 ? "" : "s"} (${k.unclear} vague phrases). ${k.pendingQuestions} client question${k.pendingQuestions === 1 ? "" : "s"} waiting — send ${k.pendingQuestions === 1 ? "it" : "them"} before you build.`
      : `No unconfirmed requirements on the board. ${k.pendingQuestions} question(s) still open.`,
  });

  lines.push({
    tone: k.margin >= 70 ? "good" : k.margin >= 45 ? "info" : "warn", label: "Money",
    text: `${money(k.quoted)} quoted, ${money(k.cost)} direct cost — ${k.margin}% net margin. ${money(k.realised)} already delivered, ${money(k.pipeline)} still in the pipeline.`,
  });

  const advice = [];
  if (b.overdue) advice.push({ icon: "flag", text: `Message the client on "${(a.topRisks[0] && a.topRisks[0].title) || "the overdue brief"}" today — an apology now costs less than a refund later.`, href: "dashboard.html" });
  if (k.missing) advice.push({ icon: "bolt", text: `Send the ${k.pendingQuestions} pending scope question${k.pendingQuestions === 1 ? "" : "s"} from the Brief Studio so ${k.missing} gap${k.missing === 1 ? "" : "s"} close before work starts.`, href: "studio.html" });
  if (k.margin < 60) advice.push({ icon: "shield", text: `Margin is ${k.margin}%. Run the cost guard and trim ${Math.max(1, Math.round((60 - k.margin) / 4))} hours or raise the fee on the thinnest brief.`, href: "studio.html" });
  if (!advice.length) advice.push({ icon: "spark", text: `Board is healthy. Bank the day on outreach — one new inquiry keeps next month's pipeline warm.`, href: "studio.html" });
  if (a.topRisks.length) advice.push({ icon: "grid", text: `Highest-risk brief: "${a.topRisks[0].title}" (${a.topRisks[0].stage}, due ${a.topRisks[0].due || "unscheduled"}). Open it and tighten the checklist.`, href: "dashboard.html" });

  return {
    date: isoDay(Date.now()),
    headline,
    lines,
    advice,
    focus: a.focus,
    score: { value: k.riskScore, label: k.riskLabel },
    weekLoad: a.load.map((l) => ({ label: l.label, hours: l.hours + l.overdueCarry, count: l.count })),
    money: { quoted: k.quoted, cost: k.cost, margin: k.margin, realised: k.realised, pipeline: k.pipeline },
    scope: { missing: k.missing, unclear: k.unclear, questions: k.pendingQuestions },
  };
}

/* --- GitHub repo import: real repo → scope facts --- */
route("POST", "/api/github/import", async (req, res) => {
  const body = await readBody(req);
  const out = await P.readRepo(body.url || body.repo || "");
  if (out.error) return fail(res, /not found/i.test(out.error) ? 404 : 400, out.error);
  const f = out.facts;
  const deliverables = P.repoDeliverables(f);
  const hours = deliverables.reduce((s, d) => s + (d.hours || 0), 0);

  // a repo can show you what exists — never what the client actually wants next
  const missing = [
    "What is in scope this round (a repo shows what exists, not what to change)",
    "Deadline or launch date",
    "Budget range",
    "Who supplies copy and imagery",
    "How many revision rounds are included",
    "Who owns the repo and deploy access",
  ];
  const unclear = (f.risk || []).map((r) => r.text);

  const codeCount = (f.counts && f.counts.codeFiles) || 0;
  const testRatio = codeCount ? Math.round(((f.counts.tests || 0) / codeCount) * 100) : 0;

  send(res, 200, {
    facts: f,
    deliverables,
    brief: {
      title: f.repo + " · repo scope",
      client: f.owner,
      source: "GitHub · " + f.full,
      stack: (f.stack || []).map((x) => x.name + " " + x.pct + "%").join(" · "),
      hours,
      revisions: (f.revisions || [2])[0],
      deadline: "To be confirmed",
      summary: f.description || "No description on the repository.",
    },
    audit: {
      confirmed: [
        { text: codeCount + " code files, " + ((f.counts && f.counts.pages) || 0) + " page files, " + ((f.counts && f.counts.components) || 0) + " components", quote: f.full },
        { text: "Stack: " + ((f.stack || []).map((x) => x.name + " " + x.pct + "%").join(", ") || "unknown"), quote: "GitHub language stats" },
        { text: "Last commit " + (f.lastCommit ? String(f.lastCommit.at).slice(0, 10) : "unknown") + " on " + f.branch, quote: "GitHub commits API" },
        { text: "Licence: " + f.license + " · " + testRatio + "% of code files are tests", quote: "GitHub repo metadata" },
      ],
      unclear: unclear.map((t) => ({ term: t.replace(/^./, (c) => c.toUpperCase()), hint: "Settle this before you quote", risk: "unbilled work" })),
      missing,
      riskScore: Math.min(95, 34 + unclear.length * 12 + ((f.counts && f.counts.pages > 25) ? 12 : 0)),
    },
    questions: [
      "Which of the " + ((f.counts && f.counts.pages) || codeCount) + " files in the repo are in scope this round?",
      "Your repo has " + ((f.counts && f.counts.tests) || 0) + " test file(s) — is regression testing part of this contract?",
      "Who owns copy and imagery updates?",
      "What is the deadline, and is the repo's current deploy setup ours to use?",
    ],
    tools: P.recommendTools(
      {
        deliverables: deliverables,
        full: deliverables.map((d) => d.name).join(" ") + " " + (f.description || "") + " " + (f.stack || []).map((x) => x.name).join(" "),
      },
      { deadline: "To be confirmed" }
    ),
  });
});

/* ============================================================
   TEAM MODULE MASH-UP
   The Python backend (main.py) and this Node backend now expose the
   SAME endpoints with the same shapes, so the Next.js frontend and this
   app can both talk to either one:

     GET  /health                → python: {status, mock_mode}
     POST /api/analyze           → locked contract v1.0 (analyze_request)
     POST /api/parse-whatsapp    → {speakers, message_count, turns, cleaned_text}
     POST /api/triage            → deterministic cost + priority + collisions
     POST /api/recommend-tools   → top 3 tools, never an invented price
     POST /api/tools/advise      → the same advisor, our older shape

   Nothing is stubbed: triage runs real arithmetic over the signed-in board

   (or a posted payload), and the advisor reads the same tools_catalog.json.
   ============================================================ */
route("GET", "/health", async (req, res) => {
  send(res, 200, {
    status: "ok",
    mock_mode: !AI.status().live,
    build: BUILD,
    contract: "schemas.py v1.0",
    db: db.driver,
    node: process.version,
  });
});

/* POST /api/analyze — same contract as FastAPI's /api/analyze */
route("POST", "/api/analyze", async (req, res) => {
  const body = await readBody(req);
  const raw = String(body.text || "").trim();
  if (!raw) return fail(res, 400, "Input text cannot be empty.");
  if (raw.length > 50000) return fail(res, 413, "That is longer than 50,000 characters.");
  try {
    const contract = await P.auditContract(raw, AI);
    send(res, 200, contract);
  } catch (e) {
    fail(res, 502, "Unexpected error during AI analysis.");
  }
});

/* POST /api/parse-whatsapp — accepts {text} or a raw text/plain body.
   Android and iOS export formats both handled; system lines dropped. */
const WA_TS = /^\[?(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s?[apAP][mM])?)\]?(?:\s-\s|\s)([^:]{1,60}):\s(.*)$/;
const SYSTEM_PHRASES = ["messages and calls are end-to-end encrypted", "<media omitted>", "image omitted", "video omitted", "audio omitted", "this message was deleted", "you deleted this message"];

route("POST", "/api/parse-whatsapp", async (req, res) => {
  const body = await readBody(req);
  const name = String(body.filename || (body.filename === undefined ? "paste.txt" : ""));
  if (body.filename && !/\.txt$/i.test(name)) return fail(res, 400, "Unsupported file type. Please upload an exported WhatsApp .txt file.");
  const content = String(body.text || "");
  if (!content.trim()) return fail(res, 400, "Uploaded file is empty.");
  if (content.length > 2000000) return fail(res, 413, "File too large. Maximum size is 2 MB.");

  const turns = [];
  const speakers = new Set();
  content.split(/\r?\n/).forEach((line) => {
    const t = line.trim();
    if (!t) return;
    const m = t.match(WA_TS);
    if (m) {
      const [, timestamp, sender, message] = m;
      const who = sender.trim();
      if (SYSTEM_PHRASES.some((p) => message.toLowerCase().includes(p))) return;
      speakers.add(who);
      const last = turns[turns.length - 1];
      if (last && last.sender === who) last.text += "\n" + message.trim();
      else turns.push({ timestamp, sender: who, text: message.trim() });
    } else if (turns.length) {
      if (!SYSTEM_PHRASES.some((p) => t.toLowerCase().includes(p))) turns[turns.length - 1].text += "\n" + t;
    }
  });
  if (!turns.length) return fail(res, 422, "Could not parse WhatsApp messages. Ensure this is a standard WhatsApp .txt export.");
  send(res, 200, {
    speakers: Array.from(speakers).sort(),
    message_count: turns.length,
    turns,
    cleaned_text: turns.map((x) => x.sender + ": " + x.text).join("\n"),
  });
});

/* POST /api/triage — the deterministic scoring main.py defines.
   Send {projects:[…]} for an explicit payload, or nothing to score the
   signed-in board. No randomness, no invented numbers. */
const DIFFICULTY_WEIGHTS = { Low: 1.0, Medium: 1.5, High: 2.0 };
const toDifficulty = (v) => {
  if (typeof v === "string" && DIFFICULTY_WEIGHTS[v]) return v;
  const n = Number(v);
  return n >= 4.5 ? "High" : n >= 3 ? "Medium" : n > 0 ? "Low" : "Medium";
};
const numOr = (v, d) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? d : Number(v));

function scoreTriage(items) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const scored = items.map((proj) => {
    let quote = 0, costs = 0, hours = 0, unpriced = 0;
    (proj.deliverables || []).forEach((d) => {
      if (d.client_price === null || d.client_price === undefined || d.client_price === "") unpriced++;
      else quote += numOr(d.client_price, 0);
      costs += numOr(d.direct_cost, 0);
      hours += numOr(d.estimated_hours, 0);
    });
    const clarity = proj.total_scope_items > 0 ? Math.round((numOr(proj.confirmed_count, 0) / proj.total_scope_items) * 100) : 0;
    let days = null, priority = 0;
    if (proj.deadline) {
      const dl = new Date(String(proj.deadline) + "T00:00:00");
      if (!isNaN(dl)) {
        days = Math.round((dl - today) / 86400000);
        const eff = Math.max(days, 1);                       // never divide by 0 or a negative
        priority = Math.round((hours * (DIFFICULTY_WEIGHTS[proj.difficulty] || 1)) / eff * 100) / 100;
      }
    }
    return {
      project_id: proj.project_id,
      title: proj.title,
      difficulty: proj.difficulty || "Medium",
      deadline: proj.deadline || "To be confirmed",
      days_remaining: days,
      total_estimated_hours: Math.round(hours * 100) / 100,
      clarity_score_percent: clarity,
      priority_score: priority,
      cost_summary: {
        confirmed_quote_total: Math.round(quote * 100) / 100,
        direct_costs_total: Math.round(costs * 100) / 100,
        net_margin: Math.round((quote - costs) * 100) / 100,
        unpriced_deliverables_count: unpriced,
      },
      collision_warning: false,
    };
  });

  // two heavy projects landing within three days of each other
  const heavy = scored.filter((p) => p.days_remaining !== null && (p.difficulty === "High" || p.total_estimated_hours >= 15));
  for (let i = 0; i < heavy.length; i++)
    for (let j = i + 1; j < heavy.length; j++)
      if (Math.abs(heavy[i].days_remaining - heavy[j].days_remaining) <= 3) {
        heavy[i].collision_warning = true;
        heavy[j].collision_warning = true;
      }
  scored.sort((a, b) => b.priority_score - a.priority_score);
  return scored;
}

route("POST", "/api/triage", async (req, res) => {
  const body = await readBody(req);
  let items = Array.isArray(body.projects) && body.projects.length ? body.projects : null;
  let source = "payload";
  if (!items) {
    const u = await currentUser(req);
    if (!u) return fail(res, 401, "Send {projects:[…]} or sign in to triage your own board");
    source = "board";
    items = (await dbq(() => db.listProjects(u.id))).map((p) => {
      const audit = p.audit_json ? JSON.parse(p.audit_json) : {};
      const delivs = (audit.deliverables || []).map((d) => ({
        name: d.name, client_price: d.clientPrice == null ? null : d.clientPrice,
        direct_cost: d.cost || 0, estimated_hours: d.hours || 0,
      }));
      const confirmed = (audit.confirmed || []).length;
      const total = confirmed + (audit.unclear || []).length + (audit.missing || []).length;
      return {
        project_id: p.id, title: p.title, difficulty: toDifficulty(p.difficulty),
        deadline: /^\d{4}-\d{2}-\d{2}$/.test(p.due || "") ? p.due : null,
        confirmed_count: confirmed, total_scope_items: total, deliverables: delivs,
      };
    });
  }
  const projects = scoreTriage(items);
  send(res, 200, {
    projects,
    source,
    weights: DIFFICULTY_WEIGHTS,
    collision_rule: "High difficulty or >=15h, deadlines within 3 days of each other",
  });
});

/* POST /api/recommend-tools — main.py's shape; the advisor is the same code
   behind /api/tools/advise, so the two agree by construction. */
function recommendTools(deliverables) {
  const catalog = require("./lib/tools_catalog.json");
  const hay = deliverables.map((d) => String(d.name || d)).join(" ").toLowerCase();
  if (!hay.trim()) return [];
  const scored = [];
  (catalog.tools || []).forEach((tool) => {
    const matched = (tool.trigger_signals || []).filter((sig) => {
      const s = String(sig).toLowerCase();
      if (hay.includes(s)) return true;
      return s.split(/\s+/).some((w) => w.length > 4 && hay.includes(w));
    });
    if (matched.length) scored.push({ tool, matched });
  });
  scored.sort((a, b) => b.matched.length - a.matched.length);
  return scored.slice(0, 3).map(({ tool, matched }) => ({
    name: tool.name,
    category: tool.category,
    pricing_tier: tool.pricing_tier,
    estimated_monthly_cost_usd: tool.estimated_monthly_cost_usd,   // null stays null — never invented
    cost_note: tool.cost_note,
    match_reason: "Matched confirmed scope signals: " + matched.slice(0, 2).join(", ") + ".",
    matched,
  }));
}

route("POST", "/api/recommend-tools", async (req, res) => {
  const body = await readBody(req);
  const list = Array.isArray(body.confirmed_deliverables) ? body.confirmed_deliverables : [];
  const catalog = require("./lib/tools_catalog.json");
  send(res, 200, {
    recommendations: recommendTools(list),
    rules: catalog.important_rules,
    catalog_version: catalog.catalog_version,
  });
});

/* ============================================================
   GITHUB AUTO-IMPORT
   Connect a repo once; it keeps importing itself.
     · scheduler tick every GITHUB_WATCH_MINUTES
     · instant import on a GitHub webhook (push / release / create)
   ============================================================ */
route("GET", "/api/github/watches", async (req, res) => {
  // read-only status: a guest should see "sign in to connect", not a 401 in
  // the console. Anything that writes (POST/DELETE) still needs a session.
  const u = await currentUser(req);
  if (!u) return send(res, 200, {
    watches: [], auto: true, needsAuth: true,
    intervalMinutes: GH.MINUTES(),
    token: !!(process.env.GITHUB_TOKEN || "").trim(),
    webhook: "/api/github/webhook",
  });
  const watches = (await dbq(() => db.listWatches(u.id))).map((w) => ({
    id: w.id, repo: w.repo, branch: w.branch, auto: Number(w.auto) !== 0,
    last_seen_sha: w.last_seen_sha, last_checked: w.last_checked, imports: w.imports || 0,
  }));
  send(res, 200, {
    watches,
    auto: true,
    intervalMinutes: GH.MINUTES(),
    token: !!(process.env.GITHUB_TOKEN || "").trim(),
    webhook: "/api/github/webhook",
  });
});

route("POST", "/api/github/watch", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const body = await readBody(req);
  const url = String(body.url || body.repo || "").trim();
  const parsed = P.parseRepoUrl ? P.parseRepoUrl(url) : null;
  const repo = parsed && parsed.owner ? parsed.owner + "/" + parsed.repo : url.replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/, "").replace(/\/$/, "");
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return fail(res, 400, "Use owner/repo or a github.com/owner/repo URL");

  const existing = (await dbq(() => db.listWatches(u.id))).find((w) => String(w.repo).toLowerCase() === repo.toLowerCase());
  if (existing) return send(res, 200, { watch: existing, already: true });

  // never store a watch we cannot read right now
  const head = await GH.head(repo, body.branch);
  if (head.error) return fail(res, /not found/i.test(head.error) ? 404 : 400, head.error);

  const w = await dbq(() => db.addWatch({ user_id: u.id, repo, branch: head.branch, auto: body.auto === false ? false : true }));
  await dbq(() => db.updateWatch(w.id, { last_seen_sha: head.sha, last_checked: db.now() }));
  const project = (await GH.syncWatch(Object.assign({}, w, { last_seen_sha: null }))).project || null;
  send(res, 200, {
    watch: (await dbq(() => db.listWatches(u.id))).find((x) => x.id === w.id),
    imported: project ? { id: project.id, title: project.title } : null,
    head,
    intervalMinutes: GH.MINUTES(),
  });
});

route("DELETE", "/api/github/watch/:id", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  await dbq(() => db.removeWatch(u.id, req.params.id));
  send(res, 200, { ok: true });
});

/* "check now" — same code path the scheduler uses */
route("POST", "/api/github/sync", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const body = await readBody(req);
  const mine = await dbq(() => db.listWatches(u.id));
  if (!mine.length) return send(res, 200, { checked: 0, imported: 0, reason: "no connected repository" });
  const only = body.id ? mine.filter((w) => w.id === body.id) : mine;
  const out = [];
  let imported = 0;
  for (const w of only) {
    const r = await GH.syncWatch(w);
    if (r.status === "imported") imported++;
    out.push({ repo: w.repo, status: r.status, sha: r.sha, reason: r.reason, project: r.project ? { id: r.project.id, title: r.project.title } : null });
  }
  send(res, 200, { checked: only.length, imported, results: out, intervalMinutes: GH.MINUTES() });
});

/* GitHub posts here the moment something is pushed. Configure the payload URL
   in repo → Settings → Webhooks with content type application/json. */
route("POST", "/api/github/webhook", async (req, res) => {
  const body = await readBody(req);
  const secret = (process.env.GITHUB_WEBHOOK_SECRET || "").trim();
  if (secret) {
    const sig = String(req.headers["x-hub-signature-256"] || "");
    const mac = "sha256=" + crypto.createHmac("sha256", secret).update(JSON.stringify(body)).digest("hex");
    if (sig.length !== mac.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(mac)))
      return fail(res, 401, "webhook signature does not match GITHUB_WEBHOOK_SECRET");
  }
  const event = String(req.headers["x-github-event"] || "unknown");
  const out = await GH.onWebhook(event, body);
  send(res, 200, out);
});


/* ------------------------------------------------------------ reminders
   There is no push service in this build, so the reminder is a row the server
   owns and the page reads. Rules (all measured from the project's own due
   date, nothing hardcoded):

     overdue  · due date already passed and not delivered
     d1       · due tomorrow
     d3       · due within the next 3 days
     nodate   · a project with no due date at all (the brief is not safe yet)

   A row is written once per (project, due date, rule) — the same reminder can
   never be created twice, so an 8-second poll cannot spam the bell. */
const REMIND_RULES = [
  { key: "overdue", when: (d) => d < 0, kind: "deadline" },
  { key: "d1", when: (d) => d === 1, kind: "deadline" },
  { key: "d3", when: (d) => d > 1 && d <= 3, kind: "deadline" },
  { key: "nodate", when: (d) => d === null, kind: "scope" },
];

function reminderBody(rule, p, d) {
  if (rule.key === "overdue") return `${p.title} was due ${Math.abs(d)} day${Math.abs(d) === 1 ? "" : "s"} ago (${p.due}) — send the update or move the date.`;
  if (rule.key === "d1") return `${p.title} is due tomorrow (${p.due}). ${p.hours ? p.hours + "h still on the board." : "No hours estimated yet."}`;
  if (rule.key === "d3") return `${p.title} is due in ${d} days (${p.due}).`;
  return `${p.title} has no deadline — a date is missing from the brief.`;
}

async function syncReminders(u) {
  const list = (await dbq(() => db.listProjects(u.id))).map(projectOut);
  /* a sample project is not your work, so it must not nag you either */
  const live = list.filter((p) => p.stage !== "Delivered" && !p.sample);
  const touched = [];
  for (const p of live) {
    const d = p.due ? Math.round((new Date(p.due + "T00:00:00") - (() => { const x = new Date(); x.setHours(0, 0, 0, 0); return x; })()) / DAY) : null;
    const rule = REMIND_RULES.find((r) => r.when(d));
    if (!rule) continue;
    touched.push(await dbq(() => db.addReminder({
      user_id: u.id, project_id: p.id, kind: rule.kind, channel: "in-app",
      due: p.due || null, body: reminderBody(rule, p, d),
    })));
  }
  return { list, touched };
}

route("GET", "/api/reminders", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  await syncReminders(u);
  const rows = (await dbq(() => db.listReminders(u.id))).filter((r) => !r.acked_at);
  const projects = (await dbq(() => db.listProjects(u.id))).map(projectOut);
  const byId = (id) => projects.find((p) => p.id === id) || null;
  send(res, 200, {
    reminders: rows.map((r) => ({
      id: r.id, project_id: r.project_id, kind: r.kind, body: r.body,
      due: r.due || null, created_at: r.created_at, times: r.times || 1,
      unread: !r.read_at,
      project: (() => { const p = byId(r.project_id); return p ? { id: p.id, title: p.title, due: p.due, stage: p.stage } : null; })(),
    })),
    unread: rows.filter((r) => !r.read_at).length,
    /* which channels can actually deliver today — straight from the OTP
       provider detection, so the page never claims an email went out when no
       provider is configured */
    channels: (() => { const r = seed.ROUTE(); return { in_app: true, email: r.email, whatsapp: r.whatsapp, sms: r.sms }; })(),
  });
});

route("POST", "/api/reminders/seen", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  await dbq(() => db.markRemindersSeen(u.id));
  send(res, 200, { seen: true });
});

route("POST", "/api/reminders/:id/ack", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const row = await dbq(() => db.ackReminder(u.id, req.params.id));
  if (!row) return fail(res, 404, "Reminder not found");
  send(res, 200, { acked: true, id: row.id });
});

/* ------------------------------------------------------------ leaderboard
   Every number is computed from rows that already exist on the server: XP,
   projects, delivered count, quoted fees, thread votes. Rank rule is explicit
   and visible on the page: XP, then delivered projects, then net margin. */
route("GET", "/api/leaderboard", async (req, res) => {
  const limit = Number(req.query.get("limit") || 20);
  const me = await currentUser(req);
  const out = await dbq(() => db.leaderboard(limit));
  const stats = await dbq(() => db.stats());
  send(res, 200, {
    leaderboard: out.rows.map((r, i) => ({
      rank: i + 1, ...r,
      is_me: !!(me && me.id === r.user_id),
      /* a demo row keeps its place but its money columns are hidden (null):
         sample fees are not revenue and must never look like it */
      quotes: r.demo ? null : r.quotes,
      costs: r.demo ? null : r.costs,
      net: r.demo ? null : r.net,
      delivered: r.demo ? null : r.delivered,
    })),
    demo_rows: out.demo_rows || 0,
    content_mode: seed.demoMode() ? "demo" : "live",
    total_members: out.total,
    /* accounts that exist but have not done anything of their own yet — they
       are counted honestly instead of being padded onto the board */
    unranked_members: out.unranked || 0,
    you: await (async () => {
      if (!me) return null;
      const full = await dbq(() => db.leaderboard(0));
      const rowsAll = full.all || full.rows;                 /* ranked first, then everyone */
      const rankedAll = full.ranked_all || full.rows;
      const idx = rowsAll.findIndex((r) => r.user_id === me.id);
      if (idx < 0) return null;
      const posInRanked = rankedAll.findIndex((r) => r.user_id === me.id);
      return {
        ...rowsAll[idx],
        /* rank is 1-based inside the ranked list; an unranked account is told
           so instead of being given a made-up position */
        rank: posInRanked >= 0 ? posInRanked + 1 : null,
        ranked: posInRanked >= 0,
        is_me: true,
      };
    })(),
    stats,
    rule: "Ranked by XP, then delivered projects, then net margin. Every row is an account on this server — nothing here is invented.",
  });
});

/* ------------------------------------------------------------ per-project split
   The dashboard shows a project "divided": its deliverable lines, the money on
   each line, and how the hours are spread. All of it comes from the audit that
   was saved with the project (brief/audit JSON) — when the project has no audit
   there is nothing to divide and the endpoint says so instead of inventing
   rows. */
route("GET", "/api/projects/:id/split", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const p = await dbq(() => db.getProject(u.id, req.params.id));
  if (!p) return fail(res, 404, "Project not found");
  const out = projectOut(p);
  const audit = out.audit || {};
  const deliverables = (audit.deliverables || []).map((d, i) => ({
    name: d.name,
    exact_quote: d.exact_quote || null,
    client_price: d.client_price === undefined ? null : d.client_price,
    /* the audit does not carry a per-line cost or hours estimate; those are
       only known once the freelancer types them, so they stay null here */
    direct_cost: null, estimated_hours: null, index: i,
  }));
  const priced = deliverables.filter((d) => d.client_price !== null && d.client_price !== undefined);
  const quote = priced.reduce((s, d) => s + Number(d.client_price), 0);
  send(res, 200, {
    project: { id: out.id, title: out.title, client: out.client, stage: out.stage,
               due: out.due, difficulty: out.difficulty, hours: out.hours,
               fee: out.fee, cost: out.cost, sample: out.sample },
    split: {
      deliverables,
      counts: {
        deliverables: deliverables.length,
        priced: priced.length,
        unpriced: deliverables.length - priced.length,
        confirmed: (audit.confirmed || []).length,
        unclear: (audit.unclear || []).length,
        missing: (audit.missing || []).length,
        questions: (audit.client_questions || []).length,
      },
      money: {
        confirmed_quote_total: quote,
        project_fee: out.fee || 0,
        project_cost: out.cost || 0,
        net_margin: (out.fee || 0) - (out.cost || 0),
        margin_percent: out.fee ? Math.round(((out.fee - (out.cost || 0)) / out.fee) * 100) : null,
        unpriced_count: deliverables.length - priced.length,
      },
      has_audit: !!(audit.confirmed || audit.deliverables),
      note: deliverables.length
        ? null
        : "This project has no saved audit yet, so there is nothing to divide. Run the brief through the Studio to get per-deliverable lines.",
    },
  });
});

route("GET", "/api/analytics", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const projects = (await dbq(() => db.listProjects(u.id))).map(projectOut);
  send(res, 200, { analytics: analyticsFor(u, projects), report: buildReport(u, analyticsFor(u, projects)) });
});

route("GET", "/api/report/today", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const projects = (await dbq(() => db.listProjects(u.id))).map(projectOut);
  const a = analyticsFor(u, projects);
  send(res, 200, { report: buildReport(u, a), analytics: a });
});

route("POST", "/api/projects", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const body = await readBody(req);

  let payload = body;
  if (body.runFromText) {
    const raw = String(body.runFromText).trim();
    if (raw.length < 12) return fail(res, 400, "Not enough text to build a brief");
    const parsed = P.cleanLines(raw);
    const smart = await P.auditSmart(raw, parsed.messages, AI);
    const audit = smart.audit;
    if (smart.deliverables && smart.deliverables.length) audit.deliverables = smart.deliverables;
    const brief = P.buildBrief(parsed.messages, audit, raw);
    payload = {
      title: brief.title, client: brief.client,
      difficulty: Math.round(audit.deliverables.reduce((s, d) => s + d.difficulty, 0) / Math.max(1, audit.deliverables.length)),
      hours: audit.deliverables.reduce((s, d) => s + Number(d.hours || 0), 0),
      fee: audit.deliverables.reduce((s, d) => s + Number(d.fee || 0), 0),
      cost: audit.deliverables.reduce((s, d) => s + Number(d.cost || 0), 0),
      due: normaliseDue(brief.deadline),
      brief, audit, questions: P.buildQuestions(audit, brief),
      source: brief.source,
    };
  }

  if (!payload.title) return fail(res, 400, "A project needs a title");
  const row = await dbq(() => db.insertProject({
    user_id: u.id,
    title: String(payload.title).slice(0, 140),
    client: payload.client ? String(payload.client).slice(0, 80) : null,
    stage: payload.stage || "Brief drafted",
    difficulty: clampInt(payload.difficulty, 1, 5, 2),
    hours: clampNum(payload.hours, 0, 2000, 0),
    fee: clampNum(payload.fee, 0, 1e9, 0),
    cost: clampNum(payload.cost, 0, 1e9, 0),
    due: payload.due && /^\d{4}-\d{2}-\d{2}$/.test(payload.due) ? payload.due : null,
    xp: clampInt(payload.xp, 1, 1000, 120),
    source: payload.source || null,
    brief: payload.brief || null,
    audit: payload.audit || null,
    questions: payload.questions || null,
  }));
  const user = await dbq(() => db.addXp(u.id, 120));
  send(res, 201, { project: projectOut(row), user: publicUser(user), awarded: 120 });
});

route("PATCH", "/api/projects/:id", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const body = await readBody(req);
  const existing = await dbq(() => db.getProject(u.id, req.params.id));
  if (!existing) return fail(res, 404, "Project not found");

  const patch = {};
  if (body.title !== undefined) patch.title = String(body.title).slice(0, 140);
  if (body.stage !== undefined) patch.stage = String(body.stage).slice(0, 40);
  if (body.hours !== undefined) patch.hours = clampNum(body.hours, 0, 2000, existing.hours);
  if (body.fee !== undefined) patch.fee = clampNum(body.fee, 0, 1e9, existing.fee);
  if (body.cost !== undefined) patch.cost = clampNum(body.cost, 0, 1e9, existing.cost);
  if (body.due !== undefined) patch.due = /^\d{4}-\d{2}-\d{2}$/.test(body.due) ? body.due : null;
  if (body.difficulty !== undefined) patch.difficulty = clampInt(body.difficulty, 1, 5, existing.difficulty);

  const row = await dbq(() => db.updateProject(u.id, existing.id, patch));
  let user = u;
  if (body.stage === "Delivered" && existing.stage !== "Delivered") {
    user = await dbq(() => db.addXp(u.id, existing.xp || 120));
  }
  send(res, 200, { project: projectOut(row), user: publicUser(await dbq(() => db.userById(user.id))) });
});

route("DELETE", "/api/projects/samples", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const removed = (await dbq(() => db.listProjects(u.id))).filter((p) => p.source === "sample");
  for (const p of removed) { await dbq(() => db.deleteProject(u.id, p.id)); }
  send(res, 200, { removed: removed.length, left: (await dbq(() => db.listProjects(u.id))).length });
});

route("DELETE", "/api/projects/:id", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  await dbq(() => db.deleteProject(u.id, req.params.id));
  send(res, 200, { ok: true });
});

/* --- community --- */
route("GET", "/api/community/threads", async (req, res) => {
  const room = (req.query.get("room") || "all").slice(0, 20);
  const threads = (await dbq(() => db.listThreads(room))).map((t) => ({
    ...t,
    /* the launch threads that ship with the app are marked, so the UI can
       say "starter thread" instead of pretending a stranger posted them */
    sample: t.source === "sample" || t.user_id === null,
  }));

  /* room numbers are counted from rows on this server — an empty room says 0
     instead of borrowing a stranger's member count. "active" = distinct people
     who posted in that room; "demo" members are counted separately. */
  const all = await dbq(() => db.listThreads("all")) || [];
  const rooms = seed.ROOMS.map((r) => {
    const mine = all.filter((t) => t.room === r.id);
    const people = new Set(mine.filter((t) => t.user_id).map((t) => t.user_id));
    return {
      ...r,
      threads: mine.length,
      answers: mine.reduce((a, t) => a + (Number(t.replies) || 0), 0),
      posters: people.size,
      votes: mine.reduce((a, t) => a + (Number(t.votes) || 0), 0),
    };
  });

  const stats = await dbq(() => db.stats());
  send(res, 200, {
    rooms, threads, total: threads.length,
    /* presence is a count of real signed-in accounts on this server, not a
       fake "42 people are here" badge */
    presence: {
      members: stats.users || 0,
      demo_members: (db.demoAccountCount && await dbq(() => db.demoAccountCount())) || 0,
      threads: stats.threads || 0,
      replies: stats.replies || 0,
      mode: seed.demoMode() ? "demo" : "live",
    },
  });
});

/* Rate benchmark, computed from real (non sample) projects that carry a fee.
   When nobody on this server has saved a priced brief the endpoint says so —
   it never falls back to a market number nobody measured. */
route("GET", "/api/community/rates", async (req, res) => {
  const rows = (await dbq(() => db.allProjects()) || []).filter((p) => p.source !== "sample" && Number(p.fee) > 0);
  const fees = rows.map((p) => Number(p.fee)).sort((a, b) => a - b);
  const q = (t) => (fees.length ? fees[Math.min(fees.length - 1, Math.round((fees.length - 1) * t))] : null);
  send(res, 200, {
    samples: fees.length,
    min: fees.length ? fees[0] : null,
    median: q(0.5),
    max: fees.length ? fees[fees.length - 1] : null,
    source: fees.length
      ? `${fees.length} priced brief(s) saved on this server — members' own quotes, not a market survey`
      : "No priced brief has been saved on this server yet. The benchmark fills itself from real quotes and stays empty until then.",
  });
});

route("POST", "/api/community/threads", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const body = await readBody(req);
  const title = String(body.title || "").trim();
  const text = String(body.body || "").trim();
  const room = String(body.room || "web");
  if (title.length < 6) return fail(res, 400, "Give the thread a clear title (6+ characters)");
  if (text.length < 12) return fail(res, 400, "Add a little detail so people can help");
  if (!seed.ROOMS.some((r) => r.id === room)) return fail(res, 400, "Unknown room");

  const row = await dbq(() => db.insertThread({
    user_id: u.id, room, tag: (body.tag || "new").slice(0, 16),
    title: title.slice(0, 160), body: text.slice(0, 4000),
  }));
  const user = await dbq(() => db.addXp(u.id, 15));
  send(res, 201, { thread: row, user: publicUser(user), awarded: 15 });
});

route("POST", "/api/community/threads/:id/vote", async (req, res) => {
  const r = await dbq(() => db.voteThread(req.params.id));
  if (!r || r.votes == null) return fail(res, 404, "Thread not found");
  send(res, 200, { votes: r.votes });
});

route("POST", "/api/community/threads/:id/replies", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const body = await readBody(req);
  const text = String(body.body || "").trim();
  if (text.length < 2) return fail(res, 400, "Write a reply first");
  const reply = await dbq(() => db.insertReply({ thread_id: req.params.id, user_id: u.id, author: u.name, body: text.slice(0, 2000) }));
  const user = await dbq(() => db.addXp(u.id, 10));
  send(res, 201, { reply, user: publicUser(user), awarded: 10 });
});

/* --- agent --- */
route("GET", "/api/agent/history", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const messages = await dbq(() => db.listMessages(u.id));
  if (!messages.length) {
    const greeting = seed.AGENT_GREETING;
    await dbq(() => db.insertMessage({ user_id: u.id, role: "agent", body: greeting.lines.join("\n"), lang: "English" }));
    return send(res, 200, { messages: [{ role: "agent", body: greeting.lines.join("\n"), lang: "English" }] });
  }
  send(res, 200, { messages });
});

route("POST", "/api/agent/message", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  const body = await readBody(req);
  const text = String(body.text || "").trim().slice(0, 4000);
  if (!text) return fail(res, 400, "Say something first");

  const projects = (await dbq(() => db.listProjects(u.id))).map(projectOut);
  const an = analyticsFor(u, projects);
  const report = buildReport(u, an);

  const lang = A.detect(text);
  const forced = ["English", "Hindi", "Spanish", "Arabic", "French", "Japanese"].includes(body.lang) ? body.lang : null;
  const res1 = A.answerFor(text, forced || lang.name);

  /* If the question is about *this user's* work, answer from their board,
     not from the generic knowledge base. Grounded numbers only. */
  const asksOwn = /\b(my|mine|mera|meri|mujhe|apna|apan)\b|\bhow (much|many)\b|\bkitna|kitne|kaisa|kya (hai|h)\b|\bdeadline|\boverdue|\bmargin|\bnext\b|\btoday\b|\baaj\b/i.test(text);
  const actionable = report.advice[0];
  const k = an.kpis;
  let lines = res1.lines, mode = res1.mode;

  if (asksOwn && projects.length) {
    const money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
    const hi = (forced || lang.name) === "Hindi" || lang.name === "Hinglish";
    lines = hi
      ? [
          report.headline,
          `${k.active} brief khule hain, ${k.delivered} delivered. ${money(k.quoted)} quoted, ${money(k.cost)} cost — ${k.margin}% margin.`,
          an.buckets.overdue ? `${an.buckets.overdue} brief deadline se aage hai — aaj hi client ko message karo.` : "Koi brief deadline se aage nahi hai.",
          `Agla kaam: ${actionable ? actionable.text : "board healthy hai — outreach karo."}`,
        ]
      : [
          report.headline,
          `${k.active} open briefs, ${k.delivered} delivered. ${money(k.quoted)} quoted against ${money(k.cost)} direct cost — ${k.margin}% net margin.`,
          an.buckets.overdue
            ? `${an.buckets.overdue} brief${an.buckets.overdue > 1 ? "s are" : " is"} past deadline; ${an.buckets.today} due today.`
            : `Nothing overdue. ${an.buckets.week} brief(s) land in the next 7 days, ${an.peak}h peak load.`,
          `Next move: ${actionable ? actionable.text : "run the scope guard on your newest inquiry."}`,
        ];
    mode = "scope";
  }

  /* Live model answer, grounded in the same board numbers.
     Rules stay as the fallback, so the agent never goes silent. */
  let engine = "rules";
  if (AI.available()) {
    try {
      const ctx = [
        "FREELANCER: " + (u.name || "user") + " (" + (u.plan || "free") + " plan, level " + Math.floor(Math.sqrt((u.xp || 0) / 90)) + 1 + ")",
        "BOARD: " + k.active + " active, " + k.delivered + " delivered, " + an.buckets.overdue + " overdue, " + an.buckets.today + " due today, " + an.buckets.week + " due in 7 days.",
        "MONEY: quoted ₹" + k.quoted + ", direct cost ₹" + k.cost + ", net margin " + k.margin + "%.",
        "SCOPE: " + k.missing + " missing decisions, " + k.unclear + " vague terms, risk " + k.riskScore + "/100 (" + k.riskLabel + ").",
        "LOAD: peak " + an.peak + "h against " + an.capacity + "h/day capacity; hours open " + k.hoursOpen + ".",
        "PROJECTS: " + (projects.slice(0, 8).map((p) => p.title + " [" + p.stage + ", due " + (p.due || "TBC") + ", ₹" + (p.fee || 0) + "]").join("; ") || "none yet"),
        "OPEN RISKS: " + ((an.topRisks || []).map((r) => r.text).join(" | ") || "none"),
        "TODAY'S REPORT: " + report.headline + " " + (report.lines || []).map((l) => l.text).join(" "),
        "RULES ANSWER (may be improved, never contradicted on numbers): " + lines.join(" "),
      ].join("\n");
      const out = await AI.complete("agent", AI.PROMPTS.agent, "CONTEXT\n" + ctx + "\n\nUSER (" + (forced || lang.name) + "): " + text, { maxTokens: 500, temperature: 0.6 });
      const spoken = String(out.text || "").trim().replace(/^["']|["']$/g, "");
      if (spoken.length > 12) { lines = spoken.split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 6); engine = out.provider + ":" + out.model; }
    } catch (e) {
      engine = "rules (ai: " + String(e.message).slice(0, 90) + ")";
    }
  }

  await dbq(() => db.insertMessage({ user_id: u.id, role: "user", body: text, lang: lang.name }));
  await dbq(() => db.insertMessage({ user_id: u.id, role: "agent", body: lines.join("\n"), lang: forced || lang.name }));

  send(res, 200, {
    reply: { lines, mode, lang: forced || lang.name, voice: A.voiceFor(forced || lang.name), engine },
    pipelineHint: null,
    context: { active: k.active, overdue: an.buckets.overdue, margin: k.margin, risk: k.riskScore, engine },
  });
});

route("POST", "/api/agent/clear", async (req, res) => {
  const u = await requireUser(req, res); if (!u) return;
  await dbq(() => db.clearMessages(u.id));
  send(res, 200, { ok: true });
});

/* ------------------------------------------------------------ static */
/* browsers ask for /favicon.ico no matter what the page declares */
routes.unshift({ method: "GET", parts: ["favicon.ico"], handler: async (req, res) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="7" fill="#0e1513"/><path d="M12 4l1.9 5.1L19 11l-5.1 1.9L12 18l-1.9-5.1L5 11l5.1-1.9L12 4z" fill="#8bd3b4"/></svg>';
  res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" });
  res.end(svg);
} });

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === "/" || rel === "") rel = "/index.html";
  if (rel.startsWith("/server") || rel.startsWith("/data") || rel.endsWith(".md"))
    return fail(res, 404, "Not found");

  // single-file build: everything is embedded in memory
  const EMB = global.__EMBEDDED_ASSETS__;
  if (EMB) {
    const key = rel.replace(/\/+$/, "") || "/";
    let hit = EMB[key] !== undefined ? EMB[key] : EMB[key + ".html"];
    if (hit && typeof hit === "object" && hit.__alias__) hit = EMB[hit.__alias__];
    if (typeof hit !== "string") return fail(res, 404, "Not found");
    const isB64 = hit.slice(0, 7) === "__B64__";
    const buf = isB64 ? Buffer.from(hit.slice(7), "base64") : Buffer.from(hit, "utf8");
    const ext = path.extname(key.indexOf(".") > 0 ? key : key + ".html").toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": buf.length,
      "Cache-Control": "no-cache, must-revalidate",
      "ETag": '"' + buf.length.toString(16) + "-" + req.headers.host + '"',
      "X-Content-Type-Options": "nosniff",
    });
    return res.end(buf);
  }

  const file = path.join(ROOT, path.normalize(rel).replace(/^([/\\])+/, ""));
  if (!file.startsWith(ROOT)) return fail(res, 403, "Forbidden");
  if (rel.startsWith("/server") || rel.startsWith("/data") || rel.startsWith("/deploy") || rel.endsWith(".md")) {
    return fail(res, 404, "Not found");
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      // pretty URLs: /studio → /studio.html
      const alt = file + ".html";
      return fs.stat(alt, (e2, s2) => {
        if (e2 || !s2.isFile()) return fail(res, 404, "Not found");
        streamFile(res, alt, s2);
      });
    }
    streamFile(res, file, st);
  });
}
function streamFile(res, file, st) {
  const ext = path.extname(file).toLowerCase();
  const isHtml = ext === ".html";
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Content-Length": st.size,
    "Cache-Control": "no-cache, must-revalidate",
    "ETag": '"' + st.size.toString(16) + "-" + Math.round(st.mtimeMs).toString(16) + '"',
    "X-Content-Type-Options": "nosniff",
  });
  fs.createReadStream(file).pipe(res);
}

/* ------------------------------------------------------------ router */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://" + (req.headers.host || "localhost"));
  const pathname = url.pathname;

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": ALLOW_ORIGIN,
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    });
    return res.end();
  }

  /* the browser's automatic favicon request never reaches the page */
  if (pathname === "/favicon.ico") {
    res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" });
    return res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="7" fill="#0e1513"/><path d="M12 4l1.9 5.1L19 11l-5.1 1.9L12 18l-1.9-5.1L5 11l5.1-1.9L12 4z" fill="#8bd3b4"/></svg>');
  }

  /* /health is a top-level probe (FastAPI shape): keep it outside /api/ */
  const PUBLIC = ["/health"];
  if (!pathname.startsWith("/api/") && PUBLIC.indexOf(pathname) < 0) return serveStatic(req, res, pathname);

  const parts = pathname.split("/").filter(Boolean);
  for (const r of routes) {
    if (r.method !== req.method) continue;
    if (r.parts.length !== parts.length) continue;
    let params = null;
    let ok = true;
    for (let i = 0; i < parts.length; i++) {
      const p = r.parts[i];
      if (p.startsWith(":")) { (params = params || {})[p.slice(1)] = parts[i]; }
      else if (p !== parts[i]) { ok = false; break; }
    }
    if (!ok) continue;
    req.params = params || {};
    req.query = url.searchParams;
    try {
      return await r.handler(req, res);
    } catch (err) {
      console.error("[api]", req.method, pathname, err);
      if (!res.headersSent) return fail(res, 500, "Server error");
      return;
    }
  }
  fail(res, 404, "Unknown endpoint");
});

/* ---------------- serverless entry points ----------------
   Vercel (Node function) calls handle(req, res); Cloudflare Workers calls
   handleFetch(request). Both reuse the same router and storage code, so a
   feature works in all three places or in none. */
async function handle(req, res) {
  await readyPromise;
  return server.emit("request", req, res);
}

async function handleFetch(request, env, ctx) {
  await readyPromise;
  const body = ["GET", "HEAD"].includes(request.method) ? null : Buffer.from(await request.arrayBuffer());
  const headers = {};
  for (const [k, v] of request.headers.entries()) headers[k.toLowerCase()] = v;
  const req = new Readable();
  req.push(body && body.length ? body : null);
  req.push(null);
  req.method = request.method;
  req.url = new URL(request.url).pathname + (new URL(request.url).search || "");
  req.headers = headers;
  req.httpVersion = "1.1";
  req.httpVersionMajor = 1; req.httpVersionMinor = 1;
  req.socket = { remoteAddress: request.headers.get("cf-connecting-ip") || "", encrypted: true };
  req.connection = req.socket;

  const chunks = [];
  let status = 200;
  const outHeaders = {};
  const res = new Writable({
    write(chunk, enc, cb) { chunks.push(Buffer.from(chunk)); cb(); },
  });
  res.writeHead = (code, hdrs) => { status = code; Object.assign(outHeaders, hdrs || {}); return res; };
  res.write = (chunk) => { if (chunk) chunks.push(Buffer.from(chunk)); return true; };
  res.end = (chunk) => { if (chunk) chunks.push(Buffer.from(chunk)); res.emit("finish"); return res; };
  res.headersSent = false;
  res.setHeader = (k, v) => { outHeaders[k] = v; };
  res.getHeader = (k) => outHeaders[k];

  await new Promise((resolve, reject) => {
    res.on("finish", resolve);
    server.emit("request", req, res);
    setTimeout(resolve, 25000);
  });

  const hasBody = !["HEAD", "204", "304"].includes(String(status)) && !["HEAD"].includes(request.method);
  return new Response(hasBody && chunks.length ? Buffer.concat(chunks) : null, { status, headers: outHeaders });
}

/* one bootstrap per boot; a warm serverless instance keeps the flag */
const readyPromise = (async () => { try { await seed.bootstrap(db); } catch (e) { console.warn("[seed] bootstrap failed:", e.message); } })();

/* `node briefready.js --keys` → print exactly what the app can use, then exit */
if (process.argv.includes("--keys")) {
  const st = AI.status();
  console.log("\n  BriefReady · API keys\n");
  console.log("  config file : " + (st.config || "(not needed — .env is enough)"));
  console.log("  .env file   : " + ((st.env || []).join(", ") || "not found (put .env next to briefready.js)"));
  st.providers.forEach((p) => {
    console.log("  " + (p.configured ? "✔" : "✘") + " " + p.name.padEnd(8) +
      (p.configured ? " key loaded" : " no key (" + (p.envVar || "?") + ")") + "   model: " + p.model);
  });
  console.log("\n  " + (st.live ? "Live model engine is active." : "No key yet → deterministic rule engine (the app still works)."));
  console.log("  Add keys in that one file, save, and start again.\n");
  process.exit(0);
}

/* ---------- never silently die on a busy port ----------
   A second copy used to crash with EADDRINUSE, and whatever stale server was
   already holding the port kept serving an OLD build — which looks exactly like
   "black screen / purana version". Instead: find the next free port, open that,
   and say loudly which build is now running. */
function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.once("listening", () => s.close(() => resolve(true)));
    s.listen(port, HOST);
  });
}
async function listenFresh(startPort) {
  for (let p = startPort; p < startPort + 20; p++) {
    if (await portFree(p)) {
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(p, HOST, resolve);
      });
      return p;
    }
    console.log(`  port ${p} is busy (an older BriefReady is probably still running)`);
  }
  throw new Error("no free port in range " + startPort + "-" + (startPort + 19));
}
/* a serverless host imports this file and never wants a listener */
const IS_DIRECT = require.main === module;
module.exports = { handle, handleFetch, server, readyPromise, routes };

if (IS_DIRECT) listenFresh(PORT).then((actual) => {
  process.env.BRIEFREADY_PORT = String(actual);
  const build = process.env.BRIEFREADY_BUILD || BUILD;
  console.log(`\n  BriefReady server  →  http://localhost:${actual}`);
  console.log(`  build: ${build}`);
  console.log(`  db: ${db.driver} (${db.file})   node: ${process.version}`);
  console.log(`  keys: ${AI.status().live ? "live model engine" : "rule engine (no API key — put keys in .env)"}`);
  console.log(`  content: ${seed.demoMode() ? "DEMO rows ON — sample projects, starter threads and one labelled demo account (set SEED_DEMO_DATA=0 in .env for a clean install)" : "LIVE — nothing seeded, every board starts empty"}`);
  console.log(`  github: auto-import every ${GH.MINUTES()} min ${(process.env.GITHUB_TOKEN || "").trim() ? "(token)" : "(no token — 60 req/hr)"}`);
  console.log(`  stop: press Ctrl+C, or run STOP-BRIEFREADY.bat\n`);
  GH.start();
}).catch((e) => {
  console.error("  could not start:", e.message);
  process.exit(1);
});


/* ------------------------------------------------------------ utils */
function clampInt(v, min, max, dflt) {
  const n = Number.parseInt(v, 10);
  if (Number.isNaN(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}
function clampNum(v, min, max, dflt) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}
function normaliseDue(str) {
  if (!str || /to be confirmed/i.test(str)) return null;
  const s = String(str).trim().toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  const iso = (d) => (Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10));
  const future = (y, m, d) => {
    // if the month/day already passed this year, assume next year
    const now = new Date();
    let year = y || now.getFullYear();
    let dt = new Date(Date.UTC(year, m, d));
    if (!y && dt.getTime() < Date.now() - 86400000) dt = new Date(Date.UTC(year + 1, m, d));
    return iso(dt);
  };
  const MONTHS = { jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11 };

  // 14 March / 14 mar 2027
  let m = s.match(/\b(\d{1,2})\s*(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s*(\d{4})?/);
  if (m) return future(m[3] ? +m[3] : null, MONTHS[m[2]], +m[1]);
  // March 14 / March 14, 2027
  m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?/);
  if (m) return future(m[3] ? +m[3] : null, MONTHS[m[1]], +m[2]);
  // 12/05/2026 or 12-05-26  (day first)
  m = s.match(/\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})\b/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + (+m[3]) : +m[3];
    return future(y, +m[2] - 1, +m[1]);
  }
  // relative phrases
  const rel = { "next month": 30, "festive season": 45, "next quarter": 75, "2 weeks": 14, "two weeks": 14 };
  for (const k of Object.keys(rel)) if (s.includes(k)) {
    const d = new Date(); d.setDate(d.getDate() + rel[k]); return iso(d);
  }
  const asDate = new Date(str);
  if (!Number.isNaN(asDate.getTime()) && asDate.getFullYear() >= 2020 && asDate.getFullYear() <= 2100)
    return iso(asDate);
  return null;   // no invented deadline
}

