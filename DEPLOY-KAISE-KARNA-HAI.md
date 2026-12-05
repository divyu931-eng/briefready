# DEPLOY — dono backend, dono live

Do service hain, dono deploy hongi. Ek doosre ko replace nahi karti.

| Service | Folder | Kya deta hai | URL |
|---|---|---|---|
| **briefready-web** (Node) | `/` (repo root) | Poora product: 11 pages, UPI checkout, dashboard, leaderboard, community, XP, payments | ← **yeh wala URL share karo** |
| **briefready-api** (Python) | `team/` | Team ka FastAPI contract API: `/health`, `/api/analyze`, `/api/parse-whatsapp`, `/api/triage`, `/api/recommend-tools` | frontend/Next.js isi se baat karta hai |

Jo tu abhi dekh raha hai (`briefready-fwkr.onrender.com` → `{"detail":"Not Found"}`, `server: uvicorn`) wo **sirf** purana Python service hai — usme pages nahi hain, isliye "kuch nahi badla" lag raha tha.

---

## 1. Sabse aasan tareeka — Blueprint (donon ek saath)

Repo me `render.yaml` hai. Render pe:

1. **New → Blueprint** → apna repo select karo → **Apply**.
2. Render do service banayega: `briefready-web` (Node 22) aur `briefready-api` (Python 3.12).
3. Har service ke **Environment** me keys paste karo (neeeche list).
4. Deploy hone do. `briefready-web` ka URL kholo — pages dikhne chahiye.

`sync: false` wali keys dashboard me daalni padti hain, git me kabhi nahi.

---

## 2. Manual tareeka (do alag Web Services)

### A · Node app (full product) — `/`

| Field | Value |
|---|---|
| Environment | **Node** |
| Root Directory | *(khaali — repo root)* |
| Build Command | `npm install` |
| Start Command | `node server/index.js` |
| Health Check Path | `/api/health` |

Environment variables:

```
NODE_VERSION=22
HOST=0.0.0.0
SEED_DEMO_DATA=0          # production me sample data nahi
UPI_ID=8937096797@fam
UPI_PAYEE_NAME=BriefReady
ADMIN_TOKEN=<lamba random string>
GEMINI_API_KEY=<key>
RESEND_API_KEY=<key>
MAIL_FROM=BriefReady <onboarding@resend.dev>
OTP_SALT=<lamba random string>
```

Test: `https://<your-web>.onrender.com/api/health` →
```json
{"ok":true,"driver":"sqlite","content_mode":"live", ...}
```
aur `/pricing.html` pe **4 cards** (Free ₹0 · Starter ₹10 · Pro ₹749 · Agency ₹1,899).

### B · Python API (team ka backend) — `team/`

| Field | Value |
|---|---|
| Environment | **Python 3** |
| Root Directory | `team` |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `uvicorn main:app --host 0.0.0.0 --port $PORT` |
| Health Check Path | `/health` |

Environment variables:

```
PYTHON_VERSION=3.12.6
GEMINI_API_KEY=<key>          # ya GOOGLE_API_KEY
GEMINI_MODEL=gemini-2.5-flash,gemini-2.0-flash,gemini-1.5-flash
BRIEFREADY_USE_MOCK=0
ALLOWED_ORIGINS=*
```

Test:
```bash
curl https://<your-api>.onrender.com/health
# {"status":"ok","service":"briefready-fastapi","gemini_key":true,
#  "google_genai_sdk":true,"live":true,"note":"live Gemini audit"}

curl -X POST https://<your-api>.onrender.com/api/analyze \
  -H "Content-Type: application/json" -d '{"text":"bakery site, modern, asap"}'
```

> Pehle `team/main.py` deploy hi nahi hota tha: wo `ai/analyze.py` import karta
> tha jo repo me `analyze-2.py` naam se pada tha, aur `data/tools_catalog.json`
> bhi missing tha. Ab `team/ai/` aur `team/data/` bana diye hain, aur
> `team/render.yaml` + `Procfile` + `runtime.txt` bhi ship hote hain — Render
> bina kisi setting ke utha lega.

---

## 3. Keys — kaun kis service me

| Key | Node (`briefready-web`) | Python (`briefready-api`) |
|---|---|---|
| `GEMINI_API_KEY` (ya `GOOGLE_API_KEY`) | ✅ | ✅ |
| `OPENAI_API_KEY` / `GROQ_API_KEY` | ✅ (fallback) | — |
| `RESEND_API_KEY` + `MAIL_FROM` | ✅ (email OTP) | — |
| `TWILIO_*` / `WHATSAPP_*` / `MSG91_*` | ✅ (mobile OTP) | — |
| `ADMIN_TOKEN`, `UPI_ID` | ✅ | — |
| `BRIEFREADY_USE_MOCK` | — | ✅ (`0` rakho) |
| `GEMINI_MODEL` | — | ✅ |

Keys kabhi code me nahi — sirf dashboard ke Environment me (`sync: false`).

---

## 4. "API keys theek se nahi chal rahi" — ab kya sudhra

| Problem | Pehle | Ab |
|---|---|---|
| Key me space / quotes (`"sk-..." `) | provider 400/401 | code khud trim + quote strip karta hai |
| `GOOGLE_API_KEY` me key daali | ignore | dono naam padhe jaate hain (Node + Python) |
| `GROK_API_KEY` typo | ignore | `GROK_API_KEY`/`GROQ_KEY` bhi padhi jaati hai |
| Retired model name (`gemini-3.5-flash-lite`) | 404 → "key galat" jaisa | model chain: `2.5-flash → 2.0-flash → 1.5-flash` |
| Audit ke liye 12 lines ka loop, fail pe kuch nahi bata | chup-chaap rules | `meta.engine` + `meta.fallback_warnings` |
| Key fail, phir bhi har call pe try | slow | 10-min cool-down, agla provider turant |
| `team/api` me `google-genai` missing | `/api/analyze` crash | requirements me hai + `/health` batata hai |
| Python server pe key hi nahi | opaque 502 | `{"detail":"GEMINI_API_KEY is not set on the server — put it in the environment"}` |
| `ANTHROPIC_API_KEY` list me tha par kahin use nahi | confusion | hata diya |

Check karne ka tareeka (deploy ke baad):

```bash
# Node
curl https://<your-web>.onrender.com/api/ai/status
#   providers[].key_source = "GEMINI_API_KEY" | "GOOGLE_API_KEY" | null
#   providers[].key_looks_valid = true/false
#   cooling: [{name, seconds_left, reason}]   ← jo key fail hui wo yahan dikhegi
#   note: "gemini is live …" / "no model key set …"

curl https://<your-web>.onrender.com/api/auth/channels   # email/whatsapp/sms

# Python
curl https://<your-api>.onrender.com/health
```

---

## 5. Deploy ke baad checklist

1. `https://<web>/api/health` → `"content_mode":"live"`, `stats.users` badhta hai
2. `https://<web>/pricing.html` → 4 plans, Starter ₹10, UPI sheet me `8937096797@fam`
3. `https://<web>/auth.html` → email pe OTP (Resend key set ho to asli mail)
4. `https://<web>/community.html` → leaderboard khaali lekin visible (fresh DB)
5. `https://<api>/health` → `"live":true`; `/api/analyze` se asli audit
6. Purane `briefready-fwkr` service ko **delete ya rename** kar do — warna URL pe purana Python app hi milta rahega
