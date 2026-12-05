# BriefReady — Vercel ya Cloudflare pe deploy

Dono platforms pe **same code** chalta hai. Farq sirf itna hai ki Vercel Node
function chalta hai aur Cloudflare Worker — par routes, auth, password hashing,
Postgres driver sab ek hi `server/` folder se aate hain.

---

## 0. Sabse pehle: database (ye step skip nahi hota)

Vercel aur Cloudflare **kisi ke paas permanent disk nahi** hoti. Agar wahin file
me data rakha, to har deploy pe saare accounts + password hashes **delete** ho
jayenge. Isliye ek free Postgres chahiye:

| Provider | Free tier | Link |
|---|---|---|
| **Neon** (recommended) | 0.5 GB, hamesha free, serverless-friendly | neon.tech |
| Supabase | 500 MB, free | supabase.com |
| Vercel Postgres | Vercel dashboard → Storage | vercel.com/storage |

Database banane ke baad connection string copy karo. Wo aisa dikhega:

    postgresql://user:pass@ep-xxx.aws.neon.tech/neondb?sslmode=require

**Pooled URL use karo** (Neon me `-pooler` wala host, Supabase me port 6543) —
serverless me connections limit jaldi khatam hoti hai.

Tables khud ban jaati hain pehle request pe. Seedha check karna ho to:

    DATABASE_URL="postgres://…" node scripts/migrate.js

---

## 1. Vercel

### Dashboard se (recommended)

1. Code GitHub pe push karo (root me `vercel.json`, `api/index.js`, `package.json`).
2. Vercel → **Add New → Project → Import** repo.
3. Framework Preset: **Other**. Build Command / Output Directory khud
   `vercel.json` se aa jaate hain (`npm run build:vercel` → `public/`).
4. **Settings → Environment Variables** me daalo:

   | Key | Value |
   |---|---|
   | `DATABASE_URL` | tumhara Postgres URL |
   | `SEED_DEMO_DATA` | `0` (production me saaf board) |
   | `OTP_SALT` | lamba random string — `openssl rand -hex 32` |
   | `UPI_ID` | `8937096797@fam` |
   | `AI keys` | `GEMINI_API_KEY` / `OPENAI_API_KEY` / `GROQ_API_KEY` (jo hai) |
   | `RESEND_API_KEY` + `MAIL_FROM` | OTP email ke liye (optional) |

5. **Deploy**. Pehli request pe tables banengi.

### CLI se

    npm i -g vercel
    vercel            # link karo
    vercel env add DATABASE_URL      # paste karo
    vercel --prod

### Verify (2 minute)

    /api/health
    → "storage": { "driver": "postgres", "ephemeral_warning": false }

`driver: postgres` aur `ephemeral_warning: false` — matlab accounts safe hain.
`true` dikhe to `DATABASE_URL` set nahi hua, wo pehle theek karo.

### Kya public hota hai

Sirf `public/` folder (pages + CSS + JS + fonts). `/server/db.js`, `.env`,
`data/` **kabhi serve nahi hote** — `.vercelignore` + `outputDirectory` dono
usse rokte hain. Deploy ke baad khud check kar lo:

    https://your-app.vercel.app/server/db.js     → 404 aana chahiye
    https://your-app.vercel.app/.env             → 404 aana chahiye

---

## 2. Cloudflare Workers

Workers bhi disk-less hain — `DATABASE_URL` lazmi hai. Free plan pe bundle
10 MB (gzip) se chhota rakhna hota hai, isliye optional environment artwork
(`SKIP_ENV_ART=1`) build se hata dete hain.

    npm install
    npm run build:cf                                  # pages + api embed
    npx wrangler login
    npx wrangler secret put DATABASE_URL               # postgres://…
    npx wrangler secret put OTP_SALT
    npx wrangler deploy

Deploy ke baad URL milega: `https://briefready.<your-subdomain>.workers.dev`

### Hyperdrive (recommended, faster + connection pooling)

Cloudflare database tak ka pool khud manage karta hai — har request par naya
TCP/TLS handshake nahi hota:

    npx wrangler hyperdrive create briefready-db \
      --connection-string="postgres://user:pass@host:5432/db"

Jo id milti hai use `wrangler.toml` me daal do:

    [[hyperdrive]]
    binding = "HYPERDRIVE"
    id = "<printed id>"

`worker.js` us binding ka `connectionString` khud `DATABASE_URL` ki tarah use
kar leta hai (assistant ke liye note: agar binding ho to wo `env.HYPERDRIVE.
connectionString` se override karta hai).

> **Important (Workers ka ek asli gotcha):** Workers ek request me khula socket
> doosri request me use nahi karne dete. Isliye Workers mode me ek-ek request ka
> apna Postgres client khulta hai aur request khatam hote hi band ho jaata hai
> (`server/db.postgres.js` → `withRequestScope`). Node/Vercel normal pool use
> karta hai. Yeh locally test kiya gaya hai — 10 sequential + 10 parallel
> requests, sab 200.

### Cloudflare Pages (alternate)

Root folder = repo root rakhna. Build command `npm run build:cf`, output
directory chhod do (function hi sab serve karta hai). Environment me
`DATABASE_URL` set karna zaroori.

---

## 3. Dono pe kya kaam karta hai / kya nahi

| Feature | Vercel | Cloudflare Workers |
|---|---|---|
| Pages + assets | ✅ | ✅ |
| Email + password signup/login | ✅ | ✅ |
| Password hash Postgres me | ✅ | ✅ |
| Audit pipeline, agent, community, UPI, leaderboard | ✅ | ✅ |
| GitHub auto-import background job (har 15 min) | ❌ | ❌ |
| UPI UTR ko admin manually confirm karta hai | ✅ | ✅ |

**GitHub auto-import:** serverless me koi hamesha chalne wala process nahi hota.
Manual import (`POST /api/github/sync`) aur webhook (`POST /api/github/webhook` —
`GITHUB_WEBHOOK_SECRET` ke saath) dono chalte hain; sirf 15-minute ka automatic
timer nahi chalta. Uski jagah GitHub webhook laga do (repo → Settings → Webhooks
→ URL: `https://your-app/api/github/webhook`), wahi asli trigger hai.

---

## 4. Laptop / VPS pe (jaisa pehle tha)

Kuch nahi badla — `DATABASE_URL` na do to local file use hoti hai:

    npm start        → http://localhost:8080

Zip wala version bhi wahi hai. Yaani: laptop pe file store, cloud pe Postgres,
code ek hi.

---

## 5. Password kahan save hota hai (publish ke baad)

| Cheez | Kahan |
|---|---|
| Plain password | **kahin nahi** — kabhi disk/database tak nahi jaata |
| `password_hash` (scrypt, 128 hex) | Postgres `users` table |
| `password_salt` (64 hex, per user) | same row |
| `password_algo` | `"scrypt"` |
| Session token | Postgres `sessions` table |

Deploy ke baad khud dekh sakte ho: Neon/Supabase SQL editor me

```sql
select email, password_algo, length(password_hash) as hash_len, length(password_salt) as salt_len
from users order by created_at desc limit 5;
```

`hash_len = 128`, `salt_len = 64` — aur `select * from users` me kahin bhi
plaintext nahi milega.
