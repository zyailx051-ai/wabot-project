// ============================================================================
// .reactch — reaction MANUAL ke postingan Saluran (Channel) WhatsApp.
//   .reactch <link postingan channel> [emoji]
//   .reactch https://whatsapp.com/channel/0029VaXXXX/45 ❤️
//   .reactch https://whatsapp.com/channel/0029VaXXXX/45        (emoji = ❤️)
//   .reactch 0029VaXXXX 45 🔥                                  (kode + nomor post)
//   .reactch 0029VaXXXX ❤️                                     (tanpa nomor = post terbaru)
//   .reactch 120363123456789012 45 ❤️                          (JID numerik langsung)
//
// Angka terakhir di link channel ADALAH serverId postingan itu.
// Hanya OWNER yang boleh pakai (cek premium.isOwnerNumber).
//
// Jalur UTAMA sekarang: API Nexa /api/rch
//   GET https://api.nexadev.my.id/api/rch?key=KEY&url=LINK&reaction=EMOJI
//   Key diambil dari env RCH_KEY (isi di Railway dengan key Nexa kamu),
//   fallback ke NEXA_KEY / AMPREM_KEY kalau RCH_KEY kosong.
//   JANGAN hardcode key langsung di file ini kalau repo GitHub kamu publik.
// Kalau API Nexa gagal / tidak ada key, fallback ke Baileys
// (newsletterReactMessage, lalu sendMessage react).
//
// CATATAN TES (2026-11-30): endpoint ini dicoba langsung dengan curl,
// jawabannya 403 Forbidden / kosong. Jadi belum terverifikasi jalan dari
// server ini — bisa karena key, IP server, atau API-nya butuh header /
// format lain. Kode di bawah tetap mencoba API dulu, lalu fallback ke
// Baileys, dan membalas pesan gagal yang jelas kalau dua-duanya gagal.
// Jumlah reaction dari API ini juga TIDAK dijamin 500-1000 — API itu
// mengirim 1 reaction per panggilan (dari akun / pool Nexa), bukan
// melipatgandakan reaction dari 1 akun bot.
// ============================================================================
const axios = require('axios');
const premium = require('../lib/premium');

const RCH_BASE = () => (process.env.RCH_BASE || 'https://api.nexadev.my.id/api/rch').replace(/\/$/, '');
const RCH_KEY = () => process.env.RCH_KEY || process.env.NEXA_KEY || process.env.AMPREM_KEY || '';
const RCH_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

// Panggil API Nexa rch. Return { ok, status, text }.
async function callNexaRch(link, emoji) {
  const key = RCH_KEY();
  if (!key) throw new Error('NO_KEY');
  const r = await axios.get(RCH_BASE(), {
    params: { key, url: link, reaction: emoji },
    timeout: 60000,
    validateStatus: () => true,
    headers: { 'User-Agent': RCH_UA },
  });
  const d = r.data;
  const raw = typeof d === 'string' ? d : d?.message || d?.msg || d?.result || d?.status || JSON.stringify(d ?? '');
  const text = String(typeof raw === 'object' ? JSON.stringify(raw) : raw).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  const ok = r.status < 400 && !(d && typeof d === 'object' && (d.status === false || d.success === false || d.error));
  return { ok, status: r.status, text: text || '(kosong)' };
}

const DEFAULT_EMOJI = '❤️';

const HELP_TEXT = [
  '📢 *.reactch <link postingan channel> [emoji]*',
  '',
  'Kasih reaction manual ke satu postingan Saluran (channel) WhatsApp.',
  'Hanya owner bot yang bisa pakai perintah ini.',
  '',
  'Contoh:',
  '• .reactch https://whatsapp.com/channel/0029VaXXXX/45 ❤️',
  '• .reactch https://whatsapp.com/channel/0029VaXXXX/45',
  '• .reactch 0029VaXXXX 45 🔥',
  '• .reactch 0029VaXXXX ❤️  (tanpa nomor = react ke postingan terbaru)',
  '',
  '• Emoji boleh dikosongkan, defaultnya ❤️. Isi 1 emoji saja.',
  '• Angka terakhir di link itu nomor postingannya (serverId).',
  '• Bot harus bisa mengakses / follow channel itu dulu.',
].join('\n');

// Emoji yang umum dipakai untuk reaction channel.
const COMMON_EMOJIS = new Set([
  '❤️', '❤', '👍', '👎', '🔥', '😂', '😮', '😢', '😡', '🙏', '🎉',
  '😍', '🥰', '😭', '😱', '👏', '💯', '✨', '🥳', '😎', '🤔', '💔',
  '🫡', '😴', '🤯', '👀', '💪', '🌹', '⭐', '✅', '❌', '💙', '💚',
  '💛', '💜', '🧡', '🖤', '🤍', '🤝', '🙌',
]);

// Cek 1 emoji (1 grafem) — terima emoji umum & emoji lain 1 karakter,
// tolak teks biasa / lebih dari 1 emoji.
function isValidEmoji(s) {
  if (typeof s !== 'string' || !s) return false;
  const t = s.trim();
  if (!t || COMMON_EMOJIS.has(t)) return true;
  // Hitung grafem (❤️ = 1 grafem walau 2 code point; 👍🏽 juga 1 grafem).
  let graphemes = 1;
  try {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      graphemes = [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(t)].length;
    } else {
      graphemes = [...t].length;
    }
  } catch (e) {
    graphemes = [...t].length;
  }
  if (graphemes !== 1) return false;
  // Harus mengandung karakter emoji, bukan huruf/angka/simbol biasa.
  return /\p{Extended_Pictographic}/u.test(t) || /\p{Emoji}/u.test(t);
}

function isNumericId(s) {
  return /^\d{10,}$/.test(String(s || ''));
}

// Parse argumen .reactch. Return { ok, invite, channelJid, serverId, emoji }
// atau { ok: false, error }.
// Bentuk yang diterima:
//   link channel (dengan / tanpa nomor post) [emoji]
//   <kode-invite 0029...> [nomor-post] [emoji]
//   <id-numerik 120363...> [nomor-post] [emoji]
//   <id-numerik@newsletter> [nomor-post] [emoji]
function parseReactChInput(argText) {
  const raw = String(argText || '').trim();
  if (!raw) return { ok: false, error: 'Argumen kosong.' };

  const tokens = raw.split(/\s+/);
  const first = tokens[0];
  let invite = null;
  let channelJid = null;
  let serverId = null;
  let emoji = DEFAULT_EMOJI;
  let rest = tokens.slice(1);

  const channelLink = first.match(/^https?:\/\/(?:www\.)?whatsapp\.com\/channel\/([^/?#\s]+)(?:\/(\d+))?\/?(?:[?#].*)?$/i);
  if (channelLink) {
    const seg = channelLink[1];
    if (isNumericId(seg)) channelJid = seg + '@newsletter';
    else invite = seg;
    if (channelLink[2]) serverId = channelLink[2];
  } else if (/^\d{10,}@newsletter$/i.test(first)) {
    channelJid = first.toLowerCase();
  } else if (isNumericId(first)) {
    channelJid = first + '@newsletter';
  } else if (/^0029[A-Za-z0-9_-]+$/.test(first) || /^[A-Za-z0-9_-]{10,}$/.test(first)) {
    // Kode invite channel biasanya diawali 0029, tapi terima juga kode
    // invite lain yang panjangnya masuk akal (bukan kata biasa).
    invite = first;
  } else {
    return { ok: false, error: 'Link / kode channel tidak dikenali.' };
  }

  // Sisa token: [nomor-post] [emoji]  atau  [emoji] saja.
  if (rest.length && /^\d+$/.test(rest[0])) {
    serverId = rest[0];
    rest = rest.slice(1);
  }
  if (rest.length) {
    if (rest.length > 1) return { ok: false, error: 'Terlalu banyak argumen. Format: .reactch <link> [emoji]' };
    if (!isValidEmoji(rest[0])) {
      return { ok: false, error: 'Emoji tidak valid. Isi 1 emoji saja, contoh: ❤️ 🔥 👍' };
    }
    emoji = rest[0];
  }

  return { ok: true, invite, channelJid, serverId, emoji };
}

// Resolve kode invite / id numerik menjadi JID newsletter.
// Return { jid, name } — name boleh null.
async function resolveChannelJid(sock, parsed) {
  if (parsed.channelJid) return { jid: parsed.channelJid, name: null };
  if (!parsed.invite) throw new Error('Kode channel tidak ada.');

  if (typeof sock.newsletterMetadata !== 'function') {
    throw new Error(
      'Baileys yang terpasang tidak punya newsletterMetadata, jadi kode invite tidak bisa diubah jadi ID channel. ' +
      'Pakai ID numerik channel langsung (contoh: .reactch 120363123456789012 45 ❤️).'
    );
  }
  let meta = null;
  let lastErr = null;
  try {
    meta = await sock.newsletterMetadata('invite', parsed.invite);
  } catch (e) {
    lastErr = e;
    // Beberapa fork Baileys memakai newsletterMetadata(kode) 1 argumen.
    try {
      meta = await sock.newsletterMetadata(parsed.invite);
    } catch (e2) {
      lastErr = e2;
    }
  }
  const id = meta && (meta.id || meta.jid || meta.newsletterId);
  if (!id) {
    throw new Error(
      'Channel tidak ditemukan dari kode invite itu. ' +
      'Periksa link-nya, pastikan channel itu publik / bisa diakses bot. ' +
      (lastErr ? '(' + (lastErr.message || lastErr) + ')' : '')
    );
  }
  const jid = String(id).endsWith('@newsletter') ? String(id) : String(id) + '@newsletter';
  return { jid, name: meta.name || meta.title || null };
}

// Ambil serverId postingan terbaru di channel.
async function fetchLatestServerId(sock, jid) {
  if (typeof sock.newsletterFetchMessages !== 'function') {
    throw new Error(
      'Nomor postingan tidak diisi dan Baileys yang terpasang tidak punya newsletterFetchMessages, ' +
      'jadi postingan terbaru tidak bisa dicari. Tulis nomor postingannya (angka terakhir di link channel).'
    );
  }
  const res = await sock.newsletterFetchMessages(jid, 1);
  const list = Array.isArray(res) ? res : (res && (res.messages || res.data)) || [];
  const first = list[0];
  const serverId = first && (first.key && first.key.id) || (first && (first.id || first.serverId));
  if (!serverId) {
    throw new Error('Postingan terbaru channel tidak ketemu (channel mungkin kosong / tidak bisa dibaca bot).');
  }
  return String(serverId);
}

// React ke satu postingan channel. Return { method } — method yang dipakai.
async function reactToChannel(sock, jid, serverId, emoji) {
  // Bot harus follow channel dulu supaya boleh react.
  if (typeof sock.newsletterFollow === 'function') {
    try {
      await sock.newsletterFollow(jid);
    } catch (e) {
      // Abaikan: sudah follow, atau follow gagal tapi react mungkin tetap bisa.
      console.error('[reactch] newsletterFollow gagal (diabaikan):', e && e.message);
    }
  }
  if (typeof sock.newsletterReactMessage === 'function') {
    await sock.newsletterReactMessage(jid, String(serverId), emoji);
    return { method: 'newsletterReactMessage' };
  }
  if (typeof sock.sendMessage === 'function') {
    await sock.sendMessage(jid, {
      react: { text: emoji, key: { remoteJid: jid, id: String(serverId), fromMe: false } },
    });
    return { method: 'sendMessage-react' };
  }
  throw new Error('Baileys yang terpasang tidak punya newsletterReactMessage maupun sendMessage untuk react channel.');
}

async function cmdReactCh(sock, msg, jid, senderJid, argText) {
  const reply = (text) => sock.sendMessage(jid, { text }, { quoted: msg });

  // Hanya owner. (commandHandler sudah kasih react ⌛/✅/❌ ke pesan
  // perintah, jadi di sini jangan kirim react lagi.)
  if (!premium.isOwnerNumber(sock, senderJid)) {
    // DIAGNOSA: tampilkan apa yang sebenarnya dilihat bot, supaya ketahuan
    // salahnya di mana — nomor pengirim tidak dikenali (@lid), atau
    // OWNER_NUMBER belum kebaca bot (nama variable salah / belum redeploy).
    // Nilai OWNER_NUMBER TIDAK ditampilkan utuh, cuma 4 digit awal + 2 akhir.
    const seenPhone = premium.phoneFromJid(senderJid) || premium.normalizePhone(senderJid) || '-';
    const ownerRaw = String(process.env.OWNER_NUMBER || process.env.BOT_OWNER || '').trim();
    const ownerPhone = ownerRaw ? premium.normalizePhone(ownerRaw) : null;
    const mask = (p) => (p && p.length > 6 ? p.slice(0, 4) + '****' + p.slice(-2) : (p || '-'));
    const botPhone = (sock && sock.user)
      ? (premium.phoneFromJid(sock.user.id) || premium.normalizePhone(sock.user.id) || '-')
      : '-';
    return reply(
      '⛔ *Perintah ini khusus owner bot.*\n\n' +
      '.reactch hanya boleh dipakai pemilik bot.\n\n' +
      '🔍 *Diagnosa:*\n' +
      `• Bot melihat pengirim sebagai: ${senderJid}\n` +
      `• Nomor pengirim yang dikenali bot: ${seenPhone}\n` +
      `• Nomor akun bot: ${botPhone}\n` +
      `• OWNER_NUMBER terisi di Railway: ${ownerRaw ? 'ya (' + mask(ownerPhone) + ')' : 'TIDAK'}\n\n` +
      'Artinya:\n' +
      '• Kalau "nomor pengirim" di atas kosong / beda dari nomormu → bot tidak mengenali nomormu (pengirim kebaca @lid, bukan nomor HP).\n' +
      '• Kalau OWNER_NUMBER "TIDAK" → variable belum kebaca bot: cek nama variable harus persis OWNER_NUMBER, dan pastikan Railway sudah selesai redeploy.\n\n' +
      'Screenshot pesan ini dan kirim ke Muse.'
    );
  }

  const parsed = parseReactChInput(argText);
  if (!parsed.ok) {
    return reply('❌ ' + parsed.error + '\n\n' + HELP_TEXT);
  }

  try {
    const { jid: channelJid, name } = await resolveChannelJid(sock, parsed);
    const serverId = parsed.serverId || await fetchLatestServerId(sock, channelJid);
    const link = `https://whatsapp.com/channel/${parsed.invite || channelJid.replace('@newsletter', '')}/${serverId}`;
    const label = name ? `*${name}*` : channelJid;

    // 1) Jalur utama: API Nexa rch (kalau RCH_KEY diisi di Railway).
    let nexaErr = null;
    if (RCH_KEY()) {
      try {
        const r = await callNexaRch(link, parsed.emoji);
        console.log(`[reactch] nexa rch ${r.ok ? 'ok' : 'gagal'} status=${r.status} ${r.text}`);
        if (r.ok) {
          return reply(
            `✅ Reaction ${parsed.emoji} terkirim ke postingan channel (lewat API Nexa).\n\n` +
            `📢 Channel: ${label}\n` +
            `🧾 Nomor postingan: ${serverId}\n` +
            `🔗 ${link}\n` +
            (r.text && r.text !== '(kosong)' ? `📩 API: ${r.text}\n` : '') +
            '\n_Cek di channel-nya langsung untuk memastikan reaction-nya masuk._'
          );
        }
        nexaErr = `API Nexa: HTTP ${r.status} — ${r.text}`;
      } catch (e) {
        nexaErr = e.message === 'NO_KEY'
          ? 'API Nexa: RCH_KEY belum diisi di Railway.'
          : 'API Nexa: ' + e.message;
        console.error('[reactch] nexa rch gagal:', e && e.message);
      }
    } else {
      nexaErr = 'API Nexa: RCH_KEY belum diisi di Railway (lewati, pakai Baileys).';
    }

    // 2) Fallback: Baileys (1 reaction dari akun bot).
    try {
      await reactToChannel(sock, channelJid, serverId, parsed.emoji);
      return reply(
        `✅ Reaction ${parsed.emoji} terkirim ke postingan channel (lewat bot, fallback Baileys).\n\n` +
        `📢 Channel: ${label}\n` +
        `🧾 Nomor postingan: ${serverId}\n` +
        `🔗 ${link}\n\n` +
        (nexaErr ? `⚠️ ${nexaErr}\n\n` : '') +
        '_Cek di channel-nya: kalau reaction belum muncul, kemungkinan WhatsApp membatasi react dari perangkat tertaut — coba lagi nanti._'
      );
    } catch (e2) {
      throw new Error(
        (nexaErr ? nexaErr + '\n' : '') +
        'Baileys: ' + (e2 && e2.message ? e2.message : 'gagal react.')
      );
    }
  } catch (e) {
    console.error('[reactch] gagal:', e && e.message);
    return reply(
      '❌ *Reaction gagal terkirim.*\n\n' +
      (e && e.message ? e.message : 'Terjadi kesalahan.') + '\n\n' +
      'Kemungkinan penyebab:\n' +
      '• RCH_KEY salah / belum diisi, atau API Nexa menolak (coba tes endpoint-nya langsung)\n' +
      '• Bot belum follow channel itu / channel privat dan tidak bisa diakses bot\n' +
      '• Link / nomor postingan salah\n' +
      '• WhatsApp membatasi reaction channel dari perangkat tertaut (Baileys)\n\n' +
      'Coba: pastikan link benar, isi RCH_KEY di Railway, bot sudah follow channel, lalu ulangi perintahnya.'
    );
  }
}

module.exports = {
  cmdReactCh,
  callNexaRch,
  parseReactChInput,
  isValidEmoji,
  resolveChannelJid,
  fetchLatestServerId,
  reactToChannel,
  HELP_TEXT,
  DEFAULT_EMOJI,
};
             
