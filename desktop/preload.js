const { contextBridge, ipcRenderer, webUtils } = require('electron');
// 錯誤訊息拿掉 Electron 自己加的「Error invoking remote method…」前綴，只留中文說明
const inv = (c, ...a) => ipcRenderer.invoke(c, ...a).catch(e => { throw new Error(String(e && e.message || e).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')); });
const api = {};
['fs:list', 'fs:search', 'fs:searchStop', 'fs:dups', 'fs:dupsStop', 'fs:conflicts', 'fs:app', 'fs:appStop', 'fs:mkdir', 'fs:rename', 'fs:delete', 'fs:copy', 'fs:move', 'fs:open', 'fs:reveal', 'fs:root', 'fs:special', 'fs:driveRoots', 'fs:pickDir', 'fs:destroy', 'sys:info', 'update:apply', 'installer:install',
 'scan:start', 'scan:stop', 'scan:view', 'srv:start', 'srv:stop', 'srv:info',
 'adb:devices', 'adb:info', 'adb:pair', 'adb:connect', 'adb:disconnect', 'adb:mdnsPort', 'adb:trimCaches', 'adb:linkFiles', 'adb:ips', 'adb:tcpip', 'adb:grant', 'adb:surgeOn', 'net:gateways', 'mirror:start', 'mirror:stop',
 'opt:info', 'opt:cleanScan', 'opt:cleanRun', 'opt:startupList', 'opt:startupSet', 'opt:power', 'opt:visualGet', 'opt:visualSet', 'opt:disk', 'opt:net', 'opt:dnsTest', 'opt:dnsSet', 'opt:dnsFlush', 'opt:tcp', 'opt:p2p',
 'gd:status', 'gd:login', 'gd:logout', 'gd:req', 'gd:probe', 'bm:keyStatus', 'bm:keySet', 'bm:keyClear', 'bm:profiles', 'bm:check', 'bm:stop', 'bm:organize', 'bm:apply', 'bm:open', 'bm:export', 'app:list', 'app:uninstall', 'app:exists', 'app:scan', 'app:clean', 'app:updates', 'app:upgrade', 'app:icon', 'gd:upload', 'gd:uploadPhone', 'gd:download', 'gd:open',
 'pdf:pick', 'pdf:read', 'pdf:save', 'pdf:stat', 'word:pdf', 'print:list', 'print:add', 'print:begin', 'print:page', 'print:go', 'print:end', 'pv:device', 'pv:read', 'pv:save', 'pv:close', 'pv:pick', 'pv:open', 'pv:remove', 'pv:mail', 'pv:active', 'pv:ring', 'guard:scan', 'guard:act', 'guard:ports', 'guard:quarantine', 'guard:restore', 'guard:purge', 'guard:log', 'guard:status',
 'phone:req', 'phone:download', 'phone:upload', 'phone:openRemote', 'phone:discover'].forEach(c => { api[c.replace(':', '_')] = (...a) => inv(c, ...a); });
api.on = (ch, fn) => { const f = (e, d) => fn(d); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };
api.filePath = f => webUtils.getPathForFile(f);
api.mirrorCtl = c => ipcRenderer.send('mirror:ctl', c);
contextBridge.exposeInMainWorld('surge', api);
