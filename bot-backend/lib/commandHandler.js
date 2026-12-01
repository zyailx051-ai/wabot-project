const helpers = require('./helpers');
const { getSettings } = require('./settings');
const menu = require('../commands/menu');
const sticker = require('../commands/sticker');
const meme = require('../commands/meme');
const nexa = require('../commands/nexa');
const enhance = require('../commands/enhance');
const extras = require('../commands/extras');
const extra2 = require('../commands/extra2');
const antitagsw = require('../commands/antitagsw');
const downloader = require('../commands/downloader');
const tools = require('../commands/tools');
const group = require('../commands/group');
const uno = require('../commands/uno');
const ai = require('../commands/ai');
const iqc = require('../commands/iqc');
const meledak = require('../commands/meledak');
const quoteCmd = require('../commands/quote');
const memes = require('../commands/memes');
const stickerExtra = require('../commands/stickerextra');
const gempa = require('../commands/gempa');
const antikudeta = require('../commands/antikudeta');
const aiimage = require('../commands/aiimage');
const quiz = require('../commands/quiz');
const sambung = require('../commands/sambung');
const reactch = require('../commands/reactch');
const antivirtex = require('../commands/antivirtex');
const getpp = require('../commands/getpp');
const emojimix = require('../commands/emojimix');
const khodam = require('../commands/khodam');
const take = require('../commands/take');
const wanted = require('../commands/wanted');
const toaudio = require('../commands/toaudio');
const antispam = require('../commands/antispam');
const katabijak = require('../commands/katabijak');
const siapakahaku = require('../commands/siapakahaku');
const bucin = require('../commands/bucin');
const lawak = require('../commands/lawak');
const galau = require('../commands/galau');

const PREFIX = process.env.BOT_PREFIX || '.';

// Cegah satu pesan diproses dua kali (penyebab bot membalas 2x)
const handled = new Map();
function alreadyHandled(id) {
  if (!id) return false;
  if (handled.has(id)) return true;
  handled.set(id, Date.now());
  if (handled.size > 500) handled.delete(handled.keys().next().value);
  return false;
}

async function react(sock, jid, msg, emoji) {
  try {
    await sock.sendMessage(jid, { react: { text: emoji, key: msg.key } });
  } catch (e) {
    // abaikan kalau gagal kirim reaksi
  }
}

function emitLog(io, entry) {
  if (io) io.emit('log', { time: new Date().toISOString(), ...entry });
}

async function handleMessage(sock, msg, io) {
  if (alreadyHandled(msg.key.id)) return;

  let jid = msg.key.remoteJid;
  let senderJid = msg.key.participant || msg.key.remoteJid;
  // Pertahanan lapis kedua untuk tag SW: kalau pesan masih datang
  // sebagai status@broadcast (mis. jalur baileysConn terlewat), cari
  // grup tujuannya dari isi pesan. Kalau bukan tag grup, abaikan.
  if (jid === 'status@broadcast') {
    const target = antitagsw.getGroupStatusMentionTarget(msg.message);
    if (!target) return;
    jid = target;
    senderJid = msg.key.participant || msg.key.participantPn || senderJid;
    msg.key.remoteJid = target;
  }
  const text = helpers.getText(msg).trim();
  const pushName = msg.pushName || 'User';
  const isGroup = jid.endsWith('@g.us');

  const settings = getSettings();
  if (!settings.enabled) return;
  if (settings.runMode === 'group' && !isGroup) return;
  if (settings.runMode === 'dm' && isGroup) return;

  // Moderasi jalan untuk SETIAP pesan grup, sebelum command apa pun —
  // bukan cuma saat ada prefix. Ini sudah ada di kode lama, dipertahankan
  // dan diperkuat: antitagsw & antilink sekarang sama-sama memakai
  // setting per-grup yang konsisten (lib/store.js) dan penindakan
  // terpusat di lib/moderation.js.
  if (await antitagsw.checkAntiTagSw(sock, msg, jid, senderJid)) return;
  if (await group.checkAntilink(sock, msg, jid, senderJid, text)) return;
  if (await antivirtex.checkAntiVirtex(sock, msg, jid, senderJid, text)) return;
  if (await antispam.checkAntiSpam(sock, msg, jid, senderJid)) return;

  if (await uno.handleSticker(sock, msg, jid, senderJid)) return;
  if (await uno.handleButtonReply(sock, msg, jid, senderJid)) return;

  if (await menu.handleReply(sock, msg, jid, text)) return; // balas angka pada pesan menu

  if (!text.startsWith(PREFIX)) {
    if (await quiz.handleAnswer(sock, msg, jid, senderJid, text)) return; // jawaban kuis (A/B/C/D)
    if (await sambung.handleWord(sock, msg, jid, senderJid, text)) return; // sambung kata
    if (await siapakahaku.handleAnswer(sock, msg, jid, senderJid, text)) return; // jawaban siapakahaku
    await ai.handleChatAi(sock, msg, jid, senderJid, text); // mode .chatai on
    return;
  }

  const body = text.slice(PREFIX.length).trim();
  const [cmdRaw, ...args] = body.split(' ');
  const cmd = (cmdRaw || '').toLowerCase();
  const argText = args.join(' ');

  const commands = {
    menu: () => menu.sendMainMenu(sock, msg, jid, pushName),
    menusticker: () => sock.sendMessage(jid, { text: menu.stickerMenu() }, { quoted: msg }),
    menudownload: () => sock.sendMessage(jid, { text: menu.downloadMenu() }, { quoted: msg }),
    menutools: () => sock.sendMessage(jid, { text: menu.toolsMenu() }, { quoted: msg }),
    menugroup: () => sock.sendMessage(jid, { text: menu.groupMenu() }, { quoted: msg }),
    menuai: () => sock.sendMessage(jid, { text: menu.aiMenu() }, { quoted: msg }),
    menugame: () => sock.sendMessage(jid, { text: menu.gameMenu() }, { quoted: msg }),

    sticker: () => sticker.cmdSticker(sock, msg, jid),
    s: () => sticker.cmdSticker(sock, msg, jid),
    toimg: () => sticker.cmdToImg(sock, msg, jid),
    brat: () => sticker.cmdBrat(sock, msg, jid, argText),
    bratvid: () => sticker.cmdBratVid(sock, msg, jid, argText),
    bratvid2: () => nexa.cmdBratVid2(sock, msg, jid, argText),
    iqc: () => iqc.cmdIqc(sock, msg, jid, helpers, argText),
    meledak: () => meledak.cmdMeledak(sock, msg, jid),
    quote: () => quoteCmd.cmdQuote(sock, msg, jid, helpers, argText),
    qcwa: () => memes.cmdQcwa(sock, msg, jid, senderJid, helpers, argText),
    jarvismeme: () => memes.cmdJarvisMeme(sock, msg, jid, argText),
    saudio: () => stickerExtra.cmdSaudio(sock, msg, jid),
    stickertiktok: () => stickerExtra.cmdStickerTiktok(sock, msg, jid, argText),
    stcktiktok: () => stickerExtra.cmdStickerTiktok(sock, msg, jid, argText),
    cekgempa: () => gempa.cmdCekGempa(sock, msg, jid, argText),
    antikudeta: () => antikudeta.cmdAntiKudeta(sock, msg, jid, senderJid, argText),
    smeme: () => meme.cmdSmeme(sock, msg, jid, argText),
    nokia: () => nexa.cmdNokia(sock, msg, jid, argText, pushName),

    aio: () => downloader.cmdAio(sock, msg, jid, argText, (() => { const q = helpers.getQuoted(msg); return q ? helpers.getText(q) : ''; })()),
    tiktok: () => downloader.cmdTiktok(sock, msg, jid, argText),
    tt: () => downloader.cmdTiktok(sock, msg, jid, argText),
    ig: () => downloader.cmdInstagram(sock, msg, jid, argText),
    fb: () => downloader.cmdFacebook(sock, msg, jid, argText),
    yt: () => downloader.cmdYoutube(sock, msg, jid, argText, 'video'),
    ytmp4: () => downloader.cmdYoutube(sock, msg, jid, argText, 'video'),
    ytmp3: () => downloader.cmdYoutube(sock, msg, jid, argText, 'audio'),
    play: () => downloader.cmdPlay(sock, msg, jid, argText),
    pinterest: () => downloader.cmdPinterest(sock, msg, jid, argText),
    twitter: () => downloader.cmdTwitter(sock, msg, jid, argText),
    x: () => downloader.cmdTwitter(sock, msg, jid, argText),

    translate: () => tools.cmdTranslate(sock, msg, jid, argText),
    tts: () => tools.cmdTts(sock, msg, jid, argText),
    ss: () => tools.cmdScreenshot(sock, msg, jid, argText),
    shortlink: () => tools.cmdShortlink(sock, msg, jid, argText),
    cuaca: () => tools.cmdWeather(sock, msg, jid, argText),
    qrcode: () => tools.cmdQrcode(sock, msg, jid, argText),
    kurs: () => tools.cmdKurs(sock, msg, jid, argText),
    fakta: () => tools.cmdFakta(sock, msg, jid),
    getpp: () => getpp.cmdGetPP(sock, msg, jid, senderJid),
    emojimix: () => emojimix.cmdEmojiMix(sock, msg, jid, argText),
    khodam: () => khodam.cmdKhodam(sock, msg, jid, senderJid),
    take: () => take.cmdTake(sock, msg, jid, argText),
    wanted: () => wanted.cmdWanted(sock, msg, jid, senderJid),
    toaudio: () => toaudio.cmdToAudio(sock, msg, jid),
    katabijak: () => katabijak.cmdKataBijak(sock, msg, jid),
    siapakahaku: () => siapakahaku.cmdSiapakahaku(sock, msg, jid, senderJid, argText),
    bucin: () => bucin.cmdBucin(sock, msg, jid),
    lawak: () => lawak.cmdLawak(sock, msg, jid),
    galau: () => galau.cmdGalau(sock, msg, jid),
    chatai: () => ai.cmdChatAi(sock, msg, jid, senderJid, argText),
    ai: () => ai.cmdAsk(sock, msg, jid, senderJid, argText),
    lahelu: () => extra2.cmdLahelu(sock, msg, jid, argText),
    lirik: () => extra2.cmdLirik(sock, msg, jid, argText),
    lyrics: () => extra2.cmdLirik(sock, msg, jid, argText),
    amsend: () => extra2.cmdAmSend(sock, msg, jid, senderJid, argText),
    amverif: () => extra2.cmdAmVerif(sock, msg, jid, senderJid, `${argText} ${(() => { const q = helpers.getQuoted(msg); return q ? helpers.getText(q) : ''; })()}`),
    belipremium: () => extra2.cmdBeliPremium(sock, msg, jid, senderJid),
    cekpremium: () => extra2.cmdCekPremium(sock, msg, jid, senderJid),
    premium: () => extra2.cmdCekPremium(sock, msg, jid, senderJid),
    wink: () => aiimage.cmdWinkApi(sock, msg, jid, argText, enhance, false),
    remini: () => aiimage.cmdWinkApi(sock, msg, jid, argText, enhance, true),
    toanime: () => aiimage.cmdToAnime(sock, msg, jid),
    tokartun: () => aiimage.cmdToKartun(sock, msg, jid),
    tocartoon: () => aiimage.cmdToKartun(sock, msg, jid),
    to3d: () => aiimage.cmdTo3D(sock, msg, jid),
    topixar: () => aiimage.cmdTo3D(sock, msg, jid),
    tosketsa: () => aiimage.cmdToSketsa(sock, msg, jid),
    tohitamputih: () => aiimage.cmdToBW(sock, msg, jid),
    foto: () => aiimage.cmdFoto(sock, msg, jid, argText),
    removebg: () => aiimage.cmdRemoveBg(sock, msg, jid),
    hapus: () => (/^bg\b/i.test(argText || '') ? aiimage.cmdRemoveBg(sock, msg, jid) : sock.sendMessage(jid, { text: 'Maksudnya *.hapus bg* ya? (kirim/reply foto)' }, { quoted: msg })),
    kuis: () => quiz.cmdKuis(sock, msg, jid, senderJid, argText),
    sambung: () => sambung.cmdSambung(sock, msg, jid, senderJid, argText),
    sambungkata: () => sambung.cmdSambung(sock, msg, jid, senderJid, argText),
    tebak: () => sambung.cmdSambung(sock, msg, jid, senderJid, argText),
    tebakkata: () => sambung.cmdSambung(sock, msg, jid, senderJid, argText),
    ttstalk: () => extras.cmdTtStalk(sock, msg, jid, argText),
    rndmanime: () => nexa.cmdRandomAnime(sock, msg, jid),
    rndmmeme: () => extras.cmdRandomMeme(sock, msg, jid),

    kick: () => group.cmdKick(sock, msg, jid, senderJid),
    add: () => group.cmdAdd(sock, msg, jid, senderJid, argText),
    promote: () => group.cmdPromote(sock, msg, jid, senderJid),
    demote: () => group.cmdDemote(sock, msg, jid, senderJid),
    hidetag: () => group.cmdHidetag(sock, msg, jid, senderJid, argText),
    antilink: () => group.cmdAntilink(sock, msg, jid, senderJid, argText),
    antitagsw: () => antitagsw.cmdAntiTagSw(sock, msg, jid, senderJid, argText),
    antivirtex: () => antivirtex.cmdAntiVirtex(sock, msg, jid, senderJid, argText),
    antispam: () => antispam.cmdAntiSpam(sock, msg, jid, senderJid, argText),
    welcome: () => group.cmdWelcome(sock, msg, jid, senderJid, argText),
    goodbye: () => group.cmdGoodbye(sock, msg, jid, senderJid, argText),
    setwelcome: () => group.cmdSetWelcome(sock, msg, jid, senderJid, argText),
    setdeskripsi: () => group.cmdSetDeskripsi(sock, msg, jid, senderJid, argText),
    swgc: () => group.cmdSwgc(sock, msg, jid, senderJid, argText),
    uno: () => uno.cmdUno(sock, msg, jid, senderJid, argText),
    reactch: () => reactch.cmdReactCh(sock, msg, jid, senderJid, argText),
    groupopen: () => group.cmdGroupOpenClose(sock, msg, jid, senderJid, 'open'),
    groupclose: () => group.cmdGroupOpenClose(sock, msg, jid, senderJid, 'close'),
  };

  const run = commands[cmd];
  if (!run) return;

  await react(sock, jid, msg, '⌛');
  try {
    await run();
    await react(sock, jid, msg, '✅');
    emitLog(io, { cmd, from: senderJid, jid, status: 'ok' });
  } catch (err) {
    console.error('Command error:', err);
    await react(sock, jid, msg, '❌');
    await sock.sendMessage(jid, { text: '❌ ' + err.message }, { quoted: msg });
    emitLog(io, { cmd, from: senderJid, jid, status: 'error', message: err.message });
  }
}

module.exports = { handleMessage };


      
