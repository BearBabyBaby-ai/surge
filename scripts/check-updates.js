// 臨時：在 GitHub 的 Windows 電腦實跑 winget 檢查更新與單個更新
const A = require('../desktop/lib/apps.js'), O = require('../desktop/lib/optimize.js');
(async () => {
  A.init({ trash: async () => {}, backupDir: require('os').tmpdir(), selfDir: '' });
  console.log('裝舊版 7-Zip 23.01：', (await O.ps('winget install --id 7zip.7zip --version 23.01 --exact --source winget --silent --accept-package-agreements --accept-source-agreements --disable-interactivity 2>&1 | Select-Object -Last 3 | Out-String', 600000)).trim().slice(-300));
  const raw = await O.ps('winget upgrade --source winget --disable-interactivity 2>&1 | Out-String -Width 4096', 180000);
  console.log('原始輸出：\n' + raw.split(/\r?\n/).map(l => l.split('\r').pop()).filter(Boolean).slice(0, 25).join('\n'));
  const l = await A.updates();
  console.log('可更新', l.length); l.slice(0, 15).forEach(x => console.log(JSON.stringify(x)));
  const pick = l.find(x => x.id === '7zip.7zip') || l[0];
  if (pick) { console.log('更新', pick.id); const u = await A.upgrade(pick.id); console.log('結果', JSON.stringify(u)); const l2 = await A.updates(); console.log('更新後還在清單', l2.some(x => x.id === pick.id)); }
})().catch(e => { console.log('錯誤', e.stack); });
