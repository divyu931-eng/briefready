/* ============================================================
   BRIEFREADY — ONE CONFIG FILE
   ============================================================
   Yahan apni saari API keys daal do. App khud utha lega —
   har AI feature (scope audit, agent, repo reader) isi file se
   connect hota hai. Koi key khaali chhodo to wo feature chup-chaap
   rule-engine pe chal jaata hai, app kabhi crash nahi karta.

   Edit karke save karo → server restart (START-BRIEFREADY.bat).
   Is file ko kisi ke saath share mat karna / git me mat daalna.
   ============================================================ */

module.exports = {
  /* ---------- 1 · GOOGLE GEMINI  (scope audit + fallback agent) ----------
     Key: https://aistudio.google.com/apikey  →  "Create API key"
     Ye hi "proper backend AI" ka main engine hai: schema-locked JSON audit. */
  providers: {
    gemini: {
      /* GEMINI_API_KEY or GOOGLE_API_KEY — dono chalte hain. Key me space ya
         quotes ho to code khud saaf kar deta hai. */
      env: "GEMINI_API_KEY",
      key: "",                                   // <-- YAHAN PASTE KARO
      base: "https://generativelanguage.googleapis.com/v1beta",
    },

    /* ---------- 2 · OPENAI  (audit fallback + agent) ----------
       Key: https://platform.openai.com/api-keys */
    openai: {
      env: "OPENAI_API_KEY",
      key: "",                                   // <-- optional
      base: "https://api.openai.com/v1",
    },

    /* ---------- 3 · GROQ  (fast, cheap agent voice) ----------
       Key: https://console.groq.com/keys
       Agent ke liye sabse fast + free tier, isliye agent me Groq pehle try hota hai. */
    groq: {
      env: "GROQ_API_KEY",
      key: "",                                   // <-- optional
      base: "https://api.groq.com/openai/v1",
    },

    /* ---------- 4 · GITHUB  (repo import: private repos + higher limits) ----------
       Token: https://github.com/settings/tokens  →  Fine-grained, read-only, public repos
       Bina token bhi public repo chalta hai (60 req/hour). */
    github: {
      env: "GITHUB_TOKEN",
      key: "",                                   // <-- optional
    },
  },

  /* ---------- models ---------- */
  models: {
    /* retired model name? code khud gemini-2.0-flash → gemini-1.5-flash try
       karta hai (404 sirf model ka hota hai, key ka nahi) */
    audit: "gemini-2.5-flash",                   // gemini · scope auditor
    agent: "gemini-2.5-flash",                   // gemini · agent
    openai: "gpt-4o-mini",                       // openai · audit fallback + agent
    fast: "llama-3.3-70b-versatile",             // groq · fast agent
  },

  temperature: { audit: 0.1, agent: 0.6 },
  timeout: { audit: 45000, agent: 30000 },

  /* ---------- app ---------- */
  app: {
    port: 8080,                                  // START-BRIEFREADY.bat isi port pe kholega
    demoOtp: true,                               // OTP screen pe hi dikhe (testing ke liye)
    maxInputChars: 20000,
  },
};
