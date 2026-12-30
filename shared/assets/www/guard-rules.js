/* Surge 防護：問題檔案／駭客檔案的判斷規則（手機、電腦共用；跟著線上更新）
   bad＝確定惡意或釣魚，會自動阻擋（隔離）；sus＝可疑，由使用者決定隔離或刪除。 */
(function (root) {
  // 已知木馬藏匿點（LINE 木馬 LineTraitor 等）：路徑用環境變數開頭，%TEMP%、%LOCALAPPDATA%、%PROGRAMDATA%
  const IOC_PATHS = [
    { path: '%TEMP%\\LineTraitor', name: 'LINE 木馬紀錄（LineTraitor）', why: 'LINE 木馬偷取聊天金鑰的紀錄資料夾（log、e2ee_keypack.json、edb_key.txt）' },
    { path: '%LOCALAPPDATA%\\Temp\\LineTraitor', name: 'LINE 木馬紀錄（LineTraitor）', why: 'LINE 木馬偷取聊天金鑰的紀錄資料夾（log、e2ee_keypack.json、edb_key.txt）' },
    // 真正的 OneDrive 不會在 ProgramData\Microsoft OneDrive\setup 放這些東西（官方只有 logs）
    { path: '%PROGRAMDATA%\\Microsoft OneDrive\\setup', name: '冒充 OneDrive 的病毒本體', why: '病毒冒充 OneDrive 目錄，含 install.lock、Rainmeter.bin、plugins', need: ['Rainmeter.bin', 'install.lock', 'plugins'], items: ['Rainmeter.bin', 'install.lock', 'plugins'] }
  ];
  // 已知惡意排程：工作名稱或資料夾
  const IOC_TASKS = [
    { name: /Google Chrome App Help Viewer/i, why: '冒充 Chrome 的開機排程（LINE 木馬）' }
  ];
  // 系統本來就有的排程資料夾，但裡面只該有 Windows 自己的程式
  const SYS_TASK_DIRS = [/\\Microsoft\\Windows\\CloudRestore\\/i];
  // 冒充大廠的排程名稱
  const FAKE_BRAND = /(google|chrome|microsoft|onedrive|windows|edge|adobe|update|defender|line)/i;
  // DLL 側載：正常程式旁邊藏的惡意檔（LINE 木馬用 Rainmeter 的名字）；真的 Rainmeter 只會裝在 Program Files\Rainmeter
  const SIDELOAD = [/^rainmeter\.(bin|dll)$/i];
  const SIDELOAD_OK = /\\program files( \(x86\))?\\rainmeter\\/i;
  // 光碟映像檔：常被拿來包病毒躲過檢查
  const DISK = ['iso', 'img', 'vhd', 'vhdx'];
  // 執行檔類型
  const EXEC = ['exe', 'scr', 'pif', 'com', 'bat', 'cmd', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'hta', 'ps1', 'lnk', 'msi', 'cpl', 'jar', 'reg', 'url', 'iso', 'img', 'vhd', 'apk'];
  const ARCH = ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'cab', 'arj', 'lzh', 'z'];
  const DOCLIKE = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'jpg', 'jpeg', 'png', 'gif', 'bmp', 'mp4', 'mp3', 'wav', 'mov', 'rtf', 'htm', 'html', 'odt'];
  // 釣魚壓縮檔常見檔名（假公文、假名單、假通知），只套用在壓縮檔與執行檔
  const PHISH = /(請在電腦|請於電腦|請用電腦|請電腦|電腦查閱|電腦端(開啟|打開|查看|查閱|解壓)|審查|通告|稽查|違規違紀|違紀|名單公示|名單|公示|公告名單|處分|懲處|通報|傳票|法院|地檢|檢察|警察局|罰單|罰款|欠稅|退稅|稅務|補助|補貼|津貼|中獎|獎金|紅包|薪資|調薪|年終|裁員|考核|人事|升遷|帳戶異常|帳號異常|凍結|解凍|驗證|認證|安全更新|私密影片|偷拍|外流)/;
  const STRONG = /(請在電腦|請於電腦|請用電腦|請電腦|電腦查閱|電腦端(開啟|打開|查看|查閱|解壓)|稅務審查|審查通告|稽查|違規違紀|違紀|名單公示|公示|傳票|地檢|罰單|欠稅|帳戶異常|帳號異常|凍結|偷拍|外流)/;

  const extOf = n => { const m = /\.([a-z0-9]{1,5})$/i.exec(String(n || '')); return m ? m[1].toLowerCase() : ''; };
  const baseOf = n => String(n || '').split(/[\\/]/).pop();
  const isExec = n => EXEC.includes(extOf(n));
  const isArch = n => ARCH.includes(extOf(n));
  // 雙重副檔名：照片.jpg.exe、公文.pdf .scr；或用 RLO 字元把副檔名反過來
  function doubleExt(n) {
    const b = baseOf(n);
    if (/[\u202e\u202d\u200e\u200f]/.test(b)) return true;
    const m = /\.([a-z0-9]{1,5})[\s_.]*\.([a-z0-9]{1,5})$/i.exec(b);
    return !!(m && DOCLIKE.includes(m[1].toLowerCase()) && EXEC.includes(m[2].toLowerCase()) && m[2].toLowerCase() !== 'url');
  }
  // 判斷單一檔案（只看檔名）；回傳 null 或 {level, why}
  function checkName(n, opt) {
    opt = opt || {};
    const b = baseOf(n), ext = extOf(b);
    if (doubleExt(b)) return { level: 'bad', why: '偽裝副檔名的執行檔（看起來像文件或照片）' };
    if (SIDELOAD.some(r => r.test(b)) && !SIDELOAD_OK.test(String(n))) return { level: 'bad', why: 'LINE 木馬的側載檔（藏在正常程式旁邊，用 DLL 側載啟動）' };
    const exec = EXEC.includes(ext), arch = ARCH.includes(ext);
    if (!exec && !arch) return null;
    if (ext === 'apk' && !opt.phone) return null;
    if (STRONG.test(b)) return { level: 'bad', why: (arch ? '釣魚壓縮檔' : '釣魚執行檔') + '（假公文、假名單或假通知的檔名）' };
    if (PHISH.test(b) && (exec || /電腦/.test(b))) return { level: 'bad', why: '釣魚' + (arch ? '壓縮檔' : '執行檔') + '（假通知類檔名）' };
    if (PHISH.test(b) && arch) return { level: 'sus', why: '可疑壓縮檔（檔名像假通知、假文件）' };
    if (opt.dl && ['scr', 'pif', 'com', 'hta', 'vbs', 'vbe', 'jse', 'wsf', 'wsh', 'cpl'].includes(ext)) return { level: 'sus', why: '下載區的腳本或螢幕保護程式（常被用來執行病毒）' };
    if (opt.dl && ext === 'lnk') return { level: 'sus', why: '下載區的捷徑檔（常被用來偷偷執行指令）' };
    if (opt.dl && DISK.includes(ext) && opt.size && opt.size < 50 * 1024 * 1024) return { level: 'sus', why: '下載區的小型光碟映像檔（常用來夾帶病毒）' };
    return null;
  }
  // 壓縮檔內容（檔名清單）
  function checkInside(archName, names) {
    let bad = null, sus = null;
    for (const n of names || []) {
      const b = baseOf(n);
      if (doubleExt(b)) { bad = '壓縮檔裡有偽裝副檔名的執行檔：' + b; break; }
      if (DISK.includes(extOf(b))) { bad = '壓縮檔裡包著光碟映像檔（常用來夾帶病毒）：' + b; break; }
      if (SIDELOAD.some(r => r.test(b))) { bad = '壓縮檔裡有 LINE 木馬的側載檔：' + b; break; }
      if ((isExec(b) && extOf(b) !== 'url') || extOf(b) === 'dll') {
        // 資安署：壓縮檔夾帶 .exe、.dll、.js、.bat、.lnk 等高風險檔，檔名又製造急迫感＝釣魚
        if (STRONG.test(b) || PHISH.test(b) || STRONG.test(archName) || PHISH.test(archName)) { bad = '急迫感檔名的壓縮檔裡夾帶高風險檔：' + b; break; }
        if (['scr', 'pif', 'com', 'hta', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'lnk', 'cpl', 'bat', 'cmd', 'ps1'].includes(extOf(b))) sus = sus || '壓縮檔裡有腳本或捷徑：' + b;
      }
    }
    if (bad) return { level: 'bad', why: bad };
    if (sus) return { level: 'sus', why: sus };
    return null;
  }
  // 讀 ZIP 的檔名清單：tail＝檔案最後一段（含中央目錄），size＝檔案大小；回傳 {need:[起點,長度]} 或 names
  function zipNames(tail, size, extra) {
    const u = new Uint8Array(tail);
    let e = -1;
    for (let i = u.length - 22; i >= 0 && i >= u.length - 65557; i--) if (u[i] === 0x50 && u[i + 1] === 0x4b && u[i + 2] === 5 && u[i + 3] === 6) { e = i; break; }
    if (e < 0) return null;
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
    const cnt = dv.getUint16(e + 10, true), cdSize = dv.getUint32(e + 12, true), cdOff = dv.getUint32(e + 16, true);
    const tailStart = size - u.length;
    let buf = u, base = cdOff - tailStart;
    if (base < 0) { if (!extra) return { need: [cdOff, Math.min(cdSize, 8 * 1024 * 1024)] }; buf = new Uint8Array(extra); base = 0; }
    const d2 = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const out = [];
    let p = base;
    for (let k = 0; k < cnt && k < 5000 && p + 46 <= buf.length; k++) {
      if (d2.getUint32(p, true) !== 0x02014b50) break;
      const nl = d2.getUint16(p + 28, true), xl = d2.getUint16(p + 30, true), cl = d2.getUint16(p + 32, true), fl = d2.getUint16(p + 8, true);
      const nb = buf.subarray(p + 46, p + 46 + nl);
      let name = '';
      try { name = new TextDecoder((fl & 0x800) ? 'utf-8' : 'utf-8', { fatal: !(fl & 0x800) }).decode(nb); }
      catch (x) { try { name = new TextDecoder('big5').decode(nb); } catch (y) { name = Array.from(nb).map(c => String.fromCharCode(c)).join(''); } }
      out.push(name);
      p += 46 + nl + xl + cl;
    }
    return out;
  }
  const api = { SIDELOAD, SIDELOAD_OK, DISK, IOC_PATHS, IOC_TASKS, SYS_TASK_DIRS, FAKE_BRAND, EXEC, ARCH, PHISH, STRONG, extOf, baseOf, isExec, isArch, doubleExt, checkName, checkInside, zipNames, version: 1 };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.SGuardRules = api;
})(typeof window !== 'undefined' ? window : this);
