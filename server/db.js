/* ============================================================
   BRIEFREADY — db.js
   SQLite (node:sqlite) with a file-backed JSON fallback for older
   Node versions. Same API either way, so nothing else cares.
   ============================================================ */
"use strict";

const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

/* A serverless runtime (Cloudflare Workers, Vercel Edge) has no writable disk.
   The file store is only touched when DATABASE_URL is absent, so importing the
   module must not fail there: mkdir is wrapped instead of assumed. */
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
/* Set DATA_DIR to a MOUNTED DISK path in production (Render: a disk mounted at
   /var/data, so DATA_DIR=/var/data) — otherwise a redeploy wipes accounts.
   DATA_DIR_DURABLE=1 tells /api/health that the path really is a durable disk. */
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) { /* no disk: Postgres mode */ }

const now = () => Math.floor(Date.now() / 1000);
const uuid = () => crypto.randomBytes(12).toString("hex");

/* ---------------------------------------------------------------- SQLite */
function initSqlite(DatabaseSync) {
  const file = path.join(DATA_DIR, "briefready.db");
  const db = new DatabaseSync(file);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      email         TEXT UNIQUE,
      phone         TEXT UNIQUE,
      craft         TEXT,
      recovery_email TEXT,
      plan          TEXT NOT NULL DEFAULT 'free',
      xp            INTEGER NOT NULL DEFAULT 0,
      streak        INTEGER NOT NULL DEFAULT 1,
      last_active   TEXT,
      created_at    INTEGER NOT NULL,
      demo          INTEGER DEFAULT 0,
      /* password auth: only ever a scrypt hash + its parameters. The plain
         password is never stored, logged or returned. */
      password_hash TEXT,
      password_algo TEXT,
      password_salt TEXT,
      password_at   INTEGER
    );

    CREATE TABLE IF NOT EXISTS otps (
      id           TEXT PRIMARY KEY,
      identity     TEXT NOT NULL,
      channel      TEXT NOT NULL,
      code_hash    TEXT NOT NULL,
      name         TEXT,
      craft        TEXT,
      email        TEXT,
      attempts     INTEGER NOT NULL DEFAULT 0,
      expires_at   INTEGER NOT NULL,
      consumed     INTEGER NOT NULL DEFAULT 0,
      created_at   INTEGER NOT NULL
    );

    /* existing databases get the password columns added in place — no data
       loss, no manual migration step */
    CREATE TABLE IF NOT EXISTS schema_meta (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE IF NOT EXISTS sessions (
      token       TEXT PRIMARY KEY,
      user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS github_watches (
      id             TEXT PRIMARY KEY,
      user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      repo           TEXT NOT NULL,
      branch         TEXT,
      auto           INTEGER NOT NULL DEFAULT 1,
      last_seen_sha  TEXT,
      last_checked   INTEGER,
      imports        INTEGER NOT NULL DEFAULT 0,
      created_at     INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id          TEXT PRIMARY KEY,
      user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title       TEXT NOT NULL,
      client      TEXT,
      stage       TEXT NOT NULL DEFAULT 'Brief drafted',
      difficulty  INTEGER NOT NULL DEFAULT 2,
      hours       REAL NOT NULL DEFAULT 0,
      fee         REAL NOT NULL DEFAULT 0,
      cost        REAL NOT NULL DEFAULT 0,
      due         TEXT,
      xp          INTEGER NOT NULL DEFAULT 120,
      source      TEXT,
      brief_json  TEXT,
      audit_json  TEXT,
      questions_json TEXT,
      created_at  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS threads (
      id          TEXT PRIMARY KEY,
      user_id     TEXT,
      room        TEXT NOT NULL,
      tag         TEXT,
      title       TEXT NOT NULL,
      body        TEXT NOT NULL,
      author      TEXT,
      answer      TEXT,
      votes       INTEGER NOT NULL DEFAULT 1,
      created_at  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS replies (
      id          TEXT PRIMARY KEY,
      thread_id   TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
      user_id     TEXT,
      author      TEXT NOT NULL,
      body        TEXT NOT NULL,
      created_at  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id          TEXT PRIMARY KEY,
      user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role        TEXT NOT NULL,
      body        TEXT NOT NULL,
      lang        TEXT,
      created_at  INTEGER NOT NULL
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
      created_at    INTEGER NOT NULL,
      submitted_at  INTEGER,
      decided_at    INTEGER,
      decision_note TEXT
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id          TEXT PRIMARY KEY,
      user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      project_id  TEXT,
      kind        TEXT NOT NULL DEFAULT 'deadline',
      channel     TEXT NOT NULL DEFAULT 'in-app',
      due         TEXT,
      body        TEXT,
      created_at  INTEGER NOT NULL,
      seen_at     INTEGER,
      read_at     INTEGER,
      acked_at    INTEGER,
      times       INTEGER NOT NULL DEFAULT 1,
      ref         TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_reminders_user ON reminders(user_id);
    CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
    CREATE INDEX IF NOT EXISTS idx_messages_user ON messages(user_id);
    CREATE INDEX IF NOT EXISTS idx_threads_room  ON threads(room);
  `);
  /* --- in-place migration: add password columns to an older users table --- */
  (function migrate() {
    const cols = db.prepare(`PRAGMA table_info(users)`).all().map((c) => c.name);
    const want = {
      password_hash: "TEXT", password_algo: "TEXT",
      password_salt: "TEXT", password_at: "INTEGER", demo: "INTEGER DEFAULT 0",
    };
    for (const [name, type] of Object.entries(want)) {
      if (!cols.includes(name)) {
        try { db.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`); }
        catch (e) { console.warn("[db] migration skipped for " + name + ": " + e.message); }
      }
    }
  })();


  const q = (sql) => db.prepare(sql);
  const all = (sql, ...a) => q(sql).all(...a);
  const get = (sql, ...a) => q(sql).get(...a);
  const run = (sql, ...a) => q(sql).run(...a);

  return {
    driver: "sqlite",
    file,
    now,
    uuid,
    createOtp({ identity, channel, codeHash, name, craft, email }) {
      const id = uuid();
      run(
        `INSERT INTO otps (id, identity, channel, code_hash, name, craft, email, expires_at, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        id, identity, channel, codeHash, name || null, craft || null, email || null, now() + 600, now()
      );
      return id;
    },
    latestOtp(identity) {
      return get(
        `SELECT * FROM otps WHERE identity = ? AND consumed = 0 ORDER BY created_at DESC LIMIT 1`,
        identity
      );
    },
    bumpOtpAttempt(id) {
      run(`UPDATE otps SET attempts = attempts + 1 WHERE id = ?`, id);
    },
    consumeOtp(id) {
      run(`UPDATE otps SET consumed = 1 WHERE id = ?`, id);
    },
    upsertUser({ name, email, phone, craft, recoveryEmail }) {
      const existing = email ? get(`SELECT * FROM users WHERE email = ?`, email)
                             : get(`SELECT * FROM users WHERE phone = ?`, phone);
      const today = new Date().toISOString().slice(0, 10);
      if (existing) {
        // streak bookkeeping
        let streak = existing.streak;
        if (existing.last_active !== today) {
          const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
          streak = existing.last_active === y ? streak + 1 : 1;
        }
        run(
          `UPDATE users SET name = COALESCE(?, name), craft = COALESCE(?, craft),
             recovery_email = COALESCE(?, recovery_email), streak = ?, last_active = ? WHERE id = ?`,
          name || null, craft || null, recoveryEmail || null, streak, today, existing.id
        );
        return get(`SELECT * FROM users WHERE id = ?`, existing.id);
      }
      const id = uuid();
      run(
        `INSERT INTO users (id, name, email, phone, craft, recovery_email, streak, last_active, created_at)
         VALUES (?,?,?,?,?,?,1,?,?)`,
        id, name || "Freelancer", email || null, phone || null, craft || null, recoveryEmail || null, today, now()
      );
      return get(`SELECT * FROM users WHERE id = ?`, id);
    },
    userById(id) {
      return get(`SELECT * FROM users WHERE id = ?`, id);
    },
    userByEmail(email) {
      return get(`SELECT * FROM users WHERE email = ?`, String(email || "").toLowerCase()) || null;
    },
    setPassword(userId, rec) {
      run(
        `UPDATE users SET password_hash = ?, password_algo = ?, password_salt = ?, password_at = ? WHERE id = ?`,
        rec.hash, rec.algo, rec.salt, now(), userId
      );
      return get(`SELECT * FROM users WHERE id = ?`, userId);
    },
    passwordRecord(userId) {
      const u = this.userById(userId);
      if (!u || !u.password_hash) return null;
      return { hash: u.password_hash, algo: u.password_algo, salt: u.password_salt, at: u.password_at };
    },
    /* the one clearly-labelled demo runner used to unpack a fresh install.
       demo = 1 on the row, so every page can say "demo" instead of pretending
       this is a real member's work. */
    demoAccount() {
      const email = "demo@briefready.app";
      const found = get(`SELECT * FROM users WHERE email = ?`, email);
      if (found) return found;
      const id = uuid();
      run(
        `INSERT INTO users (id, name, email, phone, craft, streak, last_active, created_at)
         VALUES (?,?,?,?,?,1,?,?)`,
        id, "Demo runner", email, null, "Web / UI designer",
        new Date().toISOString().slice(0, 10), now()
      );
      run(`UPDATE users SET demo = 1 WHERE id = ?`, id);
      return get(`SELECT * FROM users WHERE id = ?`, id);
    },
    addXp(id, amount) {
      run(`UPDATE users SET xp = xp + ? WHERE id = ?`, amount, id);
      return get(`SELECT * FROM users WHERE id = ?`, id);
    },
    setPlan(id, plan) {
      run(`UPDATE users SET plan = ? WHERE id = ?`, plan, id);
      return get(`SELECT * FROM users WHERE id = ?`, id);
    },
    createSession(userId) {
      const token = crypto.randomBytes(24).toString("hex");
      run(`INSERT INTO sessions (token, user_id, created_at) VALUES (?,?,?)`, token, userId, now());
      return token;
    },
    userByToken(token) {
      if (!token) return null;
      const s = get(`SELECT * FROM sessions WHERE token = ?`, token);
      if (!s) return null;
      return get(`SELECT * FROM users WHERE id = ?`, s.user_id);
    },
    deleteSession(token) {
      run(`DELETE FROM sessions WHERE token = ?`, token);
    },

    listProjects(userId) {
      return all(`SELECT * FROM projects WHERE user_id = ? ORDER BY COALESCE(due,'9999') ASC`, userId);
    },
    /* every project on the server, for aggregate endpoints (rate benchmark) */
    allProjects() { return all(`SELECT * FROM projects`); },
    getProject(userId, id) {
      return get(`SELECT * FROM projects WHERE id = ? AND user_id = ?`, id, userId);
    },
    insertProject(p) {
      const id = p.id || uuid();
      run(
        `INSERT INTO projects (id, user_id, title, client, stage, difficulty, hours, fee, cost, due, xp,
          source, brief_json, audit_json, questions_json, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, p.user_id, p.title, p.client || null, p.stage || "Brief drafted",
        p.difficulty || 2, p.hours || 0, p.fee || 0, p.cost || 0, p.due || null,
        p.xp || 120, p.source || null,
        JSON.stringify(p.brief || null), JSON.stringify(p.audit || null),
        JSON.stringify(p.questions || null), now()
      );
      return get(`SELECT * FROM projects WHERE id = ?`, id);
    },
    updateProject(userId, id, patch) {
      const fields = [];
      const vals = [];
      for (const k of ["title", "client", "stage", "difficulty", "hours", "fee", "cost", "due"]) {
        if (patch[k] !== undefined) { fields.push(`${k} = ?`); vals.push(patch[k]); }
      }
      if (!fields.length) return this.getProject(userId, id);
      vals.push(id, userId);
      run(`UPDATE projects SET ${fields.join(", ")} WHERE id = ? AND user_id = ?`, ...vals);
      return this.getProject(userId, id);
    },
    deleteProject(userId, id) {
      run(`DELETE FROM projects WHERE id = ? AND user_id = ?`, id, userId);
    },

    /* ---------- UPI payments (sqlite driver) ---------- */
    createPayment(row) {
      const id = uuid();
      run(`INSERT INTO payments (id, user_id, plan, cycle, amount, base, gst, upi_id, app, ref, note, status, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, row.user_id, row.plan, row.cycle, row.amount, row.base || 0, row.gst || 0,
        row.upi_id || null, row.app || null, row.ref || null, row.note || null, "created", now());
      return get(`SELECT * FROM payments WHERE id = ?`, id);
    },
    listPayments(userId) {
      return all(`SELECT * FROM payments WHERE user_id = ? ORDER BY created_at DESC`, userId);
    },
    getPayment(userId, id) {
      return get(`SELECT * FROM payments WHERE id = ? AND user_id = ?`, id, userId) || null;
    },
    getPaymentById(id) { return get(`SELECT * FROM payments WHERE id = ?`, id) || null; },
    submitPaymentUtr(userId, id, utr) {
      run(`UPDATE payments SET utr = ?, status = 'submitted', submitted_at = ? WHERE id = ? AND user_id = ?`,
        utr, now(), id, userId);
      return this.getPayment(userId, id);
    },
    decidePayment(id, decision, note) {
      run(`UPDATE payments SET status = ?, decided_at = ?, decision_note = ? WHERE id = ?`, decision, now(), note || null, id);
      return this.getPaymentById(id);
    },

    /* ---------- reminders (sqlite driver) ---------- */
    listReminders(userId) {
      return all(`SELECT * FROM reminders WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`, userId)
        .map((r) => ({ ...r, due: r.due || null }));
    },
    addReminder(row) {
      const dup = get(`SELECT * FROM reminders WHERE user_id = ? AND project_id IS ? AND ref IS ? AND due IS ? AND channel = ?`,
        row.user_id, row.project_id || null, row.ref || null, row.due || null, row.channel);
      if (dup) {
        if (dup.acked_at) {
          run(`UPDATE reminders SET seen_at = ?, read_at = NULL, acked_at = NULL, times = times + 1 WHERE id = ?`, now(), dup.id);
        } else {
          run(`UPDATE reminders SET seen_at = ? WHERE id = ?`, now(), dup.id);
        }
        return get(`SELECT * FROM reminders WHERE id = ?`, dup.id);
      }
      const id = uuid();
      run(`INSERT INTO reminders (id, user_id, project_id, kind, channel, due, body, ref, created_at, seen_at, times)
           VALUES (?,?,?,?,?,?,?,?,?,?,1)`,
        id, row.user_id, row.project_id || null, row.kind || "deadline", row.channel || "in-app",
        row.due || null, row.body || null, row.ref || null, now(), now());
      return get(`SELECT * FROM reminders WHERE id = ?`, id);
    },
    markRemindersSeen(userId) {
      run(`UPDATE reminders SET read_at = ? WHERE user_id = ? AND read_at IS NULL`, now(), userId);
      return 0;
    },
    ackReminder(userId, id) {
      run(`UPDATE reminders SET acked_at = ? WHERE id = ? AND user_id = ?`, now(), id, userId);
      return get(`SELECT * FROM reminders WHERE id = ?`, id) || null;
    },
    leaderboard(limit) {
      /* the demo runner holds SAMPLE projects only. Those never count as
         quotes, margin or delivered work — its row shows XP and projects
         plainly, with demo:true, and the UI labels it. */
      const users = all(`SELECT * FROM users`);
      const rows = users.map((u) => {
        const isDemo = !!(u.demo);
        const ps = all(`SELECT * FROM projects WHERE user_id = ?`, u.id)
          .filter((p) => !isDemo || p.source !== "sample");
        const delivered = ps.filter((p) => p.stage === "Delivered");
        const quotes = ps.reduce((s, p) => s + (Number(p.fee) || 0), 0);
        const costs = ps.reduce((s, p) => s + (Number(p.cost) || 0), 0);
        const votes = all(`SELECT votes FROM threads WHERE user_id = ?`, u.id)
          .reduce((s, t) => s + (Number(t.votes) || 0), 0);
        const xp = Number(u.xp) || 0;
        return { user_id: u.id, name: u.name || "Freelancer", craft: u.craft || null,
          demo: isDemo,
          xp, streak: Number(u.streak) || 0, projects: ps.length, delivered: delivered.length,
          real_projects: ps.filter((p) => p.source !== "sample").length,
          quotes, costs, net: quotes - costs, votes, score: xp + delivered.length * 50 };
      });
      const ranked = rows.filter((r) => r.real_projects > 0 || r.xp > 0 || r.votes > 0);
      ranked.sort((a, b) => b.xp - a.xp || b.delivered - a.delivered || b.net - a.net);
      return { total: ranked.length, rows: Number(limit) > 0 ? ranked.slice(0, Number(limit)) : ranked,
               unranked: rows.length - ranked.length,
               demo_rows: ranked.filter((r) => r.demo).length };
    },
    demoAccountCount() {
      return (get(`SELECT COUNT(*) c FROM users WHERE demo = 1`) || {}).c || 0;
    },
    stats() {
      return {
        users: (get(`SELECT COUNT(*) c FROM users`) || {}).c || 0,
        projects: (get(`SELECT COUNT(*) c FROM projects`) || {}).c || 0,
        delivered: (get(`SELECT COUNT(*) c FROM projects WHERE stage = 'Delivered'`) || {}).c || 0,
        threads: (get(`SELECT COUNT(*) c FROM threads`) || {}).c || 0,
        replies: (get(`SELECT COUNT(*) c FROM replies`) || {}).c || 0,
      };
    },

    listThreads(room) {
      const rows = room && room !== "all"
        ? all(`SELECT * FROM threads WHERE room = ? ORDER BY votes DESC, created_at DESC`, room)
        : all(`SELECT * FROM threads ORDER BY votes DESC, created_at DESC`);
      return rows.map((t) => {
        const replies = all(`SELECT author, body, created_at FROM replies WHERE thread_id = ? ORDER BY created_at ASC`, t.id);
        const author = t.user_id ? get(`SELECT name, craft FROM users WHERE id = ?`, t.user_id) : null;
        return {
          id: t.id, room: t.room, tag: t.tag, title: t.title, body: t.body, answer: t.answer,
          votes: t.votes, created_at: t.created_at,
          author: author ? author.name : (t.author || "Member"),
          craft: author ? author.craft : (t.author ? "Member" : "Freelancer"),
          replies: replies.length, repliesList: replies,
        };
      });
    },
    insertThread(t) {
      const id = uuid();
      run(
        `INSERT INTO threads (id, user_id, room, tag, title, body, author, answer, votes, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        id, t.user_id || null, t.room, t.tag || "new", t.title, t.body, t.author || null,
        t.answer || null, t.votes || 1, now()
      );
      return get(`SELECT * FROM threads WHERE id = ?`, id);
    },
    voteThread(id) {
      run(`UPDATE threads SET votes = votes + 1 WHERE id = ?`, id);
      return get(`SELECT votes FROM threads WHERE id = ?`, id);
    },
    insertReply(r) {
      const id = uuid();
      run(
        `INSERT INTO replies (id, thread_id, user_id, author, body, created_at) VALUES (?,?,?,?,?,?)`,
        id, r.thread_id, r.user_id || null, r.author, r.body, now()
      );
      return { id, ...r, created_at: now() };
    },
    countThreads() {
      return get(`SELECT COUNT(*) AS n FROM threads`).n;
    },

    /* ---- GitHub auto-import watches ---- */
    listWatches(userId) {
      return all(
        userId
          ? `SELECT * FROM github_watches WHERE user_id = ? ORDER BY created_at DESC`
          : `SELECT * FROM github_watches ORDER BY created_at DESC`,
        ...(userId ? [userId] : [])
      );
    },
    addWatch(w) {
      const id = uuid();
      run(
        `INSERT INTO github_watches (id, user_id, repo, branch, auto, last_seen_sha, last_checked, imports, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        id, w.user_id, w.repo, w.branch || null, w.auto === false ? 0 : 1, null, null, 0, now()
      );
      return this.listWatches(w.user_id).find((x) => x.id === id);
    },
    removeWatch(userId, id) {
      run(`DELETE FROM github_watches WHERE id = ? AND user_id = ?`, id, userId);
    },
    updateWatch(id, patch) {
      const cols = Object.keys(patch);
      if (!cols.length) return null;
      run(`UPDATE github_watches SET ${cols.map((c) => c + " = ?").join(", ")} WHERE id = ?`, ...cols.map((c) => patch[c]), id);
      return all(`SELECT * FROM github_watches WHERE id = ?`, id)[0] || null;
    },

    listMessages(userId, limit = 60) {
      return all(
        `SELECT role, body, lang, created_at FROM messages WHERE user_id = ? ORDER BY created_at ASC LIMIT ?`,
        userId, limit
      );
    },
    insertMessage(m) {
      run(
        `INSERT INTO messages (id, user_id, role, body, lang, created_at) VALUES (?,?,?,?,?,?)`,
        uuid(), m.user_id, m.role, m.body, m.lang || null, now()
      );
    },
    clearMessages(userId) {
      run(`DELETE FROM messages WHERE user_id = ?`, userId);
    },
    stats() {
      return {
        users: get(`SELECT COUNT(*) AS n FROM users`).n,
        projects: get(`SELECT COUNT(*) AS n FROM projects`).n,
        threads: get(`SELECT COUNT(*) AS n FROM threads`).n,
      };
    },
  };
}

/* ------------------------------------------------- JSON fallback store */
function initJson() {
  const file = path.join(DATA_DIR, "briefready.json");
  const blank = { users: [], otps: [], sessions: [], projects: [], threads: [], replies: [], messages: [], watches: [], reminders: [], payments: [] };
  let d;
  try { d = Object.assign({}, blank, JSON.parse(fs.readFileSync(file, "utf8"))); }
  catch { d = blank; }
  d.reminders = d.reminders || [];
  d.watches = d.watches || [];
  d.payments = d.payments || [];
  let timer = null;
  const flush = () => {
    clearTimeout(timer);
    timer = setTimeout(() => fs.writeFileSync(file, JSON.stringify(d, null, 1)), 40);
  };
  const findUser = (pred) => d.users.find(pred);

  const api = {
    driver: "json",
    file,
    now,
    uuid,
    createOtp({ identity, channel, codeHash, name, craft, email }) {
      const id = uuid();
      d.otps.push({ id, identity, channel, code_hash: codeHash, name, craft, email: email || null, attempts: 0, expires_at: now() + 600, consumed: 0, created_at: now() });
      flush(); return id;
    },
    latestOtp(identity) {
      return [...d.otps].reverse().find((o) => o.identity === identity && !o.consumed);
    },
    bumpOtpAttempt(id) { const o = d.otps.find((x) => x.id === id); if (o) o.attempts++; flush(); },
    consumeOtp(id) { const o = d.otps.find((x) => x.id === id); if (o) o.consumed = 1; flush(); },
    upsertUser({ name, email, phone, craft, recoveryEmail }) {
      const today = new Date().toISOString().slice(0, 10);
      let u = email ? findUser((x) => x.email === email) : findUser((x) => x.phone === phone);
      if (u) {
        if (name) u.name = name;
        if (craft) u.craft = craft;
        if (recoveryEmail) u.recovery_email = recoveryEmail;
        if (u.last_active !== today) {
          const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
          u.streak = u.last_active === y ? u.streak + 1 : 1;
        }
        u.last_active = today; flush(); return u;
      }
      u = { id: uuid(), name: name || "Freelancer", email: email || null, phone: phone || null,
            craft: craft || null, recovery_email: recoveryEmail || null, plan: "free", xp: 0, streak: 1, last_active: today, created_at: now() };
      d.users.push(u); flush(); return u;
    },
    userById(id) { return d.users.find((u) => u.id === id); },
    userByEmail(email) {
      const e = String(email || "").toLowerCase();
      return d.users.find((u) => String(u.email || "").toLowerCase() === e) || null;
    },
    setPassword(userId, rec) {
      const u = this.userById(userId);
      if (u) {
        u.password_hash = rec.hash; u.password_algo = rec.algo;
        u.password_salt = rec.salt; u.password_at = now();
        flush();
      }
      return u;
    },
    passwordRecord(userId) {
      const u = this.userById(userId);
      if (!u || !u.password_hash) return null;
      return { hash: u.password_hash, algo: u.password_algo, salt: u.password_salt, at: u.password_at };
    },
    demoAccount() {
      const email = "demo@briefready.app";
      let u = d.users.find((x) => x.email === email);
      if (u) return u;
      u = { id: uuid(), name: "Demo runner", email, phone: null, craft: "Web / UI designer",
            recovery_email: null, plan: "free", xp: 0, streak: 1,
            last_active: new Date().toISOString().slice(0, 10), created_at: now(), demo: true };
      d.users.push(u); flush(); return u;
    },
    addXp(id, n) { const u = this.userById(id); if (u) u.xp += n; flush(); return u; },
    setPlan(id, plan) { const u = this.userById(id); if (u) u.plan = plan; flush(); return u; },
    createSession(userId) {
      const token = crypto.randomBytes(24).toString("hex");
      d.sessions.push({ token, user_id: userId, created_at: now() }); flush(); return token;
    },
    userByToken(token) {
      const s = token && d.sessions.find((x) => x.token === token);
      return s ? this.userById(s.user_id) : null;
    },
    deleteSession(token) { d.sessions = d.sessions.filter((s) => s.token !== token); flush(); },
    allProjects() { return d.projects.slice(); },
    listProjects(userId) {
      return d.projects.filter((p) => p.user_id === userId)
        .sort((a, b) => String(a.due || "9999").localeCompare(String(b.due || "9999")));
    },
    getProject(userId, id) { return d.projects.find((p) => p.id === id && p.user_id === userId); },
    insertProject(p) {
      const row = { id: p.id || uuid(), created_at: now(), stage: "Brief drafted", xp: 120, ...p };
      d.projects.push(row); flush(); return row;
    },
    updateProject(userId, id, patch) {
      const p = this.getProject(userId, id); if (p) Object.assign(p, patch); flush(); return p;
    },
    deleteProject(userId, id) {
      d.projects = d.projects.filter((p) => !(p.id === id && p.user_id === userId)); flush();
    },
    listThreads(room) {
      let ts = room && room !== "all" ? d.threads.filter((t) => t.room === room) : d.threads.slice();
      ts.sort((a, b) => b.votes - a.votes || b.created_at - a.created_at);
      return ts.map((t) => {
        const u = t.user_id ? this.userById(t.user_id) : null;
        const replies = d.replies.filter((r) => r.thread_id === t.id);
        /* the author is a real account when there is one; starter threads say
           who actually wrote them instead of borrowing a member's name */
        return { ...t, author: u ? u.name : (t.author || "BriefReady team"),
                 craft: u ? (u.craft || "Member") : (t.source === "sample" ? "starter" : "Member"),
                 replies: replies.length, repliesList: replies, replyCount: replies.length };
      });
    },
    insertThread(t) {
      const row = { id: uuid(), votes: t.votes || 1, created_at: now(), ...t };
      d.threads.push(row); flush(); return row;
    },
    voteThread(id) { const t = d.threads.find((x) => x.id === id); if (t) t.votes++; flush(); return { votes: t && t.votes }; },
    insertReply(r) {
      const row = { id: uuid(), created_at: now(), ...r };
      d.replies.push(row); flush(); return row;
    },
    countThreads() { return d.threads.length; },

    /* ---------- reminders (no push service needed) ----------
       One row per (user, project, due-date, channel) so a client that polls
       every 8s can never spam the same reminder twice. The rows are what the
       dashboard bell reads: "what has already been told". */
    listReminders(userId) {
      return d.reminders.filter((r) => r.user_id === userId)
        .sort((a, b) => b.created_at - a.created_at).slice(0, 50);
    },
    addReminder(row) {
      const dup = d.reminders.find((r) => r.user_id === row.user_id && r.project_id === (row.project_id || null)
        && (r.ref || null) === (row.ref || null)
        && r.due === (row.due || null) && r.channel === row.channel);
      if (dup) {
        dup.seen_at = now();
        /* a reminder that was dismissed and is still true comes back once —
           that is the only thing allowed to raise the counter */
        if (dup.acked_at) { dup.acked_at = null; dup.read_at = null; dup.times = (dup.times || 1) + 1; }
        flush(); return dup;
      }
      const rec = { id: uuid(), created_at: now(), seen_at: now(), times: 1, ...row };
      d.reminders.push(rec); flush(); return rec;
    },
    markRemindersSeen(userId) {
      d.reminders.filter((r) => r.user_id === userId).forEach((r) => { r.read_at = now(); });
      flush(); return d.reminders.filter((r) => r.user_id === userId && !r.read_at).length;
    },
    ackReminder(userId, id) {
      const r = d.reminders.find((x) => x.id === id && x.user_id === userId);
      if (r) { r.acked_at = now(); flush(); }
      return r || null;
    },

    /* ---------- UPI payments ----------
       Rows only. No card data is ever accepted or stored — the amount, the
       receiving upi id, the app used and the UTR the payer pastes. */
    createPayment(row) {
      const rec = {
        id: uuid(), created_at: now(), status: "created",
        utr: null, submitted_at: null, decided_at: null, decision_note: null,
        ...row,
      };
      d.payments.push(rec); flush(); return rec;
    },
    listPayments(userId) {
      return d.payments.filter((p) => p.user_id === userId)
        .sort((a, b) => b.created_at - a.created_at);
    },
    getPayment(userId, id) {
      return d.payments.find((p) => p.id === id && p.user_id === userId) || null;
    },
    getPaymentById(id) { return d.payments.find((p) => p.id === id) || null; },
    submitPaymentUtr(userId, id, utr) {
      const p = this.getPayment(userId, id);
      if (!p) return null;
      p.utr = utr; p.status = "submitted"; p.submitted_at = now(); flush(); return p;
    },
    decidePayment(id, decision, note) {
      const p = this.getPaymentById(id);
      if (!p) return null;
      p.status = decision; p.decided_at = now(); p.decision_note = note || null; flush(); return p;
    },

    /* ---------- leaderboard ----------
       Computed from rows that already exist (xp, projects, delivered, thread
       votes). Nothing is stored, nothing is invented: if two accounts exist,
       the board has two rows. */
    leaderboard(limit) {
      const rows = d.users.map((u) => {
        const isDemo = !!(u.demo);
        const projects = d.projects.filter((p) => p.user_id === u.id)
          .filter((p) => !isDemo || p.source !== "sample");
        const delivered = projects.filter((p) => p.stage === "Delivered");
        const quotes = projects.reduce((s, p) => s + (Number(p.fee) || 0), 0);
        const costs = projects.reduce((s, p) => s + (Number(p.cost) || 0), 0);
        const votes = d.threads.filter((t) => t.user_id === u.id)
          .reduce((s, t) => s + (Number(t.votes) || 0), 0);
        const xp = Number(u.xp) || 0;
        return {
          user_id: u.id, name: u.name || "Freelancer", craft: u.craft || null,
          demo: isDemo,
          xp, streak: Number(u.streak) || 0,
          projects: projects.length, delivered: delivered.length,
          real_projects: projects.filter((p) => p.source !== "sample").length,
          quotes, costs, net: quotes - costs, votes,
          /* the rank rule is written on the page: XP first, then delivered
             projects, then net margin. No hidden weights. */
          score: xp + delivered.length * 50,
        };
      });
      /* an account ranks once it has done something of its own: real (non
         sample) work, XP, or a community post. Brand-new accounts that only
         hold the demo projects are counted separately instead of being shown
         as fake competitors. */
      const ranked = rows.filter((r) => r.real_projects > 0 || r.xp > 0 || r.votes > 0);
      ranked.sort((a, b) => b.xp - a.xp || b.delivered - a.delivered || b.net - a.net);
      const top = Number(limit) > 0 ? ranked.slice(0, Number(limit)) : ranked;
      return { total: ranked.length, rows: top, unranked: rows.length - ranked.length,
               demo_rows: ranked.filter((r) => r.demo).length,
               all: rows, ranked_all: ranked };
    },
    demoAccountCount() { return d.users.filter((u) => u.demo).length; },
    stats() {
      return {
        users: d.users.length,
        projects: d.projects.length,
        delivered: d.projects.filter((p) => p.stage === "Delivered").length,
        threads: d.threads.length,
        replies: (d.replies || []).length,
      };
    },
    /* ---- GitHub auto-import watches ---- */
    listWatches(userId) {
      d.watches = d.watches || [];
      return d.watches.filter((w) => !userId || w.user_id === userId);
    },
    addWatch(w) {
      d.watches = d.watches || [];
      const row = { id: uuid(), created_at: now(), last_seen_sha: null, last_checked: null, auto: true, imports: 0, ...w };
      d.watches.push(row); flush(); return row;
    },
    removeWatch(userId, id) {
      d.watches = (d.watches || []).filter((w) => !(w.id === id && w.user_id === userId)); flush();
    },
    updateWatch(id, patch) {
      d.watches = d.watches || [];
      const w = d.watches.find((x) => x.id === id);
      if (w) Object.assign(w, patch);
      flush(); return w;
    },
    listMessages(userId, limit = 60) {
      return d.messages.filter((m) => m.user_id === userId).slice(-limit);
    },
    insertMessage(m) { d.messages.push({ id: uuid(), created_at: now(), ...m }); flush(); },
    clearMessages(userId) { d.messages = d.messages.filter((m) => m.user_id !== userId); flush(); },
    stats() {
      return { users: d.users.length, projects: d.projects.length, threads: d.threads.length };
    },
  };
  return api;
}

/* ------------------------------------------------------------------ pick one
   DATABASE_URL set   → hosted Postgres (Vercel / Cloudflare-with-Tunnel / Neon /
                        Supabase / any managed Postgres). Survives redeploys.
   otherwise          → local file: sqlite when the Node build has it, else a
                        JSON file. Perfect for the downloaded zip on a laptop.

   A Postgres failure is NOT silently downgraded to a file: on serverless a
   quiet fallback would mean "your users' accounts vanished", so it throws. */
let store;
const PG_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
if (PG_URL) {
  const { initPostgres, makePool } = require("./db.postgres");
  store = initPostgres(makePool());
  console.log("[db] driver: postgres (hosted database — survives redeploys)");
} else {
  try {
    const { DatabaseSync } = require("node:sqlite");
    store = initSqlite(DatabaseSync);
  } catch (e) {
    console.warn("[db] node:sqlite unavailable (" + e.message + ") → JSON file store");
    store = initJson();
  }
}

module.exports = store;
module.exports.hash = (code, salt) =>
  crypto.createHash("sha256").update(String(code) + ":" + (salt || process.env.OTP_SALT || "briefready")).digest("hex");
