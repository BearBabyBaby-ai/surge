// 書籤檢查：讀 Chrome、Firefox 的書籤，逐一連線判斷失效、異常、重複，並用 Google 安全瀏覽名單判斷危險網站
// Chrome：<設定檔>/Bookmarks（JSON）；Firefox：<設定檔>/places.sqlite（用 sql.js 讀寫）
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');
const { execFile } = require('child_process');

const isWin = process.platform === 'win32';
let sqlP = null;
function sql() {
  if (!sqlP) sqlP = require('sql.js')({ locateFile: f => require.resolve('sql.js/dist/' + f) });
  return sqlP;
}
// Google 安全瀏覽金鑰：使用者在 Surge 書籤檢查頁貼一次，用 Windows 加密存在這台電腦（不包進安裝檔）
let keyFile = null, safe = null;
function initKey(file, safeStorage) { keyFile = file; safe = safeStorage; }
function sbKey() {
  try { if (!keyFile || !fs.existsSync(keyFile)) return ''; return safe.decryptString(fs.readFileSync(keyFile)); } catch (e) { return ''; }
}
function hasKey() { return !!sbKey(); }
/** 先用 Google 的測試危險網址驗證金鑰能用，能用才存 */
async function setKey(key) {
  key = String(key || '').trim();
  if (!/^[\w-]{20,60}$/.test(key)) throw new Error('金鑰格式不對，請貼上 Google Cloud 給的 API 金鑰');
  const urls = ['http://testsafebrowsing.appspot.com/s/malware.html', 'http://testsafebrowsing.appspot.com/s/phishing.html'];
  const bad = await safeBrowsing(urls, key);
  if (bad.size < 2) throw new Error('金鑰可以連線，但測試網址沒判為危險，請確認金鑰限定的是 Safe Browsing API');
  if (!safe || !safe.isEncryptionAvailable()) throw new Error('這台電腦無法加密保存金鑰');
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, safe.encryptString(key));
  return true;
}
function clearKey() { try { if (keyFile) fs.unlinkSync(keyFile); } catch (e) {} return true; }

// ---------- 找設定檔 ----------
function chromeRoot() {
  if (isWin) return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Google', 'Chrome', 'User Data');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome');
  return path.join(os.homedir(), '.config', 'google-chrome');
}
function firefoxRoot() {
  if (isWin) return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Mozilla', 'Firefox', 'Profiles');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'Firefox', 'Profiles');
  return path.join(os.homedir(), '.mozilla', 'firefox');
}
function profiles() {
  const out = [];
  const cr = chromeRoot();
  let names = {};
  try { const ls = JSON.parse(fs.readFileSync(path.join(cr, 'Local State'), 'utf8')); names = (ls.profile && ls.profile.info_cache) || {}; } catch (e) {}
  try {
    for (const d of fs.readdirSync(cr)) {
      const f = path.join(cr, d, 'Bookmarks');
      if (!fs.existsSync(f)) continue;
      const nm = (names[d] && names[d].name) || (d === 'Default' ? '預設設定檔' : d);
      out.push({ id: 'chrome:' + d, browser: 'chrome', label: 'Chrome（' + nm + '）', file: f });
    }
  } catch (e) {}
  const fr = firefoxRoot();
  try {
    for (const d of fs.readdirSync(fr)) {
      const f = path.join(fr, d, 'places.sqlite');
      if (!fs.existsSync(f)) continue;
      const nm = d.includes('.') ? d.slice(d.indexOf('.') + 1) : d;
      out.push({ id: 'firefox:' + d, browser: 'firefox', label: 'Firefox（' + nm + '）', file: f });
    }
  } catch (e) {}
  return out;
}

// ---------- 讀書籤 ----------
function readChrome(p) {
  const j = JSON.parse(fs.readFileSync(p.file, 'utf8'));
  const out = [];
  const top = { bookmark_bar: '書籤列', other: '其他書籤', synced: '行動裝置書籤' };
  const walk = (n, folder) => {
    if (n.type === 'url') out.push({ key: p.id + '|' + n.id, prof: p.id, bid: n.id, title: n.name || n.url, url: n.url, folder });
    (n.children || []).forEach(c => walk(c, c.type === 'folder' ? folder + ' › ' + c.name : folder));
  };
  for (const k of Object.keys(j.roots || {})) { const r = j.roots[k]; if (r && typeof r === 'object' && r.children) walk(r, 'Chrome › ' + (top[k] || r.name || k)); }
  return out;
}
// Firefox 關掉後 places.sqlite-wal 可能還留著（上次沒正常結束時），裡面是還沒寫回主檔的最新書籤：
// 照 SQLite 的 WAL 格式把已完成的變更套回主檔內容再讀，不然會讀到舊資料
function walMerge(db, wal) {
  if (!wal || wal.length < 32) return db;
  const magic = wal.readUInt32BE(0);
  if (magic !== 0x377f0682 && magic !== 0x377f0683) return db;
  const be = magic === 0x377f0683, ps = wal.readUInt32BE(8), salt1 = wal.readUInt32BE(16), salt2 = wal.readUInt32BE(20);
  if (ps < 512 || ps > 65536) return db;
  const rd = (b, o) => be ? b.readUInt32BE(o) : b.readUInt32LE(o);
  const ck = (b, s0, s1) => { for (let i = 0; i + 8 <= b.length; i += 8) { s0 = (s0 + rd(b, i) + s1) >>> 0; s1 = (s1 + rd(b, i + 4) + s0) >>> 0; } return [s0, s1]; };
  let [s0, s1] = ck(wal.subarray(0, 24), 0, 0);
  if (s0 !== wal.readUInt32BE(24) || s1 !== wal.readUInt32BE(28)) return db;
  const done = new Map(), pend = new Map(); let size = 0;
  for (let o = 32; o + 24 + ps <= wal.length; o += 24 + ps) {
    if (wal.readUInt32BE(o + 8) !== salt1 || wal.readUInt32BE(o + 12) !== salt2) break;
    [s0, s1] = ck(wal.subarray(o, o + 8), s0, s1); [s0, s1] = ck(wal.subarray(o + 24, o + 24 + ps), s0, s1);
    if (s0 !== wal.readUInt32BE(o + 16) || s1 !== wal.readUInt32BE(o + 20)) break;
    pend.set(wal.readUInt32BE(o), o + 24);
    const commit = wal.readUInt32BE(o + 4);
    if (commit) { for (const [k, v] of pend) done.set(k, v); pend.clear(); size = commit; }
  }
  if (!size) return db;
  const out = Buffer.alloc(size * ps); db.copy(out, 0, 0, Math.min(db.length, out.length));
  for (const [pg, off] of done) if (pg >= 1 && pg <= size) wal.copy(out, (pg - 1) * ps, off, off + ps);
  return out;
}
async function openFirefox(p) {
  const SQL = await sql();
  let buf = fs.readFileSync(p.file);
  try { if (fs.existsSync(p.file + '-wal')) buf = walMerge(buf, fs.readFileSync(p.file + '-wal')); } catch (e) {}
  return new SQL.Database(buf);
}
// 刪除、修改、整理 Firefox 書籤前直接把 Firefox 全部關掉（包含背景）：先正常關（Firefox 會存好分頁），8 秒內沒關掉再強制結束
function killFirefox(force) { return new Promise(ok => execFile('taskkill', (force ? ['/F'] : []).concat(['/IM', 'firefox.exe', '/T']), { windowsHide: true }, () => ok())); }
async function closeFirefox(p) {
  if (!isWin) return;
  const anyFf = () => new Promise(ok => execFile('tasklist', ['/FI', 'IMAGENAME eq firefox.exe', '/NH'], { windowsHide: true }, (e, out) => ok(!e && /firefox\.exe/i.test(out))));
  if (!(await anyFf()) && !(await ffRunning(p))) return;
  await killFirefox(false);
  for (let i = 0; i < 16 && await anyFf(); i++) await new Promise(r => setTimeout(r, 500));
  if (await anyFf()) { await killFirefox(true); await new Promise(r => setTimeout(r, 1500)); }
  if (await ffRunning(p)) throw new Error('Firefox 關不掉，請手動把 Firefox 全部關掉再試一次');
}
// 寫回主檔後，已套進去的 -wal、-shm 要拿掉，不然 Firefox 開啟時會再套一次舊的變更
function dropWal(p) { for (const x of ['-wal', '-shm']) { try { fs.unlinkSync(p.file + x); } catch (e) {} } }
// Firefox 還開著嗎：看這個設定檔的 parent.lock 有沒有被鎖住，加上主程式（不算 Firefox 背景更新、預設瀏覽器檢查那些背景工作）
function ffRunning(p) {
  return new Promise(ok => {
    if (!isWin) return ok(false);
    try { const fd = fs.openSync(path.join(path.dirname(p.file), 'parent.lock'), 'r+'); fs.closeSync(fd); } catch (e) { if (e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES') return ok(true); }
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "@(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'firefox.exe' -and $_.CommandLine -notmatch '--backgroundtask|-contentproc|default-browser-agent' }).Count"], { windowsHide: true, timeout: 20000 }, (e, out) => ok(!e && parseInt(String(out).trim(), 10) > 0));
  });
}
async function readFirefox(p) {
  const db = await openFirefox(p);
  try {
    const folders = {};
    const fr = db.exec("SELECT id, parent, title, guid FROM moz_bookmarks WHERE type = 2");
    const gName = { 'toolbar_____': '書籤工具列', 'menu________': '書籤選單', 'unfiled_____': '其他書籤', 'mobile______': '行動裝置書籤', 'root________': '' };
    if (fr[0]) for (const [id, parent, title, guid] of fr[0].values) folders[id] = { parent, title: gName[guid] != null ? gName[guid] : (title || '') };
    const pathOf = id => { const seg = []; let f = folders[id], k = 0; while (f && k++ < 50) { if (f.title) seg.unshift(f.title); f = folders[f.parent]; } return 'Firefox' + (seg.length ? ' › ' + seg.join(' › ') : ''); };
    const r = db.exec("SELECT b.id, b.parent, b.title, p.url FROM moz_bookmarks b JOIN moz_places p ON p.id = b.fk WHERE b.type = 1");
    const out = [];
    if (r[0]) for (const [id, parent, title, url] of r[0].values) {
      if (!url || /^place:/.test(url)) continue;
      out.push({ key: p.id + '|' + id, prof: p.id, bid: String(id), title: title || url, url, folder: pathOf(parent) });
    }
    return out;
  } finally { db.close(); }
}

// ---------- 連線檢查 ----------
const CERT = {
  CERT_HAS_EXPIRED: '網站憑證已過期', ERR_TLS_CERT_ALTNAME_INVALID: '網站憑證和網址不符', DEPTH_ZERO_SELF_SIGNED_CERT: '網站憑證是自己簽的、不受信任',
  SELF_SIGNED_CERT_IN_CHAIN: '網站憑證不受信任', UNABLE_TO_VERIFY_LEAF_SIGNATURE: '網站憑證不受信任', UNABLE_TO_GET_ISSUER_CERT_LOCALLY: '網站憑證不受信任',
  CERT_NOT_YET_VALID: '網站憑證還沒生效', CERT_REVOKED: '網站憑證已被撤銷',
};
const isPrivate = h => /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)/i.test(h) || !h.includes('.');
const bareHost = h => String(h || '').toLowerCase().replace(/^www\./, '');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function once(url, method) {
  return new Promise(ok => {
    let u; try { u = new URL(url); } catch (e) { return ok({ err: 'BADURL' }); }
    const mod = u.protocol === 'https:' ? https : http;
    let done = false; const fin = v => { if (!done) { done = true; ok(v); } };
    const r = mod.request(u, { method, timeout: 10000, headers: { 'User-Agent': UA, Accept: 'text/html,*/*;q=0.8', 'Accept-Language': 'zh-TW,zh;q=0.9' } }, res => {
      res.resume(); fin({ status: res.statusCode, loc: res.headers.location });
      res.destroy();
    });
    r.on('timeout', () => { r.destroy(); fin({ err: 'TIMEOUT' }); });
    r.on('error', e => fin({ err: e.code || e.message }));
    r.end();
  });
}
async function probe(url) {
  let cur = url, hops = 0, res;
  while (true) {
    res = await once(cur, 'HEAD');
    if (!res.err && (res.status === 405 || res.status === 403 || res.status === 404 || res.status === 400 || res.status === 501 || res.status >= 500)) { const g = await once(cur, 'GET'); if (!g.err) res = g; }
    if (res.err) break;
    if (res.status >= 300 && res.status < 400 && res.loc && hops < 8) { try { cur = new URL(res.loc, cur).href; } catch (e) { break; } hops++; continue; }
    break;
  }
  return Object.assign({ final: cur }, res);
}
function judge(b, r) {
  let host = ''; try { host = new URL(b.url).hostname; } catch (e) {}
  const inner = isPrivate(host);
  if (r.err) {
    if (CERT[r.err]) return { st: '異常', why: CERT[r.err] };
    if (/^ERR_TLS|CERT/.test(r.err)) return { st: '異常', why: '網站憑證有問題' };
    if (inner) return { st: '異常', why: '內部網路網址，只在特定網路連得到' };
    if (r.err === 'ENOTFOUND') return { st: '失效', why: '網域已不存在' };
    if (r.err === 'TIMEOUT') return { st: '失效', why: '連線逾時（10 秒沒回應）' };
    if (r.err === 'ECONNREFUSED') return { st: '失效', why: '網站拒絕連線' };
    if (r.err === 'BADURL') return { st: '異常', why: '網址格式不正確' };
    return { st: '失效', why: '連不上（' + r.err + '）' };
  }
  if (r.status === 404 || r.status === 410) return { st: '失效', why: '找不到網頁（' + r.status + '）' };
  if (r.status >= 500) return { st: '異常', why: '網站出錯（' + r.status + '）' };
  let fh = ''; try { fh = new URL(r.final).hostname; } catch (e) {}
  if (fh && bareHost(fh) !== bareHost(host)) return { st: '異常', why: '被轉到另一個網站 ' + bareHost(fh), newUrl: r.final };
  return { st: '正常' };
}
const norm = u => { try { const x = new URL(u); x.hash = ''; return (x.protocol + '//' + bareHost(x.hostname) + (x.port ? ':' + x.port : '') + x.pathname.replace(/\/+$/, '') + x.search).toLowerCase(); } catch (e) { return u; } };

async function safeBrowsing(urls, k) {
  const key = k || sbKey(); if (!key) return null;
  const bad = new Map();
  const TT = { MALWARE: '惡意軟體', SOCIAL_ENGINEERING: '詐騙網站', UNWANTED_SOFTWARE: '有害軟體', POTENTIALLY_HARMFUL_APPLICATION: '有害應用程式' };
  for (let i = 0; i < urls.length; i += 400) {
    const body = JSON.stringify({ client: { clientId: 'surge', clientVersion: '1' }, threatInfo: { threatTypes: Object.keys(TT), platformTypes: ['ANY_PLATFORM'], threatEntryTypes: ['URL'], threatEntries: urls.slice(i, i + 400).map(url => ({ url })) } });
    const txt = await new Promise((ok, no) => {
      const r = https.request('https://safebrowsing.googleapis.com/v4/threatMatches:find?key=' + encodeURIComponent(key), { method: 'POST', timeout: 20000, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, res => {
        const b = []; res.on('data', d => b.push(d)); res.on('end', () => res.statusCode === 200 ? ok(Buffer.concat(b).toString('utf8')) : no(new Error(res.statusCode === 400 || res.statusCode === 403 ? 'Google 不接受這組金鑰（' + res.statusCode + '），請確認金鑰正確、Safe Browsing API 已啟用' : 'Google 安全瀏覽查詢失敗（' + res.statusCode + '）')));
      });
      r.on('timeout', () => r.destroy(new Error('Google 安全瀏覽查詢逾時'))); r.on('error', no); r.write(body); r.end();
    });
    const j = JSON.parse(txt || '{}');
    (j.matches || []).forEach(m => { if (m.threat && m.threat.url && !bad.has(m.threat.url)) bad.set(m.threat.url, TT[m.threatType] || '危險網站'); });
  }
  return bad;
}

let seq = 0;
function stop() { seq++; return true; }

/** 檢查選到的設定檔；回傳 { items:[有問題的], counts, total, sbOff } */
async function check(ids, onProgress) {
  const my = ++seq;
  const ps = profiles().filter(p => ids.includes(p.id));
  let all = [];
  for (const p of ps) {
    try { all = all.concat(p.browser === 'chrome' ? readChrome(p) : await readFirefox(p)); }
    catch (e) { throw new Error(p.label + ' 的書籤讀不到：' + e.message); }
  }
  backup(ps);
  const web = all.filter(b => /^https?:\/\//i.test(b.url));
  const total = all.length; let done = 0, last = 0;
  const tell = () => { const n = Date.now(); if (onProgress && (n - last > 200 || done === web.length)) { last = n; onProgress({ done, total: web.length, all: total }); } };
  // 重複
  const byUrl = new Map(); web.forEach(b => { const k = norm(b.url); (byUrl.get(k) || byUrl.set(k, []).get(k)).push(b); });
  // 危險
  let sb = null, sbErr = '';
  try { sb = await safeBrowsing([...new Set(web.map(b => b.url))]); } catch (e) { sbErr = e.message; }
  if (my !== seq) return null;
  // 連線（同一網址只連一次，同時 12 個）
  const urls = [...new Set(web.map(b => b.url))], res = new Map(); let q = 0;
  tell();
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (q < urls.length && my === seq) { const u = urls[q++]; res.set(u, await probe(u)); done += web.filter(b => b.url === u).length; tell(); }
  }));
  if (my !== seq) return null;
  const rs = [...res.values()];
  if (rs.length >= 3 && rs.every(r => r.err && /ENOTFOUND|EAI_AGAIN|ENETUNREACH|ECONNREFUSED|TIMEOUT/.test(r.err))) throw new Error('全部網址都連不上，可能是電腦沒有網路，請確認網路後再檢查');
  const items = [], counts = { 危險: 0, 失效: 0, 異常: 0, 重複: 0, 正常: 0 };
  for (const b of all) {
    let v;
    if (!/^https?:\/\//i.test(b.url)) v = { st: '正常' };
    else if (sb && sb.has(b.url)) v = { st: '危險', why: 'Google 安全瀏覽：' + sb.get(b.url) };
    else v = judge(b, res.get(b.url) || { err: 'TIMEOUT' });
    if (v.st === '正常' && /^https?:\/\//i.test(b.url)) { const g = byUrl.get(norm(b.url)); if (g && g.length > 1 && g[0] !== b) v = { st: '重複', why: '同一個網址有 ' + g.length + ' 個書籤（' + g.map(x => x.folder).filter((x, i, a) => a.indexOf(x) === i).join('、') + '）' }; }
    counts[v.st]++;
    if (v.st !== '正常') items.push(Object.assign({}, b, v, { label: (ps.find(p => p.id === b.prof) || {}).label }));
  }
  const order = { 危險: 0, 失效: 1, 異常: 2, 重複: 3 };
  items.sort((a, b) => order[a.st] - order[b.st] || a.folder.localeCompare(b.folder, 'zh-Hant'));
  return { items, counts, total, checked: web.length, sbOff: !sb, sbErr };
}

// ---------- 備份、刪除、改網址 ----------
let backupDir = null;
function setBackupDir(d) { backupDir = d; }
function stamp() { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()); }
function backup(ps) {
  if (!backupDir) return;
  try { fs.mkdirSync(backupDir, { recursive: true }); } catch (e) {}
  for (const p of ps) { const b = path.join(backupDir, p.id.replace(/[:\\/]/g, '_') + '_' + stamp() + (p.browser === 'chrome' ? '.json' : '.sqlite')); try { fs.copyFileSync(p.file, b); } catch (e) {} try { if (fs.existsSync(p.file + '-wal')) fs.copyFileSync(p.file + '-wal', b + '-wal'); } catch (e) {} }
}
function running(exe) {
  return new Promise(ok => {
    if (!isWin) return ok(false);
    execFile('tasklist', ['/FI', 'IMAGENAME eq ' + exe, '/NH'], { windowsHide: true }, (e, out) => ok(!e && out.toLowerCase().includes(exe.toLowerCase())));
  });
}
// Firefox 網址雜湊（moz_places.url_hash），跟 Firefox 自己算的一樣
function ffHash32(s) { let h = 0; for (const b of Buffer.from(s, 'utf8')) h = Math.imul(0x9E3779B9, ((h << 5) | (h >>> 27)) ^ b) >>> 0; return h >>> 0; }
function ffUrlHash(url) { const s1 = url.slice(0, 1500); const i = s1.indexOf(':'); const pre = i > 0 && i <= 50 ? s1.slice(0, i) : s1.slice(0, 50); return (ffHash32(pre) & 0xFFFF) * 4294967296 + ffHash32(s1); }

/** changes: [{key, action:'delete'|'url', url}] */
// ---------- 空資料夾清除（整理、刪除共用）----------
// Chrome：只剩空資料夾（遞迴）就刪；最上層的書籤列、其他書籤不動；keep＝不刪的資料夾物件；only＝只檢查這些資料夾（含它們往上的資料夾）
function chromePrune(j, keep, only) {
  let removed = 0;
  const prune = n => {
    if (!n.children) return false;
    let changed = false;
    n.children = n.children.filter(c => {
      if (c.type !== 'folder') return true;
      if (prune(c)) changed = true;
      if (!c.children.length && !(keep && keep.has(c)) && (!only || only.has(c))) { removed++; changed = true; return false; }
      return true;
    });
    if (changed && only) only.add(n);
    return changed;
  };
  for (const k of Object.keys(j.roots || {})) if (j.roots[k] && typeof j.roots[k] === 'object') prune(j.roots[k]);
  return removed;
}
// Firefox：資料夾裡沒東西、或只剩分隔線就刪（留刪除紀錄給同步）；系統資料夾、標籤不動；only＝只檢查這些資料夾 id（刪了會再往上檢查）
function ffPrune(db, keep, only, now) {
  const ROOTS = new Set(['root________', 'menu________', 'toolbar_____', 'unfiled_____', 'mobile______', 'tags________']);
  const tg = db.exec("SELECT id FROM moz_bookmarks WHERE guid = 'tags________'"); const tagsId = tg[0] && tg[0].values[0] && tg[0].values[0][0];
  const parentOf = id => { const r = db.exec('SELECT parent FROM moz_bookmarks WHERE id = ?', [id]); return r[0] && r[0].values[0] ? r[0].values[0][0] : null; };
  const underTags = id => { let x = id, k = 0; while (x != null && k++ < 60) { if (x === tagsId) return true; x = parentOf(x); } return false; };
  let removed = 0; const touched = new Set();
  for (let round = 0; round < 60; round++) {
    const empty = (db.exec('SELECT f.id, f.guid, f.parent FROM moz_bookmarks f WHERE f.type = 2 AND NOT EXISTS (SELECT 1 FROM moz_bookmarks c WHERE c.parent = f.id AND c.type <> 3)')[0] || { values: [] }).values
      .filter(v => !ROOTS.has(v[1]) && !(keep && keep.has(v[0])) && (!only || only.has(v[0])) && !underTags(v[2]));
    if (!empty.length) break;
    for (const [id, guid, parent] of empty) {
      const seps = (db.exec('SELECT guid FROM moz_bookmarks WHERE parent = ? AND type = 3', [id])[0] || { values: [] }).values;
      for (const [sg] of seps) if (sg) db.run('INSERT OR IGNORE INTO moz_bookmarks_deleted (guid, dateRemoved) VALUES (?, ?)', [sg, now]);
      db.run('DELETE FROM moz_bookmarks WHERE parent = ? AND type = 3', [id]);
      db.run('INSERT OR IGNORE INTO moz_bookmarks_deleted (guid, dateRemoved) VALUES (?, ?)', [guid, now]);
      db.run('DELETE FROM moz_bookmarks WHERE id = ?', [id]);
      touched.add(parent); if (only) only.add(parent); removed++;
    }
  }
  for (const par of touched) {
    const kids = (db.exec('SELECT id FROM moz_bookmarks WHERE parent = ? ORDER BY position, id', [par])[0] || { values: [] }).values.map(v => v[0]);
    kids.forEach((id, i) => db.run('UPDATE moz_bookmarks SET position = ? WHERE id = ?', [i, id]));
    try { db.run('UPDATE moz_bookmarks SET lastModified = ?, syncChangeCounter = syncChangeCounter + 1 WHERE id = ?', [now, par]); } catch (e) { db.run('UPDATE moz_bookmarks SET lastModified = ? WHERE id = ?', [now, par]); }
  }
  return removed;
}

async function apply(changes) {
  const byProf = new Map();
  for (const c of changes) { const prof = c.key.slice(0, c.key.indexOf('|')); (byProf.get(prof) || byProf.set(prof, []).get(prof)).push(c); }
  const all = profiles(); let n = 0;
  for (const [pid, cs] of byProf) {
    const p = all.find(x => x.id === pid); if (!p) throw new Error('找不到書籤設定檔');
    if (p.browser === 'chrome') {
      if (await running('chrome.exe')) throw new Error('請先把 Chrome 全部關掉（包括背景執行），再刪除或修改書籤');
      backup([p]);
      const j = JSON.parse(fs.readFileSync(p.file, 'utf8'));
      const del = new Set(cs.filter(c => c.action === 'delete').map(c => c.key.split('|')[1]));
      const fix = new Map(cs.filter(c => c.action === 'url').map(c => [c.key.split('|')[1], c.url]));
      const emptied = new Set();
      const walk = n2 => { if (!n2.children) return; n2.children = n2.children.filter(c => { if (c.type === 'url' && del.has(c.id)) { n++; emptied.add(n2); return false; } if (c.type === 'url' && fix.has(c.id)) { c.url = fix.get(c.id); n++; } walk(c); return true; }); };
      for (const k of Object.keys(j.roots || {})) if (j.roots[k] && typeof j.roots[k] === 'object') walk(j.roots[k]);
      if (emptied.size) chromePrune(j, null, emptied); // 刪除後變空的資料夾一起刪
      delete j.checksum; // 改過內容後舊的核對碼不對；拿掉後 Chrome 會自己重算
      fs.writeFileSync(p.file, JSON.stringify(j, null, 3), 'utf8');
    } else {
      await closeFirefox(p);
      backup([p]);
      const db = await openFirefox(p);
      try {
        db.run('BEGIN');
        const emptied = new Set();
        for (const c of cs) {
          const id = +c.key.split('|')[1];
          if (c.action === 'delete') {
            { const pr = db.exec('SELECT parent FROM moz_bookmarks WHERE id = ? AND type = 1', [id]); if (pr[0] && pr[0].values[0]) emptied.add(pr[0].values[0][0]); }
            // 留下刪除紀錄，Firefox 同步時才知道這個書籤是被刪掉的
            try { const g = db.exec('SELECT guid FROM moz_bookmarks WHERE id = ? AND type = 1', [id]); const guid = g[0] && g[0].values[0] && g[0].values[0][0]; if (guid) db.run('INSERT OR IGNORE INTO moz_bookmarks_deleted (guid, dateRemoved) VALUES (?, ?)', [guid, Date.now() * 1000]); } catch (e) {}
            db.run('DELETE FROM moz_bookmarks WHERE id = ? AND type = 1', [id]); n++;
          }
          else if (c.action === 'url') {
            let r = db.exec('SELECT id FROM moz_places WHERE url_hash = ? AND url = ?', [ffUrlHash(c.url), c.url]);
            let pid2 = r[0] && r[0].values[0] && r[0].values[0][0];
            if (!pid2) {
              const host = (() => { try { return new URL(c.url).hostname.split('').reverse().join('') + '.'; } catch (e) { return ''; } })();
              const guid = require('crypto').randomBytes(9).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
              let origin = null;
              try {
                const u = new URL(c.url), prefix = u.protocol + '//', oh = u.host;
                const o = db.exec('SELECT id FROM moz_origins WHERE prefix = ? AND host = ?', [prefix, oh]);
                origin = o[0] && o[0].values[0] && o[0].values[0][0];
                if (!origin) { db.run('INSERT INTO moz_origins (prefix, host, frecency) VALUES (?, ?, 0)', [prefix, oh]); origin = db.exec('SELECT last_insert_rowid()')[0].values[0][0]; }
              } catch (e) { origin = null; }
              if (origin != null) db.run('INSERT INTO moz_places (url, url_hash, rev_host, hidden, frecency, guid, origin_id) VALUES (?, ?, ?, 0, -1, ?, ?)', [c.url, ffUrlHash(c.url), host, guid, origin]);
              else db.run('INSERT INTO moz_places (url, url_hash, rev_host, hidden, frecency, guid) VALUES (?, ?, ?, 0, -1, ?)', [c.url, ffUrlHash(c.url), host, guid]);
              pid2 = db.exec('SELECT last_insert_rowid()')[0].values[0][0];
            }
            try { db.run('UPDATE moz_bookmarks SET fk = ?, lastModified = ?, syncChangeCounter = syncChangeCounter + 1 WHERE id = ? AND type = 1', [pid2, Date.now() * 1000, id]); } catch (e) { db.run('UPDATE moz_bookmarks SET fk = ?, lastModified = ? WHERE id = ? AND type = 1', [pid2, Date.now() * 1000, id]); }
            n++;
          }
        }
        if (emptied.size) ffPrune(db, null, emptied, Date.now() * 1000); // 刪除後變空的資料夾一起刪
        db.run('COMMIT');
        fs.writeFileSync(p.file, Buffer.from(db.export())); dropWal(p);
      } catch (e) { try { db.run('ROLLBACK'); } catch (er) {} throw e; } finally { db.close(); }
    }
  }
  return n;
}


// ---------- 整理：同網域的書籤全部搬進同一個資料夾（2 個以上才建資料夾），空掉的資料夾刪掉 ----------
const domOf = u => { try { const x = new URL(u); if (!/^https?:$/.test(x.protocol)) return ''; return x.hostname.replace(/^www\./i, '').toLowerCase(); } catch (e) { return ''; } };
const newGuid = n => require('crypto').randomBytes(9).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').slice(0, n || 12);
async function organize(ids) {
  const all = profiles(); let moved = 0, made = 0, removed = 0;
  for (const pid of ids || []) {
    const p = all.find(x => x.id === pid); if (!p) continue;
    if (p.browser === 'chrome') {
      if (await running('chrome.exe')) throw new Error('請先把 Chrome 全部關掉（包括背景執行），再整理書籤');
      backup([p]);
      const j = JSON.parse(fs.readFileSync(p.file, 'utf8'));
      const roots = Object.keys(j.roots || {}).filter(k => j.roots[k] && typeof j.roots[k] === 'object' && Array.isArray(j.roots[k].children));
      const bar = j.roots.bookmark_bar; if (!bar) throw new Error('找不到 Chrome 書籤列');
      let maxId = 0; const urls = [];
      const walk = (n, top) => { if (+n.id > maxId) maxId = +n.id; (n.children || []).forEach(c => { if (c.type === 'url') urls.push({ node: c, parent: n, dom: domOf(c.url) }); walk(c, false); }); };
      roots.forEach(k => walk(j.roots[k], true));
      const groups = new Map();
      urls.forEach(u => { if (u.dom) (groups.get(u.dom) || groups.set(u.dom, []).get(u.dom)).push(u); });
      const doms = [...groups.keys()].filter(d => groups.get(d).length >= 2).sort((a, b) => a.localeCompare(b));
      const now = String((Date.now() + 11644473600000) * 1000);
      const domF = new Set();
      const byName = new Map(bar.children.filter(c => c.type === 'folder').map(c => [c.name, c]));
      for (const d of doms) {
        let f = byName.get(d);
        if (!f) { f = { children: [], date_added: now, date_last_used: '0', date_modified: now, guid: require('crypto').randomUUID(), id: String(++maxId), name: d, type: 'folder' }; bar.children.push(f); byName.set(d, f); made++; }
        for (const u of groups.get(d)) {
          if (u.parent === f) continue;
          u.parent.children = u.parent.children.filter(c => c !== u.node); u.parent.date_modified = now;
          f.children.push(u.node); moved++;
        }
        f.date_modified = now; domF.add(f);
      }
      // 空資料夾全部刪掉（沒有要歸類的也照刪；最上層的書籤列、其他書籤不動）
      const rm = chromePrune(j, domF); removed += rm;
      if (!doms.length && !rm) continue;
      delete j.checksum;
      fs.writeFileSync(p.file, JSON.stringify(j, null, 3), 'utf8');
    } else {
      await closeFirefox(p);
      backup([p]);
      const db = await openFirefox(p);
      try {
        const rows = (db.exec('SELECT id, type, parent, position, title, guid FROM moz_bookmarks')[0] || { values: [] }).values.map(v => ({ id: v[0], type: v[1], parent: v[2], pos: v[3], title: v[4], guid: v[5] }));
        const byId = new Map(rows.map(r => [r.id, r]));
        const ROOTS = new Set(['root________', 'menu________', 'toolbar_____', 'unfiled_____', 'mobile______', 'tags________']);
        const tags = rows.find(r => r.guid === 'tags________'), bar = rows.find(r => r.guid === 'toolbar_____');
        if (!bar) throw new Error('找不到 Firefox 書籤工具列');
        const underTags = r => { let x = r, k = 0; while (x && k++ < 60) { if (tags && x.parent === tags.id) return true; x = byId.get(x.parent); } return false; };
        const urlOf = new Map(((db.exec('SELECT b.id, p.url FROM moz_bookmarks b JOIN moz_places p ON p.id = b.fk WHERE b.type = 1')[0]) || { values: [] }).values.map(v => [v[0], v[1]]));
        const groups = new Map();
        rows.filter(r => r.type === 1 && !underTags(r)).sort((a, b) => a.parent - b.parent || a.pos - b.pos).forEach(r => { const d = domOf(urlOf.get(r.id)); if (d) (groups.get(d) || groups.set(d, []).get(d)).push(r); });
        const doms = [...groups.keys()].filter(d => groups.get(d).length >= 2).sort((a, b) => a.localeCompare(b));
        const now = Date.now() * 1000;
        db.run('BEGIN');
        const touched = new Set([bar.id]);
        let barPos = rows.filter(r => r.parent === bar.id).length;
        const existing = new Map(rows.filter(r => r.parent === bar.id && r.type === 2).map(r => [r.title, r]));
        const domFolder = new Set();
        for (const d of doms) {
          let fid = existing.get(d) && existing.get(d).id;
          if (!fid) { db.run('INSERT INTO moz_bookmarks (type, parent, position, title, dateAdded, lastModified, guid, syncStatus, syncChangeCounter) VALUES (2, ?, ?, ?, ?, ?, ?, 1, 1)', [bar.id, barPos++, d, now, now, newGuid()]); fid = db.exec('SELECT last_insert_rowid()')[0].values[0][0]; made++; }
          domFolder.add(fid);
          let i = 0;
          for (const r of groups.get(d)) {
            if (r.parent !== fid) { touched.add(r.parent); moved++; }
            db.run('UPDATE moz_bookmarks SET parent = ?, position = ?, lastModified = ?, syncChangeCounter = syncChangeCounter + 1 WHERE id = ?', [fid, i++, now, r.id]);
          }
          touched.add(fid);
        }
        // 空資料夾全部刪掉（只剩分隔線也算空；沒有要歸類的也照刪；留刪除紀錄給 Firefox 同步）
        const rm = ffPrune(db, domFolder, null, now); removed += rm;
        if (!doms.length && !rm) { db.run('ROLLBACK'); continue; }
        // 重新排位置編號
        for (const par of touched) {
          const kids = (db.exec('SELECT id FROM moz_bookmarks WHERE parent = ? ORDER BY position, id', [par])[0] || { values: [] }).values.map(v => v[0]);
          kids.forEach((id, i) => db.run('UPDATE moz_bookmarks SET position = ? WHERE id = ?', [i, id]));
          db.run('UPDATE moz_bookmarks SET lastModified = ?, syncChangeCounter = syncChangeCounter + 1 WHERE id = ?', [now, par]);
        }
        db.run('COMMIT');
        fs.writeFileSync(p.file, Buffer.from(db.export())); dropWal(p);
      } catch (e) { try { db.run('ROLLBACK'); } catch (er) {} throw e; } finally { try { db.close(); } catch (e) {} }
    }
  }
  return { moved, made, removed };
}

module.exports = { profiles, check, stop, apply, organize, setBackupDir, initKey, hasKey, setKey, clearKey, _ffUrlHash: ffUrlHash, _judge: judge, _probe: probe, _chromePrune: chromePrune, _ffPrune: ffPrune };
