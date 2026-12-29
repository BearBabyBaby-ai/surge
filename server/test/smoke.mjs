// 部署後的簡單檢查：兩台測試裝置加好友、互傳訊號，最後刪掉好友。不碰作者綁定、不檢舉。
const U = process.argv[2] || 'wss://surge-private.bearbaby2025.workers.dev/ws';
const rnd = () => 'smoke-' + Math.random().toString(36).slice(2);
function cli(dev, name) { return new Promise((r, j) => { const ws = new WebSocket(U); const w = { ev: [], wait(t) { return new Promise((res, rej) => { const st = Date.now(); const f = () => { const i = w.ev.findIndex(e => e.t === t); if (i >= 0) res(w.ev.splice(i, 1)[0]); else if (Date.now() - st > 10000) rej(new Error('等不到 ' + t)); else setTimeout(f, 30); }; f(); }); }, send(o) { ws.send(JSON.stringify(o)); }, ws }; ws.onmessage = e => w.ev.push(JSON.parse(e.data)); ws.onerror = j; ws.onopen = () => { w.send({ t: 'hello', dev, name }); r(w); }; }); }
const a = await cli(rnd(), '測試A'); const ha = await a.wait('hello'); console.log('A 連上', ha.uid);
const b = await cli(rnd(), '測試B'); const hb = await b.wait('hello'); console.log('B 連上', hb.uid);
a.send({ t: 'code' }); const c = await a.wait('code'); console.log('私密碼', c.code.length, '位');
b.send({ t: 'add', code: c.code }); await b.wait('sent');
const rq = await a.wait('req'); a.send({ t: 'respond', id: rq.req.id, act: 'accept' });
await a.wait('friend'); await b.wait('friend'); console.log('加好友 OK');
b.send({ t: 'signal', to: ha.uid, data: { x: 1 } }); await a.wait('signal'); console.log('訊號轉送 OK');
a.send({ t: 'unfriend', uid: hb.uid }); await new Promise(r => setTimeout(r, 500));
console.log('全部通過'); process.exit(0);
