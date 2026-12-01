const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'groupSettings.json');

// SATU sumber default untuk SEMUA setting per grup. Dipakai oleh
// getGroupSettings, setGroupSetting, dan addWarn supaya key-nya tidak
// pernah "hilang" hanya karena grup itu pertama kali dibuat lewat
// fitur lain (inilah salah satu penyebab antilink/antitagsw dulu
// seolah-olah tidak aktif: default lama cuma berisi antilink+welcome).
const DEFAULT_GROUP = {
  antilink: false,
  antilinkWarn: false,
  antitagsw: false,
  antitagswWarn: false,
  antivirtex: false,
  antispam: false,
  welcome: false,
  welcomeText: null,
  goodbye: false,
  antikudeta: false,
  antikudetaWL: [],
  chatai: false,
  warns: {},
};

function load() {
  try {
    if (!fs.existsSync(FILE)) return {};
    return JSON.parse(fs.readFileSync(FILE, 'utf-8'));
  } catch {
    return {};
  }
}

function save(data) {
  const dir = path.dirname(FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
}

function getGroupSettings(jid) {
  const data = load();
  // Selalu gabungkan dengan default, jadi key baru (mis. antitagsw)
  // tetap terbaca walau grup lama sudah tersimpan sebelum key itu ada.
  return { ...DEFAULT_GROUP, ...(data[jid] || {}) };
}

function setGroupSetting(jid, key, value) {
  const data = load();
  if (!data[jid]) data[jid] = { ...DEFAULT_GROUP };
  else data[jid] = { ...DEFAULT_GROUP, ...data[jid] };
  data[jid][key] = value;
  save(data);
}

// Hitung peringatan per orang per fitur (mis. kind = 'antilink').
function addWarn(jid, kind, user) {
  const data = load();
  if (!data[jid]) data[jid] = { ...DEFAULT_GROUP };
  else data[jid] = { ...DEFAULT_GROUP, ...data[jid] };
  if (!data[jid].warns) data[jid].warns = {};
  const k = `${kind}:${user}`;
  data[jid].warns[k] = (data[jid].warns[k] || 0) + 1;
  save(data);
  return data[jid].warns[k];
}

function resetWarn(jid, kind, user) {
  const data = load();
  if (data[jid]?.warns) {
    delete data[jid].warns[`${kind}:${user}`];
    save(data);
  }
}

module.exports = { getGroupSettings, setGroupSetting, addWarn, resetWarn, DEFAULT_GROUP };
    
