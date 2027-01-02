// PDF 工具的電腦端底層：存檔（不覆蓋）、印表機清單、列印。列印用的暫存頁面印完就刪
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { BrowserWindow, app } = require('electron');
const O = require('./optimize');
const F = require('./fsops');

const clean = n => String(n || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+$/, '_').slice(0, 180);
async function save(dir, sub, name, buf, fresh) {
  let d = dir;
  sub = clean(sub);
  if (sub) d = fresh ? F.unique(dir, sub) : path.join(dir, sub);
  await fsp.mkdir(d, { recursive: true });
  const f = F.unique(d, clean(name));
  try { await fsp.writeFile(f, Buffer.from(buf), { flag: 'wx' }); } catch (e) {
    if (e.code !== 'EEXIST') await fsp.rm(f, { force: true }).catch(() => {});
    throw new Error(e.code === 'ENOSPC' ? '磁碟空間不足，沒有存檔' : ['EPERM', 'EACCES', 'EROFS'].includes(e.code) ? '這個資料夾不能存檔：' + d : '存檔失敗：' + e.message);
  }
  return f;
}

// 紙張、單雙面、彩色要問 Windows 的印表機驅動（Electron 沒有提供）
let caps = null;
async function readCaps() {
  const r = await O.psJson(`Add-Type -AssemblyName System.Drawing; $w=@{}; Get-CimInstance Win32_Printer | ForEach-Object { $w[$_.Name]=$_ };
    @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters | ForEach-Object { $s=New-Object System.Drawing.Printing.PrinterSettings; $s.PrinterName=$_; $i=$w["$_"];
      [pscustomobject]@{ name="$_"; duplex=$s.CanDuplex; color=$s.SupportsColor; offline=[bool]$i.WorkOffline; driver=[string]$i.DriverName; papers=@($s.PaperSizes | Where-Object { $_.Width -gt 0 } | ForEach-Object { [string]$_.Width+'x'+$_.Height }) } })`, 25000);
  const m = {};
  [].concat(r && r.value || r || []).forEach(x => { m[x.name] = x; });
  return m;
}
const VIRTUAL = /(print to pdf|xps document|onenote|fax|傳真)/i;
async function list(win, force) {
  const ps = await win.webContents.getPrintersAsync();
  if (force) caps = null;
  if (!caps && process.platform === 'win32') { try { caps = await readCaps(); } catch (e) { caps = null; } }
  const out = ps.map(p => {
    const c = (caps || {})[p.name] || {};
    return { uri: p.name, name: p.displayName || p.name, model: (c.driver || '') + ' ' + (p.description || ''), def: !!p.isDefault, duplex: !!c.duplex, color: c.color !== false, offline: !!c.offline,
      papers: [].concat(c.papers || []).map(s => s.split('x').map(v => v / 100 * 25.4)), virtual: VIRTUAL.test(p.name),
      note: [p.isDefault ? '系統預設' : '', c.offline ? '離線' : '', c.color === false ? '只能黑白' : ''].filter(Boolean).join('｜') || '已安裝的印表機' };
  });
  return out.sort((a, b) => a.virtual - b.virtual);
}

const jobs = {};
async function begin() {
  const id = 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  jobs[id] = await fsp.mkdtemp(path.join(os.tmpdir(), 'surge-print-'));
  return id;
}
const dirOf = id => { if (!jobs[id]) throw new Error('列印工作不存在'); return jobs[id]; };
async function page(id, n, buf) { await fsp.writeFile(path.join(dirOf(id), (n | 0) + '.jpg'), Buffer.from(buf)); return true; }
async function end(id) { const d = jobs[id]; if (!d) return true; delete jobs[id]; await fsp.rm(d, { recursive: true, force: true }).catch(() => {}); return true; }

/** 一頁一張紙的列印畫面；頁面已經畫好整張紙的內容 */
function html(o) {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const w = +o.w, h = +o.h;
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' + esc(o.title || 'Surge') + '</title><style>@page{size:' + w + 'mm ' + h + 'mm;margin:0}html,body{margin:0;padding:0;background:#fff}' +
    '.p{width:' + w + 'mm;height:' + (h - 0.2).toFixed(2) + 'mm;overflow:hidden;break-after:page}.p:last-child{break-after:auto}img{display:block;width:' + w + 'mm;height:' + h + 'mm}</style></head><body>' +
    o.order.map(n => '<div class="p">' + (n ? '<img src="' + (n | 0) + '.jpg">' : '') + '</div>').join('') + '</body></html>';
}
function options(o) {
  return { silent: true, deviceName: o.printer, printBackground: true, color: !!o.color, copies: 1, landscape: false, scaleFactor: 100, margins: { marginType: 'none' },
    duplexMode: o.duplex ? 'longEdge' : 'simplex', pageSize: { width: Math.round(o.w * 1000), height: Math.round(o.h * 1000) }, dpi: { horizontal: 300, vertical: 300 } };
}
async function go(id, o) {
  const d = dirOf(id), f = path.join(d, 'print.html');
  await fsp.writeFile(f, html(o));
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true } });
  try {
    await w.loadFile(f);
    await w.webContents.executeJavaScript('Promise.all([...document.images].map(i=>i.decode().catch(()=>{})))');
    await new Promise((res, rej) => w.webContents.print(options(o), (ok, why) => ok ? res() : rej(new Error(/cancel/i.test(why) ? '列印已取消' : '印表機沒有接受列印，請確認印表機已開機、連線正常（' + (why || '未知原因') + '）'))));
  } finally { w.destroy(); }
  return '已送到「' + (o.name || o.printer) + '」';
}
app.on('will-quit', () => { for (const d of Object.values(jobs)) try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} });
module.exports = { save, list, begin, page, go, end, html, options };
