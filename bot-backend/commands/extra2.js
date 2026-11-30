const axios = require('axios');
const premium = require('../lib/premium');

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
  if (!q) return sock.sendMessage(jid, { text: '😹 *.lahelu <kata kunci>*\nContoh: *.lahelu kucing*\nBot mencari meme di Lahelu dan mengirim 3 hasil acak.' }, { quoted: msg });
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

  // Acak + buang duplikat: API selalu mengembalikan urutan yang sama,
  // jadi tanpa acak `.lahelu kucing` selalu mengirim 3 foto yang sama.
  const seenUrl = new Set();
  const uniq = items.filter((it) => it.url && !seenUrl.has(it.url) && seenUrl.add(it.url));
  for (let i = uniq.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [uniq[i], uniq[j]] = [uniq[j], uniq[i]];
  }
  items = uniq;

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

// ===================== AM Premium: .amsend & .amverif (API Nexa) =====================
//   kirim : GET /am/send/?key=KEY&email=EMAIL
//   verif : GET /am/verif/?key=KEY&email=EMAIL&link=LINK_DARI_EMAIL
// Isi AMPREM_KEY (key dari dashboard Nexa) di Variables Railway. NEXA_KEY juga dibaca kalau AMPREM_KEY kosong.
const AM_BASE = () => (process.env.AMPREM_BASE || process.env.NEXA_BASE || 'https://api.nexadev.my.id').replace(/\/$/, '');
const AM_KEY = () => process.env.AMPREM_KEY || process.env.NEXA_KEY || '';
const AM_SEND_PATH = () => process.env.AMPREM_SEND_PATH || '/am/send/';
const AM_VERIF_PATH = () => process.env.AMPREM_VERIF_PATH || '/am/verif/';
const EMAIL_RE = /[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}/;

const lastEmail = new Map(); // pengirim -> email terakhir
const rate = new Map();
function tooMany(k, max, ms) {
  const now = Date.now();
  const a = (rate.get(k) || []).filter((t) => now - t < ms);
  a.push(now); rate.set(k, a);
  return a.length > max;
}

function readAm(r) {
  const d = r.data;
  const raw = typeof d === 'string' ? d : d?.message || d?.msg || d?.result || d?.error || JSON.stringify(d ?? '');
  const text = String(typeof raw === 'object' ? JSON.stringify(raw) : raw).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  const ok = r.status < 400 && !(d && typeof d === 'object' && (d.status === false || d.success === false || d.error));
  return { ok, status: r.status, text: text || '(kosong)' };
}

async function callAm(path, params) {
  const key = AM_KEY();
  if (!key) throw new Error('NO_KEY');
  const r = await axios.get(AM_BASE() + path, { params: { key, ...params }, timeout: 60000, validateStatus: () => true, headers: { 'User-Agent': UA } });
  return readAm(r);
}

// ===================== Gate Premium AM =====================
// .amsend & .amverif HANYA untuk yang sudah beli Premium (Paket Biasa
// Rp 2.000 / 30 hari). Owner bot & nomor bot sendiri selalu lolos.
// Kalau belum premium / sudah habis, bot menolak dengan jelas + cara beli.
function premiumWebUrl() {
  const base = (process.env.PREMIUM_WEB_URL || '').replace(/\/$/, '');
  if (base) return base;
  const front = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
  if (front) return front + '/premium.html';
  return 'premium.html (buka halaman Beli Premium di web bot)';
}

function premiumWallText(info) {
  const p = premium.PLAN;
  const lines = [
    '💎 *Fitur ini khusus Premium*',
    '',
    'Fitur AM (.amsend & .amverif) hanya bisa dipakai kalau kamu sudah beli Premium.',
    '',
    `📦 *${p.name} — ${premium.formatRupiah(p.price)} / ${p.days} hari*`,
    '• .amsend — kirim permintaan aktivasi AM ke email',
    '• .amverif — verifikasi pakai link dari email',
    '',
    '🛒 *Cara beli:*',
    `1. Buka: ${premiumWebUrl()}`,
    '2. Isi nama, nomor WhatsApp, email, dan metode bayar (QRIS / DANA / GoPay)',
    '3. Bayar Rp 2.000, lalu tekan "Saya Sudah Bayar" — Premium langsung aktif',
    '',
    'Atau ketik *.belipremium* untuk info lengkap, dan *.cekpremium* untuk cek statusmu.',
  ];
  if (info && info.expired) {
    lines.splice(4, 0, `⏰ Premium kamu sudah habis pada ${premium.formatTanggal(info.expiresAt)}. Beli lagi untuk perpanjang.`, '');
  }
  return lines.join('\n');
}

async function requirePremium(sock, msg, jid, senderJid) {
  if (premium.isOwnerNumber(sock, senderJid)) return true;
  const info = premium.getPremiumInfo(senderJid);
  if (info && info.active) return true;
  await sock.sendMessage(jid, { text: premiumWallText(info) }, { quoted: msg });
  return false;
}

// .belipremium — info harga & cara beli Premium
async function cmdBeliPremium(sock, msg, jid, senderJid) {
  const p = premium.PLAN;
  const info = premium.getPremiumInfo(senderJid);
  const status = info && info.active
    ? `✅ Kamu sudah Premium sampai ${premium.formatTanggal(info.expiresAt)} (sisa ${info.daysLeft} hari).`
    : info && info.expired
      ? `⏰ Premium kamu habis pada ${premium.formatTanggal(info.expiresAt)}. Beli lagi untuk perpanjang.`
      : 'Kamu belum Premium.';
  await sock.sendMessage(jid, {
    text: [
      '💎 *Beli Premium AM*',
      '',
      `📦 *${p.name} — ${premium.formatRupiah(p.price)} / ${p.days} hari*`,
      'Yang kamu dapat:',
      '• .amsend — kirim permintaan aktivasi AM ke email',
      '• .amverif — verifikasi pakai link dari email',
      '',
      `Status kamu: ${status}`,
      '',
      '🛒 *Cara beli:*',
      `1. Buka: ${premiumWebUrl()}`,
      '2. Isi: Nama, Nomor WhatsApp, Email, Metode bayar (QRIS / DANA / GoPay)',
      `3. Bayar ${premium.formatRupiah(p.price)}, lalu tekan "Saya Sudah Bayar"`,
      '4. Premium langsung aktif — .amsend bisa langsung dipakai',
      '',
      'Ketik *.cekpremium* untuk cek status Premium kamu.',
    ].join('\n'),
  }, { quoted: msg });
}

// .cekpremium / .premium — cek status Premium pengirim
async function cmdCekPremium(sock, msg, jid, senderJid) {
  const info = premium.getPremiumInfo(senderJid);
  if (!info) {
    return sock.sendMessage(jid, { text: '💎 Kamu belum Premium.\n\nBeli dulu: ketik *.belipremium* atau buka ' + premiumWebUrl() + `\nPaket Biasa cuma ${premium.formatRupiah(premium.PLAN.price)} / ${premium.PLAN.days} hari.` }, { quoted: msg });
  }
  if (info.active) {
    return sock.sendMessage(jid, {
      text: [
        '💎 *Status Premium kamu: AKTIF ✅*',
        '',
        `📦 Paket: ${info.planName || premium.PLAN.name}`,
        `📅 Aktif sampai: ${premium.formatTanggal(info.expiresAt)} (sisa ${info.daysLeft} hari)`,
        info.email ? `📧 Email: ${info.email}` : '',
        info.orderId ? `🧾 Order: ${info.orderId}` : '',
        '',
        'Kamu bisa langsung pakai:',
        '.amsend <email> — kirim permintaan aktivasi',
        '.amverif <email> <link> — verifikasi',
      ].filter(Boolean).join('\n'),
    }, { quoted: msg });
  }
  return sock.sendMessage(jid, { text: `💎 *Status Premium kamu: HABIS ⏰*\n\nHabis pada ${premium.formatTanggal(info.expiresAt)}.\nBeli lagi untuk perpanjang: ketik *.belipremium* atau buka ${premiumWebUrl()}` }, { quoted: msg });
}

const AM_NO_KEY = '⚙️ Fitur AM Premium belum aktif: *AMPREM_KEY* belum diisi.\nPemilik bot: ambil key di dashboard Nexa, lalu isi di Railway → Variables dengan nama *AMPREM_KEY*.';

async function cmdAmSend(sock, msg, jid, senderJid, text) {
  if (!(await requirePremium(sock, msg, jid, senderJid))) return; // 💎 gate Premium — cek dulu sebelum panggil API Nexa
  const email = ((text || '').match(EMAIL_RE) || [])[0]?.toLowerCase();
  if (!email) {
    return sock.sendMessage(jid, { text: '📧 *.amsend <email>*\nContoh: *.amsend nama@gmail.com*\nMengirim permintaan aktivasi AM Premium ke email itu. Setelah email masuk, salin link di dalamnya lalu ketik:\n*.amverif nama@gmail.com <link>*\n\n_Pakai hanya untuk email milikmu atau yang pemiliknya sudah setuju._' }, { quoted: msg });
  }
  if (tooMany('send:' + senderJid, 3, 60 * 60 * 1000)) return sock.sendMessage(jid, { text: '⏳ Maksimal 3 permintaan per jam. Coba lagi nanti.' }, { quoted: msg });
  try {
    const r = await callAm(AM_SEND_PATH(), { email });
    if (r.ok) lastEmail.set(senderJid, email);
    console.log(`[amsend] ${r.ok ? 'ok' : 'gagal'} status=${r.status}`);
    await sock.sendMessage(jid, { text: r.ok ? `✅ Permintaan terkirim ke *${email}*\n${r.text}\n\nCek email (juga folder spam), salin link di dalamnya, lalu ketik:\n*.amverif ${email} <link>*` : `❌ Permintaan ditolak layanan (HTTP ${r.status}).\n${r.text}` }, { quoted: msg });
  } catch (e) {
    await sock.sendMessage(jid, { text: e.message === 'NO_KEY' ? AM_NO_KEY : '❌ Gagal menghubungi layanan: ' + e.message }, { quoted: msg });
  }
}

// .amverif <email> <link>  — email boleh dikosongkan kalau barusan pakai .amsend; link bisa juga dari pesan yang di-reply
async function cmdAmVerif(sock, msg, jid, senderJid, text) {
  if (!(await requirePremium(sock, msg, jid, senderJid))) return; // 💎 gate Premium — cek dulu sebelum panggil API Nexa
  const raw = String(text || '');
  const link = (raw.match(/https?:\/\/\S+/) || [])[0];
  const email = (raw.replace(link || '', ' ').match(EMAIL_RE) || [])[0]?.toLowerCase() || lastEmail.get(senderJid);
  if (!link) {
    return sock.sendMessage(jid, { text: '🔑 *.amverif <email> <link>*\nContoh: *.amverif nama@gmail.com https://…*\nLink-nya adalah link konfirmasi yang masuk ke email setelah *.amsend*. Email boleh dikosongkan kalau kamu baru saja memakai *.amsend*. Bisa juga reply pesan yang berisi link, lalu ketik *.amverif nama@gmail.com*.' }, { quoted: msg });
  }
  if (!email) return sock.sendMessage(jid, { text: '📧 Emailnya belum ada. Tulis: *.amverif nama@gmail.com <link>*' }, { quoted: msg });
  if (tooMany('verif:' + senderJid, 6, 60 * 60 * 1000)) return sock.sendMessage(jid, { text: '⏳ Terlalu banyak percobaan verifikasi. Coba lagi nanti.' }, { quoted: msg });
  try {
    const r = await callAm(AM_VERIF_PATH(), { email, link });
    console.log(`[amverif] ${r.ok ? 'ok' : 'gagal'} status=${r.status}`);
    await sock.sendMessage(jid, { text: r.ok ? `✅ Verifikasi berhasil untuk *${email}*\n${r.text}` : `❌ Verifikasi ditolak layanan (HTTP ${r.status}).\n${r.text}` }, { quoted: msg });
  } catch (e) {
    await sock.sendMessage(jid, { text: e.message === 'NO_KEY' ? AM_NO_KEY : '❌ Gagal menghubungi layanan: ' + e.message }, { quoted: msg });
  }
}

module.exports = { cmdLahelu, cmdLirik, cmdAmSend, cmdAmVerif, cmdBeliPremium, cmdCekPremium };

                            
