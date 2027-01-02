// Word 轉 PDF：在背景叫這台電腦的 Word 轉檔，不顯示視窗。用複本轉，原檔不動；巨集一律不執行
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const O = require('./optimize');

const LIMIT = 180000;
const q = s => "'" + String(s).replace(/['‘’‚‛]/g, m => m + m) + "'";
const script = (src, out, pidFile) => `
$src=${q(src)};$out=${q(out)};$pf=${q(pidFile)};$r=@{ok=$false;code='';msg=''};$w=$null;$d=$null
$old=@(Get-Process WINWORD | ForEach-Object { $_.Id })
try { $w=New-Object -ComObject Word.Application -ErrorAction Stop } catch { $r.code='noword';$r.msg="$($_.Exception.Message)" }
if($w){
  $mine=@(Get-CimInstance Win32_Process -Filter "Name='WINWORD.EXE'" | Where-Object { $old -notcontains $_.ProcessId -and $_.CommandLine -match 'Embedding' } | ForEach-Object { $_.ProcessId })
  if($mine.Count -eq 1){ [IO.File]::WriteAllText($pf,"$($mine[0])") }
  try {
    $w.Visible=$false;$w.DisplayAlerts=0;$w.AutomationSecurity=3
    $d=$w.Documents.Open($src,$false,$true,$false,'surge-no-password')
    $d.ExportAsFixedFormat($out,17)
    $r.ok=Test-Path -LiteralPath $out
  } catch { $r.msg="$($_.Exception.Message)";if($_.Exception.InnerException){$r.msg="$($_.Exception.InnerException.Message)"} }
  try { if($d){ $d.Close(0) } } catch {}
  try { $w.Quit(0) } catch {}
  try { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($w) } catch {}
}
[pscustomobject]$r`;

/** Word 卡住時，只關掉 Surge 自己叫出來的那一個 */
async function killOwn(pidFile) {
  let pid = 0;
  try { pid = parseInt(await fsp.readFile(pidFile, 'utf8'), 10) || 0; } catch (e) {}
  if (pid) await O.ps(`Get-Process -Id ${pid} | Where-Object { $_.ProcessName -eq 'WINWORD' } | Stop-Process -Force`, 15000).catch(() => {});
}
async function toPdf(file) {
  const name = path.basename(file);
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'surge-word-'));
  const src = path.join(dir, name), out = path.join(dir, 'out.pdf'), pidFile = path.join(dir, 'pid');
  try {
    try { await fsp.copyFile(file, src); } catch (e) { throw new Error(e.code === 'ENOSPC' ? '磁碟空間不足' : '讀不到檔案：' + name); }
    let r = null;
    try { r = await O.psJson(script(src, out, pidFile), LIMIT); } catch (e) { await killOwn(pidFile); throw new Error('Word 沒有回應，可能是 Word 還沒啟用，或檔案太大'); }
    if (r && r.code === 'noword') throw new Error('這台電腦沒有安裝 Word，無法轉檔');
    if (!r || !r.ok) { const m = String(r && r.msg || ''); throw new Error(/password|密碼/i.test(m) ? '檔案有密碼保護，請先在 Word 拿掉密碼' : 'Word 無法轉這個檔案' + (m ? '：' + m.trim().slice(0, 120) : '')); }
    return await fsp.readFile(out);
  } finally { await fsp.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {}); }
}
module.exports = { toPdf };
