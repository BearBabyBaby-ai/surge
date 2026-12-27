const { contextBridge, ipcRenderer, webUtils } = require('electron');
const inv = (c, ...a) => ipcRenderer.invoke(c, ...a);
const api = {};
['fs:list', 'fs:search', 'fs:mkdir', 'fs:rename', 'fs:delete', 'fs:copy', 'fs:move', 'fs:open', 'fs:reveal', 'fs:root', 'fs:special', 'fs:driveRoots', 'fs:pickDir', 'sys:info',
 'scan:start', 'scan:stop', 'scan:view', 'srv:start', 'srv:stop', 'srv:info',
 'adb:devices', 'adb:info', 'adb:pair', 'adb:connect', 'adb:disconnect', 'adb:mdnsPort', 'adb:trimCaches', 'adb:linkFiles', 'mirror:start', 'mirror:stop',
 'phone:req', 'phone:download', 'phone:upload', 'phone:openRemote', 'phone:discover'].forEach(c => { api[c.replace(':', '_')] = (...a) => inv(c, ...a); });
api.on = (ch, fn) => { const f = (e, d) => fn(d); ipcRenderer.on(ch, f); return () => ipcRenderer.removeListener(ch, f); };
api.filePath = f => webUtils.getPathForFile(f);
contextBridge.exposeInMainWorld('surge', api);
