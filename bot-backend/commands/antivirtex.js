const { getGroupSettings, setGroupSetting } = require('../lib/store');
const { isAdminOf, parseToggle } = require('../lib/groupUtils');
const { handleViolation } = require('../lib/moderation');
const { getText } = require('../lib/helpers');

// ============================================================================
// Anti-virtex: hapus pesan teks virus/bug yang bisa bikin WhatsApp crash.
// Deteksi (salah satu cukup):
//   (a) pesan lebih dari 4000 karakter
//   (b) karakter yang sama berulang 200+ kali berturut-turut
//   (c) karakter tak terlihat/zero-width > 100 buah, atau > 10% isi pesan
//   (d) combining marks (teks zalgo) > 300
// Pesan panjang yang LEGIT (teks biasa 1000-3000 karakter tanpa pola di
// atas) HARUS lolos — ambang di atas sengaja longgar supaya tidak ada
// false positive. Tidak ada kick, cuma hapus + peringatan singkat.
// Penindakan (hapus, admin kebal + info diagnostik 1x/10 menit,
// bot bukan admin, pesan jujur kalau hapus gagal) dipakai ulang dari
// lib/moderation.js handleViolation — sama seperti antitagsw/antilink.
// ============================================================================

const MAX_LEN = 4000;
const MAX_REPEAT = 200;
const MAX_INVISIBLE = 100;
const INVISIBLE_RATIO = 0.10;
const MIN_INVISIBLE_RATIO = 10; // rasio baru dihitung kalau >= 10 buah,
                                // supaya 1-2 ZWNJ di kata bahasa lain tidak kena
const MAX_COMBINING = 300;

// Karakter tak terlihat yang dipakai teks virus untuk menyembunyikan isi
// / merusak render. U+200D (zero-width joiner) SENGAJA tidak dihitung —
// itu dipakai emoji gabungan yang sah (mis. 👨‍👩‍👧).
const INVISIBLE_RE = /[\u200B\u200C\u200E\u200F\uFEFF\u2060\u180E]/g;
const REPEAT_RE = /(.)\1{199,}/u;
const COMBINING_RE = /\p{M}/gu;

function countMatches(re, text) {
  re.lastIndex = 0;
  let n = 0;
  while (re.exec(text)) n++;
  return n;
}

function isVirtex(text) {
  if (!text) return false;
  const len = [...text].length; // hitung per karakter, bukan per unit UTF-16
  // (a) pesan sangat panjang
  if (len > MAX_LEN) return true;
  // (b) karakter sama berulang 200+ kali berturut-turut
  if (REPEAT_RE.test(text)) return true;
  // (c) karakter tak terlihat: > 100 buah, atau > 10% isi pesan
  const inv = countMatches(INVISIBLE_RE, text);
  if (inv > MAX_INVISIBLE) return true;
  if (inv >= MIN_INVISIBLE_RATIO && inv / len > INVISIBLE_RATIO) return true;
  // (d) combining marks berlebih (teks zalgo)
  if (countMatches(COMBINING_RE, text) > MAX_COMBINING) return true;
  return false;
}

async function cmdAntiVirtex(sock, msg, jid, senderJid, argText) {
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
    const now = s.antivirtex ? 'AKTIF (pesan virtex dihapus)' : 'nonaktif';
    return sock.sendMessage(
      jid,
      { text: `Contoh:\n*.antivirtex on*  → hapus pesan virtex\n*.antivirtex off*\n\nStatus sekarang: ${now}` },
      { quoted: msg }
    );
  }
  setGroupSetting(jid, 'antivirtex', mode === 'on');
  const info =
    mode === 'on'
      ? 'Pesan teks virus (terlalu panjang, karakter berulang, karakter tak terlihat, atau teks zalgo) akan dihapus. Tidak ada kick.'
      : '';
  await sock.sendMessage(
    jid,
    { text: `✅ Anti virtex di-${mode === 'on' ? 'aktifkan' : 'matikan'}.\n${info}${mode === 'on' ? '\n_Bot harus jadi admin grup. Admin grup tidak kena — cara tes: kirim virtex dari akun member biasa (bukan admin)._ ' : ''}`.trim() },
    { quoted: msg }
  );
}

// Dipanggil untuk setiap pesan masuk di grup (di-hook di commandHandler
// tepat setelah antitagsw/antilink). Mengembalikan true kalau pesannya
// ditangani (dihapus).
async function checkAntiVirtex(sock, msg, jid, senderJid, text) {
  if (!jid.endsWith('@g.us')) return false;
  if (msg.key && msg.key.fromMe) return false;
  if (!getGroupSettings(jid).antivirtex) return false;
  // Baca ulang teks dari pesan (caption foto/video/dokumen ikut kebaca),
  // jangan cuma andalkan argumen `text` dari pemanggil.
  const body = (text && String(text).trim()) || getText(msg) || '';
  if (!body) return false;
  if (!isVirtex(body)) return false;
  console.log('[antivirtex] teks virus terdeteksi dari', senderJid, 'di grup', jid);
  return handleViolation(sock, msg, jid, senderJid, 'antivirtex', 'mengirim teks virus/virtex');
}

module.exports = { cmdAntiVirtex, checkAntiVirtex, isVirtex };
