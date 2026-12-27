// 手機連線：內附 adb（Android 官方工具）與 scrcpy-server（Apache 2.0）做投影
const { execFile, spawn } = require('child_process');
const net = require('net');
const path = require('path');
const fs = require('fs');

let ADB = 'adb', SERVER_JAR = null;
function init(resourcesDir, devDir) {
  const exe = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const cands = [path.join(resourcesDir, 'platform-tools', exe), path.join(devDir, 'vendor', 'platform-tools', exe)];
  ADB = cands.find(f => fs.existsSync(f)) || exe;
  const jars = [path.join(resourcesDir, 'scrcpy-server', 'scrcpy-server'), path.join(devDir, 'vendor', 'scrcpy-server', 'scrcpy-server')];
  SERVER_JAR = jars.find(f => fs.existsSync(f)) || null;
}

function run(args, opt) {
  return new Promise((ok, no) => {
    execFile(ADB, args, Object.assign({ windowsHide: true, timeout: 30000, maxBuffer: 16 << 20 }, opt || {}), (err, out, errOut) => {
      if (err) no(new Error((errOut || out || err.message || '').toString().trim() || 'adb 執行失敗')); else ok(out.toString());
    });
  });
}
const sh = (serial, cmd) => run(['-s', serial, 'shell', cmd]);

async function devices() {
  const out = await run(['devices', '-l']);
  const list = [];
  for (const line of out.split(/\r?\n/).slice(1)) {
    const m = line.trim().match(/^(\S+)\s+(\S+)(.*)$/); if (!m) continue;
    const props = {}; (m[3] || '').trim().split(/\s+/).forEach(kv => { const i = kv.indexOf(':'); if (i > 0) props[kv.slice(0, i)] = kv.slice(i + 1); });
    const wifi = /:\d+$/.test(m[1]) || m[1].includes('_adb-tls-connect');
    list.push({ serial: m[1], state: m[2], model: (props.model || '').replace(/_/g, ' '), wifi });
  }
  return list;
}

async function devInfo(serial) {
  const o = { serial };
  try { o.brand = (await sh(serial, 'getprop ro.product.brand')).trim(); o.model = (await sh(serial, 'getprop ro.product.marketname')).trim() || (await sh(serial, 'getprop ro.product.model')).trim(); } catch (e) {}
  try { const b = await sh(serial, 'dumpsys battery'); const m = b.match(/level:\s*(\d+)/); if (m) o.battery = +m[1]; } catch (e) {}
  try { const d = await sh(serial, 'df /data'); const l = d.trim().split(/\r?\n/).pop().split(/\s+/); if (l.length >= 4) { o.free = parseInt(l[3], 10) * 1024; o.total = parseInt(l[1], 10) * 1024; } } catch (e) {}
  return o;
}

async function pair(hostPort, code) { const out = await run(['pair', hostPort, code], { timeout: 30000 }); if (!/Successfully paired/i.test(out)) throw new Error(out.trim() || '配對失敗'); return out; }
async function connect(hostPort) { const out = await run(['connect', hostPort]); if (!/connected to/i.test(out) || /failed|unable/i.test(out)) throw new Error(out.trim() || '連線失敗'); return out; }
async function disconnect(serial) { try { await run(['disconnect', serial]); } catch (e) {} }
async function mdnsConnectPort(ip) {
  try {
    const out = await run(['mdns', 'services']);
    for (const line of out.split(/\r?\n/)) if (line.includes('_adb-tls-connect') && line.includes(ip + ':')) { const m = line.match(new RegExp(ip.replace(/\./g, '\\.') + ':(\\d+)')); if (m) return +m[1]; }
  } catch (e) {}
  return null;
}
async function forward(serial, local, remote) { await run(['-s', serial, 'forward', local, remote]); }
async function unforward(serial, local) { try { await run(['-s', serial, 'forward', '--remove', local]); } catch (e) {} }
async function reverse(serial, remote, local) { try { await run(['-s', serial, 'reverse', remote, local]); } catch (e) {} }
async function trimCaches(serial) { return sh(serial, 'pm trim-caches 999G'); }

// ---------- 投影（scrcpy 2.7 協定，只看畫面不控制） ----------
let mirror = null;
async function startMirror(serial, onPacket, onEnd) {
  await stopMirror();
  if (!SERVER_JAR) throw new Error('找不到投影元件');
  await run(['-s', serial, 'push', SERVER_JAR, '/data/local/tmp/surge-scrcpy.jar'], { timeout: 60000 });
  const scid = (Math.floor(Math.random() * 0x7fffffff)).toString(16).padStart(8, '0');
  const port = 27183 + Math.floor(Math.random() * 100);
  await forward(serial, 'tcp:' + port, 'localabstract:scrcpy_' + scid);
  const args = ['-s', serial, 'shell', 'CLASSPATH=/data/local/tmp/surge-scrcpy.jar', 'app_process', '/', 'com.genymobile.scrcpy.Server', '2.7',
    'scid=' + scid, 'log_level=warn', 'tunnel_forward=true', 'audio=false', 'control=false', 'cleanup=true', 'max_size=1920',
    'video_codec=h264', 'video_bit_rate=8000000', 'send_device_meta=false', 'send_dummy_byte=true', 'stay_awake=false'];
  const proc = spawn(ADB, args, { windowsHide: true });
  let stderr = '';
  proc.stderr.on('data', d => { stderr += d.toString(); });
  proc.stdout.on('data', d => { stderr += d.toString(); });
  const m = { serial, port, proc, sock: null, stopped: false };
  mirror = m;
  proc.on('exit', () => { if (!m.stopped) { m.stopped = true; cleanup(m); onEnd(stderr.trim() || '投影已結束'); } });
  // 等手機端準備好
  let sock = null;
  for (let i = 0; i < 60 && !m.stopped; i++) {
    await new Promise(r => setTimeout(r, 150));
    sock = await tryConnect(port);
    if (sock) break;
  }
  if (!sock) { await stopMirror(); throw new Error(stderr.trim() || '手機沒有回應投影'); }
  m.sock = sock;
  let buf = Buffer.alloc(0), gotMeta = false;
  sock.on('data', d => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    if (!gotMeta) {
      if (buf.length < 12) return;
      const w = buf.readUInt32BE(4), h = buf.readUInt32BE(8);
      onPacket({ meta: true, width: w, height: h });
      buf = buf.subarray(12); gotMeta = true;
    }
    while (buf.length >= 12) {
      const hi = buf.readUInt32BE(0), lo = buf.readUInt32BE(4), size = buf.readUInt32BE(8);
      if (buf.length < 12 + size) break;
      const config = (hi & 0x80000000) !== 0, key = (hi & 0x40000000) !== 0;
      const pts = (hi & 0x3fffffff) * 4294967296 + lo;
      onPacket({ config, key, pts, data: Buffer.from(buf.subarray(12, 12 + size)) });
      buf = buf.subarray(12 + size);
    }
  });
  sock.on('close', () => { if (!m.stopped) { m.stopped = true; cleanup(m); onEnd('投影已中斷'); } });
  sock.on('error', () => {});
  sock.resume();
  return true;
}
function tryConnect(port) {
  return new Promise(ok => {
    const s = net.connect(port, '127.0.0.1');
    let done = false;
    const fail = () => { if (done) return; done = true; s.destroy(); ok(null); };
    s.once('error', fail); s.once('close', fail);
    s.setTimeout(1500, fail);
    s.once('data', d => { if (done) return; done = true; s.pause(); s.removeAllListeners('close'); s.removeAllListeners('error'); s.removeAllListeners('timeout'); s.setTimeout(0); if (d.length > 1) s.unshift(d.subarray(1)); ok(s); });
  });
}
function cleanup(m) { try { m.sock && m.sock.destroy(); } catch (e) {} try { m.proc && m.proc.kill(); } catch (e) {} unforward(m.serial, 'tcp:' + m.port); }
async function stopMirror() { const m = mirror; mirror = null; if (!m) return; m.stopped = true; cleanup(m); }

module.exports = { init, run, devices, devInfo, pair, connect, disconnect, mdnsConnectPort, forward, unforward, reverse, trimCaches, startMirror, stopMirror, get adbPath() { return ADB; } };
