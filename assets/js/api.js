/* ============================================================
   BRIEFREADY — api.js
   Real backend client: session token, fetch wrapper, guards.
   Loaded before any page script.
   ============================================================ */
(function () {
  "use strict";
  const BR = (window.BR = window.BR || {});

  const TOKEN_KEY = "briefready.token";
  const API = "/api";

  BR.session = {
    token: () => localStorage.getItem(TOKEN_KEY) || "",
    set(token) {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    },
    clear() {
      localStorage.removeItem(TOKEN_KEY);
      BR.user = null;
    },
  };

  BR.user = null;

  async function request(path, { method = "GET", body, auth = true } = {}) {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const t = BR.session.token();
    if (auth && t) headers.Authorization = "Bearer " + t;
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      const err = new Error("Can't reach the BriefReady server. Is it running?");
      err.network = true;
      throw err;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* empty */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || "Request failed (" + res.status + ")");
      err.status = res.status;
      err.data = data;
      if (res.status === 401 && auth) BR.session.clear();
      throw err;
    }
    return data;
  }

  BR.api = {
    get: (p, o) => request(p, { ...o, method: "GET" }),
    post: (p, body, o) => request(p, { ...o, method: "POST", body }),
    patch: (p, body, o) => request(p, { ...o, method: "PATCH", body }),
    del: (p, o) => request(p, { ...o, method: "DELETE" }),
    request,
  };

  /* load the session once, before pages render */
  BR.ready = (async function () {
    if (!BR.session.token()) return null;
    try {
      const { user } = await BR.api.get("/auth/me");
      BR.user = user;
      return user;
    } catch (e) {
      BR.session.clear();
      return null;
    }
  })();

  /* ---- auth helpers ---- */
  /* email + password (the default now). The token is stored exactly like the
     OTP flow's; nothing about the password stays in the browser. */
  BR.register = async (payload) => {
    const out = await BR.api.post("/auth/register", payload, { auth: false });
    BR.session.set(out.token);
    BR.user = out.user;
    return out;
  };
  BR.login = async (payload) => {
    const out = await BR.api.post("/auth/login", payload, { auth: false });
    BR.session.set(out.token);
    BR.user = out.user;
    return out;
  };
  BR.changePassword = (payload) => BR.api.post("/auth/password", payload);
  BR.passwordRules = () => BR.api.get("/auth/password-rules", { auth: false });

  /* ---- one-time code (still available on every account) ---- */
  BR.requestOtp = (payload) => BR.api.post("/auth/otp", payload, { auth: false });
  BR.verifyOtp = async (payload) => {
    const out = await BR.api.post("/auth/verify", payload, { auth: false });
    BR.session.set(out.token);
    BR.user = out.user;
    return out;
  };
  BR.signOut = async () => {
    try { await BR.api.post("/auth/logout"); } catch (e) {}
    BR.session.clear();
    location.href = "index.html";
  };
  BR.signedIn = () => !!BR.user;

  BR.requireAuth = function (opts) {
    if (BR.user) return true;
    const next = encodeURIComponent(location.pathname.split("/").pop() + location.search);
    if (opts && opts.silent) return false;
    location.href = "auth.html?next=" + next;
    return false;
  };

  BR.refreshUser = async function () {
    try {
      const { user } = await BR.api.get("/auth/me");
      BR.user = user;
      return user;
    } catch (e) { return BR.user; }
  };

  BR.initials = (name) =>
    String(name || "You").split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase();

  BR.levelProgress = (xp) => {
    const x = Math.max(0, Number(xp) || 0);
    const lv = Math.floor(Math.sqrt(x / 90)) + 1;
    const base = Math.pow(lv - 1, 2) * 90;
    const next = Math.pow(lv, 2) * 90;
    return { lv, pct: Math.min(100, Math.round(((x - base) / Math.max(1, next - base)) * 100)), next, toNext: Math.max(0, next - x) };
  };
})();
