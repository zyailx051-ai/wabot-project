const { userPart } = require('../lib/groupUtils');

// .khodam — khodam acak dari daftar lokal. Tanpa API.
const KHODAM = [
  'Khodam Macan Putih',
  'Khodam Naga Biru',
  'Khodam Harimau Sumatera',
  'Khodam Siluman Ular',
  'Khodam Buto Ijo',
  'Khodam Kuntilanak Cantik',
  'Khodam Pocong Gaul',
  'Khodam Genderuwo Baik Hati',
  'Khodam Tuyul Rajin',
  'Khodam Jin Kopi Pahit',
  'Khodam Siluman Kucing Oren',
  'Khodam Garuda Sakti',
  'Khodam Banteng Merah',
  'Khodam Ular Naga Emas',
  'Khodam Singa Padang Pasir',
  'Khodam Elang Jawa',
  'Khodam Kuda Sembrani',
  'Khodam Buaya Putih',
  'Khodam Ikan Lele Raksasa',
  'Khodam Monyet Sakti',
  'Khodam Semar Mesem',
  'Khodam Dewi Bulan',
  'Khodam Penunggu Warung Kopi',
  'Khodam Bayangan Hitam',
  'Khodam Serigala Putih',
  'Khodam Gajah Mada',
  'Khodam Srikandi Pemberani',
  'Khodam Nyai Roro Kidul',
  'Khodam Anak Indigo',
  'Khodam Robot AI',
  'Khodam Ayam Jago Kampung',
  'Khodam Kodok Sakti',
];

function pickKhodam() {
  return KHODAM[Math.floor(Math.random() * KHODAM.length)];
}

function resolveTarget(msg, senderJid) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  if (ctx?.participant) return ctx.participant;
  const mentioned = ctx?.mentionedJid || [];
  if (mentioned.length) return mentioned[0];
  return senderJid;
}

async function cmdKhodam(sock, msg, jid, senderJid) {
  const target = resolveTarget(msg, senderJid);
  const isSelf = userPart(target) === userPart(senderJid);
  const khodam = pickKhodam();
  await sock.sendMessage(jid, {
    text: `🔮 *CEK KHODAM*\n\n${isSelf ? 'Khodam kamu' : `Khodam @${userPart(target)}`} adalah:\n\n*${khodam}* 👻\n\n_${isSelf ? 'Jaga dia baik-baik ya' : 'Hati-hati, khodamnya serem'} 😄_`,
    mentions: isSelf ? [] : [target],
  }, { quoted: msg });
}

module.exports = { cmdKhodam, pickKhodam, KHODAM, resolveTarget };
