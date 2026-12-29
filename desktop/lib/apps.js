// 應用程式移除：列出已安裝程式（一般程式＋市集 App）→ 執行它自己的解除安裝 → 找殘留（資料夾、捷徑、登錄、排程）→ 清除
// 清除時檔案與資料夾丟資源回收筒，登錄先匯出備份；需要系統管理員的項目會跳 Windows 權限確認
const { execFile } = require('child_process');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const O = require('./optimize');

const isWin = process.platform === 'win32';
const PS = O.PS || (isWin ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'pwsh');
const env = k => process.env[k] || '';
const SEP = path.sep;
const trimSep = s => String(s || '').replace(/[\\/]+$/, '');
let trash = null, backupRoot = '', selfDir = '';
let LAST = [];
const KEEP = new Map(); // 移除流程中的程式資料（清單重新整理後還找得到）
const pick = id => { const a = LAST.find(x => x.id === id) || KEEP.get(id); if (a) KEEP.set(id, a); return a; };

function init(o) { trash = o.trash; backupRoot = o.backupDir; selfDir = o.selfDir || ''; }

const q = s => "'" + String(s == null ? '' : s).replace(/'/g, "''") + "'";
const lc = s => String(s || '').toLowerCase();
const norm = s => lc(s).replace(/[\s._\-()（）\[\]{}'",:;!+&@®™©]/g, '');

// ---------- 列出 ----------
async function list() {
  if (!isWin) return [];
  const j = await O.psJson(`
$keys=@('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall')
$a=@()
foreach($k in $keys){ Get-ChildItem $k | ForEach-Object { $p=Get-ItemProperty $_.PSPath
  if($p.DisplayName -and $p.SystemComponent -ne 1 -and -not $p.ParentKeyName -and "$($p.ReleaseType)" -notmatch 'Update|Hotfix' -and ($p.UninstallString -or $p.QuietUninstallString)){
    $a+=[pscustomobject]@{t='w';key=$_.Name;name="$($p.DisplayName)";ver="$($p.DisplayVersion)";pub="$($p.Publisher)";loc="$($p.InstallLocation)";un="$($p.UninstallString)";icon="$($p.DisplayIcon)";size=[double]("0"+$p.EstimatedSize);date="$($p.InstallDate)";msi=[int]("0"+$p.WindowsInstaller)} } } }
Get-AppxPackage | Where-Object { -not $_.IsFramework -and -not $_.IsResourcePackage -and -not $_.NonRemovable -and ("$($_.SignatureKind)" -eq 'Store' -or "$($_.SignatureKind)" -eq 'Developer') } | ForEach-Object {
  $n=$null;$pb=$null;try{$m=Get-AppxPackageManifest $_;$n="$($m.Package.Properties.DisplayName)";$pb="$($m.Package.Properties.PublisherDisplayName)"}catch{}
  if(-not $n -or $n -like 'ms-resource:*'){$n=$_.Name}
  $d='';try{$d=(Get-Item -LiteralPath $_.InstallLocation).CreationTime.ToString('yyyyMMdd')}catch{}
  $a+=[pscustomobject]@{t='s';key=$_.PackageFullName;fam=$_.PackageFamilyName;name=$n;ver="$($_.Version)";pub="$pb";loc="$($_.InstallLocation)";un='';icon='';size=0;date=$d;msi=0} }
$a`, 120000);
  const arr = j == null ? [] : Array.isArray(j) ? j : [j];
  const seen = new Set(), out = [];
  const self = lc(selfDir).replace(/[\\/]+$/, '');
  for (const x of arr) {
    const loc = String(x.loc || '').replace(/^"|"$/g, '').replace(/[\\/]+$/, '');
    if (self && loc && lc(loc) === self) continue; // Surge 自己不列
    const id = x.t + ':' + x.key;
    const dk = x.t + '|' + lc(x.name) + '|' + lc(x.ver);
    if (seen.has(dk)) continue; seen.add(dk);
    out.push({ id, type: x.t === 's' ? 'store' : 'win', key: x.key, fam: x.fam || '', name: String(x.name || '').trim(), ver: x.ver || '', pub: String(x.pub || '').trim(), loc, un: x.un || '', icon: iconPath(x.icon) || exeOf(x.un).exe || '', size: (+x.size || 0) * 1024, date: fmtDate(x.date), msi: !!x.msi });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  LAST = out;
  return out;
}
function fmtDate(d) { d = String(d || ''); const m = d.match(/^(\d{4})(\d{2})(\d{2})/); return m ? m[1] + '/' + m[2] + '/' + m[3] : ''; }
function iconPath(s) { s = String(s || '').trim(); if (!s) return ''; s = s.replace(/^"([^"]*)".*$/, '$1').replace(/,\s*-?\d+$/, '').replace(/^"|"$/g, ''); return /\.(exe|ico|dll)$/i.test(s) ? s : ''; }
const expand = s => String(s || '').replace(/%([^%]+)%/g, (m, k) => process.env[k] != null ? process.env[k] : m);

// 把解除安裝指令拆成程式＋參數
function exeOf(cmd) {
  cmd = expand(String(cmd || '').trim());
  if (!cmd) return { exe: '', args: '' };
  if (cmd[0] === '"') { const i = cmd.indexOf('"', 1); if (i > 0) return { exe: cmd.slice(1, i), args: cmd.slice(i + 1).trim() }; }
  const m = cmd.match(/^(.*?\.exe)(\s+.*)?$/i);
  if (m) return { exe: m[1], args: (m[2] || '').trim() };
  const sp = cmd.indexOf(' ');
  return sp < 0 ? { exe: cmd, args: '' } : { exe: cmd.slice(0, sp), args: cmd.slice(sp + 1).trim() };
}
function uninstallCmd(a) {
  let { exe, args } = exeOf(a.un);
  if (/msiexec(\.exe)?$/i.test(exe)) { exe = path.join(env('SystemRoot') || 'C:\\Windows', 'System32', 'msiexec.exe'); args = args.replace(/\/I\s*(\{[0-9A-F-]+\})/i, '/X$1'); }
  else if (!exe && a.msi) { const g = (a.key.match(/\{[0-9A-F-]{36}\}/i) || [])[0]; if (g) { exe = path.join(env('SystemRoot') || 'C:\\Windows', 'System32', 'msiexec.exe'); args = '/X' + g; } }
  return { exe, args };
}

// ---------- 執行解除安裝 ----------
function runPs(script, extraEnv, timeout) {
  return new Promise((res) => {
    const full = '[Console]::OutputEncoding=[Text.Encoding]::UTF8;$ProgressPreference="SilentlyContinue";' + script;
    const enc = Buffer.from(full, 'utf16le').toString('base64');
    execFile(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024, env: Object.assign({}, process.env, extraEnv || {}) },
      (err, out, eo) => res({ err, out: String(out || '').trim(), errOut: String(eo || '').trim() }));
  });
}
function startWait(exe, args) {
  return runPs('try{$x=@{FilePath=$env:SURGE_EXE;PassThru=$true};if($env:SURGE_ARGS){$x.ArgumentList=$env:SURGE_ARGS};$p=Start-Process @x -ErrorAction Stop;$p.WaitForExit();"ok"}catch{"ERR:"+$_.Exception.Message}',
    { SURGE_EXE: exe, SURGE_ARGS: args }, 60 * 60000);
}
async function uninstall(id) {
  const a = pick(id);
  if (!a) throw new Error('找不到這個程式，請重新整理清單');
  if (a.type === 'store') {
    const r = await runPs('try{Remove-AppxPackage -Package $env:SURGE_PKG -ErrorAction Stop;"ok"}catch{"ERR:"+$_.Exception.Message}', { SURGE_PKG: a.key }, 10 * 60000);
    if (!r.out.endsWith('ok')) throw new Error('市集 App 移除失敗：' + (r.out.replace(/^ERR:/, '') || r.errOut || '原因不明'));
    return { ran: true };
  }
  const { exe, args } = uninstallCmd(a);
  if (!exe || (path.isAbsolute(exe) && !fs.existsSync(exe))) return { ran: false, missing: true };
  // Start-Process 會依程式需要跳出 Windows 權限確認；等它自己的視窗關掉
  const r = await startWait(exe, args);
  if (r.out.endsWith('ok')) return { ran: true };
  const msg = r.out.replace(/^ERR:/, '') || r.errOut;
  if (/cancel|取消/i.test(msg)) return { ran: false, cancelled: true };
  throw new Error('解除安裝程式沒辦法執行：' + (msg || '原因不明'));
}
// 解除安裝項目還在不在（有些解除安裝程式會另外開視窗，主程式先結束）
async function exists(id) {
  const a = pick(id);
  if (!a || !isWin) return false;
  const r = a.type === 'store'
    ? await runPs('if(Get-AppxPackage | Where-Object {$_.PackageFullName -eq $env:SURGE_PKG}){"1"}else{"0"}', { SURGE_PKG: a.key }, 60000)
    : await runPs('if(Test-Path -LiteralPath ("Registry::"+$env:SURGE_KEY)){"1"}else{"0"}', { SURGE_KEY: a.key }, 30000);
  return r.out.endsWith('1');
}

// ---------- 找殘留 ----------
const GENERIC = new Set(['microsoft', 'windows', 'classes', 'policies', 'wow6432node', 'clients', 'registeredapplications', 'intel', 'nvidia', 'amd', 'google', 'apple', 'adobe', 'common', 'commonfiles', 'programs', 'temp', 'packages', 'startmenu', 'desktop', 'users', 'public', 'default', 'system', 'system32', 'appdata', 'local', 'roaming', 'locallow', 'programdata', 'programfiles', 'programfilesx86', 'installer', 'setup', 'update', 'updater', 'app', 'apps', 'data', 'cache', 'config', 'tools', 'bin', 'lib', 'software']);
function baseName(n) {
  let s = String(n || '');
  s = s.replace(/\((x64|x86|64[- ]?bit|32[- ]?bit|remove only|[^)]*\b(x64|x86|zh-tw|en-us)\b[^)]*)\)/ig, ' ');
  s = s.replace(/\b(x64|x86|64[- ]?bit|32[- ]?bit)\b/ig, ' ');
  s = s.replace(/\s+v?\d+(\.\d+)+.*$/i, ' ').replace(/\s+\d{4}$/, ' ');
  return s.replace(/\s+/g, ' ').replace(/[\s\-–]+$/, '').trim();
}
function nameKeys(a) {
  const keys = new Set();
  const b = baseName(a.name);
  const add = s => { const k = norm(s); if (k.length >= 3 && !GENERIC.has(k)) keys.add(k); };
  add(b); add(a.name);
  const pubFirst = lc(String(a.pub || '').split(/[\s,.]/)[0]);
  if (pubFirst && lc(b).startsWith(pubFirst + ' ')) add(b.slice(pubFirst.length + 1));
  if (a.loc) add(path.basename(a.loc));
  return keys;
}
function pubKeys(a) {
  const ks = new Set();
  const p = String(a.pub || '').replace(/,?\s*(inc|llc|ltd|limited|corp|corporation|co|gmbh|s\.?a\.?|株式会社|有限公司|股份有限公司)\.?$/i, '').trim();
  [p, String(a.pub || '').split(/[\s,]/)[0]].forEach(s => { const k = norm(s); if (k.length >= 3 && !GENERIC.has(k)) ks.add(k); });
  return ks;
}
const roots = () => {
  const L = env('LOCALAPPDATA'), R = env('APPDATA'), H = os.homedir();
  return [env('ProgramFiles'), env('ProgramFiles(x86)'), env('ProgramW6432'), env('ProgramData'), R, L, L && path.join(L, 'Programs'), H && path.join(H, 'AppData', 'LocalLow'), env('CommonProgramFiles'), env('CommonProgramFiles(x86)')]
    .filter(Boolean).map(p => p.replace(/[\\/]+$/, '')).filter((p, i, s) => s.findIndex(x => lc(x) === lc(p)) === i);
};
const startDirs = () => [path.join(env('ProgramData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs'), path.join(env('APPDATA'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')].filter(p => env('ProgramData') || env('APPDATA'));
const deskDirs = () => [path.join(os.homedir(), 'Desktop'), path.join(os.homedir(), 'OneDrive', 'Desktop'), env('PUBLIC') && path.join(env('PUBLIC'), 'Desktop')].filter(Boolean);

// 不可刪的位置：系統資料夾、根目錄本身、使用者資料夾、Surge 自己、其他還裝著的程式所在
function protectedPaths(a) {
  const p = new Set([env('SystemRoot'), env('windir'), os.homedir(), env('PUBLIC'), env('USERPROFILE'), selfDir, ...roots(), ...startDirs(), ...deskDirs(), path.join(os.homedir(), 'Documents'), path.join(os.homedir(), 'Downloads')].filter(Boolean).map(x => lc(x).replace(/[\\/]+$/, '')));
  return p;
}
function otherLocs(a) { return LAST.filter(x => x.id !== a.id && x.loc).map(x => lc(x.loc).replace(/[\\/]+$/, '')); }
function safeDir(d, a) {
  const l = lc(d).replace(/[\\/]+$/, '');
  if (!l || l.length < 6) return false;
  const prot = protectedPaths(a);
  if (prot.has(l)) return false;
  for (const x of prot) if (x && (x + SEP).startsWith(l + SEP)) return false; // 不能是保護位置的上層
  if (selfDir && (lc(selfDir) + SEP).startsWith(l + SEP)) return false;
  if (l.startsWith(lc(env('SystemRoot') || 'c:\\windows') + SEP)) return false;
  for (const o of otherLocs(a)) if ((o + SEP).startsWith(l + SEP)) return false; // 其他程式還在裡面
  const under = roots().some(r => l.startsWith(lc(r) + SEP));
  return under;
}
async function isDir(p) { try { return (await fsp.stat(p)).isDirectory(); } catch (e) { return false; } }
async function readDirs(p) { try { return (await fsp.readdir(p, { withFileTypes: true })); } catch (e) { return []; } }

async function scan(id) {
  const a = pick(id);
  if (!a) throw new Error('找不到這個程式，請重新整理清單');
  const keys = nameKeys(a), pubs = pubKeys(a);
  const out = [], seen = new Set();
  const push = (it) => { const k = it.kind + '|' + lc(it.path); if (seen.has(k)) return; seen.add(k); it.app = a.id; out.push(it); };
  const deadline = Date.now() + 20000;

  // 1. 資料夾
  const dirs = [];
  if (a.type === 'store' && a.fam) { const p = path.join(env('LOCALAPPDATA'), 'Packages', a.fam); if (await isDir(p)) dirs.push(p); }
  if (a.loc && await isDir(a.loc) && safeDir(a.loc, a)) dirs.push(a.loc);
  if (a.type === 'win') {
    for (const f of [a.icon, exeOf(a.un).exe]) {
      if (!f || !path.isAbsolute(f)) continue;
      const d = path.dirname(f);
      if (/msiexec|system32|syswow64/i.test(f) || /\\installer(\\|$)/i.test(d)) continue;
      if (await isDir(d) && safeDir(d, a)) dirs.push(d);
    }
    for (const r of roots()) {
      for (const e of await readDirs(r)) {
        if (!e.isDirectory()) continue;
        const n = norm(e.name), p = path.join(r, e.name);
        if (keys.has(n)) { if (safeDir(p, a)) dirs.push(p); continue; }
        if (pubs.has(n)) { // 發行者資料夾：只取裡面同名的
          const kids = await readDirs(p);
          for (const k of kids) if (k.isDirectory() && keys.has(norm(k.name))) { const kp = path.join(p, k.name); if (safeDir(kp, a)) dirs.push(kp); }
        }
      }
    }
  }
  // 去掉被包在其他殘留資料夾裡的
  const ds = [...new Set(dirs.map(d => d.replace(/[\\/]+$/, '')))].sort((x, y) => x.length - y.length).filter((d, i, s) => !s.slice(0, i).some(p => lc(d).startsWith(lc(p) + SEP)));
  for (const d of ds) { const s = await O.dirSize(d, deadline); push({ kind: 'dir', path: d, size: s.size, count: s.count, admin: needAdmin(d) }); }

  // 2. 捷徑（開始功能表、桌面）
  const lnks = [];
  for (const sd of startDirs()) {
    for (const e of await readDirs(sd)) {
      const p = path.join(sd, e.name);
      if (e.isDirectory()) {
        if (keys.has(norm(e.name))) { push({ kind: 'dir', path: p, size: 0, admin: needAdmin(p), menu: true }); continue; }
        for (const k of await readDirs(p)) if (/\.lnk$/i.test(k.name)) lnks.push(path.join(p, k.name));
      } else if (/\.lnk$/i.test(e.name)) lnks.push(p);
    }
  }
  for (const dd of deskDirs()) for (const e of await readDirs(dd)) if (/\.lnk$/i.test(e.name)) lnks.push(path.join(dd, e.name));
  if (lnks.length && isWin) {
    const tg = await O.psJson('$s=New-Object -ComObject WScript.Shell;$a=@();foreach($f in ' + '@(' + lnks.map(q).join(',') + ')){try{$a+=[pscustomobject]@{f=$f;t=$s.CreateShortcut($f).TargetPath}}catch{}};$a', 60000).catch(() => null);
    const arr = tg == null ? [] : Array.isArray(tg) ? tg : [tg];
    const gone = ds.map(d => lc(d) + SEP).concat(a.loc ? [lc(a.loc).replace(/[\\/]+$/, '') + SEP] : []);
    for (const x of arr) {
      const t = String(x.t || ''), nm = norm(path.basename(x.f, '.lnk'));
      if (!t) continue;
      const inGone = gone.some(g => lc(t).startsWith(g));
      const missing = !fs.existsSync(t);
      if ((inGone && (missing || ds.length)) || (missing && keys.has(nm))) push({ kind: 'lnk', path: x.f, target: t, admin: needAdmin(x.f) });
    }
  }

  // 3. 登錄
  if (a.type === 'win' && isWin) {
    const cand = new Set();
    const hives = ['HKEY_CURRENT_USER\\Software', 'HKEY_LOCAL_MACHINE\\SOFTWARE', 'HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node'];
    const names = new Set([baseName(a.name), a.name]);
    const pubFirst = String(a.pub || '').split(/[\s,.]/)[0];
    const b = baseName(a.name); if (pubFirst && lc(b).startsWith(lc(pubFirst) + ' ')) names.add(b.slice(pubFirst.length + 1));
    if (a.loc) names.add(path.basename(a.loc));
    const pubNames = new Set([String(a.pub || '').trim(), pubFirst].filter(s => s && norm(s).length >= 3 && !GENERIC.has(norm(s))));
    for (const h of hives) for (const n of names) {
      if (!n || norm(n).length < 3 || GENERIC.has(norm(n))) continue;
      cand.add(h + '\\' + n);
      for (const p of pubNames) cand.add(h + '\\' + p + '\\' + n);
    }
    const list = [...cand];
    const r = await O.psJson('$a=@();foreach($k in @(' + list.map(q).join(',') + ')){if(Test-Path -LiteralPath ("Registry::"+$k)){$a+=$k}};$a', 60000).catch(() => null);
    const hit = r == null ? [] : Array.isArray(r) ? r : [r];
    for (const k of hit) push({ kind: 'reg', path: String(k), admin: /^HKEY_LOCAL_MACHINE/i.test(k) });
    if (await exists(a.id)) push({ kind: 'uninst', path: a.key, admin: /^HKEY_LOCAL_MACHINE/i.test(a.key) });
  }

  // 4. 排程工作
  if (isWin) {
    const r = await O.psJson('Get-ScheduledTask | Where-Object { $_.TaskPath -notlike "\\Microsoft\\*" } | ForEach-Object { [pscustomobject]@{n=$_.TaskName;p=$_.TaskPath;e=(($_.Actions | ForEach-Object { $_.Execute }) -join "|")} }', 60000).catch(() => null);
    const arr = r == null ? [] : Array.isArray(r) ? r : [r];
    const gone = ds.map(d => lc(d) + SEP).concat(a.loc ? [lc(a.loc).replace(/[\\/]+$/, '') + SEP] : []);
    for (const t of arr) {
      const n = norm(t.n), ex = lc(expand(String(t.e || '').replace(/"/g, '')));
      const byName = [...keys].some(k => k.length >= 4 && n.includes(k));
      const byPath = ex && gone.some(g => ex.split('|').some(e => e.startsWith(g)));
      if (byName || byPath) push({ kind: 'task', path: String(t.p || '\\') + t.n, name: t.n, tpath: t.p, target: t.e, admin: true });
    }
  }
  return { app: { id: a.id, name: a.name }, items: out };
}
function needAdmin(p) {
  const l = lc(p);
  return [env('ProgramFiles'), env('ProgramFiles(x86)'), env('ProgramW6432'), env('ProgramData'), env('PUBLIC')].filter(Boolean).some(r => l.startsWith(lc(r) + SEP));
}

// ---------- 清除 ----------
function cleanScript(data) {
  // 用 Shell 的資源回收筒搬移（不跳任何錯誤視窗：FOF_SILENT|NOCONFIRMATION|ALLOWUNDO|NOERRORUI）
  return `$rb=(New-Object -ComObject Shell.Application).Namespace(10)
$items=${q(data)} | ConvertFrom-Json
$ok=@();$bad=@()
foreach($i in $items){ try {
  if($i.k -eq 'dir' -or $i.k -eq 'lnk'){ if(Test-Path -LiteralPath $i.p){ $rb.MoveHere($i.p,0x454); for($w=0;$w -lt 60 -and (Test-Path -LiteralPath $i.p);$w++){Start-Sleep -Milliseconds 500}; if(Test-Path -LiteralPath $i.p){ throw '檔案被其他程式占用，沒辦法移到資源回收筒' } } }
  elseif($i.k -eq 'reg' -or $i.k -eq 'uninst'){ Remove-Item -LiteralPath ("Registry::"+$i.p) -Recurse -Force -ErrorAction Stop }
  elseif($i.k -eq 'task'){ Unregister-ScheduledTask -TaskName $i.n -TaskPath $i.t -Confirm:$false -ErrorAction Stop }
  $ok+=$i.p } catch { $bad+=[pscustomobject]@{p=$i.p;w=$_.Exception.Message} } }
$R.ok=$ok;$R.bad=$bad`;
}
async function clean(items) {
  if (!Array.isArray(items)) return { done: 0, failed: [] };
  items = items.filter(it => it && typeof it.path === 'string' && ['dir', 'lnk', 'reg', 'uninst', 'task'].includes(it.kind) && (!(it.kind === 'reg' || it.kind === 'uninst') || /^HKEY_(CURRENT_USER|LOCAL_MACHINE)\\/i.test(it.path)));
  if (!items.length) return { done: 0, failed: [] };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const bdir = path.join(backupRoot || os.tmpdir(), stamp);
  const regs = items.filter(i => i.kind === 'reg' || i.kind === 'uninst');
  // 登錄先匯出備份（讀取不用系統管理員）
  if (regs.length) {
    await fsp.mkdir(bdir, { recursive: true });
    for (let i = 0; i < regs.length; i++) {
      const f = path.join(bdir, (i + 1) + '.reg');
      await new Promise(res => execFile('reg', ['export', regs[i].path, f, '/y'], { windowsHide: true, timeout: 60000 }, () => res()));
      if (!fs.existsSync(f)) return { done: 0, failed: items.map(it => ({ path: it.path, why: '登錄備份失敗，全部沒有清除' })), backup: bdir };
    }
  }
  const done = [], later = [], failedEarly = [];
  for (const it of items) {
    if (!it || typeof it.path !== 'string') continue;
    if ((it.kind === 'reg' || it.kind === 'uninst') && !/^HKEY_(CURRENT_USER|LOCAL_MACHINE)\\/i.test(it.path)) continue;
    try {
      if (it.kind === 'dir' || it.kind === 'lnk') {
        if (it.kind === 'lnk' && !/\.lnk$/i.test(it.path)) throw new Error('不是捷徑');
        if (it.kind === 'dir' && !it.menu) { const a = pick(it.app); if (!a || !safeDir(it.path, a)) { failedEarly.push({ path: it.path, why: '受保護的位置，沒有刪' }); continue; } }
        if (!fs.existsSync(it.path)) { done.push(it); continue; }
        await trash(it.path); done.push(it);
      } else if ((it.kind === 'reg' || it.kind === 'uninst') && /^HKEY_CURRENT_USER\\/i.test(it.path)) {
        await new Promise((res, rej) => execFile('reg', ['delete', it.path, '/f'], { windowsHide: true, timeout: 60000 }, e => e ? rej(e) : res()));
        done.push(it);
      } else later.push(it);
    } catch (e) { later.push(it); }
  }
  let failed = failedEarly;
  if (later.length) {
    const data = JSON.stringify(later.map(i => ({ k: i.kind, p: i.path, n: i.name || '', t: i.tpath || '' })));
    try {
      const R = await O.psAdmin(cleanScript(data));
      const okSet = new Set([].concat(R.ok || []));
      later.forEach(i => { if (okSet.has(i.path)) done.push(i); });
      failed = failed.concat([].concat(R.bad || []).map(b => ({ path: b.p, why: b.w })));
    } catch (e) { failed = failed.concat(later.map(i => ({ path: i.path, why: e.message }))); }
  }
  return { done: done.length, failed, backup: regs.length ? bdir : '' };
}


// ---------- 更新：用 Windows 內建的 winget 找有新版的程式、安裝 ----------
// winget upgrade 的表格：名稱（可能有空格）、識別碼、版本、可用、來源；從右邊拆最穩
function parseUpgrade(txt) {
  const lines = String(txt || '').split(/\r?\n/).map(l => l.split('\r').pop().replace(/[\u0000-\u001f]/g, '').replace(/^[\s\-\\|/]+(?=\S)/, m => /-{3,}/.test(m) ? m : m.replace(/[\-\\|/]/g, ' ')));
  const sep = lines.findIndex(l => /^-{10,}\s*$/.test(l.trim()));
  if (sep < 0) return [];
  const out = [];
  for (const raw of lines.slice(sep + 1)) {
    const l = raw.trim();
    if (!l || /^\d+\s/.test(l) && !/\s{2,}/.test(l)) continue;
    const t = l.split(/\s+/);
    // 指定 --source 時沒有「來源」欄，最後三欄是識別碼、版本、可用
    const hasSrc = /^(winget|msstore)$/i.test(t[t.length - 1]);
    const k = hasSrc ? 4 : 3;
    if (t.length < k + 1) continue;
    const src = hasSrc ? t[t.length - 1] : 'winget', avail = t[t.length - k + 2], ver = t[t.length - k + 1], id = t[t.length - k];
    if (!/^[\w.+\-]{2,}$/.test(id) || !/\d/.test(avail) || !/\d/.test(ver)) continue;
    const name = t.slice(0, t.length - k).join(' ').replace(/…$/, '').trim();
    if (!name || ver === '<' || ver === '>') continue;
    out.push({ name, id, ver, avail, src: src.toLowerCase() });
  }
  return out;
}
async function wingetPath() {
  const r = await runPs('$c=Get-Command winget -ErrorAction SilentlyContinue;if($c){$c.Source}', {}, 30000);
  return r.out.trim();
}
async function updates() {
  if (!isWin) return [];
  if (!await wingetPath()) throw new Error('這台電腦沒有 winget，請先到 Microsoft Store 安裝「應用程式安裝程式」（App Installer）');
  const r = await runPs('winget upgrade --source winget --disable-interactivity 2>&1 | Out-String -Width 4096', {}, 180000);
  const list = parseUpgrade(r.out);
  if (!list.length && !/-{10,}/.test(r.out) && !/(沒有|no (installed )?package|No applicable)/i.test(r.out)) throw new Error('winget 沒有回應：' + (r.out || r.errOut).slice(0, 200));
  return list;
}
// 開一個看得到的視窗跑 winget，使用者看得到進度、同意條款和權限確認；等它結束
async function upgrade(id) {
  if (!isWin) return { ok: false };
  if (id !== '*' && !/^[\w.+\-]{2,128}$/.test(String(id))) throw new Error('程式識別碼不對');
  const args = id === '*' ? 'upgrade --all --source winget' : 'upgrade --id ' + id + ' --exact --source winget';
  const r = await runPs('try{$p=Start-Process -FilePath winget -ArgumentList $env:SURGE_ARGS -PassThru -ErrorAction Stop;$p.WaitForExit();"ok:"+$p.ExitCode}catch{"ERR:"+$_.Exception.Message}', { SURGE_ARGS: args }, 120 * 60000);
  const m = r.out.match(/ok:(-?\d+)/);
  if (!m) throw new Error('沒辦法開始更新：' + (r.out.replace(/^ERR:/, '') || r.errOut || '原因不明'));
  return { ok: +m[1] === 0, code: +m[1] };
}

module.exports = { init, list, uninstall, exists, scan, clean, updates, upgrade, _t: { parseUpgrade, startWait, cleanScript, exeOf, uninstallCmd, baseName, nameKeys, pubKeys, safeDir, setLast: l => { LAST = l; } } };
