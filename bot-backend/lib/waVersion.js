// Resolusi versi WhatsApp Web untuk koneksi Baileys.
//
// Masalah: `fetchLatestBaileysVersion()` mengambil versi dari file
// baileys-version.json di repo Baileys — file itu SUDAH KETINGGALAN
// (per 2026-12-01 masih [2, 3000, 1043857760] dari Juli 2026),
// sementara WhatsApp menolak versi lama dengan kode 405.
// Versi yang benar-benar terbaru adalah versi WhatsApp Web itu sendiri,
// diambil lewat `fetchLatestWaWebVersion()` (per 2026-12-01:
// [2, 3000, 1056653580]).
//
// Urutan: WA Web (terbaru) -> Baileys (cadangan) -> fallback hardcode.
// Kalau semuanya gagal, pakai fallback — jangan pernah biarkan
// version undefined (itu yang bikin WhatsApp menolak dengan 405).
const FALLBACK_VERSION = [2, 3000, 1056653580]; // diverifikasi live 2026-12-01

function isValidVersion(v) {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every((n) => Number.isInteger(n) && n >= 0) &&
    v[0] === 2
  );
}

function withTimeout(promise, ms, label) {
  let t;
  const timeout = new Promise((_, reject) => {
    t = setTimeout(() => reject(new Error(label + ' timeout')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

// fetchWaWeb / fetchBaileys: fungsi dari Baileys (boleh undefined kalau
// Baileys yang terpasang belum punya fungsinya). log: fungsi log opsional.
async function resolveVersion({ fetchWaWeb, fetchBaileys, log } = {}) {
  const say = (...a) => { try { if (typeof log === 'function') log(...a); } catch (e) { /* abaikan */ } };

  if (typeof fetchWaWeb === 'function') {
    try {
      const r = await withTimeout(fetchWaWeb({}), 20000, 'ambil versi WA Web');
      if (r && isValidVersion(r.version)) {
        say('versi WhatsApp Web (terbaru):', r.version.join('.'));
        return { version: r.version, source: 'wa-web' };
      }
      say('versi WA Web tidak valid:', JSON.stringify(r && r.version));
    } catch (e) {
      say('gagal ambil versi WA Web:', e.message);
    }
  }

  if (typeof fetchBaileys === 'function') {
    try {
      const r = await withTimeout(fetchBaileys({}), 20000, 'ambil versi Baileys');
      if (r && isValidVersion(r.version)) {
        say('versi Baileys (cadangan):', r.version.join('.'));
        return { version: r.version, source: 'baileys' };
      }
      say('versi Baileys tidak valid:', JSON.stringify(r && r.version));
    } catch (e) {
      say('gagal ambil versi Baileys:', e.message);
    }
  }

  say('pakai versi fallback:', FALLBACK_VERSION.join('.'));
  return { version: FALLBACK_VERSION.slice(), source: 'fallback' };
}

module.exports = { resolveVersion, FALLBACK_VERSION, isValidVersion };
