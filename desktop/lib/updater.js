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

module.exports = { init, resolve, version, check };
