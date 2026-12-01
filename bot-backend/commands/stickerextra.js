const sharp = require('sharp');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const axios = require('axios');
const { downloadQuotedOrDirectMedia } = require('../lib/helpers');

const MAX_STICKER_KB = 900;

function ff(args) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', ['-y', '-loglevel', 'error', ...args], { timeout: 120000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error('ffmpeg gagal: ' + String(stderr || err.message).slice(-200)));
      resolve();
    });
  });
}
async function withTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wasx-'));
  try { return await fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function videoToSticker(buffer, seconds = 10) {
  return withTmp(async (dir) => {
    const input = path.join(dir, 'in.mp4');
    const out = path.join(dir, 'out.webp');
    fs.writeFileSync(input, buffer);
    let buf;
    for (const a of [{ fps: 12, q: 55 }, { fps: 10, q: 40 }, { fps: 8, q: 28 }]) {
      await ff(['-i', input, '-t', String(seconds), '-vf', `fps=${a.fps},scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0`, '-c:v', 'libwebp', '-q:v', String(a.q), '-loop', '0', '-an', out]);
      buf = fs.readFileSync(out);
      if (buf.length < MAX_STICKER_KB * 1024) break;
    }
    return buf;
  });
}

// Video -> mp4 persegi 512x512 (H.264 + AAC) yang suaranya tetap ada. Maks 10 detik.
async function videoToSquareMp4(buffer, seconds = 10) {
  return withTmp(async (dir) => {
    const input = path.join(dir, 'in.mp4');
    const out = path.join(dir, 'out.mp4');
    fs.writeFileSync(input, buffer);
    await ff([
      '-i', input, '-t', String(seconds),
      '-map', '0:v:0', '-map', '0:a:0?',
      '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black,format=yuv420p',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-r', '24',
      '-c:a', 'aac', '-b:a', '64k', '-ar', '44100', '-ac', '2',
      '-movflags', '+faststart', '-shortest', out,
    ]);
    return fs.readFileSync(out);
  });
}

async function videoToVoice(buffer, seconds = 10) {
  return withTmp(async (dir) => {
    const input = path.join(dir, 'in.mp4');
    const out = path.join(dir, 'out.ogg');
    fs.writeFileSync(input, buffer);
    await ff(['-i', input, '-t', String(seconds), '-vn', '-c:a', 'libopus', '-b:a', '48k', '-ar', '48000', '-ac', '1', out]);
    return fs.readFileSync(out);
  });
}

// ---------- EXIF stiker (nama pack + pembuat) supaya stiker dari satu perintah terbaca satu pack ----------
function buildExif(pack, author, packId) {
  const json = Buffer.from(JSON.stringify({
    'sticker-pack-id': packId,
    'sticker-pack-name': pack,
    'sticker-pack-publisher': author,
    emojis: ['🎵'],
  }), 'utf8');
  const head = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  head.writeUInt32LE(json.length, 14);
  return Buffer.concat([head, json]);
}

function chunk(type, data) {
  const h = Buffer.alloc(8);
  h.write(type, 0, 'ascii');
  h.writeUInt32LE(data.length, 4);
  return Buffer.concat([h, data, data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}

// Apakah buffer WebP ini animasi (punya chunk ANIM)? Dipakai untuk
// memisah pack: WhatsApp tidak membolehkan stiker statis dan animasi
// dicampur dalam satu pack — pack campuran tidak bisa dipasang lewat
// "Lihat pack stiker". Jadi stiker statis dan animasi dikirim sebagai
// 2 pack berbeda (nama + ID pack berbeda), masing-masing maks 30.
function isAnimatedWebp(webp) {
  if (!webp || webp.length < 16 || webp.toString('ascii', 0, 4) !== 'RIFF' || webp.toString('ascii', 8, 12) !== 'WEBP') return false;
  let off = 12;
  while (off + 8 <= webp.length) {
    const t = webp.toString('ascii', off, off + 4);
    if (t === 'ANIM') return true;
    const sz = webp.readUInt32LE(off + 4);
    off += 8 + sz + (sz & 1);
  }
  return false;
}

function addExif(webp, exif, w = 512, h = 512) {
  if (webp.length < 16 || webp.toString('ascii', 0, 4) !== 'RIFF' || webp.toString('ascii', 8, 12) !== 'WEBP') return webp;
  const chunks = [];
  let off = 12;
  while (off + 8 <= webp.length) {
    const t = webp.toString('ascii', off, off + 4);
    const sz = webp.readUInt32LE(off + 4);
    chunks.push({ t, d: webp.subarray(off + 8, off + 8 + sz) });
    off += 8 + sz + (sz & 1);
  }
  let list = chunks.filter((c) => c.t !== 'EXIF');
  if (!list.length) return webp;
  if (list[0].t === 'VP8X') {
    const d = Buffer.from(list[0].d);
    d[0] |= 0x08; // flag EXIF
    list[0] = { t: 'VP8X', d };
  } else {
    const d = Buffer.alloc(10);
    d[0] = 0x08 | 0x10; // EXIF + alpha
    d.writeUIntLE(w - 1, 4, 3);
    d.writeUIntLE(h - 1, 7, 3);
    list.unshift({ t: 'VP8X', d });
  }
  list.push({ t: 'EXIF', d: exif });
  const body = Buffer.concat(list.map((c) => chunk(c.t, c.d)));
  const riff = Buffer.alloc(12);
  riff.write('RIFF', 0, 'ascii');
  riff.writeUInt32LE(body.length + 4, 4);
  riff.write('WEBP', 8, 'ascii');
  return Buffer.concat([riff, body]);
}

// ---------- file pack .wastickers ----------
// Format .wastickers (terverifikasi): file ZIP berisi title.txt (nama pack),
// author.txt (publisher), tray.png (PNG 96x96), sticker_1.webp, ... (3-30).
// BUKAN contents.json (itu untuk aplikasi Android/iOS, bukan isi file ini).
// Cara pakai: user ketuk file di chat -> dibuka aplikasi Sticker Maker
// (gratis) -> Add to WhatsApp -> seluruh pack masuk tray SEKALIGUS.
// WhatsApp sendiri tidak bisa membuka file .wastickers — batasan ini
// ditulis jujur di pesan bot.
const WASTICKERS_MIN = 3;
const WASTICKERS_MAX_STATIC_KB = 100;
const WASTICKERS_MAX_ANIM_KB = 500;

// Pack-id DETERMINISTIK per konten (tanpa Date.now()): perintah ulang
// dengan link yang sama menyatu ke pack yang sama.
function stickerPackIds(awemeId) {
  return { static: 'tt-' + awemeId, animated: 'tt-' + awemeId + 'a' };
}

function sanitizeFileName(name) {
  return String(name || 'Sticker').replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 40) || 'Sticker';
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// ZIP "stored" (tanpa kompresi) murni Node — tanpa dependensi baru,
// tanpa CLI zip (belum tentu ada di Railway).
function zipStore(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // local file header
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // flags: UTF-8
    local.writeUInt16LE(0, 8); // method: stored
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0, 12); // mod date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra len
    localParts.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // central directory header
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8); // flags: UTF-8
    central.writeUInt16LE(0, 10); // method: stored
    central.writeUInt16LE(0, 12); // mod time
    central.writeUInt16LE(0, 14); // mod date
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30); // extra len
    central.writeUInt16LE(0, 32); // comment len
    central.writeUInt16LE(0, 34); // disk
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); // end of central directory
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, ...centralParts, end]);
}

// Bangun buffer file .wastickers dari stiker-stiker satu pack.
// webps: [{ buf, animated }]. Hanya stiker yang memenuhi batas ukuran
// (statis <100KB, animasi <500KB) yang masuk file pack; sisanya tetap
// terkirim sebagai stiker chat. Mengembalikan null kalau isi pack
// kurang dari 3 stiker (syarat minimum). tray.png = stiker pertama
// diubah jadi PNG 96x96.
async function buildWastickers(packName, author, webps) {
  const eligible = webps.filter((w) => w.buf.length < (w.animated ? WASTICKERS_MAX_ANIM_KB : WASTICKERS_MAX_STATIC_KB) * 1024);
  if (eligible.length < WASTICKERS_MIN) return null;
  const tray = await sharp(eligible[0].buf, { pages: 1 })
    .resize(96, 96, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const entries = [
    { name: 'title.txt', data: Buffer.from(packName, 'utf8') },
    { name: 'author.txt', data: Buffer.from(author, 'utf8') },
    { name: 'tray.png', data: tray },
    ...eligible.map((w, i) => ({ name: `sticker_${i + 1}.webp`, data: w.buf })),
  ];
  return { buffer: zipStore(entries), count: eligible.length };
}

// gambar/GIF/WebP (animasi ikut) -> stiker 512x512 WebP
async function anyToSticker(buffer) {
  let q = 80;
  let out;
  for (let i = 0; i < 3; i++) {
    out = await sharp(buffer, { animated: true, limitInputPixels: false })
      .rotate()
      .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: q })
      .toBuffer();
    if (out.length < MAX_STICKER_KB * 1024) break;
    q -= 25;
  }
  return out;
}

// .saudio — video jadi STIKER BERSUARA asli WhatsApp (satu stiker, audionya menyatu; ketuk ikon speaker untuk bunyi).
// Video yang lebih panjang dipotong ke SAUDIO_SECONDS detik pertama (default 6).
async function cmdSaudio(sock, msg, jid) {
  const media = await downloadQuotedOrDirectMedia(msg);
  if (!media || media.type !== 'videoMessage') {
    return sock.sendMessage(jid, { text: '🔊 *.saudio* — video jadi stiker bersuara\n\nKirim *video* dengan caption *.saudio*, atau reply video lalu ketik *.saudio*.\nBagian video yang dipakai: 6 detik pertama.' }, { quoted: msg });
  }
  const { buildSoundSticker, sendSoundSticker } = require('../lib/soundSticker');
  const r = await buildSoundSticker(media.buffer);
  const exif = buildExif('Stiker Suara', (process.env.BOT_NAME || 'WaBot').slice(0, 30), 'ss-' + Date.now());
  const webp = addExif(r.webp, exif);

  if (!r.ogg) {
    await sock.sendMessage(jid, { sticker: webp }, { quoted: msg });
    return sock.sendMessage(jid, { text: 'ℹ️ Video ini tidak punya suara, jadi dikirim sebagai stiker biasa.' }, { quoted: msg });
  }
  try {
    const id = await sendSoundSticker(sock, jid, webp, r.ogg, r.seconds);
    console.log(`[saudio] terkirim id=${id} webp=${(webp.length / 1024).toFixed(0)}KB audio=${(r.ogg.length / 1024).toFixed(0)}KB ${r.seconds}s`);
  } catch (e) {
    console.error('[saudio] gagal kirim stiker bersuara:', e.message);
    await sock.sendMessage(jid, { sticker: webp }, { quoted: msg });
    await sock.sendMessage(jid, { text: '⚠️ Stiker bersuara gagal dikirim (' + e.message.slice(0, 80) + '), jadi dikirim sebagai stiker biasa.' }, { quoted: msg });
  }
}

// ---------- komentar TikTok: ambil stiker-nya ----------
const UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

// Cari URL stiker di dalam objek komentar (field bernama *sticker*; animasi didahulukan)
function collectStickerUrls(node, out = [], depth = 0) {
  if (!node || depth > 8) return out;
  if (Array.isArray(node)) { node.forEach((n) => collectStickerUrls(n, out, depth + 1)); return out; }
  if (typeof node !== 'object') return out;
  for (const [k, v] of Object.entries(node)) {
    if (/sticker/i.test(k) && v && typeof v === 'object') {
      const pick = (o) => (o && (o.url_list || o.urlList)) || null;
      const cands = [pick(v.animate_url), pick(v.animateUrl), pick(v.static_url), pick(v.staticUrl), pick(v), Array.isArray(v) ? null : (v.url ? [v.url] : null)];
      const list = cands.find((l) => Array.isArray(l) && l.length);
      const u = list && list.find((x) => /^https?:/.test(x));
      if (u) { out.push(u); continue; }
    }
    collectStickerUrls(v, out, depth + 1);
  }
  return out;
}

// Sumber komentar TikTok — HASIL TES CURL 2026-11-30 dari server:
//  • TikWM comment/list: HTTP 200, komentar balik (50), TAPI field stiker
//    TIDAK ADA sama sekali di JSON-nya (TikWM membuang data stiker).
//  • TikTok web api/comment/list: HTTP 200 tapi comments: null (butuh signing).
//  • TikTok app api16/api22: status 2146 "Please upgrade your TikTok app".
//  • Halaman tiktok.com: tidak ada data komentar di rehydration JSON.
//  • yt-dlp --write-comments: 0 komentar.
// Jadi urutan di bawah ini cuma urutan percobaan — sumber gratis saat ini
// TIDAK bisa mengambil URL stiker. Jalur yang benar-benar bisa: Apify
// (APIFY_TOKEN, lihat apifyStickers). Jangan klaim sumber gratis jalan
// sebelum dites ulang dan terbukti mengembalikan URL stiker.
function commentSources(fullUrl, awemeId) {
  const mobileUA = 'com.zhiliaoapp.musically/2023303040 (Linux; U; Android 13; en_US; Pixel 7; Build/TQ3A.230805.001; tt-ok/3.12.13.4-tiktok)';
  return [
    ['TikWM', async (c) => {
      const { data } = await axios.get('https://www.tikwm.com/api/comment/list/', { params: { url: fullUrl, count: 50, cursor: c }, timeout: 20000, headers: { 'User-Agent': UA } });
      return { comments: data?.data?.comments, more: !!data?.data?.hasMore, next: data?.data?.cursor };
    }],
    ['TikTok web', async (c) => {
      const { data } = await axios.get('https://www.tiktok.com/api/comment/list/', { params: { aid: 1988, aweme_id: awemeId, count: 50, cursor: c }, timeout: 20000, headers: { 'User-Agent': UA, Referer: 'https://www.tiktok.com/' } });
      return { comments: data?.comments, more: !!data?.has_more, next: data?.cursor };
    }],
    ['TikTok app', async (c) => {
      const { data } = await axios.get('https://api16-normal-c-useast1a.tiktokv.com/aweme/v1/comment/list/', { params: { aweme_id: awemeId, cursor: c, count: 50, aid: 1180, app_name: 'musical_ly', device_platform: 'android', version_code: '330304', manifest_version_code: '2023303040' }, timeout: 20000, headers: { 'User-Agent': mobileUA } });
      return { comments: data?.comments, more: !!data?.has_more, next: data?.cursor };
    }],
  ];
}

// Sumber andal: Apify (isi APIFY_TOKEN di Railway). Field stiker komentar: sticker_animated_url / sticker_url.
async function apifyStickers(fullUrl) {
  const actor = process.env.APIFY_TT_ACTOR || 'luzivanlt~tiktok-comments-scraper';
  const { data } = await axios.post(
    `https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items`,
    { startUrls: [{ url: fullUrl }], maxCommentsPerVideo: 300, includeReplies: true },
    { params: { token: process.env.APIFY_TOKEN }, timeout: 150000 },
  );
  const urls = [];
  for (const it of Array.isArray(data) ? data : []) {
    const u = it.sticker_animated_url || it.sticker_url;
    if (u && !urls.includes(u)) urls.push(u);
  }
  return { urls, read: Array.isArray(data) ? data.length : 0 };
}

// .stcktiktok <link TikTok> [| nama pack]  (alias lama: .stickertiktok)
async function cmdStickerTiktok(sock, msg, jid, argText) {
  const [linkPart, packPart] = String(argText || '').split('|');
  const url = ((linkPart || '').match(/https?:\/\/\S+/) || [])[0];
  if (!url || !/tiktok\.com/i.test(url)) {
    return sock.sendMessage(jid, { text: '🎵 *.stcktiktok <link TikTok>*\nContoh: *.stcktiktok https://vt.tiktok.com/xxxxx*\nOpsional nama pack: *.stcktiktok <link> | Pack Lucu*\n\nBot mengambil stiker yang dipakai orang di komentar postingan itu, lalu mengirimnya sebagai pack stiker (stiker statis dan animasi dipisah jadi 2 pack, karena WhatsApp tidak membolehkan keduanya dalam satu pack).\n\nSetelah stiker terkirim, bot juga mengirim file pack *.wastickers* — ketuk file itu lalu buka dengan aplikasi Sticker Maker (gratis) supaya semua stiker masuk ke tray sekaligus.' }, { quoted: msg });
  }
  const { resolveTiktokUrl, fetchBuffer } = require('./downloader');
  const fullUrl = await resolveTiktokUrl(url);
  const awemeId = (fullUrl.match(/\/(?:video|photo)\/(\d+)/) || [])[1];
  if (!awemeId) throw new Error('ID postingan nggak ketemu di link. Coba link lengkap tiktok.com/@user/video/123...');

  await sock.sendMessage(jid, { text: '⏳ Mengambil stiker dari komentar...' }, { quoted: msg });
  let urls = [];
  let read = 0;
  const notes = [];

  if (process.env.APIFY_TOKEN) {
    try { const r = await apifyStickers(fullUrl); urls = r.urls; read = r.read; }
    catch (e) { notes.push('Apify: ' + (e.response?.status ? 'HTTP ' + e.response.status : e.message)); console.error('[stickertiktok] apify:', e.message); }
  }
  if (!urls.length) {
    for (const [name, getPage] of commentSources(fullUrl, awemeId)) {
      let n = 0;
      try {
        let cursor = 0;
        for (let page = 0; page < 6; page++) {
          const r = await getPage(cursor);
          if (!Array.isArray(r.comments) || !r.comments.length) break;
          if (!n) console.log(`[stickertiktok] ${name}: contoh kunci komentar:`, Object.keys(r.comments[0]).join(','));
          n += r.comments.length;
          for (const c of r.comments) for (const u of collectStickerUrls([c, c.reply_comment || c.replies || []])) if (!urls.includes(u)) urls.push(u);
          if (!r.more) break;
          cursor = r.next;
        }
        notes.push(`${name}: ${n} komentar, ${urls.length} stiker`);
        read = Math.max(read, n);
      } catch (e) {
        notes.push(`${name}: ${e.response?.status ? 'HTTP ' + e.response.status : e.message}`);
      }
      if (urls.length) break;
    }
  }
  console.log(`[stickertiktok] komentar terbaca: ${read}, stiker: ${urls.length}`, notes.join(' | '));

  if (!urls.length) {
    let t = '😕 Tidak ada stiker yang berhasil diambil dari komentar.\n\n' + notes.map((x) => '• ' + x).join('\n');
    if (!process.env.APIFY_TOKEN) {
      t += '\n\n*Kenapa?* Sumber gratis (TikTok web/app, TikWM) saat ini tidak mengembalikan data stiker dari server — TikTok menyembunyikannya dari server biasa. Supaya fitur ini jalan stabil, pasang *APIFY_TOKEN* (gratis di apify.com → Settings → API & Integrations) di Variables Railway, lalu coba lagi.';
    } else {
      t += '\n\nPostingan ini mungkin memang tidak punya komentar bergambar/stiker.';
    }
    return sock.sendMessage(jid, { text: t }, { quoted: msg });
  }

  const pack = (packPart || '').trim().slice(0, 40) || 'Sticker TikTok';
  const author = (process.env.BOT_NAME || 'WaBot').slice(0, 30);
  // DUA pack terpisah (statis vs animasi) — jangan dicampur, WhatsApp
  // tidak membolehkan satu pack berisi keduanya.
  const packAnim = (pack + ' 🎬').slice(0, 40);
  // Pack-id deterministik per konten (tanpa Date.now()): perintah ulang
  // dengan link yang sama menyatu ke pack yang sama.
  const packIds = stickerPackIds(awemeId);
  const exifStatic = buildExif(pack, author, packIds.static);
  const exifAnim = buildExif(packAnim, author, packIds.animated);
  let nStatic = 0;
  let nAnim = 0;
  const staticWebps = [];
  const animWebps = [];
  for (const u of urls) {
    if (nStatic >= 30 && nAnim >= 30) break;
    try {
      const webp = await anyToSticker(await fetchBuffer(u, { Referer: 'https://www.tiktok.com/' }));
      const animated = isAnimatedWebp(webp);
      if (animated && nAnim >= 30) continue;
      if (!animated && nStatic >= 30) continue;
      const out = addExif(webp, animated ? exifAnim : exifStatic);
      await sock.sendMessage(jid, { sticker: out }, { quoted: msg });
      if (animated) { nAnim++; animWebps.push({ buf: out, animated: true }); }
      else { nStatic++; staticWebps.push({ buf: out, animated: false }); }
    } catch (e) {
      console.error('[stickertiktok] gagal satu stiker:', e.message);
    }
  }
  const n = nStatic + nAnim;
  if (!n) return sock.sendMessage(jid, { text: '❌ Stikernya ketemu tapi gagal diunduh/diubah.' }, { quoted: msg });

  // File .wastickers: satu file per pack — inilah yang bikin semua stiker
  // bisa diambil SEKALIGUS (ketuk file -> Sticker Maker -> Tambah ke
  // WhatsApp). Kalau pembuatan/pengiriman file gagal, bot TIDAK crash dan
  // stiker yang sudah terkirim tetap terkirim.
  const packStates = [];
  for (const [packName, list] of [[pack, staticWebps], [packAnim, animWebps]]) {
    if (!list.length) continue;
    const st = { packName, sent: list.length, file: null, fileCount: 0, fileSent: false, tooFew: false, tooBig: false, error: null };
    try {
      const built = await buildWastickers(packName, author, list);
      if (built) { st.file = built.buffer; st.fileCount = built.count; }
      else if (list.length < WASTICKERS_MIN) st.tooFew = true;
      else st.tooBig = true; // >=3 stiker terkirim, tapi yang memenuhi batas ukuran file pack <3
    } catch (e) {
      st.error = e;
      console.error('[stickertiktok] gagal buat file pack:', e.message);
    }
    packStates.push(st);
  }
  for (const st of packStates) {
    if (!st.file) continue;
    try {
      await sock.sendMessage(jid, {
        document: st.file,
        fileName: sanitizeFileName(st.packName) + '.wastickers',
        mimetype: 'application/octet-stream',
        caption: `📦 *${st.packName}* — ${st.fileCount} stiker\n\nCara ambil SEMUA sekaligus:\n1. Ketuk file ini → buka dengan aplikasi *Sticker Maker* (gratis, Play Store / App Store)\n2. Pilih *Add to WhatsApp*\n3. Semua ${st.fileCount} stiker langsung masuk ke tray stiker HP lu\n\nWajib ada aplikasi Sticker Maker — WhatsApp sendiri tidak bisa membuka file .wastickers.`,
      }, { quoted: msg });
      st.fileSent = true;
    } catch (e) {
      st.error = e;
      console.error('[stickertiktok] gagal kirim file pack:', e.message);
    }
  }

  let t = '';
  if (nStatic && nAnim) {
    t = `✅ Pack *${pack}* — ${nStatic} stiker statis\n✅ Pack *${packAnim}* — ${nAnim} stiker animasi`;
  } else if (nAnim) {
    t = `✅ Pack *${packAnim}* — ${nAnim} stiker animasi dari komentar`;
  } else {
    t = `✅ Pack *${pack}* — ${nStatic} stiker dari komentar`;
  }
  const fileOk = packStates.filter((s) => s.fileSent);
  const fileFail = packStates.filter((s) => (s.file || s.error) && !s.fileSent);
  const fileFew = packStates.filter((s) => s.tooFew);
  const fileBig = packStates.filter((s) => s.tooBig);
  t += '\n\n*Cara ambil pack:*';
  if (fileOk.length) {
    t += '\n📦 *File pack sudah terkirim di atas* — ketuk file .wastickers → buka dengan aplikasi *Sticker Maker* → *Tambah ke WhatsApp*. Semua stiker masuk sekaligus, nggak perlu simpan satu-satu.';
  }
  t += '\n👆 Atau ketuk salah satu stiker di atas → *Lihat pack stiker* → *Tambah*.';
  if (fileFew.length) {
    t += `\n\nℹ️ File pack untuk *${fileFew.map((s) => s.packName).join(', ')}* tidak dibuat karena isinya kurang dari 3 stiker (syarat minimum 1 pack). Ambil lewat "Lihat pack stiker" di atas.`;
  }
  if (fileBig.length) {
    t += `\n\nℹ️ File pack untuk *${fileBig.map((s) => s.packName).join(', ')}* tidak dibuat karena stikernya melebihi batas ukuran file pack (statis 100 KB, animasi 500 KB). Stikernya tetap terkirim di atas — ambil lewat "Lihat pack stiker".`;
  }
  if (fileFail.length) {
    t += `\n\n⚠️ File pack untuk *${fileFail.map((s) => s.packName).join(', ')}* gagal dibuat/dikirim, tapi stikernya tetap terkirim di atas — ambil lewat "Lihat pack stiker".`;
  }
  t += '\n\nCatatan jujur: stiker di chat memang terkirim satu-satu — itu cara kerja WhatsApp, tidak ada cara mengirim 1 pack sebagai 1 pesan. File .wastickers di ataslah yang bikin semuanya keambil sekaligus (butuh aplikasi Sticker Maker, gratis).';
  await sock.sendMessage(jid, { text: t }, { quoted: msg });
}

module.exports = { cmdSaudio, cmdStickerTiktok, _test: { addExif, buildExif, isAnimatedWebp, collectStickerUrls, commentSources, apifyStickers, buildWastickers, zipStore, crc32, stickerPackIds, sanitizeFileName } };
      
