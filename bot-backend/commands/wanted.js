const axios = require('axios');
const { userPart } = require('../lib/groupUtils');
const lidmap = require('../lib/lidmap');
const { resolveTarget } = require('./getpp');

// .wanted — foto profil target jadi poster buronan.
// API gratis Popcat (tanpa key), dites live dari VM 2026-12-01:
//   GET https://api.popcat.xyz/wanted?image=<url> → HTTP 200 image/png 807 KB.
// Kalau API gagal, balas jujur — jangan kirim gambar rusak.
function buildWantedUrl(imageUrl) {
  return 'https://api.popcat.xyz/wanted?image=' + encodeURIComponent(imageUrl);
}

async function getProfilePictureUrl(sock, target) {
  const tries = [target];
  if (/@lid$/.test(target)) {
    const pn = lidmap.toPN(target);
    if (pn && userPart(pn) !== userPart(target)) tries.push(pn);
  }
  for (const t of tries) {
    try {
      const url = await sock.profilePictureUrl(t, 'image');
      if (url) return url;
    } catch (e) { /* coba berikutnya */ }
  }
  return null;
}

async function cmdWanted(sock, msg, jid, senderJid, deps = {}) {
  const target = resolveTarget(msg, senderJid);
  const who = '@' + userPart(target);
  const isSelf = userPart(target) === userPart(senderJid);

  const ppUrl = await getProfilePictureUrl(sock, target);
  if (!ppUrl) {
    return sock.sendMessage(jid, {
      text: `❌ Foto profil ${isSelf ? 'kamu' : who} tidak bisa diambil, jadi poster buronannya tidak bisa dibuat. Kemungkinan orangnya tidak pasang foto profil, atau privasinya disembunyikan.`,
      mentions: isSelf ? [] : [target],
    }, { quoted: msg });
  }

  const fetchFn = deps.fetcher || (async (url) => {
    const res = await axios.get(url, {
      responseType: 'arraybuffer',
      timeout: 30000,
      headers: { 'User-Agent': 'Mozilla/5.0' },
      validateStatus: () => true,
    });
    if (res.status !== 200) return null;
    if (!String(res.headers['content-type'] || '').startsWith('image/')) return null;
    return Buffer.from(res.data);
  });

  let buf = null;
  try {
    buf = await fetchFn(buildWantedUrl(ppUrl));
  } catch (e) {
    console.error('[wanted] API Popcat gagal:', e.message);
    buf = null;
  }
  if (!buf || buf.length < 100) {
    return sock.sendMessage(jid, {
      text: `❌ Poster buronan ${isSelf ? 'kamu' : who} gagal dibuat — layanan gambarnya lagi bermasalah. Coba lagi nanti ya.`,
      mentions: isSelf ? [] : [target],
    }, { quoted: msg });
  }
  await sock.sendMessage(jid, {
    image: buf,
    caption: `🚨 *WANTED* 🚨\n\n${isSelf ? 'Kamu' : who} dicari! Hadiah: *sebungkus mie instan* 🍜`,
    mentions: isSelf ? [] : [target],
  }, { quoted: msg });
}

module.exports = { cmdWanted, buildWantedUrl, getProfilePictureUrl };
