// Stiker bersuara asli WhatsApp (dirilis Nov 2026).
// Struktur pesan (hasil reverse-engineering komunitas):
//   Message.audioStickerMessage (field 134, FutureProofMessage)
//     └─ Message (field 1)
//         └─ stickerMessage (field 26)
//             └─ StickerMessage.audioMessage (field 26, AudioMessage ogg/opus)
// Baileys belum mengenal field ini, jadi kita sisipkan sendiri saat encode (tanpa ubah node_modules).
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_WEBP = 480 * 1024; // batas stiker animasi WhatsApp ±500 KB

function ff(args) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', ['-y', '-loglevel', 'error', ...args], { timeout: 180000, maxBuffer: 20 * 1024 * 1024 }, (err, _o, stderr) => {
      if (err) return reject(new Error(String(stderr || err.message).slice(-200)));
      resolve();
    });
  });
}
async function withTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wass-'));
  try { return await fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ---------- sisipkan field 134 / 26 ke encoder protobuf ----------
function patchEncoder(proto) {
  if (proto.Message.__ssPatched) return;
  const orig = proto.Message.encode;
  const newWriter = () => proto.Message.StickerMessage.encode({}); // writer kosong
  proto.Message.encode = function (m, w) {
    if (!m || !m.__soundSticker) return orig.call(this, m, w);
    const { stickerMessage, __soundSticker, ...rest } = m;
    const wr = orig.call(this, rest, w);
    // StickerMessage biasa + field 24 (=0) + field 26 (AudioMessage)
    const audioBytes = proto.Message.AudioMessage.encode(__soundSticker.audio).finish();
    const sw = proto.Message.StickerMessage.encode(__soundSticker.sticker);
    sw.uint32(192).uint32(0);              // field 24 = 0
    sw.uint32(210).bytes(audioBytes);      // field 26 = AudioMessage
    const stickerBytes = sw.finish();
    // Message { stickerMessage(26) }
    const innerBytes = newWriter().uint32(210).bytes(stickerBytes).finish();
    // Message { audioStickerMessage(134) { message(1) } }
    wr.uint32(1074).fork().uint32(10).bytes(innerBytes).ldelim();
    return wr;
  };
  proto.Message.__ssPatched = true;
}

// ---------- konversi video -> WebP animasi + Ogg/Opus ----------
function oggSeconds(b) {
  const i = b.lastIndexOf('OggS');
  if (i < 0 || i + 14 > b.length) return 0;
  const gp = b.readBigUInt64LE(i + 6);
  return Math.max(0, Number(gp) - 312) / 48000;
}

async function buildSoundSticker(videoBuf, maxSec) {
  const limit = maxSec || Number(process.env.SAUDIO_SECONDS) || 6;
  return withTmp(async (dir) => {
    const inp = path.join(dir, 'in.mp4');
    fs.writeFileSync(inp, videoBuf);

    let ogg = null;
    try {
      const out = path.join(dir, 'a.ogg');
      await ff(['-i', inp, '-t', String(limit), '-map', '0:a:0', '-vn', '-c:a', 'libopus', '-b:a', '40k', '-ar', '48000', '-ac', '1', out]);
      const b = fs.readFileSync(out);
      if (b.length > 800) ogg = b;
    } catch (e) { ogg = null; }

    const secs = ogg ? Math.min(limit, Math.max(1, oggSeconds(ogg) || limit)) : limit;
    let webp = null;
    const plans = [{ fps: 12, q: 50 }, { fps: 10, q: 38 }, { fps: 8, q: 28 }, { fps: 8, q: 18 }, { fps: 6, q: 12 }];
    for (const p of plans) {
      const out = path.join(dir, 'v.webp');
      await ff(['-i', inp, '-t', secs.toFixed(2), '-an',
        '-vf', `fps=${p.fps},scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0`,
        '-c:v', 'libwebp', '-q:v', String(p.q), '-compression_level', '6', '-loop', '0', out]);
      webp = fs.readFileSync(out);
      if (webp.length <= MAX_WEBP) break;
    }
    return { webp, ogg, seconds: Math.ceil(secs), tooBig: webp.length > MAX_WEBP };
  });
}

// ---------- kirim ----------
async function sendSoundSticker(sock, jid, webp, ogg, seconds) {
  const B = require('@whiskeysockets/baileys');
  patchEncoder(B.proto);
  const upload = sock.waUploadToServer;
  const stk = (await B.prepareWAMessageMedia({ sticker: webp, mimetype: 'image/webp' }, { upload })).stickerMessage;
  stk.isAnimated = true; stk.width = 512; stk.height = 512;
  const aud = (await B.prepareWAMessageMedia({ audio: ogg, mimetype: 'audio/ogg; codecs=opus', seconds }, { upload })).audioMessage;
  aud.ptt = false;
  // stickerMessage tetap dipasang supaya Baileys memberi atribut mediatype="sticker"; encoder yang menggantinya
  const message = { stickerMessage: stk, __soundSticker: { sticker: stk, audio: aud } };
  const messageId = B.generateMessageID();
  await sock.relayMessage(jid, message, { messageId });
  return messageId;
}

module.exports = { buildSoundSticker, sendSoundSticker, _test: { patchEncoder, oggSeconds } };
