// 檔案分析：在背景掃描資料夾大小（不卡畫面），掃完保留在記憶體供查詢
const { parentPort } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const { typeOf } = require('./fsops');

let root = null, stop = false;
const CATS = ['image', 'video', 'audio', 'doc', 'apk', 'zip', 'other'];

function scan(dir) {
  stop = false;
  const t0 = Date.now(); let files = 0, bytes = 0, last = 0;
  const cats = {}; CATS.forEach(c => cats[c] = { size: 0, count: 0 });
  function walk(p, name, depth) {
    const node = { n: name, s: 0, d: [], f: [], c: 0 };
    let ents;
    try { ents = fs.readdirSync(p, { withFileTypes: true }); } catch (e) { node.err = 1; return node; }
    for (const e of ents) {
      if (stop) break;
      const full = path.join(p, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (e.name === '$RECYCLE.BIN' || e.name === 'System Volume Information') continue;
        const ch = walk(full, e.name, depth + 1); node.d.push(ch); node.s += ch.s; node.c += ch.c;
      } else if (e.isFile()) {
        let sz = 0, mt = 0; try { const st = fs.statSync(full); sz = st.size; mt = st.mtimeMs; } catch (er) { continue; }
        const t = typeOf(e.name, false);
        node.f.push([e.name, sz, t, mt]); node.s += sz; node.c++;
        files++; bytes += sz; cats[t].size += sz; cats[t].count++;
        const now = Date.now();
        if (now - last > 250) { last = now; parentPort.postMessage({ type: 'progress', files, bytes, path: p }); }
      }
    }
    return node;
  }
  root = walk(dir, dir, 0); root.path = dir;
  parentPort.postMessage({ type: 'done', files, bytes, cats, ms: Date.now() - t0, stopped: stop });
}

function find(p) {
  if (!root) return null;
  if (p === root.path) return root;
  const rel = path.relative(root.path, p); if (rel.startsWith('..')) return null;
  let node = root;
  for (const seg of rel.split(path.sep).filter(Boolean)) { node = node.d.find(x => x.n === seg); if (!node) return null; }
  return node;
}

// 回傳一個資料夾往下 depth 層（給方塊圖畫）
function view(p, depth) {
  const node = find(p); if (!node) return null;
  function pack(n, full, dep) {
    const o = { name: n.n, path: full, size: n.s, count: n.c, dir: true, err: n.err };
    if (dep > 0) {
      o.children = n.d.map(x => pack(x, path.join(full, x.n), dep - 1))
        .concat(n.f.map(f => ({ name: f[0], path: path.join(full, f[0]), size: f[1], type: f[2], mtime: f[3], dir: false })))
        .filter(x => x.size > 0).sort((a, b) => b.size - a.size);
    }
    return o;
  }
  return pack(node, p, depth);
}

// 搜尋：p 資料夾底下（含子資料夾）符合檔名關鍵字與日期的檔案，依修改日期新到舊
function search(p, c) {
  const node = find(p); if (!node) return null;
  const out = [];
  function ok(name, mt) {
    const n = name.toLowerCase();
    for (const w of c.words) if (n.indexOf(w) < 0) return false;
    if (c.from != null && !(mt >= c.from)) return false;
    if (c.to != null && !(mt < c.to)) return false;
    return true;
  }
  (function walk(n, full) {
    for (const f of n.f) if (ok(f[0], f[3])) out.push({ name: f[0], path: path.join(full, f[0]), size: f[1], type: f[2], mtime: f[3], dir: false });
    for (const d of n.d) walk(d, path.join(full, d.n));
  })(node, p);
  return out.sort((a, b) => b.mtime - a.mtime);
}

parentPort.on('message', m => {
  if (m.type === 'scan') { try { scan(m.dir); } catch (e) { parentPort.postMessage({ type: 'error', message: e.message }); } }
  else if (m.type === 'stop') stop = true;
  else if (m.type === 'view') parentPort.postMessage({ type: 'view', id: m.id, data: view(m.path, m.depth || 3) });
  else if (m.type === 'search') parentPort.postMessage({ type: 'view', id: m.id, data: search(m.path, m.crit) });
});
