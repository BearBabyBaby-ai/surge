/* Surge 私密：手機、電腦共用。好友、群組、聊天、傳檔案、自動防護。
   配對站只負責配對與轉送；聊天與檔案紀錄只存在自己的裝置（使用者要求保留，除非自己刪除或設定斷線後刪除）。 */
(function(){
const U=window.SUI, M=window.SPrivateMod;
const SERVER=window.SURGE_PRIVATE_SERVER||'wss://surge-private.bearbaby2025.workers.dev/ws';
const ICE=[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun.cloudflare.com:3478'}];
const CHUNK=64*1024, RCHUNK=32*1024, AUTHOR_MAIL='bearbaby2025.ai@gmail.com';
const esc=U.esc;
let H=null, root=null, opts={};

// ---------- 本機儲存（IndexedDB） ----------
let dbP=null;
function db(){if(!dbP)dbP=new Promise((res,rej)=>{const r=indexedDB.open('surge-private',1);
  r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore('kv');const s=d.createObjectStore('msgs',{keyPath:'id'});s.createIndex('chat','chat');};
  r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});return dbP;}
async function tx(store,mode,fn){const d=await db();return new Promise((res,rej)=>{const t=d.transaction(store,mode);const s=t.objectStore(store);let out;const r=fn(s);if(r&&'onsuccess' in r)r.onsuccess=()=>{out=r.result;};t.oncomplete=()=>res(out);t.onerror=()=>rej(t.error);});}
const kvGet=k=>tx('kv','readonly',s=>s.get(k));
const kvSet=(k,v)=>tx('kv','readwrite',s=>s.put(v,k));
const msgPut=m=>tx('msgs','readwrite',s=>s.put(m));
const msgGet=id=>tx('msgs','readonly',s=>s.get(id));
const msgsOf=chat=>tx('msgs','readonly',s=>s.index('chat').getAll(chat)).then(a=>(a||[]).sort((x,y)=>x.ts-y.ts));
async function msgsDel(chat){const ids=(await msgsOf(chat)).map(m=>m.id);if(ids.length)await tx('msgs','readwrite',s=>{ids.forEach(i=>s.delete(i));});}
const msgsClear=()=>tx('msgs','readwrite',s=>s.clear());
const allMsgs=()=>tx('msgs','readonly',s=>s.getAll()).then(a=>a||[]);

// ---------- 狀態 ----------
const st={uid:null,tok:null,online:true,friends:{},groups:{},reqs:[],code:null,codeExp:0,authorCode:'1314520',banned:null,conn:false,last:{}};
let set={keep:'keep',idle:15,ad:true,abuse:true,porn:true,stock:true,invest:true,scam:true};
// 自動防護內建、一律開啟（作者規定，使用者不能關）
const MOD={ad:true,abuse:true,porn:true,stock:true,invest:true,scam:true};
const chatOf=x=>x.gid?'g:'+x.gid:'u:'+x.uid;
const rid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const fmtT=ts=>{const d=new Date(ts),n=new Date();const hm=String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
  if(d.toDateString()===n.toDateString())return '今天 '+hm;const y=new Date(n);y.setDate(n.getDate()-1);if(d.toDateString()===y.toDateString())return '昨天 '+hm;return (d.getMonth()+1)+'/'+d.getDate()+' '+hm;};
const hm=ts=>{const d=new Date(ts);return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');};
const COLORS=['#5aa7dc','#f08a5b','#9b85d6','#93b04a','#e5a93a','#3fb1a5','#ec6b62','#c58b55'];
const colorOf=s=>COLORS[[...String(s)].reduce((a,c)=>a+c.charCodeAt(0),0)%COLORS.length];
const av=(name,key,size)=>'<span class="cx-av" style="background:'+colorOf(key)+(size?';width:'+size+'px;height:'+size+'px':'')+'">'+esc((name||'?').slice(0,1))+'</span>';

// ---------- 配對站連線 ----------
let ws=null,wsTimer=null,reSeq=0;const pend={};
function wsSend(o){if(ws&&ws.readyState===1){ws.send(JSON.stringify(o));return true;}return false;}
function req(o,ms){return new Promise((res,rej)=>{const re='r'+(++reSeq);o.re=re;pend[re]={res,rej};if(!wsSend(o)){delete pend[re];return rej(new Error('還沒連上配對站，請稍後再試'));}
  setTimeout(()=>{if(pend[re]){delete pend[re];rej(new Error('配對站沒有回應'));}},ms||15000);});}
async function connect(){
  clearTimeout(wsTimer);if(st.banned)return;
  try{ws=new WebSocket(SERVER);}catch(e){wsTimer=setTimeout(connect,8000);return;}
  ws.onopen=async()=>{const dev=await H.deviceId();wsSend({t:'hello',dev,tok:st.tok,name:st.nick||'',online:st.online});};
  ws.onmessage=e=>{let m;try{m=JSON.parse(e.data);}catch(x){return;}onWs(m);};
  ws.onclose=ev=>{st.conn=false;Object.keys(pend).forEach(k=>{const q=pend[k];delete pend[k];q.rej(new Error('配對站連線中斷'));});Object.values(peers).forEach(p=>p.relay&&endPeer(p.uid,'relay'));if(ev.code===4003)return;render();wsTimer=setTimeout(connect,6000);};
  ws.onerror=()=>{};
}
function onWs(m){
  if(m.re&&pend[m.re]){const p=pend[m.re];delete pend[m.re];if(m.t==='err')p.rej(new Error(m.msg));else if(m.t==='offline')p.rej(new Error('對方離線'));else p.res(m);}
  switch(m.t){
    case 'hello':st.conn=true;st.uid=m.uid;st.tok=m.tok;kvSet('id',{uid:m.uid,tok:m.tok});st.authorCode=m.authorCode||st.authorCode;
      st.friends={};m.friends.forEach(f=>st.friends[f.uid]=f);st.groups={};m.groups.forEach(g=>st.groups[g.gid]=g);st.reqs=m.reqs||[];saveLists();render();break;
    case 'rename':if(st.friends[m.uid])st.friends[m.uid].name=m.name;Object.values(st.groups).forEach(g=>g.members.forEach(x=>{if(x.uid===m.uid)x.name=m.name;}));st.reqs.forEach(r=>{if(r.from.uid===m.uid)r.from.name=m.name;});saveLists();render();break;
    case 'presence':if(st.friends[m.uid]){st.friends[m.uid].online=m.online;if(m.banned)st.friends[m.uid].banned=true;}
      Object.values(st.groups).forEach(g=>g.members.forEach(x=>{if(x.uid===m.uid)x.online=m.online;}));if(!m.online)endPeer(m.uid,'offline');render();break;
    case 'req':st.reqs.push(m.req);render();break;
    case 'codeUsed':st.code=null;st.codeExp=0;render();break;
    case 'friend':st.friends[m.friend.uid]=m.friend;saveLists();render();break;
    case 'unfriend':if(window.SCall)SCall.drop(m.uid);delete st.friends[m.uid];endPeer(m.uid,'unfriend');saveLists();render();break;
    case 'group':st.groups[m.group.gid]=m.group;saveLists();render();break;
    case 'left':{const g=st.groups[m.gid];if(g){g.members=g.members.filter(x=>x.uid!==m.uid);render();}break;}
    case 'signal':onSignal(m.from,m.data);break;
    case 'relay':onData(m.from,m.data);break;
    case 'banned':if(window.SCall)SCall.drop();st.banned=m.reason||'違規';kvSet('banned',st.banned);notifyActive();Object.keys(peers).forEach(u=>endPeer(u,'banned'));render();break;
  }
}
function saveLists(){kvSet('lists',{friends:st.friends,groups:st.groups});}

// ---------- 點對點連線（同網路直連；擋直連時經配對站轉送） ----------
const peers={};
// 投影停不停用看「我的狀態」：在線＝私密使用中，投影停用；離線＝只能自己投影
function anyActive(){return !!(st.online&&st.nick&&!st.banned);}
function notifyActive(){const a=anyActive();if(H.setActive)H.setActive(a);}
function touch(p){p.lastAct=Date.now();clearTimeout(p.idleT);p.idleT=setTimeout(()=>{if(busyPeer(p)){touch(p);return;}endPeer(p.uid,'idle',true);},set.idle*60000);}
function busyPeer(p){return Object.values(xfers).some(x=>x.peer===p.uid&&!x.done&&(x.started||x.recv))||Object.values(pendingFiles).some(x=>x.peer===p.uid);}
function getPeer(uid,create){let p=peers[uid];if(!p&&create){p=peers[uid]={uid,pc:null,dc:null,open:false,relay:false,ready:null,waiters:[]};}return p;}
function sig(uid,data){return req({t:'signal',to:uid,data},10000);}
function openPeer(uid){
  const p=getPeer(uid,true);if(p.open)return Promise.resolve(p);if(p.ready)return p.ready;
  p.ready=new Promise((res,rej)=>{
    p.waiters.push({res,rej});
    const fail=setTimeout(()=>{if(!p.open){ // 直連不成：改由配對站轉送
      if(p.pc){try{p.pc.close();}catch(e){}p.pc=null;}
      sig(uid,{k:'relay'}).then(()=>{markOpen(p,true);}).catch(er=>{flushWaiters(p,er);});}},9000);
    p.failT=fail;
    if(String(st.uid)<String(uid))startOffer(p).catch(()=>{});else sig(uid,{k:'want'}).catch(er=>{clearTimeout(fail);flushWaiters(p,er);});
  });
  return p.ready;
}
function flushWaiters(p,er){const w=p.waiters;p.waiters=[];p.ready=null;w.forEach(x=>er?x.rej(er):x.res(p));}
function markOpen(p,relay){clearTimeout(p.failT);p.open=true;p.relay=!!relay;touch(p);flushWaiters(p);notifyActive();render();}
function mkPc(p){const pc=new RTCPeerConnection({iceServers:ICE});p.pc=pc;
  pc.onicecandidate=e=>{if(e.candidate)sig(p.uid,{k:'ice',c:e.candidate}).catch(()=>{});};
  pc.onconnectionstatechange=()=>{if(['failed','closed'].includes(pc.connectionState)&&p.pc===pc&&p.open&&!p.relay)endPeer(p.uid,'drop');};
  pc.ondatachannel=e=>setupDc(p,e.channel);return pc;}
function setupDc(p,dc){p.dc=dc;dc.binaryType='arraybuffer';dc.bufferedAmountLowThreshold=1<<20;
  dc.onopen=()=>markOpen(p,false);dc.onclose=()=>{if(p.dc===dc&&p.open&&!p.relay)endPeer(p.uid,'drop');};
  dc.onmessage=e=>{if(typeof e.data==='string'){let d;try{d=JSON.parse(e.data);}catch(x){return;}onData(p.uid,d);}else onChunk(p.uid,e.data);};}
async function startOffer(p){if(typeof RTCPeerConnection==='undefined')return;const pc=mkPc(p);setupDc(p,pc.createDataChannel('surge',{ordered:true}));
  const o=await pc.createOffer();await pc.setLocalDescription(o);sig(p.uid,{k:'offer',sdp:pc.localDescription}).catch(er=>flushWaiters(p,er));}
async function onSignal(from,d){
  if(d&&d.k==='call'){if(window.SCall&&st.friends[from])SCall.onSig(from,d);return;}
  if(!st.friends[from]&&!sharesGroup(from))return;
  const p=getPeer(from,true);
  try{
    if(d.k==='want'){if(p.open)return;if(!p.ready){p.ready=new Promise((res,rej)=>p.waiters.push({res,rej}));p.failT=setTimeout(()=>{if(!p.open)flushWaiters(p,new Error('連線逾時'));},12000);}if(typeof RTCPeerConnection==='undefined'){sig(from,{k:'relay'}).then(()=>markOpen(p,true)).catch(()=>{});return;}startOffer(p).catch(()=>{});}
    else if(d.k==='offer'){if(typeof RTCPeerConnection==='undefined')return;if(p.pc){try{p.pc.close();}catch(e){}}const pc=mkPc(p);await pc.setRemoteDescription(d.sdp);const a=await pc.createAnswer();await pc.setLocalDescription(a);sig(from,{k:'answer',sdp:pc.localDescription}).catch(()=>{});
      if(!p.ready){p.ready=new Promise((res,rej)=>p.waiters.push({res,rej}));p.failT=setTimeout(()=>{if(!p.open)flushWaiters(p,new Error('連線逾時'));},12000);}}
    else if(d.k==='answer'){if(p.pc)await p.pc.setRemoteDescription(d.sdp);}
    else if(d.k==='ice'){if(p.pc&&d.c)try{await p.pc.addIceCandidate(d.c);}catch(e){}}
    else if(d.k==='relay'){if(p.pc){try{p.pc.close();}catch(e){}p.pc=null;}markOpen(p,true);}
    else if(d.k==='bye'){endPeer(from,'bye',false,true);}
  }catch(e){}
}
function sharesGroup(uid){return Object.values(st.groups).some(g=>g.members.some(x=>x.uid===uid));}
const FATAL={bye:'你已切換離線，傳送已停止',kick:'偵測到違規內容，連線已中止',unfriend:'已不是好友',banned:'私密連線功能已停用'};
function endPeer(uid,why,notify,fromRemote){const p=peers[uid];if(!p)return;delete peers[uid];clearTimeout(p.idleT);clearTimeout(p.failT);
  if(notify&&!fromRemote)sig(uid,{k:'bye'}).catch(()=>{});
  try{if(p.dc)p.dc.close();}catch(e){}try{if(p.pc)p.pc.close();}catch(e){}
  flushWaiters(p,new Error('連線已中斷'));
  // 連線斷掉（網路切換、配對站重連、直連失敗）不算失敗：傳送中的檔案自動重新連線、從斷掉的地方續傳
  const fatal=FATAL[why]?(fromRemote&&why==='bye'?'對方已切換離線或結束連線':FATAL[why]):null;
  Object.values(xfers).forEach(x=>{if(x.peer!==uid||x.done)return;
    if(fatal){x.done=true;x.fail=true;x.err=fatal;updFile(x,{state:'fail',err:fatal});return;}
    if(x.recv)recvPaused(x);});
  if(fatal){delete queues[uid];Object.keys(pendingFiles).forEach(k=>{if(pendingFiles[k].peer===uid)delete pendingFiles[k];});}
  if(p.open&&set.keep==='drop')msgsDel('u:'+uid).then(render);
  notifyActive();render();}
// 傳送：文字（JSON）走資料通道，轉送時走配對站
function sendData(p,d){touch(p);if(p.relay)return req({t:'relay',to:p.uid,data:d},20000);p.dc.send(JSON.stringify(d));return Promise.resolve();}
async function sendBin(p,id,buf,off){touch(p);
  if(p.relay){const b=new Uint8Array(buf);let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode.apply(null,b.subarray(i,i+8192));return req({t:'relay',to:p.uid,data:{k:'chunk',id,o:off,b:btoa(s)}},30000);}
  const dc=p.dc;if(!dc||dc.readyState!=='open')throw new Error('連線中斷');
  if(dc.bufferedAmount>4*1024*1024)await new Promise((r,j)=>{const f=()=>{dc.removeEventListener('bufferedamountlow',f);clearInterval(t);r();};const t=setInterval(()=>{if(dc.readyState!=='open'){dc.removeEventListener('bufferedamountlow',f);clearInterval(t);j(new Error('連線中斷'));}},1000);dc.addEventListener('bufferedamountlow',f);});
  const head=new TextEncoder().encode(id.padEnd(16).slice(0,16));const out=new Uint8Array(16+buf.byteLength);out.set(head,0);out.set(new Uint8Array(buf),16);dc.send(out.buffer);}

// ---------- 收到資料 ----------
const xfers={};          // 傳送中／接收中的檔案
const pendingFiles={};   // 對方傳來、等我按接收的檔案
async function onData(from,d){
  const p=getPeer(from,false);if(p)touch(p);
  if(d.k==='chunk'){const b=atob(d.b);const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return recvChunk(from,d.id,u.buffer,d.o);}
  if(d.k==='where'){const x=xfers[d.id];if(!x||!x.recv||x.peer!==from||x.done)return sendTo(from,{k:'at',id:d.id,got:-1});await x.q.catch(()=>{});x.exp=x.got;clearTimeout(x.pauseT);updFile(x,{state:'recving'});return sendTo(from,{k:'at',id:d.id,got:x.got});}
  if(d.k==='at'){const w=atWait[d.id];if(w){delete atWait[d.id];w(d.got);}return;}
  if(d.k==='xerr'){const x=xfers[d.id];if(x&&x.peer===from&&!x.done){x.done=true;x.err=String(d.msg||'對方接收失敗').slice(0,60);updFile(x,{state:'fail',err:x.err});}return;}
  const chat=d.g?'g:'+d.g:'u:'+from;
  if(d.k==='msg'){const kind=M.checkText(d.text,MOD);
    if(kind){await kick(from,chat,kind,d);return;}
    await msgPut({id:d.id,chat,from,ts:d.ts||Date.now(),kind:'text',text:String(d.text).slice(0,5000),state:'recv'});st.last[chat]=Date.now();render();}
  else if(d.k==='file'){if(M.checkText(d.name,MOD)){await kick(from,chat,M.checkText(d.name,MOD),d);return;}
    pendingFiles[d.id]={peer:from,chat,name:String(d.name).replace(/[\\/:*?"<>|]/g,'_').slice(0,180),size:+d.size||0,mime:d.mime||'',img:!!d.img};
    await msgPut({id:d.id,chat,from,ts:d.ts||Date.now(),kind:'file',file:{name:pendingFiles[d.id].name,size:pendingFiles[d.id].size,img:!!d.img},state:'ask'});st.last[chat]=Date.now();render();}
  else if(d.k==='batch'){const items=(d.items||[]).slice(0,500);const bad=items.map(i=>M.checkText(i.name,MOD)).find(Boolean);if(bad){await kick(from,chat,bad,d);return;}
    for(const i of items){if(i.th&&!(typeof i.th==='string'&&i.th.startsWith('data:image/jpeg;base64,')&&i.th.length<80000))i.th='';
      if(i.th){const k=await M.checkImage(i.th,opts.base,MOD);if(k){await kick(from,chat,k,d);return;}}}
    const list=items.map(i=>({id:String(i.id),name:String(i.name).replace(/[\\/:*?"<>|]/g,'_').slice(0,180),size:+i.size||0,img:!!i.img,th:i.th||'',state:'ask'}));
    list.forEach(i=>{pendingFiles[i.id]={peer:from,chat,name:i.name,size:i.size,img:i.img,bid:d.id};});
    await msgPut({id:d.id,chat,from,ts:d.ts||Date.now(),kind:'batch',items:list,state:'ask'});st.last[chat]=Date.now();render();}
  else if(d.k==='accept'){const x=xfers[d.id];if(x&&!x.started){x.started=true;enqueue(x);}}
  else if(d.k==='reject'){const x=xfers[d.id];if(x){x.done=true;updFile(x,{state:'rejected'});}}
  else if(d.k==='done'){const x=xfers[d.id];if(x&&x.recv)finishRecv(x);}
}
function onChunk(from,buf){const id=new TextDecoder().decode(new Uint8Array(buf,0,16)).trim();recvChunk(from,id,buf.slice(16));}
async function recvChunk(from,id,buf,off){const x=xfers[id];if(!x||x.peer!==from||x.done)return;
  if(x.exp==null)x.exp=x.got;if(off!=null&&off!==x.exp)return; // 重送或舊連線的資料，略過
  x.exp+=buf.byteLength;clearTimeout(x.pauseT);
  x.q=x.q.then(async()=>{if(x.done)return;try{x.handle=await H.saveWrite(x.handle,buf,x.got===0,x.name);}catch(e){recvFail(x,'存檔失敗：'+(e&&e.message||'無法寫入'));throw e;}x.got+=buf.byteLength;prog(x);});x.q.catch(()=>{});}
function recvFail(x,msg){if(x.done)return;x.done=true;updFile(x,{state:'fail',err:msg});sendTo(x.peer,{k:'xerr',id:x.id,msg:'對方'+msg}).catch(()=>{});}
// 接收中斷線：保留已收到的部分，等對方重新連線續傳；90 秒沒接上才算失敗
function recvPaused(x){updFile(x,{state:'retry'});clearTimeout(x.pauseT);x.pauseT=setTimeout(()=>{if(!x.done&&!peers[x.peer]){x.done=true;updFile(x,{state:'fail',err:'連線中斷，接收未完成'});}},90000);}
const atWait={};
async function sendTo(uid,d){const p=await openPeer(uid);return sendData(p,d);}
function askAt(p,id){return new Promise((res,rej)=>{const t=setTimeout(()=>{delete atWait[id];rej(new Error('對方沒有回應'));},20000);atWait[id]=g=>{clearTimeout(t);res(g);};sendData(p,{k:'where',id}).catch(e=>{clearTimeout(t);delete atWait[id];rej(e);});});}
async function finishRecv(x){try{await x.q;}catch(e){return;}if(x.done)return;clearTimeout(x.pauseT);if(x.got!==x.size)return recvFail(x,'檔案不完整（收到 '+U.size(x.got)+'／'+U.size(x.size)+'）');x.done=true;const path=x.handle?await H.saveClose(x.handle):null;
  if(x.img&&path){const k=await M.checkImage(H.fileUrl(path),opts.base,MOD);if(k){await H.removeFile(path);await kick(x.peer,x.chat,k,{});updFile(x,{state:'masked'});return;}}
  updFile(x,{state:'done',path});}
async function updMsg(id,patch){const m=await msgGet(id);if(!m)return;Object.assign(m,patch);await msgPut(m);render();}
// 更新檔案狀態：單一檔案的訊息，或相簿裡的其中一項
let updQ=Promise.resolve();
function updFile(x,patch){if(!x.bid)return updMsg(x.msg,patch);
  updQ=updQ.then(async()=>{const m=await msgGet(x.bid);if(!m)return;const it=m.items.find(i=>i.id===x.item);if(it)Object.assign(it,patch);m.state=batchState(m);await msgPut(m);render();});return updQ;}
function batchState(m){const s=m.items.map(i=>i.state);
  if(m.from==='me'){if(s.some(v=>v==='sending'))return 'sending';if(s.some(v=>v==='retry'))return 'retry';if(s.some(v=>v==='wait'))return 'wait';if(s.every(v=>v==='fail'))return 'fail';return s.some(v=>v==='sent')?'sent':'rejected';}
  if(s.some(v=>v==='recving'))return 'recving';if(s.some(v=>v==='retry'))return 'retry';if(s.some(v=>v==='ask'))return 'ask';return 'done';}
function mkThumb(path){return new Promise(res=>{const i=new Image();const t=setTimeout(()=>res(''),5000);i.onload=()=>{clearTimeout(t);try{const c=document.createElement('canvas');const k=Math.min(1,200/Math.max(i.width,i.height));c.width=Math.max(1,Math.round(i.width*k));c.height=Math.max(1,Math.round(i.height*k));c.getContext('2d').drawImage(i,0,0,c.width,c.height);res(c.toDataURL('image/jpeg',.6));}catch(e){res('');}};i.onerror=()=>{clearTimeout(t);res('');};i.src=H.thumbUrl(path);});}
function prog(x){const r=x.tr({got:x.got,total:x.size,name:x.name});x.pct=r.pct;x.info=U.size(x.got)+'／'+U.size(x.size)+'・'+r.speedTxt+(r.eta?'・'+r.eta.replace('剩約','剩'):'');
  const now=Date.now();if(now-(x.lastDraw||0)>300){x.lastDraw=now;drawProg(x);}}
// 收到違規內容：遮蔽、踢出、停用對方私密連線
async function kick(from,chat,kind,d){
  await msgPut({id:d.id||rid(),chat,from,ts:Date.now(),kind:'text',text:'',state:'masked'});
  await msgPut({id:rid(),chat,from:'sys',ts:Date.now()+1,kind:'kick',text:M.label(kind)});
  endPeer(from,'kick',true);
  try{await req({t:'report',uid:from,kind});}catch(e){}
  if(st.friends[from])st.friends[from].banned=true;render();}

// ---------- 傳送 ----------
async function targetsOf(chat){if(chat.startsWith('u:'))return [chat.slice(2)];const g=st.groups[chat.slice(2)];return g?g.members.map(x=>x.uid).filter(u=>u!==st.uid):[];}
function isOnline(uid){const f=st.friends[uid];if(f)return f.online&&!f.banned;for(const g of Object.values(st.groups)){const x=g.members.find(m=>m.uid===uid);if(x)return x.online;}return false;}
async function selfBan(kind){try{await req({t:'report',self:true,kind});}catch(e){}st.banned=M.label(kind);kvSet('banned',st.banned);Object.keys(peers).forEach(u=>endPeer(u,'bye'));render();}
async function sendText(chat,text){text=text.trim();if(!text)return;
  const k=M.checkText(text,MOD);if(k){await selfBan(k);return;}
  const id=rid(),ts=Date.now();const g=chat.startsWith('g:')?chat.slice(2):null;
  const tgt=await targetsOf(chat);const on=tgt.filter(isOnline);
  await msgPut({id,chat,from:'me',ts,kind:'text',text,state:on.length?'sending':'fail'});st.last[chat]=ts;render();
  if(!on.length)return;
  let ok=0;for(const u of on){try{const p=await openPeer(u);await sendData(p,{k:'msg',id,text,ts,g});ok++;}catch(e){}}
  updMsg(id,{state:ok?(ok<tgt.length?'part':'sent'):'fail'});}
const isImg=n=>/\.(jpe?g|png|gif|webp|bmp|heic)$/i.test(n);
async function sendFiles(chat,files){const g=chat.startsWith('g:')?chat.slice(2):null;if(!files.length)return;
  for(const f of files){const k=M.checkText(f.name,MOD);if(k){await selfBan(k);return;}
    if(isImg(f.name)){const k2=await M.checkImage(H.fileUrl(f.path),opts.base,MOD);if(k2){await selfBan(k2);return;}}}
  const tgt=await targetsOf(chat);const on=tgt.filter(isOnline);const ts=Date.now();const multi=on.length>1;
  if(files.length===1){const f=files[0],img=isImg(f.name),base=rid();
    await msgPut({id:base,chat,from:'me',ts,kind:'file',file:{name:f.name,size:f.size,img,path:f.path},state:on.length?'wait':'fail'});st.last[chat]=ts;render();
    for(const u of on){const id=multi?base+'-'+u.slice(-4):base;
      try{const p=await openPeer(u);xfers[id]={id,msg:base,peer:u,chat,file:f,size:f.size,name:f.name,got:0,tr:U.xtrack(f.size),q:Promise.resolve(),recv:false};
        await sendData(p,{k:'file',id,name:f.name,size:f.size,img,ts,g});}catch(e){delete xfers[id];updMsg(base,{state:'fail',err:'傳送失敗：'+e.message});}}
    return;}
  // 同一次選的一批：對方只看到一則相簿
  const bid=rid();const items=[];
  for(const f of files){const img=isImg(f.name);items.push({id:rid(),name:f.name,size:f.size,img,path:f.path,th:img?await mkThumb(f.path):'',state:on.length?'wait':'fail'});}
  await msgPut({id:bid,chat,from:'me',ts,kind:'batch',items,state:on.length?'wait':'fail'});st.last[chat]=ts;render();
  for(const u of on){const sfx=multi?'-'+u.slice(-4):'';
    try{const p=await openPeer(u);
      items.forEach((it,i)=>{const id=it.id+sfx;xfers[id]={id,bid,item:it.id,msg:bid,peer:u,chat,file:files[i],size:it.size,name:it.name,got:0,tr:U.xtrack(it.size),q:Promise.resolve(),recv:false};});
      await sendData(p,{k:'batch',id:bid+sfx,items:items.map(it=>({id:it.id+sfx,name:it.name,size:it.size,img:it.img,th:it.th})),ts,g});
    }catch(e){items.forEach(it=>{delete xfers[it.id+sfx];updFile({bid,item:it.id},{state:'fail',err:'傳送失敗：'+e.message});});}}
}
// 同一個對象一次傳一個檔案，依序排隊
const queues={};
function enqueue(x){const q=queues[x.peer]||(queues[x.peer]={list:[],run:false});q.list.push(x);if(!q.run)runQ(x.peer);}
async function runQ(uid){const q=queues[uid];if(!q)return;q.run=true;while(q.list.length){const x=q.list.shift();await pump(x);}q.run=false;}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const fatalErr=m=>{const e=new Error(m);e.fatal=true;return e;};
// 傳送：斷線會自動重新連線（直連不行就改配對站轉送），問對方收到哪裡再接著傳；連續 2 分鐘接不上才算失敗
async function pump(x){updFile(x,{state:'sending'});let until=0,resume=false;
  for(;;){
    try{if(x.done)throw fatalErr(x.err||'已停止');
      const p=await openPeer(x.peer);
      if(resume){const at=await askAt(p,x.id);if(at<0)throw fatalErr('對方已取消接收');x.got=at;resume=false;updFile(x,{state:'sending'});}
      const step=p.relay?RCHUNK:CHUNK;
      for(let off=x.got;off<x.size;){if(x.done)throw fatalErr(x.err||'已停止');if(peers[x.peer]!==p)throw new Error('連線中斷');
        let buf;try{buf=await H.readChunk(x.file,off,Math.min(step,x.size-off));}catch(e){throw fatalErr('讀取檔案失敗');}
        if(!buf||!buf.byteLength)throw fatalErr('讀取檔案失敗');
        await sendBin(p,x.id,buf,off);off+=buf.byteLength;x.got=off;until=0;prog(x);}
      await sendData(p,{k:'done',id:x.id});x.done=true;return updFile(x,{state:'sent'});
    }catch(e){
      if(x.done)return; // 別處已處理（對方拒絕、對方回報失敗、斷線停止）
      if(e.fatal){x.done=true;x.err=e.message;return updFile(x,{state:'fail',err:e.message});}
      if(!until)until=Date.now()+120000;
      if(Date.now()>until){x.done=true;return updFile(x,{state:'fail',err:'連線中斷，重試 2 分鐘仍無法續傳（'+e.message+'）'});}
      updFile(x,{state:'retry'});resume=true;await sleep(3000);}
  }}
async function acceptFile(id,yes){const f=pendingFiles[id];if(!f)return;delete pendingFiles[id];const p=peers[f.peer];
  const x={id,msg:id,bid:f.bid,item:f.bid?id:null,peer:f.peer,chat:f.chat,name:f.name,size:f.size,img:f.img,got:0,tr:U.xtrack(f.size),q:Promise.resolve(),recv:true,handle:null};
  if(!yes){sendTo(f.peer,{k:'reject',id}).catch(()=>{});return updFile(x,{state:'rejected'});}
  xfers[id]=x;x.exp=0;await updFile(x,{state:'recving'});
  try{await sendTo(f.peer,{k:'accept',id});}catch(e){x.done=true;updFile(x,{state:'fail',err:'連不上對方：'+e.message});}}
async function acceptBatch(bid,ids){const m=await msgGet(bid);if(!m)return;for(const it of m.items){if(it.state!=='ask')continue;await acceptFile(it.id,!ids||ids.includes(it.id));}}
function pickBatch(bid){msgGet(bid).then(m=>{if(!m)return;const ask=m.items.filter(i=>i.state==='ask');
  const d=U.dialog('<h3>選擇要接收的檔案</h3><div class="cx-pick">'+ask.map(i=>'<label class="cx-f"><input type="checkbox" checked value="'+esc(i.id)+'">'+(i.th?'<img src="'+esc(i.th)+'" class="cx-pth" alt="">':U.bubble(i.img?'img':fileIcon(i.name),i.img?'g':'c',32))+'<span class="ell" style="flex:1">'+esc(i.name)+'</span><span class="note">'+U.size(i.size)+'</span></label>').join('')+'</div><div class="acts"><button class="btn out" data-a="no">取消</button><button class="btn pri" data-a="ok">接收所選</button></div>');
  d.node.addEventListener('click',async e=>{const a=e.target.closest('[data-a]');if(!a)return;if(a.dataset.a==='no')return d.close();
    const ids=[...d.node.querySelectorAll('input:checked')].map(x=>x.value);d.close();acceptBatch(bid,ids);});});}

// ---------- 畫面 ----------
let view={scr:'home',tab:'all',chat:null};
function render(){if(!root)return;
  if(st.banned)return drawBanned();
  if(view.scr==='chat')return drawChat();
  if(view.scr==='set')return drawSet();
  drawHome();}
function back(){if(view.scr!=='home'){view={scr:'home',tab:view.tab};render();return true;}return false;}
function statusRow(){return '<div class="cx-set cx-st-row"><span>我的狀態'+(st.conn?'':'<small class="note">（連線配對站中…）</small>')+'</span><div class="seg"><button data-a="on" class="'+(st.online?'on':'')+'">在線</button><button data-a="off" class="'+(st.online?'':'on')+'">離線</button></div>'+(opts.gear?'<button class="cx-gear" data-a="set" aria-label="設定">'+gearSvg+'</button>':'')+'</div>';}
const gearSvg='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5f3dc4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/></svg>';
const backSvg='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4a3a32" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>';
const sendSvg='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
async function lastOf(){const all=await allMsgs();const last={};all.forEach(m=>{const l=last[m.chat];if(!l||m.ts>l.ts)last[m.chat]=m;});return last;}
function preview(m){if(!m)return '';if(m.kind==='call')return m.text;if(m.kind==='file')return m.file.name;if(m.kind==='kick')return '已自動踢出';if(m.state==='masked')return '（訊息已遮蔽）';return m.text;}
let homeSeq=0,codeBusy=false;
async function drawHome(){const seq=++homeSeq;if(!st.nick)return drawNick();if(st.conn&&!(st.code&&st.codeExp>Date.now())&&!codeBusy){codeBusy=true;newCode().finally(()=>{codeBusy=false;});}const last=await lastOf();if(seq!==homeSeq||view.scr!=='home')return;
  const codeLeft=st.code&&st.codeExp>Date.now();
  const rows=[];
  if(view.tab!=='group')Object.values(st.friends).forEach(f=>rows.push({chat:'u:'+f.uid,name:f.name,key:f.uid,on:f.online&&!f.banned,banned:f.banned,last:last['u:'+f.uid]}));
  if(view.tab!=='friend')Object.values(st.groups).forEach(g=>rows.push({chat:'g:'+g.gid,name:g.name+'（'+g.members.length+' 人）',key:g.gid,on:g.members.some(x=>x.uid!==st.uid&&x.online),last:last['g:'+g.gid]}));
  rows.sort((a,b)=>((b.last&&b.last.ts)||0)-((a.last&&a.last.ts)||0));
  root.innerHTML='<div class="page cx">'+statusRow()+
    st.reqs.map(r=>'<div class="cx-ask cx-wide"><div class="cx-file">'+av(r.from.name,r.from.uid,36)+'<div class="tx"><span>'+esc(r.from.name)+' 想加你為好友</span><span>你同意前，對方看不到你，也不能傳東西</span></div></div><div class="cx-row"><button class="btn pri" data-req="accept" data-id="'+r.id+'">接受</button><button class="btn out" data-req="reject" data-id="'+r.id+'">拒絕</button><button class="btn out cx-red" data-req="block" data-id="'+r.id+'">封鎖</button></div></div>').join('')+
    '<div class="card glass"><div class="ttl"><span>我的私密碼</span><span class="note">用一次就失效・10 分鐘內有效</span></div><div class="cx-code">'+(codeLeft?st.code:'－－－－－－－')+'</div><div class="cx-row"><button class="btn out" data-a="qr" style="flex:1"'+(codeLeft?'':' disabled')+'>'+U.ic('qr',null,18)+'顯示 QR Code</button><button class="btn out" data-a="code" style="flex:1">'+(codeLeft?'換一組':'產生私密碼')+'</button></div></div>'+
    '<div class="card glass"><div class="ttl"><span>輸入對方的私密碼</span><span class="note">只要輸入一次</span></div><div class="cx-row"><input class="cx-in" inputmode="numeric" maxlength="7" placeholder="7 位數字" id="cx-add"><button class="btn pri" data-a="add">'+U.ic('plus','#0f5f52',18)+'加好友</button></div></div>'+
    '<div class="cx-row" style="justify-content:space-between"><div class="seg"><button data-tab="all" class="'+(view.tab==='all'?'on':'')+'">全部</button><button data-tab="friend" class="'+(view.tab==='friend'?'on':'')+'">好友</button><button data-tab="group" class="'+(view.tab==='group'?'on':'')+'">群組</button></div>'+(view.tab==='group'?'<button class="btn out" data-a="newgroup" style="height:34px">'+U.ic('plus',null,16)+'建立群組</button>':'')+'</div>'+
    (rows.length?rows.map(r=>'<div class="cx-f" data-chat="'+r.chat+'">'+av(r.name,r.key)+'<div class="tx"><span>'+esc(r.name)+'</span><span>'+esc(preview(r.last))+(r.last?'・'+fmtT(r.last.ts):'')+'</span></div><span class="cx-st '+(r.banned?'cx-redt':r.on?'cx-ont':'')+'"><i class="cx-dot" style="background:'+(r.banned?'#ec6b62':r.on?'#3fb1a5':'#c3c9ce')+'"></i>'+(r.banned?'已停用':r.on?'在線':'離線')+'</span>'+(r.chat[0]==='u'?'<button class="cx-mo" data-a="friend" data-u="'+esc(r.key)+'" aria-label="刪除或封鎖 '+esc(r.name)+'" title="刪除、封鎖"><i></i><i></i><i></i></button>':'')+'</div>').join('')+'<span class="note" style="text-align:center">點好友就能聊天、傳檔案，不用再輸入碼</span>'
      :'<span class="note" style="text-align:center;padding:10px">'+(view.tab==='group'?'還沒有群組':'還沒有好友，把你的私密碼給對方，或輸入對方的私密碼')+'</span>')+
    '</div>';
  const inp=root.querySelector('#cx-add');if(inp)inp.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)doAdd();});
}
async function doAdd(){const v=(root.querySelector('#cx-add').value||'').replace(/\D/g,'');if(v.length!==7)return U.toast('私密碼是 7 位數字');
  try{const r=await req({t:'add',code:v});if(r.t==='author'){U.toast('已綁定為作者，作者私密碼 '+r.code+' 會連到這台裝置');}else U.toast('已送出好友邀請，等對方接受');root.querySelector('#cx-add').value='';}catch(e){U.toast(e.message);}}
async function newCode(){try{const r=await req({t:'code'});st.code=r.code;st.codeExp=r.exp;render();setTimeout(render,r.exp-Date.now()+500);}catch(e){U.toast(e.message);}}
function showQr(){if(!(st.code&&st.codeExp>Date.now()))return;
  const qr=window.SQR?window.SQR.svg('surge-private:'+st.code,6):'';
  U.dialog('<h3>我的私密碼</h3>'+(qr?'<div style="display:flex;justify-content:center;background:#fff;border-radius:16px;padding:10px">'+qr+'</div>':'')+'<div class="cx-code">'+st.code+'</div><p class="note" style="text-align:center">對方在 Surge 私密頁輸入這組數字，或用 QR Code 掃描</p><div class="acts"><button class="btn pri" onclick="this.closest(\'.mask\').click()">關閉</button></div>');}
// 好友名單右邊的⋯：刪除（之後可再加回）、封鎖（對方再邀請也收不到）
function friendMenu(uid){const f=st.friends[uid];if(!f)return;
  const d=U.dialog('<h3>'+esc(f.name)+'</h3><div class="cx-fm"><button class="btn out" data-a="unfriend">'+U.ic('trash','currentColor',18)+'刪除好友</button><span class="note">從兩邊的好友名單拿掉，之後輸入私密碼可以再加回來</span><button class="btn out cx-red" data-a="block">'+U.ic('x','currentColor',18)+'封鎖</button><span class="note">從兩邊的好友名單拿掉，對方再邀請你也收不到，對方不會知道被封鎖</span></div><div class="acts"><button class="btn out" data-a="no">取消</button></div>');
  d.node.addEventListener('click',async e=>{const b=e.target.closest('[data-a]');if(!b)return;const act=b.dataset.a;d.close();if(act==='no')return;
    if(!await U.confirmBox(act==='block'?'封鎖「'+f.name+'」？':'刪除「'+f.name+'」？',act==='block'?'目前沒有解除封鎖的按鈕，封鎖後對方加不回你。這台的聊天紀錄會留著。':'這台的聊天紀錄會留著，再加回來就看得到。'))return;
    try{await req({t:act,uid});}catch(er){return U.toast(er.message);}
    if(window.SCall)SCall.drop(uid);delete st.friends[uid];endPeer(uid,'unfriend');saveLists();if(view.chat==='u:'+uid)view={scr:'home',tab:view.tab};render();U.toast(act==='block'?'已封鎖':'已刪除好友');});}
// 暱稱：好友、群組、邀請都只顯示暱稱，不顯示裝置名稱；第一次進私密要先取暱稱
function nickOk(n){n=String(n||'').trim();if(!n)return '請輸入暱稱';if(n.length>12)return '暱稱最多 12 個字';if(M.checkText(n))return '暱稱不能用這些字';return '';}
async function saveNick(n){n=String(n||'').trim();const bad=nickOk(n);if(bad){U.toast(bad);return false;}const first=!st.nick;st.nick=n;kvSet('nick',n);if(first){st.online=true;kvSet('online',true);if(st.conn)wsSend({t:'status',online:true});}notifyActive();if(st.conn)wsSend({t:'name',name:n});return true;}
function drawNick(){root.innerHTML='<div class="page cx">'+statusRow()+
  '<div class="card glass"><div class="ttl"><span>先取一個暱稱</span><span class="note">好友看到的是暱稱，不會顯示裝置名稱</span></div><div class="cx-row"><input class="cx-in" id="cx-nick" maxlength="12" placeholder="最多 12 個字" style="letter-spacing:0;font-size:16px"><button class="btn pri" data-a="nicksave">確定</button></div></div></div>';
  const i=root.querySelector('#cx-nick');i.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)saveNick(i.value).then(ok=>ok&&render());});}
function editNick(){const d=U.dialog('<h3>我的暱稱</h3><input type="text" class="cx-in" id="cx-nk2" maxlength="12" placeholder="最多 12 個字" style="letter-spacing:0;font-size:15px" value="'+esc(st.nick||'')+'"><div class="acts"><button class="btn out" data-a="no">取消</button><button class="btn pri" data-a="ok">儲存</button></div>');
  d.node.addEventListener('click',async e=>{const a=e.target.closest('[data-a]');if(!a)return;if(a.dataset.a==='no')return d.close();if(await saveNick(d.node.querySelector('#cx-nk2').value)){d.close();render();}});}
async function newGroup(){const fs=Object.values(st.friends).filter(f=>!f.banned);if(!fs.length)return U.toast('先加好友才能建立群組');
  const d=U.dialog('<h3>建立群組</h3><input type="text" class="cx-in" id="cx-gn" placeholder="群組名稱" style="letter-spacing:0;font-size:15px"><div class="cx-pick">'+fs.map(f=>'<label class="cx-f"><input type="checkbox" value="'+f.uid+'">'+av(f.name,f.uid,32)+'<span style="flex:1">'+esc(f.name)+'</span></label>').join('')+'</div><div class="acts"><button class="btn out" data-a="no">取消</button><button class="btn pri" data-a="ok">建立</button></div>');
  d.node.addEventListener('click',async e=>{const a=e.target.closest('[data-a]');if(!a)return;if(a.dataset.a==='no')return d.close();
    const mem=[...d.node.querySelectorAll('input[type=checkbox]:checked')].map(x=>x.value);if(!mem.length)return U.toast('請選擇好友');
    try{const r=await req({t:'group',name:d.node.querySelector('#cx-gn').value,members:mem});st.groups[r.group.gid]=r.group;saveLists();d.close();render();}catch(er){U.toast(er.message);}});}

// 聊天室
let chatSeq=0;
function chatInfo(chat){if(chat.startsWith('u:')){const f=st.friends[chat.slice(2)]||{uid:chat.slice(2),name:'好友',online:false};return {name:f.name,key:f.uid,on:f.online&&!f.banned,banned:f.banned,peer:f.uid};}
  const g=st.groups[chat.slice(2)]||{gid:chat.slice(2),name:'群組',members:[]};const on=g.members.filter(x=>x.uid!==st.uid&&x.online).length;return {name:g.name+'（'+g.members.length+' 人）',key:g.gid,on:on>0,group:g,onCount:on};}
async function drawChat(){const seq=++chatSeq;const chat=view.chat;const info=chatInfo(chat);const msgs=await msgsOf(chat);if(seq!==chatSeq||view.scr!=='chat'||view.chat!==chat)return;
  const p=info.peer?peers[info.peer]:null;const connected=info.peer?!!(p&&p.open):Object.values(peers).some(x=>x.open&&info.group.members.some(m=>m.uid===x.uid));
  const stTxt=info.banned?'已停用連線':info.group?(info.onCount?info.onCount+' 人在線':'全部離線'):(info.on?(connected?'在線・私密連接中':'在線'):'離線');
  const keepDraft=root.querySelector('#cx-msg')?root.querySelector('#cx-msg').value:'';
  let lastDay='',html='';
  msgs.forEach(m=>{const day=new Date(m.ts).toDateString();if(day!==lastDay){lastDay=day;html+='<span class="cx-time">'+fmtT(m.ts)+'</span>';}html+=bubbleOf(m,!!info.group);});
  const canSend=!info.banned&&info.on&&st.conn;
  root.innerHTML='<div class="page fixed cx" style="padding-bottom:10px">'+
    '<div class="cx-top glass"><button class="cx-ib" data-a="back" aria-label="返回">'+backSvg+'</button>'+av(info.name,info.key,36)+'<div style="flex:1;display:flex;flex-direction:column;min-width:0"><span class="ell" style="font-size:15px">'+esc(info.name)+'</span><span class="cx-st '+(info.banned?'cx-redt':info.on?'cx-ont':'')+'"><i class="cx-dot" style="background:'+(info.banned?'#ec6b62':info.on?'#3fb1a5':'#c3c9ce')+'"></i>'+stTxt+'</span></div>'+
    (info.peer&&window.SCall?'<button class="cx-ib cx-tel" data-a="call" aria-label="語音通話（試用）" title="語音通話（試用）"'+(canSend?'':' disabled')+'>'+U.ic('tel','#0f5f52',20)+'</button>':'')+
    '<button class="cx-ib cx-alb" data-a="album" aria-label="相簿／檔案">'+U.ic('img','#0b7285',20)+'</button>'+
    '</div>'+
    (anyActive()?'<div class="banner" style="padding:6px 12px">'+U.ic('usb',null,16)+'私密在線中，投影功能已停用</div>':'')+
    '<div class="cx-msgs" id="cx-msgs">'+(html||'<span class="note" style="text-align:center;margin-top:20px">還沒有訊息</span>')+'</div>'+
    '<div class="cx-bar2 glass"><button class="cx-rb" data-a="file" style="background:var(--o-p)"'+(canSend?'':' disabled')+'>'+U.ic('plus','#b45a12',20)+'</button><input class="cx-in" id="cx-msg" placeholder="'+(info.banned?'對方已停用連線，無法傳送':canSend?'輸入訊息':st.conn?'對方離線，無法傳送':'連線配對站中…')+'"'+(canSend?'':' disabled')+'><button class="cx-rb" data-a="send" style="background:'+(canSend?'var(--teal)':'#c3c9ce')+'"'+(canSend?'':' disabled')+'>'+sendSvg+'</button></div></div>';
  const box=root.querySelector('#cx-msgs');box.scrollTop=box.scrollHeight;
  const inp=root.querySelector('#cx-msg');if(keepDraft)inp.value=keepDraft;
  inp.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();doSend();}});
  root.querySelectorAll('.cx-thumb[data-src]').forEach(im=>{im.src=im.dataset.src;});}
function bubbleOf(m,group){
  if(m.kind==='call')return '<span class="cx-time cx-clog">'+U.ic('tel','currentColor',13)+esc(m.text)+'・'+hm(m.ts)+'</span>';
  if(m.kind==='kick')return '<div class="cx-ask cx-kick"><span class="cx-redt" style="font-size:14px">偵測到'+esc(m.text)+'內容，已自動踢出對方</span><span class="note">對方的私密連線功能已停用，不能再連線任何人</span><div class="cx-row"><button class="btn out" data-a="delchat">刪除對話</button></div></div>';
  const me=m.from==='me';const cls='cx-b '+(me?'me':'you');
  const who=group&&!me?'<span class="cx-who">'+esc(nameOf(m.from))+'</span>':'';
  const stTxt=m.state==='fail'&&!me?'接收失敗':{sending:'傳送中',sent:'已傳送',part:'部分成員離線',fail:'對方離線，無法傳送',retry:'連線中斷，自動重新連線續傳中',wait:'等對方接收',rejected:'對方已拒絕',recving:'接收中',done:'已接收'}[m.state]||'';
  if(m.state==='masked')return '<div class="'+cls+'" style="color:var(--mut)">'+who+'（訊息已遮蔽）<small>'+hm(m.ts)+'</small></div>';
  if(m.kind==='batch')return batchBubble(m,me,cls,who,stTxt);
  let body='';
  if(m.kind==='text')body=esc(m.text).replace(/\n/g,'<br>');
  else{const f=m.file;const path=m.path||f.path;
    if(f.img&&path&&(me||m.state==='done'))body='<img class="cx-img cx-thumb" data-src="'+esc(H.thumbUrl(path))+'" data-open="'+esc(path)+'" alt="">';
    else body='<div class="cx-file"'+(path&&(me||m.state==='done')?' data-open="'+esc(path)+'"':'')+'>'+U.bubble(f.img?'img':fileIcon(f.name),f.img?'g':'c',36)+'<div class="tx"><span class="ell">'+esc(f.name)+'</span><span>'+(m.state==='ask'?esc(nameOf(m.from))+' 傳來 ':'')+U.size(f.size)+'</span></div></div>';
    const x=Object.values(xfers).find(z=>(z.msg===m.id||z.id===m.id)&&!z.done&&(z.recv||z.started));
    if(x)body+='<div class="cx-pinfo" data-x="'+x.id+'">'+esc(x.info||'準備中')+'</div><div class="cx-bar"><i data-xb="'+x.id+'" style="width:'+(x.pct||0)+'%"></i></div>';
    if(m.state==='ask')return '<div class="cx-ask">'+who+body+'<div class="cx-row"><button class="btn pri" data-acc="'+m.id+'">接收</button><button class="btn out" data-rej="'+m.id+'">拒絕</button></div></div>';}
  const fail=m.state==='fail'&&me;
  return '<div class="'+cls+'"'+(fail?' style="opacity:.6"':'')+(m.kind==='file'&&m.file.img?' data-img="1"':'')+'>'+who+body+'<small>'+hm(m.ts)+(stTxt&&!fail?'・'+stTxt:'')+'</small></div>'+(fail?'<span class="cx-fail">'+esc(m.err||'對方離線，無法傳送')+'</span>':'')+(m.state==='fail'&&!me&&m.err?'<span class="cx-fail" style="align-self:flex-start">'+esc(m.err)+'</span>':'');}
function batchBubble(m,me,cls,who,stTxt){const n=m.items.length,allImg=m.items.every(i=>i.img);
  const show=m.items.slice(0,9);
  const cells=show.map((i,k)=>{const path=i.path;const ok=path&&(me||i.state==='done');const more=k===8&&n>9?'<span class="cx-more">+'+(n-9)+'</span>':'';
    if(i.img){const src=ok?H.thumbUrl(path):i.th;return '<span class="cx-cell"'+(ok?' data-open="'+esc(path)+'"':'')+'>'+(src?'<img class="cx-thumb" data-src="'+esc(src)+'" alt="">':U.bubble('img','g',30))+(i.state==='rejected'||i.state==='fail'?'<i class="cx-x">×</i>':'')+more+'</span>';}
    return '<span class="cx-cell cx-fcell"'+(ok?' data-open="'+esc(path)+'"':'')+'>'+U.bubble(fileIcon(i.name),'c',30)+'<em class="ell">'+esc(i.name)+'</em>'+(i.state==='rejected'||i.state==='fail'?'<i class="cx-x">×</i>':'')+more+'</span>';}).join('');
  const tot=m.items.reduce((a,i)=>a+i.size,0);
  const xs=Object.values(xfers).filter(z=>z.bid===m.id&&(z.recv||z.started));let prog='';
  if(xs.some(z=>!z.done)){const got=xs.reduce((a,z)=>a+z.got,0),all=xs.reduce((a,z)=>a+z.size,0);const cur=xs.find(z=>!z.done);prog='<div class="cx-pinfo" data-bx="'+m.id+'">'+esc(cur&&cur.info||'準備中')+'</div><div class="cx-bar"><i data-bxb="'+m.id+'" style="width:'+(all?Math.round(got/all*100):0)+'%"></i></div>';}
  const done=m.items.filter(i=>i.state==='done'||i.state==='sent').length;
  const head='<div class="cx-bhead"><span>共 '+n+(allImg?' 張':' 個檔案')+'・'+U.size(tot)+'</span>'+(done&&done<n?'<span class="note">'+(me?'已傳 ':'已收 ')+done+'</span>':'')+'</div>';
  const body=who+head+'<div class="cx-grid'+(show.length<3?' c'+show.length:'')+'">'+cells+'</div>'+prog;
  if(m.state==='ask'&&!me)return '<div class="cx-ask cx-batch">'+body+'<div class="cx-row"><button class="btn pri" data-bacc="'+m.id+'">全部接收</button><button class="btn out" data-bpick="'+m.id+'">挑選</button><button class="btn out" data-brej="'+m.id+'">拒絕</button></div></div>';
  const fail=m.state==='fail'&&me;
  return '<div class="'+cls+' cx-batch"'+(fail?' style="opacity:.6"':'')+'>'+body+'<small>'+hm(m.ts)+(stTxt&&!fail?'・'+stTxt:'')+'</small></div>'+(fail?'<span class="cx-fail">'+esc((m.items.find(i=>i.err)||{}).err||m.err||'對方離線，無法傳送')+'</span>':'');}
function fileIcon(n){const e=(n.split('.').pop()||'').toLowerCase();if(/mp4|mov|mkv|avi|webm|3gp/.test(e))return 'vid';if(/mp3|m4a|wav|flac|aac|ogg/.test(e))return 'mus';if(/zip|rar|7z|gz|tar/.test(e))return 'zip';if(e==='apk')return 'apk';return 'doc';}
function nameOf(uid){if(uid===st.uid)return '我';if(st.friends[uid])return st.friends[uid].name;for(const g of Object.values(st.groups)){const x=g.members.find(m=>m.uid===uid);if(x)return x.name;}return '對方';}
function drawProg(x){if(!root)return;if(x.bid){const xs=Object.values(xfers).filter(z=>z.bid===x.bid&&(z.recv||z.started));const got=xs.reduce((a,z)=>a+z.got,0),all=xs.reduce((a,z)=>a+z.size,0);const a=root.querySelector('[data-bx="'+x.bid+'"]'),b=root.querySelector('[data-bxb="'+x.bid+'"]');if(a)a.textContent=x.info;if(b){b.style.width=(all?Math.round(got/all*100):0)+'%';return;}if(view.scr==='chat'&&view.chat===x.chat)render();return;}const a=root.querySelector('[data-x="'+x.id+'"]'),b=root.querySelector('[data-xb="'+x.id+'"]');if(a)a.textContent=x.info;if(b)b.style.width=(x.pct||0)+'%';else if(view.scr==='chat'&&view.chat===x.chat)render();}
async function doSend(){const inp=root.querySelector('#cx-msg');const v=inp.value;if(!v.trim())return;inp.value='';await sendText(view.chat,v);}
async function doFile(){const files=await H.pickFiles();if(files&&files.length)sendFiles(view.chat,files);}

// 相簿／檔案：這個對話傳過、收過的圖片與檔案，依日期分組（用檔案清單顯示，可多選批次處理）
async function openAlbum(chat){const msgs=await msgsOf(chat);const list=[];
  const add=(name,path,size,ts,img,me)=>{if(path)list.push({name,path,size,mtime:ts,type:img?'image':typeOf(name),me});};
  msgs.forEach(m=>{const me=m.from==='me';
    if(m.kind==='file'){const p=m.path||m.file.path;if(me||m.state==='done')add(m.file.name,p,m.file.size,m.ts,m.file.img,me);}
    if(m.kind==='batch')m.items.forEach(i=>{if(me||i.state==='done')add(i.name,i.path,i.size,m.ts,i.img,me);});});
  list.sort((a,b)=>b.mtime-a.mtime);
  const day=ts=>{const d=new Date(ts);return d.getFullYear()+'/'+String(d.getMonth()+1).padStart(2,'0')+'/'+String(d.getDate()).padStart(2,'0');};
  let g=-1,last='';list.forEach(e=>{const d=day(e.mtime);if(d!==last){last=d;g++;}e.grp=g;e.grpTitle=d;});
  if(!list.length)return U.toast('這個對話還沒有圖片或檔案');
  H.openAlbum('相簿／檔案',chatInfo(chat).name,list);}
function typeOf(n){const e=(n.split('.').pop()||'').toLowerCase();if(/mp4|mov|mkv|avi|webm|3gp/.test(e))return 'video';if(/mp3|m4a|wav|flac|aac|ogg/.test(e))return 'audio';if(/zip|rar|7z|gz|tar/.test(e))return 'zip';if(e==='apk')return 'apk';if(/pdf|docx?|xlsx?|pptx?|txt|csv/.test(e))return 'doc';return 'other';}
// 設定
function drawSet(){root.innerHTML='<div class="page cx">'+
  '<div class="cx-top glass"><button class="cx-ib" data-a="back" aria-label="返回">'+backSvg+'</button><span style="font-size:16px">設定</span></div>'+
  '<div class="ttl"><span>我的暱稱</span></div>'+
  '<div class="cx-set"><span>'+esc(st.nick||'')+'</span><button class="btn out" data-a="nickedit">修改</button></div>'+
  '<div class="ttl"><span>紀錄</span></div>'+
  '<div class="cx-set"><span>對話與檔案紀錄</span><div class="seg"><button data-keep="keep" class="'+(set.keep==='keep'?'on':'')+'">一直保留</button><button data-keep="drop" class="'+(set.keep==='drop'?'on':'')+'">斷線後刪除</button></div></div>'+
  '<button class="btn out cx-red" data-a="clear" style="flex-shrink:0">'+U.ic('trash','#b02a2a',18)+'清除全部紀錄</button>'+
  '<div class="ttl"><span>私密</span></div>'+
  '<div class="cx-set"><span style="display:flex;flex-direction:column">閒置自動斷線<small class="note">只斷這次連線，好友與紀錄保留</small></span><span>'+set.idle+' 分鐘</span></div>'+
  '<div class="cx-set"><span>收到的檔案存放位置</span><span>'+esc(H.saveDirLabel)+'</span></div>'+
  '<div class="ttl"><span>關於</span></div>'+
  '<div class="cx-set"><span>版本</span><span>'+esc(H.version||'')+'</span></div>'+
  '<div class="cx-set"><span>版權</span><span>© 2026 Surge</span></div>'+
  '<div class="ttl"><span>聯繫作者</span></div>'+
  '<button class="btn pri" data-a="mail" style="height:48px;font-size:15px;flex-shrink:0">聯絡作者</button>'+
  '<div class="cx-set"><span>作者私密碼</span><span style="display:flex;align-items:center;gap:8px"><span class="cx-acode">'+esc(st.authorCode)+'</span><button class="btn pri" data-a="addauthor" style="height:32px;font-size:13px">加好友</button></span></div>'+
  '</div>';}
// 被停用
function drawBanned(){root.innerHTML='<div class="page cx"><div class="perm glass" style="margin-top:20px"><span class="cx-av" style="background:#ec6b62;width:64px;height:64px;font-size:26px">!</span>'+
  '<span class="cx-redt" style="font-size:18px">私密連線功能已停用</span><p>系統偵測到你傳送'+esc(st.banned)+'內容，<br>已停用這台裝置的私密連線功能。</p><p class="note">不能加好友、連線、聊天或傳檔案；優化、檔案管理等其他功能照常使用。</p>'+
  '<button class="btn pri" data-a="mail" style="width:100%">聯絡作者</button></div></div>';}
function mail(){H.mail('mailto:'+AUTHOR_MAIL+'?subject='+encodeURIComponent('Surge 私密'));}

// 點擊
async function onClick(e){const t=e.target;
  const a=t.closest('[data-a]');const ch=t.closest('[data-chat]');
  if(t.closest('[data-tab]')){view.tab=t.closest('[data-tab]').dataset.tab;return render();}
  if(t.closest('[data-req]')){const b=t.closest('[data-req]');const id=b.dataset.id;try{await req({t:'respond',id,act:b.dataset.req});}catch(er){U.toast(er.message);}st.reqs=st.reqs.filter(r=>r.id!==id);return render();}
  if(t.closest('[data-keep]')){set.keep=t.closest('[data-keep]').dataset.keep;kvSet('set',set);return render();}
  if(t.closest('[data-bacc]'))return acceptBatch(t.closest('[data-bacc]').dataset.bacc,null);
  if(t.closest('[data-bpick]'))return pickBatch(t.closest('[data-bpick]').dataset.bpick);
  if(t.closest('[data-brej]'))return acceptBatch(t.closest('[data-brej]').dataset.brej,[]);
  if(t.closest('[data-acc]'))return acceptFile(t.closest('[data-acc]').dataset.acc,true);
  if(t.closest('[data-rej]'))return acceptFile(t.closest('[data-rej]').dataset.rej,false);
  if(t.closest('[data-open]')&&!a)return H.openFile(t.closest('[data-open]').dataset.open);
  if(ch&&!a){view={scr:'chat',chat:ch.dataset.chat,tab:view.tab};return render();}
  if(!a)return;
  switch(a.dataset.a){
    case 'on':case 'off':st.online=a.dataset.a==='on';kvSet('online',st.online);if(!st.online&&window.SCall)SCall.drop();if(!st.online)Object.keys(peers).forEach(u=>endPeer(u,'bye',true));wsSend({t:'status',online:st.online});notifyActive();return render();
    case 'set':view={scr:'set',tab:view.tab};return render();
    case 'back':return back();
    case 'code':return newCode();
    case 'qr':return showQr();
    case 'add':return doAdd();
    case 'newgroup':return newGroup();
    case 'send':return doSend();
    case 'file':return doFile();
    case 'clear':if(await U.confirmBox('清除全部紀錄','所有好友與群組的對話和檔案紀錄都會刪除（已收到的檔案仍留在存放位置）。','清除',true)){await msgsClear();U.toast('已清除');}return;
    case 'delchat':if(await U.confirmBox('刪除對話','這個對話的紀錄會全部刪除。','刪除',true)){await msgsDel(view.chat);render();}return;
    case 'mail':return mail();
    case 'nicksave':{const i=root.querySelector('#cx-nick');return saveNick(i&&i.value).then(ok=>ok&&render());}
    case 'nickedit':return editNick();
    case 'friend':return friendMenu(a.dataset.u);
    case 'call':if(window.SCall)SCall.start(view.chat.slice(2));return;
    case 'album':return openAlbum(view.chat);
    case 'addauthor':{if(!st.conn)return U.toast('還沒連上配對站');try{await req({t:'add',code:st.authorCode});U.toast('已送出好友邀請給作者');}catch(er){U.toast(er.message);}return;}
  }}

// ---------- 啟動 ----------
let started=false;
// 電腦端：檔案、圖片直接拖進聊天室就傳送（一次拖多個＝同一批，合成相簿泡泡）；拖文字進來放進輸入框
function canDrop(){if(!H||!H.dropFiles||view.scr!=='chat')return false;const i=chatInfo(view.chat);return !i.banned&&i.on&&st.conn;}
function bindDrop(el){if(el.__pvDrop)return;el.__pvDrop=true;
  const types=e=>[...((e.dataTransfer&&e.dataTransfer.types)||[])];const has=e=>{const t=types(e);return t.includes('Files')||t.includes('text/plain')||t.includes('text/uri-list');};
  el.addEventListener('dragover',e=>{if(!has(e))return;e.preventDefault();const ok=canDrop();e.dataTransfer.dropEffect=ok?'copy':'none';el.classList.toggle('cx-drop',ok);});
  el.addEventListener('dragleave',e=>{if(!el.contains(e.relatedTarget))el.classList.remove('cx-drop');});
  el.addEventListener('drop',async e=>{if(!has(e))return;e.preventDefault();el.classList.remove('cx-drop');
    if(!canDrop()){if(view.scr==='chat')U.toast('對方離線，無法傳送');return;}
    const chat=view.chat;
    if(!types(e).includes('Files')){const tx=e.dataTransfer.getData('text/plain')||e.dataTransfer.getData('text/uri-list').split(/\r?\n/).filter(x=>x&&!x.startsWith('#'))[0]||'';const inp=root.querySelector('#cx-msg');if(tx&&inp){inp.value=(inp.value?inp.value+' ':'')+tx;inp.focus();}return;}
    let fs=[];try{fs=await H.dropFiles(e.dataTransfer);}catch(er){U.toast(er.message);return;}
    if(!fs.length){U.toast('只能拖檔案，資料夾不能傳');return;}sendFiles(chat,fs);});}
async function init(host,el,o){H=host;root=el;opts=o||{};root.addEventListener('click',onClick);bindDrop(root);
  if(started){render();return;}started=true;
  try{const id=await kvGet('id');if(id){st.uid=id.uid;st.tok=id.tok;}const s=await kvGet('set');if(s)set=Object.assign(set,s);const b=await kvGet('banned');if(b)st.banned=b;
    const nk=await kvGet('nick');if(nk)st.nick=nk;const on=await kvGet('online');if(on===false||(on===undefined&&!st.nick))st.online=false;const l=await kvGet('lists');if(l){st.friends=l.friends||{};Object.values(st.friends).forEach(f=>f.online=false);st.groups=l.groups||{};}}catch(e){}
  if(window.SCall)SCall.init({sig,name:u=>(st.friends[u]||{}).name||'好友',avatar:u=>av((st.friends[u]||{}).name,u,40),me:()=>String(st.uid),ready:u=>!!(st.online&&st.nick&&!st.banned&&st.friends[u]),audio:H.callAudio,onRing:H.callRing,
    log:(u,id,text,out)=>{if(!st.friends[u])return;const chat='u:'+u;msgPut({id:'call-'+id,chat,from:out?'me':u,ts:Date.now(),kind:'call',text}).then(()=>{st.last[chat]=Date.now();render();}).catch(()=>{});}});
  render();notifyActive();connect();}
function mount(el){if(root&&root!==el){root.removeEventListener('click',onClick);}root=el;root.addEventListener('click',onClick);bindDrop(root);render();}
window.SPrivate={_raw:(uid,d)=>openPeer(uid).then(p=>sendData(p,d)),init,mount,back,openSettings:()=>{view={scr:'set',tab:view.tab};render();},isActive:anyActive,_st:st};
})();
