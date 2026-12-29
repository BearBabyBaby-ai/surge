// 產生新版安裝檔清單 update/installer.json（交付簽章安裝檔、放進 download 後執行，跟著推上 GitHub）
// 電腦端與手機端開啟時讀這份清單，有比自己新的版本就背景下載、核對 SHA-256 後安裝
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const R = path.join(__dirname, '..'), D = path.join(R, 'download');
const info = f => { const b = fs.readFileSync(path.join(D, f)); return { file: f, sha256: crypto.createHash('sha256').update(b).digest('hex'), size: b.length }; };
const ver = f => (f.match(/_(\d+(?:\.\d+)+)\.(exe|apk)$/) || [])[1];
const cmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
const pick = re => fs.readdirSync(D).filter(f => re.test(f) && ver(f)).sort((a, b) => cmp(ver(b), ver(a)))[0];
const main = pick(/^Surge_電腦版_.*\.exe$/), outdoor = pick(/^Surge_電腦外出版_.*\.exe$/), apk = pick(/^Surge_手機版_.*\.apk$/);
if (ver(main) !== ver(outdoor)) throw new Error('電腦版和外出版版本不同：' + main + '、' + outdoor);
const out = { desktop: { version: ver(main), main: info(main), outdoor: info(outdoor) } };
if (apk) {
  const gradle = fs.readFileSync(path.join(R, 'android/app/build.gradle'), 'utf8');
  const vn = gradle.match(/versionName '([^']+)'/)[1], vc = +gradle.match(/versionCode (\d+)/)[1];
  out.phone = Object.assign({ version: ver(apk), versionCode: ver(apk) === vn ? vc : 0 }, info(apk));
  if (!out.phone.versionCode) throw new Error('手機 APK 版本 ' + ver(apk) + ' 跟 build.gradle 的 ' + vn + ' 不同，versionCode 對不起來');
}
fs.writeFileSync(path.join(R, 'update/installer.json'), JSON.stringify(out, null, 1) + '\n');
console.log('desktop', out.desktop.version, out.phone ? 'phone ' + out.phone.version + ' (' + out.phone.versionCode + ')' : '');
