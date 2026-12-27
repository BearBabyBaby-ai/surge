// 把共用畫面檔（字型、圖片、檔案總管元件）複製到電腦端
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', '..', 'shared', 'assets', 'www');
const dst = path.join(__dirname, '..', 'www-shared');
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
console.log('copied shared assets');
