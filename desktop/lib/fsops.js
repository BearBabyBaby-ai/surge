// 電腦本機檔案的讀取與增減（本機檔案總管、給手機讀取共用）
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');

const EXT = {
  image: 'jpg jpeg png gif webp heic heif bmp tif tiff svg ico dng raw cr2 nef arw',
  video: 'mp4 mkv mov avi 3gp webm m4v wmv flv mpg mpeg ts',
  audio: 'mp3 m4a aac wav flac ogg amr opus wma',
  doc: 'pdf doc docx xls xlsx ppt pptx txt csv rtf odt ods odp md epub html htm json xml',
  apk: 'apk apks xapk exe msi',
  zip: 'zip rar 7z tar gz bz2 xz iso'
};
const MAP = {};
for (const k of Object.keys(EXT)) for (const e of EXT[k].split(' ')) MAP[e] = k;
function typeOf(name, dir) {
  if (dir) return 'folder';
  const i = name.lastIndexOf('.');
  return (i >= 0 && MAP[name.slice(i + 1).toLowerCase()]) || 'other';
}

async function entry(full, name) {
  try {
    const st = await fsp.stat(full);
    const dir = st.isDirectory();
    const o = { name: name || path.basename(full) || full, path: full, dir, size: dir ? 0 : st.size, mtime: st.mtimeMs, type: typeOf(name || full, dir) };
    return o;
  } catch (e) { return null; }
}

const isWin = process.platform === 'win32';
function drives() {
  if (!isWin) return ['/'];
  const out = [];
  for (let c = 65; c <= 90; c++) { const d = String.fromCharCode(c) + ':\\'; try { fs.accessSync(d); out.push(d); } catch (e) {} }
  return out;
}

function special(app) {
  const s = [['桌面', 'desktop'], ['下載', 'downloads'], ['文件', 'documents'], ['圖片', 'pictures'], ['音樂', 'music'], ['影片', 'videos']];
  const out = [];
  for (const [label, k] of s) { try { const p = app.getPath(k); if (fs.existsSync(p)) out.push({ label, path: p }); } catch (e) {} }
  return out;
}

/** 根目錄（''）：常用資料夾 + 各磁碟 */
async function root(app) {
  const out = [];
  for (const s of special(app)) { const e = await entry(s.path, s.label); if (e) { e.quick = true; out.push(e); } }
  for (const d of drives()) {
    const e = { name: isWin ? d.slice(0, 2) : d, path: d, dir: true, size: 0, mtime: 0, type: 'folder', drive: true };
    try { const st = await fsp.statfs(d); e.total = st.blocks * st.bsize; e.free = st.bavail * st.bsize; } catch (er) {}
    out.push(e);
  }
  return out;
}

/** Windows 設成「隱藏＋系統」的項目（例如 Documents and Settings），Windows 檔案總管預設不顯示 */
function hiddenSystem(p) {
  if (!isWin) return Promise.resolve(new Set());
  return new Promise(ok => {
    require('child_process').execFile('cmd.exe', ['/d', '/u', '/c', 'dir', '/a:hs', '/b', p], { windowsHide: true, timeout: 4000, encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      if (!out || !out.length) return ok(new Set());
      ok(new Set(out.toString('utf16le').split(/\r?\n/).map(x => x.trim().toLowerCase()).filter(Boolean)));
    });
  });
}
function friendly(e) {
  if (e && (e.code === 'EPERM' || e.code === 'EACCES')) return new Error('Windows 不允許開啟這個資料夾');
  if (e && e.code === 'ENOENT') return new Error('找不到這個資料夾');
  return e;
}
async function list(app, p, hidden) {
  if (!p) return root(app);
  let names; try { names = await fsp.readdir(p, { withFileTypes: true }); } catch (e) { throw friendly(e); }
  const hs = hidden ? new Set() : await hiddenSystem(p);
  const out = [];
  await Promise.all(names.map(async d => {
    if (!hidden && (hs.has(d.name.toLowerCase()) || d.name.startsWith('.') || d.name === 'desktop.ini' || d.name === 'Thumbs.db' || d.name === '$RECYCLE.BIN' || d.name === 'System Volume Information')) return;
    const e = await entry(path.join(p, d.name), d.name);
    if (e) {
      if (e.dir) { try { e.count = (await fsp.readdir(e.path)).length; } catch (er) { e.count = null; } }
      out.push(e);
    }
  }));
  return out;
}

// 系統用的副檔名：原本版搜尋預設排除
const SYS_EXT = new Set(['dll', 'sys', 'drv', 'ocx', 'cpl', 'mui', 'nls', 'tlb', 'ax', 'efi', 'cat', 'manifest', 'mum', 'pdb', 'etl', 'evtx', 'blf', 'regtrans-ms', 'log', 'tmp', 'temp', 'ini', 'dat', 'cache', 'pf', 'msp', 'lock']);
let searchSeq = 0;
function stopSearch() { searchSeq++; return true; }
/**
 * 檔案總管搜尋（不管目前在哪個資料夾）
 * 原本版：全部磁碟，排除系統用的副檔名
 * 外出版：C 槽使用者的桌面、下載、文件、圖片、影片、音樂 ＋ D 槽
 */
async function search(app, p, q, edition, opt) {
  const skipSys = edition !== 'outdoor' && !(opt && opt.sys); // 原本版預設排除系統副檔名，勾「含系統檔」就不排除
  const k = q.toLowerCase(); const out = []; const seen = new Set();
  const my = ++searchSeq;
  const outdoor = edition === 'outdoor';
  let roots;
  if (outdoor) {
    roots = ['desktop', 'downloads', 'documents', 'pictures', 'videos', 'music'].map(n => { try { return app.getPath(n); } catch (e) { return null; } }).filter(x => x && fs.existsSync(x));
    if (isWin && fs.existsSync('D:\\')) roots.push('D:\\');
  } else roots = drives();
  const list = roots.filter(r => !roots.some(o => o !== r && r.toLowerCase().startsWith(o.toLowerCase().replace(/[\\/]*$/, path.sep)))); // 已在別的範圍裡的不重複搜
  {
    // 加速：同時讀多個資料夾（不用一個等一個），兩個版本都用
    const queue = list.map(r => [r, 0]); let busy = 0;
    await new Promise(done => {
      const pump = () => {
        if (my !== searchSeq) { if (!busy) done(); return; }
        while (busy < 24 && queue.length) {
          const [d, depth] = queue.shift(); busy++;
          fsp.readdir(d, { withFileTypes: true }).then(async names => {
            const hits = [];
            for (const n of names) {
              if (n.isSymbolicLink() || n.name.startsWith('.') || n.name === '$RECYCLE.BIN' || n.name === 'System Volume Information') continue;
              const full = path.join(d, n.name);
              if (n.isDirectory() && depth < 40) queue.push([full, depth + 1]);
              if (n.name.toLowerCase().includes(k) && !seen.has(full.toLowerCase())) {
                if (skipSys && !n.isDirectory()) { const i = n.name.lastIndexOf('.'); if (i > 0 && SYS_EXT.has(n.name.slice(i + 1).toLowerCase())) continue; }
                seen.add(full.toLowerCase()); hits.push(entry(full, n.name));
              }
            }
            for (const e of await Promise.all(hits)) if (e) { e.loc = d; out.push(e); }
          }, () => {}).finally(() => { busy--; if (!busy && !queue.length) done(); else pump(); });
        }
        if (!busy && !queue.length) done();
      };
      pump();
    });
  }
  return out;
}

/**
 * 重複檔案（比法跟手機一樣）：512 KB 以上、大小相同，再比檔案開頭與結尾各 64 KB 的內容（MD5），相同才算重複
 * 範圍：檔案分析目前打開的磁碟或資料夾（含子資料夾）；Windows 系統與程式安裝資料夾不找（刪了會壞）
 */
let dupSeq = 0;
function stopDups() { dupSeq++; return true; }
const DUP_SKIP = new Set(['windows', 'program files', 'program files (x86)', 'programdata', 'appdata', '$recycle.bin', 'system volume information', 'recovery', '$windows.~bt', '$windows.~ws', 'msocache']);
async function quickHash(f, size) {
  const h = require('crypto').createHash('md5');
  const fd = await fsp.open(f, 'r');
  try {
    const b = Buffer.alloc(65536);
    let r = await fd.read(b, 0, 65536, 0); h.update(b.subarray(0, r.bytesRead));
    if (size > 131072) { r = await fd.read(b, 0, 65536, size - 65536); h.update(b.subarray(0, r.bytesRead)); }
  } finally { await fd.close(); }
  return h.digest('hex');
}
async function findDups(app, edition, onProgress, root) {
  const my = ++dupSeq;
  const outdoor = edition === 'outdoor';
  let roots;
  if (outdoor) {
    roots = ['desktop', 'downloads', 'documents', 'pictures', 'videos', 'music'].map(n => { try { return app.getPath(n); } catch (e) { return null; } }).filter(x => x && fs.existsSync(x));
    if (isWin && fs.existsSync('D:\\')) roots.push('D:\\');
  } else roots = drives();
  if (root) roots = [root];
  roots = roots.filter(r => !roots.some(o => o !== r && r.toLowerCase().startsWith(o.toLowerCase().replace(/[\\/]*$/, path.sep))));
  const bySize = new Map(); let files = 0, last = 0;
  const tell = (phase, done, total) => { const n = Date.now(); if (onProgress && (n - last > 250 || done === total)) { last = n; onProgress({ phase, files, done, total }); } };
  const queue = roots.map(r => r); let busy = 0;
  await new Promise(done => {
    const pump = () => {
      if (my !== dupSeq) { if (!busy) done(); return; }
      while (busy < 24 && queue.length) {
        const d = queue.shift(); busy++;
        fsp.readdir(d, { withFileTypes: true }).then(async names => {
          const sts = [];
          for (const n of names) {
            if (n.isSymbolicLink() || n.name.startsWith('.') || DUP_SKIP.has(n.name.toLowerCase())) continue;
            const full = path.join(d, n.name);
            if (n.isDirectory()) queue.push(full);
            else if (n.isFile()) sts.push(fsp.stat(full).then(st => { files++; if (st.size >= 512 * 1024) { let l = bySize.get(st.size); if (!l) bySize.set(st.size, l = []); l.push(full); } }, () => {}));
          }
          await Promise.all(sts); tell('scan');
        }, () => {}).finally(() => { busy--; if (!busy && !queue.length) done(); else pump(); });
      }
      if (!busy && !queue.length) done();
    };
    pump();
  });
  if (my !== dupSeq) return null;
  const cands = [...bySize.entries()].filter(([, l]) => l.length > 1);
  const total = cands.reduce((n, [, l]) => n + l.length, 0); let hashed = 0;
  const groups = [];
  for (const [size, l] of cands) {
    if (my !== dupSeq) return null;
    const byHash = new Map();
    await Promise.all(l.map(async f => { try { const h = await quickHash(f, size); let g = byHash.get(h); if (!g) byHash.set(h, g = []); g.push(f); } catch (e) {} hashed++; tell('hash', hashed, total); }));
    for (const g of byHash.values()) if (g.length > 1) {
      const es = (await Promise.all(g.map(f => entry(f)))).filter(Boolean);
      if (es.length > 1) groups.push(es);
    }
  }
  groups.sort((a, b) => b[0].size * (b.length - 1) - a[0].size * (a.length - 1)); // 可省空間大的在前
  return groups;
}

/**
 * 篩選 TikTok／紅果 的影片：範圍同篩選重複（root 是目前分析的磁碟或資料夾，含子資料夾）
 * TikTok 下載的檔名多半是英數亂碼，所以不看檔名，只看影片內部：
 * TikTok／抖音（字節跳動）給的影片，資訊區（moov 裡的 comment）會帶 vid:v 開頭的影片編號，有就算 TikTok。
 * 紅果：資訊區有 紅果／hongguo 字樣，或檔名、所在資料夾有 紅果／hongguo。kind：'tiktok' 或 'hongguo'
 */
const HG_KW = /紅果|红果|hongguo|phoenix\.read/i;
function tagOf(buf) {
  const tx = buf.toString('latin1');
  return { vid: /vid:v\w{6,}/.test(tx), hg: /hongguo|phoenix\.read/i.test(tx) || /紅果|红果/.test(buf.toString('utf8')) };
}
/** 讀出影片的資訊區（moov 整段，最多 32 MB）；不是 MP4 結構就讀開頭和結尾各 1 MB */
async function videoTag(f, size) {
  const fh = await fsp.open(f, 'r');
  try {
    let off = 0; const hd = Buffer.alloc(16);
    for (let k = 0; k < 64 && off + 8 <= size; k++) {
      const { bytesRead } = await fh.read(hd, 0, 16, off); if (bytesRead < 8) break;
      let len = hd.readUInt32BE(0); const type = hd.toString('latin1', 4, 8);
      if (!/^[a-z0-9 ©]{4}$/i.test(type)) break;
      if (len === 1 && bytesRead >= 16) len = Number(hd.readBigUInt64BE(8)); else if (len === 0) len = size - off;
      if (len < 8) break;
      if (type === 'moov') { const n = Math.min(len, 32 * 1024 * 1024, size - off); const b = Buffer.alloc(n); await fh.read(b, 0, n, off); return tagOf(b); }
      off += len;
    }
    const n = Math.min(size, 1024 * 1024), head = Buffer.alloc(n); await fh.read(head, 0, n, 0);
    let b = head; if (size > n) { const tail = Buffer.alloc(n); await fh.read(tail, 0, n, size - n); b = Buffer.concat([head, tail]); }
    return tagOf(b);
  } finally { await fh.close(); }
}
let appSeq = 0;
function stopApp() { appSeq++; return true; }
async function findApp(app, edition, kind, onProgress, root) {
  const my = ++appSeq;
  let roots;
  if (root) roots = [root];
  else if (edition === 'outdoor') {
    roots = ['desktop', 'downloads', 'documents', 'pictures', 'videos', 'music'].map(n => { try { return app.getPath(n); } catch (e) { return null; } }).filter(x => x && fs.existsSync(x));
    if (isWin && fs.existsSync('D:\\')) roots.push('D:\\');
  } else roots = drives();
  const out = []; let files = 0, videos = 0, last = 0;
  const tell = () => { const t = Date.now(); if (onProgress && t - last > 250) { last = t; onProgress({ phase: 'app', kind, files, videos, found: out.length }); } };
  const check = async (full, name) => {
    let st; try { st = await fsp.stat(full); } catch (e) { return; }
    files++;
    if (typeOf(name, false) !== 'video' || !st.size) return;
    videos++;
    let hg = HG_KW.test(full), tt = false;
    if (!hg) { try { const t = await videoTag(full, st.size); hg = t.hg; tt = !hg && t.vid; } catch (e) {} }
    if ((kind === 'hongguo' && hg) || (kind === 'tiktok' && tt)) { const e = await entry(full); if (e) out.push(e); }
  };
  const queue = roots.slice(); let busy = 0;
  await new Promise(done => {
    const pump = () => {
      if (my !== appSeq) { if (!busy) done(); return; }
      while (busy < 24 && queue.length) {
        const d = queue.shift(); busy++;
        fsp.readdir(d, { withFileTypes: true }).then(async names => {
          const jobs = [];
          for (const n of names) {
            if (n.isSymbolicLink() || n.name.startsWith('.') || DUP_SKIP.has(n.name.toLowerCase())) continue;
            const full = path.join(d, n.name);
            if (n.isDirectory()) queue.push(full);
            else if (n.isFile()) jobs.push(check(full, n.name));
          }
          await Promise.all(jobs); tell();
        }, () => {}).finally(() => { busy--; if (!busy && !queue.length) done(); else pump(); });
      }
      if (!busy && !queue.length) done();
    };
    pump();
  });
  if (my !== appSeq) return null;
  return out.sort((a, b) => b.size - a.size);
}

function validName(n) { return n && n.trim() && !/[\\/:*?"<>|]/.test(n) && n !== '.' && n !== '..'; }
function unique(dir, name) {
  let f = path.join(dir, name); if (!fs.existsSync(f)) return f;
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  for (let i = 1; ; i++) { f = path.join(dir, base + ' (' + i + ')' + ext); if (!fs.existsSync(f)) return f; }
}
async function mkdir(dir, name) { if (!validName(name)) throw new Error('名稱不正確'); const f = unique(dir, name.trim()); await fsp.mkdir(f); return f; }
async function rename(p, name) {
  if (!validName(name)) throw new Error('名稱不正確');
  const t = path.join(path.dirname(p), name.trim());
  if (fs.existsSync(t) && t.toLowerCase() !== p.toLowerCase()) throw new Error('已經有同名的檔案');
  await fsp.rename(p, t); return t;
}
async function remove(shell, paths, toTrash) {
  for (const p of paths) {
    if (toTrash) { try { await shell.trashItem(p); continue; } catch (e) { /* 改用直接刪除 */ } }
    await fsp.rm(p, { recursive: true, force: true });
  }
  return true;
}
/** 目的地已有的同名項目（搬移、複製前先問使用者）；same＝檔案大小與開頭結尾內容都一樣 */
async function conflicts(paths, dest) {
  const out = [];
  for (const p of paths) {
    const t = path.join(dest, path.basename(p));
    if (path.resolve(t).toLowerCase() === path.resolve(p).toLowerCase()) continue;
    let ts; try { ts = await fsp.stat(t); } catch (e) { continue; }
    let ss; try { ss = await fsp.stat(p); } catch (e) { continue; }
    let same = false;
    if (ss.isFile() && ts.isFile() && ss.size === ts.size) { try { same = (await quickHash(p, ss.size)) === (await quickHash(t, ts.size)); } catch (e) {} }
    out.push({ name: path.basename(p), dir: ts.isDirectory(), same });
  }
  return out;
}
/**
 * 複製／搬移：顯示整批進度（傳輸速度與剩餘時間由畫面計算）
 * mode：遇到同名時 'replace' 取代（資料夾是合併）、'skip' 略過、'keep' 兩個都保留（新的自動改名）
 */
async function copyMove(paths, dest, move, onProgress, mode) {
  mode = mode || 'keep';
  const jobs = [];
  for (const p of paths) {
    const destAbs = path.resolve(dest), srcAbs = path.resolve(p);
    if (destAbs === srcAbs || destAbs.startsWith(srcAbs + path.sep)) throw new Error('不能放進自己裡面');
    let t = path.join(dest, path.basename(p));
    if (path.resolve(t).toLowerCase() === srcAbs.toLowerCase()) continue; // 搬到原本的位置，不用動
    const exists = fs.existsSync(t);
    if (exists && mode === 'skip') continue;
    if (exists && mode === 'keep') t = unique(dest, path.basename(p));
    if (move) {
      let ok = false;
      if (!fs.existsSync(t)) { try { await fsp.rename(p, t); ok = true; } catch (e) { if (e.code !== 'EXDEV') throw e; } }
      else if (mode === 'replace') { // 取代：檔案直接蓋過；資料夾合併
        const st = await fsp.lstat(p), tt = await fsp.lstat(t);
        if (!st.isDirectory() && !tt.isDirectory()) { try { await fsp.rename(p, t); ok = true; } catch (e) { if (e.code !== 'EXDEV' && e.code !== 'EPERM') throw e; } }
      }
      if (ok) continue;
    }
    jobs.push([p, t]);
  }
  if (!jobs.length) return true;
  // 先算總大小
  async function sizeOf(p) { let st; try { st = await fsp.lstat(p); } catch (e) { return 0; } if (st.isDirectory()) { let n = 0; for (const c of await fsp.readdir(p)) n += await sizeOf(path.join(p, c)); return n; } return st.isFile() ? st.size : 0; }
  let total = 0; for (const [p] of jobs) total += await sizeOf(p);
  let done = 0, lastT = 0, curName = '';
  const tell = force => { const now = Date.now(); if (onProgress && (force || now - lastT > 200)) { lastT = now; onProgress({ name: curName, got: done, total, overall: true }); } };
  async function cp(src, dst) {
    const st = await fsp.lstat(src);
    if (st.isDirectory()) {
      try { const dt = await fsp.lstat(dst); if (!dt.isDirectory()) await fsp.rm(dst, { force: true }); } catch (e) {}
      await fsp.mkdir(dst, { recursive: true });
      for (const c of await fsp.readdir(src)) await cp(path.join(src, c), path.join(dst, c));
      try { await fsp.utimes(dst, st.atime, st.mtime); } catch (e) {}
    } else if (st.isSymbolicLink()) {
      try { await fsp.symlink(await fsp.readlink(src), dst); } catch (e) {}
    } else if (st.isFile()) {
      curName = path.basename(src);
      await new Promise((ok, no) => {
        const rs = fs.createReadStream(src, { highWaterMark: 1024 * 1024 }), ws = fs.createWriteStream(dst, { flags: mode === 'replace' ? 'w' : 'wx' });
        rs.on('data', d => { done += d.length; tell(); });
        rs.on('error', no); ws.on('error', no); ws.on('finish', ok); rs.pipe(ws);
      });
      try { await fsp.utimes(dst, st.atime, st.mtime); } catch (e) {}
    }
  }
  tell(true);
  for (const [p, t] of jobs) {
    await cp(p, t);
    if (move) await fsp.rm(p, { recursive: true, force: true });
  }
  tell(true);
  return true;
}

/** Google 雲端硬碟電腦版的同步資料夾（找得到才能上傳雲端） */
function driveRoots() {
  const out = [];
  const names = ['My Drive', '我的雲端硬碟'];
  const cands = [];
  if (isWin) for (const d of drives()) for (const n of names) cands.push(path.join(d, n));
  for (const n of ['Google Drive', 'My Drive', '我的雲端硬碟']) cands.push(path.join(os.homedir(), n));
  for (const n of names) cands.push(path.join(os.homedir(), 'Google Drive', n));
  for (const c of cands) { try { if (fs.statSync(c).isDirectory() && !out.includes(c)) out.push(c); } catch (e) {} }
  return out;
}

module.exports = { findApp, stopApp, conflicts, findDups, stopDups, stopSearch, driveRoots, typeOf, entry, list, search, mkdir, rename, remove, copyMove, unique, validName, drives, special, root, isWin, sep: path.sep };
