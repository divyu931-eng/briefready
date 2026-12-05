# BriefReady — the team's backend modules, runnable on their own

This folder is the **original Python backend** (`main.py` + the AI contract
files) shipped with the build, plus a compatibility note. It is here so
nothing from the team is lost, and so anyone can run the FastAPI version of
the same API if they prefer Python.

## The important part: both backends answer the same routes

| Route | FastAPI (`team/main.py`) | Node (`server/index.js`) |
|---|---|---|
| `GET /health` | ✓ | ✓ `{status, mock_mode, build,…}` |
| `POST /api/analyze` | ✓ locked contract v1.0 | ✓ same contract |
| `POST /api/parse-whatsapp` | ✓ `{speakers, message_count, turns, cleaned_text}` | ✓ identical |
| `POST /api/triage` | ✓ deterministic score + collisions | ✓ identical maths |
| `POST /api/recommend-tools` | ✓ top 3, never an invented price | ✓ identical |
| `POST /api/tools/advise` | — | ✓ (same advisor, older shape) |

So the Next.js / Vercel frontend can talk to either backend without changes.
The one you get by double-clicking `START-BRIEFREADY.bat` is the Node one
(no Python needed, nothing to install).

## Run the Python one (optional)

```bash
cd team
pip install -r requirements.txt
export GEMINI_API_KEY=...        # optional; BRIEFREADY_USE_MOCK=1 for mock mode
uvicorn main:app --port 8100
```

`main.py` expects the AI files in `ai/` next to it. This folder keeps them with
the `-2` suffix that was delivered, so rename them once:

```bash
mkdir -p ai && cp analyze-2.py ai/analyze.py && cp prompt-2.py ai/prompt.py
cp schemas.py ai/schemas.py && cp mock_response.json ai/mock_response.json
```

Run the contract tests the team wrote:

```bash
cd team && python test_analyze-2.py test_chats.json
```

## Which files came from where

- `main.py`, `requirements.txt` — the FastAPI app (Analyze, Parse-WhatsApp,
  Triage, Recommend-tools).
- `schemas.py` — the **locked** AI contract v1.0 (owned by Arpan).
- `prompt-2.py` — the auditor prompt **including rules 11–15** (scope creep,
  relative deadlines, unsupplied content, deliverables = confirmed only,
  small add-ons are confirmed).
- `analyze-2.py` — `analyze_request()` entry point (Gemini, JSON-schema locked).
- `test_analyze-2.py`, `test_chats.json` — the five-case QA suite. The same
  five cases and the same case-wise rules now also run in the Node backend at
  `GET /api/qa/selftest` (shown on the `/qa` page), so the product and the
  tests can never drift apart again.
- `tools_catalog.json` — 20 tools, 5 important rules. Both backends read it.
- `qa_checklist.md` — the human QA checklist rendered on the `/qa` page.
- `mock_response.json` — the shape example used by the Python mock mode.
