// 線上更新：只換畫面與功能邏輯的程式檔（renderer、共用畫面檔），不用重下安裝檔
// 更新清單 update/web.json 放在 GitHub surge 程式庫；底層（main.js、lib、preload）有改時 native 編號會加一，舊安裝檔就不套用、要重下安裝檔
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

const RAW = 'https://raw.githubusercontent.com/BearBabyBaby-ai/surge/main/';
let app, dir, statePath, state = null, bundled = {};

function sha(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function get(url, n) {
  return new Promise((ok, no) => {
    https.get(url, { headers: { 'User-Agent': 'Surge', 'Cache-Control': 'no-cache' }, timeout: 20000 }, res => {
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && (n || 0) < 3) { res.resume(); return get(res.headers.location, (n || 0) + 1).then(ok, no); }
      if (res.statusCode !== 200) { res.resume(); return no(new Error('HTTP ' + res.statusCode)); }
      const b = []; res.on('data', d => b.push(d)); res.on('end', () => ok(Buffer.concat(b)));
    }).on('error', no).on('timeout', function () { this.destroy(new Error('逾時')); });
  });
}

/** 程式內建的檔案位置：key 是 renderer/xxx 或 shared/xxx */
function bundledPath(key) { return bundled[key.split('/')[0]] ? path.join(bundled[key.split('/')[0]], key.slice(key.indexOf('/') + 1)) : null; }

function init(a, renderDir, sharedDir) {
  app = a; bundled = { renderer: renderDir, shared: sharedDir };
  dir = path.join(app.getPath('userData'), 'web-update');
  statePath = path.join(dir, 'state.json');
  try { state = JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch (e) { state = null; }
  // 重新安裝（安裝檔版本不同）就清掉舊的線上更新檔，用安裝檔內建的
  if (state && state.appVersion !== app.getVersion()) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} state = null; }
}

/** 畫面要讀的檔：有線上更新過的用更新檔，沒有就用內建 */
function resolve(key) {
  if (state && state.files && state.files[key]) { const p = path.join(dir, 'files', key); if (fs.existsSync(p)) return p; }
  return bundledPath(key);
}
function version() { return (state && state.version) || app.getVersion(); }

/** 檢查並下載更新；有新檔案時回傳新版本號（下次開啟或按「立即套用」時生效） */
async function check(native) {
  const m = JSON.parse((await get(RAW + 'update/web.json?t=' + Date.now())).toString('utf8')).desktop;
  if (!m || m.native !== native || !m.files) return null;
  const need = [];
  for (const [key, h] of Object.entries(m.files)) {
    const cur = resolve(key);
    let ch = null; try { ch = sha(fs.readFileSync(cur)); } catch (e) {}
    if (ch !== h) need.push([key, h]);
  }
  const removed = state && state.files ? Object.keys(state.files).filter(k => !m.files[k]) : [];
  if (!need.length && !removed.length) return null;
  const stage = path.join(dir, 'stage'); fs.rmSync(stage, { recursive: true, force: true });
  for (const [key, h] of need) {
    const src = m.src[key.split('/')[0]] + key.slice(key.indexOf('/') + 1);
    const b = await get(RAW + src.split('/').map(encodeURIComponent).join('/') + '?h=' + h.slice(0, 12));
    if (sha(b) !== h) throw new Error('更新檔驗證不符：' + key);
    const t = path.join(stage, key); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, b);
  }
  // 全部下載、驗證完才換上
  const files = Object.assign({}, state && state.files);
  for (const k of removed) { delete files[k]; fs.rmSync(path.join(dir, 'files', k), { force: true }); }
  for (const [key, h] of need) {
    const t = path.join(dir, 'files', key); fs.mkdirSync(path.dirname(t), { recursive: true });
    fs.copyFileSync(path.join(stage, key), t);
    // 跟內建一樣的就不用留更新檔
    let bh = null; try { bh = sha(fs.readFileSync(bundledPath(key))); } catch (e) {}
    if (bh === h) { delete files[key]; fs.rmSync(t, { force: true }); } else files[key] = h;
  }
  fs.rmSync(stage, { recursive: true, force: true });
  state = { appVersion: app.getVersion(), version: m.version, files };
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(statePath, JSON.stringify(state));
  return m.version;
}


// ---------- 新版安裝檔：底層有改時，背景下載新安裝檔、核對後安裝（不用手動下載重裝） ----------
// 清單 update/installer.json（交付簽章安裝檔時產生），安裝檔放在 download 資料夾
const { spawn } = require('child_process');
let pending = null; // { version, file }
let installing = false;
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; } return false; };
function download(url, file, hash, size) {
  return new Promise((ok, no) => {
    const part = file + '.part';
    const go = (u, n) => https.get(u, { headers: { 'User-Agent': 'Surge' }, timeout: 30000 }, res => {
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && n < 5) { res.resume(); return go(res.headers.location, n + 1); }
      if (res.statusCode !== 200) { res.resume(); return no(new Error('HTTP ' + res.statusCode)); }
      const h = crypto.createHash('sha256'); let got = 0;
      const out = fs.createWriteStream(part);
      res.on('data', d => { h.update(d); got += d.length; });
      res.pipe(out);
      out.on('finish', () => {
        if ((size && got !== size) || h.digest('hex') !== hash) { fs.rmSync(part, { force: true }); return no(new Error('安裝檔核對不符')); }
        fs.renameSync(part, file); ok(file);
      });
      res.on('error', e => { out.destroy(); fs.rmSync(part, { force: true }); no(e); });
    }).on('error', no).on('timeout', function () { this.destroy(new Error('逾時')); });
    go(url, 0);
  });
}
async function checkInstaller(edition) {
  if (!app.isPackaged || process.platform !== 'win32') return null;
  const m = JSON.parse((await get(RAW + 'update/installer.json?t=' + Date.now())).toString('utf8')).desktop;
  if (!m || !newer(m.version, app.getVersion())) return null;
  const e = edition === 'outdoor' ? m.outdoor : m.main;
  if (!e || !e.file || !/^[0-9a-f]{64}$/.test(e.sha256)) return null;
  const d = path.join(app.getPath('userData'), 'installer-update');
  fs.mkdirSync(d, { recursive: true });
  for (const f of fs.readdirSync(d)) if (f !== e.file) fs.rmSync(path.join(d, f), { force: true }); // 舊的下載檔清掉
  const file = path.join(d, e.file);
  let ok = false;
  try { ok = fs.statSync(file).size === e.size && sha(fs.readFileSync(file)) === e.sha256; } catch (er) {}
  if (!ok) await download(RAW + 'download/' + encodeURIComponent(e.file), file, e.sha256, e.size);
  pending = { version: m.version, file };
  return m.version;
}
// 安裝：安裝程式自己裝到原本的位置（/S 不跳畫面，需要時才跳 Windows 權限確認）；restart 時裝完自動重開 Surge
function installNow(restart) {
  if (!pending || installing || !fs.existsSync(pending.file)) return false;
  installing = true;
  const args = ['/S', '--updated'].concat(restart ? ['--force-run'] : []);
  spawn(pending.file, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
  return true;
}
function hasPending() { return !!pending && !installing; }

module.exports = { init, resolve, version, check, checkInstaller, installNow, hasPending };
