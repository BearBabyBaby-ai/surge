// 電腦優化：依 Windows 版本與硬體提供清理、加速、網路加速
const { execFile } = require('child_process');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const dns = require('dns');

const isWin = process.platform === 'win32';
const PS = isWin ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'pwsh';

// 執行一段 PowerShell，回傳文字（UTF-8）
function ps(script, timeout = 60000) {
  return new Promise((res, rej) => {
    const full = '[Console]::OutputEncoding=[Text.Encoding]::UTF8;$ProgressPreference="SilentlyContinue";$ErrorActionPreference="SilentlyContinue";' + script;
    const enc = Buffer.from(full, 'utf16le').toString('base64');
    execFile(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { windowsHide: true, timeout, maxBuffer: 32 * 1024 * 1024 }, (err, out, errOut) => {
      if (err && !out) return rej(new Error((errOut || err.message || '').toString().trim() || '執行失敗'));
      res((out || '').toString());
    });
  });
}
async function psJson(script, timeout) {
  const out = await ps(script + ' | ConvertTo-Json -Depth 5 -Compress', timeout);
  const t = out.trim();
  if (!t) return null;
  return JSON.parse(t);
}

// 以系統管理員身分執行（會跳出 Windows 的權限確認視窗），回傳腳本寫出的 JSON
async function psAdmin(script, timeout = 300000) {
  const dir = path.join(os.tmpdir(), 'surge-opt');
  await fsp.mkdir(dir, { recursive: true });
  const id = Date.now() + '_' + Math.random().toString(36).slice(2, 8);
  const file = path.join(dir, id + '.ps1');
  const out = path.join(dir, id + '.json');
  const body = '$ProgressPreference="SilentlyContinue";$ErrorActionPreference="SilentlyContinue";$R=@{};\n' + script +
    '\n$R | ConvertTo-Json -Depth 5 -Compress | Out-File -LiteralPath \'' + out.replace(/'/g, "''") + '\' -Encoding UTF8';
  await fsp.writeFile(file, '\ufeff' + body, 'utf8');
  const launcher = 'try{$p=Start-Process -FilePath "' + PS + '" -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList @("-NoProfile","-ExecutionPolicy","Bypass","-File",\'"' + file.replace(/'/g, "''") + '"\');"ok"}catch{"cancel"}';
  const r = (await ps(launcher, timeout)).trim();
  try {
    if (r.endsWith('cancel')) throw new Error('沒有取得系統管理員權限，這一項沒有執行');
    let txt = '';
    try { txt = (await fsp.readFile(out, 'utf8')).replace(/^\ufeff/, '').trim(); } catch (e) {}
    return txt ? JSON.parse(txt) : {};
  } finally { fsp.unlink(file).catch(() => {}); fsp.unlink(out).catch(() => {}); }
}

// ---------- 系統資訊 ----------
async function info() {
  if (!isWin) return { supported: false, name: os.type() + ' ' + os.release() };
  const j = await psJson(`
$cv=Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'
$os=Get-CimInstance Win32_OperatingSystem
$cpu=(Get-CimInstance Win32_Processor | Select-Object -First 1).Name
$c=Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
$media='';try{$dn=(Get-Partition -DriveLetter C | Get-Disk).Number;$pd=Get-PhysicalDisk | Where-Object {$_.DeviceId -eq "$dn"} | Select-Object -First 1;$media="$($pd.MediaType)"}catch{}
$scheme=(powercfg /getactivescheme) -join ' '
$ov='';try{$ov=(Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power\\User\\PowerSchemes').ActiveOverlayAcPowerScheme}catch{}
[pscustomobject]@{product="$($cv.ProductName)";edition="$($cv.EditionID)";display="$($cv.DisplayVersion)";release="$($cv.ReleaseId)";build="$($cv.CurrentBuild)";ubr="$($cv.UBR)";caption="$($os.Caption)";arch="$($os.OSArchitecture)";
 ramTotal=[double]$os.TotalVisibleMemorySize*1024;ramFree=[double]$os.FreePhysicalMemory*1024;cpu="$cpu";cTotal=[double]$c.Size;cFree=[double]$c.FreeSpace;media=$media;scheme=$scheme;overlay="$ov"}`);
  const build = parseInt(j.build, 10) || 0;
  const win11 = build >= 22000;
  const ver = j.display || j.release || '';
  let ed = (j.caption || '').replace(/^Microsoft\s+/i, '').replace(/Windows\s+1[01]\s*/i, '').trim();
  const guid = ((j.scheme || '').match(/[0-9a-f]{8}-[0-9a-f-]{27}/i) || [''])[0].toLowerCase();
  const schemeName = ((j.scheme || '').match(/\(([^)]+)\)\s*\*?\s*$/) || ['', ''])[1];
  const media = /SSD/i.test(j.media) || j.media === '4' ? 'SSD' : (/HDD/i.test(j.media) || j.media === '3' ? 'HDD' : '');
  return {
    supported: true, win11, build, ubr: j.ubr, version: ver, edition: ed, arch: j.arch,
    name: 'Windows ' + (win11 ? '11' : '10') + (ed ? ' ' + ed : '') + (ver ? ' ' + ver : ''),
    buildText: build + (j.ubr ? '.' + j.ubr : ''),
    cpu: (j.cpu || '').replace(/\s+/g, ' ').trim(), ramTotal: j.ramTotal, ramFree: j.ramFree,
    cTotal: j.cTotal, cFree: j.cFree, media,
    power: { guid, name: schemeName, overlay: (j.overlay || '').toLowerCase() }
  };
}

// ---------- 清理 ----------
const env = k => process.env[k] || '';
function browserCacheDirs() {
  const L = env('LOCALAPPDATA'); const out = [];
  const roots = [path.join(L, 'Google', 'Chrome', 'User Data'), path.join(L, 'Microsoft', 'Edge', 'User Data'), path.join(L, 'BraveSoftware', 'Brave-Browser', 'User Data')];
  for (const r of roots) {
    let profs = [];
    try { profs = fs.readdirSync(r).filter(n => n === 'Default' || /^Profile \d+$/.test(n)); } catch (e) { continue; }
    for (const p of profs) for (const c of ['Cache', 'Code Cache', 'GPUCache', path.join('Service Worker', 'CacheStorage')]) out.push(path.join(r, p, c));
  }
  return out;
}
function cleanItems() {
  const W = env('SystemRoot') || 'C:\\Windows';
  return [
    { id: 'utemp', label: '使用者暫存檔', desc: '程式用完沒刪的暫存', dirs: [os.tmpdir()], admin: false, def: true },
    { id: 'wtemp', label: 'Windows 暫存檔', desc: '系統暫存資料夾', dirs: [path.join(W, 'Temp')], admin: true, def: true },
    { id: 'wu', label: 'Windows 更新暫存', desc: '已安裝完的更新下載檔', dirs: [path.join(W, 'SoftwareDistribution', 'Download')], admin: true, def: true },
    { id: 'browser', label: '瀏覽器快取', desc: 'Chrome、Edge、Brave 的快取，登入狀態不受影響', dirs: browserCacheDirs(), admin: false, def: true },
    { id: 'wer', label: '錯誤報告與記錄', desc: '當機回報與系統記錄的舊檔', dirs: [path.join(env('ProgramData') || 'C:\\ProgramData', 'Microsoft', 'Windows', 'WER', 'ReportArchive'), path.join(env('ProgramData') || 'C:\\ProgramData', 'Microsoft', 'Windows', 'WER', 'ReportQueue'), path.join(env('LOCALAPPDATA'), 'CrashDumps')], admin: true, def: true },
    { id: 'recycle', label: '資源回收筒', desc: '清空後就無法還原', dirs: [], admin: false, def: false }
  ];
}
async function dirSize(d, deadline) {
  let size = 0, count = 0;
  const stack = [d];
  while (stack.length) {
    if (Date.now() > deadline) break;
    const cur = stack.pop(); let ents;
    try { ents = await fsp.readdir(cur, { withFileTypes: true }); } catch (e) { continue; }
    for (const e of ents) {
      const p = path.join(cur, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) stack.push(p);
      else { try { const s = await fsp.stat(p); size += s.size; count++; } catch (er) {} }
    }
  }
  return { size, count };
}
async function cleanScan() {
  if (!isWin) return [];
  const items = cleanItems(); const out = [];
  for (const it of items) {
    let size = 0, count = 0;
    if (it.id === 'recycle') {
      try { const j = await psJson('$s=New-Object -ComObject Shell.Application;$b=$s.NameSpace(10);$t=0;$n=0;foreach($i in $b.Items()){$t+=[double]$i.ExtendedProperty("Size");$n++};[pscustomobject]@{size=$t;count=$n}'); size = j ? j.size || 0 : 0; count = j ? j.count || 0 : 0; } catch (e) {}
    } else {
      const dl = Date.now() + 15000;
      for (const d of it.dirs) { const r = await dirSize(d, dl); size += r.size; count += r.count; }
    }
    out.push({ id: it.id, label: it.label, desc: it.desc, admin: it.admin, def: it.def, size, count });
  }
  return out;
}
// 刪掉資料夾裡的內容（保留資料夾本身，鎖住的檔案略過）
async function emptyDir(d) {
  let freed = 0, ents;
  try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch (e) { return 0; }
  for (const e of ents) {
    const p = path.join(d, e.name);
    try {
      if (e.isDirectory() && !e.isSymbolicLink()) { freed += (await dirSize(p, Date.now() + 5000)).size; await fsp.rm(p, { recursive: true, force: true, maxRetries: 0 }); }
      else { const s = await fsp.stat(p); await fsp.unlink(p); freed += s.size; }
    } catch (er) {}
  }
  return freed;
}
async function cleanRun(ids) {
  if (!isWin) throw new Error('只支援 Windows');
  const items = cleanItems().filter(i => ids.includes(i.id));
  let freed = 0; const notes = [];
  for (const it of items.filter(i => !i.admin && i.id !== 'recycle')) for (const d of it.dirs) freed += await emptyDir(d);
  if (items.some(i => i.id === 'recycle')) {
    try { const before = (await cleanScan()).find(x => x.id === 'recycle'); await ps('Clear-RecycleBin -Force -ErrorAction SilentlyContinue'); freed += before ? before.size : 0; } catch (e) {}
  }
  const adm = items.filter(i => i.admin);
  if (adm.length) {
    const dirs = [].concat(...adm.map(i => i.dirs));
    const list = dirs.map(d => "'" + d.replace(/'/g, "''") + "'").join(',');
    const script = `$t=0;$wu=${adm.some(i => i.id === 'wu') ? '$true' : '$false'}
if($wu){Stop-Service wuauserv -Force;Stop-Service bits -Force}
foreach($d in @(${list})){ if(Test-Path -LiteralPath $d){ Get-ChildItem -LiteralPath $d -Force | ForEach-Object { $s=0; if($_.PSIsContainer){ $s=(Get-ChildItem -LiteralPath $_.FullName -Recurse -Force -File | Measure-Object Length -Sum).Sum } else { $s=$_.Length }; Remove-Item -LiteralPath $_.FullName -Recurse -Force; if(-not (Test-Path -LiteralPath $_.FullName)){ $t+=[double]$s } } } }
if($wu){Start-Service bits;Start-Service wuauserv}
$R.freed=$t`;
    try { const r = await psAdmin(script); freed += r.freed || 0; } catch (e) { notes.push(e.message); }
  }
  return { freed, notes };
}

// ---------- 開機啟動程式 ----------
const RUN = [
  { hive: 'HKCU', key: 'Software\\Microsoft\\Windows\\CurrentVersion\\Run', appr: 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run', admin: false },
  { hive: 'HKLM', key: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run', appr: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run', admin: true },
  { hive: 'HKLM', key: 'SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run', appr: 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32', admin: true }
];
async function startupList() {
  if (!isWin) return [];
  const j = await psJson(`
$o=@()
$defs=@(${RUN.map(r => `@('${r.hive}','${r.key}','${r.appr}',$${r.admin})`).join(',')})
foreach($d in $defs){ $k="$($d[0]):\\$($d[1])"; $a="$($d[0]):\\$($d[2])"
 if(Test-Path $k){ $p=Get-ItemProperty $k; $ap=$null; if(Test-Path $a){$ap=Get-ItemProperty $a}
  foreach($n in $p.PSObject.Properties){ if($n.Name -like 'PS*'){continue}; $on=$true; if($ap -and $ap.PSObject.Properties[$n.Name]){ $b=$ap.($n.Name); if($b -and ($b[0] -band 1)){ $on=$false } }
   $o+=[pscustomobject]@{name=$n.Name;cmd="$($n.Value)";hive=$d[0];appr=$d[2];kind='reg';admin=$d[3];on=$on} } } }
$sf=@(@([Environment]::GetFolderPath('Startup'),'HKCU',$false),@([Environment]::GetFolderPath('CommonStartup'),'HKLM',$true))
foreach($s in $sf){ if(Test-Path $s[0]){ $ak="$($s[1]):\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder"; $ap=$null; if(Test-Path $ak){$ap=Get-ItemProperty $ak}
 Get-ChildItem -LiteralPath $s[0] -File | Where-Object {$_.Name -ne 'desktop.ini'} | ForEach-Object { $on=$true; if($ap -and $ap.PSObject.Properties[$_.Name]){ $b=$ap.($_.Name); if($b -and ($b[0] -band 1)){ $on=$false } }
  $o+=[pscustomobject]@{name=$_.Name;cmd=$_.FullName;hive=$s[1];appr='Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder';kind='folder';admin=$s[2];on=$on} } } }
@($o)`);
  const arr = Array.isArray(j) ? j : (j ? [j] : []);
  return arr.map(x => ({ name: x.name.replace(/\.lnk$/i, ''), raw: x.name, cmd: x.cmd, hive: x.hive, appr: x.appr, kind: x.kind, admin: !!x.admin, on: !!x.on }));
}
// 跟工作管理員一樣用 StartupApproved 停用／啟用，不刪除任何東西
async function startupSet(item, on) {
  const bytes = on ? '02,00,00,00,00,00,00,00,00,00,00,00' : '03,00,00,00,00,00,00,00,00,00,00,00';
  const key = item.hive + ':\\' + item.appr;
  const script = `$k='${key.replace(/'/g, "''")}'; if(-not (Test-Path $k)){ New-Item -Path $k -Force | Out-Null }
New-ItemProperty -Path $k -Name '${item.raw.replace(/'/g, "''")}' -PropertyType Binary -Value ([byte[]](${bytes.split(',').map(b => '0x' + b).join(',')})) -Force | Out-Null`;
  if (item.admin) await psAdmin(script + '\n$R.ok=$true'); else await ps(script);
  return true;
}

// ---------- 電源 ----------
const PLAN = { balanced: '381b4222-f694-41f0-9685-ff5bb260df2e', high: '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c' };
const OVERLAY = { best: 'ded574b5-45a0-4f42-8737-46345c09c238', balanced: '00000000-0000-0000-0000-000000000000' };
async function powerSet(mode, win11) {
  if (!isWin) throw new Error('只支援 Windows');
  if (mode === 'best') {
    // Windows 10／11 都先切高效能計畫（沒有就從範本複製一份），Windows 11 再把電源模式調成最佳效能
    await ps(`$l=(powercfg /list) -join ' '; if($l -notmatch '${PLAN.high}'){ powercfg -duplicatescheme ${PLAN.high} ${PLAN.high} | Out-Null }; powercfg /setactive ${PLAN.high}${win11 ? `; powercfg /overlaysetactive ${OVERLAY.best}` : ''}`);
  } else {
    await ps(`powercfg /setactive ${PLAN.balanced}${win11 ? `; powercfg /overlaysetactive ${OVERLAY.balanced}` : ''}`);
  }
  return true;
}

// ---------- 視覺效果 ----------
async function visualGet() {
  if (!isWin) return { lite: false };
  const j = await psJson(`$t=(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize').EnableTransparency; $m=(Get-ItemProperty 'HKCU:\\Control Panel\\Desktop\\WindowMetrics').MinAnimate; $a=(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced').TaskbarAnimations; [pscustomobject]@{t="$t";m="$m";a="$a"}`);
  return { lite: j && j.t === '0' && j.m === '0' && j.a === '0' };
}
async function visualSet(lite) {
  const v = lite ? 0 : 1;
  await ps(`Set-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize' -Name EnableTransparency -Value ${v} -Type DWord
Set-ItemProperty 'HKCU:\\Control Panel\\Desktop\\WindowMetrics' -Name MinAnimate -Value '${v}' -Type String
Set-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced' -Name TaskbarAnimations -Value ${v} -Type DWord`);
  return true;
}

// ---------- 磁碟最佳化（SSD 做 TRIM、傳統硬碟做重組） ----------
async function diskOptimize(media) {
  const cmd = media === 'HDD' ? 'Optimize-Volume -DriveLetter C -Defrag' : 'Optimize-Volume -DriveLetter C -ReTrim';
  await psAdmin(cmd + '\n$R.ok=$true', 3 * 3600 * 1000);
  return true;
}

// ---------- 網路 ----------
async function netInfo() {
  if (!isWin) return { adapters: [] };
  const j = await psJson(`
$a=@(Get-NetAdapter | Where-Object {$_.Status -eq 'Up' -and -not $_.Virtual} | ForEach-Object { $d=(Get-DnsClientServerAddress -InterfaceIndex $_.ifIndex -AddressFamily IPv4).ServerAddresses; $cfg=Get-NetIPInterface -InterfaceIndex $_.ifIndex -AddressFamily IPv4; [pscustomobject]@{index=$_.ifIndex;name=$_.Name;desc=$_.InterfaceDescription;speed="$($_.LinkSpeed)";dns=@($d);dhcp="$($cfg.Dhcp)";wifi=($_.PhysicalMediaType -match '802.11')} })
$tune=''; try{ $tune="$((Get-NetTCPSetting -SettingName Internet).AutoTuningLevelLocal)" }catch{}
$do=''; try{ $do="$((Get-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization').DODownloadMode)" }catch{}
[pscustomobject]@{adapters=$a;tune=$tune;doMode=$do}`);
  const ad = j && j.adapters ? (Array.isArray(j.adapters) ? j.adapters : [j.adapters]) : [];
  return {
    adapters: ad.map(x => ({ index: x.index, name: x.name, desc: x.desc, speed: x.speed, dns: Array.isArray(x.dns) ? x.dns : (x.dns ? [x.dns] : []), wifi: !!x.wifi })),
    tune: j ? j.tune : '', p2pOff: j ? j.doMode === '0' || j.doMode === '99' || j.doMode === '100' : false
  };
}
const DNS_LIST = [
  { name: 'Cloudflare', ip: ['1.1.1.1', '1.0.0.1'] },
  { name: 'Google', ip: ['8.8.8.8', '8.8.4.4'] },
  { name: '中華電信 HiNet', ip: ['168.95.1.1', '168.95.192.1'] },
  { name: 'TWNIC Quad101', ip: ['101.101.101.101', '101.102.103.104'] },
  { name: 'Quad9', ip: ['9.9.9.9', '149.112.112.112'] }
];
const TEST_HOSTS = ['www.google.com', 'www.youtube.com', 'www.facebook.com', 'line.me', 'shopee.tw', 'www.yahoo.com.tw'];
function timeResolve(server, host) {
  return new Promise(res => {
    const r = new dns.promises.Resolver({ timeout: 2000, tries: 1 });
    r.setServers([server]);
    const t = process.hrtime.bigint();
    r.resolve4(host + '.').then(() => res(Number(process.hrtime.bigint() - t) / 1e6)).catch(() => res(null));
  });
}
async function dnsTest(current) {
  const list = DNS_LIST.slice();
  const cur = (current || []).filter(ip => /^\d+\.\d+\.\d+\.\d+$/.test(ip) && !list.some(x => x.ip.includes(ip)));
  if (cur.length) list.unshift({ name: '目前使用', ip: cur, current: true });
  const out = [];
  for (const d of list) {
    const times = [];
    for (const h of TEST_HOSTS) { const ms = await timeResolve(d.ip[0], h); if (ms != null) times.push(ms); }
    times.sort((a, b) => a - b);
    const ok = times.length;
    const med = ok ? times[Math.floor(ok / 2)] : null;
    out.push({ name: d.name, ip: d.ip, current: !!d.current || (current || []).includes(d.ip[0]), ms: med, ok, total: TEST_HOSTS.length });
  }
  return out;
}
async function dnsSet(indexes, servers) {
  const idx = indexes.map(n => parseInt(n, 10)).filter(n => n > 0).join(',');
  const script = servers && servers.length
    ? `foreach($i in @(${idx})){ Set-DnsClientServerAddress -InterfaceIndex $i -ServerAddresses @(${servers.map(s => "'" + s + "'").join(',')}) }; Clear-DnsClientCache; $R.ok=$true`
    : `foreach($i in @(${idx})){ Set-DnsClientServerAddress -InterfaceIndex $i -ResetServerAddresses }; Clear-DnsClientCache; $R.ok=$true`;
  await psAdmin(script);
  return true;
}
async function dnsFlush() { await ps('Clear-DnsClientCache; ipconfig /flushdns | Out-Null'); return true; }
async function tcpTune() { await psAdmin('netsh int tcp set global autotuninglevel=normal | Out-Null; $R.ok=$true'); return true; }
async function p2pSet(off) {
  const k = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization';
  await psAdmin(off
    ? `if(-not (Test-Path '${k}')){ New-Item -Path '${k}' -Force | Out-Null }; New-ItemProperty -Path '${k}' -Name DODownloadMode -PropertyType DWord -Value 0 -Force | Out-Null; $R.ok=$true`
    : `Remove-ItemProperty -Path '${k}' -Name DODownloadMode -Force; $R.ok=$true`);
  return true;
}

module.exports = { ps, psJson, psAdmin, dirSize, info, cleanScan, cleanRun, startupList, startupSet, powerSet, visualGet, visualSet, diskOptimize, netInfo, dnsTest, dnsSet, dnsFlush, tcpTune, p2pSet };
