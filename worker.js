/* ============================================================
   CLOUDFLARE WORKER — worker.js
   wrangler.toml points `main` here. Pages, assets and the API all come from
   the same embedded bundle used by Vercel, so the two deployments behave
   identically.

   Needs a Postgres database (Neon/Supabase) because Workers have no disk.
   Set DATABASE_URL as a secret:  npx wrangler secret put DATABASE_URL
   ============================================================ */
import { createRequire } from "module";

const require = createRequire(import.meta.url);
require("./server/assets.generated.js");          // embedded pages + assets
const { handleFetch } = require("./server/platform.js");

export default {
  async fetch(request, env, ctx) {
    try {
      return await handleFetch(request, env, ctx);
    } catch (err) {
      console.error("[worker]", err);
      return new Response(JSON.stringify({ error: "Server error", detail: String(err && err.message || err) }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }
  },
};
