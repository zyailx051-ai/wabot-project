const { getGroupSettings, setGroupSetting } = require('../lib/store');
const { isAdminOf, parseToggle } = require('../lib/groupUtils');
const { handleViolation, MAX_WARN } = require('../lib/moderation');

// ============================================================================
// Kenapa antitagsw lama tidak berfungsi sama sekali?
// 1. baileysConn.js membuang SEMUA pesan remoteJid 'status@broadcast'
//    sebelum sampai ke handler. Padahal notifikasi "grup ini di-tag di
//    status" dari WhatsApp justru sering datang lewat jalur itu, dengan
//    grup tujuan tersimpan di dalam isi pesan (groupJid / groupMentions).
//    Jadi checkAntiTagSw tidak pernah dipanggil untuk pesan itu.
// 2. isStatusMention lama hanya menjelajah key yang diakhiri "Message"
//    dan hanya mengenali key groupStatusMention / protocolMessage type 25.
//    Padahal tag SW juga bisa muncul sebagai:
//      - messageContextInfo.groupMentions / contextInfo.groupMentions
//      - mentionedJid berisi 'status@broadcast'
//      - quotedMessage berisi status mention
//      - groupStatusMentionMessage / statusMentionMessage di dalam
//        ephemeralMessage / viewOnceMessage
//    Semua jalur itu terlewat, jadi pesan lolos begitu saja.
// Perbaikan: jelajahi SELURUH objek pesan (semua key, bukan cuma *Message),
// cari groupMentions / statusMention / groupStatusMention / mentionedJid
// status@broadcast, dan di baileysConn pesan status yang menyebut grup
// dialihkan ke grup tujuannya, bukan dibuang.
// ============================================================================

// Jelajahi objek pesan secara rekursif (semua key + array, anti-siklus).
function walk(node, visit, depth = 0, seen = new Set()) {
  if (!node || typeof node !== 'object' || depth > 6 || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const v of node) walk(v, visit, depth + 1, seen);
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    visit(key, value, node);
    if (value && typeof value === 'object') walk(value, visit, depth + 1, seen);
  }
}

// Pesan "orang ini nge-tag grup di statusnya" punya tipe khusus di WhatsApp
// (groupStatusMentionMessage, atau protocolMessage bertipe STATUS_MENTION_MESSAGE).
function isStatusMention(message, depth = 0) {
  if (!message || typeof message !== 'object') return false;
  let found = false;
  walk(message, (key, value) => {
    if (found) return;
    if (/groupStatusMention|statusMention/i.test(key)) found = true;
    // groupMentions di messageContextInfo / contextInfo: grup disebut di status
    if (key === 'groupMentions' && Array.isArray(value) && value.length) found = true;
    // mentionedJid berisi status@broadcast = pesan ini terikat ke status
    if (key === 'mentionedJid' && Array.isArray(value) && value.some((j) => String(j) === 'status@broadcast')) found = true;
    // protocolMessage type 25 / 'STATUS_MENTION_MESSAGE'
    if (key === 'protocolMessage' && value && (value.type === 25 || value.type === '25' || value.type === 'STATUS_MENTION_MESSAGE')) found = true;
    if (typeof value === 'string' && /STATUS_MENTION_MESSAGE/i.test(value)) found = true;
  });
  return found;
}

// Ambil JID grup yang di-tag di status (kalau ada), dari groupMentions,
// groupStatusMentionMessage.groupJid, atau contextInfo. Return null kalau
// pesan ini bukan tag SW ke grup.
function getGroupStatusMentionTarget(message) {
  if (!message || typeof message !== 'object') return null;
  let target = null;
  walk(message, (key, value) => {
    if (target) return;
    if (key === 'groupMentions' && Array.isArray(value) && value.length) {
      const g = value[0]?.groupJid || value[0]?.groupId || value[0];
      if (typeof g === 'string' && g.endsWith('@g.us')) target = g;
    }
    if ((key === 'groupStatusMentionMessage' || key === 'statusMentionMessage') && value && typeof value === 'object') {
      const g = value.groupJid || value.groupId;
      if (typeof g === 'string' && g.endsWith('@g.us')) target = g;
    }
    if (key === 'groupJid' && typeof value === 'string' && value.endsWith('@g.us')) target = value;
  });
  return target;
}

// Tipe pesan biasa, tidak perlu dicatat di log
const COMMON = new Set([
  'conversation', 'extendedTextMessage', 'imageMessage', 'videoMessage', 'audioMessage',
  'stickerMessage', 'documentMessage', 'contactMessage', 'locationMessage', 'reactionMessage',
  'pollCreationMessage', 'pollUpdateMessage', 'messageContextInfo', 'senderKeyDistributionMessage',
  'ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'documentWithCaptionMessage',
  'protocolMessage', 'editedMessage', 'liveLocationMessage', 'contactsArrayMessage',
]);
const seenUnknown = new Set();

// Bantu diagnosa: catat sekali saja tiap tipe pesan yang tidak biasa (lihat di log Railway)
function logUnknown(message) {
  for (const key of Object.keys(message || {})) {
    if (COMMON.has(key) || seenUnknown.has(key)) continue;
    if (seenUnknown.size > 50) return;
    seenUnknown.add(key);
    console.log('[antitagsw] tipe pesan tidak umum diterima:', key);
  }
}

async function cmdAntiTagSw(sock, msg, jid, senderJid, argText) {
  if (!jid.endsWith('@g.us')) {
    return sock.sendMessage(jid, { text: 'Perintah ini cuma bisa dipakai di dalam grup.' }, { quoted: msg });
  }
  const meta = await sock.groupMetadata(jid);
  if (!isAdminOf(meta, senderJid)) {
    return sock.sendMessage(jid, { text: '❌ Cuma admin grup yang boleh pakai perintah ini.' }, { quoted: msg });
  }
  const { mode, warn } = parseToggle(argText);
  if (!mode) {
    const s = getGroupSettings(jid);
    const now = s.antitagsw ? (s.antitagswWarn ? `AKTIF + warn (${MAX_WARN}x = kick)` : 'AKTIF (hapus pesan saja)') : 'nonaktif';
    return sock.sendMessage(
      jid,
      { text: `Contoh:\n*.antitagsw on*  → hapus pesannya\n*.antitagsw on --warn*  → peringatan, ${MAX_WARN}x melanggar = dikeluarkan\n*.antitagsw off*\n\nStatus sekarang: ${now}` },
      { quoted: msg }
    );
  }
  setGroupSetting(jid, 'antitagsw', mode === 'on');
  setGroupSetting(jid, 'antitagswWarn', mode === 'on' && warn);
  const info =
    mode === 'on'
      ? warn
        ? `Mode *warn*: melanggar ${MAX_WARN}x = dikeluarkan.`
        : 'Pesannya akan dihapus.'
      : '';
  await sock.sendMessage(
    jid,
    { text: `✅ Anti tag status di-${mode === 'on' ? 'aktifkan' : 'matikan'}.\n${info}${mode === 'on' ? '\n_Bot harus jadi admin grup. Admin grup tidak kena — cara tes: tag grup dari status akun member biasa (bukan admin)._ ' : ''}`.trim() },
    { quoted: msg }
  );
}

// Dipanggil untuk setiap pesan masuk di grup. Mengembalikan true kalau pesannya ditangani.
// jid boleh 'status@broadcast' (dari baileysConn yang belum dialihkan) —
// grup tujuan dicari dari isi pesan, dan handleViolation dipanggil dengan
// JID grup itu.
async function checkAntiTagSw(sock, msg, jid, senderJid) {
  // Turunkan grup tujuan kalau pesan datang lewat status@broadcast.
  let groupJid = jid;
  if (jid === 'status@broadcast') {
    groupJid = getGroupStatusMentionTarget(msg.message) || null;
    if (!groupJid) return false;
  }
  if (!groupJid.endsWith('@g.us')) return false;
  if (msg.key.fromMe) return false;
  const on = !!getGroupSettings(groupJid).antitagsw;
  if (!isStatusMention(msg.message)) {
    if (on) logUnknown(msg.message);
    return false;
  }
  console.log('[antitagsw] terdeteksi tag status dari', senderJid, 'di grup', groupJid, '| fitur aktif:', on);
  if (!on) return false;
  return handleViolation(sock, msg, groupJid, senderJid, 'antitagsw', 'terdeteksi tag grup lewat status');
}

module.exports = { cmdAntiTagSw, checkAntiTagSw, isStatusMention, getGroupStatusMentionTarget };
          
