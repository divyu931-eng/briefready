/* ============================================================
   BRIEFREADY — db.postgres.js
   Hosted Postgres (Neon / Supabase / Vercel Postgres / any DATABASE_URL).

   Same method names as the sqlite and JSON drivers, but every method returns
   a promise. server/index.js awaits every storage call (via dbq), so no route
   code changes. Nothing here ever stores a plain password: only
   password_hash + password_salt reach this database.
   ============================================================ */
"use strict";

const crypto = require("crypto");

const now = () => Math.floor(Date.now() / 1000);
const uuid = () => crypto.randomBytes(12).toString("hex");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  email          TEXT UNIQUE,
  phone          TEXT UNIQUE,
  craft          TEXT,
  recovery_email TEXT,
  plan           TEXT NOT NULL DEFAULT 'free',
  xp             INTEGER NOT NULL DEFAULT 0,
  streak         INTEGER NOT NULL DEFAULT 1,
  last_active    TEXT,
  created_at     BIGINT NOT NULL,
  demo           INTEGER NOT NULL DEFAULT 0,
  password_hash  TEXT,
  password_algo  TEXT,
  password_salt  TEXT,
  password_at    BIGINT
);
CREATE TABLE IF NOT EXISTS otps (
  id         TEXT PRIMARY KEY,
  identity   TEXT NOT NULL,
  channel    TEXT NOT NULL,
  code_hash  TEXT NOT NULL,
  name       TEXT,
  craft      TEXT,
  email      TEXT,
  attempts   INTEGER NOT NULL DEFAULT 0,
  expires_at BIGINT NOT NULL,
  consumed   INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_otps_identity ON otps(identity, created_at DESC);
CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS github_watches (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  repo          TEXT NOT NULL,
  branch        TEXT,
  auto          INTEGER NOT NULL DEFAULT 1,
  last_seen_sha TEXT,
  last_checked  BIGINT,
  imports       INTEGER NOT NULL DEFAULT 0,
  created_at    BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title          TEXT NOT NULL,
  client         TEXT,
  stage          TEXT NOT NULL DEFAULT 'Brief drafted',
  difficulty     INTEGER NOT NULL DEFAULT 2,
  hours          DOUBLE PRECISION NOT NULL DEFAULT 0,
  fee            DOUBLE PRECISION NOT NULL DEFAULT 0,
  cost           DOUBLE PRECISION NOT NULL DEFAULT 0,
  due            TEXT,
  xp             INTEGER NOT NULL DEFAULT 120,
  source         TEXT,
  brief_json     TEXT,
  audit_json     TEXT,
  questions_json TEXT,
  created_at     BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
CREATE TABLE IF NOT EXISTS threads (
  id         TEXT PRIMARY KEY,
  user_id    TEXT,
  room       TEXT NOT NULL,
  tag        TEXT,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  author     TEXT,
  answer     TEXT,
  votes      INTEGER NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_threads_room ON threads(room);
CREATE TABLE IF NOT EXISTS replies (
  id         TEXT PRIMARY KEY,
  thread_id  TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  user_id    TEXT,
  author     TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL,
  body       TEXT NOT NULL,
  lang       TEXT,
  created_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan          TEXT NOT NULL,
  cycle         TEXT NOT NULL DEFAULT 'monthly',
  amount        INTEGER NOT NULL,
  base          INTEGER NOT NULL DEFAULT 0,
  gst           INTEGER NOT NULL DEFAULT 0,
  upi_id        TEXT,
  app           TEXT,
  ref           TEXT,
  note          TEXT,
  status        TEXT NOT NULL DEFAULT 'created',
  utr           TEXT,
  created_at    BIGINT NOT NULL,
  submitted_at  BIGINT,
  decided_at    BIGINT,
  decision_note TEXT
);
CREATE TABLE IF NOT EXISTS reminders (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT,
  kind       TEXT NOT NULL DEFAULT 'deadline',
  channel    TEXT NOT NULL DEFAULT 'in-app',
  due        TEXT,
  body       TEXT,
  created_at BIGINT NOT NULL,
  seen_at    BIGINT,
  read_at    BIGINT,
  acked_at   BIGINT,
  times      INTEGER NOT NULL DEFAULT 1,
  ref        TEXT
);
CREATE INDEX IF NOT EXISTS idx_reminders_user ON reminders(user_id);
`;

function initPostgres(pool, options) {
  const opts = options || {};
  let firstRun = null;
  const ensureReady = () => {
    if (!firstRun) {
      firstRun = pool.query(SCHEMA).catch((e) => { firstRun = null; throw e; });
    }
    return firstRun;
  };
  const q = async (text, params) => { await ensureReady(); return pool.query(text, params || []); };
  const all = async (text, ...a) => (await q(text, a)).rows;
  const one = async (text, ...a) => (await q(text, a)).rows[0] || null;

  return {
    driver: "postgres",
    file: opts.label || "DATABASE_URL (hosted Postgres)",
    now,
    uuid,
    async ping() { await q("SELECT 1"); return true; },

    /* ---------------- OTP (kept: some people still sign in with a code) */
    async createOtp({ identity, channel, codeHash, name, craft, email }) {
      const id = uuid();
      await q(
        `INSERT INTO otps (id, identity, channel, code_hash, name, craft, email, expires_at, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, identity, channel, codeHash, name || null, craft || null, email || null, now() + 600, now()]
      );
      return id;
    },
    latestOtp(identity) {
      return one(
        `SELECT * FROM otps WHERE identity = $1 AND consumed = 0 ORDER BY created_at DESC LIMIT 1`,
        identity
      );
    },
    async bumpOtpAttempt(id) { await q(`UPDATE otps SET attempts = attempts + 1 WHERE id = $1`, [id]); },
    async consumeOtp(id) { await q(`UPDATE otps SET consumed = 1 WHERE id = $1`, [id]); },

    /* ---------------- users */
    async upsertUser({ name, email, phone, craft, recoveryEmail }) {
      const today = new Date().toISOString().slice(0, 10);
      const existing = email
        ? await one(`SELECT * FROM users WHERE email = $1`, email)
        : await one(`SELECT * FROM users WHERE phone = $1`, phone);
      if (existing) {
        let streak = existing.streak;
        if (existing.last_active !== today) {
          const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
          streak = existing.last_active === y ? streak + 1 : 1;
        }
        return one(
          `UPDATE users SET name = COALESCE($1, name), craft = COALESCE($2, craft),
             recovery_email = COALESCE($3, recovery_email), streak = $4, last_active = $5
           WHERE id = $6 RETURNING *`,
          name || null, craft || null, recoveryEmail || null, streak, today, existing.id
        );
      }
      const id = uuid();
      return one(
        `INSERT INTO users (id, name, email, phone, craft, recovery_email, streak, last_active, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,1,$7,$8) RETURNING *`,
        id, name || "Freelancer", email || null, phone || null, craft || null, recoveryEmail || null, today, now()
      );
    },
    userById(id) { return one(`SELECT * FROM users WHERE id = $1`, id); },
    userByEmail(email) {
      return one(`SELECT * FROM users WHERE email = $1`, String(email || "").toLowerCase());
    },
    async setPassword(userId, rec) {
      return one(
        `UPDATE users SET password_hash = $1, password_algo = $2, password_salt = $3, password_at = $4
         WHERE id = $5 RETURNING *`,
        rec.hash, rec.algo, rec.salt, now(), userId
      );
    },
    async passwordRecord(userId) {
      const u = await one(
        `SELECT password_hash, password_algo, password_salt, password_at FROM users WHERE id = $1`, userId);
      if (!u || !u.password_hash) return null;
      return { hash: u.password_hash, algo: u.password_algo, salt: u.password_salt, at: u.password_at };
    },
    async demoAccount() {
      const email = "demo@briefready.app";
      const found = await one(`SELECT * FROM users WHERE email = $1`, email);
      if (found) return found;
      return one(
        `INSERT INTO users (id, name, email, phone, craft, streak, last_active, created_at, demo)
         VALUES ($1,$2,$3,NULL,$4,1,$5,$6,1) RETURNING *`,
        uuid(), "Demo runner", email, "Web / UI designer", new Date().toISOString().slice(0, 10), now()
      );
    },
    addXp(id, amount) { return one(`UPDATE users SET xp = xp + $1 WHERE id = $2 RETURNING *`, amount, id); },
    setPlan(id, plan) { return one(`UPDATE users SET plan = $1 WHERE id = $2 RETURNING *`, plan, id); },
    async createSession(userId) {
      const token = crypto.randomBytes(24).toString("hex");
      await q(`INSERT INTO sessions (token, user_id, created_at) VALUES ($1,$2,$3)`, [token, userId, now()]);
      return token;
    },
    async userByToken(token) {
      if (!token) return null;
      return one(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1`, token);
    },
    async deleteSession(token) { await q(`DELETE FROM sessions WHERE token = $1`, [token]); },

    /* ---------------- projects */
    listProjects(userId) {
      return all(`SELECT * FROM projects WHERE user_id = $1 ORDER BY COALESCE(due,'9999') ASC`, userId);
    },
    allProjects() { return all(`SELECT * FROM projects`); },
    getProject(userId, id) {
      return one(`SELECT * FROM projects WHERE id = $1 AND user_id = $2`, id, userId);
    },
    async insertProject(p) {
      const id = p.id || uuid();
      return one(
        `INSERT INTO projects (id, user_id, title, client, stage, difficulty, hours, fee, cost, due, xp,
           source, brief_json, audit_json, questions_json, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
        id, p.user_id, p.title, p.client || null, p.stage || "Brief drafted",
        p.difficulty || 2, p.hours || 0, p.fee || 0, p.cost || 0, p.due || null,
        p.xp || 120, p.source || null,
        JSON.stringify(p.brief || null), JSON.stringify(p.audit || null),
        JSON.stringify(p.questions || null), now()
      );
    },
    async updateProject(userId, id, patch) {
      const cols = ["title", "client", "stage", "difficulty", "hours", "fee", "cost", "due"];
      const sets = [], vals = [];
      for (const k of cols) {
        if (patch[k] !== undefined) { vals.push(patch[k]); sets.push(k + " = $" + vals.length); }
      }
      if (!sets.length) return this.getProject(userId, id);
      vals.push(id, userId);
      return one(
        `UPDATE projects SET ${sets.join(", ")} WHERE id = $${vals.length - 1} AND user_id = $${vals.length} RETURNING *`,
        ...vals
      );
    },
    async deleteProject(userId, id) {
      await q(`DELETE FROM projects WHERE id = $1 AND user_id = $2`, [id, userId]);
    },

    /* ---------------- UPI payments (rows only — never card data) */
    async createPayment(row) {
      return one(
        `INSERT INTO payments (id, user_id, plan, cycle, amount, base, gst, upi_id, app, ref, note, status, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'created',$12) RETURNING *`,
        uuid(), row.user_id, row.plan, row.cycle, row.amount, row.base || 0, row.gst || 0,
        row.upi_id || null, row.app || null, row.ref || null, row.note || null, now()
      );
    },
    listPayments(userId) {
      return all(`SELECT * FROM payments WHERE user_id = $1 ORDER BY created_at DESC`, userId);
    },
    getPayment(userId, id) {
      return one(`SELECT * FROM payments WHERE id = $1 AND user_id = $2`, id, userId);
    },
    getPaymentById(id) { return one(`SELECT * FROM payments WHERE id = $1`, id); },
    async submitPaymentUtr(userId, id, utr) {
      return one(
        `UPDATE payments SET utr = $1, status = 'submitted', submitted_at = $2
         WHERE id = $3 AND user_id = $4 RETURNING *`, utr, now(), id, userId);
    },
    decidePayment(id, decision, note) {
      return one(
        `UPDATE payments SET status = $1, decided_at = $2, decision_note = $3 WHERE id = $4 RETURNING *`,
        decision, now(), note || null, id);
    },

    /* ---------------- reminders */
    async listReminders(userId) {
      return all(`SELECT * FROM reminders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`, userId);
    },
    async addReminder(row) {
      const dup = await one(
        `SELECT * FROM reminders WHERE user_id = $1 AND project_id IS NOT DISTINCT FROM $2
           AND ref IS NOT DISTINCT FROM $3 AND due IS NOT DISTINCT FROM $4 AND channel = $5`,
        row.user_id, row.project_id || null, row.ref || null, row.due || null, row.channel);
      if (dup) {
        if (dup.acked_at) {
          return one(
            `UPDATE reminders SET seen_at = $1, read_at = NULL, acked_at = NULL, times = times + 1
             WHERE id = $2 RETURNING *`, now(), dup.id);
        }
        return one(`UPDATE reminders SET seen_at = $1 WHERE id = $2 RETURNING *`, now(), dup.id);
      }
      return one(
        `INSERT INTO reminders (id, user_id, project_id, kind, channel, due, body, ref, created_at, seen_at, times)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1) RETURNING *`,
        uuid(), row.user_id, row.project_id || null, row.kind || "deadline", row.channel || "in-app",
        row.due || null, row.body || null, row.ref || null, now(), now());
    },
    async markRemindersSeen(userId) {
      await q(`UPDATE reminders SET read_at = $1 WHERE user_id = $2 AND read_at IS NULL`, [now(), userId]);
      return 0;
    },
    ackReminder(userId, id) {
      return one(`UPDATE reminders SET acked_at = $1 WHERE id = $2 AND user_id = $3 RETURNING *`,
        now(), id, userId);
    },

    /* ---------------- leaderboard: computed from rows, nothing stored */
    async leaderboard(limit) {
      const users = await all(`SELECT * FROM users`);
      const projects = await all(`SELECT * FROM projects`);
      const threads = await all(`SELECT user_id, votes FROM threads`);
      const rows = users.map((u) => {
        const isDemo = !!u.demo;
        const ps = projects.filter((p) => p.user_id === u.id)
          .filter((p) => !isDemo || p.source !== "sample");
        const delivered = ps.filter((p) => p.stage === "Delivered");
        const quotes = ps.reduce((s, p) => s + (Number(p.fee) || 0), 0);
        const costs = ps.reduce((s, p) => s + (Number(p.cost) || 0), 0);
        const votes = threads.filter((t) => t.user_id === u.id)
          .reduce((s, t) => s + (Number(t.votes) || 0), 0);
        const xp = Number(u.xp) || 0;
        return {
          user_id: u.id, name: u.name || "Freelancer", craft: u.craft || null,
          demo: isDemo, xp, streak: Number(u.streak) || 0,
          projects: ps.length, delivered: delivered.length,
          real_projects: ps.filter((p) => p.source !== "sample").length,
          quotes, costs, net: quotes - costs, votes, score: xp + delivered.length * 50,
        };
      });
      const ranked = rows.filter((r) => r.real_projects > 0 || r.xp > 0 || r.votes > 0);
      ranked.sort((a, b) => b.xp - a.xp || b.delivered - a.delivered || b.net - a.net);
      const top = Number(limit) > 0 ? ranked.slice(0, Number(limit)) : ranked;
      return {
        total: ranked.length, rows: top, unranked: rows.length - ranked.length,
        demo_rows: ranked.filter((r) => r.demo).length,
        all: rows, ranked_all: ranked,
      };
    },
    async demoAccountCount() {
      return Number((await one(`SELECT COUNT(*) c FROM users WHERE demo = 1`)).c) || 0;
    },
    async stats() {
      const r = await one(`SELECT
        (SELECT COUNT(*) FROM users)    AS users,
        (SELECT COUNT(*) FROM projects) AS projects,
        (SELECT COUNT(*) FROM projects WHERE stage = 'Delivered') AS delivered,
        (SELECT COUNT(*) FROM threads)  AS threads,
        (SELECT COUNT(*) FROM replies)  AS replies`);
      return { users: +r.users, projects: +r.projects, delivered: +r.delivered, threads: +r.threads, replies: +r.replies };
    },

    /* ---------------- community */
    async listThreads(room) {
      const rows = room && room !== "all"
        ? await all(`SELECT * FROM threads WHERE room = $1 ORDER BY votes DESC, created_at DESC`, room)
        : await all(`SELECT * FROM threads ORDER BY votes DESC, created_at DESC`);
      const out = [];
      for (const t of rows) {
        const replies = await all(
          `SELECT author, body, created_at FROM replies WHERE thread_id = $1 ORDER BY created_at ASC`, t.id);
        const author = t.user_id
          ? await one(`SELECT name, craft FROM users WHERE id = $1`, t.user_id) : null;
        out.push({
          id: t.id, room: t.room, tag: t.tag, title: t.title, body: t.body, answer: t.answer,
          votes: t.votes, created_at: t.created_at,
          author: author ? author.name : (t.author || "Member"),
          craft: author ? author.craft : (t.author ? "Member" : "Freelancer"),
          replies: replies.length, repliesList: replies,
        });
      }
      return out;
    },
    async insertThread(t) {
      return one(
        `INSERT INTO threads (id, user_id, room, tag, title, body, author, answer, votes, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        uuid(), t.user_id || null, t.room, t.tag || "new", t.title, t.body, t.author || null,
        t.answer || null, t.votes || 1, now());
    },
    voteThread(id) {
      return one(`UPDATE threads SET votes = votes + 1 WHERE id = $1 RETURNING votes`, id);
    },
    async insertReply(r) {
      const id = uuid();
      await q(`INSERT INTO replies (id, thread_id, user_id, author, body, created_at) VALUES ($1,$2,$3,$4,$5,$6)`,
        [id, r.thread_id, r.user_id || null, r.author, r.body, now()]);
      return { id, ...r, created_at: now() };
    },
    async countThreads() { return Number((await one(`SELECT COUNT(*) n FROM threads`)).n); },

    /* ---------------- github watches */
    listWatches(userId) {
      return userId
        ? all(`SELECT * FROM github_watches WHERE user_id = $1 ORDER BY created_at DESC`, userId)
        : all(`SELECT * FROM github_watches ORDER BY created_at DESC`);
    },
    async addWatch(w) {
      return one(
        `INSERT INTO github_watches (id, user_id, repo, branch, auto, last_seen_sha, last_checked, imports, created_at)
         VALUES ($1,$2,$3,$4,$5,NULL,NULL,0,$6) RETURNING *`,
        uuid(), w.user_id, w.repo, w.branch || null, w.auto === false ? 0 : 1, now());
    },
    async removeWatch(userId, id) {
      await q(`DELETE FROM github_watches WHERE id = $1 AND user_id = $2`, [id, userId]);
    },
    async updateWatch(id, patch) {
      const cols = Object.keys(patch || {});
      if (!cols.length) return null;
      const vals = cols.map((c) => patch[c]);
      const sets = cols.map((c, i) => c + " = $" + (i + 1));
      vals.push(id);
      return one(`UPDATE github_watches SET ${sets.join(", ")} WHERE id = $${vals.length} RETURNING *`, ...vals);
    },

    /* ---------------- agent messages */
    listMessages(userId, limit = 60) {
      return all(
        `SELECT role, body, lang, created_at FROM messages WHERE user_id = $1 ORDER BY created_at ASC LIMIT $2`,
        userId, limit);
    },
    async insertMessage(m) {
      await q(`INSERT INTO messages (id, user_id, role, body, lang, created_at) VALUES ($1,$2,$3,$4,$5,$6)`,
        [uuid(), m.user_id, m.role, m.body, m.lang || null, now()]);
    },
    async clearMessages(userId) { await q(`DELETE FROM messages WHERE user_id = $1`, [userId]); },
  };
}

/* ------------------------------------------------------- request scoping
   Cloudflare Workers do not let a socket opened in one request be reused by
   the next one, so a module-level pool hangs on request #2 there. Workers mode
   keeps ONE client per request (AsyncLocalStorage when the runtime has it) and
   closes it when the request ends. Under Hyperdrive / a pooled URL that client
   is a cheap local connection. Node (Vercel, laptop) keeps a real pool. */
let ALS = null;
try { ALS = new (require("node:async_hooks").AsyncLocalStorage)(); } catch (e) { ALS = null; }

function withRequestScope(fn) {
  if (!ALS) return fn();
  const store = { client: null, cfg: WORKER_CFG };
  return ALS.run(store, () => Promise.resolve().then(fn).finally(async () => {
    if (store.client) { try { await store.client.end(); } catch (e) {} }
  }));
}
let WORKER_CFG = null;

function makeWorkerPool(pg, cfg) {
  WORKER_CFG = cfg;
  return {
    async query(text, params) {
      const store = ALS && ALS.getStore();
      if (store) {
        if (!store.client) {
          store.client = new pg.Client(cfg);
          await store.client.connect();
        }
        return store.client.query(text, params || []);
      }
      /* no scope (a one-off script): connect, query, close */
      const c = new pg.Client(cfg);
      await c.connect();
      try { return await c.query(text, params || []); } finally { await c.end(); }
    },
  };
}

/* ------------------------------------------------------------- pool glue */
function makePool() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
  if (!url) return null;
  let pg;
  try { pg = require("pg"); }
  catch (e) {
    throw new Error("DATABASE_URL is set but the 'pg' package is missing — run `npm install` (pg is in package.json)");
  }
  /* BIGINT columns (all our timestamps) come back as strings by default to
     protect huge integers. Ours are unix seconds, so numbers keep the rest of
     the app's arithmetic (`created_at + 7 < now`) working exactly as it does
     on the sqlite driver. */
  try { pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v))); } catch (e) {}

  const hosted = /sslmode=require/.test(url) || /neon\.tech|supabase\.co|render\.com|vercel-storage|prisma\.io/.test(url);

  /* Neon/Supabase append extra QUERY parameters (?sslmode=require&channel_binding=require).
     Stripping one of them with a regex left the others glued to the database name,
     so Postgres looked for a database literally called
     "neondb&channel_binding=require". The URL is now split properly: the query is
     read for the settings the driver needs, then removed from the connection
     string, so the path (database name) stays exactly as Neon gave it. */
  let connectionString = url;
  let sslRequire = hosted;
  let appName = "briefready";
  try {
    const u = new URL(url);
    for (const [k, v] of u.searchParams.entries()) {
      if (k === "sslmode") {
        const val = String(v).toLowerCase();
        sslRequire = val !== "disable" && val !== "allow";
      } else if (k === "channel_binding" || k === "application_name" || k === "connect_timeout" || k === "pgbouncer") {
        if (k === "application_name") appName = v;
      }
    }
    u.search = "";                       /* the driver gets a clean URL */
    connectionString = u.toString();
  } catch (e) {
    /* not a parseable URL — hand it over untouched rather than guessing */
    connectionString = url;
  }

  const cfg = {
    connectionString,
    ssl: sslRequire ? { rejectUnauthorized: false } : false,
    connectionTimeoutMillis: 10000,
    application_name: appName,
  };
  /* WORKERS=1 is set by worker.js / platform.handleFetch */
  if (process.env.WORKERS === "1") return makeWorkerPool(pg, cfg);

  const pool = new pg.Pool({ ...cfg, max: Number(process.env.PGPOOL_MAX || 5), idleTimeoutMillis: 30000 });
  pool.on("error", (e) => console.error("[pg] idle client error:", e.message));
  return pool;
}

module.exports = { initPostgres, makePool, withRequestScope, SCHEMA };
