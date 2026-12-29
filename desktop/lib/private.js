// Surge 私密：電腦端底層（裝置識別碼、讀檔分段、收檔寫入「下載/Surge」）
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

let app = null, dialog = null;
function init(a, d) { app = a; dialog = d; }

// 裝置識別碼：Windows 的電腦識別碼（MachineGuid），重灌 Surge 不會變；讀不到時用程式資料夾裡的隨機碼
let devCache = null;
function deviceId() {
  if (devCache) return Promise.resolve(devCache);
  return new Promise(res => {
    const fallback = () => {
      const f = path.join(app.getPath('userData'), 'private-device.txt');
      try { devCache = fs.readFileSync(f, 'utf8').trim(); } catch (e) {}
      if (!devCache) { devCache = 'pc-' + require('crypto').randomBytes(16).toString('hex'); try { fs.writeFileSync(f, devCache); } catch (e) {} }
      res(devCache);
    };
    if (process.platform !== 'win32') return fallback();
    execFile('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { windowsHide: true }, (err, out) => {
      const m = !err && /MachineGuid\s+REG_SZ\s+([0-9a-f-]+)/i.exec(out || '');
      if (m) { devCache = 'win-' + m[1].toLowerCase(); res(devCache); } else fallback();
    });
  });
}
const deviceName = () => os.hostname();

function saveDir() { const d = path.join(app.getPath('downloads'), 'Surge'); fs.mkdirSync(d, { recursive: true }); return d; }
function uniqueName(dir, name) {
  name = String(name || '檔案').replace(/[\\/:*?"<>|]/g, '_').slice(0, 180) || '檔案';
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  let p = path.join(dir, name), i = 1;
  while (fs.existsSync(p)) p = path.join(dir, base + ' (' + (i++) + ')' + ext);
  return p;
}
const open = {};
// 收檔：第一段建立新檔，之後接著寫；回傳控制代號
function save(h, buf, first, name) {
  if (first || !h || !open[h]) {
    const p = uniqueName(saveDir(), name);
    const id = 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    open[id] = { p, fd: fs.openSync(p, 'w') };
    h = id;
  }
  fs.writeSync(open[h].fd, Buffer.from(buf));
  return h;
}
function close(h) { const o = open[h]; if (!o) return null; fs.closeSync(o.fd); delete open[h]; return o.p; }
function read(p, off, len) {
  const fd = fs.openSync(p, 'r');
  try { const b = Buffer.alloc(len); const n = fs.readSync(fd, b, 0, len, off); return b.subarray(0, n); } finally { fs.closeSync(fd); }
}
async function pick(win) {
  const r = await dialog.showOpenDialog(win, { title: '選擇要傳送的檔案', properties: ['openFile', 'multiSelections'] });
  if (r.canceled) return [];
  return r.filePaths.map(p => { let size = 0; try { size = fs.statSync(p).size; } catch (e) {} return { name: path.basename(p), size, path: p }; });
}
function remove(p) { try { if (p && p.startsWith(saveDir())) fs.rmSync(p, { force: true }); } catch (e) {} return true; }
module.exports = { init, deviceId, deviceName, save, close, read, pick, remove, saveDirLabel: () => '下載 › Surge' };
