// Pengaturan web WABOT. File ini kecil dan aman diedit langsung di GitHub.
// Ganti link di bawah dengan link saluran WhatsApp kamu (bentuknya https://whatsapp.com/channel/xxxx), lalu Commit.
// Selama link belum diganti, iklan saluran tidak ditampilkan.
window.WABOT_CONFIG = {
  channelUrl: "https://whatsapp.com/channel/0029VbEMsb5BfxoCynXIl432",

  // Alamat backend (Railway) — dipakai halaman premium.html / dashboard.html.
  // Kalau backend pindah, ganti URL ini (dan PREMIUM.apiBase di bawah).
  apiBase: "https://wabot-project-production.up.railway.app",

  // ===== PAKET PREMIUM — owner tinggal ubah angka/teks di sini =====
  // Harga & durasi di sini HARUS sama dengan bot-backend/lib/premium.js
  // (PLANS) dan env PREMIUM_PRICE / PREMIUM_DAYS (biasa) serta
  // PREMIUM_STANDAR_PRICE / PREMIUM_STANDAR_DAYS (standar).
  // "features" adalah daftar menu/fitur yang bisa diakses pembeli paket itu
  // — teks ini yang tampil di kartu paket (premium.html & modal di index.html).
  PLANS: [
    {
      id: "biasa",
      name: "Paket Biasa",
      price: 2000,          // Rp 2.000 — ganti di sini + di lib/premium.js
      days: 30,             // masa aktif 30 hari
      tag: "Paling laris",
      features: [
        ".amsend <email> — kirim permintaan aktivasi AM",
        ".amverif <email> <link> — verifikasi pakai link email",
        ".cekpremium — cek masa aktif Premium kamu"
      ]
    },
    {
      id: "standar",
      name: "Paket Standar",
      // ⚠️ HARGA ASUMSI — Rp 5.000 ini BUKAN harga resmi dari owner.
      // Owner WAJIB ganti angka ini kalau harga Paket Standar yang sebenarnya
      // beda, dan samakan juga di bot-backend/lib/premium.js
      // (env PREMIUM_STANDAR_PRICE / PREMIUM_STANDAR_DAYS).
      price: 5000,          // Rp 5.000 (ASUMSI — ganti kalau harga sebenarnya beda)
      days: 30,             // masa aktif 30 hari
      tag: "Paling lengkap",
      features: [
        "Semua isi Paket Biasa (.amsend, .amverif, .cekpremium)",
        "AI HD — .wink, .remini, .toanime, .tokartun, .to3d",
        "Downloader — .tiktok, .ig, .fb, .yt, .play",
        "Stiker — .sticker, .brat, .bratvid2"
      ]
    }
  ],

  // ===== PREMIUM AM (lama) — dipertahankan supaya kode lama tidak rusak =====
  // Mengarah ke Paket Biasa. Kode lama yang membaca WABOT_CONFIG.PREMIUM
  // (planName / price / days / apiBase / payment) tetap jalan.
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
      
