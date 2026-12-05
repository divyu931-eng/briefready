/* ============================================================
   VERCEL — api/index.js
   One Node serverless function handles the whole app: /api/*, /health and
   every page/asset (served from the embedded bundle). vercel.json rewrites
   everything to this file.
   ============================================================ */
"use strict";
const { handleNode } = require("../server/platform");

module.exports = async function handler(req, res) {
  try {
    return await handleNode(req, res);
  } catch (err) {
    console.error("[vercel]", err);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Server error", detail: String(err && err.message || err) }));
    }
  }
};

/* long AI audits (6-stage pipeline) need more than the 10s default */
module.exports.config = { maxDuration: 60 };
