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

let db = { nextId: 1, messages: [], profiles: {}, deleted: [], banned: [], stories: [], nextStoryId: 1 };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) }; } catch (e) { /* mulai baru */ }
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
const MIME = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm' };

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
    const after = parseInt(req.query.after, 10) || 0;
    const pid = req.query.pid;
    if (PID_RE.test(pid || '')) online.set(uidOf(pid), Date.now());
    for (const [k, t] of online) if (Date.now() - t > 60000) online.delete(k);
    const messages = db.messages.filter((m) => m.id > after);
    res.json({ messages: after ? messages : db.messages.slice(-100), deleted: db.deleted.slice(-200), online: online.size, me: PID_RE.test(pid || '') ? publicProfile(uidOf(pid), profileOf(pid).p) : null });
  });

  app.post('/api/chat/send', (req, res) => {
    const u = who(req, res); if (!u) return;
    if (limited('send:' + u.uid, 12, 30000) || limited('sendip:' + req.ip, 40, 60000)) return bad(res, 429, 'Pelan-pelan ya, kamu mengirim terlalu cepat.');
    const text = clean(req.body.text, 1000);
    let media = null;
    const m = req.body.media;
    if (m && typeof m.url === 'string') {
      const f = m.url.split('/media/')[1];
      if (f && /^[a-f0-9]{24}\.(jpg|png|gif|webp|mp4|webm)$/.test(f) && fs.existsSync(path.join(MEDIA_DIR, f))) media = { type: /\.(mp4|webm)$/.test(f) ? 'video' : 'image', file: f };
    }
    if (!text && !media) return bad(res, 400, 'Pesan kosong.');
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
        const mt = rt.media.type === 'video' ? 'video' : 'image';
        if (/^[a-f0-9]{24}\.(jpg|png|gif|webp|mp4|webm)$/.test(f) && fs.existsSync(path.join(MEDIA_DIR, f))) rmedia = { type: mt, file: f };
      }
      if (Number.isInteger(rid) && rid > 0 && rname) replyTo = { type: t, id: rid, name: rname, text: rtext, media: rmedia };
    }
    const msg = { id: db.nextId++, uid: u.uid, name: u.p.name, avatar: u.p.avatar, color: u.p.color, text, media, bug: !!req.body.bug, ts: Date.now(), replyTo };
    db.messages.push(msg);
    while (db.messages.length > MAX_MSGS) {
      const old = db.messages.shift();
      if (old.media && !mediaReferenced(old.media.file)) fs.rm(path.join(MEDIA_DIR, old.media.file), () => {});
    }
    save();
    res.json({ message: msg });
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

  // unggah foto/video: body mentah (Content-Type bebas), header x-pid dan x-kind = media|avatar
  app.post('/api/chat/upload', express.raw({ type: () => true, limit: '12mb' }), (req, res) => {
    const u = who(req, res); if (!u) return;
    if (limited('up:' + u.uid, 8, 10 * 60000)) return bad(res, 429, 'Terlalu banyak unggahan, tunggu beberapa menit.');
    const buf = Buffer.isBuffer(req.body) ? req.body : null;
    const kind = req.get('x-kind') === 'avatar' ? 'avatar' : 'media';
    const t = buf && sniff(buf);
    if (!t) return bad(res, 400, 'File tidak didukung (pakai JPG, PNG, WebP, GIF, MP4, atau WebM).');
    if (kind === 'avatar' && (t.type !== 'image' || buf.length > 800 * 1024)) return bad(res, 400, 'Foto profil harus gambar di bawah 800 KB.');
    if (t.type === 'image' && buf.length > 5 * 1024 * 1024) return bad(res, 400, 'Gambar maksimal 5 MB.');
    if (t.type === 'video' && buf.length > 12 * 1024 * 1024) return bad(res, 400, 'Video maksimal 12 MB.');
    const name = crypto.randomBytes(12).toString('hex') + '.' + t.ext;
    fs.writeFileSync(path.join(MEDIA_DIR, name), buf);
    res.json({ url: '/media/' + name, type: t.type });
  });

  app.get('/media/:file', (req, res) => {
    const f = req.params.file;
    if (!/^[a-f0-9]{24}\.(jpg|png|gif|webp|mp4|webm)$/.test(f)) return res.sendStatus(404);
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
      if (i >= 0) { const [m] = db.messages.splice(i, 1); db.deleted.push(m.id); if (m.media) fs.rm(path.join(MEDIA_DIR, m.media.file), () => {}); }
    }
    if (req.body.ban && !db.banned.includes(req.body.ban)) db.banned.push(req.body.ban);
    if (req.body.unban) db.banned = db.banned.filter((x) => x !== req.body.unban);
    save();
    res.json({ ok: true });
  });
};

  
