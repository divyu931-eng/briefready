/* ============================================================
   BRIEFREADY — server/lib/password.js
   Password hashing and strength rules.

   What is stored (and nothing else):
     password_algo = "scrypt"
     password_salt = 32 random bytes, hex
     password_hash = scrypt(password, salt, N=16384, r=8, p=1, 64 bytes), hex

   Why scrypt: it is memory-hard (an attacker cannot buy their way out of it
   with GPUs the way they can with SHA-256), it ships inside Node's crypto
   (zero dependencies), and it is the current OWASP recommendation alongside
   Argon2. Plain text passwords are never written, logged, hashed into a
   response or returned by any endpoint.
   ============================================================ */
"use strict";

const crypto = require("crypto");

const ALGO = "scrypt";
const N = 16384;          /* CPU/memory cost — ~16 MB per hash */
const r = 8;
const p = 1;
const KEYLEN = 64;
const SALT_BYTES = 32;

/* scrypt is deliberately slow; raise maxmem so Node does not refuse N=16384 */
const OPTS = { N, r, p, maxmem: 64 * 1024 * 1024 };

const randomSalt = () => crypto.randomBytes(SALT_BYTES).toString("hex");

function hashPassword(password, salt) {
  const useSalt = salt || randomSalt();
  const hash = crypto.scryptSync(String(password), useSalt, KEYLEN, OPTS).toString("hex");
  return { hash, salt: useSalt, algo: ALGO };
}

/* timing-safe comparison — never `===` on a hash */
function verifyPassword(password, rec) {
  if (!rec || !rec.hash || !rec.salt) return false;
  let derived;
  try {
    derived = crypto.scryptSync(String(password), rec.salt, KEYLEN, OPTS);
  } catch (e) {
    return false;
  }
  const stored = Buffer.from(rec.hash, "hex");
  if (stored.length !== derived.length) return false;
  return crypto.timingSafeEqual(stored, derived);
}

/* ---------- rules (enforced on the server, mirrored in the UI) ---------- */
const RULES = [
  { id: "len", label: "At least 8 characters", test: (s) => s.length >= 8 },
  { id: "letter", label: "One letter", test: (s) => /[a-zA-Z]/.test(s) },
  { id: "digit", label: "One number", test: (s) => /\d/.test(s) },
  { id: "space", label: "No spaces at the ends", test: (s) => s === s.trim() },
];

/* the obvious ones are refused even when they pass the length rule */
const COMMON = new Set([
  "password", "password1", "password123", "12345678", "123456789", "1234567890",
  "qwerty123", "iloveyou", "admin123", "welcome1", "letmein1", "abc12345",
  "freelancer", "briefready", "studio123",
]);

function checkPassword(password) {
  const pw = String(password || "");
  const failed = RULES.filter((rule) => !rule.test(pw)).map((rule) => rule.label);
  if (pw.length > 200) failed.push("Under 200 characters");
  if (COMMON.has(pw.toLowerCase())) failed.push("Not a common password like “password123”");
  return { ok: failed.length === 0, failed, rules: RULES.map((x) => ({ id: x.id, label: x.label, pass: x.test(pw) })) };
}

/* never let a hash land in an API response or a log line */
function scrub(user) {
  if (!user) return user;
  const copy = { ...user };
  delete copy.password_hash;
  delete copy.password_salt;
  delete copy.password_algo;
  delete copy.password_at;
  return copy;
}

module.exports = { ALGO, hashPassword, verifyPassword, checkPassword, scrub, RULES };
