// .bucin — kata-kata bucin acak dari daftar lokal. Tanpa API.
const BUCIN = [
  'Aku nggak butuh peta, soalnya tersesat di matamu aja aku rela.',
  'Kamu itu seperti WiFi, sinyalnya selalu bikin aku terhubung.',
  'Kalau kamu jadi senja, aku rela jadi langit yang menunggumu pulang.',
  'Cintaku padamu seperti utang: makin lama makin menumpuk.',
  'Aku bukan pujangga, tapi setiap kali lihat kamu, kata-kata indah datang sendiri.',
  'Kamu itu candu, makin dijauhin makin dicari.',
  'Jangan pergi dulu, hatiku masih butuh kamu sebagai alasannya berdetak.',
  'Aku rela jadi hujan, asal kamu jadi seseorang yang menungguku di bawah payung.',
  'Cinta itu buta, tapi mataku selalu bisa menemukanmu di keramaian.',
  'Kamu itu seperti kopi: pahit di awal, tapi bikin nagih.',
  'Sejak kenal kamu, hariku yang biasa aja jadi berasa liburan.',
  'Kalau rindu itu bisa diukur, jarak kita sudah tidak terhitung lagi.',
  'Aku nggak takut gelap, asal kamu yang jadi cahayanya.',
  'Kamu itu rumah, tempat aku selalu ingin pulang.',
  'Biarlah aku yang mengejar, asal kamu yang jadi tujuannya.',
  'Senyummu itu seperti matahari pagi: sederhana tapi bikin hangat.',
  'Aku tidak butuh alasan untuk mencintaimu, kamu sendiri sudah cukup jadi alasannya.',
  'Kalau kamu bintang, aku rela jadi langit malam yang menjaga.',
  'Rindu itu berat, tapi lebih berat lagi pura-pura tidak rindu.',
  'Kamu itu seperti lagu favorit: didengar berkali-kali pun tidak pernah bosan.',
  'Aku mau jadi alasan kenapa kamu tersenyum hari ini.',
  'Cinta sejati itu bukan yang sempurna, tapi yang tetap bertahan saat semuanya tidak sempurna.',
  'Jangan jadi hujan yang datang lalu pergi, jadilah pelangi yang tinggal di hati.',
  'Aku bukan yang terbaik, tapi aku yang paling tulus mencintaimu.',
  'Kalau mencintaimu itu salah, aku tidak mau benar.',
  'Kamu itu seperti oksigen: tidak terlihat, tapi aku tidak bisa hidup tanpamu.',
  'Setiap kali kamu online, hatiku langsung ikut online juga.',
  'Aku rela antre seumur hidup, asal di ujung antrean ada kamu.',
  'Cinta itu sederhana: kamu bahagia, aku ikut bahagia.',
  'Jangan pernah ragukan cintaku, karena namamu sudah tertulis rapi di hatiku.',
];

function pickBucin() {
  return BUCIN[Math.floor(Math.random() * BUCIN.length)];
}

async function cmdBucin(sock, msg, jid) {
  await sock.sendMessage(jid, { text: `💕 *BUCIN*\n\n_"${pickBucin()}"_` }, { quoted: msg });
}

module.exports = { cmdBucin, pickBucin, BUCIN };
