const axios = require('axios');
const { getGroupSettings, setGroupSetting } = require('../lib/store');
const { react } = require('../lib/react');

// API AI (Nexa, gratis tanpa key): GET /ai/deepsek?text=...  ->  { status, result }
const AI_URL = process.env.NEXA_AI_URL || 'https://api.nexadev.my.id/ai/deepsek';

const PERSONA =
  'Kamu asisten AI di bot WhatsApp Indonesia. Ngobrol santai kayak teman deket, bahasa Indonesia gaul, ' +
  'jawab secukupnya (jangan kepanjangan kecuali diminta). Kalau ditanya pelajaran, jelasin kayak guru privat yang sabar ' +
  'pakai analogi gampang. Kalau orang curhat, tanggepin dengan empati. Kalau nggak tau, jujur bilang nggak tau.';

const MAX_TURNS = 6; // jumlah pesan terakhir yang diinget per orang
const history = new Map(); // `${jid}|${sender}` -> [{role:'user'|'ai', text}]
const chains = new Map(); // `${jid}` -> promise (biar pesan diproses berurutan, nggak ada yang kelewat)
const ownReplies = new Map(); // `${jid}|${text}` -> expiry (cegah bot jawab balasannya sendiri)

function rememberOwn(jid, text) {
  const now = Date.now();
  ownReplies.set(`${jid}|${text}`, now + 120000);
  for (const [k, exp] of ownReplies) if (exp < now) ownReplies.delete(k);
}
function isOwnReply(jid, text) {
  return ownReplies.has(`${jid}|${text}`);
}

function buildPrompt(hist, userText) {
  let ctx = '';
  for (const h of hist.slice(-MAX_TURNS)) ctx += `${h.role === 'user' ? 'User' : 'AI'}: ${h.text.slice(0, 400)}\n`;
  let prompt = `${PERSONA}\n\n${ctx ? 'Obrolan sebelumnya:\n' + ctx + '\n' : ''}Pesan baru dari User: ${userText.slice(0, 800)}\n\nBalas sebagai AI (langsung jawabannya saja):`;
  if (prompt.length > 3500) prompt = `${PERSONA}\n\nPesan dari User: ${userText.slice(0, 800)}\n\nBalas sebagai AI (langsung jawabannya saja):`;
  return prompt;
}

// ---- RunComputer (OpenAI-compatible): set RUNCOMPUTER_API_KEY di Railway ----
const RC_BASE = (process.env.RUNCOMPUTER_BASE || 'https://api.runcomputer.cloud/v1').replace(/\/$/, '');
const RC_KEY = process.env.RUNCOMPUTER_API_KEY || process.env.RUNCOMPUTER_KEY || '';
let rcModel = process.env.RUNCOMPUTER_MODEL || '';
let rcBadUntil = 0;

async function rcPickModel() {
  if (rcModel) return rcModel;
  const { data } = await axios.get(RC_BASE + '/models', { headers: RC_KEY ? { Authorization: 'Bearer ' + RC_KEY } : {}, timeout: 10000 });
  const list = data?.data || data?.models || [];
  const first = list[0]?.id || list[0]?.name || list[0];
  if (!first) throw new Error('daftar model kosong');
  rcModel = String(first);
  console.log('[chatai] model RunComputer dipakai:', rcModel);
  return rcModel;
}

async function askRunComputer(hist, userText) {
  const model = await rcPickModel();
  const messages = [{ role: 'system', content: PERSONA }];
  for (const h of hist.slice(-MAX_TURNS)) messages.push({ role: h.role === 'user' ? 'user' : 'assistant', content: h.text.slice(0, 600) });
  messages.push({ role: 'user', content: userText.slice(0, 1500) });
  const { data } = await axios.post(RC_BASE + '/chat/completions', { model, messages, temperature: 0.7, max_tokens: 700 }, {
    headers: { 'Content-Type': 'application/json', ...(RC_KEY ? { Authorization: 'Bearer ' + RC_KEY } : {}) },
    timeout: 30000,
  });
  const out = data?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.text;
  if (!out || !String(out).trim()) throw new Error('respons kosong');
  return String(out).trim();
}

async function askNexa(hist, userText) {
  const prompt = buildPrompt(hist, userText);
  const { data } = await axios.get(AI_URL, { params: { text: prompt }, timeout: 45000, maxRedirects: 5 });
  const out = typeof data === 'string' ? data : data?.result ?? data?.data ?? data?.message ?? data?.answer;
  if (data?.status === false) throw new Error('API status false');
  if (!out || !String(out).trim()) throw new Error('respons kosong');
  return String(out).trim();
}

async function askAI(key, userText) {
  const hist = history.get(key) || [];
  history.set(key, hist);
  let reply = null;
  let lastErr;

  if (RC_KEY && Date.now() > rcBadUntil) {
    for (let i = 0; i < 2 && !reply; i++) {
      try { reply = await askRunComputer(hist, userText); }
      catch (e) {
        lastErr = e;
        const st = e.response?.status;
        console.error(`[chatai] RunComputer percobaan ${i + 1} gagal:`, st || '', e.response?.data?.error?.message || e.message);
        if (st === 401 || st === 403) { rcBadUntil = Date.now() + 5 * 60 * 1000; break; } // key salah: jangan diulang terus
        if (st === 404) rcModel = process.env.RUNCOMPUTER_MODEL || ''; // model berubah: pilih ulang
        await new Promise((r) => setTimeout(r, 600));
      }
    }
  } else if (!RC_KEY) {
    console.warn('[chatai] RUNCOMPUTER_API_KEY belum diisi, pakai API Nexa');
  }

  for (let i = 0; i < 3 && !reply; i++) {
    try { reply = await askNexa(hist, userText); }
    catch (e) {
      lastErr = e;
      console.error(`[chatai] Nexa percobaan ${i + 1} gagal:`, e.response?.status || '', e.message);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  if (!reply) throw lastErr || new Error('AI gagal');
  hist.push({ role: 'user', text: userText }, { role: 'ai', text: reply });
  while (hist.length > MAX_TURNS) hist.shift();
  return reply;
}

// .ai <pertanyaan> — tanya langsung tanpa menyalakan mode chatai
async function cmdAsk(sock, msg, jid, senderJid, text) {
  const q = (text || '').trim();
  if (!q) return sock.sendMessage(jid, { text: '🤖 Contoh: *.ai jelaskan apa itu fotosintesis*' }, { quoted: msg });
  await react(sock, msg, '⏳');
  try {
    sock.sendPresenceUpdate('composing', jid).catch(() => {});
    const reply = await askAI(`${jid}|${senderJid}`, q);
    await sendReply(sock, jid, msg, reply);
    await react(sock, msg, '🤖');
  } catch (e) {
    console.error('[ai] gagal total:', e.message);
    await react(sock, msg, '❌');
    await sendReply(sock, jid, msg, '❌ AI-nya lagi nggak bisa jawab, coba lagi sebentar ya.');
  }
}

// antrean per chat: pesan masuk diproses satu-satu, nggak ada yang dibuang
function enqueue(jid, fn) {
  const prev = chains.get(jid) || Promise.resolve();
  const next = prev.then(fn, fn);
  chains.set(jid, next.catch(() => {}));
  return next;
}

async function sendReply(sock, jid, msg, text) {
  rememberOwn(jid, text);
  return sock.sendMessage(jid, { text }, { quoted: msg });
}

// .chatai on|off
async function cmdChatAi(sock, msg, jid, senderJid, text) {
  const mode = (text || '').trim().toLowerCase();
  const isGroup = jid.endsWith('@g.us');
  if (!['on', 'off'].includes(mode)) {
    const now = getGroupSettings(jid).chatai ? 'ON ✅' : 'OFF ❌';
    return sock.sendMessage(jid, { text: `🤖 Chat AI di sini sekarang: *${now}*\n\n*.chatai on* → AI jawab semua pesan\n*.chatai off* → AI berhenti` }, { quoted: msg });
  }
  if (isGroup) {
    const { isSenderAdmin } = require('./group');
    const ok = msg.key.fromMe || (await isSenderAdmin(sock, jid, senderJid).catch(() => false));
    if (!ok) return sock.sendMessage(jid, { text: '❌ Cuma admin grup yang boleh nyalain/matiin Chat AI.' }, { quoted: msg });
  }
  setGroupSetting(jid, 'chatai', mode === 'on');
  if (mode === 'off') for (const k of history.keys()) if (k.startsWith(jid + '|')) history.delete(k);
  const t =
    mode === 'on'
      ? '✅ Chat AI *AKTIF*. Semua pesan biasa di chat ini bakal dijawab AI.\nReaksi di pesanmu: ⏳ = lagi mikir, 🤖 = udah dijawab, ❌ = gagal.\nKetik *.chatai off* buat berhenti.'
      : '🛑 Chat AI *dimatikan*. Bot balik normal (cuma jawab perintah).';
  return sendReply(sock, jid, msg, t);
}

// Dipanggil untuk pesan non-perintah. Return true kalau pesan ini ditangani AI.
async function handleChatAi(sock, msg, jid, senderJid, text) {
  if (!text || text.length < 2) return false;
  if (!getGroupSettings(jid).chatai) return false;
  if (isOwnReply(jid, text)) return false;
  const key = `${jid}|${senderJid}`;
  await react(sock, msg, '⏳');
  enqueue(jid, async () => {
    try {
      sock.sendPresenceUpdate('composing', jid).catch(() => {});
      const reply = await askAI(key, text);
      await sendReply(sock, jid, msg, reply);
      await react(sock, msg, '🤖');
    } catch (e) {
      console.error('[chatai] gagal total:', e.message);
      await react(sock, msg, '❌');
      await sendReply(sock, jid, msg, '❌ AI-nya lagi nggak bisa jawab, coba kirim ulang bentar lagi ya.');
    }
  });
  return true;
}

module.exports = { cmdChatAi, cmdAsk, handleChatAi, isOwnReply };

