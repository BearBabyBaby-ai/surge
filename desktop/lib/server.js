// 讓手機讀取這台電腦：開啟時才有，每次開啟產生新的配對碼（只放在記憶體）
const http = require('http');
const dgram = require('dgram');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const F = require('./fsops');

const PORT = 8688, DISC = 8689;
let srv = null, udp = null, code = null;

function localIPs() {
  const out = [];
  for (const [n, list] of Object.entries(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}

function send(res, st, type, body) {
  res.writeHead(st, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'X-Surge-Code, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
  res.end(body);
}
const json = (res, o) => send(res, 200, 'application/json; charset=utf-8', JSON.stringify(o));

function readBody(req, max) {
  return new Promise((ok, no) => { const bufs = []; let n = 0; req.on('data', d => { n += d.length; if (n > max) { no(new Error('too large')); req.destroy(); } else bufs.push(d); }); req.on('end', () => ok(Buffer.concat(bufs))); req.on('error', no); });
}

function start(app, shell, nativeImage) {
  if (srv) return info();
  code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  srv = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') return send(res, 204, 'text/plain', '');
    const u = new URL(req.url, 'http://x');
    const c = req.headers['x-surge-code'] || u.searchParams.get('code');
    if (!code || c !== code) return send(res, 401, 'text/plain; charset=utf-8', '配對碼不對');
    const q = k => u.searchParams.get(k);
    try {
      switch (u.pathname) {
        case '/api/info': return json(res, { device: 'pc', name: os.hostname(), root: '', rootLabel: '電腦', sep: path.sep });
        case '/api/list': return json(res, await F.list(app, q('path') || ''));
        case '/api/search': return json(res, await F.search(app, q('path') || '', q('q') || ''));
        case '/api/file': {
          const p = q('path'); const st = fs.statSync(p);
          if (!st.isFile()) return send(res, 404, 'text/plain', 'not found');
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': st.size, 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(path.basename(p)), 'Access-Control-Allow-Origin': '*' });
          fs.createReadStream(p).pipe(res); return;
        }
        case '/api/thumb': {
          const img = await nativeImage.createThumbnailFromPath(q('path'), { width: 320, height: 320 });
          if (img.isEmpty()) return send(res, 404, 'text/plain', '');
          return send(res, 200, 'image/jpeg', img.toJPEG(80));
        }
        case '/api/upload': {
          const dir = q('dir'), name = q('name');
          if (!F.validName(name) || !fs.statSync(dir).isDirectory()) return send(res, 400, 'text/plain; charset=utf-8', '位置不正確');
          const t = F.unique(dir, name);
          await new Promise((ok, no) => { const w = fs.createWriteStream(t); req.pipe(w); w.on('finish', ok); w.on('error', no); req.on('error', no); });
          return json(res, t);
        }
        case '/api/op': {
          const a = JSON.parse((await readBody(req, 4 << 20)).toString('utf8'));
          let r;
          if (a.op === 'mkdir') r = await F.mkdir(a.dir, a.name);
          else if (a.op === 'rename') r = await F.rename(a.path, a.name);
          else if (a.op === 'delete') r = await F.remove(shell, a.paths, true);
          else if (a.op === 'copy') r = await F.copyMove(a.paths, a.dest, false);
          else if (a.op === 'move') r = await F.copyMove(a.paths, a.dest, true);
          else throw new Error('未知的動作');
          return json(res, r);
        }
      }
      send(res, 404, 'text/plain', 'not found');
    } catch (e) { send(res, 500, 'text/plain; charset=utf-8', String(e.message || e)); }
  });
  srv.on('error', () => {});
  srv.listen(PORT, '0.0.0.0');
  udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  udp.on('message', (m, r) => {
    if (!m.toString().startsWith('SURGE-DISCOVER')) return;
    const b = Buffer.from(JSON.stringify({ device: 'pc', name: os.hostname(), port: PORT }));
    udp.send(b, r.port, r.address);
  });
  udp.on('error', () => {});
  udp.bind(DISC);
  return info();
}
function stop() { if (srv) srv.close(); if (udp) try { udp.close(); } catch (e) {} srv = null; udp = null; code = null; return info(); }
function info() { return { on: !!srv, code: code || '', ips: localIPs(), port: PORT, name: os.hostname() }; }

module.exports = { start, stop, info, localIPs };
