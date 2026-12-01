// .galau — kata-kata galau acak dari daftar lokal. Tanpa API.
const GALAU = [
  'Kadang yang paling menyakitkan bukan ditinggal pergi, tapi ditinggal tanpa penjelasan.',
  'Aku baik-baik saja, hanya saja tidak sebahagia kelihatannya.',
  'Rindu itu aneh: orangnya jauh, tapi rasanya dekat sekali di hati.',
  'Aku belajar bahwa tidak semua yang pergi ingin kembali.',
  'Malam ini sepi, seperti hatiku yang sudah lama tidak ada yang mengisi.',
  'Kamu pergi, tapi kenanganmu masih tinggal dan tidak mau bayar sewa.',
  'Aku sudah memaafkanmu, tapi aku belum bisa melupakan rasanya.',
  'Terkadang diam adalah cara paling jujur untuk berkata "aku kecewa".',
  'Aku tersenyum di depan banyak orang, tapi menangis saat sendirian.',
  'Tidak ada yang lebih menyakitkan daripada berpura-pura tidak peduli padahal peduli sekali.',
  'Aku merindukan seseorang yang bahkan tidak merindukanku.',
  'Semua lagu tentang patah hati tiba-tiba terasa seperti ditulis untukku.',
  'Aku tidak membencimu, aku hanya kecewa karena berharap terlalu banyak.',
  'Hujan turun, dan entah kenapa hatiku ikut basah.',
  'Dulu kita sedekat nadi, sekarang sejauh doa yang tidak terjawab.',
  'Aku masih di sini, di tempat terakhir kamu meninggalkanku.',
  'Cinta yang tulus tidak pernah salah, hanya orangnya saja yang salah memilih.',
  'Aku sudah mencoba melupakanmu, tapi ingatan tidak pernah mau bekerja sama.',
  'Yang paling berat dari perpisahan adalah membiasakan diri tanpa kebiasaannya.',
  'Aku tidak menangis karena kamu pergi, aku menangis karena aku masih berharap kamu kembali.',
  'Ada rindu yang tidak bisa disampaikan, hanya bisa dipendam.',
  'Aku baik-baik saja, kata yang paling sering kudustakan.',
  'Kamu adalah bab terindah yang tidak bisa kuulang lagi.',
  'Aku belajar: orang yang paling kita sayang bisa jadi orang yang paling menyakiti.',
  'Jangan tanya kabarku, karena jawabannya selalu "baik" meski tidak.',
  'Aku masih menyimpan semua chat kita, meski sudah tidak ada yang membalas.',
  'Terkadang melepaskan lebih menyakitkan daripada bertahan.',
  'Aku ingin marah, tapi yang tersisa hanya lelah.',
  'Kamu pergi tanpa pamit, aku tinggal tanpa alasan.',
  'Semoga kamu bahagia di sana, meski bukan denganku.',
];

function pickGalau() {
  return GALAU[Math.floor(Math.random() * GALAU.length)];
}

async function cmdGalau(sock, msg, jid) {
  await sock.sendMessage(jid, { text: `🥀 *GALAU*\n\n_"${pickGalau()}"_` }, { quoted: msg });
}

module.exports = { cmdGalau, pickGalau, GALAU };
