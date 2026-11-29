const axios = require('axios');

const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

// ===================== .lahelu <kata kunci> =====================
const URL_KEYS = ['mediaUrl', 'media_url', 'media', 'url', 'image', 'video', 'thumbnail', 'src', 'link'];

function pickUrl(o, depth = 0) {
  if (!o || depth > 3) return null;
  if (typeof o === 'string') return /^https?:\/\//.test(o) ? o : null;
  if (Array.isArray(o)) { for (const v of o) { const u = pickUrl(v, depth + 1); if (u) return u; } return null; }
  if (typeof o === 'object') {
    for (const k of URL_KEYS) if (k in o) { const u = pickUrl(o[k], depth + 1); if (u) return u; }
  }
  return null;
}
function findList(d, depth = 0) {
  if (!d || depth > 3) return [];
  if (Array.isArray(d)) return d;
  if (typeof d === 'object') {
    for (const k of ['postInfos', 'data', 'result', 'results', 'posts', 'items']) {
      const r = findList(d[k], depth + 1);
      if (r.length) return r;
    }
  }
  return [];
}
function normLahelu(data, direct) {
  return findList(data).map((p) => {
    let url = pickUrl(p);
    if (!url && direct && typeof p.media === 'string') url = 'https://cache.lahelu.com/' + p.media;
    const user = p.userUsername || p.username || p.user?.username || p.user?.name || p.author || '';
    const title = p.title || p.caption || p.text || p.description || '';
    return url ? { url, title: String(title).slice(0, 150), user: String(user), video: /\.(mp4|webm|mov)(\?|$)/i.test(url) || p.mediaType === 1 } : null;
  }).filter(Boolean);
}

async function cmdLahelu(sock, msg, jid, text) {
  const q = (text || '').trim();
  if (!q) return sock.sendMessage(jid, { text: '😹 *.lahelu <kata kunci>*\nContoh: *.lahelu kucing*\nBot mencari meme di Lahelu dan mengirim 3 hasil teratas.' }, { quoted: msg });
  let items = [];
  const notes = [];
  try {
    const { data } = await axios.get('https://api.siputzx.my.id/api/s/lahelu', { params: { query: q }, timeout: 25000, headers: { 'User-Agent': UA } });
    items = normLahelu(data, false);
    if (!items.length) notes.push('Siputzx: 0 hasil');
  } catch (e) { notes.push('Siputzx: ' + (e.response?.status ? 'HTTP ' + e.response.status : e.message)); }
  if (!items.length) {
    try {
      const { data } = await axios.get('https://lahelu.com/api/post/get-search', { params: { query: q, page: 0 }, timeout: 25000, headers: { 'User-Agent': UA, Referer: 'https://lahelu.com/' } });
      items = normLahelu(data, true);
      if (!items.length) notes.push('Lahelu: 0 hasil');
    } catch (e) { notes.push('Lahelu: ' + (e.response?.status ? 'HTTP ' + e.response.status : e.message)); }
  }
  if (!items.length) return sock.sendMessage(jid, { text: `😕 Meme "${q}" tidak ketemu.\n` + notes.map((n) => '• ' + n).join('\n') }, { quoted: msg });

  let sent = 0;
  for (const it of items) {
    if (sent >= 3) break;
    try {
      const r = await axios.get(it.url, { responseType: 'arraybuffer', timeout: 40000, maxContentLength: 40 * 1024 * 1024, headers: { 'User-Agent': UA, Referer: 'https://lahelu.com/' } });
      const caption = `😹 ${it.title || q}${it.user ? '\n👤 ' + it.user : ''}`;
      const buf = Buffer.from(r.data);
      if (it.video) await sock.sendMessage(jid, { video: buf, caption }, { quoted: msg });
      else await sock.sendMessage(jid, { image: buf, caption }, { quoted: msg });
      sent++;
    } catch (e) { console.error('[lahelu] gagal unduh satu meme:', e.message); }
  }
  if (!sent) await sock.sendMessage(jid, { text: '❌ Meme ketemu tapi gagal diunduh. Coba kata kunci lain.' }, { quoted: msg });
}

// ===================== .lirik <judul / penyanyi / potongan lirik> =====================
const lastLyrics = new Map(); // jid -> hasil pencarian terakhir

async function searchLyrics(q) {
  const out = [];
  try {
    const { data } = await axios.get('https://lrclib.net/api/search', { params: { q }, timeout: 20000, headers: { 'User-Agent': 'WaBot (lyrics search)' } });
    for (const r of Array.isArray(data) ? data : []) {
      if (out.length >= 8) break;
      out.push({ title: r.trackName || r.name, artist: r.artistName, url: `https://lrclib.net/api/get/${r.id}`, lyrics: r.plainLyrics || '' });
    }
  } catch (e) { console.error('[lirik] lrclib:', e.message); }
  if (out.length < 5) {
    try {
      const { data } = await axios.get('https://api.lyrics.ovh/suggest/' + encodeURIComponent(q), { timeout: 20000 });
      for (const r of data?.data || []) {
        if (out.length >= 8) break;
        if (out.some((o) => o.title === r.title && o.artist === r.artist?.name)) continue;
        out.push({ title: r.title, artist: r.artist?.name, url: r.link, lyrics: '', ovh: true });
      }
    } catch (e) { console.error('[lirik] lyrics.ovh:', e.message); }
  }
  return out;
}

async function cmdLirik(sock, msg, jid, text) {
  const q = (text || '').trim();
  if (!q) return sock.sendMessage(jid, { text: '🎵 *.lirik <judul / penyanyi / potongan lirik>*\nContoh: *.lirik hati hati di jalan*\nSetelah muncul daftar, ketik *.lirik 1* untuk membaca lirik lengkap hasil nomor 1.' }, { quoted: msg });

  if (/^\d{1,2}$/.test(q)) {
    const list = lastLyrics.get(jid);
    const it = list?.[Number(q) - 1];
    if (!it) return sock.sendMessage(jid, { text: 'Nomor itu tidak ada. Cari dulu pakai *.lirik <judul>*.' }, { quoted: msg });
    let lyr = it.lyrics;
    if (!lyr && it.artist && it.title) {
      try { lyr = (await axios.get(`https://api.lyrics.ovh/v1/${encodeURIComponent(it.artist)}/${encodeURIComponent(it.title)}`, { timeout: 20000 })).data?.lyrics || ''; } catch (e) { /* kosong */ }
    }
    if (!lyr) return sock.sendMessage(jid, { text: `😕 Lirik "${it.title}" belum tersedia di sumber ini.\n🔗 ${it.url}` }, { quoted: msg });
    const body = lyr.length > 3500 ? lyr.slice(0, 3500) + '\n…(dipotong)' : lyr;
    return sock.sendMessage(jid, { text: `🎶 *${it.title}* — ${it.artist}\n\n${body}` }, { quoted: msg });
  }

  const list = await searchLyrics(q);
  if (!list.length) return sock.sendMessage(jid, { text: `😕 Tidak ada hasil untuk "${q}".` }, { quoted: msg });
  lastLyrics.set(jid, list);
  if (lastLyrics.size > 200) lastLyrics.delete(lastLyrics.keys().next().value);
  const rows = list.map((r, i) => `${i + 1}. *${r.title}* — ${r.artist}\n    🔗 ${r.url}`).join('\n');
  await sock.sendMessage(jid, { text: `🎵 Hasil pencarian: *${q}*\n\n${rows}\n\n_Ketik *.lirik 1* (nomor pilihanmu) untuk membaca liriknya._` }, { quoted: msg });
}

// ===================== AM Premium: .amsend & .amverif =====================
// Endpoint layanan diisi lewat variabel Railway (lihat .env.example):
//   AMPREM_BASE, AMPREM_SEND_PATH, AMPREM_VERIF_PATH, AMPREM_KEY, AMPREM_KEY_PARAM, AMPREM_METHOD, AMPREM_EMAIL_PARAM, AMPREM_CODE_PARAM
const AM = () => ({
  base: (process.env.AMPREM_BASE || '').replace(/\/$/, ''),
  sendPath: process.env.AMPREM_SEND_PATH || '/send',
  verifPath: process.env.AMPREM_VERIF_PATH || '/verif',
  key: process.env.AMPREM_KEY || '',
  keyParam: process.env.AMPREM_KEY_PARAM || 'apikey',
  method: (process.env.AMPREM_METHOD || 'GET').toUpperCase(),
  emailParam: process.env.AMPREM_EMAIL_PARAM || 'email',
  codeParam: process.env.AMPREM_CODE_PARAM || 'code',
});
const lastEmail = new Map(); // pengirim -> email terakhir
const rate = new Map();
function tooMany(k, max, ms) {
  const now = Date.now();
  const a = (rate.get(k) || []).filter((t) => now - t < ms);
  a.push(now); rate.set(k, a);
  return a.length > max;
}

async function callAm(path, params) {
  const c = AM();
  if (!c.base) throw new Error('NOT_CONFIGURED');
  const p = { ...params };
  if (c.key) p[c.keyParam] = c.key;
  const url = c.base + path;
  const r = c.method === 'POST'
    ? await axios.post(url, p, { timeout: 45000, validateStatus: () => true, headers: { 'User-Agent': UA } })
    : await axios.get(url, { params: p, timeout: 45000, validateStatus: () => true, headers: { 'User-Agent': UA } });
  const d = r.data;
  const msg = typeof d === 'string' ? d : d?.message || d?.msg || d?.result || d?.error || JSON.stringify(d);
  const ok = r.status < 400 && !(d && (d.status === false || d.success === false || d.error));
  return { ok, status: r.status, text: String(typeof msg === 'object' ? JSON.stringify(msg) : msg).slice(0, 400) };
}

const AM_HELP_CONFIG = '⚙️ Fitur AM Premium belum disetel. Pemilik bot perlu mengisi *AMPREM_BASE* (alamat API layanan) di Variables Railway.';

async function cmdAmSend(sock, msg, jid, senderJid, text) {
  const email = (text || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return sock.sendMessage(jid, { text: '📧 *.amsend <email>*\nContoh: *.amsend nama@gmail.com*\nMengirim permintaan verifikasi/aktivasi Amazon Prime ke email itu. Setelah email masuk, ketik *.amverif <link atau kode>*.\n\n_Pakai hanya untuk email milikmu atau yang pemiliknya sudah setuju._' }, { quoted: msg });
  }
  if (tooMany('send:' + senderJid, 3, 60 * 60 * 1000)) return sock.sendMessage(jid, { text: '⏳ Maksimal 3 permintaan per jam. Coba lagi nanti.' }, { quoted: msg });
  try {
    const c = AM();
    const r = await callAm(c.sendPath, { [c.emailParam]: email });
    if (r.ok) lastEmail.set(senderJid, email);
    await sock.sendMessage(jid, { text: r.ok ? `✅ Permintaan terkirim ke *${email}*\n${r.text}\n\nCek email (juga folder spam), lalu ketik *.amverif <link atau kode>*.` : `❌ Permintaan gagal (HTTP ${r.status}).\n${r.text}` }, { quoted: msg });
  } catch (e) {
    await sock.sendMessage(jid, { text: e.message === 'NOT_CONFIGURED' ? AM_HELP_CONFIG : '❌ Gagal menghubungi layanan: ' + e.message }, { quoted: msg });
  }
}

async function cmdAmVerif(sock, msg, jid, senderJid, text) {
  const v = (text || '').trim();
  if (!v) {
    return sock.sendMessage(jid, { text: '🔑 *.amverif <link atau kode>*\nContoh: *.amverif 123456* atau *.amverif https://...*\nPakai link/kode konfirmasi yang masuk ke email setelah *.amsend*.' }, { quoted: msg });
  }
  if (tooMany('verif:' + senderJid, 6, 60 * 60 * 1000)) return sock.sendMessage(jid, { text: '⏳ Terlalu banyak percobaan verifikasi. Coba lagi nanti.' }, { quoted: msg });
  try {
    const c = AM();
    const params = { [c.codeParam]: v };
    const em = lastEmail.get(senderJid);
    if (em) params[c.emailParam] = em;
    const r = await callAm(c.verifPath, params);
    await sock.sendMessage(jid, { text: r.ok ? `✅ Verifikasi berhasil.\n${r.text}` : `❌ Verifikasi gagal (HTTP ${r.status}).\n${r.text}` }, { quoted: msg });
  } catch (e) {
    await sock.sendMessage(jid, { text: e.message === 'NOT_CONFIGURED' ? AM_HELP_CONFIG : '❌ Gagal menghubungi layanan: ' + e.message }, { quoted: msg });
  }
}

module.exports = { cmdLahelu, cmdLirik, cmdAmSend, cmdAmVerif };
  
