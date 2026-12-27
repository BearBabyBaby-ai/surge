/* Surge 電腦端畫面 */
(function(){
const U=window.SUI, X=window.SExplorer, api=window.surge;
const $=s=>document.querySelector(s), enc=encodeURIComponent;
let SEP='\\';
const state={page:'explorer',devices:[],serial:null,dev:null,link:null,lanBase:null,firstSeen:{}};

// ---------- 分頁 ----------
function show(p){state.page=p;document.querySelectorAll('.tabs button').forEach(b=>b.classList.toggle('on',b.dataset.p===p));document.querySelectorAll('.pg').forEach(s=>s.classList.toggle('on',s.id==='pg-'+p));
  if(p==='phone')renderPhone(); if(p==='analysis'&&!anInit)initAnalysis(); if(p==='opt'&&!optInit)initOpt();}
document.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>show(b.dataset.p));

// ---------- 來源 ----------
function localSource(){
  const s={root:'',sep:SEP,trash:true,
    list:p=>api.fs_list(p), search:(p,q)=>api.fs_search(p,q),
    parent:p=>X.parentOf(p,'',SEP), crumbs:p=>X.crumbsOf(p,'','本機',SEP),
    thumb:e=>(e.type==='image'||e.type==='video')?'surge://thumb/?path='+enc(e.path)+'&t='+Math.round(e.mtime||0):null,
    can:{mkdir:p=>p!=='',copy:p=>p!=='',move:p=>p!=='',rename:p=>p!=='',delete:p=>p!==''}, canDrop:p=>p!=='',
    mkdir:(d,n)=>api.fs_mkdir(d,n), rename:(p,n)=>api.fs_rename(p,n), delete:ps=>api.fs_delete(ps),
    copy:(ps,d)=>api.fs_copy(ps,d), move:(ps,d)=>api.fs_move(ps,d),
    open:e=>api.fs_open(e.path).catch(er=>U.toast(er.message)),
    drop:async(files,dir)=>{await api.fs_copy(files,dir);},
    actions:[{label:'上傳',k:'o',need:'sel',run:sel=>cloudUpload(sel,null)}]};
  return s;
}
function phoneSource(){
  const L=state.link;
  const s=X.remoteSource({title:'手機',base:L.base,root:L.root,rootLabel:'內部儲存',sep:'/',
    req:(url,method,body)=>api.phone_req(url,method,L.code,body||null),
    thumbUrl:p=>L.base+'/api/thumb?path='+enc(p)+'&code='+enc(L.code),
    open:async e=>{const done=U.busy('開啟中…');try{await api.phone_openRemote(L.base+'/api/file?path='+enc(e.path),L.code,e.name);}catch(er){U.toast(er.message);}done();},
    actions:[{label:'存到電腦',pri:true,need:'file',run:async sel=>{
      const dl=(await api.fs_special()).find(x=>x.label==='下載');
      const dest=await X.pickFolder(localSource(),dl?dl.path:'','存到電腦');if(dest==null)return;
      let n=0;xferStart('手機→電腦',sel);
      try{for(const e of sel){xferName(e.name,sel.length,n);await api.phone_download(L.base+'/api/file?path='+enc(e.path),L.code,dest,e.name);n++;}U.toast('已存 '+n+' 個檔案到電腦');}catch(er){U.toast(er.message);}xferEnd();}},
      {label:'上傳',k:'o',need:'file',run:sel=>cloudUpload(sel,L)}]});
  s.drop=async(files,dir)=>{let n=0;xferStart('電腦→手機',files.map(f=>({name:f.split(/[\\/]/).pop()})));for(const f of files){xferName(f.split(/[\\/]/).pop(),files.length,n);await api.phone_upload(L.base,L.code,dir,f);n++;}xferEnd();U.toast('已傳 '+n+' 個檔案到手機');};
  return s;
}

// ---------- 上傳雲端（透過 Google 雲端硬碟電腦版的同步資料夾） ----------
async function cloudUpload(sel,phone){
  const roots=await api.fs_driveRoots().catch(()=>[]);
  if(!roots.length){U.toast('這台電腦沒有找到 Google 雲端硬碟電腦版，裝好並登入後才能上傳雲端');return;}
  const root=roots[0];
  const src=Object.assign(localSource(),{root,parent:p=>p===root?null:X.parentOf(p,root,SEP),crumbs:p=>X.crumbsOf(p,root,'雲端硬碟',SEP),canDrop:()=>true});
  const dest=await X.pickFolder(src,root,'上傳到雲端硬碟');if(dest==null)return;
  let n=0;xferStart(phone?'手機→雲端':'電腦→雲端',sel);
  try{
    if(phone){for(const e of sel){xferName(e.name,sel.length,n);await api.phone_download(phone.base+'/api/file?path='+enc(e.path),phone.code,dest,e.name);n++;}}
    else{for(const e of sel){xferName(e.name,sel.length,n);await api.fs_copy([e.path],dest);n++;}}
    U.toast('已上傳 '+n+' 個項目到雲端硬碟，由 Google 雲端硬碟電腦版同步');
  }catch(er){U.toast(er.message);}
  xferEnd();
}

// ---------- 傳輸進度 ----------
let xt;
function xferStart(dir,list){clearTimeout(xt);$('#xfer').classList.remove('hidden');$('#xfer-dir').textContent=dir;$('#xfer-name').textContent=list.length>1?list[0].name+' 等 '+list.length+' 個':list[0].name;setPct(0);}
function xferName(n,tot,i){$('#xfer-name').textContent=n+(tot>1?'（'+(i+1)+'/'+tot+'）':'');}
function setPct(p){$('#xfer-bar').style.width=p+'%';$('#xfer-pct').textContent=Math.round(p)+'%';}
function xferEnd(){setPct(100);xt=setTimeout(()=>$('#xfer').classList.add('hidden'),2000);}
api.on('xfer:progress',d=>{if(d.total)setPct(d.got/d.total*100);});

// ---------- 檔案總管頁 ----------
let ex=null, exSrcKind='local';
function explorerPage(){
  const pg=$('#pg-explorer');
  pg.innerHTML='<div style="display:flex;gap:18px;flex:1;min-height:0"><aside class="side glass" id="side"></aside><div class="panel glass exwrap"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 id="ex-title">'+U.bubble('fold','y',34,18)+'檔案總管</h2><span class="hint" id="ex-hint">可把檔案直接拖進來</span></div><div id="ex-host" class="ex-desk" style="flex:1;min-height:0;display:flex;flex-direction:column"></div></div></div>';
  setExplorer('local','');
  renderSide();
  const host=$('#ex-host');
  host.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();host.classList.add('drop');}});
  host.addEventListener('dragleave',e=>{if(e.target===host||!host.contains(e.relatedTarget))host.classList.remove('drop');});
  host.addEventListener('drop',async e=>{e.preventDefault();host.classList.remove('drop');const files=[...e.dataTransfer.files].map(f=>api.filePath(f)).filter(Boolean);if(!files.length||!ex)return;
    const src=ex.src;if(!src.drop||(src.canDrop&&!src.canDrop(ex.path))){U.toast('請先打開要放入的資料夾');return;}
    const done=U.busy('傳送中…');try{await src.drop(files,ex.path);}catch(er){U.toast(er.message);}done();ex.refresh();});
}
function setExplorer(kind,path){
  exSrcKind=kind; if(ex)ex.destroy();
  const src=kind==='phone'?phoneSource():localSource();
  ex=new X.Explorer($('#ex-host'),{source:src,path,desktop:true,prefsKey:'desk-'+kind,defaultView:'detail',onPath:()=>markSide()});
  $('#ex-title').innerHTML=U.bubble(kind==='phone'?'phone':'fold',kind==='phone'?'g':'y',34,18)+(kind==='phone'?'手機檔案（'+U.esc(state.link.name)+'）':'檔案總管');
  markSide();
}
async function renderSide(){
  const side=$('#side'); if(!side)return;
  let root=[];try{root=await api.fs_root();}catch(e){}
  let h='<div class="dev pc">'+U.ic('pc','currentColor',18)+'電腦（本機）</div>';
  h+='<button class="it2" data-k="local" data-p="">'+U.ic('pc','#854d0e',18)+'本機</button>';
  root.filter(e=>e.quick).forEach(e=>{h+='<button class="it2" data-k="local" data-p="'+U.esc(e.path)+'">'+U.ic('fold','#e8a317',18)+U.esc(e.name)+'</button>';});
  root.filter(e=>e.drive).forEach(e=>{const pct=e.total?Math.round((e.total-e.free)/e.total*100):0;h+='<button class="it2" data-k="local" data-p="'+U.esc(e.path)+'">'+U.ic('big','#0b7285',18)+'<span class="dr"><span>'+U.esc(e.name)+'</span>'+(e.total?'<span class="dbar"><i style="width:'+pct+'%"></i></span><span class="dsub">剩餘 '+U.size(e.free)+'／'+U.size(e.total)+'</span>':'')+'</span></button>';});
  if(state.link){const r=state.link.root;
    h+='<div class="dev">'+U.ic('phone','currentColor',18)+'手機（'+U.esc(state.link.name)+'）</div>';
    [['內部儲存',''],['DCIM','/DCIM'],['Camera','/DCIM/Camera'],['Download','/Download'],['Documents','/Documents'],['Pictures','/Pictures'],['Music','/Music'],['Movies','/Movies']].forEach(x=>{h+='<button class="it2" data-k="phone" data-p="'+U.esc(r+x[1])+'">'+U.ic('fold',x[1]?'#e8a317':'#0f6f5f',18)+x[0]+'</button>';});}
  side.innerHTML=h;
  side.onclick=e=>{const b=e.target.closest('.it2');if(!b)return;if(b.dataset.k!==exSrcKind)setExplorer(b.dataset.k,b.dataset.p);else ex.go(b.dataset.p);};
  markSide();
}
function markSide(){document.querySelectorAll('#side .it2').forEach(b=>b.classList.toggle('on',ex&&b.dataset.k===exSrcKind&&b.dataset.p===ex.path));}

// ---------- 檔案分析 ----------
let anInit=false, anRoot=null, anPath=null, anNode=null, hits=[], anSel=null, scanning=false;
function initAnalysis(){
  anInit=true;
  const pg=$('#pg-analysis');
  pg.innerHTML='<div style="display:flex;gap:18px;flex:1;min-height:0"><div class="panel glass" style="flex:1;min-width:0">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2>'+U.bubble('chart','p',34,18)+'檔案分析</h2><span class="hint">方塊越大代表佔用越多空間；點資料夾往下看，點檔案看資訊</span></div>'+
    '<div class="an-tools" id="an-tools"></div><div class="an-prog hidden" id="an-prog"><span class="bar"><i></i></span><span id="an-pt"></span><button class="btn k-r" id="an-stop" style="height:34px">停止</button></div>'+
    '<div class="ex-path"><button class="ex-up" id="an-up" aria-label="上一層">'+U.ic('up','#5e4a3e',20)+'</button><div class="ex-crumbs" id="an-crumbs"></div></div>'+
    '<div class="tm" id="tm"><canvas></canvas><div class="tip hidden"></div><div class="ex-empty" id="tm-empty" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">選一個磁碟或資料夾開始分析</div></div></div>'+
    '<div class="an-side"><div class="panel glass"><h2>'+U.bubble('oth','k',30,16)+'各類檔案</h2><div id="an-cats"></div></div><div class="panel glass" style="flex:1;min-height:0;overflow:auto"><h2>'+U.bubble('search','c',30,16)+'選取項目</h2><div class="selinfo" id="an-sel"><span class="mut">點方塊圖上的檔案或資料夾</span></div></div></div></div>';
  api.fs_root().then(root=>{
    const t=$('#an-tools');
    t.innerHTML=root.filter(e=>e.drive).map(e=>'<button class="btn k-c" data-p="'+U.esc(e.path)+'">'+U.ic('big','currentColor',16)+U.esc(e.name)+'</button>').join('')+
      root.filter(e=>e.quick).map(e=>'<button class="btn k-y" data-p="'+U.esc(e.path)+'">'+U.ic('fold','currentColor',16)+U.esc(e.name)+'</button>').join('')+
      '<button class="btn pri" data-a="pick">'+U.ic('plus','currentColor',16)+'選擇資料夾</button>';
    t.onclick=async e=>{const b=e.target.closest('button');if(!b)return;let p=b.dataset.p;if(b.dataset.a==='pick')p=await api.fs_pickDir();if(p)startScan(p);};
  });
  $('#an-stop').onclick=()=>{api.scan_stop();scanning=false;$('#an-prog').classList.add('hidden');U.toast('已停止');};
  $('#an-up').onclick=()=>{if(anPath&&anPath!==anRoot){const p=X.parentOf(anPath,anRoot,SEP);openNode(p&&p.length>=anRoot.length?p:anRoot);}};
  $('#an-crumbs').onclick=e=>{const a=e.target.closest('a[data-p]');if(a)openNode(a.dataset.p);};
  const cv=$('#tm canvas'), tip=$('#tm .tip');
  cv.addEventListener('mousemove',e=>{const r=cv.getBoundingClientRect();const h=TM.hit(hits,e.clientX-r.left,e.clientY-r.top);if(!h){tip.classList.add('hidden');return;}
    const it=h.item;tip.innerHTML=U.esc(it.name)+'<br>'+U.size(it.size)+(it.dir?'｜'+U.num(it.count)+' 個檔案':'｜'+(U.TYPE[it.type]||U.TYPE.other)[2]);tip.classList.remove('hidden');
    let x=e.clientX-r.left+14,y=e.clientY-r.top+14;if(x+tip.offsetWidth>r.width)x=r.width-tip.offsetWidth-6;if(y+tip.offsetHeight>r.height)y=e.clientY-r.top-tip.offsetHeight-10;tip.style.left=x+'px';tip.style.top=y+'px';});
  cv.addEventListener('mouseleave',()=>tip.classList.add('hidden'));
  cv.addEventListener('click',e=>{const r=cv.getBoundingClientRect();const h=TM.hit(hits,e.clientX-r.left,e.clientY-r.top);if(!h)return;const it=h.item;selectItem(it);if(it.dir&&it.path!==anPath)openNode(it.path);});
  cv.addEventListener('dblclick',e=>{const r=cv.getBoundingClientRect();const h=TM.hit(hits,e.clientX-r.left,e.clientY-r.top);if(h&&!h.item.dir)api.fs_open(h.item.path);});
  new ResizeObserver(()=>{if(anNode)redraw();}).observe($('#tm'));
}
function startScan(p){
  scanning=true; anRoot=p; anPath=p; anNode=null; hits=[]; anSel=null;
  $('#an-prog').classList.remove('hidden'); $('#an-pt').textContent='掃描中…'; $('#tm-empty').classList.remove('hidden'); $('#tm-empty').textContent='掃描中，請稍候…';
  const c=$('#tm canvas'); c.getContext('2d').clearRect(0,0,c.width,c.height);
  $('#an-cats').innerHTML=''; $('#an-sel').innerHTML='<span class="mut">點方塊圖上的檔案或資料夾</span>';
  renderAnCrumbs(); api.scan_start(p);
}
api.on('scan:event',m=>{
  if(m.type==='progress'){$('#an-pt').textContent='已找到 '+U.num(m.files)+' 個檔案｜'+U.size(m.bytes);}
  else if(m.type==='done'){scanning=false;$('#an-prog').classList.add('hidden');renderCats(m);openNode(anRoot);U.toast('分析完成：'+U.num(m.files)+' 個檔案，'+U.size(m.bytes));}
  else if(m.type==='error'){scanning=false;$('#an-prog').classList.add('hidden');U.toast('分析失敗：'+m.message);}
});
function renderCats(m){
  const K=[['image','圖片','g'],['video','影片','o'],['audio','音樂','p'],['doc','文件','c'],['apk','安裝檔','b'],['zip','壓縮檔','l'],['other','其他','k']];
  $('#an-cats').innerHTML='<table class="ct"><thead><tr><th>類型</th><th>大小</th><th>檔案數</th></tr></thead><tbody>'+
    K.filter(k=>m.cats[k[0]].count).sort((a,b)=>m.cats[b[0]].size-m.cats[a[0]].size).map(k=>'<tr><th style="background:var(--'+k[2]+'-t);color:#fff">'+k[1]+'</th><td style="background:var(--'+k[2]+'-l)">'+U.size(m.cats[k[0]].size)+'</td><td style="background:var(--'+k[2]+'-l)">'+U.num(m.cats[k[0]].count)+'</td></tr>').join('')+
    '<tr><th style="background:var(--y-t);color:#fff">全部</th><td style="background:var(--y-l)">'+U.size(m.bytes)+'</td><td style="background:var(--y-l)">'+U.num(m.files)+'</td></tr></tbody></table>';
}
async function openNode(p){anPath=p;anNode=await api.scan_view(p,3);renderAnCrumbs();if(!anNode){$('#tm-empty').classList.remove('hidden');$('#tm-empty').textContent='找不到資料';return;}
  $('#tm-empty').classList.toggle('hidden',!!(anNode.children&&anNode.children.length));$('#tm-empty').textContent='這個資料夾是空的';redraw();selectItem(anNode);}
function redraw(){hits=TM.draw($('#tm canvas'),anNode,U.size);}
function renderAnCrumbs(){const cs=X.crumbsOf(anPath||'',anRoot||'',anRoot?(anRoot.split(/[\\/]/).filter(Boolean).pop()||anRoot):'—',SEP);const cr=$('#an-crumbs');cr.innerHTML=cs.map((c,i)=>(i?'<i>›</i>':'')+'<a data-p="'+U.esc(c.path)+'">'+U.esc(c.label)+'</a>').join('');$('#an-up').disabled=!anPath||anPath===anRoot;}
function selectItem(it){anSel=it;const t=it.dir?U.TYPE.folder:(U.TYPE[it.type]||U.TYPE.other);
  $('#an-sel').innerHTML='<div style="display:flex;align-items:center;gap:10px">'+U.bubble(t[0],t[1],36,19)+'<span>'+U.esc(it.name)+'</span></div><div>大小：'+U.size(it.size)+'</div>'+(it.dir?'<div>檔案數：'+U.num(it.count)+'</div>':'<div>類型：'+t[2]+'</div>'+(it.mtime?'<div>修改日期：'+U.dt(it.mtime)+'</div>':''))+'<div class="mut">'+U.esc(it.path)+'</div>'+
  '<div class="acts"><button class="btn k-g" data-a="open">開啟</button><button class="btn k-c" data-a="reveal">在檔案總管顯示</button>'+(it.path!==anRoot?'<button class="btn k-r" data-a="del">刪除</button>':'')+'</div>';
  $('#an-sel').onclick=async e=>{const a=e.target.closest('[data-a]');if(!a)return;
    if(a.dataset.a==='open'){if(it.dir){show('explorer');if(exSrcKind!=='local')setExplorer('local',it.path);else ex.go(it.path);}else api.fs_open(it.path);}
    else if(a.dataset.a==='reveal'){show('explorer');const par=X.parentOf(it.path,'',SEP);if(exSrcKind!=='local')setExplorer('local',par);else ex.go(par);}
    else if(a.dataset.a==='del'){if(!await U.confirmBox('確定刪除？',it.name+'（移到資源回收筒）','刪除',true))return;const done=U.busy('刪除中…');try{await api.fs_delete([it.path]);done();U.toast('已刪除，重新分析這個資料夾');startScan(anRoot);}catch(er){done();U.toast(er.message);}}};
}

// ---------- 手機 ----------
let mirror=null, mirrorOn=false, pollT;
let lanFail=0;
async function lanAlive(){
  const L=state.link;if(!L)return;
  const ok=await Promise.race([api.phone_req(L.base+'/api/info','GET',L.code,null).then(()=>true,()=>false),new Promise(r=>setTimeout(()=>r(false),5000))]);
  if(ok){lanFail=0;return;}
  if(++lanFail>=2&&state.lanBase){lanFail=0;U.toast('手機連線已中斷');disconnect(true);}
}
async function poll(){
  try{let ds=await api.adb_devices();
    // 手機關掉熱點或網路後，斷線的無線裝置直接移除，不再顯示
    ds.filter(d=>d.wifi&&d.state!=='device'&&d.state!=='unauthorized').forEach(d=>{api.adb_disconnect(d.serial).catch(()=>{});delete state.firstSeen[d.serial];});
    ds=ds.filter(d=>d.state==='device'||d.state==='unauthorized');
    // 手機 Surge 沒開「讓電腦讀取這支手機」就不顯示、不能投影
    const on=await Promise.all(ds.map(d=>d.state==='device'?api.adb_surgeOn(d.serial).catch(()=>null):Promise.resolve(true)));
    state.hiddenOff=ds.filter((d,i)=>on[i]===false).length;
    if(state.serial&&ds.some((d,i)=>d.serial===state.serial&&on[i]===false)){U.toast('手機已關閉「讓電腦讀取這支手機」，連線中斷');ds=ds.filter((d,i)=>on[i]!==false);state.devices=ds;disconnect(true);return;}
    ds=ds.filter((d,i)=>on[i]!==false);
    state.devices=ds;ds.forEach(d=>{if(!state.firstSeen[d.serial])state.firstSeen[d.serial]=Date.now();});
    if(state.lanBase&&!state.serial&&state.link)lanAlive();
    if(state.serial&&!ds.some(d=>d.serial===state.serial&&d.state==='device')){U.toast('手機連線已中斷');disconnect(true);}
    if(state.page==='phone'&&!state.serial&&!state.lanBase){updateConnectDevices();if(!ds.some(d=>d.state==='device'))hotspotAuto();}
  }catch(e){}
}
function statusBar(){
  const st=$('#status');
  if(state.serial||state.lanBase){const d=state.dev||{};const via=state.serial?(isWifi(state.serial)?'同網路連線中':'USB 連線中'):'檔案共用中';
    st.innerHTML='<span class="pill k-g">'+U.esc((d.model||state.link&&state.link.name||'手機'))+'｜'+via+'</span>'+(d.battery!=null?'<span class="pill k-l">電量 '+d.battery+'%</span>':'')+(d.free?'<span class="pill k-y">剩餘容量 '+U.size(d.free)+'</span>':'')+'<button class="btn k-r" id="disc">中斷連線</button>';
    $('#disc').onclick=()=>disconnect();}
  else st.innerHTML='<span class="pill k-k">尚未連線</span>';
}
const isWifi=s=>/:\d+$/.test(s)||s.includes('_adb-tls-connect');
async function disconnect(silent){
  await api.mirror_stop(); mirrorOn=false;
  if(state.serial&&isWifi(state.serial)&&!silent)await api.adb_disconnect(state.serial);
  state.serial=null; state.dev=null; state.link=null; state.lanBase=null;
  statusBar(); renderSide(); if(exSrcKind==='phone')setExplorer('local','');
  if(state.page==='phone')renderPhone();
}
// 電腦連在這支手機的熱點時：USB 連線順便把手機切成網路連線模式，之後拔線也能投影操控
async function hotspotPrep(serial){
  try{const [gws,ips]=await Promise.all([api.net_gateways(),api.adb_ips(serial)]);
    if(!gws.some(g=>ips.includes(g)))return;
    const done=U.busy('開啟熱點無線連線…');
    try{await api.adb_tcpip(serial);for(let i=0;i<20;i++){await new Promise(r=>setTimeout(r,500));const ds=await api.adb_devices();if(ds.some(d=>d.serial===serial&&d.state==='device'))break;}
      done();U.toast('已開啟熱點無線連線，現在可以拔掉 USB 線');}catch(e){done();}
  }catch(e){}
}
let hsLast=0, hsGws=null, hsGwsT=0;
async function hotspotAuto(){
  if(Date.now()-hsLast<8000)return; hsLast=Date.now();
  if(!hsGws||Date.now()-hsGwsT>30000){hsGws=await api.net_gateways().catch(()=>[]);hsGwsT=Date.now();}
  for(const g of hsGws){if(state.devices.some(d=>d.serial===g+':5555'))continue;try{await api.adb_connect(g+':5555');}catch(e){}}
}
async function selectDevice(serial){
  api.adb_grant(serial).then(r=>{if(!r||r.ok)return;const e=r.err||'';
    U.toast(/Unknown package/i.test(e)?'手機還沒裝 Surge，無法設定自動關閉偵錯':/not a changeable|has not requested/i.test(e)?'手機 Surge 版本太舊，請更新後再按一次連線':'手機擋下自動關閉偵錯的授權：'+e.replace(/\s+/g,' ').slice(0,160));}).catch(()=>{});
  if(!isWifi(serial))await hotspotPrep(serial);
  state.serial=serial; state.lanBase=null;
  state.dev=await api.adb_info(serial).catch(()=>({serial}));
  statusBar(); renderPhone();
}
function step(n,txt,k){return '<div class="step" style="background:var(--'+k+'-l)"><span class="n" style="background:'+U.SOLID[k]+'">'+n+'</span>'+txt+'</div>';}
function illu(k,link){const dash=link==='wifi'?' stroke-dasharray="6 6"':'';const line='<svg width="120" height="24" viewBox="0 0 120 24" aria-hidden="true"><path d="M4 12h112" stroke="var(--'+k+'-t)" stroke-width="3" stroke-linecap="round"'+dash+'/></svg>';
  const wb=n=>'<span class="bubble" style="width:56px;height:56px;background:rgba(255,255,255,.9)">'+U.ic(n,'var(--'+k+'-t)',28)+'</span>';
  return '<div class="illu">'+wb('phone')+line+U.bubble(link,k,40,22)+line+wb('pc')+'</div>';}
function renderPhone(){
  const pg=$('#pg-phone');
  if(state.serial||state.lanBase){renderLinked(pg);return;}
  mirrorOn=false;
  pg.innerHTML='<div style="flex:1;min-height:0;overflow:auto"><div style="max-width:1240px;margin:0 auto;display:flex;flex-direction:column;gap:22px;padding-bottom:10px">'+
   '<div style="display:flex;flex-wrap:wrap;gap:22px">'+
    '<div class="cc glass" style="flex:1 1 480px"><div class="hd" style="background:var(--g-p)"><span class="t" style="color:var(--g-t)"><span class="bubble" style="width:40px;height:40px;background:rgba(255,255,255,.85)">'+U.ic('usb','var(--g-t)',22)+'</span>USB 連線</span><span class="chip" style="color:var(--g-t)" id="usb-chip">偵測中…</span></div><div class="bd">'+illu('g','usb')+step(1,'手機開啟「開發者選項」','g')+step(2,'開啟「USB 偵錯」','g')+step(3,'插上 USB 線，手機跳出詢問時按「允許」','g')+'<button class="btn pri" id="usb-go" style="height:52px;font-size:18px">'+U.ic('usb','currentColor',18)+'USB 連線</button></div></div>'+
    '<div class="cc glass" style="flex:1 1 480px"><div class="hd" style="background:var(--c-p)"><span class="t" style="color:var(--c-t)"><span class="bubble" style="width:40px;height:40px;background:rgba(255,255,255,.85)">'+U.ic('wifi','var(--c-t)',22)+'</span>同網路連線</span><span class="chip" style="color:var(--c-t)">手機與電腦同一個 Wi-Fi</span></div><div class="bd">'+illu('c','wifi')+step(1,'手機開發者選項開啟「無線偵錯」，點「使用配對碼配對」','c')+
      '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px"><label class="fld">手機 IP 位址與連接埠<input id="w-hp" placeholder="例如 192.168.1.23:37115"></label><label class="fld">配對碼（6 位數）<input id="w-code" placeholder="手機畫面上的配對碼" inputmode="numeric"></label></div>'+
      '<button class="btn" id="w-go" style="height:52px;font-size:18px;background:linear-gradient(100deg,#d6f3f6,#9fdbe3);color:#0b5f6e">'+U.ic('wifi','currentColor',18)+'配對並連線</button><span class="hint" style="text-align:center">配對一次後，之後同網路下直接按裝置連線</span></div></div>'+
   '</div>'+
   '<div class="panel glass"><h2>'+U.bubble('phone','y',34,18)+'已配對裝置</h2><div id="dev-table"></div></div>'+
   '<div style="display:flex;flex-wrap:wrap;gap:22px">'+
    '<div class="panel glass" style="flex:1 1 480px"><div style="display:flex;justify-content:space-between;align-items:center"><h2>'+U.bubble('pc','b',34,18)+'讓手機讀取這台電腦</h2><button class="btn" id="srv-tg" style="height:38px">…</button></div><div id="srv-info"></div></div>'+
    '<div class="panel glass" style="flex:1 1 480px"><div style="display:flex;justify-content:space-between;align-items:center"><h2>'+U.bubble('fold','o',34,18)+'只用檔案共用</h2><button class="btn pri" id="lan-find" style="height:38px">'+U.ic('search','currentColor',16)+'搜尋手機</button></div><span class="hint">不投影、只讀手機檔案時用。手機 Surge 要先開啟「讓電腦讀取這支手機」。</span><div id="lan-list" style="display:flex;flex-direction:column;gap:6px"></div></div>'+
   '</div></div></div>';
  $('#usb-go').onclick=()=>{const usb=state.devices.filter(d=>!d.wifi);const ok=usb.find(d=>d.state==='device');
    if(ok)selectDevice(ok.serial);else if(usb.some(d=>d.state==='unauthorized'))U.toast('請在手機上按「允許」USB 偵錯');else U.toast(state.hiddenOff?'手機 Surge 請先開啟「讓電腦讀取這支手機」':'沒有偵測到手機：請確認已開啟 USB 偵錯並插上線');};
  $('#w-go').onclick=pairConnect;
  srvCard(); updateConnectDevices();
  $('#lan-find').onclick=lanFind;
}
function updateConnectDevices(){
  const chip=$('#usb-chip'); if(!chip)return;
  const usb=state.devices.filter(d=>!d.wifi);
  const ok=usb.find(d=>d.state==='device'), un=usb.find(d=>d.state==='unauthorized');
  chip.textContent=ok?'已偵測到 '+(ok.model||'手機'):un?'請在手機上按「允許」':state.hiddenOff?'手機 Surge 請先開啟「讓電腦讀取這支手機」':'尚未偵測到手機';
  const t=$('#dev-table');
  const rows=state.devices.slice().sort((a,b)=>(state.firstSeen[b.serial]||0)-(state.firstSeen[a.serial]||0));
  t.innerHTML=rows.length?'<table class="dv"><thead><tr><th style="width:28%">裝置</th><th style="width:18%">連線方式</th><th style="width:26%">最後連線</th><th style="width:28%">操作</th></tr></thead><tbody>'+
    rows.map(d=>{const k=d.wifi?'c':'g';return '<tr><th style="background:var(--'+k+'-l);color:var(--'+k+'-t)">'+U.esc(d.model||d.serial)+'</th><td style="background:#fdf3e0">'+(d.wifi?'同網路':'USB')+'</td><td style="background:#fdf3e0">'+U.dt(state.firstSeen[d.serial])+'</td><td style="background:#fdf3e0"><div style="display:flex;justify-content:center">'+(d.state==='device'?'<button class="btn '+(d.wifi?'k-c':'pri')+'" data-s="'+U.esc(d.serial)+'" style="height:40px;padding:0 22px">連線</button>':'<span class="mut">'+(d.state==='unauthorized'?'等待手機允許':'離線')+'</span>')+'</div></td></tr>';}).join('')+'</tbody></table>':'<div class="ex-empty" style="padding:16px">還沒有偵測到手機</div>';
  t.onclick=e=>{const b=e.target.closest('[data-s]');if(b)selectDevice(b.dataset.s);};
}
async function pairConnect(){
  const hp=$('#w-hp').value.trim(), code=$('#w-code').value.trim();
  if(!/^[\d.]+:\d+$/.test(hp)){U.toast('請輸入手機的 IP 位址與連接埠，例如 192.168.1.23:37115');return;}
  if(!/^\d{6}$/.test(code)){U.toast('配對碼是 6 位數字');return;}
  const done=U.busy('配對中…');
  try{
    await api.adb_pair(hp,code);
    const ip=hp.split(':')[0]; let port=await api.adb_mdnsPort(ip);
    done();
    if(!port){const v=await U.prompt('配對成功。請輸入手機「無線偵錯」畫面上的「IP 位址和通訊埠」',ip+':','連線');if(!v)return;await api.adb_connect(v.trim());await poll();const d=state.devices.find(x=>x.serial===v.trim());selectDevice(d?d.serial:v.trim());return;}
    const d2=U.busy('連線中…');await api.adb_connect(ip+':'+port);d2();await poll();selectDevice(ip+':'+port);
  }catch(e){done();U.toast(e.message);}
  $('#w-code').value='';
}
async function srvCard(){
  const tg=$('#srv-tg'), info=$('#srv-info'); if(!tg)return;
  const paint=i=>{tg.textContent=i.on?'關閉':'開啟';tg.className='btn '+(i.on?'k-r':'pri');tg.style.height='38px';
    info.innerHTML=i.on?'<span class="hint" style="text-align:center">在手機 Surge：檔案管理 › 電腦 › 選這台電腦，輸入這組配對碼</span><div class="code">'+i.code+'</div><span class="hint" style="text-align:center">電腦名稱：'+U.esc(i.name)+'｜IP：'+(i.ips.join('、')||'未連上網路')+'｜USB 連接也可以</span>':'<span class="hint">開啟後手機可以讀取、整理這台電腦的檔案，關掉就停止。</span>';};
  paint(await api.srv_info());
  tg.onclick=async()=>{const i=await api.srv_info();paint(i.on?await api.srv_stop():await api.srv_start());};
}
async function lanFind(){
  const l=$('#lan-list'); l.innerHTML='<div class="ex-empty" style="padding:10px">搜尋中…</div>';
  const ps=await api.phone_discover().catch(()=>[]);
  l.innerHTML=ps.length?ps.map((p,i)=>'<div class="pcrow" data-i="'+i+'" style="display:flex;align-items:center;gap:10px;border-radius:16px;padding:8px 10px;background:var(--g-l);cursor:pointer">'+U.bubble('phone','g',36,19)+'<span style="flex:1"><span>'+U.esc(p.name)+'</span><br><span class="mut" style="font-size:12px">'+U.esc(p.ip)+'</span></span><span class="pill k-g">連線</span></div>').join(''):'<div class="ex-empty" style="padding:10px">找不到手機：請確認手機 Surge 已開啟「讓電腦讀取這支手機」，且在同一個 Wi-Fi</div>';
  l.onclick=e=>{const r=e.target.closest('[data-i]');if(!r)return;const p=ps[+r.dataset.i];state.lanBase='http://'+p.ip+':'+(p.port||8686);state.dev={model:p.name};statusBar();renderPhone();};
}
function renderLinked(pg){
  const hasMirror=!!state.serial&&!!state.link, needCode=!!state.serial&&!state.link;
  pg.innerHTML='<div style="display:flex;gap:22px;flex:1;min-height:0">'+
    '<div class="panel glass mirror" id="mirror-panel"><div class="mtop" style="width:100%;display:flex;justify-content:space-between;align-items:center;gap:8px"><h2>'+U.bubble('phone','g',34,18)+'手機投影</h2><button class="btn k-c" id="fs-btn" style="height:40px">'+U.ic('full','currentColor',16)+'全螢幕</button></div>'+
      '<div class="screen"><div class="frame" id="frame">'+(hasMirror?'<canvas id="mcv"></canvas><div class="ph" id="mph">正在連接手機畫面…</div>':needCode?'<div class="ph">請先在右邊輸入手機 Surge 上的<br>6 位數配對碼，才會開始投影</div>':'<div class="ph">只用檔案共用時不投影。<br>要投影請用 USB 或無線偵錯連線。</div>')+'</div></div>'+
      (hasMirror?'<textarea id="mkb" aria-hidden="true" tabindex="-1"></textarea><div class="mkeys"><button class="btn k-c" data-k="4">返回</button><button class="btn k-c" data-k="3">主畫面</button><button class="btn k-c" data-k="187">多工</button></div>':'')+
      '<div class="hint mtop">'+(hasMirror?'可直接用滑鼠點、滑、滾輪捲動，用鍵盤打字；右鍵是返回':'即時顯示手機目前畫面')+'</div>'+(hasMirror?'<button class="btn k-o mtop" id="trim" style="height:40px">'+U.ic('broom','currentColor',16)+'清除手機全部 App 暫存</button>':'')+'</div>'+
    '<div class="panel glass exwrap"><div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><h2>'+U.bubble('fold','y',34,18)+'檔案共用</h2><span class="hint">兩邊都裝 Surge 時，可直接讀取對方的檔案；可把電腦的檔案直接拖進來</span></div><div id="share" class="ex-desk" style="flex:1;min-height:0;display:flex;flex-direction:column"></div></div></div>';
  $('#fs-btn').onclick=()=>{const m=$('#mirror-panel');if(document.fullscreenElement)document.exitFullscreen();else m.requestFullscreen();};
  if(hasMirror){$('#trim').onclick=async()=>{if(!await U.confirmBox('清除手機全部 App 暫存？','只清各 App 的暫存檔，不動帳號登入資料與 App 設定。','清除'))return;const done=U.busy('清除中…');try{const before=(await api.adb_info(state.serial)).free;await api.adb_trimCaches(state.serial);const after=(await api.adb_info(state.serial)).free;done();U.toast(after>before?'已清除約 '+U.size(after-before):'已清除');state.dev.free=after;statusBar();}catch(e){done();U.toast(e.message);}};startMirror();}
  renderShare();
}
async function startMirror(){
  const cv=$('#mcv'); if(!cv)return;
  if(!('VideoDecoder' in window)){$('#mph').textContent='這台電腦無法解碼手機畫面';return;}
  mirror=new SMirror(cv,(w,h)=>{const ph=$('#mph');if(ph)ph.remove();cv.style.display='block';$('#frame').classList.add('live');fitCanvas();});
  mirrorOn=true; bindControl(cv);
  try{await api.mirror_start(state.serial);}catch(e){mirrorOn=false;const ph=$('#mph');if(ph)ph.innerHTML='投影失敗：'+U.esc(e.message)+'<br><button class="btn pri" id="mre" style="margin-top:10px">重新投影</button>';const b=$('#mre');if(b)b.onclick=()=>renderPhone();}
}
// 投影畫面操控：滑鼠點滑、滾輪、右鍵返回、中鍵主畫面、鍵盤打字（含中文輸入法）
const KEYMAP={Backspace:67,Delete:112,Enter:66,Tab:61,Escape:111,ArrowUp:19,ArrowDown:20,ArrowLeft:21,ArrowRight:22,Home:122,End:123,PageUp:92,PageDown:93};
function bindControl(cv){
  const kb=$('#mkb'); const ctl=c=>{if(mirrorOn&&api.mirrorCtl)api.mirrorCtl(c);};
  const pos=e=>{const r=cv.getBoundingClientRect();const x=Math.round((e.clientX-r.left)/r.width*cv.width),y=Math.round((e.clientY-r.top)/r.height*cv.height);return{x:Math.max(0,Math.min(cv.width-1,x)),y:Math.max(0,Math.min(cv.height-1,y)),w:cv.width,h:cv.height};};
  let down=false;
  const move=e=>{if(down)ctl(Object.assign({t:'touch',action:2},pos(e)));};
  const up=e=>{if(!down)return;down=false;ctl(Object.assign({t:'touch',action:1},pos(e)));window.removeEventListener('mousemove',move);window.removeEventListener('mouseup',up);};
  cv.addEventListener('mousedown',e=>{e.preventDefault();if(kb)kb.focus({preventScroll:true});if(!cv.width)return;
    if(e.button===2){ctl({t:'key',code:4});return;} if(e.button===1){ctl({t:'key',code:3});return;} if(e.button!==0)return;
    down=true;ctl(Object.assign({t:'touch',action:0},pos(e)));window.addEventListener('mousemove',move);window.addEventListener('mouseup',up);});
  cv.addEventListener('contextmenu',e=>e.preventDefault());
  cv.addEventListener('wheel',e=>{e.preventDefault();if(!cv.width)return;const p=pos(e);ctl(Object.assign({t:'scroll',vs:e.deltaY?-Math.sign(e.deltaY):0,hs:e.deltaX?-Math.sign(e.deltaX):0},p));},{passive:false});
  document.querySelectorAll('.mkeys [data-k]').forEach(b=>b.onclick=()=>ctl({t:'key',code:+b.dataset.k}));
  if(!kb)return;
  const flush=()=>{const t=kb.value;kb.value='';if(t)ctl({t:'text',text:t});};
  kb.addEventListener('keydown',e=>{if(e.isComposing||e.keyCode===229)return;const k=KEYMAP[e.key];if(k&&!e.ctrlKey&&!e.altKey&&!e.metaKey){e.preventDefault();ctl({t:'key',code:k});}});
  kb.addEventListener('input',e=>{if(!e.isComposing)flush();});
  kb.addEventListener('compositionend',()=>setTimeout(flush,0));
}
function fitCanvas(){const f=$('#frame'),cv=$('#mcv');if(!f||!cv||!cv.width)return;const box=f.parentNode.getBoundingClientRect();const r=Math.min(box.width/cv.width,box.height/cv.height);cv.style.width=Math.floor(cv.width*r)+'px';cv.style.height=Math.floor(cv.height*r)+'px';}
window.addEventListener('resize',fitCanvas);document.addEventListener('fullscreenchange',()=>setTimeout(fitCanvas,100));
api.on('mirror:packet',p=>{if(mirror&&mirrorOn)mirror.packet(p);});
api.on('mirror:end',msg=>{if(!mirrorOn)return;mirrorOn=false;const f=$('#frame');if(f&&state.serial){f.innerHTML='<div class="ph">'+U.esc(msg)+'<br><button class="btn pri" id="mre" style="margin-top:10px">重新投影</button></div>';$('#mre').onclick=()=>{f.innerHTML='<canvas id="mcv"></canvas><div class="ph" id="mph">正在連接手機畫面…</div>';startMirror();};}});
let shareEx=null;
function renderShare(){
  const host=$('#share');
  if(!state.link){
    host.innerHTML='<div class="linkbox">'+U.bubble('phone','g',64,34)+'<div style="font-size:16px">在手機 Surge：檔案管理 › 電腦 › 開啟「讓電腦讀取這支手機」</div><div class="hint">再輸入手機上顯示的 6 位數配對碼</div><div class="row"><input id="pcode" inputmode="numeric" maxlength="6" placeholder="配對碼"><button class="btn pri" id="plink" style="height:46px">連線</button></div></div>';
    const go=async()=>{const code=$('#pcode').value.trim();if(!/^\d{6}$/.test(code)){U.toast('配對碼是 6 位數字');return;}
      const done=U.busy('連線中…');
      try{const base=state.serial?await api.adb_linkFiles(state.serial):state.lanBase;const info=JSON.parse(await api.phone_req(base+'/api/info','GET',code,null));
        state.link={base,code,name:info.name||'手機',root:info.root||'/storage/emulated/0'};done();
        if(!state.dev||!state.dev.free)state.dev=Object.assign(state.dev||{},{free:info.free,model:(state.dev&&state.dev.model)||info.name});statusBar();renderSide();if(state.serial)renderPhone();else renderShare();}
      catch(e){done();U.toast(e.message);}};
    $('#plink').onclick=go; $('#pcode').onkeydown=e=>{if(e.key==='Enter')go();};
    return;
  }
  if(shareEx)shareEx.destroy();
  const src=phoneSource();
  shareEx=new X.Explorer(host,{source:src,path:state.link.root,desktop:true,prefsKey:'desk-share',defaultView:'lg'});
  host.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();host.classList.add('drop');}};
  host.ondragleave=e=>{if(!host.contains(e.relatedTarget))host.classList.remove('drop');};
  host.ondrop=async e=>{e.preventDefault();host.classList.remove('drop');const files=[...e.dataTransfer.files].map(f=>api.filePath(f)).filter(Boolean);if(!files.length)return;try{await src.drop(files,shareEx.path);}catch(er){U.toast(er.message);}shareEx.refresh();};
}

// ---------- 啟動 ----------

// ---------- 優化（依這台電腦的 Windows 版本與硬體） ----------
let optInit=false, OI=null, OC=[], OS=[], ON=null, OD=null, OV=null;
const optSel=new Set();
function initOpt(){
  optInit=true;
  const pg=$('#pg-opt');
  pg.innerHTML='<div class="opt">'+
    '<div class="panel glass o-sys" id="o-sys"><h2>'+U.ic('pc','#0b7285',22)+'這台電腦</h2><div class="o-load"><span class="spin"></span>偵測系統中…</div></div>'+
    '<div class="panel glass o-clean"><h2>'+U.ic('broom','#b45a12',22)+'清理<span class="sp"></span><button class="btn k-g" id="o-clean-go" disabled>清除勾選項目</button></h2><div id="o-clean"><div class="o-load"><span class="spin"></span>計算中…</div></div></div>'+
    '<div class="panel glass o-speed"><h2>'+U.ic('bolt','#5f3dc4',22)+'加速</h2><div id="o-speed"><div class="o-load"><span class="spin"></span>讀取中…</div></div></div>'+
    '<div class="panel glass o-net"><h2>'+U.ic('wifi','#0f6f5f',22)+'網路加速<span class="sp"></span><button class="btn k-c" id="o-dns-test">測 DNS 速度</button></h2><div id="o-net"><div class="o-load"><span class="spin"></span>讀取中…</div></div></div>'+
    '<div class="panel glass o-start"><h2>'+U.ic('app','#854d0e',22)+'開機啟動程式<span class="sp"></span><span class="hint">關掉的程式開機不會自動執行，隨時可再打開</span></h2><div id="o-start"><div class="o-load"><span class="spin"></span>讀取中…</div></div></div>'+
  '</div>';
  pg.addEventListener('click',optClick);
  loadSys();
}
async function loadSys(){
  try{OI=await api.opt_info();}catch(e){$('#o-sys').querySelector('.o-load').textContent=e.message;return;}
  if(!OI.supported){$('#o-sys').querySelector('.o-load').textContent='這個功能只支援 Windows（目前是 '+OI.name+'）';['#o-clean','#o-speed','#o-net','#o-start'].forEach(s=>$(s).innerHTML='<div class="hint">不支援這個系統</div>');return;}
  paintSys(); loadClean(); paintSpeed(); loadNet(); loadStart();
}
function paintSys(){
  const i=OI, used=i.cTotal-i.cFree, pct=i.cTotal?Math.round(used/i.cTotal*100):0;
  $('#o-sys').innerHTML='<h2>'+U.ic('pc','#0b7285',22)+'這台電腦</h2>'+
    '<div class="o-os">'+U.esc(i.name)+'</div>'+
    '<table class="ct o-kv"><tbody>'+
    '<tr><th>組建</th><td>'+U.esc(i.buildText)+'</td></tr>'+
    '<tr><th>處理器</th><td>'+U.esc(i.cpu||'—')+'</td></tr>'+
    '<tr><th>記憶體</th><td>'+U.size(i.ramTotal)+'（可用 '+U.size(i.ramFree)+'）</td></tr>'+
    '<tr><th>C 槽</th><td>'+(i.media?i.media+'，':'')+'剩 '+U.size(i.cFree)+'／'+U.size(i.cTotal)+'</td></tr>'+
    '<tr><th>電源</th><td>'+U.esc(i.power.name||'—')+'</td></tr>'+
    '</tbody></table>'+
    '<div class="o-bar"><i style="width:'+pct+'%"></i></div>'+
    '<button class="btn pri o-all" data-o="all">'+U.ic('bolt','#0f5f52',18)+'一鍵優化</button>'+
    '<div class="hint">一鍵優化會做：清除勾選的暫存、清 DNS 快取、電源切到最佳效能。資源回收筒、開機程式、DNS 伺服器不會動。</div>';
}
async function loadClean(){
  try{OC=await api.opt_cleanScan();}catch(e){$('#o-clean').innerHTML='<div class="hint">'+U.esc(e.message)+'</div>';return;}
  optSel.clear(); OC.forEach(c=>{if(c.def&&c.size>0)optSel.add(c.id);}); paintClean();
}
const CK=['o','y','c','g','p','r'];
function paintClean(){
  const tot=OC.filter(c=>optSel.has(c.id)).reduce((a,c)=>a+c.size,0);
  $('#o-clean').innerHTML='<div class="o-list">'+OC.map((c,i)=>'<div class="o-row'+(optSel.has(c.id)?' sel':'')+'" data-c="'+c.id+'" style="background:var(--'+CK[i%6]+'-l)"><span class="chk">'+U.ic('check','#fff',14,3)+'</span><span class="tx"><span class="t1">'+U.esc(c.label)+(c.admin?'<span class="o-adm">需系統管理員</span>':'')+'</span><span class="t2">'+U.esc(c.desc)+'</span></span><span class="o-sz" style="color:var(--'+CK[i%6]+'-t)">'+U.size(c.size)+'</span></div>').join('')+'</div>'+
    '<div class="o-sum">已勾選 '+U.size(tot)+'</div>';
  const b=$('#o-clean-go'); b.disabled=!optSel.size;
}
function paintSpeed(){
  const i=OI, best=i.power.guid==='8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c'&&(!i.win11||i.power.overlay==='ded574b5-45a0-4f42-8737-46345c09c238');
  const disk=i.media==='HDD'?['磁碟重組','傳統硬碟（HDD）把零散的檔案排整齊，讀取更快，可能要跑一段時間']:['SSD 最佳化（TRIM）','告訴 SSD 哪些空間可以回收，維持寫入速度'];
  $('#o-speed').innerHTML='<div class="o-list">'+
    oItem('y','電源模式',i.win11?'Windows 11：切到「高效能」計畫並把電源模式調成「最佳效能」':'Windows 10：切到「高效能」電源計畫',best?'<span class="o-st on">已是最佳效能</span><button class="btn k-k" data-o="pw-bal">還原平衡</button>':'<button class="btn k-y" data-o="pw-best">切換</button>')+
    oItem('p','視覺效果','關掉透明效果、視窗與工作列動畫，畫面切換更俐落','<span id="o-vis"><span class="spin"></span></span>')+
    oItem('c',disk[0],disk[1]+'（C 槽，需系統管理員）','<button class="btn k-c" data-o="disk">執行</button>')+
  '</div>';
  api.opt_visualGet().then(v=>{OV=v;const e=$('#o-vis');if(e)e.innerHTML=v.lite?'<span class="o-st on">已關閉</span><button class="btn k-k" data-o="vis-on">還原</button>':'<button class="btn k-p" data-o="vis-off">關閉</button>';}).catch(()=>{});
}
function oItem(k,t,d,act){return '<div class="o-row" style="background:var(--'+k+'-l)"><span class="tx"><span class="t1">'+t+'</span><span class="t2">'+d+'</span></span><span class="o-act">'+act+'</span></div>';}
async function loadNet(){
  try{ON=await api.opt_net();}catch(e){$('#o-net').innerHTML='<div class="hint">'+U.esc(e.message)+'</div>';return;}
  paintNet();
}
function paintNet(){
  const n=ON, ad=n.adapters;
  const tuneOk=!n.tune||/normal/i.test(n.tune);
  const TN={normal:'標準',disabled:'停用',restricted:'受限',highlyrestricted:'高度受限',experimental:'實驗'};const tn=TN[(n.tune||'').toLowerCase()]||n.tune||'標準';
  let h='<table class="ct o-ad"><thead><tr><th>網路卡</th><th>類型</th><th>速度</th><th>DNS</th></tr></thead><tbody>'+
    (ad.length?ad.map(a=>'<tr><td>'+U.esc(a.name)+'</td><td>'+(a.wifi?'Wi-Fi':'有線')+'</td><td>'+U.esc(a.speed)+'</td><td>'+(a.dns.length?U.esc(a.dns.join('、')):'自動取得')+'</td></tr>').join(''):'<tr><td colspan="4">沒有連線中的網路卡</td></tr>')+
    '</tbody></table>';
  h+='<div id="o-dns">'+(OD?dnsTable():'<div class="hint">按「測 DNS 速度」比較各家 DNS 查網址的速度，可直接換成最快的</div>')+'</div>';
  h+='<div class="o-list">'+
    oItem('g','清除 DNS 快取','網址查詢記錄重來，解決部分網站打不開或連到舊位址','<button class="btn k-g" data-o="flush">清除</button>')+
    oItem('o','TCP 自動調整',tuneOk?'目前是「'+tn+'」，大檔下載可用滿頻寬':'目前是「'+U.esc(tn)+'」，會限制下載速度，建議改回標準',tuneOk?'<span class="o-st on">正常</span>':'<button class="btn k-o" data-o="tcp">修正</button>')+
    oItem('p','關閉 Windows 更新互傳','停止把更新檔分享給其他電腦，避免偷用上傳頻寬',n.p2pOff?'<span class="o-st on">已關閉</span><button class="btn k-k" data-o="p2p-on">還原</button>':'<button class="btn k-p" data-o="p2p-off">關閉</button>')+
  '</div>';
  $('#o-net').innerHTML=h;
}
function dnsTable(){
  const best=OD.filter(d=>d.ms!=null).sort((a,b)=>a.ms-b.ms)[0];
  const cur=OD.find(d=>d.current);
  return '<table class="ct o-dt"><thead><tr><th>DNS</th><th>位址</th><th>查詢速度</th><th>成功</th><th></th></tr></thead><tbody>'+
    OD.map(d=>'<tr'+(d===best?' class="best"':'')+'><td>'+U.esc(d.name)+(d.current&&d.name!=='目前使用'?'（目前）':'')+'</td><td>'+U.esc(d.ip.join('、'))+'</td><td>'+(d.ms!=null?Math.round(d.ms)+' 毫秒':'失敗')+'</td><td>'+d.ok+'／'+d.total+'</td><td>'+(d.current&&d.name!=='目前使用'?'<span class="o-st on">使用中</span>':(d.name==='目前使用'?'':'<button class="btn k-c" data-o="dns" data-ip="'+U.esc(d.ip.join(','))+'">'+(d===best?'換成最快':'改用')+'</button>'))+'</td></tr>').join('')+
    '</tbody></table>'+
    '<div class="o-dnsbar">'+(best?'<span class="hint">最快：'+U.esc(best.name)+(cur&&best.ms&&cur.ms?'，比目前快 '+Math.max(0,Math.round(cur.ms-best.ms))+' 毫秒':'')+'</span>':'')+'<span class="sp"></span><button class="btn k-k" data-o="dns-auto">DNS 改回自動取得</button></div>';
}
async function loadStart(){
  try{OS=await api.opt_startupList();}catch(e){$('#o-start').innerHTML='<div class="hint">'+U.esc(e.message)+'</div>';return;}
  paintStart();
}
function paintStart(){
  $('#o-start').innerHTML=OS.length?'<table class="ct o-st-t"><thead><tr><th>程式</th><th>位置</th><th>開機啟動</th></tr></thead><tbody>'+
    OS.map((s,i)=>'<tr><td>'+U.esc(s.name)+'</td><td class="o-cmd" title="'+U.esc(s.cmd)+'">'+U.esc(s.cmd)+'</td><td><button class="o-sw'+(s.on?' on':'')+'" data-o="st" data-i="'+i+'" aria-pressed="'+s.on+'" aria-label="'+U.esc(s.name)+'"><i></i></button>'+(s.admin?'<span class="o-adm">需系統管理員</span>':'')+'</td></tr>').join('')+
    '</tbody></table>':'<div class="hint">沒有開機自動啟動的程式</div>';
}
async function optClick(e){
  const r=e.target.closest('.o-row[data-c]');
  if(r){const id=r.dataset.c;optSel.has(id)?optSel.delete(id):optSel.add(id);paintClean();return;}
  if(e.target.closest('#o-clean-go'))return doClean(false);
  if(e.target.closest('#o-dns-test'))return doDnsTest();
  const b=e.target.closest('[data-o]'); if(!b)return;
  const k=b.dataset.o;
  const run=async(msg,fn,ok)=>{const done=U.busy(msg);try{await fn();done();if(ok)U.toast(ok);}catch(er){done();U.toast(er.message);}};
  if(k==='all'){
    if(!await U.confirmBox('一鍵優化？','清除勾選的暫存（'+U.size(OC.filter(c=>optSel.has(c.id)).reduce((a,c)=>a+c.size,0))+'）、清 DNS 快取、電源切到最佳效能。需要系統管理員的項目會跳出 Windows 確認視窗。','開始'))return;
    await doClean(true); await run('清 DNS 快取…',()=>api.opt_dnsFlush()); await run('切換電源…',()=>api.opt_power('best',OI.win11));
    OI=await api.opt_info().catch(()=>OI); paintSys(); paintSpeed(); U.toast('一鍵優化完成'); return;
  }
  if(k==='pw-best'||k==='pw-bal'){await run('切換電源…',()=>api.opt_power(k==='pw-best'?'best':'balanced',OI.win11),k==='pw-best'?'已切到最佳效能':'已還原平衡');OI=await api.opt_info().catch(()=>OI);paintSys();paintSpeed();return;}
  if(k==='vis-off'||k==='vis-on'){await run('設定中…',()=>api.opt_visualSet(k==='vis-off'),k==='vis-off'?'已關閉，部分效果登出再登入後生效':'已還原，部分效果登出再登入後生效');paintSpeed();return;}
  if(k==='disk'){if(!await U.confirmBox(OI.media==='HDD'?'磁碟重組 C 槽？':'SSD 最佳化 C 槽？',OI.media==='HDD'?'可能要跑數十分鐘，期間電腦可正常使用但會比較慢。':'通常一兩分鐘內完成。','執行'))return;await run('磁碟最佳化中…',()=>api.opt_disk(OI.media),'磁碟最佳化完成');return;}
  if(k==='flush'){await run('清除中…',()=>api.opt_dnsFlush(),'已清除 DNS 快取');return;}
  if(k==='tcp'){await run('修正中…',()=>api.opt_tcp(),'已改回標準');await loadNet();return;}
  if(k==='p2p-off'||k==='p2p-on'){await run('設定中…',()=>api.opt_p2p(k==='p2p-off'),k==='p2p-off'?'已關閉 Windows 更新互傳':'已還原');await loadNet();return;}
  if(k==='dns'||k==='dns-auto'){
    const ips=k==='dns'?b.dataset.ip.split(','):[];
    if(!ON.adapters.length){U.toast('沒有連線中的網路卡');return;}
    if(!await U.confirmBox(k==='dns'?'DNS 改用 '+ips.join('、')+'？':'DNS 改回自動取得？','套用到：'+ON.adapters.map(a=>a.name).join('、')+'。隨時可以改回自動取得。','套用'))return;
    await run('設定 DNS…',()=>api.opt_dnsSet(ON.adapters.map(a=>a.index),ips),'DNS 已更新');
    await loadNet(); OD=null; return doDnsTest();
  }
  if(k==='st'){const s=OS[+b.dataset.i];const on=!s.on;try{await api.opt_startupSet(s,on);s.on=on;paintStart();U.toast((on?'已開啟 ':'已關閉 ')+s.name);}catch(er){U.toast(er.message);}return;}
}
async function doClean(silent){
  const ids=[...optSel]; if(!ids.length)return;
  if(!silent){
    const items=OC.filter(c=>optSel.has(c.id));
    if(!await U.confirmBox('清除 '+U.size(items.reduce((a,c)=>a+c.size,0))+'？',items.map(c=>c.label).join('、')+(optSel.has('recycle')?'。資源回收筒清空後無法還原。':'。')+'正在使用中的檔案會自動略過。','清除'))return;
  }
  const done=U.busy('清除中…');
  try{const r=await api.opt_cleanRun(ids);done();U.toast('已清除 '+U.size(r.freed)+(r.notes&&r.notes.length?'；'+r.notes.join('；'):''));}catch(er){done();U.toast(er.message);}
  $('#o-clean').innerHTML='<div class="o-load"><span class="spin"></span>重新計算中…</div>'; await loadClean();
  OI=await api.opt_info().catch(()=>OI); paintSys();
}
async function doDnsTest(){
  if(!ON)return; const b=$('#o-dns-test'); b.disabled=true;
  const box=$('#o-dns'); if(box)box.innerHTML='<div class="o-load"><span class="spin"></span>測速中…</div>';
  const cur=[].concat(...ON.adapters.map(a=>a.dns));
  try{OD=await api.opt_dnsTest(cur);}catch(er){U.toast(er.message);}
  b.disabled=false; const bx=$('#o-dns'); if(bx)bx.innerHTML=OD?dnsTable():'';
}

(async()=>{
  try{const i=await api.sys_info();SEP=i.sep;}catch(e){}
  explorerPage(); show('explorer'); statusBar();
  poll(); pollT=setInterval(poll,3000);
})();
})();
