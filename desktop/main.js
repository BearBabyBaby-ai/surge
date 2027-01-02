// Surge 電腦端主程式
const { app, BrowserWindow, ipcMain, shell, nativeImage, protocol, net: enet, dialog, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { Worker } = require('worker_threads');
const F = require('./lib/fsops');
const S = require('./lib/server');
const A = require('./lib/adb');
const O = require('./lib/optimize');
const G = require('./lib/gdrive');
const U = require('./lib/updater');
const BM = require('./lib/bookmarks');
const AP = require('./lib/apps');
const PV = require('./lib/private');
const GD = require('./lib/guard');
const PR = require('./lib/print');
const WD = require('./lib/word');
// 底層編號：main.js、lib、preload 有改就要加一（舊安裝檔就不會套用新畫面檔，要重下安裝檔）
const NATIVE = (() => { try { return require('./package.json').surgeNative || 1; } catch (e) { return 1; } })();

protocol.registerSchemesAsPrivileged([{ scheme: 'surge', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
let win = null;
const sharedDir = () => app.isPackaged ? path.join(process.resourcesPath, 'www-shared') : path.join(__dirname, 'www-shared');

function mimeOf(f) {
  const e = path.extname(f).toLowerCase();
  return { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon' }[e] || 'application/octet-stream';
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 940, minWidth: 1024, minHeight: 680, title: 'Surge',
    icon: path.join(__dirname, 'build', 'Surge.ico'), backgroundColor: '#dcf0fa', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, autoplayPolicy: 'no-user-gesture-required' }
  });
  win.setMenuBarVisibility(false);
  win.loadURL('surge://app/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.on('closed', () => { win = null; });
}

app.whenReady().then(() => {
  U.init(app, path.join(__dirname, 'renderer'), sharedDir());
  PV.init(app, dialog);
  A.init(process.resourcesPath, __dirname);
  G.init(app, shell, safeStorage, d => { if (win) win.webContents.send('xfer:progress', d); });
  protocol.handle('surge', async req => {
    const u = new URL(req.url);
    if (u.host === 'thumb') {
      try {
        const img = await nativeImage.createThumbnailFromPath(u.searchParams.get('path'), { width: 320, height: 320 });
        if (img.isEmpty()) return new Response('', { status: 404 });
        return new Response(img.toJPEG(82), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=600' } });
      } catch (e) { return new Response('', { status: 404 }); }
    }
    if (u.host === 'lfile') { // 私密：傳送、收到的圖片檢查與顯示
      try { const p = u.searchParams.get('path'); return new Response(fs.readFileSync(p), { headers: { 'Content-Type': mimeOf(p) } }); } catch (e) { return new Response('', { status: 404 }); }
    }
    if (u.host === 'app') {
      let p = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      if (p.split(/[\\/]/).includes('..')) return new Response('not found', { status: 404 });
      const file = U.resolve(p.startsWith('shared/') ? p : 'renderer/' + p);
      try { return new Response(fs.readFileSync(file), { headers: { 'Content-Type': mimeOf(file) } }); } catch (e) { return new Response('not found', { status: 404 }); }
    }
    return new Response('', { status: 404 });
  });
  createWindow();
  // 防護：即時監看下載、桌面、文件與木馬藏匿點，發現確定惡意的檔案自動隔離
  GD.init({ resolve: k => U.resolve(k), dataDir: path.join(app.getPath('userData'), 'guard'), notify: d => { if (win) win.webContents.send('guard:blocked', d); } });
  setTimeout(() => { try { GD.start(); } catch (e) {} }, 5000);
  // 線上更新：開啟後檢查 GitHub 上的新畫面檔，下載驗證好才通知畫面
  setTimeout(async () => { try { const v = await U.check(NATIVE); if (v && win) win.webContents.send('update:ready', { version: v }); } catch (e) {} }, 4000);
  // 新版安裝檔：底層有改時背景下載、核對好才通知畫面（不按立即安裝的話，關掉 Surge 時自動安裝）
  setTimeout(async () => { try { const v = await U.checkInstaller(EDITION); if (v && win) win.webContents.send('installer:ready', { version: v }); } catch (e) {} }, 8000);
});
app.on('window-all-closed', async () => { try { GD.stop(); } catch (e) {} await A.stopMirror(); S.stop(); U.installNow(false); app.quit(); });

const h = (name, fn) => ipcMain.handle(name, async (e, ...a) => fn(...a));

// ---------- 電腦優化 ----------
h('opt:info', () => O.info());
h('opt:cleanScan', () => O.cleanScan());
h('opt:cleanRun', ids => O.cleanRun(ids));
h('opt:startupList', () => O.startupList());
h('opt:startupSet', (it, on) => O.startupSet(it, on));
h('opt:power', (m, w11) => O.powerSet(m, w11));
h('opt:visualGet', () => O.visualGet());
h('opt:visualSet', v => O.visualSet(v));
h('opt:disk', m => O.diskOptimize(m));
h('opt:net', () => O.netInfo());
h('opt:dnsTest', cur => O.dnsTest(cur));
h('opt:dnsSet', (idx, sv) => O.dnsSet(idx, sv));
h('opt:dnsFlush', () => O.dnsFlush());
h('opt:tcp', () => O.tcpTune());
h('opt:p2p', off => O.p2pSet(off));

// ---------- 本機檔案 ----------
h('fs:list', (p) => F.list(app, p));
// 版本：原本版（main）或外出版（outdoor），打包時寫進 package.json 的 surgeEdition
const EDITION = (() => { try { return require('./package.json').surgeEdition || 'main'; } catch (e) { return 'main'; } })();
h('fs:search', (p, q, o) => F.search(app, p, q, EDITION, o));
h('fs:searchStop', () => F.stopSearch());
h('fs:dups', (root) => F.findDups(app, EDITION, p => { if (win) win.webContents.send('dup:progress', p); }, root));
h('fs:dupsStop', () => F.stopDups());
h('fs:app', (kind, root) => F.findApp(app, EDITION, kind, p => { if (win) win.webContents.send('dup:progress', p); }, root));
h('fs:appStop', () => F.stopApp());
h('fs:mkdir', (d, n) => F.mkdir(d, n));
h('fs:rename', (p, n) => F.rename(p, n));
h('fs:delete', (ps) => F.remove(shell, ps, true));
h('fs:destroy', (ps) => F.remove(shell, ps, false));
const xprog = p => { if (win) win.webContents.send('xfer:progress', p); };
h('fs:copy', (ps, d, mode) => F.copyMove(ps, d, false, xprog, mode));
h('fs:move', (ps, d, mode) => F.copyMove(ps, d, true, xprog, mode));
h('fs:conflicts', (ps, d) => F.conflicts(ps, d));
h('fs:open', async (p) => { const r = await shell.openPath(p); if (r) throw new Error(r); return true; });
h('fs:reveal', (p) => { shell.showItemInFolder(p); return true; });
h('fs:root', () => F.root(app));
h('fs:special', () => F.special(app));
h('fs:driveRoots', () => F.driveRoots());
h('fs:pickDir', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
h('sys:info', () => ({ sep: path.sep, platform: process.platform, version: U.version(), edition: EDITION }));
h('update:apply', () => { if (win) win.webContents.reload(); return true; });
h('installer:install', async () => { if (!U.hasPending()) return false; await A.stopMirror(); S.stop(); U.installNow(true); setTimeout(() => app.quit(), 300); return true; });


// ---------- Google 雲端硬碟（使用者自己的帳號） ----------
h('gd:status', () => G.status());
// 登入完（成功或取消）把 Surge 視窗叫回最前面
function bringFront() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show(); win.setAlwaysOnTop(true); win.moveTop(); win.focus(); app.focus({ steal: true });
  setTimeout(() => { if (win) win.setAlwaysOnTop(false); }, 600);
}
h('gd:login', async () => { try { return await G.login(); } finally { bringFront(); } });
h('gd:logout', (who) => G.logout(who));
h('gd:req', (who, method, url, body) => G.req(who, method, url, body));
h('gd:probe', (who, id, size) => G.probe(who, id, size));
// ---------- 書籤檢查 ----------
BM.initKey(path.join(app.getPath('userData'), 'safebrowsing-key.bin'), safeStorage);
// 應用程式移除
AP.init({ trash: p => shell.trashItem(p), backupDir: path.join(app.getPath('userData'), 'app-removal-backups'), selfDir: app.isPackaged ? path.dirname(process.execPath) : '' });
// ---------- 私密 ----------
h('pv:device', async () => ({ id: await PV.deviceId(), name: PV.deviceName(), version: app.getVersion(), dir: PV.saveDirLabel() }));
h('pv:read', (p, off, len) => PV.read(p, off, len));
h('pv:save', (hd, buf, first, name) => PV.save(hd, buf, first, name));
h('pv:close', hd => PV.close(hd));
h('pv:pick', () => PV.pick(win));
// PDF 工具
const pdfStat = p => { let size = 0; try { size = fs.statSync(p).size; } catch (e) {} return { name: path.basename(p), size, path: p }; };
h('pdf:pick', async (kind, multi, title) => { const r = await dialog.showOpenDialog(win, { title, properties: multi ? ['openFile', 'multiSelections'] : ['openFile'], filters: [kind === 'word' ? { name: 'Word', extensions: ['docx', 'doc', 'docm', 'rtf'] } : kind === 'image' ? { name: '圖片', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'] } : { name: 'PDF', extensions: ['pdf'] }] }); return r.canceled ? [] : r.filePaths.map(pdfStat); });
h('pdf:stat', ps => ps.map(pdfStat));
h('pdf:read', p => fs.promises.readFile(p));
h('pdf:save', (dir, sub, name, buf, fresh) => PR.save(dir, sub, name, buf, fresh));
h('word:pdf', p => WD.toPdf(p));
h('print:list', force => PR.list(win, force));
h('print:add', () => shell.openExternal('ms-settings:printers').then(() => null));
h('print:begin', () => PR.begin());
h('print:page', (id, n, buf) => PR.page(id, n, buf));
h('print:go', (id, o) => PR.go(id, o));
h('print:end', id => PR.end(id));
h('pv:open', p => shell.openPath(p));
h('pv:remove', p => PV.remove(p));
h('pv:mail', u => { if (String(u).startsWith('mailto:')) shell.openExternal(u); return true; });
// ---------- 防護 ----------
h('guard:scan', () => GD.scan());
h('guard:act', (ids, mode) => GD.act(ids, mode === 'delete' ? 'delete' : 'quarantine'));
h('guard:ports', () => GD.ports());
h('guard:quarantine', () => GD.quarantine());
h('guard:restore', id => GD.restore(id));
h('guard:purge', id => GD.purge(id));
h('guard:log', () => GD.log());
h('guard:status', () => GD.status());
// 私密來電：視窗縮小時叫回來並閃爍工作列
h('pv:ring', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.flashFrame(true); win.once('focus', () => { if (win) win.flashFrame(false); }); } return true; });
h('pv:active', async on => { if (on) await A.stopMirror(); return true; });
h('app:list', () => AP.list());
h('app:uninstall', (id) => AP.uninstall(id));
h('app:exists', (id) => AP.exists(id));
h('app:scan', (id) => AP.scan(id));
h('app:clean', (items) => AP.clean(items));
h('app:updates', () => AP.updates());
h('app:upgrade', (id) => AP.upgrade(id));
h('app:icon', async (p) => { if (typeof p !== 'string' || !/\.(exe|ico|dll)$/i.test(p) || !fs.existsSync(p)) return ''; try { return (await app.getFileIcon(p, { size: 'normal' })).toDataURL(); } catch (e) { return ''; } });
h('bm:keyStatus', () => BM.hasKey());
h('bm:keySet', (k) => BM.setKey(k));
h('bm:keyClear', () => BM.clearKey());
h('bm:profiles', () => BM.profiles().map(p => ({ id: p.id, browser: p.browser, label: p.label })));
h('bm:check', (ids) => { BM.setBackupDir(path.join(app.getPath('userData'), 'bookmark-backups')); return BM.check(ids, p => { if (win) win.webContents.send('bm:progress', p); }); });
h('bm:stop', () => BM.stop());
h('bm:organize', (ids) => { BM.setBackupDir(path.join(app.getPath('userData'), 'bookmark-backups')); return BM.organize(ids); });
h('bm:apply', (changes) => { BM.setBackupDir(path.join(app.getPath('userData'), 'bookmark-backups')); return BM.apply(changes); });
h('bm:open', (url) => { if (!/^https?:\/\//i.test(url)) throw new Error('只能開啟網址'); shell.openExternal(url); return true; });
h('bm:export', async (text) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: '書籤檢查結果.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, '\ufeff' + text, 'utf8'); return true;
});
h('gd:upload', async (who, p, parentId) => { await G.uploadPath(who, p, parentId); return true; });
h('gd:uploadPhone', async (who, url, code, name, parentId) => {
  const dir = path.join(app.getPath('temp'), 'surge-cloud'); fs.mkdirSync(dir, { recursive: true });
  const t = path.join(dir, Date.now() + '_' + name);
  await new Promise((ok, no) => {
    const u = new URL(url);
    http.get({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, headers: { 'X-Surge-Code': code } }, res => {
      if (res.statusCode !== 200) { res.resume(); return no(new Error(res.statusCode === 401 ? '配對碼不對' : '讀取手機檔案失敗')); }
      const total = +res.headers['content-length'] || 0; let got = 0; const w = fs.createWriteStream(t);
      res.on('data', d => { got += d.length; if (win) win.webContents.send('xfer:progress', { name, got: got / 2, total }); });
      res.pipe(w); w.on('finish', ok); w.on('error', no);
    }).on('error', no);
  });
  try { await G.uploadFile(who, t, parentId, name, true); } finally { fs.rm(t, { force: true }, () => {}); }
  return true;
});
h('gd:download', (who, id, dest, name) => G.download(who, id, dest, name, F.unique));
h('gd:open', (url) => { if (!/^https:\/\/(drive|docs)\.google\.com\//.test(url)) throw new Error('只能開啟 Google 雲端硬碟的連結'); shell.openExternal(url); return true; });

// ---------- 檔案分析 ----------
let worker = null, views = {}, vid = 0;
function newWorker() {
  if (worker) worker.terminate();
  worker = new Worker(path.join(__dirname, 'lib', 'scanworker.js'));
  worker.on('message', m => {
    if (m.type === 'view') { const cb = views[m.id]; delete views[m.id]; if (cb) cb(m.data); return; }
    if (win) win.webContents.send('scan:event', m);
  });
  worker.on('error', e => { if (win) win.webContents.send('scan:event', { type: 'error', message: e.message }); });
}
h('scan:start', (dir) => { newWorker(); worker.postMessage({ type: 'scan', dir }); return true; });
h('scan:stop', () => { if (worker) { worker.terminate(); worker = null; } return true; });
h('scan:view', (p, depth) => new Promise(ok => { if (!worker) return ok(null); const id = ++vid; views[id] = ok; worker.postMessage({ type: 'view', id, path: p, depth }); }));

// ---------- 讓手機讀取這台電腦 ----------
h('srv:start', async () => { const i = S.start(app, shell, nativeImage); reverseAll(); return i; });
h('srv:stop', () => S.stop());
h('srv:info', () => S.info());
async function reverseAll() { try { for (const d of await A.devices()) if (d.state === 'device') await A.reverse(d.serial, 'tcp:8688', 'tcp:8688'); } catch (e) {} }

// ---------- 手機連線（adb） ----------
h('adb:devices', () => A.devices());
h('adb:info', (s) => A.devInfo(s));
h('adb:pair', (hp, code) => A.pair(hp, code));
h('adb:connect', (hp) => A.connect(hp));
h('adb:disconnect', (s) => A.disconnect(s));
h('adb:mdnsPort', (ip) => A.mdnsConnectPort(ip));
h('adb:trimCaches', (s) => A.trimCaches(s));
h('adb:linkFiles', async (s) => { await A.forward(s, 'tcp:18686', 'tcp:8686'); if (S.info().on) await A.reverse(s, 'tcp:8688', 'tcp:8688'); return 'http://127.0.0.1:18686'; });
h('adb:ips', (s) => A.phoneIps(s));
h('adb:tcpip', (s) => A.tcpip(s));
h('adb:grant', (s) => A.grantDebugSwitch(s));
h('adb:surgeOn', (s) => A.surgeOn(s));
h('net:gateways', () => A.gateways());
h('mirror:start', (s) => A.startMirror(s, pkt => { if (win) win.webContents.send('mirror:packet', pkt); }, msg => { if (win) win.webContents.send('mirror:end', msg); }));
h('mirror:stop', () => A.stopMirror());
ipcMain.on('mirror:ctl', (e, c) => A.control(c));

// ---------- 讀取手機檔案（手機上的 Surge 提供） ----------
function req(url, method, code, body) {
  return new Promise((ok, no) => {
    const u = new URL(url);
    const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: method || 'GET', headers: Object.assign({ 'X-Surge-Code': code || '' }, body ? { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) } : {}), timeout: 60000 }, res => {
      const bufs = []; res.on('data', d => bufs.push(d)); res.on('end', () => { const t = Buffer.concat(bufs).toString('utf8'); if (res.statusCode === 401) no(new Error('配對碼不對')); else if (res.statusCode >= 400) no(new Error(t || ('連線錯誤 ' + res.statusCode))); else ok(t); });
    });
    r.on('timeout', () => r.destroy(new Error('連線逾時')));
    r.on('error', e => no(new Error(e.code === 'ECONNREFUSED' ? '手機沒有開啟「讓電腦讀取這支手機」' : e.message)));
    if (body) r.write(body); r.end();
  });
}
h('phone:req', (url, method, code, body) => req(url, method, code, body));
h('phone:download', (url, code, dest, name) => new Promise((ok, no) => {
  const u = new URL(url); const t = F.unique(dest, name);
  const r = http.get({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, headers: { 'X-Surge-Code': code } }, res => {
    if (res.statusCode !== 200) { res.resume(); return no(new Error(res.statusCode === 401 ? '配對碼不對' : '下載失敗 ' + res.statusCode)); }
    const total = +res.headers['content-length'] || 0; let got = 0;
    const w = fs.createWriteStream(t);
    res.on('data', d => { got += d.length; if (win) win.webContents.send('xfer:progress', { name, got, total }); });
    res.pipe(w); w.on('finish', () => ok(t)); w.on('error', no);
  });
  r.on('error', no);
}));
h('phone:upload', (base, code, dir, file) => new Promise((ok, no) => {
  const st = fs.statSync(file); const name = path.basename(file);
  const u = new URL(base + '/api/upload?dir=' + encodeURIComponent(dir) + '&name=' + encodeURIComponent(name));
  const r = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: 'POST', headers: { 'X-Surge-Code': code, 'Content-Type': 'application/octet-stream', 'Content-Length': st.size } }, res => {
    const b = []; res.on('data', d => b.push(d)); res.on('end', () => res.statusCode === 200 ? ok(true) : no(new Error(Buffer.concat(b).toString() || '上傳失敗')));
  });
  r.on('error', no);
  let sent = 0; const rs = fs.createReadStream(file);
  rs.on('data', d => { sent += d.length; if (win) win.webContents.send('xfer:progress', { name, got: sent, total: st.size }); });
  rs.pipe(r);
}));
h('phone:openRemote', async (url, code, name) => {
  const dir = path.join(app.getPath('temp'), 'surge-open'); fs.mkdirSync(dir, { recursive: true });
  const t = await new Promise((ok, no) => {
    const u = new URL(url); const f = path.join(dir, name);
    http.get({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, headers: { 'X-Surge-Code': code } }, res => { if (res.statusCode !== 200) { res.resume(); return no(new Error('開啟失敗')); } const w = fs.createWriteStream(f); res.pipe(w); w.on('finish', () => ok(f)); w.on('error', no); }).on('error', no);
  });
  const r = await shell.openPath(t); if (r) throw new Error(r); return true;
});
h('phone:discover', async () => { const gws = await A.gateways().catch(() => []); return new Promise(ok => {
  const dgram = require('dgram'); const s = dgram.createSocket('udp4'); const out = []; const seen = new Set();
  s.on('message', (m, r) => { try { const o = JSON.parse(m.toString()); if (o.device === 'phone' && !seen.has(r.address)) { seen.add(r.address); o.ip = r.address; out.push(o); } } catch (e) {} });
  s.bind(() => { s.setBroadcast(true); const q = Buffer.from('SURGE-DISCOVER');
    const os = require('os'); const bc = new Set(['255.255.255.255']);
    (gws || []).forEach(g => bc.add(g));
    for (const l of Object.values(os.networkInterfaces())) for (const a of l || []) if (a.family === 'IPv4' && !a.internal) { const ip = a.address.split('.').map(Number), m = a.netmask.split('.').map(Number); bc.add(ip.map((x, i) => (x | (~m[i] & 255))).join('.')); }
    for (const b of bc) s.send(q, 8689, b); });
  setTimeout(() => { try { s.close(); } catch (e) {} ok(out); }, 1600);
}); });
