#!/usr/bin/env node
/* ============================================================
   scripts/build-public.js
   Vercel serves `outputDirectory` as static files. If that were the repo root,
   /server/db.js and .env would be downloadable — so the public surface is
   built into public/ and nothing else is ever served statically.

       node scripts/build-public.js   →   public/  (pages + css + js + fonts)
   ============================================================ */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "public");
const PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html"));
const DIRS = ["assets/css", "assets/js", "assets/env", "assets/fonts"];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

let n = 0;
for (const p of PAGES) {
  fs.copyFileSync(path.join(ROOT, p), path.join(OUT, p));
  n++;
}
for (const dir of DIRS) {
  const src = path.join(ROOT, dir);
  if (!fs.existsSync(src)) continue;
  for (const f of fs.readdirSync(src)) {
    const to = path.join(OUT, dir);
    fs.mkdirSync(to, { recursive: true });
    fs.copyFileSync(path.join(src, f), path.join(to, f));
    n++;
  }
}
/* a root page for `/` if the project does not have index.html */
console.log("public/: " + n + " files (pages + css + js + fonts — nothing else is public)");
