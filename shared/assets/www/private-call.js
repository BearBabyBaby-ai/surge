/* Surge 私密：語音通話（試用）。手機、電腦共用。
   一對一、兩台直接連線；配對站只用來通知對方響鈴與交換連線資料，聲音不經過任何伺服器、不錄音。
   作者規定不開付費轉送（TURN），所以直接連不上時照實顯示打不通。 */
(function(){
const U=window.SUI;
const ICE=[{urls:['stun:stun.l.google.com:19302','stun:stun1.l.google.com:19302']}];
const RING=45000, TRY=12000, TRIES=3, LOST=25000;
let X=null, cur=null, card=null;
const rid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const esc=s=>U.esc(s);
const I={tel:'<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
  mic:'<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/>',
  micx:'<path d="M9 9v2a3 3 0 0 0 5 2M15 10V5a3 3 0 0 0-5.8-1M5 11a7 7 0 0 0 11 5.7M19 11a7 7 0 0 1-.6 2.9M12 18v4M3 3l18 18"/>',
  spk:'<path d="M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>'};
Object.assign(U.P,I);
const send=(c,a,o)=>X.sig(c.uid,Object.assign({k:'call',a,id:c.id},o||{}));
const tell=(c,a,o)=>{send(c,a,o).catch(()=>{});};

// ---------- 鈴聲（程式產生，不用音檔） ----------
let ac=null,ringT=null;
function tone(f,at,len,vol){const o=ac.createOscillator(),g=ac.createGain();o.frequency.value=f;o.connect(g);g.connect(ac.destination);
  g.gain.setValueAtTime(0,at);g.gain.linearRampToValueAtTime(vol,at+.03);g.gain.setValueAtTime(vol,at+len-.05);g.gain.linearRampToValueAtTime(0,at+len);o.start(at);o.stop(at+len);}
function ring(incoming){stopRing();
  const once=()=>{try{if(!ac)ac=new AudioContext();ac.resume().catch(()=>{});const t=ac.currentTime+.05;
    if(incoming){[[660,0],[880,.22],[660,.44],[880,.66]].forEach(x=>tone(x[0],t+x[1],.2,.22));if(navigator.vibrate)navigator.vibrate([400,200,400]);}
    else tone(440,t,1,.06);}catch(e){}};
  once();ringT=setInterval(once,incoming?2200:3500);}
function stopRing(){clearInterval(ringT);ringT=null;try{if(navigator.vibrate)navigator.vibrate(0);}catch(e){}if(ac){ac.close().catch(()=>{});ac=null;}}

// ---------- 畫面：上方一張小卡，不擋住聊天 ----------
const clock=c=>{const s=Math.floor((Date.now()-c.t0)/1000);const p=n=>String(n).padStart(2,'0');return (s>=3600?Math.floor(s/3600)+':':'')+p(Math.floor(s/60)%60)+':'+p(s%60);};
const label=c=>c.st==='in'?'來電，要接聽嗎':c.st==='out'?(c.ringing?'對方響鈴中…':'撥號中…'):c.st==='conn'?(c.tries>1?'再試一次（'+c.tries+' / '+TRIES+'）…':'連線中…'):c.lost?'連線不穩，重新連線中…':clock(c);
function draw(){const c=cur;if(!c){if(card){card.remove();card=null;}return;}
  if(!card){card=U.el('<div class="cx-call" role="dialog" aria-label="語音通話"></div>');card.addEventListener('click',onClick);document.body.appendChild(card);}
  const b=(a,ic,tx,cls,on)=>'<button class="cx-cb '+(cls||'')+(on?' on':'')+'" data-c="'+a+'"><i>'+U.ic(ic,'currentColor',22)+'</i>'+tx+'</button>';
  card.innerHTML='<div class="h">'+X.avatar(c.uid)+'<div class="n"><span class="ell">'+esc(X.name(c.uid))+'</span><span class="s"></span></div><span class="try">試用</span></div><div class="bs">'+
    (c.st==='in'?b('no','tel','拒絕','red')+b('yes','tel','接聽','ok'):
      b('mute',c.mute?'micx':'mic',c.mute?'已靜音':'靜音','',c.mute)+(X.audio?b('spk','spk','擴音','',c.spk):'')+b('end','tel','掛斷','red'))+'</div>';
  tick();}
function tick(){if(card&&cur)card.querySelector('.s').textContent=label(cur);}
setInterval(()=>{if(cur&&cur.st==='on')tick();},500);
function onClick(e){const a=e.target.closest('[data-c]');const c=cur;if(!a||!c)return;
  switch(a.dataset.c){
    case 'yes':accept(c);break;
    case 'no':tell(c,'no');finish(c,'已拒絕');break;
    case 'end':hang(c);break;
    case 'mute':c.mute=!c.mute;if(c.mic)c.mic.getAudioTracks().forEach(t=>{t.enabled=!c.mute;});draw();break;
    case 'spk':c.spk=!c.spk;X.audio(true,c.spk,X.name(c.uid));draw();break;}}

// ---------- 麥克風 ----------
async function getMic(){
  if(!navigator.mediaDevices||typeof RTCPeerConnection==='undefined')throw new Error('這台裝置不支援通話');
  try{return await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});}
  catch(e){throw new Error(e.name==='NotFoundError'?'找不到麥克風，無法通話':e.name==='NotReadableError'?'麥克風被其他程式占用，無法通話':'沒有麥克風權限，請到系統設定允許 Surge 使用麥克風');}}

// ---------- 撥出、接聽、結束 ----------
const mk=(uid,id,st,out)=>({uid,id,st,out,pc:null,mic:null,ice:[],tries:0,mute:false,spk:false,t0:0,timers:{}});
const timer=(c,k,ms,fn)=>{clearTimeout(c.timers[k]);c.timers[k]=setTimeout(()=>{if(cur===c)fn();},ms);};
const stop=(c,k)=>clearTimeout(c.timers[k]);
async function start(uid){
  if(cur){U.toast('正在通話中');return;}
  const c=cur=mk(uid,rid(),'out',true);draw();
  try{const m=await getMic();if(cur!==c){m.getTracks().forEach(t=>t.stop());return;}c.mic=m;
    await send(c,'ring');if(cur!==c)return;
    if(!c.ringing)timer(c,'ack',8000,()=>finish(c,'對方的 Surge 還沒更新到有通話的版本，或沒有回應',true));
    timer(c,'ring',RING,()=>{tell(c,'cancel');finish(c,'對方沒有接聽',true);});}
  catch(e){if(cur===c)finish(c,e.message||'撥號失敗',true);}}
async function accept(c){if(c.st!=='in'||c.busy)return;c.busy=true;stopRing();
  try{const m=await getMic();if(cur!==c){m.getTracks().forEach(t=>t.stop());return;}c.mic=m;
    c.st='conn';c.tries=1;draw();await send(c,'yes');if(cur===c)timer(c,'net',TRY*TRIES+6000,()=>noNet(c));}
  catch(e){if(cur!==c)return;tell(c,'no');finish(c,e.message||'接聽失敗',true);}}
const noNet=c=>{tell(c,'net');finish(c,'這個網路打不通，請其中一邊改用 Wi-Fi 再試',true);};
function hang(c){if(c.dc&&c.dc.readyState==='open')try{c.dc.send('end');}catch(e){}
  tell(c,c.st==='out'?'cancel':'end');finish(c,c.st==='out'?'已取消':'');}
function finish(c,msg,show){if(cur!==c)return;cur=null;stopRing();Object.values(c.timers).forEach(clearTimeout);
  const dur=c.t0?clock(c):'';
  if(c.mic)c.mic.getTracks().forEach(t=>t.stop());
  if(c.el){c.el.srcObject=null;c.el.remove();}
  const pc=c.pc;c.pc=null;if(pc)setTimeout(()=>{try{pc.close();}catch(e){}},300); // 留一點時間把「結束」送出去
  if(X.audio&&c.native)X.audio(false,false,'');
  draw();
  const rec=dur?'語音通話 '+dur:c.out?'語音通話・'+(msg||'已結束'):c.st==='in'&&msg!=='已拒絕'?'未接來電':'語音通話・'+(msg||'已結束');
  X.log(c.uid,c.id,rec,c.out);
  if(show&&msg)U.toast(msg);else if(dur)U.toast('通話結束 '+dur);}

// ---------- 直接連線 ----------
function mkPc(c){const pc=new RTCPeerConnection({iceServers:ICE,iceCandidatePoolSize:1});c.pc=pc;
  c.mic.getTracks().forEach(t=>pc.addTrack(t,c.mic));
  c.dc=pc.createDataChannel('ctl',{negotiated:true,id:0});c.dc.onmessage=e=>{if(e.data==='end')finish(c,'');};
  pc.ontrack=e=>{if(!c.el){c.el=document.createElement('audio');c.el.autoplay=true;c.el.style.display='none';document.body.appendChild(c.el);}c.el.srcObject=e.streams[0]||new MediaStream([e.track]);c.el.play().catch(()=>{});};
  pc.onicecandidate=e=>{if(e.candidate&&c.pc===pc)tell(c,'ice',{c:e.candidate});};
  pc.onconnectionstatechange=()=>{if(cur!==c||c.pc!==pc)return;const s=pc.connectionState;
    if(s==='connected')up(c);
    else if(s==='failed'||s==='disconnected'){if(c.t0)lost(c);else if(s==='failed'&&c.out)again(c);}};
  return pc;}
function up(c){stop(c,'net');stop(c,'lost');stop(c,'re');c.lost=false;c.tries=0;
  if(!c.t0){c.t0=Date.now();c.st='on';if(X.audio){c.native=true;X.audio(true,c.spk,X.name(c.uid));}}draw();}
// 講到一半斷掉（換網路）：自動重新連線，接不回來才結束
function lost(c){if(c.lost)return;c.lost=true;tick();timer(c,'lost',LOST,()=>{tell(c,'end');finish(c,'連線中斷，通話已結束',true);});
  const re=()=>{if(c.lost){if(c.pc&&c.pc.connectionState==='connected')return up(c);offer(c,true);timer(c,'re',8000,re);}};if(c.out)timer(c,'re',1500,re);}
async function offer(c,restart){const pc=c.pc;if(!pc)return;
  try{if(pc.signalingState==='have-local-offer')await pc.setLocalDescription({type:'rollback'});
    const o=await pc.createOffer({iceRestart:!!restart});await pc.setLocalDescription(o);await send(c,'offer',{sdp:pc.localDescription,n:c.tries});}catch(e){}}
function again(c){if(c.t0)return;if(c.tries>=TRIES)return noNet(c);c.tries++;draw();offer(c,c.tries>1);timer(c,'net',TRY,()=>again(c));}
async function remote(c,sdp){await c.pc.setRemoteDescription(sdp);const q=c.ice;c.ice=[];for(const i of q)try{await c.pc.addIceCandidate(i);}catch(e){}}

// ---------- 收到對方的通話訊號 ----------
async function onSig(uid,d){const c=cur;
  if(d.a==='ring'){const n=mk(uid,String(d.id).slice(0,40),'in',false);
    if(!X.ready(uid)){tell(n,'busy');return;}
    if(c&&c.uid===uid&&c.out&&c.st==='out'){ // 兩邊同時打給對方：留識別碼小的那通，另一邊直接接起來
      if(X.me()<uid)return;
      stopRing();Object.values(c.timers).forEach(clearTimeout);if(c.mic)c.mic.getTracks().forEach(t=>t.stop());cur=n;n.st='in';draw();tell(n,'ringing');return accept(n);}
    if(c){if(c.uid===uid&&c.id===n.id)return;tell(n,'busy');X.log(uid,n.id,'未接來電',false);return;}
    cur=n;draw();ring(true);if(X.onRing)X.onRing(X.name(uid));tell(n,'ringing');timer(n,'ring',RING+8000,()=>finish(n,''));return;}
  if(!c||c.uid!==uid||c.id!==d.id)return;
  try{switch(d.a){
    case 'ringing':c.ringing=true;stop(c,'ack');if(c.st==='out'){ring(false);tick();}break;
    case 'busy':finish(c,'對方忙線中',true);break;
    case 'no':finish(c,'對方沒有接聽',true);break;
    case 'cancel':finish(c,'');break;
    case 'end':finish(c,'');break;
    case 'net':finish(c,'這個網路打不通，請其中一邊改用 Wi-Fi 再試',true);break;
    case 'yes':if(c.st!=='out'||!c.mic)break;stopRing();stop(c,'ring');stop(c,'ack');c.st='conn';mkPc(c);again(c);break;
    case 'offer':if(c.out||!c.mic)break;if(!c.pc)mkPc(c);if(!c.t0&&d.n){c.tries=+d.n||1;draw();}
      await remote(c,d.sdp);{const a=await c.pc.createAnswer();await c.pc.setLocalDescription(a);tell(c,'answer',{sdp:c.pc.localDescription});}break;
    case 'answer':if(c.out&&c.pc&&c.pc.signalingState==='have-local-offer')await remote(c,d.sdp);break;
    case 'ice':if(!d.c)break;if(c.pc&&c.pc.remoteDescription)await c.pc.addIceCandidate(d.c);else c.ice.push(d.c);break;}
  }catch(e){console.warn('call',d.a,e);}}
window.SCall={init:x=>{X=x;},start,onSig,
  drop:uid=>{const c=cur;if(c&&(!uid||c.uid===uid)){tell(c,c.st==='out'?'cancel':c.st==='in'?'no':'end');finish(c,'');}},
  busy:()=>!!cur,_cur:()=>cur};
})();
