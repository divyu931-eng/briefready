/* ============================================================
   BRIEFREADY — server/platform.js
   One adapter, two serverless targets.

     · Vercel      api/index.js  →  Node function (req, res)  → handleNode()
     · Cloudflare  worker.js     →  fetch(request)            → handleFetch()

   Both hand the request to the SAME app: the routes, qa checks, auth and
   storage code are the ones in server/. Pages and assets come from
   server/assets.generated.js (built by scripts/build-assets.js), because a
   serverless bundle has no project folder to read from.
   ============================================================ */
"use strict";

const path = require("path");

/* assets, CSS, JS, fonts, images — embedded at build time */
let ASSETS = {};
try { ASSETS = require("./assets.generated"); } catch (e) {
  console.warn("[platform] assets.generated.js missing — run `node scripts/build-assets.js`");
}
global.__EMBEDDED_ASSETS__ = ASSETS;

const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml",
  ".webp": "image/webp", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json", ".woff2": "font/woff2",
};

function lookup(pathname) {
  let rel = decodeURIComponent(pathname || "/");
  if (rel === "/" || rel === "") rel = "/index.html";
  if (rel.startsWith("/server") || rel.startsWith("/data") || rel.endsWith(".md")) return null;
  const key = rel.replace(/\/+$/, "") || "/";
  let hit = ASSETS[key] !== undefined ? ASSETS[key] : ASSETS[key + ".html"];
  if (hit && typeof hit === "object" && hit.__alias__) hit = ASSETS[hit.__alias__];
  if (typeof hit !== "string") return null;
  const isB64 = hit.slice(0, 7) === "__B64__";
  const body = isB64 ? Buffer.from(hit.slice(7), "base64") : Buffer.from(hit, "utf8");
  const ext = path.extname(key.indexOf(".") > 0 ? key : key + ".html").toLowerCase();
  return { body, type: MIME[ext] || "application/octet-stream" };
}

/* the app is loaded once per instance; bootstrapping (db schema + demo seed)
   happens inside server/index.js behind a flag so a warm instance pays it once */
let appPromise = null;
function app() {
  if (!appPromise) appPromise = Promise.resolve(require("./index"));
  return appPromise;
}

/* ------------------------------------------------------------- Vercel */
async function handleNode(req, res) {
  const url = new URL(req.url, "http://" + (req.headers.host || "localhost"));
  if (!url.pathname.startsWith("/api/") && url.pathname !== "/health" && url.pathname !== "/favicon.ico") {
    const hit = lookup(url.pathname);
    if (hit) {
      res.writeHead(200, {
        "Content-Type": hit.type,
        "Content-Length": hit.body.length,
        "Cache-Control": url.pathname.startsWith("/assets/") ? "public, max-age=300" : "no-cache",
        "X-Content-Type-Options": "nosniff",
      });
      return res.end(hit.body);
    }
  }
  const a = await app();
  return a.handle(req, res);
}

/* -------------------------------------------------------- Cloudflare */
async function handleFetch(request, env, ctx) {
  process.env.WORKERS = "1";
  /* Workers exposes bindings on env, not process.env — copy them across so the
     whole app keeps reading configuration the same way everywhere. */
  if (env && typeof env === "object") {
    for (const k of Object.keys(env)) {
      if (typeof env[k] === "string" && process.env[k] === undefined) process.env[k] = env[k];
    }
  }
  /* a Hyperdrive binding keeps a warm, pooled connection next to the database,
     so it wins over a raw DATABASE_URL when both exist */
  if (env && env.HYPERDRIVE && env.HYPERDRIVE.connectionString) {
    process.env.DATABASE_URL = env.HYPERDRIVE.connectionString;
  }
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/") && url.pathname !== "/health" && url.pathname !== "/favicon.ico") {
    const hit = lookup(url.pathname);
    if (hit) {
      return new Response(hit.body, {
        status: 200,
        headers: {
          "Content-Type": hit.type,
          "Cache-Control": url.pathname.startsWith("/assets/") ? "public, max-age=300" : "no-cache",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
  }
  const a = await app();
  if (!a.handleFetch) throw new Error("server/index.js has no handleFetch() — rebuild assets?");
  /* one database client per request, closed by the scope before it returns */
  try {
    const { withRequestScope } = require("./db.postgres");
    if (process.env.DATABASE_URL || process.env.POSTGRES_URL) {
      return await withRequestScope(() => a.handleFetch(request, env, ctx));
    }
  } catch (e) { /* no postgres in play */ }
  return a.handleFetch(request, env, ctx);
}

module.exports = { handleNode, handleFetch, lookup, ASSETS };
