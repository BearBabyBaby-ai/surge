// Surge 私密配對站（Cloudflare Worker + Durable Object）
// 只負責：私密碼配對、好友邀請、在線狀態、轉送連線訊號、行動網路擋直連時轉送資料、停用名單。
// 聊天內容與檔案不存在這裡；轉送時只經過、不留存。
import { DurableObject } from 'cloudflare:workers';

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('需要 WebSocket', { status: 426 });
      return env.HUB.get(env.HUB.idFromName('hub')).fetch(req);
    }
    if (u.pathname.startsWith('/admin/')) return env.HUB.get(env.HUB.idFromName('hub')).fetch(req);
    return new Response('Surge 私密配對站', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
};

const CODE_TTL = 10 * 60 * 1000;      // 私密碼 10 分鐘有效
const FAIL_MAX = 5, FAIL_LOCK = 10 * 60 * 1000; // 連錯 5 次鎖 10 分鐘
const now = () => Date.now();
const rnd7 = () => String(1000000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000000));
const rndId = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
async function sha(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users(uid TEXT PRIMARY KEY, dev TEXT UNIQUE, tok TEXT, name TEXT, banned INTEGER DEFAULT 0, reason TEXT, created INTEGER);
      CREATE TABLE IF NOT EXISTS codes(code TEXT PRIMARY KEY, uid TEXT, exp INTEGER);
      CREATE TABLE IF NOT EXISTS friends(a TEXT, b TEXT, PRIMARY KEY(a,b));
      CREATE TABLE IF NOT EXISTS blocks(a TEXT, b TEXT, PRIMARY KEY(a,b));
      CREATE TABLE IF NOT EXISTS reqs(id TEXT PRIMARY KEY, src TEXT, dst TEXT, created INTEGER);
      CREATE TABLE IF NOT EXISTS groups_(gid TEXT PRIMARY KEY, name TEXT, owner TEXT, created INTEGER);
      CREATE TABLE IF NOT EXISTS gm(gid TEXT, uid TEXT, PRIMARY KEY(gid,uid));
      CREATE TABLE IF NOT EXISTS fails(uid TEXT PRIMARY KEY, n INTEGER, until INTEGER);
      CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
    `);
  }
  one(q, ...a) { const r = this.sql.exec(q, ...a).toArray(); return r[0] || null; }
  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }

  async fetch(req) {
    const u = new URL(req.url);
    if (u.pathname.startsWith('/admin/')) return this.admin(req, u);
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ uid: null, hidden: false });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  // 作者解除停用（要在 Cloudflare 設定 ADMIN_KEY 才能用）
  async admin(req, u) {
    const key = this.env.ADMIN_KEY;
    if (!key || req.headers.get('x-admin-key') !== key) return new Response('forbidden', { status: 403 });
    if (u.pathname === '/admin/unban') { const uid = u.searchParams.get('uid'); this.sql.exec('UPDATE users SET banned=0, reason=NULL WHERE uid=?', uid); return Response.json({ ok: true }); }
    if (u.pathname === '/admin/banned') return Response.json(this.all('SELECT uid,name,reason FROM users WHERE banned=1'));
    return new Response('not found', { status: 404 });
  }

  socks(uid) { return this.ctx.getWebSockets().filter(w => { const a = w.deserializeAttachment(); return a && a.uid === uid; }); }
  online(uid) { return this.socks(uid).some(w => !w.deserializeAttachment().hidden); }
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch (e) {} }
  push(uid, o) { this.socks(uid).forEach(w => this.send(w, o)); }
  user(uid) { return this.one('SELECT uid,name,banned,reason FROM users WHERE uid=?', uid); }
  isFriend(a, b) { return !!this.one('SELECT 1 FROM friends WHERE a=? AND b=?', a, b); }
  shareGroup(a, b) { return !!this.one('SELECT 1 FROM gm x JOIN gm y ON x.gid=y.gid WHERE x.uid=? AND y.uid=?', a, b); }
  allowed(a, b) { return a !== b && (this.isFriend(a, b) || this.shareGroup(a, b)); }
  friendsOf(uid) { return this.all('SELECT f.b AS uid, u.name AS name, u.banned AS banned FROM friends f JOIN users u ON u.uid=f.b WHERE f.a=?', uid).map(r => ({ uid: r.uid, name: r.name, online: !r.banned && this.online(r.uid), banned: !!r.banned })); }
  groupsOf(uid) { return this.all('SELECT g.gid,g.name,g.owner FROM gm m JOIN groups_ g ON g.gid=m.gid WHERE m.uid=?', uid).map(g => ({ gid: g.gid, name: g.name, owner: g.owner, members: this.all('SELECT m.uid,u.name FROM gm m JOIN users u ON u.uid=m.uid WHERE m.gid=?', g.gid).map(m => ({ uid: m.uid, name: m.name, online: this.online(m.uid) })) })); }
  peersOf(uid) { const s = new Set(this.all('SELECT b FROM friends WHERE a=?', uid).map(r => r.b)); this.all('SELECT DISTINCT y.uid FROM gm x JOIN gm y ON x.gid=y.gid WHERE x.uid=? AND y.uid<>?', uid, uid).forEach(r => s.add(r.uid)); return [...s]; }
  presence(uid) { const on = this.online(uid); this.peersOf(uid).forEach(p => this.push(p, { t: 'presence', uid, online: on })); }
  // 暱稱改了就通知好友、同群組的人、等他回覆邀請的人
  renamed(uid, name) {
    const to = new Set(this.all('SELECT b FROM friends WHERE a=?', uid).map(r => r.b));
    this.all('SELECT DISTINCT m2.uid FROM gm m1 JOIN gm m2 ON m1.gid=m2.gid WHERE m1.uid=? AND m2.uid<>?', uid, uid).forEach(r => to.add(r.uid));
    this.all('SELECT dst FROM reqs WHERE src=?', uid).forEach(r => to.add(r.dst));
    to.forEach(t => this.push(t, { t: 'rename', uid, name }));
  }
  authorUid() { const r = this.one("SELECT v FROM kv WHERE k='author'"); return r ? r.v : null; }

  async webSocketMessage(ws, raw) {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    const at = ws.deserializeAttachment() || {};
    const reply = o => this.send(ws, Object.assign({ re: m.re }, o));
    try {
      if (m.t === 'hello') return await this.hello(ws, m, reply);
      if (!at.uid) return reply({ t: 'err', msg: '尚未登入' });
      const me = at.uid;
      const u = this.user(me);
      if (!u || u.banned) { reply({ t: 'banned', reason: u && u.reason }); return ws.close(4003, 'banned'); }
      switch (m.t) {
        case 'status': { at.hidden = !m.online; ws.serializeAttachment(at); this.presence(me); return reply({ t: 'ok' }); }
        case 'name': { const n = String(m.name || '').slice(0, 12).trim(); if (n) { this.sql.exec('UPDATE users SET name=? WHERE uid=?', n, me); this.renamed(me, n); } return reply({ t: 'ok' }); }
        case 'code': {
          this.sql.exec('DELETE FROM codes WHERE uid=? OR exp<?', me, now());
          let c; do { c = rnd7(); } while (c === this.env.AUTHOR_CODE || this.one('SELECT 1 FROM codes WHERE code=?', c));
          const exp = now() + CODE_TTL; this.sql.exec('INSERT INTO codes VALUES(?,?,?)', c, me, exp);
          return reply({ t: 'code', code: c, exp });
        }
        case 'add': return await this.add(me, String(m.code || '').trim(), reply);
        case 'respond': {
          const r = this.one('SELECT * FROM reqs WHERE id=? AND dst=?', m.id, me); if (!r) return reply({ t: 'err', msg: '邀請已不存在' });
          this.sql.exec('DELETE FROM reqs WHERE id=?', m.id);
          if (m.act === 'accept') {
            this.sql.exec('INSERT OR IGNORE INTO friends VALUES(?,?)', me, r.src); this.sql.exec('INSERT OR IGNORE INTO friends VALUES(?,?)', r.src, me);
            const a = this.user(r.src), b = this.user(me);
            this.push(r.src, { t: 'friend', friend: { uid: me, name: b.name, online: this.online(me) } });
            return reply({ t: 'friend', friend: { uid: r.src, name: a.name, online: this.online(r.src) } });
          }
          if (m.act === 'block') this.sql.exec('INSERT OR IGNORE INTO blocks VALUES(?,?)', me, r.src);
          return reply({ t: 'ok' });
        }
        case 'unfriend': { this.sql.exec('DELETE FROM friends WHERE (a=? AND b=?) OR (a=? AND b=?)', me, m.uid, m.uid, me); this.push(m.uid, { t: 'unfriend', uid: me }); return reply({ t: 'ok' }); }
        case 'block': { this.sql.exec('INSERT OR IGNORE INTO blocks VALUES(?,?)', me, m.uid); this.sql.exec('DELETE FROM friends WHERE (a=? AND b=?) OR (a=? AND b=?)', me, m.uid, m.uid, me); this.push(m.uid, { t: 'unfriend', uid: me }); return reply({ t: 'ok' }); }
        case 'group': {
          const name = String(m.name || '').slice(0, 30).trim() || '群組';
          const mem = [...new Set((m.members || []).map(String))].filter(x => this.isFriend(me, x));
          if (!mem.length) return reply({ t: 'err', msg: '請選擇好友' });
          const gid = 'g' + rndId(6);
          this.sql.exec('INSERT INTO groups_ VALUES(?,?,?,?)', gid, name, me, now());
          [me, ...mem].forEach(x => this.sql.exec('INSERT OR IGNORE INTO gm VALUES(?,?)', gid, x));
          const g = this.groupsOf(me).find(x => x.gid === gid);
          mem.forEach(x => this.push(x, { t: 'group', group: this.groupsOf(x).find(y => y.gid === gid) }));
          return reply({ t: 'group', group: g });
        }
        case 'leave': { this.sql.exec('DELETE FROM gm WHERE gid=? AND uid=?', m.gid, me); this.all('SELECT uid FROM gm WHERE gid=?', m.gid).forEach(r => this.push(r.uid, { t: 'left', gid: m.gid, uid: me })); return reply({ t: 'ok' }); }
        case 'signal': case 'relay': {
          if (!this.allowed(me, m.to)) return reply({ t: 'err', msg: '不是好友' });
          if (!this.online(m.to)) return reply({ t: 'offline', to: m.to });
          this.push(m.to, { t: m.t, from: me, data: m.data });
          return m.re ? reply({ t: 'ok' }) : undefined;
        }
        case 'report': {
          // 自己送出前偵測到（self）或收到對方的違規內容：停用違規裝置的私密連線功能
          const target = m.self ? me : String(m.uid);
          if (!m.self && !this.allowed(me, target) && !this.one('SELECT 1 FROM reqs WHERE src=? AND dst=?', target, me)) return reply({ t: 'err', msg: '無法回報' });
          const reason = { ad: '廣告', abuse: '辱罵', porn: '色情', stock: '股票', invest: '投資', scam: '詐騙' }[m.kind] || '違規';
          this.sql.exec('UPDATE users SET banned=1, reason=? WHERE uid=?', reason, target);
          this.push(target, { t: 'banned', reason });
          this.socks(target).forEach(w => { try { w.close(4003, 'banned'); } catch (e) {} });
          this.peersOf(target).forEach(p => this.push(p, { t: 'presence', uid: target, online: false, banned: true }));
          return reply({ t: 'ok' });
        }
      }
      reply({ t: 'err', msg: '未知指令' });
    } catch (e) { reply({ t: 'err', msg: '配對站錯誤' }); }
  }

  async hello(ws, m, reply) {
    const dev = await sha('surge-dev:' + String(m.dev || ''));
    if (!m.dev) return reply({ t: 'err', msg: '缺少裝置識別碼' });
    let u = this.one('SELECT * FROM users WHERE dev=?', dev);
    let tok = m.tok;
    if (!u) {
      let uid; do { uid = rnd7(); } while (this.one('SELECT 1 FROM users WHERE uid=?', uid));
      tok = rndId(16);
      this.sql.exec('INSERT INTO users(uid,dev,tok,name,created) VALUES(?,?,?,?,?)', uid, dev, await sha(tok), String(m.name || '').slice(0, 12).trim() || '未取暱稱', now());
      u = this.one('SELECT * FROM users WHERE dev=?', dev);
    } else if (!tok || (await sha(tok)) !== u.tok) {
      tok = rndId(16); this.sql.exec('UPDATE users SET tok=? WHERE uid=?', await sha(tok), u.uid);
    }
    if (u.banned) { reply({ t: 'banned', reason: u.reason }); return ws.close(4003, 'banned'); }
    const nn = String(m.name || '').slice(0, 12).trim();
    if (nn && nn !== u.name) { this.sql.exec('UPDATE users SET name=? WHERE uid=?', nn, u.uid); this.renamed(u.uid, nn); }
    ws.serializeAttachment({ uid: u.uid, hidden: m.online === false });
    const reqs = this.all('SELECT r.id, r.src, u.name FROM reqs r JOIN users u ON u.uid=r.src WHERE r.dst=?', u.uid).map(r => ({ id: r.id, from: { uid: r.src, name: r.name } }));
    reply({ t: 'hello', uid: u.uid, tok, friends: this.friendsOf(u.uid), groups: this.groupsOf(u.uid), reqs, authorCode: this.env.AUTHOR_CODE, isAuthor: this.authorUid() === u.uid });
    this.presence(u.uid);
  }

  async add(me, code, reply) {
    const f = this.one('SELECT * FROM fails WHERE uid=?', me);
    if (f && f.until > now()) return reply({ t: 'err', msg: '輸入錯誤太多次，請 ' + Math.ceil((f.until - now()) / 60000) + ' 分鐘後再試' });
    const fail = msg => {
      const n = (f && f.until <= now() && f.n >= FAIL_MAX ? 0 : (f ? f.n : 0)) + 1;
      this.sql.exec('INSERT OR REPLACE INTO fails VALUES(?,?,?)', me, n, n >= FAIL_MAX ? now() + FAIL_LOCK : 0);
      return reply({ t: 'err', msg: n >= FAIL_MAX ? '輸入錯誤太多次，請 10 分鐘後再試' : msg });
    };
    if (!/^\d{7}$/.test(code)) return fail('私密碼是 7 位數字');
    let dst = null;
    if (code === this.env.AUTHOR_CODE) {
      dst = this.authorUid();
      if (!dst) return reply({ t: 'err', msg: '作者私密碼尚未啟用' });
    } else if (!this.authorUid() && this.env.AUTHOR_CLAIM_HASH && (await sha('surge-author:' + code)) === this.env.AUTHOR_CLAIM_HASH) {
      this.sql.exec("INSERT OR REPLACE INTO kv VALUES('author',?)", me);
      this.sql.exec('DELETE FROM fails WHERE uid=?', me);
      return reply({ t: 'author', code: this.env.AUTHOR_CODE });
    } else {
      const c = this.one('SELECT * FROM codes WHERE code=? AND exp>?', code, now());
      if (!c) return fail('私密碼不存在或已過期');
      dst = c.uid;
      this.sql.exec('DELETE FROM codes WHERE code=?', code); // 用一次就失效
      this.push(dst, { t: 'codeUsed' });
    }
    this.sql.exec('DELETE FROM fails WHERE uid=?', me);
    if (dst === me) return reply({ t: 'err', msg: '這是你自己的私密碼' });
    const du = this.user(dst);
    if (!du || du.banned) return reply({ t: 'err', msg: '對方無法使用私密連線' });
    if (this.isFriend(me, dst)) return reply({ t: 'err', msg: '你們已經是好友' });
    if (this.one('SELECT 1 FROM blocks WHERE a=? AND b=?', dst, me)) return reply({ t: 'sent' }); // 被封鎖：不讓對方知道
    if (!this.one('SELECT 1 FROM reqs WHERE src=? AND dst=?', me, dst)) {
      const id = rndId(8); this.sql.exec('INSERT INTO reqs VALUES(?,?,?,?)', id, me, dst, now());
      this.push(dst, { t: 'req', req: { id, from: { uid: me, name: this.user(me).name } } });
    }
    reply({ t: 'sent' });
  }

  async webSocketClose(ws) { const a = ws.deserializeAttachment(); if (a && a.uid) { const uid = a.uid; ws.serializeAttachment({ uid: null }); this.presence(uid); } }
  async webSocketError(ws) { return this.webSocketClose(ws); }
}
