# GitHub pe upload — 3 tareeke (jo tumhare liye aasan ho)

Seedhi baat: **GitHub ki website ek baar me sirf 100 files leti hai**, aur `.env`
jaise hidden files drag-drop me dikhte hi nahi. Poora project 154 files ka hai,
isliye web se upload karna sabse ghatiya tareeka hai.

Yeh `repo/` folder already saaf hai — **62 files**, na `.env`, na `data/`, na
`node_modules`. Bas isko push karo.

---

## Tareeka 1 — GitHub Desktop (recommended, koi command nahi)

1. [desktop.github.com](https://desktop.github.com) se install karo.
2. **File → Add local repository** → yeh `repo` folder chuno.
3. **Publish repository** dabao → naam (`briefready`) → **Create repository**.
4. Ho gaya. `.gitignore` khud dekhta hai ki `.env` aur `data/` upload na hon.

---

## Tareeka 2 — Double-click script

Windows: **`PUSH-TO-GITHUB.bat`** par double-click. Username aur repo naam
poochta hai, baaki khud karta hai.
Mac/Linux: terminal me `./PUSH-TO-GITHUB.sh`

Push karte waqt GitHub **password nahi, Personal Access Token** maangta hai:

> GitHub → Settings → Developer settings → Personal access tokens → Tokens
> (classic) → Generate new token → `repo` scope tick → token copy karo →
> password ki jagah paste karo.

---

## Tareeka 3 — Manual commands (samajhne ke liye)

```bash
git init
git add -A
git commit -m "BriefReady — full app"
git branch -M main
git remote add origin https://github.com/<username>/briefready.git
git push -u origin main
```

---

## Tareeka 4 — Website se hi karna hai (2 baar me, har baar 100 se kam)

1. **Pehli upload:** 11 `.html` files + `assets/css`, `assets/js`, `assets/fonts`.
   (`assets/env` ke 10 jpg chhod do — wahan 10MB ho jaata hai.)
2. **Doosri upload:** `server/`, `api/`, `scripts/`, `vercel.json`, `worker.js`,
   `wrangler.toml`, `package.json`, `.env.example`, docs.

⚠️ **Kabhi upload mat karo:** `.env` (API keys), `data/` (users ke password
hashes), `node_modules/`.

---

## Push ke baad turant check karo

```
https://github.com/<you>/<repo>/blob/main/.env     → 404 aana chahiye
https://github.com/<you>/<repo>/tree/main/data     → 404 aana chahiye
```

Agar koi dikh gaya to **turant** delete karo aur history saaf karo — password
hashes aur API keys public ho chuki hongi.

## Phir deploy

Vercel → **Import** → repo chuno → env me `DATABASE_URL` daalo → Deploy.
Pura step-by-step `VERCEL-CLOUDFLARE-PE-DEPLOY.md` me hai.
