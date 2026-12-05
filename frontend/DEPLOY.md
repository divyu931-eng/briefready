# BriefReady — frontend (Next.js) + backend (FastAPI)

Two halves, wired to each other:

```
frontend/   Next.js 14 (App Router, TypeScript, Tailwind)  → Vercel
team/       FastAPI + the locked audit contract             → Render
```

The frontend never talks to a database. It calls the four endpoints the
Python side already exposes and leaves every judgement (confirm / unclear /
missing, triage maths, tool matching) on the server.

| Screen | Route | Calls |
| --- | --- | --- |
| 1 · Intake | `/` | `POST /api/parse-whatsapp` → `POST /api/analyze` |
| 2 · Review workspace | `/review` | `POST /api/recommend-tools` |
| 3 · Triage board | `/board` | `POST /api/triage` |
| header health chip | every page | `GET /health` |

---

## 1 · Run it locally

```bash
cd frontend
npm install
cp .env.example .env.local     # then paste your API URL
npm run dev                    # http://localhost:3000
```

`.env.local`:

```env
NEXT_PUBLIC_API_URL=https://briefready-fwkr.onrender.com
```

That is the only variable the browser needs. `NEXT_PUBLIC_` means it is
inlined at build time — change it, rebuild.

Optional, for running the same UI against the bundled **Node** backend
instead of FastAPI:

```env
NODE_BACKEND=http://localhost:8080
```

When that is set, `next.config.js` rewrites `/api/:path*` and `/health` to the
Node server. Leave it unset in production.

Type-check and build:

```bash
npm run typecheck
npm run build
```

## 2 · Deploy the frontend to Vercel

1. Import the repo.
2. **Root Directory → `frontend`** (not the repo root).
3. Framework preset: Next.js. Build `npm run build`, output auto-detected.
4. Environment variable (Production **and** Preview):

   ```env
   NEXT_PUBLIC_API_URL=https://briefready-fwkr.onrender.com
   ```

5. Deploy. The header chip should read `MOCK MODE · BRIEFREADY-FWKR.ONRENDER.COM`
   while the backend is still in mock mode — that is a successful connection,
   not an error.

## 3 · The backend on Render

Keep `BRIEFREADY_USE_MOCK=1` while the UI is being tested: every endpoint
answers instantly with the contract-shaped fixture, so a broken screen can
never be confused with a slow model.

When you want real Gemini output:

```
BRIEFREADY_USE_MOCK=0
GEMINI_API_KEY=…
```

Check it before switching the UI over:

```bash
curl https://briefready-fwkr.onrender.com/health
# {"status":"ok","mock_mode":true,...}
```

Render's free tier sleeps. The first request after a wake-up can take ~30 s;
`lib/api.ts` allows 45 s and shows a clear message instead of a spinner
forever.

## 4 · What is deliberately not faked

- **No invented price.** `client_price` arrives `null` when the client never
  wrote a number. The row stays blank, the margin column says
  “client never priced it”, and the triage board counts it as unpriced rather
  than adding a guess to the quote.
- **`To be confirmed` is a value.** Unresolved brief fields are literally that
  string; they are highlighted so nobody ships one by accident.
- **Quotes are verbatim.** Clicking a confirmed / unclear item highlights the
  exact line in the pinned conversation. If the backend flags a quote that
  does not appear in the source, `validation_warnings` is shown, not hidden.
- **Mock mode is labelled.** The chip in the header says `mock mode` vs
  `live gemini`, straight from `/health`.

## 5 · Files that matter

```
frontend/
  app/page.tsx          Screen 1 — intake + dropzone + all error states
  app/review/page.tsx   Screen 2 — pinned source | editable brief, quotes,
                        questions, deliverables + live margin, tool advisor
  app/board/page.tsx    Screen 3 — LocalStorage board + triage ranking
  app/layout.tsx        shell, nav, health chip
  app/globals.css       Studio-glass design system + self-hosted Inter
  components/ApiStatus.tsx
  lib/types.ts          TypeScript mirror of schemas.py v1.0
  lib/api.ts            the only place that calls the backend
  lib/store.ts          intake → review hand-off (sessionStorage)
  lib/util.ts           ±lifecycle helpers (TBC, ₹, ISO dates, LocalStorage)
  public/fonts/         Inter subsets, so no CDN request is needed
  .env.example
```
