// 在 GitHub 的 Windows 電腦上實跑「應用程式移除」：列出、檢查解除安裝指令、找殘留、清除（只清這裡自己建的測試項目）
const fs = require('fs'), os = require('os'), path = require('path');
const A = require('../desktop/lib/apps.js'), O = require('../desktop/lib/optimize.js'), T = A._t;
(async () => {
  A.init({ trash: async () => { throw new Error('測試：不用資源回收筒，改走系統管理員'); }, backupDir: path.join(os.tmpdir(), 'surge-app-bk'), selfDir: '' });
  const l = await A.list();
  console.log('程式數', l.length, '市集', l.filter(a => a.type === 'store').length);
  l.slice(0, 12).forEach(a => console.log(a.type, '|', a.name, '|', a.ver, '|', a.pub, '|', a.loc, '|', a.size, '|', a.date, '|', a.icon, '|', JSON.stringify(T.uninstallCmd(a))));
  let miss = 0; l.filter(a => a.type === 'win').forEach(a => { const c = T.uninstallCmd(a); if (!c.exe || !fs.existsSync(c.exe)) { miss++; console.log('找不到解除安裝程式', a.name, '|', a.un); } });
  console.log('找不到解除安裝程式的數量', miss);
  for (const a of l.slice(0, 3)) console.log('exists', a.name, await A.exists(a.id));
  for (const a of l.filter(a => a.type === 'win').slice(0, 8)) { const r = await A.scan(a.id); console.log('scan', a.name, JSON.stringify(r.items.map(i => [i.kind, i.path, i.size || 0]))); }
  const sa = l.find(a => a.type === 'store'); if (sa) { const r = await A.scan(sa.id); console.log('scan 市集', sa.name, JSON.stringify(r.items)); }
  console.log('startWait', JSON.stringify(await T.startWait(path.join(process.env.SystemRoot, 'System32', 'cmd.exe'), '/c exit 0')));
  // 建測試殘留
  const pd = path.join(process.env.ProgramData, 'SurgeTestApp'), ad = path.join(process.env.APPDATA, 'SurgeTestApp');
  fs.mkdirSync(pd, { recursive: true }); fs.writeFileSync(path.join(pd, 'a.txt'), 'x'); fs.mkdirSync(ad, { recursive: true }); fs.writeFileSync(path.join(ad, '中文.txt'), 'x');
  await O.ps("New-Item -Path 'HKCU:\\Software\\SurgeTestApp' -Force | Out-Null; New-Item -Path 'HKLM:\\SOFTWARE\\SurgeTestApp' -Force | Out-Null; Register-ScheduledTask -TaskName 'SurgeTestAppUpdate' -Action (New-ScheduledTaskAction -Execute 'C:\\ProgramData\\SurgeTestApp\\up.exe') -Force | Out-Null");
  T.setLast(l.concat([{ id: 'w:test', type: 'win', key: 'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SurgeTestApp', name: 'SurgeTestApp 1.2.3', pub: 'Surge Test', loc: pd, un: '', icon: '', size: 0, date: '', msi: false }]));
  const r = await A.scan('w:test'); console.log('測試殘留', JSON.stringify(r.items.map(i => [i.kind, i.path, i.admin])));
  const c = await A.clean(r.items); console.log('清除結果', JSON.stringify(c));
  const left = await O.ps("[pscustomobject]@{hkcu=(Test-Path 'HKCU:\\Software\\SurgeTestApp');hklm=(Test-Path 'HKLM:\\SOFTWARE\\SurgeTestApp');task=[bool](Get-ScheduledTask -TaskName 'SurgeTestAppUpdate' -ErrorAction SilentlyContinue)} | ConvertTo-Json -Compress");
  console.log('清除後還在', left.trim(), 'pd', fs.existsSync(pd), 'ad', fs.existsSync(ad), '備份', c.backup && fs.readdirSync(c.backup));
})().catch(e => { console.log('錯誤', e.stack); process.exitCode = 1; });
