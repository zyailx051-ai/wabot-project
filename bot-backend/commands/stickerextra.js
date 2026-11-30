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

function addExif(webp, exif, w = 512, h = 512) {
  if (webp.length < 16 || webp.toString('ascii', 0, 4) !== 'RIFF' || webp.toString('ascii', 8, 12) !== 'WEBP') return webp;
  const chunks = [];
  let off = 12;
  while (off + 8 <= webp.length) {
    const t = webp.toString('ascii', off, off + 4);
    const sz = webp.readUInt32LE(off + 4);
    chunks.push({ t: webp.subarray(off + 8, off + 8 + sz) });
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

// .rawmsg — reply pesan apa saja (mis. stiker bersuara dari teman) untuk melihat struktur aslinya.
async function cmdRawMsg(sock, msg, jid) {
  const q = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
  if (!q) return sock.sendMessage(jid, { text: 'Reply pesan yang mau dicek, lalu ketik *.rawmsg*' }, { quoted: msg });
  const skip = /thumbnail|mediaKey|fileSha256|fileEncSha256|directPath|waveform|streamingSidecar|scansSidecar|midQualityFileSha256/i;
  const clean = (o) => {
    if (Array.isArray(o)) return o.map(clean);
    if (o && typeof o === 'object') {
      if (o.type === 'Buffer' || o instanceof Uint8Array) return '[binary]';
      return Object.fromEntries(Object.entries(o).filter(([k]) => !skip.test(k)).map(([k, v]) => [k, clean(v)]));
    }
    return o;
  };
  await sock.sendMessage(jid, { text: '
