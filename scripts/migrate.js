#!/usr/bin/env node
/* ============================================================
   scripts/migrate.js — create the Postgres tables, print what exists.
       DATABASE_URL="postgres://…" node scripts/migrate.js
   Safe to run any number of times (CREATE TABLE IF NOT EXISTS).
   ============================================================ */
"use strict";
const { initPostgres, makePool, SCHEMA } = require("../server/db.postgres");

(async () => {
  if (!process.env.DATABASE_URL && !process.env.POSTGRES_URL) {
    console.error("DATABASE_URL is not set. Nothing to migrate (the laptop build uses a local file).");
    process.exit(1);
  }
  const db = initPostgres(makePool());
  await db.ping();
  const st = await db.stats();
  const { rows } = await require("../server/db.postgres").makePool().query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name`);
  console.log("connected · driver:", db.driver);
  console.log("tables:", rows.map((r) => r.table_name).join(", "));
  console.log("rows:", st);
  console.log("\npassword columns on users:", "password_hash, password_algo, password_salt, password_at");
  process.exit(0);
})().catch((e) => { console.error("migrate failed:", e.message); process.exit(1); });
