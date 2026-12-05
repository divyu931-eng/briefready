#!/usr/bin/env node
/* ============================================================
   scripts/make-repo.js
   GitHub ke liye ek SAFA repo folder banata hai — sirf wahi files jo deploy
   ke liye chahiye. Isse file count kam ho jaata hai (web upload 100 files tak
   hi leta hai) aur .env / data / node_modules kabhi galti se push nahi hote.

       node scripts/make-repo.js    →   repo/
   ============================================================ */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "repo");

/* exactly what Vercel / Cloudflare / a laptop needs — nothing else */
const FILES = [
  "vercel.json", "worker.js", "wrangler.toml", ".vercelignore",
  ".env.example", ".gitignore", "package.json", "briefready.config.js",
  "README.md", "VERCEL-CLOUDFLARE-PE-DEPLOY.md",
  "server/index.js", "server/db.js", "server/db.postgres.js", "server/seed.js",
  "server/platform.js",
  "server/lib/password.js", "server/lib/ai.js", "server/lib/ai_prompts.js",
  "server/lib/agent.js", "server/lib/contract.js", "server/lib/config.js",
  "server/lib/pipeline.js", "server/lib/github_watch.js",
  "server/lib/tools_catalog.json", "server/lib/test_chats.json",
  "server/lib/qa_checklist.md", "server/lib/mock_response.json",
  "api/index.js",
  "scripts/build-assets.js", "scripts/build-public.js", "scripts/migrate.js",
  "GITHUB-PE-KAISE-DAALNA-HAI.md", "PUSH-TO-GITHUB.bat", "PUSH-TO-GITHUB.sh",
];
/* fonts are needed too (self-hosted Inter) */
const GLOB_DIRS = ["assets/css", "assets/js", "assets/fonts"];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

let n = 0;
const missing = [];
const put = (rel) => {
  const src = path.join(ROOT, rel);
  if (!fs.existsSync(src)) { missing.push(rel); return; }
  const dst = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  n++;
};

for (const f of FILES) put(f);
for (const f of fs.readdirSync(ROOT)) if (f.endsWith(".html")) put(f);
for (const dir of GLOB_DIRS) {
  const src = path.join(ROOT, dir);
  if (!fs.existsSync(src)) continue;
  for (const f of fs.readdirSync(src)) put(path.join(dir, f));
}

/* a .gitignore that keeps secrets out of the history for good */
fs.writeFileSync(path.join(OUT, ".gitignore"), [
  ".env", ".env.local", "data/", "node_modules/", "public/", "dist/",
  "server/assets.generated.js", ".vercel/", ".wrangler/", "*.log", ".DS_Store", "",
].join("\n"));

const count = (d) => fs.readdirSync(d, { withFileTypes: true })
  .reduce((a, e) => a + (e.isDirectory() ? count(path.join(d, e.name)) : 1), 0);

console.log("repo/ ready — " + count(OUT) + " files, no .env, no data, no node_modules");
if (missing.length) console.log("skipped (not in source): " + missing.join(", "));
console.log("next:\n  cd repo\n  git init && git add -A && git commit -m \"BriefReady\"\n  git remote add origin https://github.com/<you>/<repo>.git\n  git push -u origin main");
