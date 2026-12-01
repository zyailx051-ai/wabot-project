const { getGroupSettings, setGroupSetting } = require('../lib/store');
const { userPart, findParticipant, isAdminOf, botIsAdmin, isBotJid, isOwnerOf, parseToggle } = require('../lib/groupUtils');

// ============================================================================
// Anti-spam: member yang kirim >6 pesan dalam 10 detik → pesan-pesan
// lebihnya dihapus + 1 peringatan singkat (tanpa kick).
// Admin/owner kebal + info diagnostik maks 1x/10 menit per grup (pola
// lib/moderation.js). State rate-limit di memori (Map per grup+user),
// dibersihkan berkala. Bot harus jadi admin grup untuk bisa menghapus.
// ============================================================================

const WINDOW_MS = 10000;
const MAX_MSGS = 6;
const WARN_COOLDOWN_MS = 30000; // peringatan maks 1x/30 detik per user

const buckets = new Map(); // "jid:user" -> [timestamp, ...]
const lastWarn = new Map(); // "jid:user" -> timestamp peringatan terakhir
const lastAdminSkip = new Map(); // "jid:antispam:adminskip" -> timestamp
const lastNotice = new Map(); // jid -> timestamp info "bot bukan admin"

function pruneBuckets() {
  const cutoff = Date.now() - WINDOW_MS;
  for (const [key, times] of buckets) {
    const fresh = times.filter((t) => t > cutoff);
    if (fresh.length) buckets.set(key, fresh);
    else buckets.delete(key);
  }
}

// Bersihkan berkala supaya Map tidak membesar selamanya. unref() supaya
// timer ini tidak menahan proses bot saat shutdown.
const _pruneTimer = setInterval(pruneBuckets, 60000);
if (typeof _pruneTimer.unref === 'function') _pruneTimer.unref();

async function cmdAntiSpam(sock, msg, jid, senderJid, argText) {
  if (!jid.endsWith('@g.us')) {
    return sock.sendMessage(jid, { text: 'Perintah ini cuma bisa dipakai di dalam grup.' }, { quoted: msg });
  }
  const meta = await sock.groupMetadata(jid);
  if (!isAdminOf(meta, senderJid)) {
    return sock.sendMessage(jid, { text: '❌ Cuma admin grup yang boleh pakai perintah ini.' }, { quoted: msg });
  }
  const { mode } = parseToggle(argText);
  if (!mode) {
    const s = getGroupSettings(jid);
    const now = s.antispam ? 'AKTIF (lebih dari 6 pesan/10 detik dihapus)' : 'nonaktif';
    return sock.sendMessage(
      jid,
      { text: `Contoh:\n*.antispam on*  → hapus pesan spam\n*.antispam off*\n\nStatus sekarang: ${now}` },
      { quoted: msg }
    );
  }
  setGroupSetting(jid, 'antispam', mode === 'on');
  await sock.sendMessage(
    jid,
    { text: `✅ Anti spam di-${mode === 'on' ? 'aktifkan' : 'matikan'}.${mode === 'on' ? '\nMember yang kirim lebih dari 6 pesan dalam 10 detik: pesan lebihnya dihapus + 1 peringatan (tanpa kick).\n_Bot harus jadi admin grup. Admin grup tidak kena — cara tes: kirim spam dari akun member biasa (bukan admin)._ ' : ''}`.trim() },
    { quoted: msg }
  );
}

// Dipanggil untuk setiap pesan masuk di grup (di-hook di commandHandler
// tepat setelah antitagsw/antilink/antivirtex). Mengembalikan true kalau
// pesannya ditangani (dihapus).
async function checkAntiSpam(sock, msg, jid, senderJid) {
  if (!jid.endsWith('@g.us')) return false;
  if (msg.key && msg.key.fromMe) return false;
  if (isBotJid(sock, senderJid)) return false;
  if (!getGroupSettings(jid).antispam) return false;

  const now = Date.now();
  const key = `${jid}:${userPart(senderJid)}`;
  const times = (buckets.get(key) || []).filter((t) => now - t < WINDOW_MS);
  times.push(now);
  buckets.set(key, times);
  if (times.length <= MAX_MSGS) return false;

  console.log('[antispam] spam terdeteksi dari', senderJid, 'di grup', jid, `(${times.length} pesan/10 detik)`);

  let meta;
  try {
    meta = await sock.groupMetadata(jid);
  } catch (e) {
    console.error('[antispam] gagal ambil data grup:', e.message);
    return false;
  }

  if (isAdminOf(meta, senderJid) || isOwnerOf(meta, senderJid)) {
    console.log('[antispam] dilewati: pengirim adalah admin/pemilik grup', userPart(senderJid));
    const k = `${jid}:antispam:adminskip`;
    if (now - (lastAdminSkip.get(k) || 0) > 600000) {
      lastAdminSkip.set(k, now);
      await sock.sendMessage(jid, {
        text: `ℹ️ Terdeteksi spam dari @${userPart(senderJid)}, tapi admin grup kebal moderasi jadi pesannya tidak dihapus.\nFitur antispam aktif dan deteksinya jalan — untuk melihat penghapusan, tes dari akun member biasa (bukan admin).`,
        mentions: [senderJid],
      }).catch(() => {});
    }
    return false;
  }

  if (!botIsAdmin(sock, meta)) {
    console.log('[antispam] bot BUKAN admin grup, tidak bisa menghapus pesan');
    if (now - (lastNotice.get(jid) || 0) > 60000) {
      lastNotice.set(jid, now);
      await sock.sendMessage(jid, {
        text: '⚠️ Terdeteksi spam, tapi bot belum jadi *admin grup* jadi tidak bisa menghapus pesan. Jadikan bot admin dulu ya.',
      }).catch(() => {});
    }
    return true;
  }

  let deleted = false;
  try {
    const delKey = { ...msg.key, remoteJid: jid };
    await sock.sendMessage(jid, { delete: delKey });
    deleted = true;
  } catch (e) {
    console.error('[antispam] gagal menghapus pesan:', e.message);
  }

  // Peringatan singkat, maks 1x/30 detik per user supaya grup tidak banjir.
  if (now - (lastWarn.get(key) || 0) > WARN_COOLDOWN_MS) {
    lastWarn.set(key, now);
    const delTxt = deleted ? 'pesan lebihnya dihapus' : 'pesan lebihnya TIDAK bisa dihapus';
    await sock.sendMessage(jid, {
      text: `⚠️ @${userPart(senderJid)} jangan spam ya, ${delTxt}. Kirim pelan-pelan aja.`,
      mentions: [senderJid],
    }).catch(() => {});
  }
  return true;
}

module.exports = { cmdAntiSpam, checkAntiSpam, WINDOW_MS, MAX_MSGS, _test: { buckets, lastWarn, lastAdminSkip, lastNotice, pruneBuckets } };
