// .katabijak — kata-kata bijak acak dari daftar lokal. Tanpa API.
const KATA_BIJAK = [
  'Hidup itu seperti naik sepeda: supaya tetap seimbang, kamu harus terus bergerak.',
  'Jangan menunggu waktu yang tepat. Waktunya tidak akan pernah tepat.',
  'Kesuksesan adalah hasil dari persiapan, kerja keras, dan belajar dari kegagalan.',
  'Orang yang paling kuat bukanlah yang tidak pernah jatuh, tapi yang selalu bangkit setiap kali jatuh.',
  'Jangan bandingkan hidupmu dengan orang lain. Matahari dan bulan bersinar di waktunya masing-masing.',
  'Masa depan tergantung pada apa yang kamu lakukan hari ini.',
  'Kegagalan adalah guru terbaik, asal kamu mau belajar darinya.',
  'Bermimpilah setinggi langit, jika engkau jatuh, engkau akan jatuh di antara bintang-bintang.',
  'Tidak ada jalan pintas menuju tempat yang layak dituju.',
  'Kebahagiaan bukan soal memiliki segalanya, tapi mensyukuri apa yang ada.',
  'Waktu yang kamu nikmati dengan sia-sia bukanlah waktu yang sia-sia.',
  'Jangan takut bermimpi besar, tapi jangan lupa bekerja keras untuk mewujudkannya.',
  'Orang sukses melihat peluang di setiap kesulitan, orang gagal melihat kesulitan di setiap peluang.',
  'Kesabaran adalah kunci dari semua pintu yang terkunci.',
  'Hidup ini terlalu singkat untuk dihabiskan dengan membenci.',
  'Belajar dari kemarin, hiduplah untuk hari ini, berharaplah untuk esok.',
  'Perubahan besar dimulai dari langkah kecil yang berani.',
  'Jangan biarkan ketakutanmu lebih besar dari mimpimu.',
  'Ilmu tanpa amal adalah pohon tanpa buah.',
  'Kesuksesan tidak datang kepada mereka yang menunggu, tapi kepada mereka yang bergerak.',
  'Hargai setiap proses, karena hasil yang baik butuh waktu.',
  'Jangan menyerah hanya karena hari ini berat. Besok bisa jadi lebih baik.',
  'Orang bijak belajar dari kesalahan orang lain, orang pintar belajar dari kesalahannya sendiri.',
  'Ketenangan adalah kekuatan yang paling sering diremehkan.',
  'Jangan menyesali masa lalu, perbaiki masa depanmu.',
  'Semakin keras kamu bekerja untuk sesuatu, semakin besar rasa bangga saat mencapainya.',
  'Kualitas hidupmu ditentukan oleh kualitas pikiranmu.',
  'Tidak ada yang tidak mungkin bagi orang yang mau berusaha.',
  'Jadilah versi terbaik dari dirimu, bukan salinan orang lain.',
  'Sabar itu bukan menunggu tanpa berbuat apa-apa, tapi tetap tenang sambil terus berusaha.',
  'Setiap hari adalah kesempatan baru untuk menjadi lebih baik.',
  'Jangan ukur kekayaanmu dari uang, tapi dari hal-hal yang tidak bisa dibeli.',
  'Keberanian bukan berarti tidak takut, tapi tetap melangkah meski takut.',
  'Orang yang bersyukur tidak pernah merasa kekurangan.',
  'Kritik yang membangun lebih berharga daripada pujian yang kosong.',
  'Jangan biarkan pendapat orang lain menentukan siapa dirimu.',
  'Hidup adalah 10% apa yang terjadi padamu dan 90% bagaimana kamu meresponsnya.',
  'Bersyukurlah hari ini, karena kemarin sudah lewat dan esok belum tentu datang.',
  'Teman sejati adalah mereka yang tetap tinggal saat semua orang pergi.',
  'Kerja keras mengalahkan bakat saat bakat tidak mau bekerja keras.',
];

function pickKataBijak() {
  return KATA_BIJAK[Math.floor(Math.random() * KATA_BIJAK.length)];
}

async function cmdKataBijak(sock, msg, jid) {
  await sock.sendMessage(jid, { text: `💡 *KATA BIJAK*\n\n_"${pickKataBijak()}"_` }, { quoted: msg });
}

module.exports = { cmdKataBijak, pickKataBijak, KATA_BIJAK };
