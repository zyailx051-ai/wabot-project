// Penindakan pelanggaran untuk antilink & antitagsw.
//  - tanpa --warn : antilink = hapus + langsung kick, antitagsw = hapus saja
//  - dengan --warn: hapus + peringatan, pelanggaran ke-3 = kick
// Kebal: admin grup, pemilik grup, dan bot sendiri.
// Bot harus jadi admin grup, kalau bukan admin bot hanya bisa memberi tahu
// (tidak bisa menghapus / mengeluarkan).
const { getGroupSettings, addWarn, resetWarn } = require('./store');
const { userPart, findParticipant, isAdminOf, botIsAdmin, isBotJid, isOwnerOf } = require('./groupUtils');

const MAX_WARN = 3;
const lastNotice = new Map(); // supaya info "bot bukan admin" tidak membanjiri grup
const lastAdminSkip = new Map(); // info "admin kebal" — maks 1x per 10 menit per grup+fitur

async function handleViolation(sock, msg, jid, senderJid, kind, reason) {
  const tag = `[${kind}]`;
  const warnMode = !!getGroupSettings(jid)[kind + 'Warn'];

  // Bot sendiri tidak pernah ditindak (mis. bot kirim link hasil downloader).
  if (isBotJid(sock, senderJid)) return false;
  if (msg.key && msg.key.fromMe) return false;

  let meta;
  try {
    meta = await sock.groupMetadata(jid);
  } catch (e) {
    console.error(tag, 'gagal ambil data grup:', e.message);
    return false;
  }

  if (isAdminOf(meta, senderJid) || isOwnerOf(meta, senderJid)) {
    console.log(tag, 'dilewati: pengirim adalah admin/pemilik grup', userPart(senderJid));
    // Beri tahu grup (dibatasi 1x/10 menit) supaya fitur tidak terlihat
    // mati saat yang dites adalah akun admin sendiri: deteksi jalan,
    // tapi admin memang kebal moderasi. Tes dari akun member biasa.
    const now = Date.now();
    const key = `${jid}:${kind}:adminskip`;
    if (now - (lastAdminSkip.get(key) || 0) > 600000) {
      lastAdminSkip.set(key, now);
      await sock.sendMessage(jid, {
        text: `ℹ️ Terdeteksi ${reason} dari @${userPart(senderJid)}, tapi admin grup kebal moderasi jadi pesannya tidak dihapus.\nFitur ${kind} aktif dan deteksinya jalan — untuk melihat penghapusan, tes dari akun member biasa (bukan admin).`,
        mentions: [senderJid],
      }).catch(() => {});
    }
    return false;
  }

  const say = (text) => sock.sendMessage(jid, { text, mentions: [senderJid] }).catch(() => {});
  const who = '@' + userPart(senderJid);

  if (!botIsAdmin(sock, meta)) {
    console.log(tag, 'bot BUKAN admin grup, tidak bisa menghapus pesan');
    const now = Date.now();
    if (now - (lastNotice.get(jid) || 0) > 60000) {
      lastNotice.set(jid, now);
      await sock.sendMessage(jid, {
        text: `⚠️ ${reason}, tapi bot belum jadi *admin grup* jadi tidak bisa menghapus pesan atau mengeluarkan member. Jadikan bot admin dulu ya.`,
      }).catch(() => {});
    }
    return true;
  }

  // Hapus pesan pelanggar. Normalisasi remoteJid ke grup: pesan tag
  // status kadang datang dengan remoteJid 'status@broadcast', kalau
  // tidak dinormalisasi hapusnya gagal diam-diam.
  // Catat apakah hapus berhasil — jangan klaim "dihapus" kalau ternyata
  // gagal (mis. pesan sistem/status yang memang tidak bisa dihapus).
  let deleted = false;
  try {
    const delKey = { ...msg.key, remoteJid: jid };
    await sock.sendMessage(jid, { delete: delKey });
    deleted = true;
  } catch (e) {
    console.error(tag, 'gagal menghapus pesan:', e.message);
  }
  const delTxt = deleted ? 'pesan dihapus' : 'pesan TIDAK bisa dihapus (kemungkinan ini pesan sistem yang tidak bisa dihapus siapa pun)';

  const kick = async () => {
    const target = findParticipant(meta, senderJid)?.id || senderJid;
    await sock.groupParticipantsUpdate(jid, [target], 'remove');
  };

  if (!warnMode) {
    if (kind === 'antilink') {
      try {
        await kick();
        await say(`🚫 ${who} ${reason}, ${delTxt} dan member dikeluarkan.`);
      } catch (e) {
        console.error(tag, 'gagal kick:', e.message);
        await say(`🚫 ${who} ${reason}, ${delTxt}.`);
      }
    } else {
      await say(`🚫 ${who} ${reason}, ${delTxt}.`);
    }
    return true;
  }

  const user = userPart(senderJid);
  const count = addWarn(jid, kind, user);
  if (count >= MAX_WARN) {
    resetWarn(jid, kind, user);
    try {
      await kick();
      await say(`🚫 ${who} sudah melanggar ${MAX_WARN}x (${reason}), dikeluarkan dari grup. (${delTxt}.)`);
    } catch (e) {
      console.error(tag, 'gagal kick:', e.message);
      await say(`🚫 ${who} sudah melanggar ${MAX_WARN}x tapi gagal dikeluarkan. (${delTxt}.)`);
    }
  } else {
    await say(`⚠️ ${who} ${reason}, ${delTxt}.\nPeringatan *${count}/${MAX_WARN}*. Pelanggaran ke-${MAX_WARN} = dikeluarkan.`);
  }
  return true;
}

module.exports = { handleViolation, MAX_WARN };
                                 
