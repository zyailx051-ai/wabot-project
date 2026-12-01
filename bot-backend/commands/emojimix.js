const axios = require('axios');
const sharp = require('sharp');

// .emojimix 😂 😭 — gabung 2 emoji jadi 1 stiker via Google Emoji Kitchen
// (gratis, tanpa key).
//
// HASIL TES CURL 2026-12-01 dari VM:
//   • 20201001 + 😂😭 (u1f602_u1f62d): HTTP 200 image/png 18 KB — JALAN
//   • 20201001 + 😍🔥 (u1f60d_u1f525): HTTP 200 — JALAN
//   • 20210831 / 20220211 / 20220506 / 20220815 / 20221024 / 20230307 /
//     20230719 / 20230801 / 20231001 / 20231101 / 20240108 untuk kombinasi
//     yang sama: HTTP 404 — tanggal-tanggal itu tidak menyimpan kombinasi
//     ini (bukan berarti tanggalnya mati, tapi kombinasinya tidak ada).
// Jadi urutan coba: 20201001 dulu (satu-satunya yang terverifikasi hidup),
// lalu tanggal-tanggal lain, masing-masing dua urutan (a_b dan b_a),
// karena Emoji Kitchen menyimpan kombinasi kadang cuma di satu arah.
// Kalau semua 404 → balas jujur "kombinasi ini gak ada", jangan kirim
// gambar rusak.

const DATES = [
  '20201001',
  '20210831', '20220211', '20220506', '20220815', '20221024',
  '20230307', '20230719', '20230801', '20231001', '20231101', '20240108',
];

// Satu emoji (bisa multi-codepoint, mis. ❤️ = 2764 FE0F) -> "u2764-fe0f"
function emojiToCode(emoji) {
  return [...String(emoji)]
    .map((c) => 'u' + c.codePointAt(0).toString(16))
    .join('-');
}

// Semua URL kandidat, berurutan sesuai prioritas coba.
function buildEmojiKitchenUrls(a, b) {
  const ca = emojiToCode(a);
  const cb = emojiToCode(b);
  const urls = [];
  for (const d of DATES) {
    urls.push(`https://www.gstatic.com/android/keyboard/emojikitchen/${d}/${ca}/${ca}_${cb}.png`);
    if (ca !== cb) urls.push(`https://www.gstatic.com/android/keyboard/emojikitchen/${d}/${cb}/${cb}_${ca}.png`);
  }
  return urls;
}

const EMOJI_RE = /\p{Extended_Pictographic}/u;

function parseEmojis(argText) {
  const tokens = String(argText || '').trim().split(/\s+/).filter(Boolean);
  // Emoji bisa menempel tanpa spasi ("😂😭") atau dipisah spasi.
  // Ambil 2 urutan emoji pertama dari seluruh teks (termasuk ZWJ dan VS16).
  const found = [...String(argText || '').matchAll(/\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}(?:\uFE0F)?)*/gu)].map((m) => m[0]);
  if (found.length >= 2) return [found[0], found[1]];
  if (tokens.length >= 2 && EMOJI_RE.test(tokens[0]) && EMOJI_RE.test(tokens[1])) {
    return [tokens[0], tokens[1]];
  }
  return [];
}

// fetcher default: axios. Bisa diganti stub di tes (fetch(url) -> Buffer | null).
async function defaultFetch(url) {
  try {
    const res = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 20000,
      headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36' },
      validateStatus: (s) => s === 200 || s === 404,
    });
    if (res.status !== 200) return null;
    const ct = String(res.headers['content-type'] || '');
    if (!ct.startsWith('image/')) return null;
    return Buffer.from(res.data);
  } catch (e) {
    return null;
  }
}

async function fetchMix(a, b, fetcher = defaultFetch) {
  for (const url of buildEmojiKitchenUrls(a, b)) {
    const buf = await fetcher(url);
    if (buf && buf.length > 100) return { buffer: buf, url };
  }
  return null;
}

async function toWebpSticker(buffer) {
  return sharp(buffer)
    .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 80 })
    .toBuffer();
}

async function cmdEmojiMix(sock, msg, jid, argText, deps = {}) {
  const pair = parseEmojis(argText);
  if (pair.length < 2) {
    return sock.sendMessage(jid, {
      text: '😂 *.emojimix <emoji1> <emoji2>*\nContoh: *.emojimix 😂 😭*\n\nBot menggabungkan 2 emoji jadi 1 stiker (Emoji Kitchen). Tidak semua kombinasi ada — kalau kombinasinya tidak ada, bot akan bilang jujur.',
    }, { quoted: msg });
  }
  const [a, b] = pair;
  const found = await fetchMix(a, b, deps.fetcher);
  if (!found) {
    return sock.sendMessage(jid, {
      text: `😕 Kombinasi ${a} + ${b} gak ada di Emoji Kitchen. Coba pasangan emoji lain ya.`,
    }, { quoted: msg });
  }
  try {
    const webp = await toWebpSticker(found.buffer);
    await sock.sendMessage(jid, { sticker: webp }, { quoted: msg });
  } catch (e) {
    console.error('[emojimix] gagal ubah jadi stiker:', e.message);
    return sock.sendMessage(jid, {
      text: `❌ Gambar gabungan ${a} + ${b} ketemu tapi gagal diubah jadi stiker. Coba lagi ya.`,
    }, { quoted: msg });
  }
}

module.exports = { cmdEmojiMix, emojiToCode, buildEmojiKitchenUrls, parseEmojis, fetchMix, DATES };
