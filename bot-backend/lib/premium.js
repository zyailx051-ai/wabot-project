// ============================================================================
// PREMIUM AM — satu sumber data premium yang dibaca BOT & WEB.
// File data: bot-backend/data/premium.json
//   { users: { "62812...": {...} }, orders: { "AM-XXXX": {...} } }
// Web (POST /api/premium/buy + /api/premium/activate di index.js) menulis ke
// file yang SAMA dengan yang dibaca bot di sini, jadi begitu pembeli
// menekan "Saya Sudah Bayar", bot langsung menganggap nomor itu premium.
// Harga & durasi: ubah di sini (atau lewat env PREMIUM_PRICE / PREMIUM_DAYS)
// dan di web-frontend/config.js (WABOT_CONFIG.PREMIUM) supaya tampilannya sama.
// ============================================================================
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'premium.json');

// Paket yang dijual. Harga/hari dibaca dari env supaya owner bisa ubah
// tanpa edit kode; samakan dengan web-frontend/config.js (WABOT_CONFIG.PLANS).
// PENTING: harga Paket Standar Rp 5.000 di bawah ini adalah ASUMSI.
// Owner WAJIB ganti (env PREMIUM_STANDAR_PRICE) kalau harga sebenarnya beda.
const PLANS = [
  {
    id: 'biasa',
    name: 'Paket Biasa',
    price: Number(process.env.PREMIUM_PRICE || 2000),
    currency: 'IDR',
    days: Number(process.env.PREMIUM_DAYS || 30),
  },
  {
    id: 'standar',
    name: 'Paket Standar',
    price: Number(process.env.PREMIUM_STANDAR_PRICE || 5000), // ASUMSI — ganti kalau beda
    currency: 'IDR',
    days: Number(process.env.PREMIUM_STANDAR_DAYS || 30),
  },
];

// Paket default / kompatibilitas: kode lama (gate AM, .belipremium,
// .cekpremium, endpoint /api/premium/config) memakai PLAN = Paket Biasa.
const PLAN = PLANS[0];

// ============================================================================
// OWNER — nomor & LID pemilik bot (untuk .reactch dan perintah owner lain).
// Dibaca dari 3 tempat (yang mana saja boleh):
//   1) env Railway OWNER_NUMBER (format 628xxx) dan OWNER_LID (angka LID)
//   2) daftar hardcode di bawah ini — ISI NOMORMU SENDIRI di sini kalau
//      OWNER_NUMBER di Railway tidak kebaca bot.
//   3) nomor akun bot sendiri (sock.user) — selalu dianggap owner.
// KENAPA BUTUH LID JUGA: WhatsApp baru mengirim pengirim grup sebagai
// @lid (contoh: 275788842688536@lid), BUKAN nomor HP. Jadi nomor saja
// tidak cukup — LID owner harus didaftarkan juga, kalau tidak bot tetap
// menolak .reactch di grup walau OWNER_NUMBER sudah benar.
// LID Zxleu (dari diagnosa .reactch 2026-11-30) sudah diisi di bawah.
// PERINGATAN: nomor yang ditulis di sini kelihatan di GitHub kalau
// repo kamu publik. Kalau tidak mau nomor kelihatan, kosongkan daftar
// ini dan pakai env Railway saja.
// ============================================================================
const OWNER_NUMBERS_HARDCODE = [
  // '6283841226525', // <-- GANTI dengan nomor WhatsApp kamu, format 628 (tanpa +, tanpa spasi). Hapus // di depannya.
];
const OWNER_LIDS_HARDCODE = [
  '275788842688536', // LID Zxleu — jangan dihapus, ini yang bikin .reactch jalan di grup
];

// Cari paket berdasarkan id. Return objek paket, atau null kalau tidak dikenal.
function getPlan(id) {
  const key = String(id || '').toLowerCase().trim();
  if (!key) return null;
  return PLANS.find((p) => p.id === key) || null;
}

// Info bayar — owner WAJIB ganti dengan QRIS / nomor sendiri.
// Bisa juga diisi lewat env PREMIUM_QRIS_TEXT / PREMIUM_DANA / PREMIUM_GOPAY.
const PAYMENT = {
  qrisText: process.env.PREMIUM_QRIS_TEXT || 'QRIS — ganti dengan kode QRIS kamu (lihat web-frontend/config.js)',
  qrisImage: process.env.PREMIUM_QRIS_IMAGE || '',
  dana: process.env.PREMIUM_DANA || '08xx-xxxx-xxxx',
  gopay: process.env.PREMIUM_GOPAY || '08xx-xxxx-xxxx',
};

const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/;

// Normalisasi nomor HP Indonesia ke bentuk 628xxx (tanpa +, spasi, tanda -).
// Terima: 0812..., +62812..., 62812..., 812... (dianggap 62...), 62 812-...
function normalizePhone(input) {
  if (input == null) return null;
  let d = String(input).replace(/\D/g, '');
  if (!d) return null;
  if (d.startsWith('0')) d = '62' + d.slice(1);
  if (d.startsWith('8')) d = '62' + d;
  if (d.length < 10 || d.length > 15) return null;
  return d;
}

// Ambil nomor dari sebuah JID (@s.whatsapp.net / @lid / 628... mentah).
// Untuk @lid, coba petakan dulu lewat lidmap (bot sudah mempelajarinya dari
// pesan/kontak). Kalau LID belum dikenal, kembalikan null — itu batasan
// WhatsApp, bukan bug: premium paling akurat dicek di DM (pengirim = nomor
// HP langsung) atau setelah nomor itu pernah chat dengan bot.
function phoneFromJid(jid) {
  if (!jid) return null;
  const raw = String(jid).split('@')[0].split(':')[0];
  if (String(jid).endsWith('@lid')) {
    try {
      const pn = require('./lidmap').toPN(jid);
      if (pn) return normalizePhone(pn);
    } catch (e) { /* abaikan */ }
    return null;
  }
  return normalizePhone(raw);
}

function loadAll() {
  try {
    if (!fs.existsSync(FILE)) return { users: {}, orders: {} };
    const d = JSON.parse(fs.readFileSync(FILE, 'utf-8'));
    return { users: d.users || {}, orders: d.orders || {} };
  } catch (e) {
    return { users: {}, orders: {} };
  }
}

function saveAll(data) {
  const dir = path.dirname(FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

function makeOrderId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return 'AM-' + s;
}

// Info premium sebuah nomor/JID. Return null kalau belum pernah beli.
function getPremiumInfo(jidOrPhone) {
  const phone = normalizePhone(jidOrPhone) || phoneFromJid(jidOrPhone);
  if (!phone) return null;
  const rec = loadAll().users[phone];
  if (!rec) return null;
  const expiresAt = new Date(rec.expiresAt).getTime();
  const active = Number.isFinite(expiresAt) && expiresAt > Date.now();
  return {
    ...rec,
    plan: rec.plan || PLAN.id,
    planName: rec.planName || PLAN.name,
    phone, active, expired: !active, daysLeft: active ? Math.ceil((expiresAt - Date.now()) / 86400000) : 0,
  };
}

function isPremium(jidOrPhone) {
  const info = getPremiumInfo(jidOrPhone);
  return !!info && info.active;
}

// Owner & nomor bot sendiri selalu lolos gate premium.
// Owner: isi env OWNER_NUMBER (contoh: 628123456789). Bisa beberapa nomor,
// pisahkan koma. Nomor bot = sock.user.
// Tambahan: OWNER_LID (env) / OWNER_LIDS_HARDCODE (di atas) — LID owner,
// WAJIB karena pengirim grup di WhatsApp baru kebaca sebagai @lid, bukan
// nomor HP. Tanpa LID, owner tetap ditolak di grup walau nomornya benar.
function isOwnerNumber(sock, senderJid) {
  const phones = new Set();
  const lids = new Set();
  const part = (j) => String(j || '').split('@')[0].split(':')[0];
  const addPhones = (list) => String(list || '').split(',')
    .map((s) => normalizePhone(s)).filter(Boolean).forEach((p) => phones.add(p));
  const addLids = (list) => String(list || '').split(',')
    .map((s) => part(s)).filter(Boolean).forEach((p) => lids.add(p));

  // 1) env Railway, 2) hardcode di file ini.
  addPhones(process.env.OWNER_NUMBER || process.env.BOT_OWNER || '');
  addPhones(OWNER_NUMBERS_HARDCODE.join(','));
  addLids(process.env.OWNER_LID || process.env.OWNER_LIDS || '');
  addLids(OWNER_LIDS_HARDCODE.join(','));

  // Nomor bot sendiri selalu owner.
  if (sock && sock.user) {
    [sock.user.id, sock.user.lid].forEach((id) => {
      if (!id) return;
      const p = phoneFromJid(id);
      if (p) phones.add(p);
      if (String(id).endsWith('@lid')) lids.add(part(id));
    });
  }

  if (!senderJid) return false;
  // Sender @lid: cocokkan LID-nya langsung (nomor HP tidak dikirim
  // WhatsApp di grup baru). Kalau lidmap sudah mengenal LID ini,
  // cocokkan juga nomor hasil petanya.
  if (String(senderJid).endsWith('@lid')) {
    if (lids.has(part(senderJid))) return true;
    const mapped = phoneFromJid(senderJid);
    if (mapped && phones.has(mapped)) return true;
    // Sender adalah akun bot sendiri (LID bot == LID pengirim).
    if (sock && sock.user) {
      if ([sock.user.id, sock.user.lid].filter(Boolean).some((id) => part(id) === part(senderJid))) return true;
    }
    return false;
  }
  const senderPhone = phoneFromJid(senderJid);
  if (senderPhone && phones.has(senderPhone)) return true;
  // Cocokkan mentah juga (bandingkan userPart-nya seperti groupUtils).
  if (sock && sock.user) {
    if ([sock.user.id, sock.user.lid].filter(Boolean).some((id) => part(id) === part(senderJid))) return true;
  }
  return false;
}

// Buat order beli (status pending). Dipanggil endpoint POST /api/premium/buy.
// plan: id paket ('biasa' / 'standar'). Kalau tidak diisi, default 'biasa'.
// Kalau plan tidak dikenal, lempar error — jangan diam-diam pakai paket lain.
function createOrder({ name, phone, email, method, plan }) {
  const p = normalizePhone(phone);
  if (!p) throw new Error('Nomor WhatsApp tidak valid.');
  if (!name || !String(name).trim()) throw new Error('Nama wajib diisi.');
  if (!EMAIL_RE.test(String(email || '').trim().toLowerCase())) throw new Error('Email tidak valid.');
  const m = String(method || '').toLowerCase();
  if (!['qris', 'dana', 'gopay'].includes(m)) throw new Error('Metode bayar harus QRIS, DANA, atau GoPay.');
  const planObj = plan ? getPlan(plan) : PLAN;
  if (!planObj) throw new Error('Paket tidak dikenal: ' + String(plan) + '. Pilih Paket Biasa atau Paket Standar.');
  const data = loadAll();
  const orderId = makeOrderId();
  const order = {
    orderId,
    name: String(name).trim(),
    phone: p,
    email: String(email).trim().toLowerCase(),
    plan: planObj.id,
    planName: planObj.name,
    price: planObj.price,
    days: planObj.days,
    method: m,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  data.orders[orderId] = order;
  saveAll(data);
  return order;
}

function getOrder(orderId) {
  if (!orderId) return null;
  return loadAll().orders[String(orderId).toUpperCase()] || null;
}

// Aktifkan premium untuk sebuah order yang sudah dibayar.
// Dipanggil endpoint POST /api/premium/activate setelah pembeli menekan
// "Saya Sudah Bayar". Masa aktif = 30 hari sejak aktivasi (bukan sejak order).
// Kalau nomor itu sudah premium dan masih aktif, masa aktif DIPERPANJANG
// dari tanggal habis yang lama (bukan menimpa dari hari ini).
function activatePremium({ orderId, phone, name, email, method, days }) {
  const data = loadAll();
  let order = null;
  if (orderId) {
    order = data.orders[String(orderId).toUpperCase()] || null;
    if (!order) throw new Error('Order ID tidak ditemukan.');
  }
  const p = normalizePhone(order ? order.phone : phone);
  if (!p) throw new Error('Nomor WhatsApp tidak valid.');
  // Paket diambil dari order (yang dibuat saat beli). Kalau order lama
  // belum punya plan (dibuat sebelum ada banyak paket), pakai Paket Biasa.
  const planObj = (order && getPlan(order.plan)) || PLAN;
  const d = Number(days || (order && order.days) || planObj.days) || planObj.days;
  const now = Date.now();
  const prev = data.users[p];
  const prevExp = prev ? new Date(prev.expiresAt).getTime() : 0;
  const start = prevExp > now ? prevExp : now;
  const record = {
    phone: p,
    name: (order && order.name) || name || (prev && prev.name) || '',
    email: ((order && order.email) || email || (prev && prev.email) || '').toLowerCase(),
    plan: planObj.id,
    planName: planObj.name,
    price: (order && order.price) || planObj.price,
    orderId: (order && order.orderId) || orderId || makeOrderId(),
    method: (order && order.method) || method || '',
    purchasedAt: new Date(now).toISOString(),
    expiresAt: new Date(start + d * 86400000).toISOString(),
    days: d,
    status: 'active',
  };
  data.users[p] = record;
  if (order) data.orders[order.orderId].status = 'paid';
  saveAll(data);
  return { ...record, active: true, daysLeft: d };
}

function formatRupiah(n) {
  return 'Rp ' + Number(n || 0).toLocaleString('id-ID');
}

function formatTanggal(iso) {
  try {
    return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch (e) {
    return String(iso || '-');
  }
}

module.exports = {
  PLAN,
  PLANS,
  getPlan,
  PAYMENT,
  EMAIL_RE,
  normalizePhone,
  phoneFromJid,
  getPremiumInfo,
  isPremium,
  isOwnerNumber,
  createOrder,
  getOrder,
  activatePremium,
  formatRupiah,
  formatTanggal,
};
  
