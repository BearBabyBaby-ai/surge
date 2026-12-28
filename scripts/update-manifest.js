// 產生線上更新清單 update/web.json（每次改畫面檔或功能邏輯後執行，跟著推上 GitHub）
// 底層（電腦 main.js、lib、preload；手機 Java）有改時，要先把 desktop/package.json 的 surgeNative、Updater.java 的 NATIVE 加一
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const R = path.join(__dirname, '..');
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function walk(d, base, out) {
  for (const n of fs.readdirSync(d).sort()) {
    const f = path.join(d, n), rel = base ? base + '/' + n : n;
    if (fs.statSync(f).isDirectory()) walk(f, rel, out); else out.push(rel);
  }
  return out;
}
const pkg = JSON.parse(fs.readFileSync(path.join(R, 'desktop/package.json'), 'utf8'));
const desktop = { native: pkg.surgeNative || 1, version: pkg.version, src: { renderer: 'desktop/renderer/', shared: 'shared/assets/www/' }, files: {} };
for (const f of walk(path.join(R, 'desktop/renderer'), '', [])) desktop.files['renderer/' + f] = sha(path.join(R, 'desktop/renderer', f));
for (const f of walk(path.join(R, 'shared/assets/www'), '', [])) desktop.files['shared/' + f] = sha(path.join(R, 'shared/assets/www', f));
const gradle = fs.readFileSync(path.join(R, 'android/app/build.gradle'), 'utf8');
const upd = fs.readFileSync(path.join(R, 'android/app/src/main/java/io/github/bearbabybaby_ai/surge/Updater.java'), 'utf8');
const phone = { native: +upd.match(/static final int NATIVE = (\d+)/)[1], version: gradle.match(/versionName '([^']+)'/)[1], files: {} };
for (const [dir, repo] of [['android/app/src/main/assets/www', 'android/app/src/main/assets/www/'], ['shared/assets/www', 'shared/assets/www/']])
  for (const f of walk(path.join(R, dir), '', [])) phone.files['www/' + f] = [sha(path.join(R, dir, f)), repo + f];
fs.mkdirSync(path.join(R, 'update'), { recursive: true });
fs.writeFileSync(path.join(R, 'update/web.json'), JSON.stringify({ desktop, phone }, null, 1) + '\n');
console.log('desktop', desktop.version, Object.keys(desktop.files).length, 'files; phone', phone.version, Object.keys(phone.files).length, 'files');
