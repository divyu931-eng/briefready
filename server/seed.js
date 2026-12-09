/* ============================================================
   BRIEFREADY — seed.js
   Room catalogue, community + demo-project seeding, OTP delivery.
   ============================================================ */
"use strict";

const ROOMS = [
  { id: "web", name: "Web & product", icon: "layers" },
  { id: "brand", name: "Brand & identity", icon: "spark" },
  { id: "copy", name: "Copy & content", icon: "doc" },
  { id: "video", name: "Video & motion", icon: "play" },
  { id: "pricing", name: "Rates & pricing", icon: "wallet" },
  { id: "redflags", name: "Red-flag clients", icon: "shield" },
];

const AGENT_GREETING = {
  lines: [
    "Welcome to BriefReady. I'm here 24/7 — voice or typed, in whatever language you're thinking in.",
    "Paste a client message and I'll tell you what's agreed, what's vague, and what's missing. Or ask me about pricing and deadlines.",
  ],
  lang: "English",
};

/* ---------------- OTP delivery ----------------
   Providers are called with plain fetch() so the project stays dependency-free.
   Configure ANY one of these and the code goes out for real; with none set the
   app falls back to demo mode (code shown in the UI + logged in the console).

     SMS    MSG91_AUTH_KEY + MSG91_SENDER + MSG91_TEMPLATE_ID   (India, cheapest)
          | TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN + TWILIO_FROM (global)
     Email  RESEND_API_KEY + MAIL_FROM                        (easiest)
          | BREVO_API_KEY  + MAIL_FROM                        (300/day free)
          | SMTP_URL (smtps://user:pass@host:465) + MAIL_FROM  (any SMTP, incl. Gmail app-password)
   ------------------------------------------------------------------------ */
const env = (k) => (process.env[k] || "").trim();
/* SMS provider can be Twilio — and Twilio's own WhatsApp sender is the same
   API with a whatsapp: prefix, so a mobile sign-up can go out on WhatsApp. */
const SMS_PROVIDER = () =>
  env("MSG91_AUTH_KEY") ? "msg91"
  : (env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN")) ? "twilio"
  : null;
/* WhatsApp is its own channel: Meta Cloud API, or Twilio WhatsApp. */
const WA_PROVIDER = () =>
  (env("WHATSAPP_TOKEN") && env("WHATSAPP_PHONE_ID")) ? "meta"
  : (env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") && (env("TWILIO_WHATSAPP_FROM") || env("TWILIO_FROM"))) ? "twilio"
  : null;
/* The routing rule the product promises:
     email sign-up  → the code goes to that email
     mobile sign-up → the code goes on WhatsApp (SMS is the fallback)
   If neither is configured we say so out loud instead of pretending. */
const ROUTE = () => ({
  email: !!MAIL_PROVIDER(),
  whatsapp: !!WA_PROVIDER(),
  sms: !!SMS_PROVIDER(),
});
/* People paste a key under whatever name feels natural — BREVO_KEY, brevo_api_key,
   BREVO_API, SENDINBLUE_KEY. The app reads exactly BREVO_API_KEY, so those are
   silently ignored and the UI says "no key set", which reads like the key is
   broken. Detect near-misses and name them out loud. */
const ENV_ALIASES = {
  BREVO_API_KEY: [/^brevo/i, /sendinblue/i],
  RESEND_API_KEY: [/^resend/i],
  SMTP_URL: [/^smtp.*url/i, /^mailgun/i, /^smtp_?server/i],
  MAIL_FROM: [/^(mail|email)_?(from|sender|address)$/i],
};
function aliasWarnings() {
  const seen = [];
  const names = Object.keys(process.env);
  for (const want of Object.keys(ENV_ALIASES)) {
    if (env(want)) continue;                     // exact name is fine
    const hits = names.filter((n) => n !== want && ENV_ALIASES[want].some((re) => re.test(n)) && env(n));
    for (const h of hits) seen.push({ found: h, should_be: want });
  }
  return seen;
}

const MAIL_PROVIDER_OF = (p) =>
  (p === "resend" && env("RESEND_API_KEY")) ||
  (p === "brevo" && env("BREVO_API_KEY")) ||
  (p === "smtp" && env("SMTP_URL")) ? p : null;
const MAIL_PROVIDER = () =>
  env("RESEND_API_KEY") ? "resend" : env("BREVO_API_KEY") ? "brevo" : env("SMTP_URL") ? "smtp" : null;

const OTP_TEXT = (code, mins) => `Your BriefReady code is ${code}. It expires in ${mins} minutes. Never share it with anyone.`;

async function sendSmsVia(provider, to, code) {
  const digits = String(to).replace(/\D/g, "");
  try {
    if (provider === "msg91") {
      // Flow API — create an OTP template in the MSG91 dashboard first.
      const r = await fetch("https://control.msg91.com/api/v5/flow/", {
        method: "POST",
        headers: { "Content-Type": "application/json", authkey: env("MSG91_AUTH_KEY") },
        body: JSON.stringify({
          template_id: env("MSG91_TEMPLATE_ID"),
          sender: env("MSG91_SENDER") || "BRIFRD",
          recipients: [{ mobiles: digits, var1: code, var2: "10" }],
        }),
      });
      if (!r.ok) console.error("[otp:msg91]", r.status, (await r.text()).slice(0, 200));
      return r.ok;
    }
    // Twilio REST (basic auth) — no SDK needed.
    const sid = env("TWILIO_ACCOUNT_SID");
    const auth = Buffer.from(sid + ":" + env("TWILIO_AUTH_TOKEN")).toString("base64");
    const body = new URLSearchParams({ To: to, From: env("TWILIO_FROM"), Body: OTP_TEXT(code, 10) });
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: "Basic " + auth, "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!r.ok) console.error("[otp:twilio]", r.status, (await r.text()).slice(0, 200));
    return r.ok;
  } catch (e) { console.error("[otp:sms:" + provider + "]", e.message); return false; }
}

/* Same rule as email: every configured SMS provider is tried in order, first
   acceptance wins. One dead provider does not block the other. */
function SMS_PROVIDER_OF(p) {
  if (p === "msg91") return env("MSG91_AUTH_KEY") && env("MSG91_TEMPLATE_ID") ? "msg91" : null;
  if (p === "twilio") return env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") && env("TWILIO_FROM") ? "twilio" : null;
  return null;
}
async function sendSms(to, code) {
  for (const provider of ["msg91", "twilio"]) {
    if (!SMS_PROVIDER_OF(provider)) continue;
    if (await sendSmsVia(provider, to, code)) return provider;
    console.error(`[otp:sms:${provider}] rejected the message — trying the next configured provider`);
  }
  return null;
}

const OTP_HTML = (code) => `<!doctype html><html><body style="margin:0;background:#0b0f0e;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:34px 16px">
    <table width="100%" style="max-width:440px;background:#111917;border:1px solid #24312e;border-radius:18px" cellpadding="0" cellspacing="0">
      <tr><td style="padding:26px 26px 0">
        <div style="font-size:17px;font-weight:700;color:#e8f1ed;letter-spacing:-.02em">BriefReady</div>
        <p style="color:#9fb3ac;font-size:13.5px;line-height:1.6;margin:14px 0 0">Here is your sign-in code. It works for 10 minutes and can be used once.</p>
      </td></tr>
      <tr><td align="center" style="padding:22px 26px">
        <div style="font:700 34px/1 ui-monospace,monospace;letter-spacing:14px;color:#bdf0d8;background:#0d1513;border:1px solid #24312e;border-radius:14px;padding:18px 0 18px 14px">${code}</div>
      </td></tr>
      <tr><td style="padding:0 26px 26px">
        <p style="color:#6f847d;font-size:11.5px;line-height:1.6;margin:0">Didn't request this? Ignore the mail — nobody can sign in without the code.</p>
      </td></tr>
    </table>
  </td></tr></table></body></html>`;

function smtpSend(to, subject, html) {
  // Minimal SMTPS (implicit TLS, port 465) client — works with Resend/Postmark/SES/Gmail.
  const tls = require("tls");
  const url = new URL(env("SMTP_URL"));
  const from = env("MAIL_FROM") || url.username;
  const host = url.hostname;
  const port = Number(url.port || 465);
  const user = decodeURIComponent(url.username);
  const pass = decodeURIComponent(url.password);
  const b64 = (s) => Buffer.from(s).toString("base64");
  const head = [
    `From: BriefReady <${from}>`, `To: <${to}>`, `Subject: ${subject}`,
    "MIME-Version: 1.0", 'Content-Type: text/html; charset="utf-8"',
    "Content-Transfer-Encoding: base64", "",
  ].join("\r\n");

  return new Promise((resolve) => {
    const sock = tls.connect({ host, port, servername: host, timeout: 8000 }, () => {});
    sock.on("timeout", () => { try { sock.destroy(); } catch (e) {} resolve(false); });
    sock.on("error", (e) => { console.error("[otp:smtp]", e.message); resolve(false); });
    let done = false;
    const finish = (ok, why) => {
      if (done) return; done = true;
      if (!ok) console.error("[otp:smtp]", why);
      try { sock.end("QUIT\r\n"); } catch (e) {}
      resolve(ok);
    };
    const step = [];
    sock.on("data", (buf) => {
      const line = buf.toString();
      const codeOf = (line.match(/^(\d{3})/) || [])[1];
      if (!codeOf) return;
      if (codeOf[0] === "4" || codeOf[0] === "5") return finish(false, line.trim().slice(0, 120));
      const next = { 220: 1, 250: 2, 354: 3, 235: 2, 221: 4 }[codeOf];
      if (next === 1) sock.write("EHLO briefready\r\n");
      else if (next === 2 && step.length === 0) { step.push(1); sock.write("AUTH LOGIN\r\n"); }
      else if (codeOf === "334" && step.length === 1) { step.push(1); sock.write(b64(user) + "\r\n"); }
      else if (codeOf === "334" && step.length === 2) { step.push(1); sock.write(b64(pass) + "\r\n"); }
      else if (codeOf === "235") {
        step.push(1);
        sock.write(`MAIL FROM:<${from}>\r\n`);
      } else if (codeOf === "250" && step.length === 3) { sock.write(`RCPT TO:<${to}>\r\n`); }
      else if (codeOf === "250" && step.length === 4) { sock.write("DATA\r\n"); }
      else if (codeOf === "354") {
        sock.write(head + b64(html) + "\r\n.\r\n");
      } else if (codeOf === "250" && step.length >= 5) finish(true);
    });
    sock.on("error", (e) => finish(false, e.message));
    sock.setTimeout(12000, () => finish(false, "timeout"));
  });
}

/* One attempt against one provider. Returns true only when the provider
   accepted the message; errors are logged with the provider name so a bad key
   is obvious instead of silent. */
async function sendEmailVia(provider, to, code) {
  const from = env("MAIL_FROM") || "BriefReady <onboarding@resend.dev>";
  if (provider === "resend") {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env("RESEND_API_KEY"), "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: `Your BriefReady code: ${code}`, html: OTP_HTML(code) }),
    });
    if (!r.ok) console.error("[otp:resend]", r.status, (await r.text()).slice(0, 200));
    return r.ok;
  }
  if (provider === "brevo") {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": env("BREVO_API_KEY"), "Content-Type": "application/json" },
      body: JSON.stringify({
        sender: { name: "BriefReady", email: (from.match(/<(.+)>/) || [, from])[1] },
        to: [{ email: to }], subject: `Your BriefReady code: ${code}`, htmlContent: OTP_HTML(code),
      }),
    });
    if (!r.ok) console.error("[otp:brevo]", r.status, (await r.text()).slice(0, 200));
    return r.ok;
  }
  if (provider === "smtp") return (await smtpSend(to, `Your BriefReady code: ${code}`, OTP_HTML(code))) === true;
  return false;
}

/* Turn a provider's refusal into the one sentence the user actually needs.
   Brevo, Resend and SMTP all fail differently and the raw bodies are long. */
function explainMailFailure(provider, status, text) {
  const t = String(text || "");
  const low = t.toLowerCase();
  const hint = (h) => ({ provider, status, raw: t.slice(0, 400), hint: h });
  if (status === 401 || status === 403)
    return hint(provider === "brevo"
      ? "Brevo ne key reject kar di. Do cheezein dekho: (1) key poora copy hua hai — Brevo me SMTP & API → API Keys → nayi key banao aur ek hi baar dikhti hai, (2) key me aage-peeche space ya newline na ho. Sahi key 'xkeysib-' se shuru hoti hai."
      : "Provider ne key reject kar di. Key dobara copy karo — aage-peeche space nahi hona chahiye.");
  if (status === 400 && /sender|from|verified|domain/i.test(low))
    return hint("Sender address verify nahi hai. Brevo me free plan pe sirf wahi email bhej sakte ho jo tumne account me verify kiya hai. MAIL_FROM me apna verified gmail daalo (jaise tum@gmail.com), koi @yourdomain nahi.");
  if (status === 400 && /recipient|invalid.*email/i.test(low))
    return hint("Recipient email galat lag raha hai.");
  if (status === 402 || status === 429)
    return hint("Free quota khatam ya rate limit — thodi der baad try karo.");
  if (status >= 500) return hint("Provider down hai — baad me try karo.");
  return hint("Provider ne request accept nahi ki. Neeche uska poora jawab hai.");
}

/* probeMail — send a real test message and report exactly what happened.
   This is the difference between "key kaam nahi kar rahi" and knowing WHY. */
async function probeMail(to) {
  const target = String(to || "").trim() || env("MAIL_FROM") || "test@example.com";
  const status = deliveryStatus();
  const configured = ["resend", "brevo", "smtp"].filter((p) => MAIL_PROVIDER_OF(p));
  const misnamed = aliasWarnings();
  if (!configured.length && misnamed.length)
    return {
      ok: false, stage: "misnamed", key_seen: false, misnamed,
      hint: "Key mil gayi, par naam galat hai: " + misnamed.map((a) => a.found + " → " + a.should_be).join(", ") +
            ". Vercel me exact naam BREVO_API_KEY chahiye (all caps, underscore). Naam badal ke Redeploy karo.",
    };
  if (!configured.length)
    return {
      ok: false, stage: "config", misnamed: [],
      key_seen: false,
      hint: "Server ko koi mail key mil hi nahi rahi. Vercel → Settings → Environment Variables me BREVO_API_KEY add karo, ENVIRONMENTS me Production+Preview+Development teeno tick karo, phir Deployments → Redeploy. Env var add karne se purana deployment nahi badalta.",
      providers: status.providers && status.providers.email,
      env_files: status.env_files || [],
    };

  const results = [];
  for (const p of configured) {
    const code = "123456";
    let ok = false, detail = null;
    try {
      if (p === "brevo") {
        const r = await fetch("https://api.brevo.com/v3/smtp/email", {
          method: "POST",
          headers: { "api-key": env("BREVO_API_KEY"), "Content-Type": "application/json" },
          body: JSON.stringify({
            sender: { name: "BriefReady", email: ((env("MAIL_FROM") || "").match(/<(.+)>/) || [null, env("MAIL_FROM") || "noreply@example.com"])[1] },
            to: [{ email: target }],
            subject: "BriefReady — test email",
            htmlContent: "<p>Ye ek test hai. Agar ye mail tumhe mil gaya to Brevo sahi lag gayi hai.</p>",
          }),
        });
        ok = r.ok;
        if (!ok) detail = explainMailFailure("brevo", r.status, await r.text());
        else { const j = await r.json().catch(() => ({})); detail = { provider: "brevo", status: r.status, messageId: j.messageId || null }; }
      } else if (p === "resend") {
        const r = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: "Bearer " + env("RESEND_API_KEY"), "Content-Type": "application/json" },
          body: JSON.stringify({ from: env("MAIL_FROM") || "onboarding@resend.dev", to: [target], subject: "BriefReady — test email", html: "<p>Test.</p>" }),
        });
        ok = r.ok;
        detail = ok ? { provider: "resend", status: r.status } : explainMailFailure("resend", r.status, await r.text());
      } else {
        ok = (await smtpSend(target, "BriefReady — test email", "<p>Test.</p>")) === true;
        detail = ok ? { provider: "smtp", status: 250 } : { provider: "smtp", status: 0, hint: "SMTP connect nahi hua — SMTP_URL aur port check karo (587 = STARTTLS, 465 = SSL)." };
      }
    } catch (e) {
      detail = { provider: p, status: 0, hint: "Network/URL error: " + e.message };
    }
    results.push(Object.assign({ test_to: target }, detail, { ok }));
    if (ok) break;                       // first working provider wins, same as real sends
  }

  const first = results[0] || {};
  return {
    ok: results.some((r) => r.ok),
    stage: results.some((r) => r.ok) ? "sent" : "provider",
    key_seen: true,
    forced_provider: env("MAIL_PROVIDER") || null,
    mail_from: env("MAIL_FROM") || null,
    results,
    hint: first.ok ? null : first.hint,
    note: "Agar provider ne accept kar liya par mail inbox me nahi aaya — spam folder dekho, aur Brevo me sender verify hone chahiye.",
  };
}

/* Fill every key you like — this tries each configured mail provider in turn
   and stops at the first one that accepts the message. A wrong key on Resend
   no longer kills the OTP when a working Brevo/SMTP is also configured. */
async function sendEmail(to, code) {
  const order = ["resend", "brevo", "smtp"].filter((p) => MAIL_PROVIDER_OF(p));
  for (const provider of order) {
    try {
      if (await sendEmailVia(provider, to, code)) return provider;
      console.error(`[otp:email:${provider}] rejected the message — trying the next configured provider`);
    } catch (e) {
      console.error(`[otp:email:${provider}]`, e.message);
    }
  }
  return null;
}

/**
 * Returns the delivery channel actually used:
 *   "sms" | "email"  → really sent
 *   "demo-inline"    → no provider configured, code is shown in the UI
 *   "failed"         → a provider was configured but the send failed
 */
/* Real WhatsApp send (Meta Cloud API or Twilio WhatsApp). Plain fetch, no SDK. */
async function sendWhatsAppVia(provider, to, code) {
  const digits = String(to).replace(/\D/g, "");
  try {
    if (provider === "meta") {
      const r = await fetch("https://graph.facebook.com/v21.0/" + env("WHATSAPP_PHONE_ID") + "/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + env("WHATSAPP_TOKEN") },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: digits,
          type: "text",
          text: { body: OTP_TEXT(code, 10) },
        }),
      });
      if (!r.ok) console.error("[otp:whatsapp:meta]", r.status, (await r.text()).slice(0, 200));
      return r.ok;
    }
    const sid = env("TWILIO_ACCOUNT_SID");
    const auth = Buffer.from(sid + ":" + env("TWILIO_AUTH_TOKEN")).toString("base64");
    const from = "whatsapp:" + String(env("TWILIO_WHATSAPP_FROM") || env("TWILIO_FROM")).replace(/^whatsapp:/, "");
    const body = new URLSearchParams({ To: "whatsapp:" + (digits.startsWith("+") ? digits : "+" + digits), From: from, Body: OTP_TEXT(code, 10) });
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: "Basic " + auth, "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!r.ok) console.error("[otp:whatsapp:twilio]", r.status, (await r.text()).slice(0, 200));
    return r.ok;
  } catch (e) { console.error("[otp:whatsapp:" + provider + "]", e.message); return false; }
}

function WA_PROVIDER_OF(p) {
  if (p === "meta") return env("WHATSAPP_TOKEN") && env("WHATSAPP_PHONE_ID") ? "meta" : null;
  if (p === "twilio") return env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") &&
    (env("TWILIO_WHATSAPP_FROM") || env("TWILIO_FROM")) ? "twilio" : null;
  return null;
}
async function sendWhatsApp(to, code) {
  for (const provider of ["meta", "twilio"]) {
    if (!WA_PROVIDER_OF(provider)) continue;
    if (await sendWhatsAppVia(provider, to, code)) return provider;
    console.error(`[otp:whatsapp:${provider}] rejected the message — trying the next configured provider`);
  }
  return null;
}

async function deliverOtp({ channel, value }, code) {
  if (channel === "email") {
    if (MAIL_PROVIDER()) {
      const used = await sendEmail(value, code);
      console.log(`[otp:email] ${value} → ${used ? "sent via " + used : "FAILED (every configured provider rejected it)"}`);
      return used ? "email" : "failed";
    }
    console.log(`[otp:demo] email sign-up, no mail provider → ${value} → ${code}`);
    return "demo-inline";
  }
  // phone: WhatsApp first (that is what the product promises), SMS as fallback
  if (WA_PROVIDER()) {
    const usedWa = await sendWhatsApp(value, code);
    console.log(`[otp:whatsapp] ${value} → ${usedWa ? "sent via " + usedWa : "FAILED"}`);
    if (usedWa) return "whatsapp";
    if (SMS_PROVIDER()) {
      const usedSms = await sendSms(value, code);
      console.log(`[otp:sms-fallback] ${value} → ${usedSms ? "sent via " + usedSms : "FAILED"}`);
      return usedSms ? "sms" : "failed";
    }
    return "failed";
  }
  if (SMS_PROVIDER()) {
    const usedSms = await sendSms(value, code);
    console.log(`[otp:sms] ${value} → ${usedSms ? "sent via " + usedSms : "FAILED"}`);
    return usedSms ? "sms" : "failed";
  }
  console.log(`[otp:demo] mobile sign-up, no WhatsApp/SMS provider → ${value} → ${code}`);
  return "demo-inline";
}

/* Every OTP provider, which one this build will actually use, and which of the
   keys that provider needs are still empty. Filling keys for a provider that is
   not first in line does nothing — this report says that out loud instead of
   letting someone paste five keys and wonder why nothing changed. */
function deliveryStatus() {
  const r = ROUTE();
  const has = (k) => !!env(k);
  const emailKeys = [
    { id: "resend", label: "Resend", keys: ["RESEND_API_KEY"], also: ["MAIL_FROM"] },
    { id: "brevo", label: "Brevo", keys: ["BREVO_API_KEY"], also: ["MAIL_FROM"] },
    { id: "smtp", label: "SMTP", keys: ["SMTP_URL"], also: ["MAIL_FROM"] },
  ].map((p) => ({ ...p, ready: p.keys.every(has), missing: p.keys.filter((k) => !has(k)) }));
  const waKeys = [
    { id: "meta", label: "Meta WhatsApp Cloud", keys: ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID"] },
    { id: "twilio", label: "Twilio WhatsApp", keys: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM"] },
  ].map((p) => ({ ...p, ready: p.keys.every(has), missing: p.keys.filter((k) => !has(k)) }));
  const smsKeys = [
    { id: "msg91", label: "MSG91", keys: ["MSG91_AUTH_KEY", "MSG91_SENDER", "MSG91_TEMPLATE_ID"] },
    { id: "twilio", label: "Twilio SMS", keys: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"] },
  ].map((p) => ({ ...p, ready: p.keys.every(has), missing: p.keys.filter((k) => !has(k)) }));

  /* the pick is FIRST configured in code order — same order as deliverOtp() */
  const emailPick = MAIL_PROVIDER(), waPick = WA_PROVIDER(), smsPick = SMS_PROVIDER();
  const activeEmail = emailKeys.find((p) => p.id === emailPick) || null;

  return {
    sms: smsPick, whatsapp: waPick, email: emailPick,
    mode: r.email || r.whatsapp || r.sms ? "live" : "demo",
    routes: {
      email: r.email ? "email" : "demo (code shown on screen)",
      phone: r.whatsapp ? "whatsapp" : r.sms ? "sms" : "demo (code shown on screen)",
    },
    /* what is used, and what else is configured but ignored */
    picks: { email: emailPick, whatsapp: waPick, sms: smsPick },
    ignored_email: emailKeys.filter((p) => p.ready && p.id !== emailPick).map((p) => p.label),
    providers: { email: emailKeys, whatsapp: waKeys, sms: smsKeys },
    /* filling several keys is safe: each channel tries every configured
       provider in order and stops at the first one that accepts */
    /* a key sitting under the wrong NAME is the single most common "my key
       doesn't work" — surface it here instead of leaving them guessing */
    misnamed: aliasWarnings(),
    note: aliasWarnings().length
      ? "Ek key mili par galat naam se: " + aliasWarnings().map((a) => a.found + " → " + a.should_be).join(", ") + ". Naam badal do, warna app use nahi karega."
      : !r.email
      ? "No mail key is set, so email sign-ups show the code on screen (demo mode). Fill ONE of: RESEND_API_KEY, BREVO_API_KEY or SMTP_URL."
      : `Email OTP is live — ${emailKeys.filter((p) => p.ready).map((p) => p.label).join(", ")} configured.` +
        (emailKeys.filter((p) => p.ready).length > 1 ? " They are tried in order: Resend → Brevo → SMTP." : ""),
  };
}

/* ---------------- community seed ---------------- */
const THREADS = [
  {
    key: "t1", room: "redflags", tag: "red flag", sample: true,
    title: "“Payment on delivery after approval” — how do you push back?",
    body: "Client wants the full build delivered before any payment, then they'll ‘approve and pay’. I quoted 6 weeks of work. What's the polite but firm reply?",
    answer: "Split it into milestones. “I work in two milestones: 50% to begin, 50% at sign-off. The files are released on final payment.” If they say no, they're telling you what the next 6 weeks look like.",
    votes: 0, user: "BriefReady team", craft: "starter",
  },
  {
    key: "t2", sample: true, room: "pricing", tag: "rates",
    title: "What are you charging for a 6-page bakery site in 2026?",
    body: "Menu, gallery, contact, about, offers, home. Client supplies photos. I want to benchmark before I send the quote.",
    answer: "Delhi: ₹35k–₹62k for that shape. Go up if you're arranging hosting and content. The gallery page is where the hours disappear — cap it at 20 images in the brief.",
    votes: 0, user: "BriefReady team", craft: "starter",
  },
  {
    key: "t3", sample: true, room: "web", tag: "scope",
    title: "Client added 9 pages ‘that were obviously included’ — how to re-quote mid-project?",
    body: "We signed off on 4 pages. Now there's a ‘small addition’ of 9 more. I don't want to lose the client but I also can't eat 30 hours.",
    answer: "Don't argue about what was included — ask what it's worth versus what ships first. “I can add those 9 pages in a phase 2 for ₹X, or we hold the launch date. Which works better?”",
    votes: 0, user: "BriefReady team", craft: "starter",
  },
  {
    key: "t4", sample: true, room: "copy", tag: "scripts",
    title: "My 44-word reply that ends 80% of “make it modern” threads",
    body: "Sharing the exact message I paste now. It's short, friendly, and it moves the ambiguity back to the client without sounding defensive.",
    answer: "“Before I put a scope and price together — three quick things: how many pages for launch, which reference site feels closest, and the exact date you need it live.”",
    votes: 0, user: "BriefReady team", craft: "starter",
  },
  {
    key: "t5", sample: true, room: "brand", tag: "contract",
    title: "Handing over source files: do you include them or charge extra?",
    body: "Client assumes the .ai and Figma files are included. My quote said ‘final logo files’. Where's the line?",
    answer: "Charge for editable source. Deliver print-ready + web-ready as standard, then “editable master files + ₹4,000”. Nobody minds paying once it's a named line item.",
    votes: 0, user: "BriefReady team", craft: "starter",
  },
  {
    key: "t6", sample: true, room: "video", tag: "deadline",
    title: "Rush fee maths — what do you actually charge for a 48-hour turnaround?",
    body: "Every client says urgent. I want a formula instead of a feeling.",
    answer: "1.5× for 48 hours, 2× for 24 hours, and the same revision count — not unlimited. Write the multiplier into your rate card so it's never a negotiation.",
    votes: 0, user: "BriefReady team", craft: "starter",
  },
];

/* ---------------- demo projects for a brand-new account ---------------- */
function demoProjects(userId) {
  const inDays = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  };
  return [
    { title: "Nordic SaaS landing page", client: "Halden Labs", difficulty: 3, hours: 22, due: inDays(2), stage: "In revision", fee: 48000, cost: 6000, xp: 240 },
    { title: "Bakery site + menu", client: "Priya's Bakery", difficulty: 2, hours: 18, due: inDays(6), stage: "Brief sent", fee: 36000, cost: 3200, xp: 180 },
    { title: "Café brand identity", client: "Casa Verde", difficulty: 4, hours: 26, due: inDays(11), stage: "Discovery", fee: 92000, cost: 9000, xp: 320 },
    { title: "Pitch deck refresh", client: "Kite Ventures", difficulty: 1, hours: 8, due: inDays(-1), stage: "Delivered", fee: 18000, cost: 1200, xp: 120 },
  ];
}

/* one switch, read in one place: is this database holding sample content? */
function demoMode() {
  return String(process.env.SEED_DEMO_DATA || "1").trim() !== "0";
}

async function seedForUser(userId) {
  const db = require("./db");
  /* SEED_DEMO_DATA=0 turns the four sample projects OFF for every new account.
     Deploy with that set and no account ever receives demo rows; leave it unset
     (or 1) for a demo/portfolio build where an empty board looks broken. */
  if (String(process.env.SEED_DEMO_DATA || "1").trim() === "0") return;
  if ((await db.listProjects(userId)).length) return;   // never overwrite real work
  for (const p of demoProjects(userId)) {
    await db.insertProject({ user_id: userId, source: "sample", ...p });
  }
}

/* ---------------- one-time bootstrap ---------------- */
async function bootstrap(db) {
  /* SEED_DEMO_DATA=0 → nothing is seeded at all: no starter threads, no demo
     account. The community opens empty and the composer is the first thing a
     member sees. */
  if (!demoMode()) return;

  /* A clearly-labelled DEMO runner, so a fresh install has one row on the
     leaderboard instead of a blank rectangle. The row is demo:true and the
     board prints "demo" next to it. Its XP is the sum of the XP column of the
     sample projects it actually holds — not a typed-in number — and its money
     columns are shown as "—" because sample fees are not real revenue. */
  const demo = db.demoAccount ? await db.demoAccount() : null;
  if (demo) {
    if (!(await db.listProjects(demo.id)).length) {
      const rows = demoProjects(demo.id);
      for (const p of rows) {
        await db.insertProject({ user_id: demo.id, source: "sample", ...p });
      }
      const xp = rows.reduce((a, r) => a + (Number(r.xp) || 0), 0);
      const cur = Number((await db.userById(demo.id)).xp) || 0;
      if (cur !== xp) await db.addXp(demo.id, xp - cur);
    }
  }
  if ((await db.countThreads()) === 0) {
    for (const t of THREADS) {
      const row = await db.insertThread({
        user_id: null, room: t.room, tag: t.tag, title: t.title, body: t.body,
        author: t.user, answer: t.answer, votes: t.votes, source: "sample",
      });
      await db.insertReply({ thread_id: row.id, user_id: null, author: t.user, body: t.answer });
    }
    console.log(`[seed] ${await db.countThreads()} community threads`);
  }
}

module.exports = {
  probeMail,
  ROOMS, AGENT_GREETING, deliverOtp, deliveryStatus, sendWhatsApp, WA_PROVIDER, ROUTE, seedForUser, bootstrap, demoProjects, demoMode,
};
