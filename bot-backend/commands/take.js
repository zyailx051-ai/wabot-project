const { downloadQuotedOrDirectMedia } = require('../lib/helpers');
const { addExif, buildExif } = require('./stickerextra')._test;

// .take — reply stiker dengan `.take <nama pack> | <author>`:
// kirim ulang stiker yang sama dengan EXIF pack/author baru.
// Tanpa argumen → nama pack default bot.
const DEFAULT_PACK = (process.env.BOT_NAME || 'WaBot') + ' Pack';
const DEFAULT_AUTHOR = process.env.BOT_NAME || 'WaBot';

function parseTakeArgs(argText) {
  const [packPart, authorPart] = String(argText || '').split('|');
  return {
    pack: (packPart || '').trim().slice(0, 40) || DEFAULT_PACK,
    author: (authorPart || '').trim().slice(0, 30) || DEFAULT_AUTHOR,
  };
}

async function cmdTake(sock, msg, jid, argText, deps = {}) {
  const media = deps.getMedia ? await deps.getMedia(msg) : await downloadQuotedOrDirectMedia(msg);
  if (!media || media.type !== 'stickerMessage') {
    return sock.sendMessage(jid, {
      text: '🏷️ *.take <nama pack> | <author>*\nContoh: *.take Pack Lucu | Zxleu*\n\nReply stiker yang mau diambil, bot kirim ulang stiker itu dengan nama pack & pembuat yang baru.\nTanpa argumen, nama pack-nya pakai nama bot.',
    }, { quoted: msg });
  }
  const { pack, author } = parseTakeArgs(argText);
  const exif = buildExif(pack, author, 'take-' + Date.now());
  const out = addExif(media.buffer, exif);
  await sock.sendMessage(jid, { sticker: out }, { quoted: msg });
  await sock.sendMessage(jid, {
    text: `✅ Stiker diambil ke pack *${pack}* (oleh ${author}).\nKetuk stikernya → *Lihat pack stiker* → *Tambah*.`,
  }, { quoted: msg });
}

module.exports = { cmdTake, parseTakeArgs, DEFAULT_PACK, DEFAULT_AUTHOR };
