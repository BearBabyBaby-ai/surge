// 臨時：在 GitHub 的 Windows 電腦實跑 winget 檢查更新與單個更新
const A = require('../desktop/lib/apps.js');
(async () => {
  A.init({ trash: async () => {}, backupDir: require('os').tmpdir(), selfDir: '' });
  const r = await A._t.startWait('cmd.exe', '/c winget --version > %TEMP%\\wv.txt');
  console.log('winget 版本', require('fs').existsSync(process.env.TEMP + '\\wv.txt') ? require('fs').readFileSync(process.env.TEMP + '\\wv.txt', 'utf8').trim() : '沒有');
  const l = await A.updates();
  console.log('可更新', l.length); l.slice(0, 15).forEach(x => console.log(JSON.stringify(x)));
  const pick = l.find(x => /7zip|Notepad|jqlang|GitHub\.cli|Git\.Git/i.test(x.id)) || l[0];
  if (pick) { console.log('更新', pick.id); const u = await A.upgrade(pick.id); console.log('結果', JSON.stringify(u)); const l2 = await A.updates(); console.log('更新後還在清單', l2.some(x => x.id === pick.id)); }
})().catch(e => { console.log('錯誤', e.stack); });
