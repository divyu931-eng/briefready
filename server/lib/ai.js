/* ============================================================
   BRIEFREADY — server/lib/ai.js
   ONE AI layer. Every model call in the app goes through here.

   Providers (all optional, all from a single config file):
     gemini  → Google Generative Language API   (schema-locked audit)
     openai  → Chat Completions (JSON mode)     (audit + agent fallback)
     groq    → OpenAI-compatible chat           (fast agent text)
     github  → repo facts + tree reading
   When no key is configured the deterministic rule engine in
   pipeline.js answers instead — the app never breaks, and it
   never pretends a model answered.
   ============================================================ */
(function () {
  "use strict";
  const fs = require("fs");
  const path = require("path");

  /* ---------- config loading ----------
     Priority:  env var  >  briefready.config.js (repo root)  >  ~/.briefready/config.js
     The config file is plain JS so it can hold comments and be edited by hand. */
  function loadConfig() {
    const roots = [
      path.join(__dirname, "..", ".."),          // app root (dev + one-file build)
      path.join(process.cwd()),
      path.join(process.env.HOME || process.env.USERPROFILE || ".", ".briefready"),
    ];
    const names = ["briefready.config.js", "briefready.keys.js", "config.local.js"];
    for (const r of roots) {
      for (const n of names) {
        const p = path.join(r, n);
        try {
          if (fs.existsSync(p)) {
            try {
              const req = require;
              if (req && req.cache && req.resolve) delete req.cache[req.resolve(p)];
            } catch (e) { /* bundled build: config is loaded by the host */ }
            const cfg = require(p);
            cfg.__file = p;
            return cfg;
          }
        } catch (e) {
          console.error("[ai] config load failed", p, e.message);
        }
      }
    }
    return { __file: null };
  }

  /* ---------- .env support ----------
     People expect a .env file. We read .env (next to the app, in the cwd, or in
     ~/.briefready) and copy the known keys into process.env. A real environment
     variable always wins, so CI/production behaves exactly as before. */
  const ENV_KEYS = [
    "GEMINI_API_KEY","GOOGLE_API_KEY","OPENAI_API_KEY","GROQ_API_KEY","GROK_API_KEY","GITHUB_TOKEN",
    "RESEND_API_KEY","MAIL_FROM","BREVO_API_KEY","SMTP_URL",
    "MSG91_AUTH_KEY","MSG91_SENDER","MSG91_TEMPLATE_ID",
    "TWILIO_ACCOUNT_SID","TWILIO_AUTH_TOKEN","TWILIO_FROM","TWILIO_WHATSAPP_FROM",
    "WHATSAPP_TOKEN","WHATSAPP_PHONE_ID","GITHUB_WATCH_MINUTES","GITHUB_WEBHOOK_SECRET",
    /* payments · UPI only */
    "UPI_ID","UPI_PAYEE_NAME","ADMIN_TOKEN","SEED_DEMO_DATA","DEV_OTP_CODE",
    "PORT","HOST","DATA_DIR","APP_URL","AI_COOLDOWN_MS",
  ];
  const ENV_FILES = (function loadDotEnv() {
    const dirs = [
      path.join(__dirname, "..", ".."),   // dev: app root
      __dirname,                          // one-file build: next to briefready.js
      process.cwd(),
      path.join(process.env.HOME || process.env.USERPROFILE || ".", ".briefready"),
    ];
    const found = [];
    for (const d of dirs) {
      const file = path.join(d, ".env");
      try {
        if (!fs.existsSync(file)) continue;
        fs.readFileSync(file, "utf8").split(/\r?\n/).forEach((line) => {
          const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
          if (!m) return;
          const val = m[2].trim().replace(/^["']|["']$/g, "");
          if (!process.env[m[1]]) process.env[m[1]] = val;
        });
        found.push(file);
      } catch (e) { console.error("[env]", file, e.message); }
    }
    return found.filter((f, i) => found.indexOf(f) === i);
  })();

  /* ---------- built-in provider table ----------
     This is what makes a bare .env enough: every provider knows which env var
     holds its key, so a filled .env works with no config file at all.
     briefready.config.js can still override any of these values. */
  const BUILTIN = {
    gemini: { env: "GEMINI_API_KEY", key: "", base: "https://generativelanguage.googleapis.com/v1beta" },
    openai: { env: "OPENAI_API_KEY", key: "", base: "https://api.openai.com/v1" },
    groq:   { env: "GROQ_API_KEY",   key: "", base: "https://api.groq.com/openai/v1" },
    github: { env: "GITHUB_TOKEN",   key: "" },
  };

  const cfg = loadConfig();
  const merged = (cfg.providers && Object.keys(cfg.providers).length) ? cfg.providers : BUILTIN;
  const provider = (name) => merged[name] || BUILTIN[name] || {};
  /* Alternate env names people actually use. Google ships GOOGLE_API_KEY,
     Groq users sometimes paste it as GROK_API_KEY — one extra lookup each, so a
     correct key in a slightly different variable is not silently ignored. */
  const ALT_ENV = {
    gemini: ["GOOGLE_API_KEY", "GEMINI_KEY"],
    openai: ["OPEN_AI_KEY"],
    groq: ["GROK_API_KEY", "GROQ_KEY"],
  };
  const KEY_RE = {
    gemini: /^AIza[0-9A-Za-z_\-]{20,}$/,
    openai: /^sk-[A-Za-z0-9_\-]{20,}$/,
    groq: /^gsk_[A-Za-z0-9]{20,}$/,
  };
  const clean = (v) => String(v || "")
    .replace(/^\s+|\s+$/g, "")           // pasted keys often carry a space
    .replace(/^["'`]+|["'`]+$/g, "")      // and sometimes quotes
    .replace(/^(Bearer|bearer)\s+/, "");
  const key = (name) => {
    const p = provider(name) || {};
    const envName = p.env || (BUILTIN[name] ? BUILTIN[name].env : "");
    const candidates = [envName].concat(ALT_ENV[name] || []).filter(Boolean);
    for (const n of candidates) {
      const v = clean(process.env[n]);
      if (v) return v;
    }
    return clean(p.key);
  };

  const AI = {
    configFile: cfg.__file,
    envFiles: ENV_FILES,
    provider,
    key,
    model(name) {
      const defaults = {
        audit: (cfg.models && cfg.models.audit) || "gemini-2.5-flash",
        agent: (cfg.models && cfg.models.agent) || "gemini-2.5-flash",
        openai: "gpt-4o-mini",
        /* Groq retires models often (llama-3.3-70b went Enterprise-only), so the
           caller walks a CHAIN instead of failing on one dead name. */
        fast: (process.env.GROQ_MODEL || "").trim() || "openai/gpt-oss-120b",
        fastChain: ((process.env.GROQ_MODEL_FALLBACKS || "").trim()
          ? (process.env.GROQ_MODEL_FALLBACKS || "").split(",").map((x) => x.trim()).filter(Boolean)
          : ["openai/gpt-oss-20b", "llama-3.1-8b-instant"])
          .concat([(process.env.GROQ_MODEL || "").trim() || "openai/gpt-oss-120b"]),
      };
      return (cfg.models && cfg.models[name]) || defaults[name];
    },
    temperature(name) {
      return Number((cfg.temperature && cfg.temperature[name]) ?? (name === "audit" ? 0.1 : 0.5));
    },
    status() {
      return {
        config: cfg.__file,
        env: ENV_FILES,
        envFiles: ENV_FILES,
        providers: ["gemini", "openai", "groq", "github"].map((n) => ({
          name: n,
          configured: !!key(n),
          /* a key that is present but obviously mistyped (short, spaces, wrong
             prefix) is reported here instead of failing later at the provider */
          key_looks_valid: !key(n) ? null : (KEY_RE[n] ? KEY_RE[n].test(key(n)) : key(n).length >= 12),
          key_source: (function () {
            const names = [provider(n).env || (BUILTIN[n] || {}).env].concat(ALT_ENV[n] || []).filter(Boolean);
            for (const nm of names) if (clean(process.env[nm])) return nm;
            return (provider(n) || {}).key ? "briefready.config.js" : null;
          })(),
          envVar: provider(n).env || (BUILTIN[n] || {}).env || null,
          model: n === "github" ? "REST (repo import)" : this.model(n === "groq" ? "fast" : n === "openai" ? "openai" : "audit"),
          base: provider(n).base || null,
        })),
        live: !!(key("gemini") || key("openai") || key("groq")),
        /* fill all three if you like — every audit/agent call already walks the
           whole list and uses the first provider that answers, so extra keys are
           a fallback, never a conflict */
        order: { audit: ORDER.audit.slice(), agent: ORDER.agent.slice() },
        cooling: Object.keys(cooling).filter(isCooling).map((n) => ({
          name: n,
          seconds_left: Math.max(0, Math.round((cooling[n].until - Date.now()) / 1000)),
          reason: cooling[n].reason,
          status: cooling[n].status,
        })),
        cooldown_seconds: Math.round(COOLDOWN_MS / 1000),
        note: (function () {
          const have = ["gemini", "openai", "groq"].filter((n) => key(n) && !isCooling(n));
          const downNames = ["gemini", "openai", "groq"].filter((n) => key(n) && isCooling(n));
          if (downNames.length && have.length)
            return `${downNames.join(", ")} failed (key/credit) and is cooling; ${have.length === 1 ? "only " + have[0] + " will answer" : have.join(", ") + " will be tried in turn"} until the cool-down ends.`;
          if (!have.length && downNames.length)
            return `${downNames.join(", ")} failed (key/credit) and is cooling — the rule engine answers meanwhile, and the key is retried automatically.`;
          if (!have.length) return "No model key set — the deterministic rule engine answers instead. Fill any one of GEMINI_API_KEY / OPENAI_API_KEY / GROQ_API_KEY.";
          if (have.length === 1) return `${have[0]} is live; if it errors the app falls back to the rule engine.`;
          return `${have.join(" + ")} are all set. Each call tries them in order (${ORDER.audit.join(" → ")} for audits) and stops at the first good answer.`;
        })(),
      };
    },
  };

  /* ---------- tiny JSON fetch ---------- */
  async function post(url, body, headers, timeoutMs) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs || 45000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: Object.assign({ "Content-Type": "application/json" }, headers),
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch (e) {}
      if (!res.ok) {
        const detail = (json && (json.error && (json.error.message || json.error) || json.message)) || text.slice(0, 240);
        const err = new Error("HTTP " + res.status + " · " + detail);
        err.status = res.status;
        throw err;
      }
      return json;
    } finally { clearTimeout(t); }
  }

  /* ---------- Gemini: schema-locked JSON ---------- */
  async function gemini(systemInstruction, userText, opts) {
    const k = key("gemini");
    if (!k) throw new Error("gemini key missing");
    const base = provider("gemini").base || "https://generativelanguage.googleapis.com/v1beta";
    const model = opts.model || AI.model("audit");
    const body = {
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: "user", parts: [{ text: userText }] }],
      generationConfig: {
        temperature: opts.temperature ?? AI.temperature("audit"),
        responseMimeType: opts.json ? "application/json" : "text/plain",
        maxOutputTokens: opts.maxTokens || 4096,
      },
    };
    if (opts.jsonSchema) {
      body.generationConfig.responseSchema = opts.jsonSchema;
      body.generationConfig.responseMimeType = "application/json";
    }
    /* a retired model name returns 404, which is NOT a key problem — walk the
       configured fallback chain before giving up */
    const models = opts.model ? [opts.model]
      : [model].concat(["gemini-2.0-flash", "gemini-1.5-flash"].filter((m) => m !== model));
    let out = null, lastErr = null;
    for (const m of models) {
      try {
        out = await post(base + "/models/" + m + ":generateContent?key=" + encodeURIComponent(k), body, {}, opts.timeout);
        if (out) { opts.__modelUsed = m; break; }
      } catch (e) {
        lastErr = e;
        if (e.status === 404) continue;      // model not found → next in chain
        throw e;                             // auth/quota → fail fast, caller cools down
      }
    }
    if (!out) throw lastErr;
    const cand = (out.candidates && out.candidates[0]) || {};
    const text = ((cand.content && cand.content.parts) || []).map((p) => p.text || "").join("");
    if (!text) throw new Error("gemini returned no text (" + ((out.promptFeedback && out.promptFeedback.blockReason) || cand.finishReason || "empty") + ")");
    return { text, model: opts.__modelUsed || model, provider: "gemini" };
  }

  /* ---------- OpenAI-compatible (OpenAI + Groq) ---------- */
  async function chat(name, systemInstruction, userText, opts) {
    const k = key(name);
    if (!k) throw new Error(name + " key missing");
    const p = provider(name);
    const base = p.base || (name === "groq" ? "https://api.groq.com/openai/v1" : "https://api.openai.com/v1");
    const primary = opts.model || AI.model(name === "groq" ? "fast" : "openai");
    /* a retired model returns 404 — that is not a key problem. Try every known
       name for this provider before failing, so an upstream rename never turns
       the agent into the rule engine. */
    const chain = opts.model ? [opts.model]
      : (name === "groq" ? (AI.model("fastChain") || []) : [])
          .concat([primary]).filter((m, i, a) => m && a.indexOf(m) === i);
    const models = chain.length ? chain : [primary];

    let out = null, lastErr = null, usedModel = primary;
    for (const model of models) {
      const body = {
        model,
        messages: [
          { role: "system", content: systemInstruction },
          { role: "user", content: userText },
        ],
        temperature: opts.temperature ?? AI.temperature("agent"),
        max_tokens: opts.maxTokens || 2048,
      };
      if (opts.json) body.response_format = { type: "json_object" };
      try {
        out = await post(base + "/chat/completions", body, { Authorization: "Bearer " + k }, opts.timeout);
        usedModel = model;
        break;
      } catch (e) {
        lastErr = e;
        /* 404 = model gone → try the next name. Anything else (401/429/5xx)
           is the provider's problem: fail fast so the router cools it down. */
        if (e.status === 404) continue;
        throw e;
      }
    }
    if (!out) throw lastErr || new Error(name + " returned nothing");
    const text = (((out.choices || [])[0] || {}).message || {}).content || "";
    if (!text) throw new Error(name + " returned no text");
    return { text, model: usedModel, provider: name };
  }

  /* ---------- routing ----------
     audit  → gemini (schema) → openai → groq
     agent  → groq/openai (cheap, fast) → gemini
     Anything may fail; caller decides the fallback. */
  const ORDER = {
    audit: ["gemini", "openai", "groq"],
    agent: ["groq", "openai", "gemini"],
  };

  /* ---------- provider health / cooldown ----------
     A key with no credit, a revoked key, or a rate-limited key fails the same
     way every single call — retrying it 40 times a minute just makes every
     request slower. So a provider that fails with an auth/quota error is put
     on a cool-down (default 10 minutes) and skipped until it expires, while
     the next provider (or the rule engine) takes over. Nothing is hidden:
     /api/ai/status lists who is cooling and why. */
  const COOLDOWN_MS = Math.max(15000, Number(process.env.AI_COOLDOWN_MS || 10 * 60 * 1000));
  const cooling = Object.create(null);   // name -> { until, reason, status }
  const isAuthQuota = (e) => {
    const status = Number((e && e.status) || 0);
    const msg = String((e && e.message) || "");
    /* hard auth / billing / rate-limit statuses */
    if ([401, 402, 403, 429].includes(status)) return true;
    /* provider wordings that mean the same thing, whatever the status code:
       Google returns 400 "API key not valid", Groq 401, OpenAI 401, and some
       proxies answer 400 for a revoked key */
    return /api[_ ]?key (not valid|invalid|expired|missing)|invalid.?api.?key|incorrect api key|unauthorized|permission_denied|resource_exhausted|quota|insufficient|credit|billing|rate.?limit|exceeded|suspend/i.test(msg);
  };
  const isCooling = (name) => {
    const c = cooling[name];
    if (!c) return false;
    if (Date.now() < c.until) return true;
    delete cooling[name];          // expired — give the key another chance
    return false;
  };
  const cool = (name, e) => {
    if (!isAuthQuota(e)) return;
    cooling[name] = { until: Date.now() + COOLDOWN_MS, reason: String(e.message || e).slice(0, 160), status: e.status || null };
    console.log(`[ai] ${name} cooling for ${Math.round(COOLDOWN_MS / 1000)}s — ${String(e.message || e).slice(0, 120)}`);
  };

  AI.complete = async function (kind, system, user, opts) {
    opts = opts || {};
    const errs = [];
    const order = opts.provider
      ? [opts.provider].concat((ORDER[kind] || ORDER.agent).filter((n) => n !== opts.provider))
      : (ORDER[kind] || ORDER.agent);
    /* a cooling provider is only retried when nothing else is left, so a dead
       key can never block a live one */
    const ready = order.filter((n) => key(n) && !isCooling(n));
    for (const name of ready) {
      try {
        const out = name === "gemini"
          ? await gemini(system, user, opts)
          : await chat(name, system, user, opts);
        if (opts.json) out.json = parseJson(out.text);
        return out;
      } catch (e) {
        errs.push(name + ": " + e.message);
        cool(name, e);                 // auth/quota failure → sit out for a while
      }
    }
    const err = new Error(errs.length ? errs.join(" | ")
      : ready.length ? "Every configured provider is cooling down after an auth/quota error"
      : "No AI provider configured");
    err.attempts = errs;
    throw err;
  };

  AI.available = () => !!(key("gemini") || key("openai") || key("groq"));

  function parseJson(text) {
    const t = String(text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    try { return JSON.parse(t); } catch (e) {}
    const a = t.indexOf("{"), b = t.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try { return JSON.parse(t.slice(a, b + 1)); } catch (e) {}
    }
    return null;
  }
  AI.parseJson = parseJson;

  /* ---------- shared prompts ---------- */
  AI.PROMPTS = {
    audit: require("./ai_prompts").AUDIT,
    agent: require("./ai_prompts").AGENT,
  };


  module.exports = AI;
})();
