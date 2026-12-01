const { react } = require('../lib/react');

// .siapakahaku — game tebak tokoh/benda dari clue.
// `.siapakahaku` mulai, bot kirim clue ("Aku adalah..."), siapa jawab
// benar duluan menang + disebut namanya. Bank soal lokal.
// State per grup, jawaban ditangani di jalur pesan non-prefix
// (pola quiz.js / sambung.js).
const TURN_SECONDS = 30;
const games = new Map(); // jid -> game

const QUESTIONS = [
  { clue: 'Aku adalah hewan berkantung dari Australia yang suka melompat.', answer: 'kanguru' },
  { clue: 'Aku adalah benda yang bisa terbang tapi bukan burung, aku membawa penumpang ke langit.', answer: 'pesawat' },
  { clue: 'Aku adalah buah berwarna kuning, panjang, dan monyet suka memakanku.', answer: 'pisang' },
  { clue: 'Aku adalah hewan yang disebut raja hutan, suaraku menggelegar.', answer: 'singa' },
  { clue: 'Aku adalah benda yang menunjukkan waktu dan ada di dinding rumahmu.', answer: 'jam' },
  { clue: 'Aku adalah tokoh pahlawan Indonesia yang terkenal dengan pidato "Merdeka atau Mati".', answer: 'bung tomo' },
  { clue: 'Aku adalah planet terbesar di tata surya.', answer: 'jupiter' },
  { clue: 'Aku adalah hewan yang punya belalai panjang dan telinga besar.', answer: 'gajah' },
  { clue: 'Aku adalah benda yang kamu pakai untuk menulis di buku.', answer: 'pensil' },
  { clue: 'Aku adalah makanan khas Indonesia dari kedelai yang difermentasi.', answer: 'tempe' },
  { clue: 'Aku adalah hewan laut yang punya delapan tentakel dan bisa menyemprotkan tinta.', answer: 'gurita' },
  { clue: 'Aku adalah benda yang menyala di langit malam dan jumlahku sangat banyak.', answer: 'bintang' },
  { clue: 'Aku adalah tokoh kartun pelaut yang suka makan bayam.', answer: 'popeye' },
  { clue: 'Aku adalah alat yang dipakai untuk memotong kertas.', answer: 'gunting' },
  { clue: 'Aku adalah hewan yang bisa berubah warna kulitnya.', answer: 'bunglon' },
  { clue: 'Aku adalah minuman panas dari daun, biasanya diminum sore hari.', answer: 'teh' },
  { clue: 'Aku adalah bangunan tempat pesawat lepas landas dan mendarat.', answer: 'bandara' },
  { clue: 'Aku adalah hewan yang tidur menggantung terbalik di gua.', answer: 'kelelawar' },
  { clue: 'Aku adalah benda yang dipakai untuk melihat bintang dari jauh.', answer: 'teleskop' },
  { clue: 'Aku adalah tokoh pewayangan yang dikenal sangat bijaksana dan berkulit hitam.', answer: 'semar' },
  { clue: 'Aku adalah buah yang durinya tajam dan baunya menyengat, tapi rasanya manis.', answer: 'durian' },
  { clue: 'Aku adalah hewan yang larinya paling cepat di darat.', answer: 'cheetah' },
  { clue: 'Aku adalah tempat kamu menyimpan uang dan menabung.', answer: 'bank' },
  { clue: 'Aku adalah benda yang berbunyi saat ada pesan masuk di HP.', answer: 'notifikasi' },
  { clue: 'Aku adalah hewan yang hidup di kutub dan tidak bisa terbang, tapi jago berenang.', answer: 'penguin' },
  { clue: 'Aku adalah tokoh superhero yang pakai jubah merah dan bisa terbang.', answer: 'superman' },
  { clue: 'Aku adalah sayuran yang membuatmu menangis saat mengupasnya.', answer: 'bawang' },
  { clue: 'Aku adalah alat musik yang dipetik dan punya enam senar.', answer: 'gitar' },
  { clue: 'Aku adalah hewan yang disebut kapal padang pasir.', answer: 'unta' },
  { clue: 'Aku adalah benda yang kamu pakai saat hujan supaya tidak basah.', answer: 'payung' },
];

const num = (jid) => '@' + jid.split('@')[0];
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const normalize = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

function help() {
  return `🤔 *SIAPAKAH AKU*\n\nBot kasih clue, kamu tebak aku siapa / apa.\nSiapa jawab benar duluan, dia yang menang! 🏆\n\n*.siapakahaku* — mulai main\n*.siapakahaku stop* — berhenti`;
}

async function cmdSiapakahaku(sock, msg, jid, senderJid, text) {
  const arg = (text || '').trim().toLowerCase();
  if (arg === 'stop') {
    const g = games.get(jid);
    if (!g) return sock.sendMessage(jid, { text: 'Nggak ada game Siapakah Aku yang lagi jalan.' }, { quoted: msg });
    clearTimeout(g.timer);
    games.delete(jid);
    return sock.sendMessage(jid, { text: `🛑 Game dihentikan. Jawabannya tadi: *${g.q.answer}*` }, { quoted: msg });
  }
  if (arg === 'help') return sock.sendMessage(jid, { text: help() }, { quoted: msg });
  if (games.has(jid)) {
    return sock.sendMessage(jid, { text: '⏳ Masih ada soal yang belum dijawab di chat ini. Jawab dulu clue-nya, atau ketik *.siapakahaku stop* buat berhenti.' }, { quoted: msg });
  }
  const q = pick(QUESTIONS);
  const g = { q, timer: null };
  games.set(jid, g);
  g.timer = setTimeout(async () => {
    if (games.get(jid) !== g) return;
    games.delete(jid);
    await sock.sendMessage(jid, { text: `⏰ Waktu habis! Nggak ada yang jawab.\nJawabannya: *${q.answer}*\n\nKetik *.siapakahaku* buat main lagi.` }).catch(() => {});
  }, TURN_SECONDS * 1000);
  if (typeof g.timer.unref === 'function') g.timer.unref();
  await sock.sendMessage(jid, {
    text: `🤔 *SIAPAKAH AKU?*\n\n"${q.clue}"\n\n⏱️ ${TURN_SECONDS} detik — ketik jawabanmu langsung di chat!`,
  }, { quoted: msg });
}

// Dipanggil untuk pesan biasa. true = pesan ini jawaban game (sudah ditangani)
async function handleAnswer(sock, msg, jid, senderJid, text) {
  const g = games.get(jid);
  if (!g) return false;
  const guess = normalize(text);
  if (!guess || guess.length < 2) return false;
  if (guess === normalize(g.q.answer)) {
    clearTimeout(g.timer);
    games.delete(jid);
    await sock.sendMessage(jid, {
      text: `🎉 *${num(senderJid)} berhasil menjawab!*\n\nJawabannya benar: *${g.q.answer}*\n\nKetik *.siapakahaku* buat main lagi!`,
      mentions: [senderJid],
    });
    return true;
  }
  // Jawaban salah: kasih reaksi silang, tapi jangan umumkan (biar yang
  // lain tetap bisa nebak).
  await react(sock, msg, '❌');
  return true;
}

const isActive = (jid) => games.has(jid);

module.exports = { cmdSiapakahaku, handleAnswer, isActive, QUESTIONS, _test: { games, normalize } };
