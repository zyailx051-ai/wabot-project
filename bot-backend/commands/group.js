const { setGroupSetting, getGroupSettings } = require('../lib/store');
const { downloadQuotedOrDirectMedia, getText } = require('../lib/helpers');
const { isAdminOf, parseToggle } = require('../lib/groupUtils');
const { handleViolation, MAX_WARN } = require('../lib/moderation');
const axios = require('axios');
const { proto, generateWAMessageContent, generateMessageID } = require('@whiskeysockets/baileys');
const crypto = require('crypto');
const { makeCard } = require('./welcomecard');
const lidmap = require('../lib/lidmap');

async function isSenderAdmin(sock, jid, senderJid) {
  // Dulu: cocokkan p.id === senderJid persis. Itu gagal kalau pengirim
  // datang sebagai @lid sementara daftar peserta berisi @s.whatsapp.net
  // (atau sebaliknya) — admin jadi tidak dikenali. Sekarang pakai
  // isAdminOf yang membandingkan nomornya saja (lihat lib/groupUtils.js).
  const meta = await sock.groupMetadata(jid);
  return isAdminOf(meta, senderJid);
}

async function requireGroupAdmin(sock, msg, jid, senderJid) {
  if (!jid.endsWith('@g.us')) {
    await sock.sendMessage(jid, { text: 'Perintah ini cuma bisa dipakai di dalam grup.' }, { quoted: msg });
    return false;
  }
  const ok = await isSenderAdmin(sock, jid, senderJid);
  if (!ok) {
    await sock.sendMessage(jid, { text: '❌ Cuma admin grup yang boleh pakai perintah ini.' }, { quoted: msg });
    return false;
  }
  return true;
}

function getMentionedOrQuoted(msg) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo;
  const mentioned = ctx?.mentionedJid || [];
  if (mentioned.length) return mentioned;
  if (ctx?.participant) return [ctx.participant];
  return [];
}

async function cmdKick(sock, msg, jid, senderJid) {
  if (!(await requireGroupAdmin(sock, msg, jid, senderJid))) return;
  const targets = getMentionedOrQuoted(msg);
  if (!targets.length) return sock.sendMessage(jid, { text: 'Tag atau reply orang yang mau dikeluarkan. Contoh: *.kick @user*' }, { quoted: msg });
  await sock.groupParticipantsUpdate(jid, targets, 'remove');
  await sock.sendMessage(jid, { text: '✅ Berhasil mengeluarkan member.' }, { quoted: msg });
}

async function cmdAdd(sock, msg, jid, senderJid, text) {
  if (!(await requireGroupAdmin(sock, msg, jid, senderJid))) return;
  const number = text.replace(/[^0-9]/g, '');
  if (!number) return sock.sendMessage(jid, { text: 'Contoh: *.add 628xxxxxxxxxx*' }, { quoted: msg });
  const targetJid = number + '@s.whatsapp.net';
  await sock.groupParticipantsUpdate(jid, [targetJid], 'add');
  await sock.sendMessage(jid, { text: '✅ Berhasil menambahkan member.' }, { quoted: msg });
}

async function cmdPromote(sock, msg, jid, senderJid) {
  if (!(await requireGroupAdmin(sock, msg, jid, senderJid))) return;
  const targets = getMentionedOrQuoted(msg);
  if (!targets.length) return sock.sendMessage(jid, { text: 'Tag/reply orang yang mau dijadikan admin.' }, { quoted: msg });
  await sock.groupParticipantsUpdate(jid, targets, 'promote');
  await sock.sendMessage(jid, { text: '✅ Berhasil menjadikan admin.' }, { quoted: msg });
}

async function cmdDemote(sock, msg, jid, senderJid) {
  if (!(await requireGroupAdmin(sock, msg, jid, senderJid))) return;
  const targets = getMentionedOrQuoted(msg);
  if (!targets.length) return sock.sendMessage(jid, { text: 'Tag/reply admin yang mau diturunkan.' }, { quoted: msg });
  await sock.groupParticipantsUpdate(jid, targets, 'demote');
  await sock.sendMessage(jid, { text: '✅ Berhasil menurunkan admin.' }, { quoted: msg });
}

async function cmdHidetag(sock, msg, jid, senderJid, text) {
  if (!(await requireGroupAdmin(sock, msg, jid, senderJid))) return;
  const meta = await sock.groupMetadata(jid);
  const mentions = meta.participants.map((p) => p.id);
  await sock.sendMessage(jid, { text: text || '📢 Pengumuman', mentions }, { quoted: msg });
}

async function cmdAntilink(sock, msg, jid, senderJid, text) {
  if (!(await requireGroupAdmin(sock, msg, jid, senderJid))) return;
  // Dulu: cuma terima persis "on"/"off", jadi ".antilink on --warn"
  // ditolak, dan mode warn tidak pernah tersimpan (moderation.js membaca
  // key 'antilinkWarn' yang tidak pernah diisi siapa pun).
  const { mode, warn } = parseToggle(text);
  if (!mode) {
    const s = getGroupSettings(jid);
    const now = s.antilink ? (s.antilinkWarn ? `AKTIF + warn (${MAX_WARN}x = kick)` : 'AKTIF (hapus + kick)') : 'nonaktif';
    return sock.sendMessage(
      jid,
      { text: `Contoh: *.antilink on*  → hapus + kick\n*.antilink on --warn*  → peringatan, ${MAX_WARN}x melanggar = dikeluarkan\n*.antilink off*\n\nStatus sekarang: ${now}\nLink sosmed (IG, TikTok, YouTube, WA, dll) TIDAK dihapus, cuma link aneh yang dihapus.` },
      { quoted: msg }
    );
  }
  setGroupSetting(jid, 'antilink', mode === 'on');
  setGroupSetting(jid, 'antilinkWarn', mode === 'on' && warn);
  const info = mode === 'on' ? (warn ? `Mode *warn*: melanggar ${MAX_WARN}x = dikeluarkan.` : 'Link aneh akan dihapus + pengirim dikeluarkan. Link sosmed tetap boleh.') : '';
  await sock.sendMessage(
    jid,
    { text: `✅ Antilink di-${mode === 'on' ? 'aktifkan' : 'matikan'}.\n${info}${mode === 'on' ? '\n_Bot harus jadi admin grup. Admin grup tidak kena — cara tes: kirim link aneh dari akun member biasa (bukan admin)._ ' : ''}`.trim() },
    { quoted: msg }
  );
}

async function cmdWelcome(sock, msg, jid, senderJid, text) {
  if (!(await requireGroupAdmin(sock, msg, jid, senderJid))) return;
  const mode = text.trim().toLowerCase();
  if (!['on', 'off'].includes(mode)) return sock.sendMessage(jid, { text: 'Contoh: *.welcome on* atau *.welcome off*' }, { quoted: msg });
  setGroupSetting(jid, 'welcome', mode === 'on');
  await sock.sendMessage(jid, { text: `✅ Welcome message di-${mode === 'on' ? 'aktifkan' : 'matikan'}.` }, { quoted: msg });
}

async function cmdGoodbye(sock, msg, jid, senderJid, text) {
  if (!(await requireGroupAdmin(sock, msg, jid, senderJid))) return;
  const mode = text.trim().toLowerCase();
  if (!['on', 'off'].includes(mode)) return sock.sendMessage(jid, { text: 'Contoh: *.goodbye on* atau *.goodbye off*' }, { quoted: msg });
  setGroupSetting(jid, 'goodbye', mode === 'on');
  await sock.sendMessage(jid, { text: `✅ Kartu goodbye di-${mode === 'on' ? 'aktifkan' : 'matikan'}.` }, { quoted: msg });
}

async function cmdSetWelcome(sock, msg, jid, senderJid, text) {
  if (!(await requireGroupAdmin(sock, msg, jid, senderJid))) return;
  const raw = (text || '').trim();
  // Dulu: ".setwelcome off" / ".setwelcome on" disimpan mentah sebagai
  // TEKS welcome ("off"/"on"), jadi welcome malah rusak. Sekarang
  // on/off ditangani dulu sebagai saklar, bukan sebagai teks.
  const lower = raw.toLowerCase();
  if (lower === 'off') {
    setGroupSetting(jid, 'welcome', false);
    return sock.sendMessage(jid, { text: '✅ Pesan welcome dimatikan. Teks custom tetap tersimpan, nyalakan lagi dengan *.setwelcome on* atau *.welcome on*.' }, { quoted: msg });
  }
  if (lower === 'on') {
    setGroupSetting(jid, 'welcome', true);
    const s = getGroupSettings(jid);
    return sock.sendMessage(jid, { text: `✅ Pesan welcome diaktifkan.\nTeks sekarang:\n${s.welcomeText || '👋 Selamat datang {user} di grup {namagrup}! Kamu member ke-{member} 🎉'}` }, { quoted: msg });
  }
  if (!raw) {
    const s = getGroupSettings(jid);
    return sock.sendMessage(
      jid,
      { text: `Status welcome: ${s.welcome ? 'AKTIF ✅' : 'MATI ❌'}\nTeks sekarang:\n${s.welcomeText || '(belum ada teks custom, pakai teks bawaan)'}\n\nContoh: *.setwelcome Halo {user}, selamat datang di {group}! Kamu member ke-{member}*\n\n*{user}* = tag member baru\n*{namagrup}* atau *{group}* = nama grup\n*{member}* = nomor urut member\n\n*.setwelcome on* = nyalakan\n*.setwelcome off* = matikan` },
      { quoted: msg }
    );
  }
  setGroupSetting(jid, 'welcomeText', raw);
  setGroupSetting(jid, 'welcome', true);
  await sock.sendMessage(jid, { text: '✅ Pesan welcome custom disimpan & diaktifkan.' }, { quoted: msg });
}

async function cmdSetDeskripsi(sock, msg, jid, senderJid, text) {
  if (!(await requireGroupAdmin(sock, msg, jid, senderJid))) return;
  if (!text.trim()) return sock.sendMessage(jid, { text: 'Contoh: *.setdeskripsi Grup ini untuk diskusi santai*' }, { quoted: msg });
  await sock.groupUpdateDescription(jid, text.trim());
  await sock.sendMessage(jid, { text: '✅ Deskripsi grup berhasil diubah.' }, { quoted: msg });
}

async function resolvePN(sock, p) {
  for (const c of [p.phoneNumber, p.jid, p.id]) if (lidmap.isPn(c)) return lidmap.norm(c);
  const known = lidmap.toPN(p.id);
  if (known) return known;
  try {
    const r = await sock.signalRepository?.lidMapping?.getPNForLID?.(p.id);
    if (r) return lidmap.norm(r);
  } catch (e) { /* belum ada pemetaan */ }
  return null;
}


// ===== Status Grup (groupStatusMessageV2 = field 103 di protobuf Message) =====
// Baileys resmi belum punya jalur kirim untuk ini, jadi kita sisipkan field 103 sendiri saat encode.
// Dibuat netral terhadap versi: kalau Baileys sudah punya field itu, tidak ada yang dobel.
if (!proto.Message.__gsPatched) {
  const origEncode = proto.Message.encode;
  proto.Message.encode = function (m, w) {
    const wr = origEncode.call(this, m, w);
    if (m && m.__groupStatusInner) {
      const innerBytes = origEncode.call(proto.Message, m.__groupStatusInner).finish();
      wr.uint32(826).fork().uint32(10).bytes(innerBytes).ldelim(); // 826 = (103 << 3) | 2
    }
    return wr;
  };
  proto.Message.__gsPatched = true;
}

async function sendGroupStatus(sock, groupJid, content) {
  const inner = await generateWAMessageContent(content, { upload: sock.waUploadToServer });
  inner.messageContextInfo = { ...(inner.messageContextInfo || {}), messageSecret: crypto.randomBytes(32) };
  const message = {
    messageContextInfo: { messageSecret: crypto.randomBytes(32) },
    __groupStatusInner: inner,
  };
  const messageId = generateMessageID();
  await sock.relayMessage(groupJid, message, {
    messageId,
    additionalNodes: [{ tag: 'meta', attrs: { is_group_status: 'true' } }],
  });
  return messageId;
}

async function cmdSwgc(sock, msg, jid, senderJid, captionText) {
  if (!jid.endsWith('@g.us')) {
    return sock.sendMessage(jid, { text: 'Perintah ini cuma bisa dipakai di dalam grup. Kirim/reply foto atau video dengan caption *.swgc*.' }, { quoted: msg });
  }
  const media = await downloadQuotedOrDirectMedia(msg);
  if (!media || (media.type !== 'imageMessage' && media.type !== 'videoMessage')) {
    return sock.sendMessage(jid, { text: 'Kirim/reply foto atau video dengan caption *.swgc* (bisa tambah teks: *.swgc halo semua*)' }, { quoted: msg });
  }
  const caption = (captionText || '').trim();
  const content = media.type === 'videoMessage' ? { video: media.buffer, caption } : { image: media.buffer, caption };

  // 1) Status Grup asli (tampil di grup, bukan di status pribadi bot)
  try {
    const id = await sendGroupStatus(sock, jid, content);
    console.log('[swgc] status grup terkirim, id:', id);
    return sock.sendMessage(jid, { text: '✅ Status Grup terkirim. Cek di grup ini (ikon status grup di atas daftar chat/info grup).' }, { quoted: msg });
  } catch (e) {
    console.error('[swgc] status grup gagal:', e.message);
    if (process.env.SWGC_FALLBACK !== '1') {
      return sock.sendMessage(jid, { text: '❌ Gagal posting Status Grup: ' + (e.message || 'tidak diketahui') + '\n\nPastikan nomor bot ada di grup ini dan fitur Status Grup sudah aktif di WhatsApp-nya.' }, { quoted: msg });
    }
  }

  // 2) Posting ke Status WA bot, ditujukan ke member grup.
  let meta;
  try {
    meta = await sock.groupMetadata(jid);
  } catch (e) {
    return sock.sendMessage(jid, { text: '❌ Gagal ambil daftar member grup.' }, { quoted: msg });
  }
  const mine = new Set([sock.user?.id, sock.user?.lid].filter(Boolean).map(lidmap.norm));
  const pnList = [];
  const lidList = [];
  for (const p of meta.participants) {
    if (mine.has(lidmap.norm(p.id)) || mine.has(lidmap.norm(p.phoneNumber)) || mine.has(lidmap.norm(p.lid))) continue;
    const pn = await resolvePN(sock, p);
    if (pn) { if (!mine.has(pn)) pnList.push(pn); }
    else if (lidmap.isLid(p.id)) lidList.push(lidmap.norm(p.id));
  }
  const uniq = (a) => [...new Set(a)];
  const pns = uniq(pnList);
  const lids = uniq(lidList);
  if (!pns.length && !lids.length) {
    return sock.sendMessage(jid, { text: '❌ Nggak ada member lain di grup ini buat jadi penerima status.' }, { quoted: msg });
  }

  // coba: semua (nomor + ID tersembunyi) -> hanya nomor -> hanya ID tersembunyi
  const attempts = [[...pns, ...lids], pns, lids].filter((l, i, arr) => l.length && arr.findIndex((x) => x.join() === l.join()) === i);
  let used = null;
  let lastErr = null;
  for (const list of attempts) {
    try {
      await sock.sendMessage('status@broadcast', content, { statusJidList: list, broadcast: true });
      used = list;
      break;
    } catch (e) {
      lastErr = e;
      console.error(`[swgc] gagal kirim status ke ${list.length} penerima:`, e.message);
    }
  }
  if (!used) return sock.sendMessage(jid, { text: '❌ Gagal posting status: ' + (lastErr?.message || 'tidak diketahui') }, { quoted: msg });

  let t = `✅ Status diposting & dikirim ke ${used.length} member grup.\n(Lihat di tab Pembaruan/Status.)`;
  const hidden = used.filter(lidmap.isLid).length;
  if (hidden) t += `\n\nℹ️ ${hidden} member memakai ID tersembunyi, mungkin belum menerima. Mereka otomatis dikenali setelah mengirim pesan di grup ini lalu coba *.swgc* lagi.`;
  return sock.sendMessage(jid, { text: t }, { quoted: msg });
}

async function cmdGroupOpenClose(sock, msg, jid, senderJid, mode) {
  if (!(await requireGroupAdmin(sock, msg, jid, senderJid))) return;
  await sock.groupSettingUpdate(jid, mode === 'open' ? 'not_announcement' : 'announcement');
  await sock.sendMessage(jid, { text: `✅ Grup sekarang *${mode === 'open' ? 'terbuka' : 'tertutup'}* (cuma admin yang bisa chat kalau tertutup).` }, { quoted: msg });
}

// Dipanggil saat ada event 'group-participants.update' (join/leave)
// Placeholder welcome: {user} = tag member baru, {group} = tag grup, {namagrup} = nama grup biasa, {member} = nomor urut member
async function fetchAvatar(sock, jid) {
  try {
    const url = await sock.profilePictureUrl(jid, 'image');
    const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 15000 });
    return Buffer.from(r.data);
  } catch (e) {
    return null; // foto profil privat / nggak ada
  }
}

async function handleGroupParticipantsUpdate(sock, event) {
  const { id: jid, participants, action } = event;
  const settings = getGroupSettings(jid);
  if (settings.antikudeta && ['remove', 'promote', 'demote'].includes(action)) {
    await require('./antikudeta').handleEvent(sock, event).catch((e) => console.error('[antikudeta] error:', e.message));
  }
  if (action === 'add' && !settings.welcome) return;
  if (action === 'remove' && !settings.goodbye) return;
  if (action !== 'add' && action !== 'remove') return;
  let groupName = '';
  let total = 0;
  try {
    const meta = await sock.groupMetadata(jid);
    groupName = meta.subject || '';
    total = (meta.participants || []).length;
  } catch (e) {
    // abaikan kalau gagal ambil data grup
  }
  const idOf = (p) => (typeof p === 'string' ? p : p?.phoneNumber || p?.id || '');
  const list = (participants || []).map(idOf).filter(Boolean);

  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const name = p.split('@')[0];
    const pn = p.endsWith('@lid') ? lidmap.toPN(p) : p;
    const shown = pn ? '+' + pn.split('@')[0] : 'Member baru';
    const nomor = total ? total - (list.length - 1 - i) : '?';

    let text;
    if (action === 'add') {
      const template = settings.welcomeText || '👋 Selamat datang {user} di grup *{namagrup}*!\nKamu member ke-{member} 🎉';
      text = template
        .replace(/@?\{user\}/gi, '@' + name)
        .replace(/@?\{group\}/gi, groupName)
        .replace(/\{namagrup\}/gi, groupName)
        .replace(/\{member\}/gi, String(nomor));
    } else {
      text = `👋 @${name} telah meninggalkan grup ${groupName}.`;
    }
    const payload = { text, mentions: [p] };

    try {
      const avatar = await fetchAvatar(sock, p);
      const card = await makeCard({ type: action === 'add' ? 'welcome' : 'goodbye', name: shown, groupName, memberNo: nomor, avatar });
      await sock.sendMessage(jid, { image: card, caption: text, mentions: payload.mentions });
    } catch (e) {
      console.error('[welcome] kartu gagal, kirim teks biasa:', e.message);
      await sock.sendMessage(jid, payload);
    }
  }
}

// ============================================================================
// ANTILINK — kenapa dulu tidak berfungsi sama sekali?
// Regex lama: /(chat\.whatsapp\.com|https?:\/\/)/i
//  - Cuma cocok kalau ada "chat.whatsapp.com" ATAU "http://"/"https://".
//    Link tanpa protokol (www.contoh.com, contoh.com, bit.ly/abc, t.me/x)
//    TIDAK terdeteksi sama sekali -> bot diam.
//  - Sebaliknya, SEMUA link https dihapus, termasuk link sosmed
//    (Instagram, TikTok, YouTube) — padahal user mau sosmed dibiarkan.
//  - Logika hapus+kick ditulis ulang di sini (bukan pakai lib/moderation.js),
//    jadi mode --warn tidak pernah jalan, cek admin pakai cocokkan JID
//    persis (gagal kalau @lid vs @s.whatsapp.net), dan tidak ada cek
//    "bot admin atau bukan" sebelum mencoba hapus.
// Perbaikan: regex kuat (https, www., domain telanjang + shortener),
// whitelist sosmed (domain + subdomainnya), sisanya ditindak lewat
// moderation.handleViolation (hapus via { delete: key }, warn/kick,
// kebal admin/pemilik/bot, peringatan "bot bukan admin" kalau perlu).
// ============================================================================

// Domain sosmed yang BOLEH dikirim di grup (domain + semua subdomainnya).
const SOCIAL_WHITELIST = [
  'whatsapp.com', 'wa.me', 'chat.whatsapp.com',
  'instagram.com', 'facebook.com', 'fb.com', 'fb.watch',
  'tiktok.com', 'vt.tiktok.com',
  'youtube.com', 'youtu.be',
  'twitter.com', 'x.com', 'threads.net',
  'telegram.org', 't.me', 'snapchat.com', 'linkedin.com',
];

// TLD umum + shortener, supaya domain telanjang tanpa protokol tetap kena.
const TLDS = 'com|net|org|io|co|id|me|ly|gg|xyz|top|site|online|shop|click|link|info|biz|app|dev|cc|tv|to|fun|live|store|pro|ai|su|ru|cn|uk|de|jp|kr|my|sg|ph|vn|th|in|br|gg|fm|am|is|it|fr|nl|se|no|dk|fi|pl|cz|at|ch|be|es|pt|gr|tr|ae|sa|eg|ng|ke|za|pk|bd';
const URL_RE = new RegExp(
  `(?:https?:\\/\\/[^\\s]+|www\\.[^\\s]+|\\b[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:${TLDS})\\b(?:\\/[^\\s]*)?)`,
  'gi'
);

function extractDomain(rawUrl) {
  let u = String(rawUrl || '').trim().replace(/[),.;!?]+$/, '');
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^www\./i, '');
  try {
    return new URL(u).hostname.toLowerCase().replace(/^www\./, '');
  } catch (e) {
    return null;
  }
}

function isSocialLink(rawUrl) {
  const domain = extractDomain(rawUrl);
  if (!domain) return false;
  return SOCIAL_WHITELIST.some((w) => domain === w || domain.endsWith('.' + w));
}

// Cari semua URL di teks, kembalikan { all, bad } — bad = di luar whitelist.
function findLinks(text) {
  const all = String(text || '').match(URL_RE) || [];
  // Buang yang ternyata cuma email (ada @ sebelum domain) — bukan link.
  const cleaned = all.filter((u) => !/@/.test(u.split('/')[0]));
  const bad = cleaned.filter((u) => !isSocialLink(u));
  return { all: cleaned, bad };
}

// Dipanggil dari commandHandler untuk setiap pesan masuk di grup, cek antilink
async function checkAntilink(sock, msg, jid, senderJid, text) {
  if (!jid.endsWith('@g.us')) return false;
  if (msg.key && msg.key.fromMe) return false; // pesan bot sendiri jangan ditindak
  const settings = getGroupSettings(jid);
  if (!settings.antilink) return false;
  // Baca ulang teks dari pesan (caption foto/video/dokumen ikut kebaca),
  // jangan cuma andalkan argumen `text` dari pemanggil.
  const body = (text && String(text).trim()) || getText(msg) || '';
  if (!body) return false;
  const { bad } = findLinks(body);
  if (!bad.length) return false; // tidak ada link, atau semua link sosmed
  console.log('[antilink] link aneh terdeteksi dari', senderJid, ':', bad.join(', '));
  return handleViolation(sock, msg, jid, senderJid, 'antilink', `mengirim link yang tidak diizinkan (${bad[0]})`);
}

module.exports = {
  cmdKick,
  cmdSwgc,
  cmdSetWelcome,
  cmdSetDeskripsi,
  cmdAdd,
  cmdPromote,
  cmdDemote,
  cmdHidetag,
  cmdAntilink,
  cmdWelcome,
  cmdGoodbye,
  cmdGroupOpenClose,
  handleGroupParticipantsUpdate,
  checkAntilink,
  isSenderAdmin,
  // Diekspor supaya bisa dites tanpa kirim pesan sungguhan (lihat PENJELASAN).
  findLinks,
  isSocialLink,
  extractDomain,
  SOCIAL_WHITELIST,
};
