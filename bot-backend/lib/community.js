// Chat komunitas publik di web (grup chat tunggal): pesan, foto/video, profil, laporan bug.
// Data disimpan di CHAT_DATA_DIR (default ./data). Di Railway pasang Volume ke folder itu supaya tidak hilang saat deploy.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = path.resolve(process.env.CHAT_DATA_DIR || path.join(__dirname, '..', 'data'));
const MEDIA_DIR = path.join(DIR, 'media');
const DB_FILE = path.join(DIR, 'chat.json');
const MAX_MSGS = 300;
const ADMIN_KEY = process.env.ADMIN_KEY || '';
fs.mkdirSync(MEDIA_DIR, { recursive: true });

let db = { nextId: 1, messages: [], profiles: {}, deleted: [], banned: [], stories: [], nextStoryId: 1, activeQuiz: null, askedIds: [], group: { name: 'Komunitas', desc: '', photo: '', ownerUid: null } };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) }; } catch (e) { /* mulai baru */ }
if (!('activeQuiz' in db)) db.activeQuiz = null;
if (!Array.isArray(db.askedIds)) db.askedIds = [];
if (!db.group || typeof db.group !== 'object') db.group = { name: 'Komunitas', desc: '', photo: '', ownerUid: null };
if (typeof db.group.name !== 'string' || !db.group.name) db.group.name = 'Komunitas';
if (typeof db.group.desc !== 'string') db.group.desc = '';
if (typeof db.group.photo !== 'string') db.group.photo = '';
// Nomor revisi per pesan: naik tiap ada perubahan (reaksi/pin/vote/edit/hapus)
// supaya poll bisa mengirim pesan lama yang berubah tanpa mengirim ulang semua.
let revCounter = db.messages.reduce((a, m) => Math.max(a, m.v || 0), 0);
const bump = (m) => { m.v = ++revCounter; };
let saveTimer = null;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { try { fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch (e) { console.error('[chat] gagal simpan:', e.message); } }, 800);
};

const PID_RE = /^[a-zA-Z0-9-]{16,64}$/;
const uidOf = (pid) => crypto.createHash('sha256').update('wabot:' + pid).digest('hex').slice(0, 12);
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const PALETTE = ['#3ddc97', '#f2b84b', '#ef6a6a', '#6aa8ef', '#c58bf0', '#ef8bc1', '#8be3ef'];

// ---- jenis file yang diizinkan (cek byte awal, bukan sekadar ekstensi) ----
function sniff(b) {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8) return { ext: 'jpg', type: 'image', mime: 'image/jpeg' };
  if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return { ext: 'png', type: 'image', mime: 'image/png' };
  if (b.toString('ascii', 0, 3) === 'GIF') return { ext: 'gif', type: 'image', mime: 'image/gif' };
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', type: 'image', mime: 'image/webp' };
  if (b.toString('ascii', 4, 8) === 'ftyp') return { ext: 'mp4', type: 'video', mime: 'video/mp4' };
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { ext: 'webm', type: 'video', mime: 'video/webm' };
  return null;
}
const MIME = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm', m4a: 'audio/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', weba: 'audio/webm' };

// ---- audio (pesan suara): kenali dari magic bytes, bukan ekstensi ----
function sniffAudio(b) {
  if (b.length < 12) return null;
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { ext: 'webm', type: 'audio', mime: 'audio/webm' };
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return { ext: 'mp3', type: 'audio', mime: 'audio/mpeg' };
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return { ext: 'mp3', type: 'audio', mime: 'audio/mpeg' };
  if (b.toString('ascii', 0, 4) === 'OggS') return { ext: 'ogg', type: 'audio', mime: 'audio/ogg' };
  if (b.toString('ascii', 4, 8) === 'ftyp') return { ext: 'm4a', type: 'audio', mime: 'audio/mp4' };
  return null;
}

// ---- pembatas laju sederhana ----
const hits = new Map();
function limited(key, max, ms) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < ms);
  arr.push(now);
  hits.set(key, arr);
  return arr.length > max;
}
const online = new Map(); // uid -> last seen
const typing = new Map(); // uid -> last typing ts (kedaluwarsa ~8 detik)
const REACT_EMOJIS = ['❤️', '😂', '🔥', '👍', '😮', '😢'];
const GROUP_PHOTO_RE = /^[a-f0-9]{24}\.(jpg|png|webp)$/;

function profileOf(pid) {
  const uid = uidOf(pid);
  if (!db.profiles[uid]) {
    db.profiles[uid] = { name: 'Tamu ' + uid.slice(0, 4), bio: '', avatar: '', color: PALETTE[parseInt(uid.slice(0, 2), 16) % PALETTE.length], joined: Date.now() };
    save();
  }
  return { uid, p: db.profiles[uid] };
}
const publicProfile = (uid, p) => ({ uid, name: p.name, bio: p.bio, avatar: p.avatar, color: p.color, joined: p.joined });

// ---- story (status): kedaluwarsa 24 jam seperti WhatsApp ----
const STORY_TTL = 24 * 3600 * 1000;
const MAX_STORIES = 100;
function mediaReferenced(file) {
  for (const m of db.messages) {
    if (m.media && m.media.file === file) return true;
    if (m.replyTo && m.replyTo.media && m.replyTo.media.file === file) return true;
  }
  for (const s of db.stories) if (s.media && s.media.file === file) return true;
  return false;
}
function pruneStories() {
  const now = Date.now();
  const expired = db.stories.filter((s) => s.expiresAt <= now);
  let changed = false;
  if (expired.length) {
    const ids = new Set(expired.map((s) => s.id));
    db.stories = db.stories.filter((s) => !ids.has(s.id));
    for (const s of expired) if (s.media && !mediaReferenced(s.media.file)) fs.rm(path.join(MEDIA_DIR, s.media.file), () => {});
    changed = true;
  }
  if (db.stories.length > MAX_STORIES) {
    const cut = db.stories.splice(0, db.stories.length - MAX_STORIES);
    for (const s of cut) if (s.media && !mediaReferenced(s.media.file)) fs.rm(path.join(MEDIA_DIR, s.media.file), () => {});
    changed = true;
  }
  if (changed) save();
}

// ---- foto sekali lihat (view once): TTL 24 jam, token sekali pakai ----
const VO_TTL = 24 * 3600 * 1000;
const voTokens = new Map(); // token -> { file, msgId, uid, exp }
const voInFlight = new Set(); // "msgId:uid" yang sedang dilayani
function voFileSet() {
  const s = new Set();
  for (const m of db.messages) if (m.media && m.media.viewOnce && m.media.file) s.add(m.media.file);
  return s;
}
function isVoFile(f) { return voFileSet().has(f); }
function pruneViewOnce() {
  const now = Date.now();
  let changed = false;
  for (const m of db.messages) {
    if (m.media && m.media.viewOnce && !m.media.expired && m.voExpiresAt && now > m.voExpiresAt) {
      const f = m.media.file;
      m.media.expired = true; m.media.file = null;
      if (f && !mediaReferenced(f)) fs.rm(path.join(MEDIA_DIR, f), () => {});
      changed = true;
    }
  }
  if (changed) save();
}
// Tampilan pesan yang aman untuk dikirim ke client: nama file foto sekali
// lihat TIDAK PERNAH dibocorkan; yang dikirim hanya statusnya.
function publicMsg(m, reqUid) {
  let out = m;
  if (m.media && m.media.viewOnce) {
    const viewedBy = Array.isArray(m.viewedBy) ? m.viewedBy : [];
    out = { ...m, media: { type: 'image', viewOnce: true, expired: !!m.media.expired }, viewedByMe: !!reqUid && viewedBy.includes(reqUid), openedCount: viewedBy.length };
  }
  // Jangan bocorkan daftar "hapus untuk saya" ke client lain.
  if (Array.isArray(m.deletedFor) && m.deletedFor.length) { out = { ...out }; delete out.deletedFor; }
  return out;
}

// ---- kuis: bank soal pengetahuan umum (jawaban singkat 1-3 kata) ----
const QUIZ_BANK = [
  { q: 'Ibu kota Indonesia?', a: 'Jakarta' },
  { q: 'Ibu kota Jawa Barat?', a: 'Bandung' },
  { q: 'Hewan tercepat di darat?', a: 'Cheetah' },
  { q: 'Berapakah 7 x 8?', a: '56' },
  { q: 'Planet terdekat dari Matahari?', a: 'Merkurius' },
  { q: 'Apa warna bendera Indonesia?', a: 'Merah putih' },
  { q: 'Berapa jumlah hari dalam seminggu?', a: '7' },
  { q: 'Sungai terpanjang di dunia?', a: 'Nil' },
  { q: 'Benua terbesar di dunia?', a: 'Asia' },
  { q: 'Berapakah 15 + 27?', a: '42' },
  { q: 'Hewan yang bisa terbang tapi bukan burung?', a: 'Kelelawar' },
  { q: 'Ibu kota Jepang?', a: 'Tokyo' },
  { q: 'Berapa jumlah kaki laba-laba?', a: '8' },
  { q: 'Buah yang identik dengan Newton?', a: 'Apel' },
  { q: 'Mata uang Jepang?', a: 'Yen' },
  { q: 'Berapakah 100 - 37?', a: '63' },
  { q: 'Organ tubuh untuk berpikir?', a: 'Otak' },
  { q: 'Negara dengan penduduk terbanyak di dunia?', a: 'India' },
  { q: 'Ibu kota Australia?', a: 'Canberra' },
  { q: 'Berapakah 9 x 9?', a: '81' },
  { q: 'Hewan terbesar di dunia?', a: 'Paus biru' },
  { q: 'Apa warna daun yang sehat?', a: 'Hijau' },
  { q: 'Berapa sisi segitiga?', a: '3' },
  { q: 'Ibu kota Perancis?', a: 'Paris' },
  { q: 'Alat untuk melihat bintang?', a: 'Teleskop' },
  { q: 'Berapakah 50 : 5?', a: '10' },
  { q: 'Negara penghasil kopi terbesar?', a: 'Brasil' },
  { q: 'Ibu kota Mesir?', a: 'Kairo' },
  { q: 'Hewan berkantung dari Australia?', a: 'Kanguru' },
  { q: 'Berapakah 12 x 3?', a: '36' },
  { q: 'Planet terbesar di tata surya?', a: 'Jupiter' },
  { q: 'Ibu kota Korea Selatan?', a: 'Seoul' },
  { q: 'Berapa warna pelangi?', a: '7' },
  { q: 'Makanan pokok orang Indonesia?', a: 'Nasi' },
  { q: 'Berapakah 25 + 25?', a: '50' },
  { q: 'Hewan putih yang hidup di kutub utara?', a: 'Beruang kutub' },
  { q: 'Ibu kota Inggris?', a: 'London' },
  { q: 'Bahasa yang dipakai di Brasil?', a: 'Portugis' },
  { q: 'Berapakah 8 x 7?', a: '56' },
  { q: 'Danau terbesar di Indonesia?', a: 'Toba' },
  { q: 'Ibu kota Thailand?', a: 'Bangkok' },
  { q: 'Berapa jam dalam sehari?', a: '24' },
  { q: 'Burung yang tidak bisa terbang tapi pandai berenang?', a: 'Penguin' },
  { q: 'Berapakah 90 - 45?', a: '45' },
  { q: 'Negara terkecil di dunia?', a: 'Vatikan' },
  { q: 'Ibu kota Italia?', a: 'Roma' },
  { q: 'Hewan yang bisa mengubah warna kulit?', a: 'Bunglon' },
  { q: 'Berapakah 6 x 6?', a: '36' },
  { q: 'Gunung tertinggi di dunia?', a: 'Everest' },
  { q: 'Ibu kota Spanyol?', a: 'Madrid' },
  { q: 'Berapa bulan dalam setahun?', a: '12' },
  { q: 'Serangga penghasil madu?', a: 'Lebah' },
  { q: 'Berapakah 11 x 11?', a: '121' },
  { q: 'Ibu kota Kanada?', a: 'Ottawa' },
  { q: 'Lautan terluas di dunia?', a: 'Pasifik' },
  { q: 'Hewan peliharaan yang mengeong?', a: 'Kucing' },
  { q: '1000 gram sama dengan berapa kilogram?', a: '1' },
  { q: 'Ibu kota Belanda?', a: 'Amsterdam' },
  { q: 'Apa nama planet tempat kita tinggal?', a: 'Bumi' },
  { q: 'Berapakah 5 x 5 + 5?', a: '30' },
  { q: 'Ibu kota Vietnam?', a: 'Hanoi' },
  { q: 'Hewan yang lambat dan membawa rumahnya?', a: 'Siput' },
];

// ---- AI @aiwabot (Pollinations text API, gratis tanpa key) ----
const AI_UID = 'aiwabot';
const AI_NAME = 'AI WaBot';
const AI_COLOR = '#25d366';
const AI_RATE_MS = 15000; // 1 panggilan per 15 detik (global)
const AI_DAY_CAP = 80;    // maks 80 panggilan per hari
let aiLastCall = 0, aiDay = '', aiCount = 0;

const normAns = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

// Simpan pesan bot (AI / Kuis) langsung ke db — TIDAK lewat alur /send,
// supaya pesan bot tidak memicu AI atau kuis lagi.
function pushBotMsg(o) {
  const m = { id: db.nextId++, uid: o.uid, name: o.name, avatar: '', color: o.color || '#25d366', text: o.text || '', media: null, ts: Date.now(), replyTo: o.replyTo || null, v: ++revCounter };
  if (o.ai) m.ai = true;
  if (o.quiz) m.quiz = true;
  db.messages.push(m);
  while (db.messages.length > MAX_MSGS) {
    const old = db.messages.shift();
    if (old.media && old.media.file && !mediaReferenced(old.media.file)) fs.rm(path.join(MEDIA_DIR, old.media.file), () => {});
  }
  save();
  return m;
}

async function askAI(question, contextLines) {
  const prompt = `Kamu adalah AI WaBot, asisten santai di grup chat WhatsApp. Jawab dalam Bahasa Indonesia, santai seperti teman, singkat maksimal 400 karakter, tanpa format markdown yang rumit.\n\nPercakapan terakhir:\n${contextLines}\n\nPertanyaan: ${question}`;
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 20000);
  try {
    const headers = {};
    if (process.env.POLLINATIONS_KEY) headers.Authorization = 'Bearer ' + process.env.POLLINATIONS_KEY;
    const r = await fetch('https://text.pollinations.ai/' + encodeURIComponent(prompt) + '?model=openai', { signal: ctrl.signal, headers });
    if (!r.ok) { const e = new Error('AI HTTP ' + r.status); e.status = r.status; throw e; }
    const t = (await r.text()).trim();
    return t ? t.slice(0, 600) : '';
  } finally { clearTimeout(to); }
}

async function handleAiMention(msg) {
  const question = msg.text.replace(/@aiwabot|@ai/gi, ' ').replace(/\s+/g, ' ').trim();
  const replyTo = { type: 'msg', id: msg.id, name: msg.name, text: (msg.text || '').slice(0, 200), media: null };
  const reply = (text) => pushBotMsg({ uid: AI_UID, name: AI_NAME, color: AI_COLOR, ai: true, replyTo, text });
  if (!question) { reply('Halo! Tag aku @aiwabot lalu tulis pertanyaanmu, aku jawab.'); return; }
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  if (today !== aiDay) { aiDay = today; aiCount = 0; }
  if (now - aiLastCall < AI_RATE_MS || aiCount >= AI_DAY_CAP) {
    reply('🤖 Aku lagi istirahat dulu ya, coba tag aku lagi nanti.');
    return;
  }
  aiLastCall = now; aiCount++;
  const ctx = db.messages.slice(-8).map((m) => `${m.name}: ${m.text || '[media]'}`).join('\n');
  try {
    const ans = await askAI(question, ctx);
    reply(ans || '🤖 AI lagi nggak bisa jawab, coba lagi sebentar lagi.');
  } catch (e) {
    if (e && (e.status === 402 || e.status === 429)) reply('🤖 Kuota AI gratis hari ini habis, coba lagi besok ya.');
    else reply('🤖 AI lagi nggak bisa jawab, coba lagi sebentar lagi.');
  }
}

// ---- kuis ----
const QUIZ_UID = 'kuis';
const QUIZ_NAME = 'Kuis WaBot';
function pickQuizQuestion() {
  let unused = QUIZ_BANK.map((_, i) => i).filter((i) => !db.askedIds.includes(i));
  if (!unused.length) { db.askedIds = []; unused = QUIZ_BANK.map((_, i) => i); }
  const idx = unused[Math.floor(Math.random() * unused.length)];
  db.askedIds.push(idx);
  return { idx, ...QUIZ_BANK[idx] };
}
function quizAnswerCorrect(text, answer) {
  const t = normAns(text), a = normAns(answer);
  if (!t || !a) return false;
  if (t === a) return true;
  if (String(text).length < 60) {
    const esc = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp('(^|\\s)' + esc + '(\\s|$)', 'u').test(t)) return true;
  }
  return false;
}

module.exports = function mount(app, express) {
  const bad = (res, code, error) => res.status(code).json({ error });
  const who = (req, res) => {
    const pid = (req.body && req.body.pid) || req.query.pid || req.get('x-pid');
    if (!PID_RE.test(pid || '')) { bad(res, 400, 'pid tidak valid'); return null; }
    const uid = uidOf(pid);
    if (db.banned.includes(uid)) { bad(res, 403, 'Akunmu diblokir dari komunitas.'); return null; }
    return { pid, ...profileOf(pid) };
  };

  app.get('/api/chat/poll', (req, res) => {
    pruneViewOnce();
    const after = parseInt(req.query.after, 10) || 0;
    const clientRev = parseInt(req.query.rev, 10) || 0;
    const pid = req.query.pid;
    if (PID_RE.test(pid || '')) online.set(uidOf(pid), Date.now());
    for (const [k, t] of online) if (Date.now() - t > 60000) online.delete(k);
    for (const [k, t] of typing) if (Date.now() - t > 8000) typing.delete(k);
    const reqUid = PID_RE.test(pid || '') ? uidOf(pid) : null;
    let list = after ? db.messages.filter((m) => m.id > after) : db.messages.slice(-100);
    // Pesan yang dihapus "untuk saya" tidak dikirim ke uid itu.
    if (reqUid) list = list.filter((m) => !(Array.isArray(m.deletedFor) && m.deletedFor.includes(reqUid)));
    // Pesan lama yang berubah (reaksi/pin/vote/edit) sejak rev client.
    const updated = db.messages.filter((m) => (m.v || 0) > clientRev && m.id <= after && !(Array.isArray(m.deletedFor) && reqUid && m.deletedFor.includes(reqUid)));
    // Status foto sekali lihat yang sudah ada (biar pengirim bisa melihat
    // "Sudah dibuka" tanpa menunggu pesan baru masuk).
    const voStatus = db.messages.filter((m) => m.media && m.media.viewOnce).map((m) => ({ id: m.id, viewedByMe: reqUid ? (m.viewedBy || []).includes(reqUid) : false, openedCount: (m.viewedBy || []).length, expired: !!(m.media && m.media.expired) }));
    const onlineUsers = [...online.keys()].map((uid) => { const p = db.profiles[uid]; return p ? { uid, name: p.name, avatar: p.avatar, color: p.color } : { uid, name: 'Tamu', avatar: '', color: '#3ddc97' }; });
    const typingUsers = [...typing.keys()].filter((uid) => uid !== reqUid && online.has(uid)).map((uid) => { const p = db.profiles[uid]; return { uid, name: p ? p.name : 'Tamu' }; });
    const pins = db.messages.filter((m) => m.pinned && !m.deleted).map((m) => publicMsg(m, reqUid));
    res.json({ messages: list.map((m) => publicMsg(m, reqUid)), updated: updated.map((m) => publicMsg(m, reqUid)), rev: revCounter, voStatus, deleted: db.deleted.slice(-200), online: online.size, onlineUsers, typing: typingUsers, pins, group: { name: db.group.name, desc: db.group.desc, photo: db.group.photo, ownerUid: db.group.ownerUid }, isOwner: !!reqUid && db.group.ownerUid === reqUid, me: PID_RE.test(pid || '') ? publicProfile(uidOf(pid), profileOf(pid).p) : null });
  });

  app.post('/api/chat/send', (req, res) => {
    const u = who(req, res); if (!u) return;
    if (limited('send:' + u.uid, 12, 30000) || limited('sendip:' + req.ip, 40, 60000)) return bad(res, 429, 'Pelan-pelan ya, kamu mengirim terlalu cepat.');
    const text = clean(req.body.text, 1000);
    // Stiker: satu emoji besar, dikirim sebagai pesan tipe 'sticker'.
    const sticker = typeof req.body.sticker === 'string' ? clean(req.body.sticker, 10) : '';
    let media = null;
    const m = req.body.media;
    if (m && typeof m.url === 'string') {
      const f = m.url.split('/media/')[1];
      if (f && /^[a-f0-9]{24}\.(jpg|png|gif|webp|mp4|webm|mp3|ogg|m4a|weba)$/.test(f) && fs.existsSync(path.join(MEDIA_DIR, f))) {
        const type = /\.(mp4|webm)$/.test(f) ? 'video' : /\.(mp3|ogg|m4a|weba)$/.test(f) ? 'audio' : 'image';
        media = { type, file: f };
        if (type === 'image' && m.viewOnce === true) media.viewOnce = true; // hanya foto
      }
    }
    if (!text && !media && !sticker) return bad(res, 400, 'Pesan kosong.');
    const isQuizCmd = text.trim().toLowerCase().startsWith('.kuis');
    const mentionsAI = /@aiwabot\b|@ai\b/i.test(text) && u.uid !== AI_UID;
    // Balasan: snapshot pesan/story yang dibalas (nama + cuplikan + media),
    // supaya kutipan tetap tampil walau pesan aslinya terhapus.
    let replyTo = null;
    const rt = req.body.replyTo;
    if (rt && typeof rt === 'object') {
      const t = rt.type === 'story' ? 'story' : 'msg';
      const rid = Number(rt.id);
      const rname = clean(rt.name, 24);
      const rtext = clean(rt.text, 200);
      let rmedia = null;
      if (rt.media && typeof rt.media === 'object') {
        const f = String(rt.media.file || '');
        const mt = rt.media.type === 'video' ? 'video' : rt.media.type === 'audio' ? 'audio' : 'image';
        if (/^[a-f0-9]{24}\.(jpg|png|gif|webp|mp4|webm|mp3|ogg|m4a|weba)$/.test(f) && fs.existsSync(path.join(MEDIA_DIR, f)) && !isVoFile(f)) rmedia = { type: mt, file: f };
      }
      if (Number.isInteger(rid) && rid > 0 && rname) {
        // Kutipan ke foto sekali lihat: tanpa thumbnail, tanpa bocoran file.
        const src = t === 'msg' ? db.messages.find((x) => x.id === rid) : null;
        if (src && src.media && src.media.viewOnce) replyTo = { type: t, id: rid, name: rname, text: 'Foto sekali lihat', media: null };
        else replyTo = { type: t, id: rid, name: rname, text: rtext, media: rmedia };
      }
    }
    const msg = { id: db.nextId++, uid: u.uid, name: u.p.name, avatar: u.p.avatar, color: u.p.color, text, media, bug: !!req.body.bug, ts: Date.now(), replyTo, v: ++revCounter };
    if (sticker) msg.sticker = sticker;
    if (media && media.viewOnce) { msg.viewedBy = []; msg.voExpiresAt = Date.now() + VO_TTL; }
    db.messages.push(msg);
    while (db.messages.length > MAX_MSGS) {
      const old = db.messages.shift();
      if (old.media && old.media.file && !mediaReferenced(old.media.file)) fs.rm(path.join(MEDIA_DIR, old.media.file), () => {});
    }
    save();
    // ---- kuis .kuis ----
    if (isQuizCmd) {
      if (db.activeQuiz) {
        pushBotMsg({ uid: QUIZ_UID, name: QUIZ_NAME, quiz: true, text: `Masih ada kuis yang belum dijawab nih!\n❓ ${db.activeQuiz.q}\nKetik jawabannya di chat.` });
      } else {
        const picked = pickQuizQuestion();
        db.activeQuiz = { qid: picked.idx, q: picked.q, a: picked.a, askedBy: u.uid, askedByName: u.p.name, ts: Date.now() };
        save();
        pushBotMsg({ uid: QUIZ_UID, name: QUIZ_NAME, quiz: true, text: `🧠 KUIS!\n❓ ${picked.q}\nJawab di chat — yang benar langsung di-tag!` });
      }
    } else if (db.activeQuiz && u.uid !== QUIZ_UID && u.uid !== AI_UID && quizAnswerCorrect(text, db.activeQuiz.a)) {
      const ans = db.activeQuiz.a;
      db.activeQuiz = null;
      save();
      pushBotMsg({ uid: QUIZ_UID, name: QUIZ_NAME, quiz: true, text: `🎉 @${u.p.name} berhasil menjawab!\n✅ Jawaban benar: ${ans}\nKetik .kuis lagi untuk soal baru!` });
    }
    // ---- AI @aiwabot (fire-and-forget; balasan masuk lewat poll) ----
    if (mentionsAI) handleAiMention(msg);
    res.json({ message: publicMsg(msg, u.uid) });
  });

  // ---- story (status) 24 jam ----
  app.get('/api/chat/stories', (req, res) => {
    pruneStories();
    const pid = req.query.pid;
    if (PID_RE.test(pid || '')) online.set(uidOf(pid), Date.now());
    res.json({ stories: db.stories.slice().sort((a, b) => a.ts - b.ts) });
  });

  app.post('/api/chat/story', (req, res) => {
    const u = who(req, res); if (!u) return;
    if (limited('story:' + u.uid, 10, 600000)) return bad(res, 429, 'Terlalu sering membuat story, tunggu sebentar.');
    const kind = req.body.kind === 'image' || req.body.kind === 'video' ? req.body.kind : 'text';
    const text = clean(req.body.text, 200);
    let bg = null;
    if (typeof req.body.bg === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.body.bg)) bg = req.body.bg;
    if (kind === 'text' && !bg) bg = '#128C7E';
    let media = null;
    if (kind !== 'text') {
      const m = req.body.media;
      if (m && typeof m.url === 'string') {
        const f = m.url.split('/media/')[1];
        if (f && /^[a-f0-9]{24}\.(jpg|png|gif|webp|mp4|webm)$/.test(f) && fs.existsSync(path.join(MEDIA_DIR, f))) media = { type: /\.(mp4|webm)$/.test(f) ? 'video' : 'image', file: f };
      }
      if (!media) return bad(res, 400, 'Story foto/video butuh media yang sudah diunggah.');
    }
    if (kind === 'text' && !text) return bad(res, 400, 'Story teks tidak boleh kosong.');
    pruneStories();
    const now = Date.now();
    const s = { id: db.nextStoryId++, uid: u.uid, name: u.p.name, avatar: u.p.avatar, color: u.p.color, kind, text, bg, media, ts: now, expiresAt: now + STORY_TTL };
    db.stories.push(s);
    save();
    res.json({ story: s });
  });

  // ---- hapus story (hanya pemiliknya) ----
  app.delete('/api/chat/story/:id', (req, res) => {
    const u = who(req, res); if (!u) return;
    const id = Number(req.params.id);
    const i = db.stories.findIndex((s) => s.id === id);
    if (i < 0) return bad(res, 404, 'Story tidak ditemukan.');
    if (db.stories[i].uid !== u.uid) return bad(res, 403, 'Story ini bukan milikmu.');
    const [s] = db.stories.splice(i, 1);
    if (s.media && s.media.file && !mediaReferenced(s.media.file)) fs.rm(path.join(MEDIA_DIR, s.media.file), () => {});
    save();
    res.json({ ok: true });
  });

  // ---- hapus pesan: scope 'me' (hanya di layar pengirim) atau 'all' (untuk semua, hanya pengirim) ----
  app.post('/api/chat/delete', (req, res) => {
    const u = who(req, res); if (!u) return;
    const id = Number(req.body.id);
    const scope = req.body.scope === 'all' ? 'all' : 'me';
    const m = db.messages.find((x) => x.id === id);
    if (!m) return bad(res, 404, 'Pesan tidak ditemukan.');
    if (scope === 'me') {
      if (!Array.isArray(m.deletedFor)) m.deletedFor = [];
      if (!m.deletedFor.includes(u.uid)) m.deletedFor.push(u.uid);
      save();
      return res.json({ ok: true, scope: 'me' });
    }
    if (m.uid !== u.uid) return bad(res, 403, 'Hanya pengirim yang bisa menghapus untuk semua orang.');
    const f = m.media && m.media.file;
    m.text = '🚫 Pesan ini telah dihapus';
    m.media = null; m.deleted = true; m.viewedBy = undefined; m.voExpiresAt = undefined;
    m.reactions = {}; m.poll = null; m.pinned = false; m.sticker = undefined;
    bump(m);
    if (f && !mediaReferenced(f)) fs.rm(path.join(MEDIA_DIR, f), () => {});
    save();
    res.json({ ok: true, scope: 'all', message: publicMsg(m, u.uid) });
  });

  // ---- reaksi emoji: 1 reaksi per orang per pesan; ketuk emoji yang sama lagi = hapus ----
  app.post('/api/chat/react', (req, res) => {
    const u = who(req, res); if (!u) return;
    const emoji = String(req.body.emoji || '');
    if (!REACT_EMOJIS.includes(emoji)) return bad(res, 400, 'Emoji reaksi tidak didukung.');
    const m = db.messages.find((x) => x.id === Number(req.body.id));
    if (!m) return bad(res, 404, 'Pesan tidak ditemukan.');
    if (m.deleted) return bad(res, 400, 'Pesan sudah dihapus.');
    if (!m.reactions || typeof m.reactions !== 'object') m.reactions = {};
    if ((m.reactions[emoji] || []).includes(u.uid)) {
      m.reactions[emoji] = m.reactions[emoji].filter((x) => x !== u.uid);
      if (!m.reactions[emoji].length) delete m.reactions[emoji];
    } else {
      for (const k of Object.keys(m.reactions)) { m.reactions[k] = m.reactions[k].filter((x) => x !== u.uid); if (!m.reactions[k].length) delete m.reactions[k]; }
      if (!Array.isArray(m.reactions[emoji])) m.reactions[emoji] = [];
      if (!m.reactions[emoji].includes(u.uid)) m.reactions[emoji].push(u.uid);
    }
    bump(m); save();
    res.json({ ok: true, message: publicMsg(m, u.uid) });
  });

  // ---- sematkan / lepas sematan pesan (semua member boleh) ----
  app.post('/api/chat/pin', (req, res) => {
    const u = who(req, res); if (!u) return;
    const m = db.messages.find((x) => x.id === Number(req.body.id));
    if (!m) return bad(res, 404, 'Pesan tidak ditemukan.');
    if (m.deleted) return bad(res, 400, 'Pesan sudah dihapus.');
    m.pinned = !m.pinned;
    bump(m); save();
    res.json({ ok: true, pinned: !!m.pinned, message: publicMsg(m, u.uid) });
  });

  // ---- polling: buat polling baru (pertanyaan + 2-5 pilihan) ----
  // POST /api/chat/poll (GET di path yang sama tetap melayani pengambilan pesan).
  app.post('/api/chat/poll', (req, res) => {
    const u = who(req, res); if (!u) return;
    if (limited('poll:' + u.uid, 5, 60000)) return bad(res, 429, 'Terlalu sering membuat polling, tunggu sebentar.');
    const question = clean(req.body.question, 200);
    const opts = Array.isArray(req.body.options) ? req.body.options.map((o) => clean(o, 80)).filter(Boolean) : [];
    if (question.length < 2) return bad(res, 400, 'Pertanyaan polling minimal 2 huruf.');
    if (opts.length < 2 || opts.length > 5) return bad(res, 400, 'Polling butuh 2 sampai 5 pilihan.');
    const msg = { id: db.nextId++, uid: u.uid, name: u.p.name, avatar: u.p.avatar, color: u.p.color, text: question, media: null, ts: Date.now(), replyTo: null, v: ++revCounter, poll: { question, options: opts.map((t) => ({ text: t, votes: [] })) } };
    db.messages.push(msg);
    while (db.messages.length > MAX_MSGS) { const old = db.messages.shift(); if (old.media && old.media.file && !mediaReferenced(old.media.file)) fs.rm(path.join(MEDIA_DIR, old.media.file), () => {}); }
    save();
    res.json({ message: publicMsg(msg, u.uid) });
  });

  // ---- vote polling: 1 suara per orang, bisa pindah pilihan ----
  app.post('/api/chat/vote', (req, res) => {
    const u = who(req, res); if (!u) return;
    const m = db.messages.find((x) => x.id === Number(req.body.id));
    if (!m || !m.poll) return bad(res, 404, 'Polling tidak ditemukan.');
    if (m.deleted) return bad(res, 400, 'Pesan sudah dihapus.');
    const idx = Number(req.body.option);
    if (!Number.isInteger(idx) || idx < 0 || idx >= m.poll.options.length) return bad(res, 400, 'Pilihan tidak valid.');
    for (const o of m.poll.options) o.votes = (o.votes || []).filter((x) => x !== u.uid);
    m.poll.options[idx].votes.push(u.uid);
    bump(m); save();
    res.json({ ok: true, message: publicMsg(m, u.uid) });
  });

  // ---- edit pesan sendiri (403 kalau bukan pengirim) ----
  app.post('/api/chat/edit', (req, res) => {
    const u = who(req, res); if (!u) return;
    const text = clean(req.body.text, 1000);
    if (!text) return bad(res, 400, 'Pesan tidak boleh kosong.');
    const m = db.messages.find((x) => x.id === Number(req.body.id));
    if (!m) return bad(res, 404, 'Pesan tidak ditemukan.');
    if (m.uid !== u.uid) return bad(res, 403, 'Hanya pengirim yang bisa mengedit pesan ini.');
    if (m.deleted) return bad(res, 400, 'Pesan sudah dihapus.');
    m.text = text;
    if (m.poll) m.poll.question = text;
    m.edited = true;
    bump(m); save();
    res.json({ ok: true, message: publicMsg(m, u.uid) });
  });

  // ---- sedang mengetik (client throttle ~2 detik) ----
  app.post('/api/chat/typing', (req, res) => {
    const u = who(req, res); if (!u) return;
    if (limited('typing:' + u.uid, 30, 60000)) return bad(res, 429, 'Terlalu sering.');
    typing.set(u.uid, Date.now());
    online.set(u.uid, Date.now());
    res.json({ ok: true });
  });

  // ---- info grup: nama, deskripsi, foto. Owner = uid pertama yang mengatur info grup. ----
  app.get('/api/chat/group', (req, res) => {
    const pid = req.query.pid;
    const reqUid = PID_RE.test(pid || '') ? uidOf(pid) : null;
    res.json({ group: { name: db.group.name, desc: db.group.desc, photo: db.group.photo, ownerUid: db.group.ownerUid }, isOwner: !!reqUid && db.group.ownerUid === reqUid });
  });
  app.post('/api/chat/group', (req, res) => {
    const u = who(req, res); if (!u) return;
    if (!db.group.ownerUid) db.group.ownerUid = u.uid; // pengatur pertama jadi owner
    else if (db.group.ownerUid !== u.uid) return bad(res, 403, 'Hanya owner grup yang bisa mengubah info grup.');
    let changed = false;
    if (req.body.name !== undefined) {
      const name = clean(req.body.name, 40);
      if (name.length < 2) return bad(res, 400, 'Nama grup minimal 2 huruf.');
      db.group.name = name; changed = true;
    }
    if (req.body.desc !== undefined) { db.group.desc = clean(req.body.desc, 200); changed = true; }
    if (req.body.photo !== undefined) {
      const photo = String(req.body.photo || '');
      if (photo === '') { db.group.photo = ''; changed = true; }
      else {
        const f = photo.split('/media/')[1];
        if (!f || !GROUP_PHOTO_RE.test(f) || !fs.existsSync(path.join(MEDIA_DIR, f))) return bad(res, 400, 'Foto grup tidak valid.');
        db.group.photo = f; changed = true;
      }
    }
    if (!changed) return bad(res, 400, 'Tidak ada yang diubah.');
    save();
    res.json({ ok: true, group: { name: db.group.name, desc: db.group.desc, photo: db.group.photo, ownerUid: db.group.ownerUid } });
  });

  // ---- foto sekali lihat: minta token sekali pakai (60 detik) ----
  // "Dilihat" baru dihitung saat token dipakai dan file berhasil terkirim
  // (di GET /media/vo/:token), bukan saat tombol diketuk.
  app.post('/api/chat/viewonce', (req, res) => {
    const u = who(req, res); if (!u) return;
    if (limited('vo:' + u.uid, 10, 60000)) return bad(res, 429, 'Terlalu sering membuka foto, tunggu sebentar.');
    pruneViewOnce();
    for (const [tk, v] of voTokens) if (Date.now() > v.exp) voTokens.delete(tk);
    const id = Number(req.body.id);
    const m = db.messages.find((x) => x.id === id);
    if (!m || !m.media || !m.media.viewOnce) return bad(res, 404, 'Foto tidak ditemukan.');
    if (m.uid === u.uid) return bad(res, 403, 'Kamu tidak bisa membuka foto sekali lihat milikmu sendiri.');
    if (m.media.expired || !m.media.file || !fs.existsSync(path.join(MEDIA_DIR, m.media.file))) return bad(res, 410, 'Foto sudah kedaluwarsa.');
    const viewedBy = Array.isArray(m.viewedBy) ? m.viewedBy : (m.viewedBy = []);
    if (viewedBy.includes(u.uid)) return bad(res, 410, 'Foto ini sudah kamu buka.');
    const token = crypto.randomBytes(24).toString('hex');
    voTokens.set(token, { file: m.media.file, msgId: m.id, uid: u.uid, exp: Date.now() + 60000 });
    res.json({ url: '/media/vo/' + token, expiresIn: 60 });
  });

  app.post('/api/chat/profile', (req, res) => {
    const u = who(req, res); if (!u) return;
    if (limited('prof:' + u.uid, 10, 60000)) return bad(res, 429, 'Terlalu sering mengubah profil.');
    const name = clean(req.body.name, 24);
    if (name.length < 2) return bad(res, 400, 'Nama minimal 2 huruf.');
    u.p.name = name;
    u.p.bio = clean(req.body.bio, 80);
    if (typeof req.body.avatar === 'string') {
      const f = req.body.avatar.split('/media/')[1];
      if (req.body.avatar === '') u.p.avatar = '';
      else if (f && /^[a-f0-9]{24}\.(jpg|png|webp)$/.test(f) && fs.existsSync(path.join(MEDIA_DIR, f))) u.p.avatar = f;
    }
    if (/^#[0-9a-fA-F]{6}$/.test(req.body.color || '')) u.p.color = req.body.color;
    save();
    res.json({ profile: publicProfile(u.uid, u.p) });
  });

  app.get('/api/chat/profile', (req, res) => {
    const p = db.profiles[String(req.query.uid || '')];
    if (!p) return bad(res, 404, 'Profil tidak ditemukan.');
    res.json({ profile: publicProfile(req.query.uid, p) });
  });

  // unggah foto/video/audio: body mentah (Content-Type bebas), header x-pid dan x-kind = media|avatar|audio
  app.post('/api/chat/upload', express.raw({ type: () => true, limit: '12mb' }), (req, res) => {
    const u = who(req, res); if (!u) return;
    if (limited('up:' + u.uid, 8, 10 * 60000)) return bad(res, 429, 'Terlalu banyak unggahan, tunggu beberapa menit.');
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    const hk = req.get('x-kind');
    const kind = hk === 'avatar' ? 'avatar' : hk === 'audio' ? 'audio' : 'media';
    // Audio webm (EBML) tidak boleh ketukar dengan video webm — x-kind yang membedakan.
    const t = buf && (kind === 'audio' ? sniffAudio(buf) : sniff(buf));
    if (!t) return bad(res, 400, kind === 'audio' ? 'Audio tidak didukung (pakai WebM, MP3, OGG, atau M4A).' : 'File tidak didukung (pakai JPG, PNG, WebP, GIF, MP4, atau WebM).');
    if (kind === 'avatar' && (t.type !== 'image' || buf.length > 800 * 1024)) return bad(res, 400, 'Foto profil harus gambar di bawah 800 KB.');
    if (kind === 'audio' && buf.length > 2 * 1024 * 1024) return bad(res, 400, 'Pesan suara maksimal 2 MB.');
    if (t.type === 'image' && buf.length > 5 * 1024 * 1024) return bad(res, 400, 'Gambar maksimal 5 MB.');
    if (t.type === 'video' && buf.length > 12 * 1024 * 1024) return bad(res, 400, 'Video maksimal 12 MB.');
    // Audio webm disimpan sebagai .weba supaya tidak ketukar dengan video
    // webm di mana-mana (tipe media ditentukan dari ekstensi file).
    let ext = t.ext;
    if (kind === 'audio' && ext === 'webm') ext = 'weba';
    const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
    fs.writeFileSync(path.join(MEDIA_DIR, name), buf);
    res.json({ url: '/media/' + name, type: t.type });
  });

  // Ambil foto sekali lihat pakai token sekali pakai. "Dilihat" dihitung
  // hanya kalau file berhasil terkirim (callback sendFile tanpa error);
  // kalau gagal, token sudah hangus tapi jatah lihat tidak berkurang,
  // jadi pengguna bisa mengetuk lagi untuk minta token baru.
  app.get('/media/vo/:token', (req, res) => {
    const t = voTokens.get(req.params.token);
    if (!t || Date.now() > t.exp) { voTokens.delete(req.params.token); return res.sendStatus(410); }
    voTokens.delete(req.params.token); // token sekali pakai
    const m = db.messages.find((x) => x.id === t.msgId);
    if (!m || !m.media || !m.media.viewOnce || m.media.file !== t.file) return res.sendStatus(410);
    const viewedBy = Array.isArray(m.viewedBy) ? m.viewedBy : (m.viewedBy = []);
    if (viewedBy.includes(t.uid)) return res.sendStatus(410);
    const key = t.msgId + ':' + t.uid;
    if (voInFlight.has(key)) return res.sendStatus(410);
    const full = path.join(MEDIA_DIR, t.file);
    if (!fs.existsSync(full)) return res.sendStatus(410);
    voInFlight.add(key);
    res.set({ 'Content-Type': MIME[t.file.split('.')[1]], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Security-Policy': "default-src 'none'" });
    res.sendFile(full, (err) => {
      voInFlight.delete(key);
      if (!err && !viewedBy.includes(t.uid)) { viewedBy.push(t.uid); save(); }
    });
  });

  app.get('/media/:file', (req, res) => {
    const f = req.params.file;
    if (!/^[a-f0-9]{24}\.(jpg|png|gif|webp|mp4|webm|mp3|ogg|m4a|weba)$/.test(f)) return res.sendStatus(404);
    if (isVoFile(f)) return res.sendStatus(404); // foto sekali lihat tidak bisa diakses lewat /media/ biasa
    const full = path.join(MEDIA_DIR, f);
    if (!fs.existsSync(full)) return res.sendStatus(404);
    res.set({ 'Content-Type': MIME[f.split('.')[1]], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=604800', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Security-Policy': "default-src 'none'" });
    res.sendFile(full);
  });

  // moderasi (isi ADMIN_KEY di Railway): hapus pesan / blokir pengguna
  app.post('/api/chat/admin', (req, res) => {
    if (!ADMIN_KEY || req.body.key !== ADMIN_KEY) return bad(res, 403, 'Kunci admin salah.');
    if (req.body.deleteId) {
      const i = db.messages.findIndex((m) => m.id === Number(req.body.deleteId));
      if (i >= 0) { const [m] = db.messages.splice(i, 1); db.deleted.push(m.id); if (m.media && m.media.file) fs.rm(path.join(MEDIA_DIR, m.media.file), () => {}); }
    }
    if (req.body.ban && !db.banned.includes(req.body.ban)) db.banned.push(req.body.ban);
    if (req.body.unban) db.banned = db.banned.filter((x) => x !== req.body.unban);
    save();
    res.json({ ok: true });
  });
};
  
