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

// Paket satu-satunya untuk sekarang. Owner tinggal ubah angka di sini.
const PLAN = {
  id: 'biasa',
  name: 'Paket Biasa',
  price: Number(process.env.PREMIUM_PRICE || 2000),
  currency: 'IDR',
  days: Number(process.env.PREMIUM_DAYS || 30),
};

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
  return { ...rec, phone, active, expired: !active, daysLeft: active ? Math.ceil((expiresAt - Date.now()) / 86400000) : 0 };
}

function isPremium(jidOrPhone) {
  const info = getPremiumInfo(jidOrPhone);
  return !!info && info.active;
}

// Owner & nomor bot sendiri selalu lolos gate premium.
// Owner: isi env OWNER_NUMBER (contoh: 628123456789). Bisa beberapa nomor,
// pisahkan koma. Nomor bot = sock.user.
function isOwnerNumber(sock, senderJid) {
  const phones = new Set();
  const env = String(process.env.OWNER_NUMBER || process.env.BOT_OWNER || '')
    .split(',')
    .map((s) => normalizePhone(s))
    .filter(Boolean);
  env.forEach((p) => phones.add(p));
  if (sock && sock.user) {
    [sock.user.id, sock.user.lid].forEach((id) => {
      const p = phoneFromJid(id);
      if (p) phones.add(p);
    });
  }
  const senderPhone = normalizePhone(senderJid) || phoneFromJid(senderJid);
  if (senderPhone && phones.has(senderPhone)) return true;
  // Cocokkan mentah juga (kalau sender @lid dan LID bot/owner belum terpetakan,
  // bandingkan userPart-nya seperti groupUtils).
  if (sock && sock.user) {
    const part = (j) => String(j || '').split('@')[0].split(':')[0];
    if ([sock.user.id, sock.user.lid].filter(Boolean).some((id) => part(id) === part(senderJid))) return true;
  }
  return false;
}

// Buat order beli (status pending). Dipanggil endpoint POST /api/premium/buy.
function createOrder({ name, phone, email, method }) {
  const p = normalizePhone(phone);
  if (!p) throw new Error('Nomor WhatsApp tidak valid.');
  if (!name || !String(name).trim()) throw new Error('Nama wajib diisi.');
  if (!EMAIL_RE.test(String(email || '').trim().toLowerCase())) throw new Error('Email tidak valid.');
  const m = String(method || '').toLowerCase();
  if (!['qris', 'dana', 'gopay'].includes(m)) throw new Error('Metode bayar harus QRIS, DANA, atau GoPay.');
  const data = loadAll();
  const orderId = makeOrderId();
  const order = {
    orderId,
    name: String(name).trim(),
    phone: p,
    email: String(email).trim().toLowerCase(),
    plan: PLAN.id,
    planName: PLAN.name,
    price: PLAN.price,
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
  const d = Number(days || (order ? PLAN.days : PLAN.days)) || PLAN.days;
  const now = Date.now();
  const prev = data.users[p];
  const prevExp = prev ? new Date(prev.expiresAt).getTime() : 0;
  const start = prevExp > now ? prevExp : now;
  const record = {
    phone: p,
    name: (order && order.name) || name || (prev && prev.name) || '',
    email: ((order && order.email) || email || (prev && prev.email) || '').toLowerCase(),
    plan: PLAN.id,
    planName: PLAN.name,
    price: (order && order.price) || PLAN.price,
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
  
