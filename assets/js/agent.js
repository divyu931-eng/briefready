/* ============================================================
   BRIEFREADY — agent.js (client)
   Reply engine + language detection live on the server.
   ============================================================ */
(function () {
  "use strict";
  const BR = window.BR;
  if (!BR) return;

  const S = { tts: false, lang: "auto", mode: "scope", rec: null, listening: false };

  const PROMPTS = [
    "Client says “make it modern” — what do I ask?",
    "How should I price a 6-page bakery site?",
    "Write a warm reply to a vague WhatsApp brief",
    "मेरा क्लाइंट जल्दी चाहता है, क्या करूँ?",
    "¿Cómo pido más presupuesto?",
    "Is my deadline realistic this week?",
  ];

  BR.initAgent = async function () {
    const body = BR.$("#chatBody");
    if (!body) return;
    if (!BR.user) { location.replace("auth.html?next=agent.html"); return; }

    BR.$("#prompts").innerHTML = PROMPTS.map((p) => '<button class="prompt">' + BR.esc(p) + "</button>").join("");
    BR.$$(".prompt").forEach((b) => b.addEventListener("click", () => {
      BR.$("#chatInput").value = b.textContent;
      BR.$("#chatInput").dispatchEvent(new Event("input"));
      send();
    }));

    /* deep link from the dashboard report: agent.html?ask=... */
    const ask = new URLSearchParams(location.search).get("ask");
    if (ask) {
      const box = BR.$("#chatInput");
      if (box) { box.value = ask; box.dispatchEvent(new Event("input")); }
      setTimeout(send, 420);
    }

    /* modes */
    BR.$$(".mode").forEach((m) => m.addEventListener("click", () => {
      BR.$$(".mode").forEach((x) => x.classList.remove("on"));
      m.classList.add("on");
      S.mode = m.dataset.mode;
      BR.toast("Agent mode · " + m.textContent.trim(), "spark");
    }));

    /* tts */
    const tt = BR.$("#ttsToggle");
    tt.addEventListener("click", () => {
      S.tts = !S.tts;
      tt.classList.toggle("on", S.tts);
      tt.setAttribute("aria-pressed", S.tts);
      BR.toast(S.tts ? "Voice replies on" : "Voice replies off", S.tts ? "mic" : "pause");
      if (!S.tts && window.speechSynthesis) window.speechSynthesis.cancel();
    });

    BR.$("#langSel").addEventListener("change", (e) => {
      S.lang = e.target.value;
      BR.$("#langHint").textContent = e.target.selectedOptions[0].textContent;
    });

    BR.$("#sendBtn").addEventListener("click", send);
    const inp = BR.$("#chatInput");
    inp.addEventListener("input", () => {
      inp.style.height = "auto";
      inp.style.height = Math.min(120, inp.scrollHeight) + "px";
      BR.$("#langHint").textContent = inp.value.trim() ? detectLabel(inp.value) : "auto-detect";
    });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
    });
    BR.$("#clearChat").addEventListener("click", async () => {
      try { await BR.api.post("/agent/clear"); } catch (e) {}
      BR.$("#chatBody").innerHTML = "";
      addAgent(["Cleared. What's next?"], "English");
    });
    BR.$("#attachScope").addEventListener("click", () => {
      inp.value = "My client wrote: “Need a small modern website, maybe 5–10 pages, ASAP, budget flexible.” What's unclear?";
      inp.dispatchEvent(new Event("input"));
      inp.focus();
    });

    /* speech in */
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const mic = BR.$("#micBtn");

    /* ?voice=1 — arriving from the speaker on the landing page: start listening
       straight away and answer out loud, like a real Alexa. */
    const wantsVoice = new URLSearchParams(location.search).get("voice") === "1";
    if (wantsVoice) {
      const tt0 = BR.$("#ttsToggle");
      if (tt0 && !tt0.classList.contains("on")) { S.tts = true; tt0.classList.add("on"); tt0.setAttribute("aria-pressed", "true"); }
      setTimeout(() => { if (!S.listening) mic.click(); }, 700);
    }
    if (!SR) {
      mic.addEventListener("click", () => {
        BR.toast("Voice input needs Chrome or Edge — typed works everywhere", "mic");
        inp.value = "मेरे क्लाइंट को जल्दी वेबसाइट चाहिए, क्या करूँ?";
        inp.dispatchEvent(new Event("input"));
        inp.focus();
      });
    } else {
      mic.addEventListener("click", () => {
        if (S.listening) { S.rec && S.rec.stop(); return; }
        const rec = new SR();
        S.rec = rec;
        rec.lang = S.lang === "auto" ? "en-IN" : S.lang === "hinglish" ? "hi-IN" : S.lang;
        rec.interimResults = true;
        rec.onstart = () => { S.listening = true; mic.classList.add("live"); BR.$("#statusLine").textContent = "Listening… speak now"; };
        rec.onresult = (e) => {
          let txt = "";
          for (let i = e.resultIndex; i < e.results.length; i++) txt += e.results[i][0].transcript;
          inp.value = txt;
          inp.dispatchEvent(new Event("input"));
        };
        rec.onerror = () => { S.listening = false; mic.classList.remove("live"); BR.$("#statusLine").textContent = "Mic blocked — typed input still works"; };
        rec.onend = () => {
          S.listening = false; mic.classList.remove("live");
          BR.$("#statusLine").textContent = "Ask about scope, pricing, or paste a client message";
          if (inp.value.trim()) send();
        };
        try { rec.start(); } catch (e) { mic.classList.remove("live"); }
      });
    }

    /* history from the server */
    try {
      const out = await BR.api.get("/agent/history");
      (out.messages || []).forEach((m) => {
        if (m.role === "user") addUser(m.body);
        else addAgent(String(m.body).split("\n"), m.lang || "English");
      });
    } catch (e) {
      addAgent(["I can't reach the server right now. Start it with `node server/index.js` and refresh."], "English");
    }
  };

  function detectLabel(t) {
    if (/[\u0900-\u097F]/.test(t)) return "Hindi detected";
    if (/[\u0600-\u06FF]/.test(t)) return "Arabic detected";
    if (/[\u3040-\u30FF]/.test(t)) return "Japanese detected";
    if (/[¿¡]/.test(t) || /\b(hola|precio|necesito|presupuesto)\b/i.test(t)) return "Spanish detected";
    if (/\b(hai|karna|jaldi|chahiye|kitna)\b/i.test(t)) return "Hinglish detected";
    if (/\b(bonjour|combien|devis)\b/i.test(t)) return "French detected";
    return "English detected";
  }

  function addUser(text) {
    const el = document.createElement("div");
    el.className = "msg user";
    el.innerHTML = '<div class="bubble">' + BR.esc(text) + "</div>" +
      '<span class="msg-meta">you · ' + new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + "</span>";
    BR.$("#chatBody").appendChild(el);
    scroll();
  }

  function addAgent(lines, langName, mode) {
    const el = document.createElement("div");
    el.className = "msg agent";
    el.innerHTML = '<div class="bubble typing"><span></span><span></span><span></span></div>' +
      '<span class="msg-meta">assistant · ' + BR.esc(langName || "English") + (mode ? " · " + mode : "") + "</span>";
    BR.$("#chatBody").appendChild(el);
    scroll();
    const bubble = el.querySelector(".bubble");
    setTimeout(() => {
      bubble.classList.remove("typing");
      bubble.innerHTML = lines.map((l, i) => '<p style="animation-delay:' + i * 70 + 'ms">' + BR.esc(l) + "</p>").join("");
      scroll();
      if (S.tts) speak(lines.join(" "), langName);
    }, 480 + Math.random() * 320);
  }

  function scroll() {
    const b = BR.$("#chatBody");
    b.scrollTop = b.scrollHeight;
  }

  async function send() {
    const inp = BR.$("#chatInput");
    const text = inp.value.trim();
    if (!text) return;
    addUser(text);
    inp.value = "";
    inp.style.height = "auto";
    const btn = BR.$("#sendBtn");
    btn.disabled = true;
    try {
      const forced = ["en", "hi", "es", "ar", "fr", "ja"].includes(S.lang) ? S.lang : null;
      const out = await BR.api.post("/agent/message", { text, lang: forced });
      addAgent(out.reply.lines, out.reply.lang, out.reply.mode || S.mode);
      if (out.pipelineHint) {
        const h = out.pipelineHint;
        addAgent([
          "I also ran that through the scope gate:",
          "• Confirmed " + h.confirmed + " · Unclear " + h.unclear + " · Missing " + h.missing + " · risk " + h.risk + "%",
          h.topQuestion ? "Top question to send: “" + h.topQuestion.q + "”" : "",
          "Open Brief Studio to get the full brief and question list.",
        ].filter(Boolean), "English", "pipeline");
      }
    } catch (e) {
      addAgent(["That didn't go through: " + e.message], "English");
    } finally {
      btn.disabled = false;
    }
  }

  /* speech out */
  const VOICE = { English: "en-IN", Hinglish: "hi-IN", Hindi: "hi-IN", Spanish: "es-ES", Arabic: "ar-SA",
    French: "fr-FR", Japanese: "ja-JP", German: "de-DE", Portuguese: "pt-BR", Russian: "ru-RU", Chinese: "zh-CN" };

  function speak(text, langName) {
    if (!window.speechSynthesis) return BR.toast("Voice output isn't supported here", "mic");
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text).replace(/•/g, "").replace(/₹/g, " rupees "));
    u.lang = VOICE[langName] || "en-IN";
    u.rate = 1.02;
    const vs = window.speechSynthesis.getVoices();
    const match = vs.find((v) => v.lang === u.lang) || vs.find((v) => v.lang.slice(0, 2) === u.lang.slice(0, 2));
    if (match) u.voice = match;
    u.onstart = () => { const o = BR.$("#orb"); o && o.classList.add("speaking"); };
    u.onend = () => { const o = BR.$("#orb"); o && o.classList.remove("speaking"); };
    window.speechSynthesis.speak(u);
  }
  BR.agentSpeak = speak;
})();
