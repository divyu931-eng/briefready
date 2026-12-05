/* ============================================================
   BRIEFREADY — agent.js (server) — bilingual reply engine
   ============================================================ */
"use strict";

const A = {};
  /* ---------- language detection ---------- */
  const SCRIPTS = [
    { re: /[\u0900-\u097F]/, name: "Hindi", code: "hi-IN", say: "I can answer in Hindi — बोलिए, क्या जानना है?" },
    { re: /[\u0600-\u06FF]/, name: "Arabic", code: "ar-SA", say: "يمكنني الإجابة بالعربية." },
    { re: /[\u3040-\u30FF]/, name: "Japanese", code: "ja-JP", say: "日本語でお答えできます。" },
    { re: /[\u4E00-\u9FFF]/, name: "Chinese", code: "zh-CN", say: "我可以用中文回答。" },
    { re: /[\u0400-\u04FF]/, name: "Russian", code: "ru-RU", say: "Могу ответить по-русски." },
    { re: /[\u0A00-\u0A7F]/, name: "Punjabi", code: "pa-IN", say: "ਮੈਂ ਪੰਜਾਬੀ ਵਿੱਚ ਜਵਾਬ ਦੇ ਸਕਦਾ ਹਾਂ।" },
    { re: /[\u0B80-\u0BFF]/, name: "Tamil", code: "ta-IN", say: "தமிழில் பதிலளிக்க முடியும்." },
  ];
  const ROMAN = [
    { re: /\b(hai|karna|nahi|kya|jaldi|bhi|kaise|kitna|chahiye|batao|paisa|kaam|samajh)\b/i, name: "Hinglish", code: "hi-IN" },
    { re: /[¿¡]|\b(hola|gracias|cuanto|cuánto|necesito|precio|trabajo|cliente|presupuesto|pido|más|también|quiero|puedo)\b/i, name: "Spanish", code: "es-ES" },
    { re: /\b(bonjour|merci|combien|besoin|travail|devis|client|prix)\b/i, name: "French", code: "fr-FR" },
    { re: /\b(olá|obrigado|quanto|preciso|trabalho)\b/i, name: "Portuguese", code: "pt-BR" },
    { re: /\b(hallo|danke|wie viel|brauche|arbeit)\b/i, name: "German", code: "de-DE" },
  ];

  function detect(text) {
    for (const s of SCRIPTS) if (s.re.test(text)) return { name: s.name, code: s.code };
    for (const r of ROMAN) if (r.re.test(text)) return { name: r.name, code: r.code };
    return { name: "English", code: "en-IN" };
  }

  /* ---------- knowledge ---------- */
  const KB = [
    {
      k: /(scope|unclear|vague|modern|simple|asap|ambiguous|clear nahi|samajh nahi)/i,
      mode: "scope",
      hi: () => [
        "पहले शब्दों को काम से अलग करते हैं।",
        "• “modern” का मतलब — 2–3 रेफरेंस साइट और एक जो पसंद नहीं, माँगिए।",
        "• “simple” का मतलब — पेज पर क्या होगा, वो पूछिए। सादा दिखना छोटा काम नहीं होता।",
        "• “ASAP” का मतलब — एक तारीख पूछिए जिस दिन लाइव जाना है, और एक जिस दिन डिज़ाइन अप्रूव होगा।",
        "कहिए तो मैं ये तीन सवाल क्लाइंट की भाषा में लिख देता हूँ।",
      ],
      a: () => [
        "Let's separate the words from the work.",
        "• “modern” → ask for 2–3 reference sites plus one they dislike. That converts taste into a direction.",
        "• “simple” → ask what the page must contain, not how it should feel. Simple is a design outcome, not a small scope.",
        "• “ASAP” → ask for the single date they must hit, and the date they approve the design.",
        "Say the word and I'll draft those three questions in the client's own language.",
      ],
    },
    {
      k: /(price|quote|charge|rate|budget|paisa|kitna|cost|₹|fee)/i,
      mode: "price",
      hi: () => [
        "पेज काउंट तय होने से पहले रेट मत बताइए। ढाँचा ऐसा रखिए:",
        "• कोटेशन को डिज़ाइन, बिल्ड और कंटेंट में बाँटिए — क्लाइंट साफ़ दिखने पर कम काटता है।",
        "• रिवीज़न की संख्या लिखिए: 2 राउंड शामिल, उसके बाद घंटे का रेट।",
        "• “budget flexible” से कोट न करें। पहले उनकी रेंज पूछिए।",
        "₹1,200/घंटा पर 34 घंटे का साइट ₹40,800 है — उससे कम देना आपकी छूट है, उसे नाम दीजिए।",
      ],
      a: (q) => [
        "Price after the page count is pinned, not before. Here's a fast structure:",
        "• Split the quote into design, build and content — clients cut clearer when they can see the parts.",
        "• Put a number on revisions: 2 rounds included, then an hourly rate.",
        "• Never quote from the “flexible budget” line. Ask for their range first — it anchors them, not you.",
        "At ₹1,200/hr, a 34-hour site is ₹40,800 before tools. Anything under that is a discount you should name out loud.",
      ],
    },
    {
      k: /(deadline|time|days|when|urgent|jaldi|schedule|due|collision)/i,
      mode: "deadline",
      hi: () => [
        "इस हफ़्ते आपके बोर्ड पर तीन डेडलाइन हैं — दो सिर्फ़ दो दिन के फ़ासले पर हैं। वही असली रिस्क है।",
        "अगर क्लाइंट को जल्दी चाहिए, तो सीधा जवाब है: स्कोप छोटा कीजिए या रश फीस लीजिए।",
        "रात जागकर काम करना वो छूट है जो आपने कभी दी ही नहीं।",
        "कहिए तो “शुक्रवार तक ये-ये मिलेगा” वाला मैसेज लिख दूँ?",
      ],
      a: () => [
        "Your board has three live deadlines this week. Two of them land two days apart — that pair is the risk.",
        "If the client wants it faster, the honest answer is: shorten the scope or pay a rush fee. Working nights is a discount you didn't agree to.",
        "Want me to draft the “here's what ships by Friday” message?",
      ],
    },
    {
      k: /(client|reply|email|message|whatsapp|answer|jawab|bolna)/i,
      mode: "client",
      hi: () => [
        "ये रिप्लाई कॉपी करके भेज सकते हैं — नरम, साफ़, और सवाल वापस क्लाइंट के पास:",
        "“धन्यवाद! कोट और स्कोप तय करने से पहले तीन छोटी बातें: (1) लॉन्च के लिए कितने पेज चाहिए, (2) कौन सी साइट सबसे करीब लगती है, (3) किस तारीख को लाइव होना है। जवाब मिलते ही एक दिन में पक्का कोट भेज दूँगा।”",
      ],
      a: () => [
        "Here's a reply you can paste — warm, specific, and it puts the ambiguity back on the table:",
        "“Thanks for the details! Before I put a scope and price together, three quick things: (1) how many pages do you need for launch, (2) which reference site feels closest, and (3) the exact date you need it live. I'll send a fixed quote within a day of those answers.”",
        "That's 44 words and it protects your whole week.",
      ],
    },
    {
      k: /(translate|language|hindi|spanish|french|arabic|japanese|bilingual|hinglish)/i,
      mode: "translate",
      a: () => [
        "I read and reply in 40+ languages — Hinglish, Hindi, Spanish, Arabic, Japanese and more.",
        "Paste the client's message in any of them. I normalise it to English for the audit but I always quote the original wording so nothing gets lost in translation.",
        "मुझसे हिंदी में भी बात कर सकते हैं।",
      ],
    },
    {
      k: /(payment|advance|deposit|invoice|milestone|partial)/i,
      mode: "price",
      a: () => [
        "Minimum standard: 50% to block the calendar, 50% at written sign-off.",
        "If they push back, offer 40/40/20 across three milestones — but never start with 0% advance. Free time is the only kind of time that moves to the bottom of the pile.",
        "I can add a payment-terms line into the brief for you.",
      ],
    },
    {
      k: /(revision|round|draft|change|feedback)/i,
      mode: "scope",
      a: () => [
        "Two rounds, one consolidated feedback document per round. Anything after that is billed hourly.",
        "Say this in the brief itself, not just in chat — the brief is what survives after the excitement of the kickoff call.",
      ],
    },
    {
      k: /(xp|level|streak|badge|progress)/i,
      mode: "scope",
      a: () => [
        "You're 1,240 XP in — 200 to level 5. Each brief drafted is +120, each delivery +180.",
        "The streak badge unlocks at 7 days. Small thing, but it keeps the boring admin from piling up.",
      ],
    },
    {
      k: /(hello|hi|hey|namaste|hola|bonjour|help|start)/i,
      mode: "scope",
      a: () => [
        "Hey — I'm your brief assistant. Paste the client's message and I'll split it into confirmed, unclear and missing.",
        "Or ask me things like “is this deadline realistic?”, “how should I price 6 pages?”, or “write a reply to this”.",
      ],
    },
  ];

  const FALLBACK = [
    "Got it. Here's how I'd approach that:",
    "• First, pin the one decision that makes everything else cheaper — usually page count or the delivery date.",
    "• Then write down what is explicitly included, and what the client would need to ask for separately.",
    "• Anything the client hasn't confirmed, mark “To be confirmed” rather than guessing on their behalf.",
    "Want me to run this through the 6-stage pipeline and hand you the question list?",
  ];

  const FALLBACK_HI = [
    "समझ गया। मेरा सुझाव:",
    "• सबसे पहले वो एक फ़ैसला तय कीजिए जिससे बाकी सब सस्ता हो जाए — आमतौर पर पेज काउंट या डिलीवरी डेट।",
    "• फिर लिखिए कि क्या शामिल है और क्या अलग से माँगा जाएगा।",
    "• जो क्लाइंट ने कन्फर्म नहीं किया, उसे “To be confirmed” रखिए — अंदाज़ा मत लगाइए।",
    "कहिए तो पूरा 6-स्टेज पाइपलाइन चलाकर सवालों की लिस्ट दे दूँ?",
  ];

  const KB_HI = [
    { k: /(जल्दी|समय|डेडलाइन|कब|तारीख|deadline)/i, hi: () => [
      "इस हफ़्ते आपके बोर्ड पर तीन डेडलाइन हैं — दो सिर्फ़ दो दिन के फ़ासले पर हैं। वही असली रिस्क है।",
      "अगर क्लाइंट को जल्दी चाहिए, तो सीधा जवाब है: स्कोप छोटा कीजिए या रश फीस लीजिए।",
      "रात जागकर काम करना वो छूट है जो आपने कभी दी ही नहीं।",
      "कहिए तो “शुक्रवार तक ये-ये मिलेगा” वाला मैसेज लिख दूँ?",
    ] },
    { k: /(पैसा|कीमत|रेट|बजट|चार्ज|कितना|price|budget)/i, hi: () => [
      "पेज काउंट तय होने से पहले रेट मत बताइए। ढाँचा ऐसा रखिए:",
      "• कोटेशन को डिज़ाइन, बिल्ड और कंटेंट में बाँटिए।",
      "• रिवीज़न की संख्या लिखिए: 2 राउंड शामिल, उसके बाद घंटे का रेट।",
      "• “budget flexible” से कोट न करें — पहले उनकी रेंज पूछिए।",
    ] },
    { k: /(स्कोप|अस्पष्ट|समझ नहीं|modern|simple|साफ)/i, hi: () => [
      "पहले शब्दों को काम से अलग करते हैं।",
      "• “modern” → 2–3 रेफरेंस साइट और एक जो पसंद नहीं, माँगिए।",
      "• “simple” → पेज पर क्या होगा, वो पूछिए। सादा दिखना छोटा काम नहीं होता।",
      "• “ASAP” → एक तारीख पूछिए जिस दिन लाइव जाना है, और एक जिस दिन डिज़ाइन अप्रूव होगा।",
    ] },
    { k: /(क्लाइंट|जवाब|मैसेज|रिप्लाई|भेजना)/i, hi: () => [
      "ये रिप्लाई कॉपी करके भेज सकते हैं — नरम, साफ़, और सवाल वापस क्लाइंट के पास:",
      "“धन्यवाद! कोट और स्कोप तय करने से पहले तीन छोटी बातें: (1) लॉन्च के लिए कितने पेज चाहिए, (2) कौन सी साइट सबसे करीब लगती है, (3) किस तारीख को लाइव होना है।”",
    ] },
    { k: /(भाषा|अनुवाद|हिंदी|translate)/i, hi: () => [
      "मैं 40+ भाषाओं में पढ़ और जवाब दे सकता हूँ — हिंदी, हिंग्लिश, स्पेनिश, अरबी, जापानी।",
      "क्लाइंट का मैसेज जिस भाषा में हो, पेस्ट कर दीजिए। ऑडिट अंग्रेज़ी में होगा पर मूल शब्द वैसे ही रखे जाएँगे।",
    ] },
  ];

  function answerFor(text, langName) {
    const indian = langName === "Hindi" || langName === "Hinglish" || langName === "Punjabi" || langName === "Tamil";
    if (indian) {
      const hitHi = KB_HI.find((k) => k.k.test(text));
      if (hitHi) return { lines: hitHi.hi(), mode: null };
    }
    const hit = KB.find((k) => k.k.test(text));
    if (hit) return { lines: indian && hit.hi ? hit.hi() : hit.a(text), mode: hit.mode };
    return { lines: indian ? FALLBACK_HI : FALLBACK, mode: null };
  }


A.VOICE_LANG = {
  English: "en-IN", Hinglish: "hi-IN", Hindi: "hi-IN", Spanish: "es-ES", Arabic: "ar-SA",
  French: "fr-FR", Japanese: "ja-JP", German: "de-DE", Portuguese: "pt-BR", Russian: "ru-RU",
  Chinese: "zh-CN", Punjabi: "pa-IN", Tamil: "ta-IN",
};
A.voiceFor = (lang) => A.VOICE_LANG[lang] || "en-IN";
A.detect = detect;
A.answerFor = answerFor;
module.exports = A;
