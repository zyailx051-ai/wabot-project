const axios = require('axios');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';
const MAX_MB = 50;
const WA_VIDEO_LIMIT = 16 * 1024 * 1024;

function runYtdlp(args) {
  return new Promise((resolve, reject) => {
    execFile('yt-dlp', args, { timeout: 180000, maxBuffer: 20 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const msg = String(stderr || err.message).split('\n').filter(Boolean).slice(-2).join(' ');
        return reject(new Error(msg.slice(0, 300)));
      }
      resolve(String(stdout));
    });
  });
}

async function withTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wadl-'));
  try {
    return await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function cleanError(e, input = '') {
  const m = String((e && e.message) || e);
  const isIG = /instagram\.com|instagr\.am/i.test(input);
  const isFB = /facebook\.com|fb\.watch/i.test(input);
  if (/isn't available to everyone|can't be seen by certain audiences|audience restriction|not available to everyone/i.test(m)) {
    return 'Konten ini dibatasi audiensnya sama pemilik/platform (umur, wilayah, atau akun tertentu) — jadi nggak bisa diunduh siapa pun tanpa login, bukan salah bot. Coba link lain yang publik.';
  }
  if (/not a bot|confirm you/i.test(m)) {
    return 'Server bot diblokir platform (diminta login/verifikasi). Biasanya terjadi di YouTube/Instagram dari server hosting.';
  }
  if (/IP address is blocked|blocked from accessing/i.test(m)) return 'IP server bot diblokir oleh platform ini (umum terjadi di server hosting).';
  if (/login|log in|cookies|authentication|private/i.test(m)) {
    let t = 'Konten ini butuh login atau bersifat privat, jadi nggak bisa diunduh.';
    if (isIG) t += ' (Owner bisa isi IG_COOKIES di Railway kalau ini konten akun sendiri.)';
    if (isFB) t += ' (Owner bisa isi FB_COOKIES di Railway kalau ini konten akun sendiri.)';
    return t;
  }
  if (/Unsupported URL/i.test(m)) return 'Link nggak dikenali. Pastikan link lengkap dan publik.';
  if (/no video formats|No video formats/i.test(m)) return 'Di link itu nggak ada video (kemungkinan foto/gambar). Coba link video lain.';
  if (/no video|There is no video/i.test(m)) return 'Di link itu nggak ada video yang bisa diunduh.';
  if (/timed out|Unable to download JSON metadata/i.test(m)) return 'Server platform lambat / memblokir permintaan dari server bot. Coba lagi beberapa saat lagi.';
  if (/Requested format is not available/i.test(m)) return 'Format video nggak tersedia di link itu. Coba link lain atau coba lagi nanti.';
  return m.slice(0, 200);
}

function cookieArgs(dir, input = '') {
  // Cookie per platform: IG_COOKIES / FB_COOKIES / TW_COOKIES / YT_COOKIES (format Netscape cookies.txt)
  let raw = process.env.YT_COOKIES;
  if (/instagram\.com/i.test(input)) raw = process.env.IG_COOKIES || raw;
  else if (/facebook\.com|fb\.watch/i.test(input)) raw = process.env.FB_COOKIES || raw;
  else if (/twitter\.com|x\.com/i.test(input)) raw = process.env.TW_COOKIES || raw;
  if (!raw) return [];
  const file = path.join(dir, 'cookies.txt');
  fs.writeFileSync(file, raw.replace(/\\n/g, '\n'));
  return ['--cookies', file];
}

const VIDEO_FMT = 'bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/b[ext=mp4]/b';
const VIDEO_FMT_PROG = 'b[ext=mp4]/b'; // progresif saja, tanpa merge (nggak butuh ffmpeg)

// Argumen tambahan per platform untuk yt-dlp.
function ytExtraArgs(input) {
  if (/youtu\.?be|youtube\.com/i.test(input) || /^ytsearch\d*:/i.test(input)) {
    // Player client Android lolos dari cek bot YouTube di IP server hosting (dites 2026-11-30).
    return ['--extractor-args', 'youtube:player_client=android,web'];
  }
  return [];
}

async function fetchWithYtdlp(input, mode, dir) {
  const out = path.join(dir, 'media.%(ext)s');
  const base = ['--no-playlist', '--no-warnings', '--max-filesize', `${MAX_MB}M`, '-o', out, ...cookieArgs(dir, input), ...ytExtraArgs(input)];
  const grab = () => {
    const file = fs.readdirSync(dir).find((f) => f.startsWith('media.'));
    if (!file) throw new Error(`Hasil unduhan nggak ketemu (mungkin lebih dari ${MAX_MB}MB).`);
    return path.join(dir, file);
  };
  const wipe = () => {
    for (const f of fs.readdirSync(dir).filter((x) => x.startsWith('media.'))) fs.unlinkSync(path.join(dir, f));
  };
  if (mode === 'audio') {
    try {
      await runYtdlp([...base, '-x', '--audio-format', 'mp3', '--audio-quality', '5', input]);
      return grab();
    } catch (e) {
      // ffmpeg mungkin nggak ada di server: unduh audio mentah (m4a) tanpa konversi.
      if (/ffmpeg|Post-processing|post-process|ffprobe/i.test(String(e.message || ''))) {
        wipe();
        await runYtdlp([...base, '-f', 'ba[ext=m4a]/ba', input]);
        return grab();
      }
      throw e;
    }
  }
  try {
    await runYtdlp([...base, '-f', VIDEO_FMT, '--merge-output-format', 'mp4', input]);
    return grab();
  } catch (e) {
    const msg = String(e.message || '');
    // Konten dibatasi/login: ganti format nggak akan nolong, jangan buang waktu.
    if (/available to everyone|certain audiences|login|private|cookies|authentication/i.test(msg)) throw e;
    // Format/merge gagal (mis. reel vertikal tanpa format gabungan, ffmpeg nggak ada):
    // coba sekali lagi dengan format progresif saja.
    wipe();
    await runYtdlp([...base, '-f', VIDEO_FMT_PROG, input]);
    return grab();
  }
}

async function downloadAndSend(sock, msg, jid, input, mode, caption) {
  await withTmp(async (dir) => {
    let file;
    try {
      file = await fetchWithYtdlp(input, mode, dir);
    } catch (e) {
      throw new Error(cleanError(e, input));
    }
    const buffer = fs.readFileSync(file);
    if (mode === 'audio') {
      const mt = /\.m4a$/i.test(file) ? 'audio/mp4' : 'audio/mpeg';
      return sock.sendMessage(jid, { audio: buffer, mimetype: mt }, { quoted: msg });
    }
    if (buffer.length > WA_VIDEO_LIMIT) {
      return sock.sendMessage(
        jid,
        { document: buffer, mimetype: 'video/mp4', fileName: 'video.mp4', caption },
        { quoted: msg }
      );
    }
    return sock.sendMessage(jid, { video: buffer, mimetype: 'video/mp4', caption }, { quoted: msg });
  });
}

// Kirim buffer video dengan batas 16MB WhatsApp (lebih dari itu jadi dokumen).
async function sendVideoBuffer(sock, msg, jid, buffer, caption) {
  if (buffer.length > WA_VIDEO_LIMIT) {
    return sock.sendMessage(jid, { document: buffer, mimetype: 'video/mp4', fileName: 'video.mp4', caption }, { quoted: msg });
  }
  return sock.sendMessage(jid, { video: buffer, mimetype: 'video/mp4', caption }, { quoted: msg });
}

// ---------- Instagram: fallback ddinstagram (embed) ----------
// ddinstagram menyajikan halaman embed dengan og:video. Dari VM ini tidak
// bisa dites (host-nya tidak terjangkau dari VM: koneksi kosong), jadi ini
// hanya jalan terakhir setelah yt-dlp gagal — kalau di Railway juga gagal,
// error yt-dlp yang dipakai.
async function igDdinstagram(url) {
  const m = String(url).match(/instagram\.com\/(?:reel|p|reels?)\/([A-Za-z0-9_-]+)/i);
  if (!m) throw new Error('ID reel/post IG nggak ketemu di link');
  const { data: html } = await axios.get(`https://www.ddinstagram.com/reel/${m[1]}/`, {
    headers: { 'User-Agent': UA }, timeout: 12000, maxRedirects: 3,
  });
  const s = String(html);
  const v =
    s.match(/<meta[^>]+property=["']og:video:secure_url["'][^>]+content=["']([^"']+)["']/i) ||
    s.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video:secure_url["']/i) ||
    s.match(/<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i) ||
    s.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video["']/i);
  if (!v) throw new Error('ddinstagram nggak ngasih link video');
  return { videoUrl: v[1].replace(/&amp;/g, '&') };
}

// ---------- Twitter/X: API gratis vxtwitter (tanpa key) ----------
// yt-dlp ke X sering timeout dari IP server hosting; vxtwitter mengembalikan
// URL media langsung (video/foto/GIF). Foto kartu pratinjau link (card_img)
// diabaikan — itu bukan media asli tweet-nya.
function twParse(url) {
  const m = String(url).match(/(?:twitter\.com|x\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i) ||
    String(url).match(/(?:twitter\.com|x\.com)\/i\/status\/(\d+)/i);
  if (!m) return null;
  if (m.length === 3) return { user: m[1], id: m[2] };
  return { user: 'i', id: m[1] };
}
async function twVxTwitter(url) {
  const p = twParse(url);
  if (!p) throw new Error('Link tweet nggak dikenali (butuh /status/<id>)');
  // Header browser lengkap: API-nya (Cloudflare) menolak request dengan UA minimal dari IP server.
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept: 'application/json, text/plain, */*', 'Accept-Language': 'en-US,en;q=0.9', Referer: 'https://x.com/',
  };
  let lastErr = 'tanpa respons';
  // Dua mirror API yang sama (vxtwitter & fxtwitter); fxtwitter membungkus
  // hasilnya di field `tweet`, vxtwitter langsung di root.
  for (const host of ['api.vxtwitter.com', 'api.fxtwitter.com']) {
    try {
      const { data } = await axios.get(`https://${host}/${p.user}/status/${p.id}`, { timeout: 20000, headers });
      const d = data?.tweet || data;
      const media = Array.isArray(d?.media_extended) ? d.media_extended : [];
      const real = media.filter((x) => x && /^https?:/.test(x.url || '') && !/card_img/i.test(x.url));
      if (!real.length) { lastErr = 'Tweet ini nggak ada video/foto yang bisa diunduh'; continue; }
      return {
        text: d?.text || '', author: d?.user_name || d?.user_screen_name || '',
        media: real.map((x) => ({ type: /video|gif/i.test(x.type || '') ? 'video' : 'photo', url: x.url })),
      };
    } catch (e) {
      lastErr = shortErr(e);
    }
  }
  throw new Error(lastErr);
}

// ---------- Pinterest: widget API resmi (tanpa key) ----------
// Mengembalikan info pin: gambar (sampai 564x) dan, kalau pin video,
// daftar URL videonya. Untuk gambar, og:image halaman pin (736x) lebih
// besar, jadi dipakai duluan.
function pinIdFrom(url) {
  const m = String(url).match(/pinterest\.[a-z.]+\/pin\/(\d+)/i) || String(url).match(/\/pin\/(\d+)/i);
  return m ? m[1] : null;
}
async function pinResolve(url) {
  // pin.it / short link -> ikuti redirect sampai dapat URL pin lengkap
  try {
    const res = await axios.get(url, { maxRedirects: 5, timeout: 15000, headers: { 'User-Agent': UA }, validateStatus: () => true });
    const finalUrl = res.request?.res?.responseUrl || url;
    return { id: pinIdFrom(finalUrl), url: finalUrl };
  } catch (e) {
    return { id: pinIdFrom(url), url };
  }
}
async function pinWidget(pinId) {
  const { data } = await axios.get('https://widgets.pinterest.com/v3/pidgets/pins/info/', {
    params: { pin_ids: pinId }, timeout: 20000, headers: { 'User-Agent': UA },
  });
  const p = Array.isArray(data?.data) ? data.data[0] : null;
  if (!p) throw new Error('Pin nggak ketemu');
  let videoUrl = null;
  const vl = p.videos?.video_list;
  if (p.is_video && vl && typeof vl === 'object') {
    const cands = Object.values(vl).filter((v) => v && /^https?:/.test(v.url || '')).sort((a, b) => (b.width || 0) - (a.width || 0));
    if (cands.length) videoUrl = cands[0].url;
  }
  const imgs = p.images && typeof p.images === 'object' ? Object.values(p.images).map((i) => i.url).filter(Boolean) : [];
  return { isVideo: !!p.is_video, videoUrl, images: imgs, title: p.description || '' };
}
async function pinOgImage(url) {
  const { data: html } = await axios.get(url, { headers: { 'User-Agent': UA }, timeout: 20000, maxRedirects: 5 });
  const m =
    String(html).match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
    String(html).match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
  if (!m) throw new Error('Nggak nemu gambar di halaman pin');
  return m[1].replace(/&amp;/g, '&');
}

function needUrl(sock, msg, jid, text, example) {
  const url = (text || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    sock.sendMessage(jid, { text: `Contoh: *${example}*` }, { quoted: msg });
    return null;
  }
  return url;
}

// ---------- TikTok: tikwm.com dulu, kalau gagal pakai yt-dlp ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shortErr = (e) => (e.response?.status ? `HTTP ${e.response.status}` : String(e.message || e)).slice(0, 70);

// Ikuti redirect link pendek (vt.tiktok.com / vm.tiktok.com) jadi link panjang
async function resolveTiktokUrl(url) {
  try {
    const res = await axios.get(url, { maxRedirects: 5, timeout: 15000, headers: { 'User-Agent': UA }, validateStatus: () => true });
    const finalUrl = res.request?.res?.responseUrl;
    if (finalUrl && /tiktok\.com/.test(finalUrl)) return finalUrl.split('?')[0];
  } catch (e) {
    console.error('[tiktok] gagal resolve link pendek:', e.message);
  }
  return url;
}

async function fetchBuffer(u, headers = {}) {
  const { data } = await axios.get(u, { responseType: 'arraybuffer', timeout: 60000, maxContentLength: 60 * 1024 * 1024, headers: { 'User-Agent': UA, ...headers } });
  return Buffer.from(data);
}

// ----- sumber 1 & 2: TikWM (dua host) -----
async function ttTikwm(url, host) {
  let reason = 'tanpa respons';
  for (let i = 0; i < 2; i++) {
    try {
      const body = new URLSearchParams({ url, hd: '1' }).toString();
      const { data } = await axios.post(`https://${host}/api/`, body, {
        timeout: 25000,
        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Referer: `https://${host}/` },
      });
      if (data && data.code === 0 && data.data) {
        const d = data.data;
        const full = (u) => (u.startsWith('http') ? u : `https://${host}${u}`);
        return {
          title: d.title, author: d.author?.nickname, likes: d.digg_count, comments: d.comment_count,
          images: Array.isArray(d.images) && d.images.length ? d.images.map(full) : null,
          videoUrl: d.images?.length ? null : full(d.hdplay || d.play || ''),
          headers: { Referer: `https://${host}/` },
        };
      }
      reason = String(data?.msg || JSON.stringify(data)).slice(0, 80);
    } catch (e) {
      reason = shortErr(e);
    }
    await sleep(1500); // TikWM gratis dibatasi ~1 request/detik
  }
  throw new Error(reason);
}

// ----- sumber 3: API internal TikTok (aweme) lewat ID video -----
const randDigits = (n) => '7' + Array.from({ length: n - 1 }, () => Math.floor(Math.random() * 10)).join('');
const AWEME_HOSTS = ['api22-normal-c-alisg.tiktokv.com', 'api16-normal-c-useast1a.tiktokv.com', 'api19-normal-c-useast1a.tiktokv.com', 'api31-normal-useast2a.tiktokv.com'];
function videoIdFrom(fullUrl) {
  const m = fullUrl.match(/\/(?:video|photo)\/(\d{10,})/) || fullUrl.match(/(\d{15,})/);
  return m ? m[1] : null;
}
async function ttAweme(fullUrl) {
  const id = videoIdFrom(fullUrl);
  if (!id) throw new Error('ID video nggak ketemu di link');
  const mobileUA = 'com.zhiliaoapp.musically/300904 (Linux; U; Android 9; en_US; ASUS_Z01QD; Build/PQ3A.190801.002;tt-ok/3.12.13.1)';
  let lastErr = 'tanpa respons';
  for (const host of AWEME_HOSTS) {
    try {
      const { data } = await axios.get(`https://${host}/aweme/v1/feed/`, {
        timeout: 15000,
        headers: { 'User-Agent': mobileUA },
        params: { aweme_id: id, iid: randDigits(19), device_id: randDigits(19), channel: 'googleplay', app_name: 'musical_ly', version_code: '300904', device_platform: 'android', device_type: 'ASUS_Z01QD', os_version: '9', aid: '1128' },
      });
      const a = data?.aweme_list?.[0];
      if (!a || String(a.aweme_id) !== id) { lastErr = 'video nggak ditemukan / dibatasi'; continue; }
      const imgs = a.image_post_info?.images?.map((i) => i.display_image?.url_list?.[0]).filter(Boolean);
      const vid = a.video?.play_addr?.url_list?.[0] || a.video?.download_addr?.url_list?.[0];
      if (!vid && !(imgs && imgs.length)) { lastErr = 'tanpa link video'; continue; }
      return {
        title: a.desc, author: a.author?.nickname, likes: a.statistics?.digg_count, comments: a.statistics?.comment_count,
        images: imgs && imgs.length ? imgs : null, videoUrl: imgs && imgs.length ? null : vid, headers: { 'User-Agent': mobileUA },
      };
    } catch (e) {
      lastErr = shortErr(e);
    }
    await sleep(600);
  }
  throw new Error(lastErr);
}

// ----- sumber: Tiklydown -----
async function ttTiklydown(url) {
  const { data } = await axios.get('https://api.tiklydown.eu.org/api/download/v3', { params: { url }, timeout: 20000, headers: { 'User-Agent': UA } });
  const v = data?.video?.noWatermark || data?.video?.watermark;
  const imgs = Array.isArray(data?.images) ? data.images.map((i) => i.url || i).filter(Boolean) : null;
  if (!v && !(imgs && imgs.length)) throw new Error('tanpa link video');
  return { title: data.title || data.desc, author: data.author?.name, videoUrl: imgs && imgs.length ? null : v, images: imgs && imgs.length ? imgs : null, headers: {} };
}

// ----- sumber: media langsung TikWM (jalur CDN, kadang lolos walau API-nya 403) -----
async function ttTikwmMedia(fullUrl) {
  const id = videoIdFrom(fullUrl);
  if (!id) throw new Error('ID video nggak ketemu');
  for (const kind of ['hdplay', 'play']) {
    const u = `https://www.tikwm.com/video/media/${kind}/${id}.mp4`;
    try {
      const r = await axios.head(u, { timeout: 15000, headers: { 'User-Agent': UA }, maxRedirects: 5 });
      if (r.status === 200 && /video|octet/i.test(String(r.headers['content-type'] || ''))) return { title: 'TikTok', videoUrl: u, headers: { Referer: 'https://www.tikwm.com/' } };
    } catch (e) { /* coba berikutnya */ }
  }
  throw new Error('media nggak tersedia');
}

// ----- sumber 4: LoveTik -----
async function ttLovetik(url) {
  const { data } = await axios.post('https://lovetik.com/api/ajax/search', new URLSearchParams({ query: url }).toString(), {
    timeout: 25000,
    headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Referer: 'https://lovetik.com/' },
  });
  if (!data || data.status !== 'ok') throw new Error(String(data?.mess || 'respons gagal').slice(0, 80));
  const links = Array.isArray(data.links) ? data.links : [];
  const mp4 = links.find((l) => /mp4/i.test(l.t || '') && /^https?:/.test(l.a || '')) || links.find((l) => /^https?:/.test(l.a || ''));
  if (!mp4) throw new Error('tanpa link video');
  return { title: data.desc, author: data.author, videoUrl: mp4.a, headers: {} };
}

// Cari media TikTok dari beberapa sumber. Return { r, reasons } atau lempar Error berisi alasan semua sumber.
async function getTiktokMedia(url) {
  const fullUrl = await resolveTiktokUrl(url);
  const sources = [
    ['TikTok-API', () => ttAweme(fullUrl)],
    ['Tiklydown', () => ttTiklydown(fullUrl)],
    ['TikWM', () => ttTikwm(fullUrl, 'www.tikwm.com')],
    ['TikWM-media', () => ttTikwmMedia(fullUrl)],
    ['LoveTik', () => ttLovetik(fullUrl)],
  ];
  const reasons = [];
  for (const [name, fn] of sources) {
    try {
      const r = await fn();
      return { r, fullUrl, reasons };
    } catch (e) {
      reasons.push(`${name}: ${shortErr(e)}`);
      console.error(`[tiktok] ${name} gagal:`, e.message);
    }
  }
  const err = new Error('Semua sumber TikTok gagal');
  err.reasons = reasons;
  err.fullUrl = fullUrl;
  throw err;
}

async function cmdTiktok(sock, msg, jid, text) {
  const url = needUrl(sock, msg, jid, text, '.tiktok https://vt.tiktok.com/xxxxx');
  if (!url) return;
  let found;
  try {
    found = await getTiktokMedia(url);
  } catch (e) {
    const reasons = e.reasons || [];
    try {
      return await downloadAndSend(sock, msg, jid, e.fullUrl || url, 'video', '🎵 TikTok');
    } catch (e2) {
      reasons.push(`yt-dlp: ${String(e2.message).slice(0, 90)}`);
    }
    throw new Error('Semua sumber TikTok gagal:\n• ' + reasons.join('\n• ') + '\n\nKemungkinan besar IP server diblokir TikTok. Coba lagi beberapa menit lagi.');
  }
  const { r } = found;
  const caption = `🎵 *${r.title || 'TikTok'}*\n👤 ${r.author || '-'}${r.likes != null ? `\n❤️ ${r.likes} | 💬 ${r.comments || 0}` : ''}`;
  if (r.images) {
    for (const img of r.images.slice(0, 6)) await sock.sendMessage(jid, { image: await fetchBuffer(img, r.headers) }, { quoted: msg });
    return sock.sendMessage(jid, { text: caption }, { quoted: msg });
  }
  return sock.sendMessage(jid, { video: await fetchBuffer(r.videoUrl, r.headers), caption }, { quoted: msg });
}

// ---------- Instagram, Facebook, Twitter/X: yt-dlp + fallback gratis ----------
async function cmdInstagram(sock, msg, jid, text) {
  const url = needUrl(sock, msg, jid, text, '.ig https://www.instagram.com/reel/xxxxx');
  if (!url) return;
  try {
    await downloadAndSend(sock, msg, jid, url, 'video', '📸 Instagram');
    return;
  } catch (e) {
    // Reel dibatasi audiens / butuh login: fallback lain nggak akan nolong.
    if (/dibatasi audiens|butuh login|bersifat privat/i.test(e.message)) throw e;
    console.error('[instagram] yt-dlp gagal, coba ddinstagram:', e.message);
  }
  // Jalan terakhir: ddinstagram (belum terverifikasi dari VM; lihat komentar di igDdinstagram).
  try {
    const { videoUrl } = await igDdinstagram(url);
    const buf = await fetchBuffer(videoUrl, { Referer: 'https://www.ddinstagram.com/' });
    if (buf.length > MAX_MB * 1024 * 1024) throw new Error('Video lebih dari 50MB.');
    await sendVideoBuffer(sock, msg, jid, buf, '📸 Instagram');
  } catch (e2) {
    throw new Error(cleanError(e2, url));
  }
}

async function cmdFacebook(sock, msg, jid, text) {
  const url = needUrl(sock, msg, jid, text, '.fb https://www.facebook.com/watch?v=xxxxx');
  if (!url) return;
  try {
    await downloadAndSend(sock, msg, jid, url, 'video', '📘 Facebook');
    return;
  } catch (e) {
    if (/dibatasi audiens|butuh login|bersifat privat/i.test(e.message)) throw e;
    console.error('[facebook] yt-dlp gagal, coba m.facebook.com:', e.message);
  }
  // Coba varian mobile — kadang lolos saat versi www diblokir.
  try {
    const mUrl = url.replace(/^https?:\/\/(www\.|web\.)?facebook\.com/i, 'https://m.facebook.com');
    if (mUrl === url) throw new Error('varian mobile nggak berlaku untuk link ini');
    await downloadAndSend(sock, msg, jid, mUrl, 'video', '📘 Facebook');
  } catch (e2) {
    let msg = cleanError(e2, url);
    if (/\/share\//i.test(url)) msg += ' Link /share/ kadang nggak kebaca — buka dulu di browser, salin link /watch/ atau /videos/ yang muncul di address bar, lalu kirim itu.';
    throw new Error(msg);
  }
}

async function cmdTwitter(sock, msg, jid, text) {
  const url = needUrl(sock, msg, jid, text, '.twitter https://x.com/user/status/xxxxx');
  if (!url) return;
  try {
    const tw = await twVxTwitter(url);
    const caption = `🐦 ${tw.author ? tw.author + ' — ' : ''}${(tw.text || '').slice(0, 200)}`;
    for (const med of tw.media.slice(0, 4)) {
      const buf = await fetchBuffer(med.url);
      if (med.type === 'video') await sendVideoBuffer(sock, msg, jid, buf, caption);
      else await sock.sendMessage(jid, { image: buf, caption }, { quoted: msg });
    }
    return;
  } catch (e) {
    console.error('[twitter] vxtwitter gagal, coba yt-dlp:', e.message);
  }
  // Fallback: yt-dlp (sering timeout dari IP server, tapi kadang jalan).
  try {
    await downloadAndSend(sock, msg, jid, url, 'video', '🐦 Twitter/X');
  } catch (e2) {
    throw new Error(cleanError(e2, url));
  }
}

// ---------- YouTube: link atau judul (mode: video / audio) ----------
async function cmdYoutube(sock, msg, jid, text, mode = 'video') {
  const q = (text || '').trim();
  if (!q) {
    const ex = mode === 'audio' ? '.ytmp3 https://youtu.be/xxxxx  atau  .play judul lagu' : '.yt https://youtu.be/xxxxx';
    return sock.sendMessage(jid, { text: `Contoh: *${ex}*` }, { quoted: msg });
  }
  const input = /^https?:\/\//i.test(q) ? q : `ytsearch1:${q}`;
  await downloadAndSend(sock, msg, jid, input, mode, '▶️ YouTube');
}

async function cmdPlay(sock, msg, jid, text) {
  return cmdYoutube(sock, msg, jid, text, 'audio');
}

// ---------- Pinterest: widget API dulu, yt-dlp + og:image sebagai fallback ----------
async function cmdPinterest(sock, msg, jid, text) {
  const url = needUrl(sock, msg, jid, text, '.pinterest https://pin.it/xxxxx');
  if (!url) return;
  const { id, url: fullUrl } = await pinResolve(url);
  if (id) {
    try {
      const pin = await pinWidget(id);
      if (pin.isVideo && pin.videoUrl) {
        try {
          const buf = await fetchBuffer(pin.videoUrl);
          await sendVideoBuffer(sock, msg, jid, buf, '📌 Pinterest');
          return;
        } catch (e) {
          console.error('[pinterest] video widget gagal, coba yt-dlp:', e.message);
        }
      } else {
        // Pin gambar: og:image (736x) lebih besar dari widget (564x).
        try {
          const img = await pinOgImage(fullUrl);
          await sock.sendMessage(jid, { image: { url: img }, caption: '📌 Pinterest' }, { quoted: msg });
          return;
        } catch (e) {
          if (pin.images.length) {
            const best = pin.images[pin.images.length - 1];
            await sock.sendMessage(jid, { image: { url: best }, caption: '📌 Pinterest' }, { quoted: msg });
            return;
          }
          throw e;
        }
      }
    } catch (e) {
      console.error('[pinterest] widget API gagal:', e.message);
    }
  }
  // Fallback: yt-dlp (video) lalu og:image (gambar).
  try {
    await downloadAndSend(sock, msg, jid, fullUrl, 'video', '📌 Pinterest');
    return;
  } catch (e) {
    // bukan video, coba ambil gambarnya
  }
  try {
    const img = await pinOgImage(fullUrl);
    await sock.sendMessage(jid, { image: { url: img }, caption: '📌 Pinterest' }, { quoted: msg });
  } catch (e) {
    throw new Error(cleanError(e, fullUrl));
  }
}

// .aio — kenali link otomatis lalu arahkan ke downloader yang sesuai
async function cmdAio(sock, msg, jid, text, quotedText = '') {
  const url = (String(text || '').match(/https?:\/\/\S+/) || String(quotedText || '').match(/https?:\/\/\S+/) || [])[0];
  if (!url) {
    return sock.sendMessage(jid, { text: '📥 *.aio <link>*\nKirim link TikTok, Instagram, Facebook, YouTube, Twitter/X, atau Pinterest — bot otomatis mengenalinya.\nBisa juga reply pesan yang berisi link lalu ketik *.aio*' }, { quoted: msg });
  }
  let host = '';
  try { host = new URL(url).hostname.toLowerCase().replace(/^(www|m|mobile|vt|vm|web)\./, ''); } catch (e) { /* kosong */ }
  const is = (...d) => d.some((x) => host === x || host.endsWith('.' + x));
  if (is('tiktok.com')) return cmdTiktok(sock, msg, jid, url);
  if (is('instagram.com', 'instagr.am')) return cmdInstagram(sock, msg, jid, url);
  if (is('facebook.com', 'fb.watch', 'fb.com')) return cmdFacebook(sock, msg, jid, url);
  if (is('youtube.com', 'youtu.be')) return cmdYoutube(sock, msg, jid, url, 'video');
  if (is('twitter.com', 'x.com', 't.co')) return cmdTwitter(sock, msg, jid, url);
  if (is('pinterest.com', 'pin.it')) return cmdPinterest(sock, msg, jid, url);
  return sock.sendMessage(jid, { text: '❌ Link ini belum didukung.\nYang didukung: TikTok, Instagram, Facebook, YouTube, Twitter/X, Pinterest.' }, { quoted: msg });
}

module.exports = {
  cmdAio,
  cmdTiktok,
  cmdInstagram,
  cmdFacebook,
  cmdYoutube,
  cmdPlay,
  cmdPinterest,
  cmdTwitter, getTiktokMedia, fetchBuffer, resolveTiktokUrl,
  _test: { twVxTwitter, twParse, pinWidget, pinIdFrom, pinOgImage, igDdinstagram, cleanError, VIDEO_FMT, VIDEO_FMT_PROG } };
      
