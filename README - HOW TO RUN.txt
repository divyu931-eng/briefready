BRIEFREADY - HOW TO RUN
================================================================
Build {datetime.date.today().isoformat()} / {build}   (use this code to be sure you
are looking at the newest version: it is printed in the black window too)

WHAT IS IN HERE (everything is a separate, readable file)
  START-BRIEFREADY.bat   double-click this. It closes any old copy on port
                         8080 first, then starts the new one.
  CHECK-BUILD.bat        one double-click: prints the build the server is
                         really answering with. Use it whenever a page
                         looks like the old version.
  STOP-BRIEFREADY.bat    closes every BriefReady server on the machine.
  .env                   >>> THE ONLY FILE YOU EDIT. Paste your API keys.
  .env.example           the same file with every key explained.
  server/                the real backend (index.js, db.js, lib/*)
  assets/css, assets/js  the real front-end files
  assets/env             the studio photographs
  *.html                 the 10 pages (index, studio, dashboard, agent,
                         community, tools, pricing, account, auth, qa)
  briefready.js          optional single-file version of the same app
  briefready.config.js   optional extra config (models, timeouts)
  frontend/              the Next.js app that talks to the FastAPI backend
                         (App Router + TypeScript + Tailwind; see
                         frontend/DEPLOY.md for Vercel)
  team/                  the Python backend (main.py, schemas.py, rules)

RUN IT
  1. Install Node.js once: https://nodejs.org  (LTS button)
  2. Double-click START-BRIEFREADY.bat
  3. Your browser opens http://localhost:8080

ADD API KEYS
  Open ".env" in Notepad. Fill what you have, e.g.
      GEMINI_API_KEY=AIza...
      OPENAI_API_KEY=sk-...
      RESEND_API_KEY=re_...          (email OTP)
      MSG91_AUTH_KEY=...             (SMS OTP, India)
  Save. Restart the .bat. Check what loaded:
      node briefready.js --keys
  The account page (Account -> API keys) shows the same status live.
  With no keys at all the app still works: a deterministic rule engine
  answers instead of a model, and the UI says so honestly.

HOW TO BE 100% SURE YOU ARE ON THE NEW BUILD
  * The top bar has ONLY:  logo + "BriefReady" + one (hamburger) menu icon.
    If you can see Home / Dashboard / Sign in / Create account in the top bar,
    you are on an OLD build - that is not this folder.
  * This folder is named BriefReady-2026-12-05 (dated) so it never mixes with an
    older "BriefReady" folder you already extracted.
  * Open the menu (hamburger) - the bottom line shows  "build TREE ...".
  * Double-click CHECK-BUILD.bat - it prints the live build from the server.
  * Or open in the browser:  http://localhost:8080/api/version
    It answers with the build, the mode and the port that is really serving.

IF YOU SEE A BLACK / OLD PAGE  (this is a cache or old-server issue, not the app)
  1. Run STOP-BRIEFREADY.bat  (kills every old copy on every port)
  2. Close any old black windows titled "BriefReady" or "node"
  3. Start again with START-BRIEFREADY.bat
  4. In the browser press Ctrl+F5 (hold Ctrl while clicking reload)
  5. Open http://localhost:8080/api/version - if it does not answer, the new
     server is not running and the browser is showing a cached/old copy.
  The new START script now finds a free port by itself if 8080 is taken,
  and prints the build code + the port it really used.

RUN THE NEXT.JS FRONTEND (optional, same data)
  1. The FastAPI backend must be awake:
       https://briefready-fwkr.onrender.com/health
  2. cd frontend
  3. npm install
  4. copy .env.example to .env.local  (it already points at the Render URL)
  5. npm run dev                     -> http://localhost:3000
  Vercel: Root Directory = frontend, and the same variable:
       NEXT_PUBLIC_API_URL=https://briefready-fwkr.onrender.com
  While Render runs with BRIEFREADY_USE_MOCK=1 the header chip says
  "mock mode" - that is a healthy connection, not an error.

TROUBLESHOOTING
  "node is not recognised"      -> Node.js is not installed (step 1)
  Port already in use           -> START handles it; or run STOP first
  Login code not arriving       -> no email/SMS key yet: the code is shown on
                                   screen and printed in the black window
  Everything looks dark/blurred -> that is the theme. Sun icon in the menu
                                   bar changes the studio lighting.

