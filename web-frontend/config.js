// Pengaturan web WABOT. File ini kecil dan aman diedit langsung di GitHub.
// Ganti link di bawah dengan link saluran WhatsApp kamu (bentuknya https://whatsapp.com/channel/xxxx), lalu Commit.
// Selama link belum diganti, iklan saluran tidak ditampilkan.
window.WABOT_CONFIG = {
  channelUrl: "https://whatsapp.com/channel/0029VbEMsb5BfxoCynXIl432",

  // ===== PREMIUM AM — owner tinggal ubah angka/teks di sini =====
  // Harga & durasi harus sama dengan bot-backend/lib/premium.js
  // (PLAN: price 2000, days 30) dan env PREMIUM_PRICE / PREMIUM_DAYS.
  PREMIUM: {
    planName: "Paket Biasa",
    price: 2000,          // Rp 2.000 — ganti di sini + di lib/premium.js
    days: 30,             // masa aktif 30 hari
    // Alamat backend (Railway) — dipakai halaman premium.html untuk
    // menyimpan order. Kalau backend pindah, ganti URL ini.
    apiBase: "https://wabot-project-production.up.railway.app",
    // Info bayar — GANTI dengan QRIS / nomor kamu:
    qrisText: "QRIS — ganti dengan kode QRIS kamu",
    qrisImage: "",        // isi dengan URL gambar QRIS kamu kalau ada
    dana: "08xx-xxxx-xxxx",   // nomor DANA owner
    gopay: "08xx-xxxx-xxxx"   // nomor GoPay owner
  }
};
