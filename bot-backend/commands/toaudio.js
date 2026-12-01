const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { downloadQuotedOrDirectMedia } = require('../lib/helpers');

// .toaudio — reply video dengan `.toaudio`: ubah video jadi audio MP3.
// File perintah BARU, downloader.js TIDAK disentuh.
// ffmpeg dicek dulu keberadaannya; kalau tidak ada di environment,
// balas jujur "butuh ffmpeg di Railway" — JANGAN crash.

function runExecFile(file, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 120000, ...opts }, (err, stdout, stderr) => {
      if (err) return reject(err);
      resolve({ stdout, stderr });
    });
  });
}

function isFfmpegMissingError(err) {
  return err && (err.code === 'ENOENT' || /ffmpeg.*not found|no such file/i.test(String(err.message || '')));
}

async function checkFfmpeg(runner = runExecFile) {
  try {
    await runner('ffmpeg', ['-version'], { timeout: 10000 });
    return true;
  } catch (e) {
    if (isFfmpegMissingError(e)) return false;
    // ffmpeg ada tapi -version gagal aneh — anggap ada, biar percobaan
    // konversi yang memutuskan (pesan errornya akan jujur).
    return true;
  }
}

async function extractAudio(buffer, runner = runExecFile) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wato-'));
  try {
    const input = path.join(dir, 'in.mp4');
    const output = path.join(dir, 'out.mp3');
    fs.writeFileSync(input, buffer);
    await runner('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-i', input,
      '-vn', '-c:a', 'libmp3lame', '-b:a', '128k',
      output,
    ]);
    return fs.readFileSync(output);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function cmdToAudio(sock, msg, jid, deps = {}) {
  const runner = deps.runner || runExecFile;
  const media = deps.getMedia ? await deps.getMedia(msg) : await downloadQuotedOrDirectMedia(msg);
  if (!media || media.type !== 'videoMessage') {
    return sock.sendMessage(jid, {
      text: '🎵 *.toaudio*\n\nKirim *video* dengan caption *.toaudio*, atau reply video lalu ketik *.toaudio*.\nBot akan mengubah videonya jadi audio MP3.',
    }, { quoted: msg });
  }
  if (!(await checkFfmpeg(runner))) {
    return sock.sendMessage(jid, {
      text: '❌ Fitur *.toaudio* butuh *ffmpeg* di server, dan ffmpeg tidak ditemukan di environment bot (Railway) saat ini. Pasang ffmpeg dulu di server, lalu coba lagi.',
    }, { quoted: msg });
  }
  let mp3;
  try {
    mp3 = await extractAudio(media.buffer, runner);
  } catch (e) {
    console.error('[toaudio] gagal ekstrak audio:', e.message);
    if (isFfmpegMissingError(e)) {
      return sock.sendMessage(jid, {
        text: '❌ Fitur *.toaudio* butuh *ffmpeg* di server, dan ffmpeg tidak ditemukan di environment bot (Railway) saat ini. Pasang ffmpeg dulu di server, lalu coba lagi.',
      }, { quoted: msg });
    }
    return sock.sendMessage(jid, {
      text: '❌ Videonya gagal diubah jadi audio (' + String(e.message).slice(0, 100) + '). Kemungkinan videonya tidak punya suara, atau formatnya tidak didukung.',
    }, { quoted: msg });
  }
  await sock.sendMessage(jid, { audio: mp3, mimetype: 'audio/mpeg' }, { quoted: msg });
}

module.exports = { cmdToAudio, checkFfmpeg, extractAudio, isFfmpegMissingError };
