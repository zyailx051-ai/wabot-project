const fs = require('fs');
const path = require('path');

const BOT_NAME = process.env.BOT_NAME || 'MyBot';
const PREFIX = process.env.BOT_PREFIX || '.';
const BANNER = path.join(__dirname, '..', 'assets', 'menu_banner.jpg');

const wib = () => {
  const d = new Date();
  return {
    jam: d.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }).replace('.', ':'),
    tanggal: d.toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  };
};

const P = PREFIX;
// [judul, [[perintah, keterangan], ...]]
const SECTIONS = [
  ['🎴 STICKER', [
    [`${P}s`, 'gambar/video jadi stiker'],
    [`${P}toimg`, 'stiker jadi gambar'],
    [`${P}brat <teks>`, 'stiker gaya Brat'],
    [`${P}bratvid <teks>`, 'Brat animasi'],
    [`${P}bratvid2 <teks>`, 'Brat animasi v2'],
    [`${P}smeme atas|bawah`, 'meme di atas foto'],
    [`${P}saudio`, 'video jadi stiker bersuara'],
    [`${P}stcktiktok <link>`, 'stiker dari komentar TikTok'],
    [`${P}emojimix 😂 😭`, 'gabung 2 emoji jadi stiker'],
    [`${P}take <pack> | <author>`, 'ambil stiker ke pack baru'],
  ]],
  ['🎭 HIBURAN', [
    [`${P}khodam [@user]`, 'cek khodam kamu / orang lain'],
    [`${P}katabijak`, 'kata-kata bijak acak'],
    [`${P}bucin`, 'kata-kata bucin acak'],
    [`${P}lawak`, 'lawakan receh acak'],
    [`${P}galau`, 'kata-kata galau acak'],
  ]],
  ['🏮 GAMBAR & MEME', [
    [`${P}iqc <teks>`, 'chat iPhone palsu'],
    [`${P}meledak`, 'foto + latar meledak'],
    [`${P}quote <teks|warna>`, 'kutipan aesthetic'],
    [`${P}qcwa <teks>`, 'kutipan chat WhatsApp'],
    [`${P}jarvismeme <teks>`, 'meme banner JARVIS'],
    [`${P}nokia teks|nama|judul`, 'SMS Nokia'],
  ]],
  ['🍡 DOWNLOADER', [
    [`${P}aio <link>`, 'otomatis kenali link'],
    [`${P}tiktok <link>`, 'video TikTok'],
    [`${P}ig <link>`, 'Instagram'],
    [`${P}fb <link>`, 'Facebook'],
    [`${P}yt <link>`, 'video YouTube'],
    [`${P}ytmp4 <link>`, 'video YouTube (mp4)'],
    [`${P}ytmp3 <link>`, 'audio YouTube'],
    [`${P}play <judul>`, 'cari & kirim lagu'],
    [`${P}pinterest <link>`, 'Pinterest'],
    [`${P}twitter <link>`, 'Twitter / X'],
  ]],
  ['🎐 TOOLS & FOTO', [
    [`${P}translate <kode> <teks>`, 'terjemahan'],
    [`${P}tts <teks>`, 'teks jadi suara'],
    [`${P}ss <url>`, 'screenshot web'],
    [`${P}shortlink <url>`, 'perpendek link'],
    [`${P}qrcode <teks>`, 'buat QR'],
    [`${P}cuaca <kota>`, 'cuaca'],
    [`${P}kurs 100 usd idr`, 'kurs mata uang'],
    [`${P}cekgempa`, 'gempa terkini'],
    [`${P}fakta`, 'fakta acak'],
    [`${P}remini`, 'HD-in foto buram'],
    [`${P}wink`, 'HD-in foto (AI Wink)'],
    [`${P}removebg`, 'hapus background'],
    [`${P}rndmanime`, 'gambar anime acak'],
    [`${P}rndmmeme`, 'meme acak'],
    [`${P}ttstalk <user>`, 'info akun TikTok'],
    [`${P}lahelu <kata>`, 'cari meme di Lahelu'],
    [`${P}lirik <judul/lirik>`, 'cari lirik lagu'],
    [`${P}getpp`, 'foto profil orang'],
    [`${P}wanted`, 'foto profil jadi poster buronan'],
    [`${P}toaudio`, 'video jadi audio MP3'],
  ]],
  ['🌸 AI', [
    [`${P}ai <pertanyaan>`, 'tanya AI langsung'],
    [`${P}chatai on/off`, 'AI jawab semua chat di sini'],
    [`${P}toanime`, 'foto jadi anime'],
    [`${P}tokartun`, 'foto jadi kartun'],
    [`${P}to3d`, 'foto jadi 3D'],
    [`${P}tosketsa`, 'foto jadi sketsa'],
    [`${P}tohitamputih`, 'foto jadi hitam putih'],
    [`${P}foto jadi <gaya>`, 'foto jadi anime/kartun/3d/sketsa/hitam putih'],
    [`${P}hapus bg`, 'hapus background foto'],
  ]],
  ['💎 AM PREMIUM 💎', [
    [`${P}amsend <email>`, 'kirim permintaan aktivasi (Premium)'],
    [`${P}amverif <email> <link>`, 'verifikasi pakai link email (Premium)'],
    [`${P}belipremium`, 'beli Premium Rp 2.000 / 30 hari'],
    [`${P}cekpremium`, 'cek status Premium kamu'],
  ]],
  ['📢 SALURAN', [
    [`${P}reactch <link> [emoji]`, 'react manual ke postingan channel (owner)'],
  ]],
  ['🎮 GAME', [
    [`${P}uno help`, 'UNO bareng grup'],
    [`${P}kuis <tema>`, 'kuis horror/anime/bola'],
    [`${P}sambung kata`, 'sambung kata'],
    [`${P}siapakahaku`, 'tebak tokoh/benda dari clue'],
  ]],
  ['⛩️ GRUP (admin)', [
    [`${P}kick · ${P}add`, 'keluarkan / tambah'],
    [`${P}promote · ${P}demote`, 'jadi / cabut admin'],
    [`${P}hidetag <teks>`, 'tag semua diam-diam'],
    [`${P}antilink on/off`, 'blok link (sosmed dibiarkan)'],
    [`${P}antitagsw on/off`, 'hapus pesan tag grup di status'],
    [`${P}antivirtex on/off`, 'hapus teks virus/virtex'],
    [`${P}antispam on/off`, 'hapus pesan spam (>6 pesan/10 detik)'],
    [`${P}antikudeta on/off`, 'cegah ambil alih admin'],
    [`${P}welcome on/off`, 'sambutan member baru'],
    [`${P}setwelcome <teks>`, 'atur teks sambutan custom'],
    [`${P}goodbye on/off`, 'kartu member keluar'],
    [`${P}setdeskripsi <teks>`, 'ubah deskripsi grup'],
    [`${P}swgc`, 'foto/video ke Status Grup'],
    [`${P}groupopen · ${P}groupclose`, 'buka / tutup grup'],
  ]],
];

function menuText(pushName) {
  const { jam, tanggal } = wib();
  const blocks = SECTIONS.map(([title, items]) =>
    `┏━━━ ${title}\n${items.map(([c, d]) => `┃ ✿ *${c}*\n┃    ${d}`).join('\n')}\n┗━━━━━━━━━━━━━━`);
  return `⛩️ ═════════════ ⛩️
      🌸 *${BOT_NAME}* 🌸
⛩️ ═════════════ ⛩️

『 ✿ 』 Halo, *${pushName}*
『 ✿ 』 ${jam} WIB · ${tanggal}
『 ✿ 』 Prefix: *${P}*

_Tinggal ketik perintahnya. Contoh:_ *${P}brat halo*

${blocks.join('\n\n')}

🍃 _Ketik ${P}menu kapan saja untuk melihat daftar ini lagi_`;
}

async function sendMainMenu(sock, msg, jid, pushName) {
  const text = menuText(pushName);
  try {
    await sock.sendMessage(jid, { image: fs.readFileSync(BANNER), caption: `🌸 *${BOT_NAME}*` }, { quoted: msg });
    await sock.sendMessage(jid, { text });
  } catch (e) {
    console.error('[menu] banner gagal, kirim teks saja:', e.message);
    await sock.sendMessage(jid, { text }, { quoted: msg });
  }
}

// kompatibilitas: perintah lama (.menusticker dll) menampilkan menu yang sama
const mainMenu = menuText;
const allMenu = () => menuText('Kamu');

module.exports = {
  mainMenu, sendMainMenu,
  stickerMenu: allMenu, downloadMenu: allMenu, toolsMenu: allMenu, aiMenu: allMenu, gameMenu: allMenu, groupMenu: allMenu,
  handleReply: async () => false,
  handlePollVotes: async () => {},
  remember: () => {},
};

     
