/* 電腦版：Google 雲端硬碟登入與上傳下載（使用者自己的帳號；登入狀態加密存在這台電腦） */
const https = require('https');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Google Cloud「Surge 電腦版」桌面應用程式用戶端。用戶端密鑰不放程式庫：打包時由 GitHub 的加密 secret（GDRIVE_CLIENT_SECRET）寫進 lib/gdrive-secret.json
const CLIENT_ID = '926290817284-h919r6q0i3fj9528h6re5or9ku5psc0b.apps.googleusercontent.com';
const CLIENT_SECRET = (() => { try { return require('./gdrive-secret.json').secret || ''; } catch (e) { return ''; } })();
const SCOPE = 'https://www.googleapis.com/auth/drive';

let app, shell, safeStorage, onProgress = () => {};
let accts = []; // [{email, refresh, access, exp}]
const find = e => accts.find(a => a.email === e);

function file() { return path.join(app.getPath('userData'), 'gdrive.bin'); }
function save() {
  if (!accts.length) { try { fs.unlinkSync(file()); } catch (e) {} return; }
  const data = JSON.stringify({ accounts: accts.map(a => ({ email: a.email, refresh: a.refresh })) });
  if (!safeStorage.isEncryptionAvailable()) throw new Error('這台電腦無法加密保存登入狀態');
  fs.writeFileSync(file(), safeStorage.encryptString(data));
}
function load() {
  try { const o = JSON.parse(safeStorage.decryptString(fs.readFileSync(file())));
    accts = o.accounts ? o.accounts.map(a => ({ email: a.email, refresh: a.refresh })) : (o.refresh ? [{ email: o.email, refresh: o.refresh }] : []);
  } catch (e) { accts = []; }
}

function request(method, url, headers, body) {
  return new Promise((ok, no) => {
    const u = new URL(url);
    const r = https.request({ hostname: u.hostname, path: u.pathname + u.search, method, headers: headers || {}, timeout: 120000 }, res => {
      const b = []; res.on('data', d => b.push(d)); res.on('end', () => { const buf = Buffer.concat(b); ok({ status: res.statusCode, headers: res.headers, buf, text: buf.toString('utf8') }); });
    });
    r.on('timeout', () => r.destroy(new Error('連線逾時')));
    r.on('error', e => no(new Error(e.code === 'ENOTFOUND' ? '沒有網路，連不到 Google' : e.message)));
    if (body) r.write(body); r.end();
  });
}
function form(o) { return Object.entries(o).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&'); }
function errText(t) { try { const o = JSON.parse(t); return (o.error && (o.error.message || o.error_description || o.error)) || o.error_description || t; } catch (e) { return t; } }

async function token(who) {
  const a = find(who);
  if (!a) throw new Error('請先登入 Google 雲端硬碟');
  if (a.access && Date.now() < a.exp - 60000) return a.access;
  const body = form({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: a.refresh, grant_type: 'refresh_token' });
  const r = await request('POST', 'https://oauth2.googleapis.com/token', { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) }, body);
  if (r.status !== 200) {
    if (/invalid_grant/.test(r.text)) { accts = accts.filter(x => x !== a); save(); throw new Error(a.email + ' 的 Google 登入已失效，請重新登入'); }
    throw new Error('Google 登入失敗：' + errText(r.text));
  }
  const o = JSON.parse(r.text); a.access = o.access_token; a.exp = Date.now() + (o.expires_in || 3600) * 1000;
  return a.access;
}

async function api(who, method, url, body, extraHeaders) {
  const h = Object.assign({ Authorization: 'Bearer ' + await token(who) }, extraHeaders || {});
  if (body != null && !h['Content-Type']) { h['Content-Type'] = 'application/json; charset=utf-8'; }
  if (body != null) h['Content-Length'] = Buffer.byteLength(body);
  let r = await request(method, url, h, body);
  if (r.status === 401) { const a = find(who); if (a) a.access = null; h.Authorization = 'Bearer ' + await token(who); r = await request(method, url, h, body); }
  if (r.status >= 400) throw new Error(errText(r.text) || ('雲端硬碟錯誤 ' + r.status));
  return r;
}

module.exports = {
  init(a, s, ss, prog) { app = a; shell = s; safeStorage = ss; onProgress = prog || onProgress; load(); },
  async status() { return { accounts: accts.map(a => a.email) }; },

  /** 開瀏覽器讓使用者自己登入、自己選帳號（PKCE + 本機回呼） */
  login() {
    if (!CLIENT_SECRET) return Promise.reject(new Error('這個版本缺少 Google 登入設定，請更新電腦版'));
    return new Promise((ok, no) => {
      const verifier = crypto.randomBytes(48).toString('base64url');
      const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
      const state = crypto.randomBytes(16).toString('hex');
      let done = false;
      const srv = http.createServer(async (req, res) => {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname !== '/') { res.writeHead(404); res.end(); return; }
        const page = (msg) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta charset="utf-8"><body style="font-family:sans-serif;background:#e9f7f6;color:#4a3a32;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="background:#fff;border-radius:26px;padding:28px 36px;font-size:18px">' + msg + '</div></body>'); };
        if (u.searchParams.get('state') !== state) { page('登入資訊不符，請回 Surge 重新登入。'); return; }
        const code = u.searchParams.get('code');
        if (!code) { page('已取消登入，可以關掉這個分頁。'); finish(new Error('已取消登入')); return; }
        try {
          const port = srv.address().port;
          const body = form({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: 'http://127.0.0.1:' + port });
          const r = await request('POST', 'https://oauth2.googleapis.com/token', { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) }, body);
          if (r.status !== 200) throw new Error('Google 登入失敗：' + errText(r.text));
          const o = JSON.parse(r.text);
          if (!o.refresh_token) throw new Error('Google 沒有給登入憑證，請再試一次');
          const ab = await request('GET', 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { Authorization: 'Bearer ' + o.access_token });
          if (ab.status !== 200) throw new Error('讀不到這個帳號的雲端硬碟：' + errText(ab.text));
          const email = JSON.parse(ab.text).user.emailAddress;
          accts = accts.filter(x => x.email !== email);
          accts.push({ email, refresh: o.refresh_token, access: o.access_token, exp: Date.now() + (o.expires_in || 3600) * 1000 });
          save();
          page('已登入 ' + email + '，Surge 已經跳回前面，這個分頁可以關掉。');
          finish(null, { email });
        } catch (e) { page('登入失敗：' + e.message); finish(e); }
      });
      const timer = setTimeout(() => finish(new Error('登入逾時，請再試一次')), 5 * 60 * 1000);
      function finish(err, val) { if (done) return; done = true; clearTimeout(timer); setTimeout(() => srv.close(), 500); err ? no(err) : ok(val); }
      srv.listen(0, '127.0.0.1', () => {
        const port = srv.address().port;
        const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + form({
          client_id: CLIENT_ID, redirect_uri: 'http://127.0.0.1:' + port, response_type: 'code', scope: SCOPE,
          code_challenge: challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'consent select_account'
        });
        shell.openExternal(url);
      });
    });
  },

  async logout(who) {
    const a = find(who); if (!a) return true;
    accts = accts.filter(x => x !== a); save();
    const body = form({ token: a.refresh }); try { await request('POST', 'https://oauth2.googleapis.com/revoke', { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) }, body); } catch (e) {}
    return true;
  },

  async req(who, method, url, body) {
    if (!/^https:\/\/www\.googleapis\.com\/drive\/v3\//.test(url)) throw new Error('只允許連到 Google 雲端硬碟');
    const r = await api(who, method, url, body);
    return r.text;
  },

  /** 篩選 TikTok／紅果：讀雲端影片開頭和結尾各 1 MB（影片資訊區通常在其中一端），找字節跳動影片編號 vid:v… 與紅果字樣 */
  async probe(who, id, size) {
    if (!/^[\w-]+$/.test(id)) throw new Error('檔案代號不正確');
    const url = 'https://www.googleapis.com/drive/v3/files/' + id + '?alt=media', n = 1024 * 1024;
    const r1 = await api(who, 'GET', url, null, { Range: 'bytes=0-' + (Math.min(size || n, n) - 1) });
    let b = r1.buf;
    if (size > n && b.indexOf('moov') < 0) { const r2 = await api(who, 'GET', url, null, { Range: 'bytes=' + (size - n) + '-' + (size - 1) }); b = Buffer.concat([b, r2.buf]); }
    const tx = b.toString('latin1');
    return { vid: /vid:v\w{6,}/.test(tx), hg: /hongguo|phoenix\.read/i.test(tx) || /紅果|红果/.test(b.toString('utf8')) };
  },

  /** 上傳一個檔案（續傳式），回傳雲端檔案 */
  async uploadFile(who, local, parentId, name, half) {
    const st = fs.statSync(local); name = name || path.basename(local);
    const meta = JSON.stringify({ name, parents: [parentId] });
    const r = await api(who, 'POST', 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size', meta, { 'X-Upload-Content-Length': String(st.size) });
    const loc = r.headers.location;
    const out = await new Promise((ok, no) => {
      const u = new URL(loc);
      const rq = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: 'PUT', headers: { 'Content-Length': st.size }, timeout: 0 }, res => {
        const b = []; res.on('data', d => b.push(d)); res.on('end', () => { const t = Buffer.concat(b).toString('utf8'); res.statusCode < 300 ? ok(JSON.parse(t)) : no(new Error('上傳失敗：' + errText(t))); });
      });
      rq.on('error', no);
      let sent = 0; const rs = fs.createReadStream(local);
      rs.on('data', d => { sent += d.length; onProgress({ name, got: half ? st.size / 2 + sent / 2 : sent, total: st.size }); });
      rs.on('error', no);
      rs.pipe(rq);
    });
    if (+out.size !== st.size) throw new Error(name + ' 上傳後大小不符');
    return out;
  },

  /** 上傳檔案或整個資料夾（資料夾會在雲端建立同名資料夾） */
  async uploadPath(who, local, parentId, onEach) {
    const st = fs.statSync(local);
    if (!st.isDirectory()) { if (onEach) onEach(path.basename(local)); return this.uploadFile(who, local, parentId); }
    const r = await api(who, 'POST', 'https://www.googleapis.com/drive/v3/files?fields=id', JSON.stringify({ name: path.basename(local), mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }));
    const id = JSON.parse(r.text).id;
    for (const n of fs.readdirSync(local)) await this.uploadPath(who, path.join(local, n), id, onEach);
    return { id };
  },

  async download(who, id, dest, name, unique) {
    const t = unique(dest, name);
    const at = await token(who);
    await new Promise((ok, no) => {
      const get = (url, n) => {
        const u = new URL(url);
        https.get({ hostname: u.hostname, path: u.pathname + u.search, headers: { Authorization: 'Bearer ' + at } }, res => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && n < 5) { res.resume(); return get(res.headers.location, n + 1); }
          if (res.statusCode !== 200) { const b = []; res.on('data', d => b.push(d)); res.on('end', () => no(new Error('下載失敗：' + errText(Buffer.concat(b).toString())))); return; }
          const total = +res.headers['content-length'] || 0; let got = 0;
          const w = fs.createWriteStream(t);
          res.on('data', d => { got += d.length; onProgress({ name, got, total }); });
          res.pipe(w); w.on('finish', ok); w.on('error', no);
        }).on('error', no);
      };
      get('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?alt=media', 0);
    });
    return t;
  }
};
