/* ============================================================
   BRIEFREADY — server/lib/contract.js
   The locked AI contract (schemas.py v1.0) enforced in code, plus a
   JS port of test_analyze.py so the same five checks run on every
   build instead of living in a Python file nobody executes.

   Used by:
     · /api/qa/selftest      → runs test_chats.json, returns pass/fail
     · /api/pipeline/run     → validateContract() on live model output
   ============================================================ */
(function () {
  "use strict";
  const path = require("path");

  const SCHEMA_VERSION = "1.0";
  const MISSING_STATUS = "To be confirmed";
  const TOPICS = ["deadline","budget","deliverables","features","content","design","revisions","payment","other"];
  const LOCKED_KEYS = ["confirmed","unclear","missing","deliverables","client_questions","validation_warnings","meta"];

  const norm = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().toLowerCase();

  /* Verify a contract-shaped object against the source text. */
  function validate(obj, source) {
    const fails = [];
    const o = obj || {};
    for (const k of ["confirmed","unclear","missing","deliverables","client_questions"]) {
      if (!Array.isArray(o[k])) fails.push("missing array: " + k);
    }
    if (fails.length) return { fails, warnings: [] };

    const hay = norm(source);
    const gate = (arr, key, section) =>
      arr.filter((item) => {
        const q = item && item[key];
        if (!q || hay.includes(norm(q))) return true;
        fails.push(section + ": ungrounded quote -> " + JSON.stringify(String(q).slice(0, 60)));
        return false;
      });
    gate(o.confirmed, "exact_quote", "confirmed");
    gate(o.unclear, "source_quote", "unclear");
    gate(o.deliverables, "exact_quote", "deliverables");

    o.missing.forEach((m) => {
      if (m.status !== MISSING_STATUS) fails.push("missing " + m.id + ": bad status " + JSON.stringify(m.status));
      if (m.topic && TOPICS.indexOf(m.topic) < 0) fails.push("missing " + m.id + ": bad topic " + m.topic);
    });
    o.deliverables.forEach((d) => {
      if (d.client_price != null && String(source).indexOf(String(Math.trunc(d.client_price))) < 0)
        fails.push("deliverable " + JSON.stringify(d.name) + ": price not in chat");
    });
    const ids = new Set(o.missing.map((m) => m.id));
    o.client_questions.forEach((q) => {
      (q.linked_missing_ids || []).forEach((id) => { if (!ids.has(id)) fails.push("question links to unknown id " + id); });
      if (["high","medium","low"].indexOf(q.priority) < 0) fails.push("question bad priority: " + q.priority);
    });
    // unclear items must be labelled interpretation, never agreed scope
    o.unclear.forEach((u) => {
      if (!/probable intent/i.test(u.client_perspective_hint || "")) fails.push("unclear " + u.id + ": hint not labelled 'Probable intent:'");
      if (!u.scope_risk) fails.push("unclear " + u.id + ": no scope_risk");
    });
    return { fails, warnings: [] };
  }

  /* Same keys the Python contract locks, so the frontend never has to guess. */
  function keysOk(obj) {
    const k = Object.keys(obj || {}).sort();
    return JSON.stringify(k) === JSON.stringify(LOCKED_KEYS.slice().sort());
  }

  /* ---------- case-specific checks ----------
     Port of test_analyze.py's case_checks() (the version that ships with
     Garvit's synthetic dataset). The contract gate above proves the SHAPE;
     these prove the JUDGEMENT: vague terms flagged, later additions kept out
     of confirmed scope and deliverables, relative deadlines treated as
     missing, content the client hasn't sent marked pending.
     Returns { fails, review } — review lines are for humans, never failures. */
  function caseChecks(caseId, c) {
    const fails = [];
    const review = [];
    const confirmedText = norm((c.confirmed || []).map((x) => x.requirement || x.label || "").join(" "));
    const unclearText = norm((c.unclear || []).map((u) => (u.term || "") + " " + (u.source_quote || u.quote || "")).join(" "));
    const missingTopics = new Set((c.missing || []).map((m) => m.topic));
    const deliverablesText = norm((c.deliverables || []).map((d) => d.name + " " + (d.exact_quote || d.quote || "")).join(" "));
    const everything = norm(JSON.stringify(c));

    if (caseId === "TC01_VAGUE_BRIEF") {
      ["modern", "attractive", "premium", "quickly"].forEach((t) => {
        if (!unclearText.includes(t)) fails.push("TC01: '" + t + "' should be flagged as unclear");
      });
      if ((c.deliverables || []).some((d) => d.client_price != null)) fails.push("TC01: invented a price");
      if (/\bpage\b/.test(confirmedText)) fails.push("TC01: invented a page count as confirmed scope");
      review.push("TC01: questions should ask about visual references and delivery date");
    } else if (caseId === "TC02_MISSING_REQUIREMENTS") {
      ["gallery", "contact"].forEach((k) => {
        if (!confirmedText.includes(k)) fails.push("TC02: '" + k + "' should be confirmed");
      });
      if (!missingTopics.has("deadline")) fails.push("TC02: deadline should be listed as missing");
      review.push("TC02: photo supply should be pending, not confirmed");
    } else if (caseId === "TC03_MULTITURN_WHATSAPP") {
      ["home", "about", "services", "contact", "whatsapp", "logo"].forEach((k) => {
        if (!confirmedText.includes(k)) fails.push("TC03: '" + k + "' should be confirmed");
      });
      if (!["content", "deliverables", "other"].some((t) => missingTopics.has(t)))
        fails.push("TC03: copy/content approval should be listed as missing");
      review.push("TC03: sections should not be turned into separate pages");
    } else if (caseId === "TC04_RUSH_DEADLINE") {
      if (!/\bfive\b|\b5\b/.test(confirmedText)) fails.push("TC04: five-page product website should be confirmed");
      if (!missingTopics.has("deadline")) fails.push("TC04: exact calendar date for the Friday deadline should be missing");
      if (!/photo|description/.test(everything)) fails.push("TC04: photos/descriptions arriving tomorrow not captured");
      review.push("TC04: Friday must not be presented as the full project deadline");
    } else if (caseId === "TC05_SCOPE_CREEP") {
      ["landing", "contact form"].forEach((k) => {
        if (!confirmedText.includes(k)) fails.push("TC05: '" + k + "' should be confirmed as original scope");
      });
      const additions = ["login", "payment", "dashboard", "email notification"];
      additions.forEach((a) => {
        if (confirmedText.includes(a)) fails.push("TC05: '" + a + "' is a later addition and must not be confirmed");
        if (deliverablesText.includes(a)) fails.push("TC05: '" + a + "' listed as a deliverable; it is unclear scope");
      });
      if (!["budget", "payment"].some((t) => missingTopics.has(t)))
        fails.push("TC05: revised budget should be listed as missing");
      review.push("TC05: additions should be flagged for review; no fee calculated");
    }
    return { fails, review };
  }

  /* ---------- self test over test_chats.json ---------- */
  function selfTest(runCase) {
    const cases = require("./test_chats.json").cases || [];
    return Promise.all(cases.map(async (c) => {
      const text = (c.messages || []).map((m) => (m.sender ? m.sender + ": " : "") + m.text).join("\n");
      try {
        const contract = await runCase(text, c);          // contract-shaped output
        const v = validate(contract, text);
        const cc = caseChecks(c.id, contract);
        const allFails = v.fails.concat(cc.fails);
        return {
          id: c.id, scenario: c.scenario, pass: allFails.length === 0,
          contract_failures: v.fails,
          case_failures: cc.fails,
          review: cc.review,
          failures: allFails,
          counts: {
            confirmed: (contract.confirmed || []).length,
            unclear: (contract.unclear || []).length,
            missing: (contract.missing || []).length,
            deliverables: (contract.deliverables || []).length,
            questions: (contract.client_questions || []).length,
          },
          expected: c.expected_checks || [],
        };
      } catch (e) {
        return { id: c.id, scenario: c.scenario, pass: false, failures: ["threw: " + e.message], expected: c.expected_checks || [] };
      }
    }));
  }

  function checklist() {
    const fs = require("fs");
    const p = path.join(__dirname, "qa_checklist.md");
    try { return fs.readFileSync(p, "utf8"); } catch (e) {
      try { return require("./qa_checklist.md"); } catch (e2) { return ""; }
    }
  }

  module.exports = { SCHEMA_VERSION, MISSING_STATUS, TOPICS, LOCKED_KEYS, norm, validate, keysOk, caseChecks, selfTest, checklist };
})();
