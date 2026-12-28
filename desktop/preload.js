const { contextBridge, ipcRenderer, webUtils } = require('electron');
const inv = (c, ...a) => ipcRenderer.invoke(c, ...a);
const api = {};
['fs:list', 'fs:search', 'fs:searchStop', 'fs:mkdir', 'fs:rename', 'fs:delete', 'fs:copy', 'fs:move', 'fs:open', 'fs:reveal', 'fs:root', 'fs:special', 'fs:driveRoots', 'fs:pickDir', 'fs:destroy', 'sys:info',
 'scan:start', 'scan:stop', 'scan:view', 'srv:start', 'srv:stop', 'srv:info',
 'adb:devices', 'adb:info', 'adb:pair', 'adb:connect', 'adb:disconnect', 'adb:mdnsPort', 'adb:trimCaches', 'adb:linkFiles', 'adb:ips', 'adb:tcpip', 'adb:grant', 'adb:surgeOn', 'net:gateways', 'mirror:start', 'mirror:stop',
 'opt:info', 'opt:cleanScan', 'opt:cleanRun', 'opt:startupList', 'opt:startupSet', 'opt:power', 'opt:visualGet', 'opt:visualSet', 'opt:disk', 'opt:net', 'opt:dnsTest', 'opt:dnsSet', 'opt:dnsFlush', 'opt:tcp', 'opt:p2p',
 'gd:status', 'gd:login', 'gd:logout', 'gd:req', 'gd:upload', 'gd:uploadPhone', 'gd:download', 'gd:open',
 'phone:req', 'phone:download', 'phone:upload', 'phone:openRemote', 'phone:discover'].forEach(c => { api[c.replace(':', '_')] = (...a) => inv(c, ...a); });
api.on = (ch, fn) => { const f = (e, d) => fn(d); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };
api.filePath = f => webUtils.getPathForFile(f);
api.mirrorCtl = c => ipcRenderer.send('mirror:ctl', c);
contextBridge.exposeInMainWorld('surge', api);
