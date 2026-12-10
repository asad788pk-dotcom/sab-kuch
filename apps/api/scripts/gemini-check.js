#!/usr/bin/env node
/*
 * Checks the Gemini (AI) key in one short call and explains the answer in Roman Urdu.
 *   docker compose exec api node scripts/gemini-check.js      (local kit: AI-CHECK.bat)
 * Uses the same SDK and models as the prescription reader. Never prints the key itself.
 */
const { GoogleGenAI } = require('@google/genai');

const key = String(process.env.GEMINI_API_KEY || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
const models = [...new Set([process.env.GEMINI_MODEL || 'gemini-3.8-flash',
  ...String(process.env.GEMINI_FALLBACK_MODELS || 'gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite').split(',').map((m) => m.trim()).filter(Boolean)])];

function say(...l) { console.log(l.join('\n')); }

(async () => {
  if (!key) {
    say('', 'NAHI: .env mein GEMINI_API_KEY khali hai.', 'Notepad mein .env kholein, GEMINI_API_KEY= ke baad key paste karein, save karein, phir START.bat chalayein.');
    process.exit(1);
  }
  const kind = key.startsWith('AQ.') ? 'nayi (AQ.)' : key.startsWith('AIza') ? 'purani (AIza)' : 'anjaan qisam ki';
  say('', `Key mili: ${kind}, lambai ${key.length} harf, akhri 4: ...${key.slice(-4)}`);
  const ai = new GoogleGenAI({ apiKey: key, httpOptions: { timeout: 30_000 } });
  let last = '';
  for (const model of models) {
    try {
      const r = await ai.models.generateContent({ model, contents: 'Reply with the single word OK.' });
      say(`HAAN: AI chal raha hai (model ${model}). Jawab: ${String(r.text || '').trim().slice(0, 20)}`, 'Ab nuskha photo bhejein, dawaiyan khud parhi jayengi.');
      process.exit(0);
    } catch (e) {
      last = String(e && e.message ? e.message : e);
      if (/\b401\b|UNAUTHENTICATED|API key not valid|ACCESS_TOKEN_TYPE_UNSUPPORTED/i.test(last)) break;
      say(`  model ${model}: ${last.slice(0, 120)}`);
    }
  }
  if (/\b401\b|UNAUTHENTICATED|API key not valid|ACCESS_TOKEN_TYPE_UNSUPPORTED/i.test(last)) {
    say('NAHI: Google ne key qabool nahi ki (401).',
      '1) .env mein key poori hai? Shuru ya akhir mein space ya " na ho.',
      '2) aistudio.google.com > Get API key > nayi key banayein, .env mein lagayein, START.bat chalayein.',
      '3) Phir bhi na chale to Google AI Studio mein billing/project check karein.');
  } else if (/\b(429|RESOURCE_EXHAUSTED)\b/i.test(last)) {
    say('KEY THEEK HAI, lekin aaj ki free hadd poori ho gayi (429). Kal dobara try karein.');
  } else if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|fetch failed|timed? ?out/i.test(last)) {
    say('NAHI: internet se Google tak nahi pohncha. Internet check karke dobara chalayein.');
  } else {
    say('NAHI: AI ne jawab nahi diya. Upar wali galti Claude ko bhej dein.', last.slice(0, 300));
  }
  process.exit(1);
})();
