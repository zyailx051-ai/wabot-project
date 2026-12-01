// .lawak — lawakan receh acak dari daftar lokal. Tanpa API.
const LAWAK = [
  'Kenapa ayam menyeberang jalan? Karena dia mau ke seberang. Udah, itu aja.',
  'Apa bedanya kamu sama jam dinding? Jam dinding dipajang, kamu dipuja.',
  'Kenapa buku matematika sedih? Karena dia punya banyak masalah.',
  'Guru: "Siapa yang bisa jawab?" Murid: "Saya, Bu, tapi jawabannya salah."',
  'Kenapa kucing tidak pernah menang lomba lari? Karena dia selalu pakai "paw" saja.',
  'Apa yang dikatakan pensil ke penghapus? "Kamu selalu menghapus kesalahanku, makasih ya."',
  'Kenapa komputer tidak bisa berenang? Karena dia takut virus.',
  'Ditanya: "Kamu kerja apa?" Jawab: "Kerja keras." Ditanya lagi: "Gajinya berapa?" Jawab: "Masih diusahakan."',
  'Kenapa bulan tidak pernah pinjam uang ke matahari? Karena matahari selalu "terik" menagih.',
  'Apa bedanya mantan sama wifi tetangga? Wifi tetangga kadang masih nyambung, mantan sudah tidak.',
  'Kenapa es batu tidak pernah bohong? Karena dia selalu "cool" apa adanya.',
  'Pria: "Sayang, aku mau jujur." Wanita: "Jujur aja." Pria: "Aku lupa bawa dompet."',
  'Kenapa ayam tidak pernah masuk sekolah? Karena dia sudah jadi "ayam" kampus.',
  'Apa yang dilakukan semut kalau ketemu gula? Langsung "manis" senyum.',
  'Kenapa tukang parkir selalu bahagia? Karena hidupnya selalu "parkir" di tempat yang tepat.',
  'Ditanya pacar: "Kamu sayang aku nggak?" Jawab: "Sayang banget, sampai lupa makan." Pacar: "Terus?" Jawab: "Terus aku makan lagi."',
  'Kenapa ikan tidak pernah sekolah? Karena dia sudah "lumba-lumba" pintar.',
  'Apa bedanya kamu sama kulkas? Kulkas dingin di luar hangat di dalam, kamu hangat di luar dingin di dalam. Eh kebalik.',
  'Kenapa jam dinding selalu tepat waktu? Karena dia tidak pernah "telat" mikir.',
  'Anak: "Bu, aku mau jadi astronot." Ibu: "Bagus, biar bisa jauh dari utang bapakmu."',
  'Kenapa sapi tidak bisa main bola? Karena dia selalu "moo"ving lambat.',
  'Apa yang dikatakan kopi ke gula? "Tanpamu, hidupku pahit."',
  'Kenapa lampu tidak pernah stres? Karena dia selalu "terang" pikirannya.',
  'Pria: "Aku akan selalu ada untukmu." Wanita: "Beneran?" Pria: "Iya, kecuali pas ada diskon game."',
  'Kenapa gajah tidak bisa pakai komputer? Karena dia takut "mouse".',
  'Apa bedanya hujan sama kamu? Hujan turun lalu reda, kamu datang lalu bikin hati berdebar.',
  'Kenapa kursi tidak pernah curhat? Karena dia selalu "duduk" mendengarkan.',
  'Ditanya: "Hobi kamu apa?" Jawab: "Tidur." Ditanya: "Prestasinya?" Jawab: "Bisa tidur di mana aja."',
  'Kenapa pintu tidak pernah marah? Karena dia selalu "terbuka" menerima.',
  'Apa yang dilakukan lebah kalau lagi galau? Dia "nge-bee" sendirian.',
];

function pickLawak() {
  return LAWAK[Math.floor(Math.random() * LAWAK.length)];
}

async function cmdLawak(sock, msg, jid) {
  await sock.sendMessage(jid, { text: `😂 *LAWAK RECEH*\n\n${pickLawak()}` }, { quoted: msg });
}

module.exports = { cmdLawak, pickLawak, LAWAK };
