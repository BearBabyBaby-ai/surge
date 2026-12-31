// 防護：問題檔案、駭客檔案的偵測、阻擋（即時監看自動隔離）、清除（隔離或刪除）
// 判斷規則在 shared/guard-rules.js（跟著線上更新）；這裡負責掃描電腦、排程、程序與執行隔離。
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const vm = require('vm');
const O = require('./optimize');

const isWin = process.platform === 'win32';
const env = k => process.env[k] || '';
const lc = s => String(s || '').toLowerCase();
const q = s => "'" + String(s == null ? '' : s).replace(/'/g, "''") + "'";
let resolveShared = null, dataDir = '', notify = () => {};
let LAST = [], LAST_PORTS = [], watchers = [], timer = null;

function init(o) { resolveShared = o.resolve; dataDir = o.dataDir; notify = o.notify || notify; }
const qDir = () => path.join(dataDir, 'quarantine');
const idxFile = () => path.join(dataDir, 'quarantine.json');
const logFile = () => path.join(dataDir, 'blocked-log.json');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 1), 'utf8'); };

// 規則每次重新讀（線上更新後不用重開）
function rules() {
  const code = fs.readFileSync(resolveShared('shared/guard-rules.js'), 'utf8');
  const m = { exports: {} };
  vm.runInNewContext(code, { module: m, exports: m.exports, TextDecoder, Uint8Array, DataView, Array, String, RegExp, Math, JSON });
  return m.exports;
}
const expand = p => p.replace(/%([A-Z]+)%/g, (_, k) => k === 'TEMP' ? os.tmpdir() : env(k));
const exists = p => { try { fs.accessSync(p); return true; } catch (e) { return false; } };
const statOf = p => { try { return fs.statSync(p); } catch (e) { return null; } };
const userDirs = () => { const h = os.homedir(); return ['Downloads', 'Desktop', 'Documents'].map(d => path.join(h, d)).filter(exists); };
const RISKY = () => [os.tmpdir(), env('PROGRAMDATA'), env('APPDATA'), env('LOCALAPPDATA'), path.join(env('SystemDrive') || 'C:', '\\Users\\Public')].filter(Boolean).map(lc);
const inRisky = p => { const l = lc(p); return !!l && RISKY().some(r => l.startsWith(r + '\\')); };
const id = (k, p) => k + ':' + lc(p);

// 讀 ZIP 檔名清單
async function zipList(file, size, R) {
  let fh;
  try {
    fh = await fsp.open(file, 'r');
    const len = Math.min(size, 70 * 1024);
    const tail = Buffer.alloc(len); await fh.read(tail, 0, len, size - len);
    let r = R.zipNames(tail, size);
    if (r && r.need) { const b = Buffer.alloc(r.need[1]); await fh.read(b, 0, r.need[1], r.need[0]); r = R.zipNames(tail, size, b); }
    return Array.isArray(r) ? r : null;
  } catch (e) { return null; } finally { if (fh) fh.close().catch(() => {}); }
}
// 判斷一個檔案（檔名＋壓縮檔內容）
async function checkFile(file, R, st) {
  st = st || statOf(file); if (!st || !st.isFile()) return null;
  let hit = R.checkName(file, { dl: true, size: st.size });
  if ((!hit || hit.level !== 'bad') && R.extOf(file) === 'zip' && st.size < 2 * 1024 * 1024 * 1024) {
    const names = await zipList(file, st.size, R);
    const h2 = names && R.checkInside(path.basename(file), names);
    if (h2 && (!hit || h2.level === 'bad')) hit = h2;
  }
  return hit ? { id: id('file', file), kind: 'file', level: hit.level, name: path.basename(file), why: hit.why, path: file, size: st.size, date: st.birthtimeMs || st.mtimeMs } : null;
}
// 走訪資料夾（深度有限，跳過程式開發與系統資料夾）
async function walk(dir, depth, fn, budget) {
  if (depth < 0 || budget.n <= 0) return;
  let ents; try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    if (--budget.n <= 0) return;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (/^(node_modules|\.git|\$recycle\.bin|windowsapps)$/i.test(e.name)) continue; await walk(p, depth - 1, fn, budget); }
    else if (e.isFile()) await fn(p, e.name);
  }
}

async function scan() {
  const R = rules(); const out = []; const seen = new Set();
  const add = it => { if (it && !seen.has(it.id)) { seen.add(it.id); out.push(it); } };
  // 1. 已知木馬藏匿點
  for (const c of R.IOC_PATHS) {
    const p = expand(c.path); const st = statOf(p); if (!st) continue;
    if (c.need) {
      const hits = c.need.filter(n => exists(path.join(p, n))); if (!hits.length) continue;
      (c.items || c.need).forEach(n => { const ip = path.join(p, n), s2 = statOf(ip); if (s2) add({ id: id(s2.isDirectory() ? 'dir' : 'file', ip), kind: s2.isDirectory() ? 'dir' : 'file', level: 'bad', name: c.name + '：' + n, why: c.why, path: ip, date: s2.birthtimeMs || s2.mtimeMs }); });
    } else add({ id: id('dir', p), kind: st.isDirectory() ? 'dir' : 'file', level: 'bad', name: c.name, why: c.why, path: p, date: st.birthtimeMs || st.mtimeMs });
  }
  // 2. 使用者資料夾（下載、桌面、文件）與暫存、ProgramData 裡的側載檔
  const budget = { n: 60000 };
  for (const d of userDirs()) await walk(d, 3, async p => add(await checkFile(p, R)), budget);
  for (const d of [os.tmpdir(), env('PROGRAMDATA'), env('APPDATA')].filter(Boolean)) await walk(d, 2, async (p, n) => { if (R.SIDELOAD.some(r => r.test(n)) || R.doubleExt(n)) add(await checkFile(p, R)); }, budget);
  if (!isWin) { LAST = out; return out; }
  // 3. 深度檢查（PowerShell 一次查）：排程、開機啟動（登錄 Run／RunOnce、啟動資料夾）、服務、WMI 常駐、程序、對外連線、
  //    暫存／ProgramData／AppData／公用資料夾裡近期新建的執行檔、隱藏的 DLL 側載組合
  const win = lc(env('SystemRoot') || 'C:\\Windows');
  const pd = env('PROGRAMDATA'), roam = env('APPDATA'), pub = path.join(env('SystemDrive') || 'C:', '\\Users\\Public');
  let j = null;
  try {
    j = await O.psJson(`
$T=@();Get-ScheduledTask | ForEach-Object { $t=$_; $t.Actions | Where-Object { $_.Execute } | Select-Object -First 1 | ForEach-Object { $T+=[pscustomobject]@{n=$t.TaskName;p=$t.TaskPath;e="$($_.Execute)";g="$($_.Arguments)";d="$($t.Date)";a="$($t.Author)"} } }
$Rn=@();foreach($k in @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run')){ $i=Get-ItemProperty $k; if($i){ $i.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' } | ForEach-Object { $Rn+=[pscustomobject]@{k=$k;n=$_.Name;v="$($_.Value)"} } } }
$Su=@();$sh=New-Object -ComObject WScript.Shell;foreach($d in @([Environment]::GetFolderPath('Startup'),[Environment]::GetFolderPath('CommonStartup'))){ if($d){ Get-ChildItem -LiteralPath $d -Force -File | Where-Object { $_.Name -ne 'desktop.ini' } | ForEach-Object { $tg=''; if($_.Extension -eq '.lnk'){ try{$tg=$sh.CreateShortcut($_.FullName).TargetPath}catch{} }; $Su+=[pscustomobject]@{f=$_.FullName;t=$tg;d=$_.CreationTime.ToString('o')} } } }
$Sv=@();Get-CimInstance Win32_Service | Where-Object { $_.PathName } | ForEach-Object { $Sv+=[pscustomobject]@{n=$_.Name;dn=$_.DisplayName;x="$($_.PathName)";s="$($_.State)";m="$($_.StartMode)";p=$_.ProcessId} }
$W=@();Get-CimInstance -Namespace root\\subscription -ClassName CommandLineEventConsumer | ForEach-Object { $W+=[pscustomobject]@{n=$_.Name;x="$($_.CommandLineTemplate)"} }
$P=@();Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath } | ForEach-Object { $P+=[pscustomobject]@{i=$_.ProcessId;x=$_.ExecutablePath;n=$_.Name} }
$C=@();Get-NetTCPConnection -State Established | Where-Object { $_.RemoteAddress -notmatch '^(127\\.|::1|0\\.0\\.0\\.0|10\\.|192\\.168\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.|fe80)' } | ForEach-Object { $C+=[pscustomobject]@{i=$_.OwningProcess;r="$($_.RemoteAddress)";o=$_.RemotePort} }
$F=@();$lim=(Get-Date).AddDays(-30);foreach($d in @(${q(pd)},${q(roam)},${q(pub)},$env:TEMP)){ if(Test-Path -LiteralPath $d){ Get-ChildItem -LiteralPath $d -Recurse -Depth 3 -Force -File -Include *.exe,*.dll,*.bin,*.scr,*.bat,*.cmd,*.vbs,*.js,*.ps1,*.hta -ErrorAction SilentlyContinue | Where-Object { $_.CreationTime -gt $lim -or ($_.Attributes -band [IO.FileAttributes]::Hidden) } | Select-Object -First 3000 | ForEach-Object { $F+=[pscustomobject]@{f=$_.FullName;h=[bool]($_.Attributes -band [IO.FileAttributes]::Hidden);d=$_.CreationTime.ToString('o');z=$_.Length} } } }
$RD=[pscustomobject]@{ts="$((Get-ItemProperty 'HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server').fDenyTSConnections)";ra="$((Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Remote Assistance').fAllowToGetHelp)";wr="$((Get-Service WinRM).Status)";wrs="$((Get-Service WinRM).StartType)"}
$L=@();Get-NetTCPConnection -State Listen | ForEach-Object { $L+=[pscustomobject]@{o=$_.LocalPort;a="$($_.LocalAddress)";i=$_.OwningProcess} }
$FW=@();Get-NetFirewallApplicationFilter | Where-Object { $_.Program -and $_.Program -ne 'Any' } | ForEach-Object { $x=$_.Program; $_ | Get-NetFirewallRule | Where-Object { $_.Direction -eq 'Inbound' -and $_.Enabled -eq 'True' -and $_.Action -eq 'Allow' } | ForEach-Object { $FW+=[pscustomobject]@{n=$_.Name;dn=$_.DisplayName;x=$x} } }
[pscustomobject]@{t=$T;r=$Rn;su=$Su;sv=$Sv;w=$W;p=$P;c=$C;f=$F;l=$L;fw=$FW;rd=$RD}`, 300000);
  } catch (e) { j = null; }
  if (!j) { LAST = out; return out; }
  const arr = v => Array.isArray(v) ? v : v ? [v] : [];
  const badLike = p => out.some(x => x.level === 'bad' && (lc(p) === lc(x.path) || lc(p).startsWith(lc(x.kind === 'dir' ? x.path : path.dirname(x.path)) + '\\')));
  const exeOf = s => { s = expand(String(s || '').trim()); const m = /^"([^"]+)"/.exec(s) || /^(.+?\.(exe|bat|cmd|vbs|js|ps1|scr|com|bin|dll))(\s|$)/i.exec(s); return m ? m[1] : s; };
  const inWin = p => lc(p).startsWith(win + '\\');
  const LOLBIN = /\\(powershell|pwsh|cmd|mshta|wscript|cscript|rundll32|regsvr32|certutil|bitsadmin)\.exe$/i;
  const SYSNAME = /^(svchost|lsass|csrss|winlogon|services|smss|explorer|taskhostw|dllhost|conhost|spoolsv|wininit|rundll32|lsm|sihost|ctfmon|runtimebroker)\.exe$/i;
  const riskyArgs = g => inRisky(String(g || '').replace(/"/g, '')) || /(-enc(odedcommand)?\s|frombase64string|downloadstring|invoke-webrequest|iwr\s|\.cn[:/]|http:\/\/\d+\.\d+)/i.test(g || '');
  const cand = new Map(); const flagged = [];
  const need = (x, exe) => { if (exe) { cand.set(lc(exe), exe); x.needSig = true; } flagged.push(x); };
  const dt = d => Date.parse(d) || 0;
  // 排程
  for (const t of arr(j.t)) {
    const exe = exeOf(t.e), full = t.p + t.n, base = { id: id('task', full), kind: 'task', path: full, exe, date: dt(t.d) };
    const ioc = R.IOC_TASKS.find(x => x.name.test(t.n));
    if (ioc) { flagged.push(Object.assign(base, { level: 'bad', name: '排程：' + t.n, why: ioc.why })); continue; }
    if (R.SIDELOAD.some(r => r.test(path.basename(exe))) || /rainmeter\.(bin|dll)/i.test(t.g)) { flagged.push(Object.assign(base, { level: 'bad', name: '排程：' + t.n, why: '開機啟動 LINE 木馬的側載檔' })); continue; }
    if (R.SYS_TASK_DIRS.some(r => r.test(t.p)) && exe && !inWin(exe) && !/^%?systemroot%?/i.test(t.e)) { flagged.push(Object.assign(base, { level: 'bad', name: '排程：' + t.n, why: '藏在 Windows 系統排程資料夾、卻執行系統以外的程式（冒充系統工作）' })); continue; }
    if (LOLBIN.test(exe) && riskyArgs(t.g)) { flagged.push(Object.assign(base, { level: 'sus', name: '排程：' + t.n, why: '用系統工具（' + path.basename(exe) + '）執行暫存區或隱藏指令' })); continue; }
    if (exe && inRisky(exe)) need(Object.assign(base, { level: R.FAKE_BRAND.test(t.n) || /^\\microsoft\\/i.test(t.p) ? 'sus' : 'sus', name: '排程：' + t.n, why: (R.FAKE_BRAND.test(t.n) ? '用大廠名稱、' : '') + '開機或定時執行暫存區／ProgramData／AppData 裡的未簽章程式' }), exe);
  }
  // 開機啟動：登錄
  for (const r of arr(j.r)) {
    const exe = exeOf(r.v), base = { id: id('run', r.k + '\\' + r.n), kind: 'run', path: r.k + '\\' + r.n, exe };
    if (/rainmeter\.(bin|dll)/i.test(r.v) && !R.SIDELOAD_OK.test(r.v)) { flagged.push(Object.assign(base, { level: 'bad', name: '開機啟動：' + r.n, why: '開機自動啟動 LINE 木馬的側載程式' })); continue; }
    if (LOLBIN.test(exe) && riskyArgs(r.v)) { flagged.push(Object.assign(base, { level: 'sus', name: '開機啟動：' + r.n, why: '開機用系統工具執行暫存區或隱藏指令' })); continue; }
    if (exe && inRisky(exe) && !/\\appdata\\local\\programs\\/i.test(exe)) need(Object.assign(base, { level: 'sus', name: '開機啟動：' + r.n, why: '開機自動啟動暫存區／ProgramData／AppData 裡的未簽章程式' }), exe);
  }
  // 開機啟動：啟動資料夾
  for (const s2 of arr(j.su)) {
    const tg = s2.t || s2.f, base = { id: id('file', s2.f), kind: 'file', path: s2.f, exe: tg, date: dt(s2.d) };
    if (/\.(vbs|vbe|js|jse|bat|cmd|ps1|hta|scr)$/i.test(s2.f)) { flagged.push(Object.assign(base, { level: 'sus', name: '啟動資料夾：' + path.basename(s2.f), why: '開機自動執行的腳本' })); continue; }
    if (tg && (R.SIDELOAD.some(r => r.test(path.basename(tg))) || (inRisky(tg) && !/\\appdata\\local\\programs\\/i.test(tg)))) need(Object.assign(base, { level: 'sus', name: '啟動資料夾：' + path.basename(s2.f), why: '開機自動啟動暫存區／ProgramData／AppData 裡的程式' }), tg);
  }
  // 服務
  for (const v of arr(j.sv)) {
    const exe = exeOf(v.x);
    if (exe && inRisky(exe) && !/\\microsoft\\windows defender\\/i.test(exe)) need({ id: id('svc', v.n), kind: 'svc', level: 'sus', name: '服務：' + (v.dn || v.n), why: '系統服務執行暫存區／ProgramData／AppData 裡的未簽章程式', path: v.n, exe }, exe);
  }
  // WMI 常駐（正常電腦幾乎不會有）
  for (const w of arr(j.w)) flagged.push({ id: id('wmi', w.n), kind: 'wmi', level: 'sus', name: 'WMI 常駐指令：' + w.n, why: '用 WMI 事件常駐執行指令（' + String(w.x).slice(0, 80) + '），病毒常用的隱藏開機方式', path: w.n });
  // 程序：冒充系統程式名稱、或在病毒路徑裡執行
  const procs = arr(j.p);
  for (const pr of procs) if (SYSNAME.test(pr.n) && !inWin(pr.x)) flagged.push({ id: id('proc', pr.x), kind: 'proc', level: 'bad', name: '冒充系統程式：' + pr.n, why: '用 Windows 系統程式的名字、卻不在 Windows 資料夾裡執行', path: pr.x, pid: pr.i });
  // 對外連線：8443 埠（LINE 木馬）或從暫存區／ProgramData／AppData 執行的未簽章程式
  for (const c of arr(j.c)) {
    const pr = procs.find(x => x.i === c.i); if (!pr || !inRisky(pr.x)) continue;
    if (/\\appdata\\local\\programs\\/i.test(pr.x)) continue;
    need({ id: id('proc', pr.x), kind: 'proc', level: c.o === 8443 ? 'bad' : 'sus', name: '可疑連線：' + pr.n, why: c.o === 8443 ? '從暫存區／ProgramData／AppData 執行、正連線到 8443 埠（' + c.r + '），和 LINE 木馬的連線方式相同' : '從暫存區／ProgramData／AppData 執行的未簽章程式正在對外連線（' + c.r + ':' + c.o + '）', path: pr.x, pid: pr.i }, pr.x);
  }
  // 近期新建或隱藏的執行檔、DLL 側載組合（正常 exe 旁邊藏 dll／bin）
  const files = arr(j.f);
  for (const f of files) {
    const n = path.basename(f.f), ext = R.extOf(n), base = { id: id('file', f.f), kind: 'file', path: f.f, size: f.z, date: dt(f.d) };
    if (R.SIDELOAD.some(r => r.test(n)) && !R.SIDELOAD_OK.test(f.f)) { flagged.push(Object.assign(base, { level: 'bad', name: n, why: 'LINE 木馬的側載檔（藏在正常程式旁邊，用 DLL 側載啟動）' })); continue; }
    if (SYSNAME.test(n) && !inWin(f.f)) { flagged.push(Object.assign(base, { level: 'bad', name: n, why: '用 Windows 系統程式的名字、卻放在暫存區／ProgramData／AppData' })); continue; }
    if (f.h && (ext === 'dll' || ext === 'bin') && fs.readdirSync(path.dirname(f.f)).some(x => /\.exe$/i.test(x))) { need(Object.assign(base, { level: 'sus', name: n, why: '隱藏的 ' + ext + ' 檔放在程式旁邊（DLL 側載手法）' }), f.f); continue; }
    if (f.h && ext === 'exe') { need(Object.assign(base, { level: 'sus', name: n, why: '隱藏的執行檔' }), f.f); continue; }
  }
  const self = lc(path.dirname(process.execPath));
  // 遠端控制：被植入的遠端控制程式、後門木馬（RAT）、系統遠端功能被打開
  const RAT = /(quasar|asyncrat|njrat|darkcomet|remcos|nanocore|gh0st|plugx|netwire|xworm|dcrat|venomrat|warzone|ave_?maria|bitrat|orcus|limerat|nworm|havoc|cobalt|beacon\.exe|sliver|meterpreter)/i;
  const REMOTE = /(anydesk|teamviewer|rustdesk|screenconnect|connectwise|splashtop|atera|netsupport|client32\.exe|ammyy|aa_v3|ultravnc|winvnc|tvnserver|vncserver|radmin|rserver3|rutserv|rfusclient|dwagent|dwservice|supremo|meshagent|remotepc|getscreen|ultraviewer|todesk|sunlogin|awesun|aweray|oray|remoteutilities|chrome ?remote ?desktop|remoting_host)/i;
  for (const pr of procs) {
    if (lc(pr.x).startsWith(self)) continue;
    if (RAT.test(pr.n) || RAT.test(pr.x)) flagged.push({ id: id('proc', pr.x), kind: 'proc', level: 'bad', name: '後門木馬：' + pr.n, why: '已知的遠端控制木馬（RAT），駭客可以遠端操控這台電腦', path: pr.x, pid: pr.i });
    else if (REMOTE.test(pr.n) || REMOTE.test(pr.x)) flagged.push({ id: id('proc', pr.x), kind: 'proc', level: 'sus', name: '遠端控制程式執行中：' + pr.n, why: '遠端控制軟體正在執行，別人可以遠端操控這台電腦；不是你自己裝的就要清掉', path: pr.x, pid: pr.i });
  }
  for (const v of arr(j.sv)) {
    const exe = exeOf(v.x);
    if (lc(exe).startsWith(self)) continue;
    if (RAT.test(v.n) || RAT.test(v.dn) || RAT.test(exe)) flagged.push({ id: id('svc', v.n), kind: 'svc', level: 'bad', name: '後門服務：' + (v.dn || v.n), why: '已知遠端控制木馬的開機服務', path: v.n, exe });
    else if (REMOTE.test(v.n) || REMOTE.test(v.dn) || REMOTE.test(exe)) flagged.push({ id: id('svc', v.n), kind: 'svc', level: 'sus', off: true, prev: v.m, name: '遠端控制服務：' + (v.dn || v.n), why: '遠端控制軟體的開機服務（' + (v.m === 'Auto' ? '開機自動啟動' : v.m) + '），別人可以隨時連進來', path: v.n, exe });
  }
  const rd = j.rd || {};
  if (String(rd.ts) === '0') flagged.push({ id: 'reg:rdp', kind: 'reg', level: 'sus', name: '遠端桌面已開啟', why: 'Windows 遠端桌面允許別人從外面登入這台電腦，用不到建議關閉', path: 'HKLM\\System\\CurrentControlSet\\Control\\Terminal Server｜fDenyTSConnections', reg: 'rdp' });
  if (String(rd.ra) === '1') flagged.push({ id: 'reg:ra', kind: 'reg', level: 'sus', name: '遠端協助已開啟', why: 'Windows 遠端協助允許別人遠端看到並操控畫面，詐騙集團常用', path: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Remote Assistance｜fAllowToGetHelp', reg: 'ra' });
  if (/running/i.test(rd.wr || '')) flagged.push({ id: 'reg:winrm', kind: 'reg', level: 'sus', name: 'WinRM 遠端管理服務執行中', why: '遠端管理服務可以讓別人遠端下指令，一般家用電腦用不到', path: 'WinRM｜' + (rd.wrs || ''), reg: 'winrm', prev: rd.wrs || 'Manual' });
  // 通訊埠：列出所有對外開放（監聽中）的通訊埠；被偷開的（暫存區／ProgramData／AppData 的未簽章程式、病毒路徑）與高風險的列為要關閉
  const PORTS = [];
  const HIGH = { 21: 'FTP 檔案傳輸', 23: 'Telnet 遠端登入', 139: 'NetBIOS 檔案分享', 445: 'SMB 檔案分享（勒索病毒常用）', 3389: '遠端桌面', 5900: 'VNC 遠端控制', 5985: 'WinRM 遠端管理', 5986: 'WinRM 遠端管理' };
  const seenPort = new Set();
  const blockedPorts = new Set(readJson(idxFile(), []).filter(x => x.kind === 'port').map(x => +x.port || +((/TCP (\d+)/.exec(x.rule || '') || [])[1] || 0)).filter(Boolean));
  const PORT_SVC = { 21: ['ftpsvc'], 23: ['TlntSvr'], 139: ['LanmanServer'], 445: ['LanmanServer'], 3389: ['TermService'], 5985: ['WinRM'], 5986: ['WinRM'] };
  for (const l of arr(j.l)) {
    const pr = procs.find(x => x.i === l.i) || { n: l.i === 4 ? 'System' : '', x: '' };
    const key = l.o + '/' + l.i; if (seenPort.has(key)) continue; seenPort.add(key);
    const local = /^(127\.|::1$)/.test(l.a);
    const row = { port: l.o, addr: l.a, prog: pr.n || '', path: pr.x || '', state: 'ok', why: '' };
    PORTS.push(row);
    if (local || (pr.x && lc(pr.x).startsWith(self))) continue; // 只在本機或 Surge 自己（投影、檔案共用）
    if (pr.x && inRisky(pr.x) && !/\\appdata\\local\\programs\\/i.test(pr.x)) {
      row.state = 'check';
      need({ id: id('port', l.o + '/' + pr.x), kind: 'port', level: (l.o === 8443 || badLike(pr.x)) ? 'bad' : 'sus', name: '通訊埠 ' + l.o + '：' + pr.n, why: '被暫存區／ProgramData／AppData 裡的未簽章程式偷偷開啟，外面的電腦可以連進來', path: pr.x, port: l.o, exe: pr.x, row }, pr.x);
    } else if (HIGH[l.o]) {
      // 高風險通訊埠：防火牆擋住之外，連開這個通訊埠的服務一起停掉，通訊埠才真的關閉
      const svcs = PORT_SVC[l.o] ? PORT_SVC[l.o].slice() : (l.i !== 4 ? (sOf => sOf.length === 1 ? sOf : [])(arr(j.sv).filter(v => +v.p === l.i).map(v => v.n)) : []);
      const live = svcs.filter(n => arr(j.sv).some(v => lc(v.n) === lc(n)));
      const blk = blockedPorts.has(l.o);
      row.state = blk ? 'blocked' : 'high'; row.why = HIGH[l.o];
      if (blk && !live.length) continue;
      const prev = {}; live.forEach(n => { const v = arr(j.sv).find(v => lc(v.n) === lc(n)); prev[n] = v ? v.m : 'Manual'; });
      const sname = live.map(n => (arr(j.sv).find(v => lc(v.n) === lc(n)) || {}).dn || n).join('、');
      flagged.push({ id: id('port', String(l.o)), kind: 'port', level: 'sus', name: '通訊埠 ' + l.o + '：' + HIGH[l.o],
        why: blk ? '已用防火牆擋住外面連入，但「' + sname + '」服務還在執行，所以通訊埠還開著；按關閉會停掉這個服務，通訊埠就真的關閉（可還原）'
          : HIGH[l.o] + '對外開放中，用不到的話建議關閉（駭客與病毒常從這裡入侵）；按關閉會用防火牆封鎖' + (live.length ? '，並停掉「' + sname + '」服務，通訊埠就真的關閉' : '') + '（可還原）',
        path: (pr.n || '系統') + (pr.x ? '｜' + pr.x : ''), port: l.o, svcs: live, svcPrev: prev, netbios: l.o === 139 });
    } else if (blockedPorts.has(l.o)) { row.state = 'blocked'; row.why = '已用防火牆封鎖'; }
  }
  // 防火牆：讓暫存區／ProgramData／AppData 的程式從外面連進來的規則
  for (const f of arr(j.fw)) {
    const exe = expand(f.x);
    if (inRisky(exe) && !/\\appdata\\local\\programs\\/i.test(exe) && !lc(exe).startsWith(self)) need({ id: id('fw', f.n), kind: 'fw', level: badLike(exe) ? 'bad' : 'sus', name: '防火牆開放：' + (f.dn || f.n), why: '防火牆允許暫存區／ProgramData／AppData 裡的未簽章程式從外面連進來', path: f.n, exe }, exe);
  }
  // 已確定的病毒路徑正在執行的程序
  const badPaths = out.concat(flagged).filter(x => x.level === 'bad' && x.kind !== 'proc').map(x => lc(x.kind === 'dir' ? x.path : x.exe || x.path)).filter(Boolean);
  for (const pr of procs) if (badPaths.some(b => lc(pr.x) === b || lc(pr.x).startsWith(b + '\\') || lc(path.dirname(pr.x)) === lc(path.dirname(b)) && /\.(bin|dll)$/.test(b))) flagged.push({ id: id('proc', pr.x), kind: 'proc', level: 'bad', name: '執行中：' + pr.n, why: '病毒程式正在執行', path: pr.x, pid: pr.i });
  // 簽章正確的程式不算（最多查 500 個）
  const signed = {};
  const list = [...cand.values()].filter(f => exists(f)).slice(0, 500);
  for (let i = 0; i < list.length; i += 100) {
    try {
      const s = await O.psJson('$a=@();foreach($f in @(' + list.slice(i, i + 100).map(q).join(',') + ')){ $g=Get-AuthenticodeSignature -LiteralPath $f; $a+=[pscustomobject]@{f=$f;ok=(("$($g.Status)" -eq "Valid") -or ("$($g.SignerCertificate.Thumbprint)" -eq "DB2CE01B4FEB6E5AEDBF42C24A078C78CFF0582E"))} };$a', 120000);
      arr(s).forEach(x => { if (x.ok) signed[lc(x.f)] = true; });
    } catch (e) {}
  }
  flagged.forEach(x => { if (x.needSig && (signed[lc(x.exe || x.path)] || !exists(x.exe || x.path))) { if (x.row) x.row.state = 'ok'; return; } delete x.needSig; if (x.row) { x.row.state = 'bad'; x.row.why = x.why; delete x.row; } add(x); });
  PORTS.sort((a, b) => (a.state === 'ok') - (b.state === 'ok') || a.port - b.port); LAST_PORTS = PORTS;
  LAST = out; return out;
}

// ---------- 清除：隔離或刪除 ----------
const killPs = paths => paths.length ? 'foreach($x in @(' + paths.map(q).join(',') + ')){ Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith($x.ToLower()) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force } }\n' : '';
async function act(ids, mode) {
  const items = ids.map(i => LAST.find(x => x.id === i)).filter(Boolean);
  const idx = readJson(idxFile(), []); const done = [], fail = [], admin = [];
  const fsItems = items.filter(x => x.kind === 'file' || x.kind === 'dir' || x.kind === 'proc');
  // 先結束相關程式
  if (isWin) { const kp = items.map(x => x.kind === 'proc' ? x.path : x.kind === 'dir' ? x.path : x.exe || (x.kind === 'file' ? x.path : '')).filter(Boolean);
    items.forEach(x => { if (x.kind === 'file' && x.level === 'bad' && /\.(bin|dll)$/i.test(x.path) && inRisky(x.path)) kp.push(path.dirname(x.path) + '\\'); }); try { await O.ps(killPs(kp), 60000); } catch (e) {} }
  for (const x of items) {
    try {
      if (x.kind === 'task') {
        const qd = path.join(qDir(), Date.now() + '_' + Math.random().toString(36).slice(2, 6)); fs.mkdirSync(qd, { recursive: true });
        const tp = x.path.slice(0, x.path.lastIndexOf('\\') + 1), tn = x.path.slice(tp.length);
        const r = await O.ps(`try{ Export-ScheduledTask -TaskPath ${q(tp)} -TaskName ${q(tn)} | Out-File -LiteralPath ${q(path.join(qd, 'task.xml'))} -Encoding Unicode; Unregister-ScheduledTask -TaskPath ${q(tp)} -TaskName ${q(tn)} -Confirm:$false -ErrorAction Stop; "ok" }catch{ "deny" }`);
        if (r.trim().endsWith('deny')) { admin.push({ x, qd, tp, tn }); continue; }
        if (mode === 'quarantine') idx.push({ id: path.basename(qd), kind: 'task', name: x.name, orig: x.path, why: x.why, time: Date.now(), dir: qd }); else fs.rmSync(qd, { recursive: true, force: true });
        if (x.exe && inRisky(x.exe) && exists(x.exe)) fsItems.push({ id: id('file', x.exe), kind: 'file', name: path.basename(x.exe), why: '排程啟動的病毒程式', path: x.exe });
        done.push(x.id); continue;
      }
      if (x.kind === 'port' || x.kind === 'fw') { admin.push({ x, [x.kind]: x.kind === 'port' ? x.port : x.path, rule: 'Surge 防護封鎖 TCP ' + x.port + (x.exe ? ' ' + path.basename(x.exe) : '') }); if (x.exe && inRisky(x.exe) && exists(x.exe)) fsItems.push({ id: id('file', x.exe), kind: 'file', name: path.basename(x.exe), why: x.why, path: x.exe }); continue; }
      if (x.kind === 'reg') { admin.push({ x, reg: x.reg }); continue; }
      if (x.kind === 'svc' && x.off && mode === 'quarantine') { admin.push({ x, svcoff: x.path }); continue; }
      if (x.kind === 'svc' || x.kind === 'wmi') { admin.push({ x, [x.kind]: x.path }); if (x.exe && inRisky(x.exe) && exists(x.exe)) fsItems.push({ id: id('file', x.exe), kind: 'file', name: path.basename(x.exe), why: x.why, path: x.exe }); continue; }
      if (x.kind === 'run') {
        const k = x.path.slice(0, x.path.lastIndexOf('\\')), n = x.path.slice(k.length + 1);
        const r = await O.ps(`try{ Remove-ItemProperty -LiteralPath ${q(k)} -Name ${q(n)} -ErrorAction Stop; "ok" }catch{ "deny" }`);
        if (r.trim().endsWith('deny')) { admin.push({ x, k, n }); continue; }
        if (mode === 'quarantine') idx.push({ id: 'run' + Date.now(), kind: 'run', name: x.name, orig: x.path, why: x.why, time: Date.now(), value: x.exe });
        if (x.exe && inRisky(x.exe) && exists(x.exe)) fsItems.push({ id: id('file', x.exe), kind: 'file', name: path.basename(x.exe), why: x.why, path: x.exe });
        done.push(x.id); continue;
      }
    } catch (e) { fail.push({ id: x.id, msg: e.message }); }
  }
  for (const x of fsItems) {
    try {
      if (!exists(x.path)) { done.push(x.id); continue; }
      if (mode === 'delete') { fs.rmSync(x.path, { recursive: true, force: true }); done.push(x.id); continue; }
      const qd = path.join(qDir(), Date.now() + '_' + Math.random().toString(36).slice(2, 6)); fs.mkdirSync(qd, { recursive: true });
      const dest = path.join(qd, path.basename(x.path) + '.surge隔離');
      try { fs.renameSync(x.path, dest); } catch (e) { if (e.code === 'EXDEV') { fs.cpSync(x.path, dest, { recursive: true }); fs.rmSync(x.path, { recursive: true, force: true }); } else throw e; }
      idx.push({ id: path.basename(qd), kind: x.kind === 'proc' ? 'file' : x.kind, name: x.name, orig: x.path, why: x.why, time: Date.now(), dir: qd, file: dest });
      done.push(x.id);
    } catch (e) {
      if (/EPERM|EACCES|EBUSY/.test(e.code || '')) admin.push({ x, fs: true }); else fail.push({ id: x.id, msg: e.message });
    }
  }
  // 需要系統管理員的項目：一次跳一個權限確認
  if (admin.length && isWin) {
    let s = killPs(admin.filter(a => a.fs).map(a => a.x.path)) + '$R.ok=@();\n';
    const qd0 = path.join(qDir(), Date.now() + '_admin'); fs.mkdirSync(qd0, { recursive: true });
    admin.forEach((a, i) => {
      if (a.fs) { const dest = path.join(qd0, i + '_' + path.basename(a.x.path) + '.surge隔離'); a.dest = dest; s += mode === 'delete' ? `try{Remove-Item -LiteralPath ${q(a.x.path)} -Recurse -Force -ErrorAction Stop;$R.ok+=${i}}catch{}\n` : `try{Move-Item -LiteralPath ${q(a.x.path)} -Destination ${q(dest)} -Force -ErrorAction Stop;$R.ok+=${i}}catch{}\n`; }
      else if (a.tn) s += `try{Export-ScheduledTask -TaskPath ${q(a.tp)} -TaskName ${q(a.tn)} | Out-File -LiteralPath ${q(path.join(a.qd, 'task.xml'))} -Encoding Unicode;Unregister-ScheduledTask -TaskPath ${q(a.tp)} -TaskName ${q(a.tn)} -Confirm:$false -ErrorAction Stop;$R.ok+=${i}}catch{}\n`;
      else if (a.k) s += `try{Remove-ItemProperty -LiteralPath ${q(a.k)} -Name ${q(a.n)} -ErrorAction Stop;$R.ok+=${i}}catch{}\n`;
      else if (a.reg === 'rdp') s += `try{Set-ItemProperty -LiteralPath 'HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server' -Name fDenyTSConnections -Value 1 -ErrorAction Stop;Disable-NetFirewallRule -DisplayGroup 'Remote Desktop' -ErrorAction SilentlyContinue;$R.ok+=${i}}catch{}\n`;
      else if (a.reg === 'ra') s += `try{Set-ItemProperty -LiteralPath 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Remote Assistance' -Name fAllowToGetHelp -Value 0 -ErrorAction Stop;$R.ok+=${i}}catch{}\n`;
      else if (a.reg === 'winrm') s += `try{Stop-Service WinRM -Force -ErrorAction Stop;Set-Service WinRM -StartupType Disabled;$R.ok+=${i}}catch{}\n`;
      else if (a.port) s += `try{if(-not (Get-NetFirewallRule -DisplayName ${q(a.rule)} -ErrorAction SilentlyContinue)){New-NetFirewallRule -DisplayName ${q(a.rule)} -Direction Inbound -Protocol TCP -LocalPort ${Number(a.port)} -Action Block -Profile Any -ErrorAction Stop | Out-Null};$p=$true}catch{$p=$false}\n`
        + (a.x.svcs || []).map(n => `try{Stop-Service -Name ${q(n)} -Force -ErrorAction SilentlyContinue;Set-Service -Name ${q(n)} -StartupType Disabled -ErrorAction SilentlyContinue}catch{};if((Get-Service -Name ${q(n)} -ErrorAction SilentlyContinue).Status -eq 'Running'){$p=$false}\n`).join('')
        + (a.x.netbios ? `try{Get-CimInstance Win32_NetworkAdapterConfiguration -Filter 'IPEnabled=true' | ForEach-Object { Invoke-CimMethod -InputObject $_ -MethodName SetTcpipNetbios -Arguments @{TcpipNetbiosOptions=[uint32]2} | Out-Null }}catch{}\n` : '')
        + `if($p){$R.ok+=${i}}\n`;
      else if (a.fw) s += `try{Disable-NetFirewallRule -Name ${q(a.fw)} -ErrorAction Stop;$R.ok+=${i}}catch{}\n`;
      else if (a.svcoff) s += `try{Stop-Service -Name ${q(a.svcoff)} -Force -ErrorAction SilentlyContinue;Set-Service -Name ${q(a.svcoff)} -StartupType Disabled -ErrorAction Stop;$R.ok+=${i}}catch{}\n`;
      else if (a.svc) s += `try{Stop-Service -Name ${q(a.svc)} -Force;& sc.exe delete ${q(a.svc)} | Out-Null;if(-not (Get-Service -Name ${q(a.svc)} -ErrorAction SilentlyContinue)){$R.ok+=${i}}}catch{}\n`;
      else if (a.wmi) s += `try{$c=Get-CimInstance -Namespace root\\subscription -ClassName CommandLineEventConsumer | Where-Object {$_.Name -eq ${q(a.wmi)}};Get-CimInstance -Namespace root\\subscription -ClassName __FilterToConsumerBinding | Where-Object {$_.Consumer.Name -eq ${q(a.wmi)}} | Remove-CimInstance;$c | Remove-CimInstance;$R.ok+=${i}}catch{}\n`;
    });
    let r = {};
    try { r = await O.psAdmin(s); } catch (e) { admin.forEach(a => fail.push({ id: a.x.id, msg: e.message })); r = null; }
    if (r) {
      const ok = new Set((Array.isArray(r.ok) ? r.ok : r.ok != null ? [r.ok] : []).map(Number));
      admin.forEach((a, i) => {
        if (!ok.has(i)) return fail.push({ id: a.x.id, msg: '權限不足，沒有清除' });
        done.push(a.x.id);
        if (mode === 'quarantine') idx.push({ id: path.basename(a.qd || qd0) + '_' + i, kind: a.fs ? a.x.kind : a.tn ? 'task' : a.k ? 'run' : a.svcoff ? 'svcoff' : a.x.kind, name: a.x.name, orig: a.x.path, why: a.x.why, time: Date.now(), dir: a.fs ? qd0 : a.qd, file: a.dest, value: a.x.exe, rule: a.port ? a.rule : a.fw || '', reg: a.reg || '', prev: a.x.prev || '', port: a.x.port || 0, svcs: a.x.svcs || [], svcPrev: a.x.svcPrev || {}, netbios: !!a.x.netbios, noRestore: !!(a.svc || a.wmi) });
      });
    }
  }
  writeJson(idxFile(), idx);
  LAST = LAST.filter(x => !done.includes(x.id));
  return { done, fail };
}
function ports() { return LAST_PORTS; }
function quarantine() { return readJson(idxFile(), []).sort((a, b) => b.time - a.time); }
async function restore(qid) {
  const idx = readJson(idxFile(), []); const it = idx.find(x => x.id === qid); if (!it) throw new Error('找不到這個隔離項目');
  if (it.noRestore) throw new Error('服務與 WMI 常駐指令清除後無法還原');
  if (it.kind === 'svcoff') { await O.psAdmin('Set-Service -Name ' + q(it.orig) + ' -StartupType ' + (/^(Auto|Automatic)$/i.test(it.prev) ? 'Automatic' : 'Manual') + ';Start-Service -Name ' + q(it.orig)); purgeEntry(idx, it, false); return true; }
  if (it.kind === 'reg') {
    if (it.reg === 'rdp') await O.psAdmin("Set-ItemProperty -LiteralPath 'HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server' -Name fDenyTSConnections -Value 0;Enable-NetFirewallRule -DisplayGroup 'Remote Desktop'");
    else if (it.reg === 'ra') await O.psAdmin("Set-ItemProperty -LiteralPath 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Remote Assistance' -Name fAllowToGetHelp -Value 1");
    else if (it.reg === 'winrm') await O.psAdmin('Set-Service WinRM -StartupType ' + (/^(Automatic|Manual)$/.test(it.prev) ? it.prev : 'Manual') + ';Start-Service WinRM');
    purgeEntry(idx, it, false); return true; }
  if (it.kind === 'port') {
    const st = m => /^auto/i.test(m) ? 'Automatic' : /^disabled/i.test(m) ? 'Disabled' : 'Manual';
    await O.psAdmin(`Remove-NetFirewallRule -DisplayName ${q(it.rule)} -ErrorAction SilentlyContinue\n`
      + (it.svcs || []).map(n => `try{Set-Service -Name ${q(n)} -StartupType ${st((it.svcPrev || {})[n])};` + (st((it.svcPrev || {})[n]) !== 'Disabled' ? `Start-Service -Name ${q(n)} -ErrorAction SilentlyContinue` : '') + `}catch{}\n`).join('')
      + (it.netbios ? `try{Get-CimInstance Win32_NetworkAdapterConfiguration -Filter 'IPEnabled=true' | ForEach-Object { Invoke-CimMethod -InputObject $_ -MethodName SetTcpipNetbios -Arguments @{TcpipNetbiosOptions=[uint32]0} | Out-Null }}catch{}\n` : ''));
    purgeEntry(idx, it, false); return true; }
  if (it.kind === 'fw') { await O.psAdmin(`Enable-NetFirewallRule -Name ${q(it.rule)}`); purgeEntry(idx, it, false); return true; }
  if (it.kind === 'task') { const xml = path.join(it.dir, 'task.xml'); const tp = it.orig.slice(0, it.orig.lastIndexOf('\\') + 1), tn = it.orig.slice(tp.length);
    const r = await O.ps(`try{ Register-ScheduledTask -Xml (Get-Content -LiteralPath ${q(xml)} -Raw) -TaskPath ${q(tp)} -TaskName ${q(tn)} -ErrorAction Stop | Out-Null; "ok" }catch{ "deny" }`);
    if (r.trim().endsWith('deny')) await O.psAdmin(`Register-ScheduledTask -Xml (Get-Content -LiteralPath ${q(xml)} -Raw) -TaskPath ${q(tp)} -TaskName ${q(tn)} | Out-Null`); }
  else if (it.kind === 'run') { const k = it.orig.slice(0, it.orig.lastIndexOf('\\')), n = it.orig.slice(k.length + 1); await O.ps(`New-ItemProperty -LiteralPath ${q(k)} -Name ${q(n)} -Value ${q(it.value || '')} -Force | Out-Null`); }
  else { fs.mkdirSync(path.dirname(it.orig), { recursive: true }); if (exists(it.orig)) throw new Error('原位置已有同名檔案'); try { fs.renameSync(it.file, it.orig); } catch (e) { if (/EPERM|EACCES/.test(e.code || '')) await O.psAdmin(`Move-Item -LiteralPath ${q(it.file)} -Destination ${q(it.orig)} -Force`); else throw e; } }
  purgeEntry(idx, it, false); return true;
}
function purgeEntry(idx, it, rmFiles) {
  if (rmFiles !== false && it.file) try { fs.rmSync(it.file, { recursive: true, force: true }); } catch (e) {}
  if (it.dir && !idx.some(x => x !== it && x.dir === it.dir)) try { fs.rmSync(it.dir, { recursive: true, force: true }); } catch (e) {}
  writeJson(idxFile(), idx.filter(x => x !== it));
}
function purge(qid) { const idx = readJson(idxFile(), []); const it = idx.find(x => x.id === qid); if (it) purgeEntry(idx, it, true); return true; }
function log() { return readJson(logFile(), []); }
function addLog(e) { const l = readJson(logFile(), []); l.unshift(Object.assign({ time: Date.now() }, e)); writeJson(logFile(), l.slice(0, 300)); }

// ---------- 阻擋：Surge 開著時即時監看下載、桌面、文件與木馬藏匿點，發現確定惡意的檔案就自動隔離 ----------
const pending = new Map();
async function autoBlock(file) {
  try {
    const R = rules(); let st1 = statOf(file); if (!st1 || !st1.isFile()) return;
    await new Promise(r => setTimeout(r, 1500)); const st2 = statOf(file); if (!st2 || st2.size !== st1.size) { pending.delete(file); return watchHit(file); }
    if (/\.(crdownload|part|tmp|download)$/i.test(file)) return;
    const it = await checkFile(file, R, st2);
    if (!it || it.level !== 'bad') return;
    LAST.push(it);
    const r = await act([it.id], 'quarantine');
    const ok = r.done.includes(it.id);
    addLog({ name: it.name, why: it.why, path: file, ok });
    notify({ name: it.name, why: it.why, ok });
  } catch (e) {} finally { pending.delete(file); }
}
function watchHit(file) { if (pending.has(file)) return; pending.set(file, 1); setTimeout(() => autoBlock(file), 300); }
async function iocSweep() {
  try {
    const R = rules();
    for (const c of R.IOC_PATHS) {
      const p = expand(c.path); if (!exists(p)) continue;
      if (c.need && !c.need.some(n => exists(path.join(p, n)))) continue;
      const items = (await scanIocOnly(R)).filter(x => !LAST.some(y => y.id === x.id)); if (!items.length) continue;
      LAST.push(...items);
      const r = await act(items.filter(x => !lc(x.path).startsWith(lc(env('PROGRAMDATA')))).map(x => x.id), 'quarantine');
      items.forEach(x => { const ok = r.done.includes(x.id); addLog({ name: x.name, why: x.why, path: x.path, ok }); notify({ name: x.name, why: x.why, ok, admin: !ok }); });
      break;
    }
  } catch (e) {}
}
async function scanIocOnly(R) {
  const out = [];
  for (const c of R.IOC_PATHS) {
    const p = expand(c.path); const st = statOf(p); if (!st) continue;
    if (c.need) { if (!c.need.some(n => exists(path.join(p, n)))) continue; (c.items || c.need).forEach(n => { const ip = path.join(p, n), s2 = statOf(ip); if (s2) out.push({ id: id(s2.isDirectory() ? 'dir' : 'file', ip), kind: s2.isDirectory() ? 'dir' : 'file', level: 'bad', name: c.name + '：' + n, why: c.why, path: ip }); }); }
    else out.push({ id: id('dir', p), kind: st.isDirectory() ? 'dir' : 'file', level: 'bad', name: c.name, why: c.why, path: p });
  }
  return out;
}
function start() {
  stop();
  for (const d of userDirs()) {
    try { watchers.push(fs.watch(d, { recursive: true }, (ev, f) => { if (f) watchHit(path.join(d, f)); })); } catch (e) {}
  }
  // 暫存資料夾只看 LINE 木馬紀錄與側載檔
  try { const t = os.tmpdir(); watchers.push(fs.watch(t, { recursive: false }, (ev, f) => { if (f && /^(linetraitor|rainmeter\.(bin|dll))$/i.test(f)) setTimeout(iocSweep, 1500); })); } catch (e) {}
  timer = setInterval(iocSweep, 120000); setTimeout(iocSweep, 15000);
}
function stop() { watchers.forEach(w => { try { w.close(); } catch (e) {} }); watchers = []; clearInterval(timer); }
function status() { return { on: watchers.length > 0, dirs: userDirs() }; }

module.exports = { init, scan, act, ports, quarantine, restore, purge, log, start, stop, status };
