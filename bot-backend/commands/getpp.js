const axios = require('axios');
const { userPart } = require('../lib/groupUtils');
const lidmap = require('../lib/lidmap');

// .getpp — ambil foto profil orang.
// Target: (1) pengirim pesan yang di-reply, (2) JID pertama di
// mentionedJid, (3) pengirim sendiri kalau tidak ada keduanya.
// Bisa dipakai di grup maupun DM, tanpa perlu admin.
function resolveTarget(msg, senderJid) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  if (ctx?.participant) return ctx.participant;
  const mentioned = ctx?.mentionedJid || [];
  if (mentioned.length) return mentioned[0];
  return senderJid;
}

async function cmdGetPP(sock, msg, jid, senderJid) {
  const target = resolveTarget(msg, senderJid);
  const who = '@' + userPart(target);
  const isSelf = userPart(target) === userPart(senderJid);

  // Coba ambil foto profilnya. Kalau target datang sebagai @lid,
  // coba juga nomor aslinya dari lidmap (Baileys kadang tidak bisa
  // mengambil foto profil langsung dari LID).
  const tries = [target];
  if (/@lid$/.test(target)) {
    const pn = lidmap.toPN(target);
    if (pn && userPart(pn) !== userPart(target)) tries.push(pn);
  }
  let url = null;
  let lastErr = null;
  for (const t of tries) {
    try {
      url = await sock.profilePictureUrl(t, 'image');
      if (url) break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!url) {
    console.error('[getpp] foto profil tidak bisa diambil untuk', target, lastErr ? lastErr.message : '(kosong)');
    return sock.sendMessage(jid, {
      text: `❌ Foto profil ${isSelf ? 'kamu' : who} tidak bisa diambil. Kemungkinan orangnya tidak pasang foto profil, atau privasinya disembunyikan.`,
      mentions: isSelf ? [] : [target],
    }, { quoted: msg });
  }
  let buf;
  try {
    const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 30000, headers: { 'User-Agent': 'Mozilla/5.0' } });
    buf = Buffer.from(res.data);
  } catch (e) {
    console.error('[getpp] gagal download foto profil:', e.message);
    return sock.sendMessage(jid, {
      text: `❌ Foto profil ${isSelf ? 'kamu' : who} ketemu tapi gagal diunduh (${String(e.message).slice(0, 100)}). Coba lagi ya.`,
      mentions: isSelf ? [] : [target],
    }, { quoted: msg });
  }
  await sock.sendMessage(jid, {
    image: buf,
    caption: `🖼️ Foto profil ${isSelf ? 'kamu' : who}`,
    mentions: isSelf ? [] : [target],
  }, { quoted: msg });
}

module.exports = { cmdGetPP, resolveTarget };
