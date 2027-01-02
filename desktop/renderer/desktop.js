/* Surge 電腦端畫面 */
(function(){
const U=window.SUI, X=window.SExplorer, api=window.surge;
const $=s=>document.querySelector(s), enc=encodeURIComponent;
let SEP='\\', EDITION='main', SEARCH_SYS=false; // SEARCH_SYS：原本版搜尋是否包含系統副檔名
const GD=window.GD;
// 多個 Google 帳號：ACC 是這台電腦登入過的帳號，cur 是目前操作的帳號
let ACC=[], cur=null;
GD.init({
  status:async()=>{const r=await api.gd_status();ACC=(r&&r.accounts)||[];if(!ACC.includes(cur))cur=ACC[0]||null;return cur?{email:cur}:null;},
  login:async()=>{const r=await api.gd_login();cur=r.email;const st=await api.gd_status();ACC=st.accounts||[];return {email:cur};},
  logout:async()=>{await api.gd_logout(cur);cur=null;},
  req:(m,u,b)=>api.gd_req(cur,m,u,b),openLink:u=>api.gd_open(u).catch(er=>U.toast(er.message))});
async function setAcct(e){cur=e;await GD.status();}
/** 有多個帳號時先選帳號；回傳 false 表示取消 */
function chooseAcct(title){return new Promise(res=>{
  if(ACC.length<=1){res(true);return;}
  let done=false;
  const sh=U.sheet('<h3>'+U.ic('upload','#0b7285',20)+U.esc(title)+'</h3><div class="pick-list">'+ACC.map(e=>'<div class="row" data-e="'+U.esc(e)+'">'+U.bubble('upload','c',32,17)+'<span class="ell" style="flex:1;font-size:14px">'+U.esc(e)+'</span>'+(e===cur?'<span class="pill k-g">目前</span>':'')+'</div>').join('')+'</div><div class="grid2"><button class="btn out" data-a="no">取消</button><button class="btn k-c" data-a="add">新增帳號</button></div>',()=>{if(!done)res(false);});
  sh.node.addEventListener('click',async e=>{const r=e.target.closest('[data-e]');if(r){done=true;sh.close();await setAcct(r.dataset.e);renderSide();res(true);return;}
    const a=e.target.closest('[data-a]');if(!a)return;
    if(a.dataset.a==='no'){sh.close();return;}
    if(a.dataset.a==='add'){done=true;sh.close();try{const d=U.busy('請在開啟的瀏覽器登入 Google…');try{await GD.login();}finally{d();}renderSide();res(true);}catch(er){U.toast(er.message);res(false);}}});
});}
GD.status().then(()=>renderSide&&renderSide());
const state={page:'explorer',devices:[],serial:null,dev:null,link:null,lanBase:null,firstSeen:{}};

// ---------- 分頁 ----------
function show(p){state.page=p;document.querySelectorAll('.tabs button').forEach(b=>b.classList.toggle('on',b.dataset.p===p));document.querySelectorAll('.pg').forEach(s=>s.classList.toggle('on',s.id==='pg-'+p));
  if(p==='phone')renderPhone(); if(p==='analysis'&&!anInit)initAnalysis(); if(p==='opt'&&!optInit)initOpt(); if(p==='bm'&&!bmInit)initBm(); if(p==='app'&&!apInit)initApps(); if(p==='pv')initPv(); if(p==='guard'&&!guInit)initGuard(); if(p==='pdf'&&!pdfInit)initPdf();}
document.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>show(b.dataset.p));

// ---------- PDF 工具 ----------
let pdfInit=false,pdfCur=null;
function initPdf(){
  pdfInit=true;const pg=$('#pg-pdf');const dirOf=p=>p.replace(/[\\/][^\\/]*$/,'')+(/^[A-Za-z]:[\\/][^\\/]*$/.test(p)?SEP:'');
  window.SPdf.init({phone:false,base:'shared/',pick:o=>api.pdf_pick(o.kind,o.multi,o.title),read:async p=>new Uint8Array(await api.pdf_read(p)),word:async p=>new Uint8Array(await api.word_pdf(p)),
    url:p=>'surge://lfile/?path='+enc(p),thumb:p=>'surge://thumb/?path='+enc(p),save:(d,s,n,b,f)=>api.pdf_save(d,s,n,b,!!f),dirOf,dirLabel:dirOf,
    open:p=>api.fs_open(p).catch(er=>U.toast(er.message)),reveal:p=>api.fs_reveal(p),openDir:p=>api.fs_open(p).catch(er=>U.toast(er.message)),copy:t=>navigator.clipboard.writeText(t),
    printers:f=>api.print_list(f),addPrinter:()=>api.print_add(),addPrinterLabel:'新增印表機',noPrinter:'這台電腦還沒有安裝印表機。按「新增印表機」到 Windows 設定加入（L5190 選同一個網路或 USB），再按「重新尋找」。',
    printBegin:()=>api.print_begin(),printPage:(j,n,b)=>api.print_page(j,n,b),printGo:(j,p,o)=>api.print_go(j,Object.assign({printer:p.uri,name:p.name},o)),printEnd:j=>api.print_end(j),openTool:(id,f)=>open(id,f)});
  pg.innerHTML='<div style="display:flex;gap:18px;flex:1;min-height:0;min-width:0"><aside class="side glass" id="pdf-side"><span class="grp">PDF 工具</span>'+window.SPdf.TOOLS.map(t=>'<button class="it2" data-t="'+t[0]+'">'+U.bubble(t[2],t[3],28,15)+'<span>'+t[1]+'</span></button>').join('')+'</aside><div id="pdf-host" style="flex:1;min-width:0;min-height:0;display:flex"></div></div>';
  const host=$('#pdf-host');
  function open(id,files){if(pdfCur)pdfCur.destroy();$('#pdf-side').querySelectorAll('.it2').forEach(b=>b.classList.toggle('on',b.dataset.t===id));pdfCur=window.SPdf.mount(host,id,files);}
  $('#pdf-side').onclick=e=>{const b=e.target.closest('[data-t]');if(b)open(b.dataset.t);};
  host.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();pdfCur.el.classList.add('drop');}});
  host.addEventListener('dragleave',e=>{if(!host.contains(e.relatedTarget))pdfCur.el.classList.remove('drop');});
  host.addEventListener('drop',async e=>{e.preventDefault();pdfCur.el.classList.remove('drop');const ps=[...e.dataTransfer.files].map(f=>api.filePath(f)).filter(Boolean);if(ps.length)pdfCur.addFiles(await api.pdf_stat(ps));});
  open('merge');
}

// ---------- 來源 ----------
/** 檔案總管搜尋：原本版搜全部磁碟（排除系統副檔名）；外出版搜使用者六個資料夾加 D 槽。搜尋中可按停止，停止時列出已找到的 */
async function localSearch(q){
  const t=setTimeout(()=>{const b=document.querySelector('.busy > div');if(b&&!b.querySelector('.bstop')){const btn=U.el('<button class="btn out bstop" style="height:34px;margin-left:8px">停止</button>');btn.onclick=()=>api.fs_searchStop();b.appendChild(btn);}},50);
  try{return await api.fs_search('',q,{sys:SEARCH_SYS});}finally{clearTimeout(t);}
}
/** 搬移、複製前先看目的地有沒有同名的；有就問：取代、略過、兩個都保留。按取消（或點外面）回傳 null，整個不做 */
async function askConflict(ps,dest){
  let c=[];try{c=await api.fs_conflicts(ps,dest);}catch(e){}
  if(!c.length)return 'keep';
  const same=c.filter(x=>x.same).length;
  const li=c.slice(0,6).map(x=>'<li>'+U.esc(x.name)+(x.dir?'（資料夾）':'')+(x.same?'<span class="cf-same">內容相同</span>':'')+'</li>').join('')+(c.length>6?'<li>…還有 '+U.num(c.length-6)+' 個</li>':'');
  return new Promise(res=>{
    const d=U.dialog('<h3>目的地已有 '+U.num(c.length)+' 個同名項目</h3><p>'+(same?'其中 '+U.num(same)+' 個檔案內容完全相同。':'')+'要怎麼處理？</p><ul class="cf-list">'+li+'</ul>'+
      '<div class="acts cf-acts"><button class="btn out" data-a="cancel">取消</button><button class="btn k-y" data-a="skip">略過同名</button><button class="btn k-c" data-a="keep">兩個都保留</button><button class="btn k-r" data-a="replace">取代</button></div>');
    d.node.addEventListener('click',e=>{const a=e.target.closest('[data-a]');if(!a)return;d.close();res(a.dataset.a==='cancel'?null:a.dataset.a);});
  });
}
function localSource(){
  const s={root:'',sep:SEP,trash:true,
    list:p=>api.fs_list(p), search:(p,q)=>localSearch(q), searchHint:EDITION==='outdoor'?'，按 Enter 搜尋桌面、下載、文件、圖片、影片、音樂和 D 槽':'，按 Enter 搜尋全部磁碟',
    parent:p=>X.parentOf(p,'',SEP), crumbs:p=>X.crumbsOf(p,'','本機',SEP),
    thumb:e=>(e.type==='image'||e.type==='video')?'surge://thumb/?path='+enc(e.path)+'&t='+Math.round(e.mtime||0):null,
    can:{mkdir:p=>p!=='',copy:p=>p!=='',move:p=>p!=='',rename:p=>p!=='',delete:p=>p!==''}, canDrop:p=>p!=='',
    mkdir:(d,n)=>api.fs_mkdir(d,n), rename:(p,n)=>api.fs_rename(p,n), delete:ps=>api.fs_delete(ps),
    askConflict, copy:(ps,d,m)=>xferWrap('複製',ps,()=>api.fs_copy(ps,d,m)), move:(ps,d,m)=>xferWrap('搬移',ps,()=>api.fs_move(ps,d,m)),
    open:e=>api.fs_open(e.path).catch(er=>U.toast(er.message)),
    drop:async(files,dir,m)=>{await api.fs_copy(files,dir,m);},
    actions:[{label:'上傳雲端',k:'o',need:'sel',run:sel=>cloudUpload(sel,null)},{label:'移到雲端',k:'c',need:'sel',run:(sel,x)=>cloudUpload(sel,null,true).then(ok=>{if(ok&&x)x.refresh();})}]};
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
      {label:'上傳雲端',k:'o',need:'file',run:sel=>cloudUpload(sel,L)}]});
  s.drop=async(files,dir)=>{let n=0,err=null;xferStart('電腦→手機',files.map(f=>({name:f.split(/[\\/]/).pop()})));
    try{for(const f of files){const nm=f.split(/[\\/]/).pop();xferName(nm,files.length,n);await phoneUp(L,dir,f,nm);n++;}}catch(er){err=er;}
    finally{xferEnd();}
    U.toast(err?(n?'已傳 '+n+' 個，':'')+'傳到手機失敗：'+err.message:'已傳 '+n+' 個檔案到手機');};
  return s;
}

// 電腦傳到手機：檔案送完後手機沒回應（或回應途中斷線），就到手機那個資料夾確認檔案是不是已經完整到了，到了就算完成，不會一直卡在 100%
let upGot=0,upTot=0,upAt=0;
api.on('xfer:progress',d=>{upGot=d.got;upTot=d.total;upAt=Date.now();});
async function phoneUp(L,dir,f,nm){
  upGot=0;upTot=0;upAt=Date.now();let wd;
  const stall=new Promise((_,no)=>{wd=setInterval(()=>{if(upTot>0&&upGot>=upTot&&Date.now()-upAt>8000)no(new Error('手機沒有回應'));},1000);});
  try{return await Promise.race([api.phone_upload(L.base,L.code,dir,f),stall]);}
  catch(er){
    const size=upTot;try{const l=JSON.parse(await api.phone_req(L.base+'/api/list?path='+enc(dir),'GET',L.code,null)||'[]');
      const i=nm.lastIndexOf('.'),b=i>0?nm.slice(0,i):nm,x=i>0?nm.slice(i):'';
      const re=new RegExp('^'+b.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'( \\(\\d+\\))?'+x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$');
      if((Array.isArray(l)?l:l.list||[]).some(e=>re.test(e.name)&&(!size||e.size===size)&&Date.now()-(e.mtime||0)<10*60000))return true;}catch(e2){}
    throw er;}
  finally{clearInterval(wd);}
}

// ---------- Google 雲端硬碟：上傳、移到雲端（使用者登入自己的帳號，自己選資料夾） ----------
async function cloudUpload(sel,phone,move){
  if(!sel.length)return false;
  if(!await GD.ensure())return false;
  if(!await chooseAcct(move?'移到哪個 Google 帳號':'上傳到哪個 Google 帳號'))return false;
  renderSide();
  if(move&&!await U.confirmBox('移到雲端？',(sel.length===1?sel[0].name:'共 '+sel.length+' 個項目')+'：上傳到你選的雲端硬碟資料夾，確認上傳成功後會刪除電腦上的原檔。','選資料夾'))return false;
  const dest=await GD.pickFolder((move?'移到 ':'上傳到 ')+cur);if(dest==null)return false;
  const pid=GD.idOf(dest);
  let n=0, ok=[];xferStart(phone?'手機→雲端':'電腦→雲端',sel);
  try{
    for(const e of sel){xferName(e.name,sel.length,n);
      if(phone)await api.gd_uploadPhone(cur,phone.base+'/api/file?path='+enc(e.path),phone.code,e.name,pid);
      else await api.gd_upload(cur,e.path,pid);
      ok.push(e.path);n++;}
    if(move&&ok.length)await api.fs_destroy(ok);
    U.toast((move?'已移到雲端 ':'已上傳 ')+n+' 個項目');
  }catch(er){U.toast((n?'已完成 '+n+' 個，':'')+er.message);if(move&&ok.length)await api.fs_destroy(ok).catch(()=>{});}
  xferEnd();
  return n>0;
}
function cloudSource(){
  return GD.source({actions:[{label:'下載到電腦',pri:true,need:'file',run:async sel=>{
    const docs=sel.filter(e=>e.gdoc);if(docs.length===sel.length){U.toast('Google 文件、試算表這類檔案請直接開啟');return;}
    const dl=(await api.fs_special()).find(x=>x.label==='下載');
    const dest=await X.pickFolder(localSource(),dl?dl.path:'','下載到電腦');if(dest==null)return;
    const list=sel.filter(e=>!e.gdoc);let n=0;xferStart('雲端→電腦',list);
    try{for(const e of list){xferName(e.name,list.length,n);await api.gd_download(cur,e.id,dest,e.name);n++;}U.toast('已下載 '+n+' 個檔案'+(docs.length?'（Google 文件類 '+docs.length+' 個略過）':''));}catch(er){U.toast(er.message);}
    xferEnd();}}]});
}

// ---------- 傳輸進度 ----------
let xt;
let XT=null, xDir='', xLast=0;
function xferStart(dir,list){clearTimeout(xt);$('#xfer').classList.remove('hidden');$('#xfer-dir').textContent=dir;xDir=dir;$('#xfer-name').textContent=list.length>1?list[0].name+' 等 '+list.length+' 個':list[0].name;setPct(0);
  XT=U.xtrack(list.every(e=>!e.dir&&e.size>0)?list.reduce((a,e)=>a+e.size,0):0);$('#xfer-rate').textContent='計算速度中';}
function xferName(n,tot,i){$('#xfer-name').textContent=n+(tot>1?'（'+(i+1)+'/'+tot+'）':'');}
function setPct(p){$('#xfer-bar').style.width=p+'%';$('#xfer-pct').textContent=Math.round(p)+'%';}
function xferEnd(){setPct(100);XT=null;$('#xfer-rate').textContent='完成';xt=setTimeout(()=>$('#xfer').classList.add('hidden'),2000);}
// 傳輸進度：百分比、傳輸速度、預計剩餘時間
api.on('xfer:progress',d=>{
  if(!XT){if(d.total)setPct(d.got/d.total*100);return;}
  const r=XT(d);const now=Date.now();if(now-xLast<250&&r.pct<100)return;xLast=now;
  setPct(r.pct);const line=r.speedTxt+(r.eta?'｜'+(r.etaThis?'這個檔案':'')+r.eta:'');$('#xfer-rate').textContent=line;
  if(d.overall&&d.name)$('#xfer-name').textContent=d.name;
  const b=document.querySelector('.busy .bm');if(b)b.textContent=xDir+'中… '+Math.round(r.pct)+'%｜'+line;});
async function xferWrap(dir,ps,fn){xferStart(dir,ps.map(p=>({name:String(p).split(/[\\/]/).pop(),dir:true})));try{return await fn();}finally{xferEnd();}}

// ---------- 檔案總管頁 ----------
let ex=null, exSrcKind='local';
function explorerPage(){
  const pg=$('#pg-explorer');
  pg.innerHTML='<div style="display:flex;gap:18px;flex:1;min-height:0;min-width:0"><aside class="side glass" id="side"></aside><div class="panel glass exwrap"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 id="ex-title">'+U.bubble('fold','y',34,18)+'檔案總管</h2><span class="hint" id="ex-hint">可把檔案直接拖進來</span></div><div id="ex-host" class="ex-desk" style="flex:1;min-height:0;display:flex;flex-direction:column"></div></div></div>';
  setExplorer('local','');
  renderSide();
  const host=$('#ex-host');
  host.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();host.classList.add('drop');}});
  host.addEventListener('dragleave',e=>{if(e.target===host||!host.contains(e.relatedTarget))host.classList.remove('drop');});
  host.addEventListener('drop',async e=>{e.preventDefault();host.classList.remove('drop');const files=[...e.dataTransfer.files].map(f=>api.filePath(f)).filter(Boolean);if(!files.length||!ex)return;
    const src=ex.src;if(!src.drop||(src.canDrop&&!src.canDrop(ex.path))){U.toast('請先打開要放入的資料夾');return;}
    let m;if(src.askConflict){m=await src.askConflict(files,ex.path);if(m==null)return;}
    const done=U.busy('傳送中…');try{await src.drop(files,ex.path,m);}catch(er){U.toast(er.message);}done();ex.refresh();});
}
function setExplorer(kind,path){
  exSrcKind=kind; if(ex)ex.destroy();
  const src=kind==='phone'?phoneSource():kind==='cloud'?cloudSource():localSource();
  ex=new X.Explorer($('#ex-host'),{source:src,path,desktop:true,prefsKey:'desk-'+kind,defaultView:'detail',onPath:()=>markSide()});
  if(kind==='local'&&ex.search){const ph=EDITION==='outdoor'?'搜尋桌面、下載、文件、圖片、影片、音樂和 D 槽':'搜尋全部磁碟';ex.search.placeholder=ph;ex.search.setAttribute('aria-label',ph);
    if(EDITION!=='outdoor'){const b=U.el('<button type="button" class="sx-sys'+(SEARCH_SYS?' on':'')+'" aria-pressed="'+SEARCH_SYS+'" title="搜尋時包含系統用的檔案（dll、sys、log 等）">含系統檔</button>');
      b.onclick=e=>{e.preventDefault();SEARCH_SYS=!SEARCH_SYS;b.classList.toggle('on',SEARCH_SYS);b.setAttribute('aria-pressed',SEARCH_SYS);};ex.search.parentNode.appendChild(b);}}
  $('#ex-title').innerHTML=kind==='cloud'?U.bubble('upload','c',34,18)+'Google 雲端硬碟（'+U.esc(cur||'')+'）':U.bubble(kind==='phone'?'phone':'fold',kind==='phone'?'g':'y',34,18)+(kind==='phone'?'手機檔案（'+U.esc(state.link.name)+'）':'檔案總管');
  const hint=$('#ex-hint');if(hint)hint.textContent=kind==='cloud'?'雙擊檔案用瀏覽器開啟；刪除會移到雲端硬碟的垃圾桶':'可把檔案直接拖進來';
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
  h+='<div class="dev cloud">'+U.ic('upload','currentColor',18)+'Google 雲端硬碟</div>';
  ACC.forEach(e=>{h+='<button class="it2" data-k="cloud" data-p="root" data-acct="'+U.esc(e)+'">'+U.ic('fold','#0b7285',18)+'<span class="dr"><span>我的雲端硬碟</span><span class="dsub ell">'+U.esc(e)+'</span></span></button>';});
  h+='<button class="it2" data-a="gdin">'+U.ic('plus','#0b7285',18)+(ACC.length?'新增 Google 帳號':'登入 Google 雲端硬碟')+'</button>';
  if(ACC.length)h+='<button class="it2" data-a="gdout">'+U.ic('x','#b02a2a',18)+'登出帳號</button>';
  side.innerHTML=h;
  side.onclick=async e=>{const b=e.target.closest('.it2');if(!b)return;
    if(b.dataset.a==='gdin'){try{const done=U.busy('請在開啟的瀏覽器登入 Google…');try{await GD.login();}finally{done();}U.toast('已登入 '+cur);renderSide();setExplorer('cloud','root');}catch(er){U.toast(er.message);}return;}
    if(b.dataset.a==='gdout'){
      let who=cur;if(ACC.length>1){if(!await chooseAcct('要登出哪個帳號'))return;who=cur;}
      if(!await U.confirmBox('登出 '+who+'？','登出後這台電腦不再保留這個帳號的登入狀態，雲端上的檔案不受影響。','登出'))return;
      await GD.logout();await GD.status();if(exSrcKind==='cloud')setExplorer('local','');renderSide();U.toast('已登出 '+who);return;}
    if(b.dataset.acct){await setAcct(b.dataset.acct);setExplorer('cloud','root');return;}
    if(b.dataset.k!==exSrcKind)setExplorer(b.dataset.k,b.dataset.p);else ex.go(b.dataset.p);};
  markSide();
}
function markSide(){document.querySelectorAll('#side .it2').forEach(b=>b.classList.toggle('on',!!ex&&b.dataset.k===exSrcKind&&b.dataset.p===ex.path&&(!b.dataset.acct||b.dataset.acct===cur)));}

// ---------- 檔案分析（本機磁碟、資料夾、Google 雲端硬碟） ----------
let anInit=false, anRoot=null, anPath=null, anNode=null, hits=[], anSel=null, scanning=false;
let anMode='local', cloud=null, cloudIdx={}, anMulti=false;
const anPick=new Map(); // 多選：path → 項目
function initAnalysis(){
  anInit=true;
  const pg=$('#pg-analysis');
  pg.innerHTML='<div style="display:flex;gap:18px;flex:1;min-height:0;min-width:0"><div class="panel glass" style="flex:1;min-width:0">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2>'+U.bubble('chart','p',34,18)+'檔案分析</h2><span class="hint">方塊越大代表佔用越多空間；點資料夾往下看，右鍵看更多功能，Ctrl＋點可多選</span></div>'+
    '<div class="an-tools" id="an-tools"></div><div class="an-cloud hidden" id="an-cloud"></div><div class="an-prog hidden" id="an-prog"><span class="bar"><i></i></span><span id="an-pt"></span><button class="btn k-r" id="an-stop" style="height:34px">停止</button></div>'+
    '<div class="ex-path"><button class="ex-up" id="an-up" aria-label="上一層">'+U.ic('up','#5e4a3e',20)+'</button><div class="ex-crumbs" id="an-crumbs"></div><button class="btn out an-multi an-dupb" id="an-dup" aria-pressed="false">篩選重複</button><button class="btn out an-multi an-dupb" id="an-tt" aria-pressed="false">篩選 TikTok</button><button class="btn out an-multi an-dupb" id="an-hg" aria-pressed="false">篩選紅果</button><button class="btn out an-multi" id="an-multi" aria-pressed="false">多選</button></div>'+
    '<div class="tm" id="tm"><canvas></canvas><div class="tip hidden"></div><div class="ex-empty" id="tm-empty" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center">選一個磁碟、雲端硬碟或資料夾開始分析</div></div><div class="an-dupv ex-desk hidden" id="an-dupv"></div></div>'+
    '<div class="an-side"><div class="panel glass"><h2>'+U.bubble('oth','k',30,16)+'各類檔案</h2><div id="an-cats"></div></div><div class="panel glass" style="flex:1;min-height:0;overflow:auto"><h2>'+U.bubble('search','c',30,16)+'選取項目</h2><div class="selinfo" id="an-sel"><span class="mut">點方塊圖上的檔案或資料夾</span></div></div></div></div>';
  api.fs_root().then(root=>{
    const t=$('#an-tools');
    t.innerHTML=root.filter(e=>e.drive).map(e=>'<button class="btn k-c" data-p="'+U.esc(e.path)+'">'+U.ic('big','currentColor',16)+U.esc(e.name)+'</button>').join('')+
      '<button class="btn k-c" data-a="cloud">'+U.ic('upload','currentColor',16)+'雲端硬碟</button>'+
      root.filter(e=>e.quick).map(e=>'<button class="btn k-y" data-p="'+U.esc(e.path)+'">'+U.ic('fold','currentColor',16)+U.esc(e.name)+'</button>').join('')+
      '<button class="btn pri" data-a="pick">'+U.ic('plus','currentColor',16)+'選擇資料夾</button>';
    t.onclick=async e=>{const b=e.target.closest('button');if(!b)return;
      if(b.dataset.a==='cloud'){showCloudRoot();return;}
      let p=b.dataset.p;if(b.dataset.a==='pick')p=await api.fs_pickDir();if(p)startScan(p);};
  });
  $('#an-stop').onclick=()=>{if(dupRunning){api.fs_dupsStop();api.fs_appStop();return;}api.scan_stop();scanning=false;$('#an-prog').classList.add('hidden');U.toast('已停止');};
  $('#an-dup').onclick=()=>listKind==='dup'?closeDup():findDup();
  $('#an-tt').onclick=()=>listKind==='tiktok'?closeDup():findApp('tiktok');
  $('#an-hg').onclick=()=>listKind==='hongguo'?closeDup():findApp('hongguo');
  // 點「各類檔案」的類型（影片、圖片…）：列出這次分析範圍內這一類的全部檔案；再點一次回方塊圖
  $('#an-cats').onclick=e=>{const r=e.target.closest('tr[data-k]');if(!r)return;if(listKind==='cat:'+r.dataset.k)closeDup();else openCat(r.dataset.k);};
  $('#an-up').onclick=()=>{if(anPath&&anPath!==anRoot)openNode(anParent(anPath));};
  // 滑鼠側邊的「返回」鍵：檔案分析回上一層
  document.addEventListener('mouseup',e=>{if(e.button!==3)return;const b=$('#an-up');if(b&&b.offsetParent&&!b.disabled&&!U.layerCount())b.click();});
  $('#an-crumbs').onclick=e=>{const a=e.target.closest('a[data-p]');if(a)openNode(a.dataset.p);};
  $('#an-multi').onclick=()=>setAnMulti(!anMulti);
  const cv=$('#tm canvas'), tip=$('#tm .tip');
  const at=e=>{const r=cv.getBoundingClientRect();return TM.hit(hits,e.clientX-r.left,e.clientY-r.top);};
  cv.addEventListener('mousemove',e=>{const r=cv.getBoundingClientRect();const h=at(e);if(!h){tip.classList.add('hidden');return;}
    const it=h.item;tip.innerHTML=U.esc(it.name)+'<br>'+U.size(it.size)+(it.dir?'｜'+U.num(it.count)+' 個檔案':'｜'+(U.TYPE[it.type]||U.TYPE.other)[2]);tip.classList.remove('hidden');
    let x=e.clientX-r.left+14,y=e.clientY-r.top+14;if(x+tip.offsetWidth>r.width)x=r.width-tip.offsetWidth-6;if(y+tip.offsetHeight>r.height)y=e.clientY-r.top-tip.offsetHeight-10;tip.style.left=x+'px';tip.style.top=y+'px';});
  cv.addEventListener('mouseleave',()=>tip.classList.add('hidden'));
  cv.addEventListener('click',e=>{const h=at(e);if(!h)return;const it=h.item;
    if(anMulti||e.ctrlKey||e.metaKey){togglePick(it);return;}
    anPick.clear();selectItem(it);if(it.dir&&it.path!==anPath)openNode(it.path);else redraw();});
  cv.addEventListener('dblclick',e=>{const h=at(e);if(h&&!h.item.dir&&!anMulti)openItem(h.item);});
  cv.addEventListener('contextmenu',e=>{e.preventDefault();const h=at(e);if(!h)return;const it=h.item;
    if(!anPick.has(it.path)){anPick.clear();anPick.set(it.path,it);}
    redraw();renderPick();ctxMenu(e.clientX,e.clientY,[...anPick.values()]);});
  new ResizeObserver(()=>{if(anNode)redraw();}).observe($('#tm'));
}
function anParent(p){if(anMode==='cloud')return p===anRoot?anRoot:p.slice(0,p.lastIndexOf('/'));const q=X.parentOf(p,anRoot,SEP);return q&&q.length>=anRoot.length?q:anRoot;}
function setAnMulti(on){anMulti=on;const b=$('#an-multi');b.classList.toggle('on',on);b.setAttribute('aria-pressed',on);b.textContent=on?'取消多選':'多選';if(!on){anPick.clear();if(anSel)selectItem(anSel);else $('#an-sel').innerHTML='<span class="mut">點方塊圖上的檔案或資料夾</span>';}else renderPick();redraw();}
function togglePick(it){if(it.path===anRoot)return;if(anPick.has(it.path))anPick.delete(it.path);else anPick.set(it.path,it);redraw();renderPick();}
// ---------- 檔案分析：篩選重複檔案（比法跟手機一樣：512 KB 以上、大小相同、開頭與結尾內容相同；雲端硬碟用 Google 提供的檔案指紋比對） ----------
let listKind=null, LIST=null, dupRunning=false, DUPS=null, dupEx=null, dupMode='local';
const APP_NAME={tiktok:'TikTok 影片',hongguo:'紅果影片'}, HG_KW=/紅果|红果|hongguo|phoenix\.read/i;
const CAT_NAME={image:'圖片',video:'影片',audio:'音樂',doc:'文件',apk:'安裝檔',zip:'壓縮檔',other:'其他'};
api.on('dup:progress',p=>{if(!dupRunning)return;
  if(p.phase==='app'){$('#an-pt').textContent='篩選'+APP_NAME[p.kind]+'：已檢查 '+U.num(p.files)+' 個檔案（影片 '+U.num(p.videos)+' 個），找到 '+U.num(p.found)+' 個';const bar=$('#an-prog .bar i');if(bar)bar.style.width='8%';return;}
  $('#an-pt').textContent=p.phase==='scan'?'篩選重複：已檢查 '+U.num(p.files)+' 個檔案…':'篩選重複：比對內容 '+U.num(p.done)+' / '+U.num(p.total)+'（共檢查 '+U.num(p.files)+' 個檔案）';
  const bar=$('#an-prog .bar i');if(bar)bar.style.width=(p.phase==='hash'&&p.total?Math.round(p.done/p.total*100):8)+'%';});
function cloudDups(top){
  const by=new Map();
  const walk=(n,loc)=>{(n.children||[]).forEach(k=>{if(k.dir)walk(k,loc?loc+' › '+k.name:k.name);else if(k.md5&&k.size>=512*1024){const key=k.md5+'|'+k.size;let g=by.get(key);if(!g)by.set(key,g=[]);g.push(Object.assign({},k,{loc:'雲端硬碟 › '+(loc||'我的雲端硬碟')}));}});};
  walk(top,top.path==='root'?'':top.name);
  return [...by.values()].filter(g=>g.length>1).sort((a,b)=>b[0].size*(b.length-1)-a[0].size*(a.length-1));
}
async function findDup(){
  if(!anRoot||!anPath){U.toast('先選一個磁碟、雲端硬碟或資料夾');return;}
  if(scanning){U.toast('等分析完成再篩選重複');return;}
  if(dupRunning)return;
  let g=null;listBusy(true);
  if(anMode==='cloud'){listBusy(false);const top=cloudIdx[anPath];if(!top){U.toast('找不到資料');return;}dupMode='cloud';g=cloudDups(top);}
  else{
    dupRunning=true;dupMode='local';
    $('#an-prog').classList.remove('hidden');$('#an-pt').textContent='篩選重複：開始檢查…';
    try{g=await api.fs_dups(anPath);}catch(er){U.toast(er.message);}
    dupRunning=false;listBusy(false);$('#an-prog').classList.add('hidden');
    if(!g){U.toast('已停止');return;}
  }
  DUPS=g;openList('dup');
}
function listBusy(on){['#an-dup','#an-tt','#an-hg'].forEach(k=>{const b=$(k);if(b)b.disabled=on;});}
/** 篩選 TikTok／紅果 的影片：範圍是目前看的資料夾（含子資料夾），跟篩選重複一樣 */
async function findApp(kind){
  if(!anRoot||!anPath){U.toast('先選一個磁碟、雲端硬碟或資料夾');return;}
  if(scanning){U.toast('等分析完成再篩選');return;}
  if(dupRunning)return;
  let l=null;
  if(anMode==='cloud'){const top=cloudIdx[anPath];if(!top){U.toast('找不到資料');return;}dupMode='cloud';l=[];
    // 雲端硬碟：每個影片讀開頭和結尾各 1 MB，看裡面有沒有字節跳動的影片編號（TikTok）或紅果字樣；紅果也看檔名和資料夾
    const vids=[];const walk=(n,loc)=>{(n.children||[]).forEach(k=>{if(k.dir)walk(k,loc?loc+' › '+k.name:k.name);else if(k.type==='video'&&k.id)vids.push(Object.assign({},k,{loc:'雲端硬碟 › '+(loc||'我的雲端硬碟')}));});};
    walk(top,top.path==='root'?'':top.name);
    dupRunning=true;listBusy(true);let done=0,stop=false;$('#an-prog').classList.remove('hidden');
    const stopBtn=$('#an-stop'),oldStop=stopBtn.onclick;stopBtn.onclick=()=>{stop=true;};
    const tell=()=>{$('#an-pt').textContent='篩選'+APP_NAME[kind]+'：已檢查雲端影片 '+U.num(done)+' / '+U.num(vids.length)+'，找到 '+U.num(l.length)+' 個';const bar=$('#an-prog .bar i');if(bar)bar.style.width=(vids.length?Math.round(done/vids.length*100):100)+'%';};
    tell();let q=0;
    await Promise.all(Array.from({length:6},async()=>{while(!stop&&q<vids.length){const v=vids[q++];let hg=HG_KW.test(v.loc+'/'+v.name),tt=false;
      if(!hg){try{const t=await api.gd_probe(cur,v.id,v.size);hg=t.hg;tt=!hg&&t.vid;}catch(e){}}
      if((kind==='hongguo'&&hg)||(kind==='tiktok'&&tt))l.push(v);done++;tell();}}));
    stopBtn.onclick=oldStop;dupRunning=false;listBusy(false);$('#an-prog').classList.add('hidden');
    if(stop){U.toast('已停止');return;}
    l.sort((a,b)=>b.size-a.size);}
  else{
    dupRunning=true;dupMode='local';listBusy(true);
    $('#an-prog').classList.remove('hidden');$('#an-pt').textContent='篩選'+APP_NAME[kind]+'：開始檢查…';
    try{l=await api.fs_app(kind,anPath);}catch(er){U.toast(er.message);}
    dupRunning=false;listBusy(false);$('#an-prog').classList.add('hidden');
    if(!l){U.toast('已停止');return;}
  }
  LIST=l;openList(kind);
}
/** 各類檔案：列出這次分析範圍（整個磁碟或資料夾）內這一類的全部檔案 */
async function openCat(k){
  if(!anRoot){return;}
  if(scanning){U.toast('等分析完成再看');return;}
  if(dupRunning)return;
  const out=[];
  if(anMode==='cloud'){const top=cloudIdx[anRoot];if(!top)return;dupMode='cloud';
    const walk=(n,loc)=>{(n.children||[]).forEach(x=>{if(x.dir)walk(x,loc?loc+' › '+x.name:x.name);else if(x.type===k)out.push(Object.assign({},x,{loc:'雲端硬碟 › '+(loc||'我的雲端硬碟')}));});};
    walk(top,top.path==='root'?'':top.name);}
  else{dupMode='local';const done=U.busy('讀取'+CAT_NAME[k]+'清單…');let t=null;try{t=await api.scan_view(anRoot,9999);}catch(er){}done();
    if(!t){U.toast('找不到資料');return;}
    const walk=n=>{(n.children||[]).forEach(x=>{if(x.dir)walk(x);else if(x.type===k)out.push(x);});};walk(t);}
  LIST=out;openList('cat:'+k);
}
function dupFlat(){if(listKind!=='dup')return (LIST||[]).map(e=>{if(!e.loc)e.loc=X.parentOf(e.path,'',SEP);return e;});const out=[];(DUPS||[]).forEach((g,i)=>{const t=g[0].name+'｜'+g.length+' 個相同｜每個 '+U.size(g[0].size)+'｜留一個可省 '+U.size(g[0].size*(g.length-1));g.forEach(e=>{e.grp=i;e.grpTitle=t;e.note='';if(!e.loc)e.loc=X.parentOf(e.path,'',SEP);out.push(e);});});return out;}
function dupDrop(ps){const gone=new Set(ps);if(listKind!=='dup'){LIST=(LIST||[]).filter(e=>!gone.has(e.path));return;}DUPS=(DUPS||[]).map(g=>g.filter(e=>!gone.has(e.path))).filter(g=>g.length>1);}
function dupSave(){return (DUPS||[]).reduce((a,g)=>a+g[0].size*(g.length-1),0);}
function dupSource(){
  const base=dupMode==='cloud'?cloudSource():localSource();
  return Object.assign({},base,{root:'',search:null,searchHint:'',
    list:async()=>dupFlat(), parent:()=>null,
    crumbs:()=>[{label:listKind==='dup'?'重複檔案 '+U.num((DUPS||[]).length)+' 組｜每組留一個可省 '+U.size(dupSave()):listTitle(),path:''}],
    can:{mkdir:false,copy:dupMode!=='cloud',move:dupMode!=='cloud',rename:false,delete:true}, canDrop:()=>false, dragMove:false,
    destSource:base, destStart:()=>dupMode==='cloud'?'root':'',
    delete:async ps=>{await base.delete(ps);dupDrop(ps);},
    move:async(ps,d,m)=>{await base.move(ps,d,m);dupDrop(ps);}});
}
function listTitle(){const l=LIST||[],tot=l.reduce((a,e)=>a+(e.size||0),0);
  const nm=listKind&&listKind.startsWith('cat:')?CAT_NAME[listKind.slice(4)]:APP_NAME[listKind];return nm+' '+U.num(l.length)+' 個｜'+U.size(tot);}
function listBtns(){[['#an-dup','dup','篩選重複'],['#an-tt','tiktok','篩選 TikTok'],['#an-hg','hongguo','篩選紅果']].forEach(([id,k,t])=>{const b=$(id);if(!b)return;const on=listKind===k;b.textContent=on?'顯示方塊圖':t;b.classList.toggle('on',on);b.setAttribute('aria-pressed',on);});
  document.querySelectorAll('#an-cats tr[data-k]').forEach(r=>r.classList.toggle('on',listKind==='cat:'+r.dataset.k));}
function openList(kind){
  listKind=kind;listBtns();
  if(anMulti)setAnMulti(false);$('#an-multi').classList.add('hidden');
  $('#tm').classList.add('hidden');const host=$('#an-dupv');host.classList.remove('hidden');host.innerHTML='';
  if(dupEx){dupEx.destroy();dupEx=null;}
  if(kind==='dup'?!DUPS.length:!LIST.length){host.innerHTML='<div class="ex-empty">'+(kind==='dup'?'這裡沒有重複的檔案':'這裡沒有'+(kind.startsWith('cat:')?CAT_NAME[kind.slice(4)]:APP_NAME[kind]))+'</div>';return;}
  dupEx=new X.Explorer(host,{source:dupSource(),path:'',desktop:true,prefsKey:'an-dup',defaultView:'content'});
  dupEx.pref.sort='size';dupEx.pref.dir=-1;dupEx.svLabels();dupEx.render();
}
function closeDup(){
  if(!listKind)return;listKind=null;listBtns();
  if(dupEx){dupEx.destroy();dupEx=null;}$('#an-dupv').classList.add('hidden');$('#an-dupv').innerHTML='';$('#tm').classList.remove('hidden');$('#an-multi').classList.remove('hidden');
  if(anNode)setTimeout(()=>{try{redraw();}catch(e){}},0);
}
function resetAn(){closeDup();anNode=null;hits=[];anSel=null;anPick.clear();
  $('#tm-empty').classList.remove('hidden');const c=$('#tm canvas');c.getContext('2d').clearRect(0,0,c.width,c.height);
  $('#an-cats').innerHTML='';$('#an-sel').innerHTML='<span class="mut">點方塊圖上的檔案或資料夾</span>';}
function startScan(p){
  $('#an-cloud').classList.add('hidden');document.querySelectorAll('#an-cloud .on').forEach(x=>x.classList.remove('on'));
  anMode='local'; scanning=true; anRoot=p; anPath=p; resetAn();
  $('#an-prog').classList.remove('hidden'); $('#an-pt').textContent='掃描中…'; $('#tm-empty').textContent='掃描中，請稍候…';
  renderAnCrumbs(); api.scan_start(p);
}
/** 登入後先列出「我的雲端硬碟」根目錄的資料夾和檔案，選好再分析 */
async function showCloudRoot(){
  if(!await GD.ensure())return;
  renderSide();
  const row=$('#an-cloud');row.classList.remove('hidden');
  row.innerHTML='<span class="mut">讀取我的雲端硬碟…</span>';
  let es;try{es=await GD.list('root');}catch(er){row.innerHTML='<span class="mut">'+U.esc(er.message)+'</span>';return;}
  const col=new Intl.Collator('zh-Hant',{numeric:true});
  const ds=es.filter(e=>e.dir).sort((a,b)=>col.compare(a.name,b.name)), fs=es.filter(e=>!e.dir).sort((a,b)=>col.compare(a.name,b.name));
  row.innerHTML=(ACC.length>1?'<div class="cr-acct">'+ACC.map(e=>'<button class="btn '+(e===cur?'k-c on':'out')+'" data-acct="'+U.esc(e)+'">'+U.esc(e)+'</button>').join('')+'</div>':'')+
    '<div class="cr-head">'+U.ic('upload','#5f3dc4',16)+'<span>我的雲端硬碟（'+U.esc(cur||'')+'）｜資料夾 '+ds.length+' 個、檔案 '+fs.length+' 個</span><span class="mut">點資料夾分析那個資料夾</span></div>'+
    '<div class="cr-list"><button class="btn k-p" data-all="1">'+U.ic('chart','currentColor',16)+'整個雲端硬碟</button>'+
    ds.map(e=>'<button class="btn k-y" data-id="'+U.esc(e.id)+'" data-n="'+U.esc(e.name)+'">'+U.ic('fold','currentColor',16)+'<span class="ell">'+U.esc(e.name)+'</span></button>').join('')+
    fs.map((e,i)=>{const t=U.TYPE[e.type]||U.TYPE.other;return '<button class="btn out cr-f" data-f="'+i+'">'+U.bubble(t[0],t[1],20,11)+'<span class="ell">'+U.esc(e.name)+'</span><span class="mut">'+U.size(e.size)+'</span></button>';}).join('')+'</div>';
  row.onclick=async e=>{const b=e.target.closest('button');if(!b)return;
    if(b.dataset.acct){if(b.dataset.acct!==cur){await setAcct(b.dataset.acct);renderSide();showCloudRoot();}return;}
    if(b.dataset.f!=null){const it=fs[+b.dataset.f];anMode='cloud';anPick.clear();selectItem(Object.assign({},it,{path:'root/'+it.id}));return;}
    row.querySelectorAll('.on').forEach(x=>x.classList.remove('on'));b.classList.add('on');
    if(b.dataset.all)startCloud(null);else startCloud(b.dataset.id,b.dataset.n);};
}
async function startCloud(id,name){
  api.scan_stop(); anMode='cloud'; cloud=null; cloudIdx={};
  anRoot=id?'root/'+id:'root'; anPath=anRoot; resetAn();
  $('#an-prog').classList.remove('hidden'); $('#an-pt').textContent='讀取雲端硬碟…'; $('#tm-empty').textContent='讀取 Google 雲端硬碟中，請稍候…';
  $('#an-stop').classList.add('hidden'); renderAnCrumbs();
  try{
    const prog=n=>{$('#an-pt').textContent='已讀取 '+U.num(n)+' 個項目';};
    cloud=id?await GD.treeOf(id,name,prog):await GD.tree(prog);
    const idx=n=>{cloudIdx[n.path]=n;(n.children||[]).forEach(idx);};idx(cloud.root);
    $('#an-prog').classList.add('hidden');$('#an-stop').classList.remove('hidden');
    renderCats({cats:cloud.cats,bytes:cloud.bytes,files:cloud.files});openNode(anRoot);
    U.toast('分析完成：'+U.num(cloud.files)+' 個檔案，'+U.size(cloud.bytes));
  }catch(er){$('#an-prog').classList.add('hidden');$('#an-stop').classList.remove('hidden');$('#tm-empty').textContent='讀取失敗';U.toast('讀取雲端硬碟失敗：'+er.message);}
}
api.on('scan:event',m=>{
  if(anMode!=='local')return;
  if(m.type==='progress'){$('#an-pt').textContent='已找到 '+U.num(m.files)+' 個檔案｜'+U.size(m.bytes);}
  else if(m.type==='done'){scanning=false;$('#an-prog').classList.add('hidden');renderCats(m);openNode(anRoot);U.toast('分析完成：'+U.num(m.files)+' 個檔案，'+U.size(m.bytes));}
  else if(m.type==='error'){scanning=false;$('#an-prog').classList.add('hidden');U.toast('分析失敗：'+m.message);}
});
function renderCats(m){
  const K=[['image','圖片','g'],['video','影片','o'],['audio','音樂','p'],['doc','文件','c'],['apk','安裝檔','b'],['zip','壓縮檔','l'],['other','其他','k']];
  $('#an-cats').innerHTML='<table class="ct"><thead><tr><th>類型</th><th>大小</th><th>檔案數</th></tr></thead><tbody>'+
    K.filter(k=>m.cats[k[0]].count).sort((a,b)=>m.cats[b[0]].size-m.cats[a[0]].size).map(k=>'<tr data-k="'+k[0]+'" title="點一下列出全部'+k[1]+'"><th style="background:var(--'+k[2]+'-t);color:#fff">'+k[1]+'</th><td style="background:var(--'+k[2]+'-l)">'+U.size(m.cats[k[0]].size)+'</td><td style="background:var(--'+k[2]+'-l)">'+U.num(m.cats[k[0]].count)+'</td></tr>').join('')+
    '<tr><th style="background:var(--y-t);color:#fff">全部</th><td style="background:var(--y-l)">'+U.size(m.bytes)+'</td><td style="background:var(--y-l)">'+U.num(m.files)+'</td></tr></tbody></table>';
}
async function openNode(p){closeDup();anPath=p;anNode=anMode==='cloud'?cloudIdx[p]||null:await api.scan_view(p,3);renderAnCrumbs();if(!anNode){$('#tm-empty').classList.remove('hidden');$('#tm-empty').textContent='找不到資料';return;}
  $('#tm-empty').classList.toggle('hidden',!!(anNode.children&&anNode.children.length));$('#tm-empty').textContent='這個資料夾是空的';redraw();if(!anMulti)selectItem(anNode);}
function redraw(){const cv=$('#tm canvas');hits=TM.draw(cv,anNode,U.size);
  // 選取的方塊加外框
  const ctx=cv.getContext('2d'),dpr=window.devicePixelRatio||1;ctx.setTransform(dpr,0,0,dpr,0,0);
  const mark=new Set(anPick.size?anPick.keys():(anSel&&anSel!==anNode?[anSel.path]:[]));
  hits.forEach(h=>{if(!mark.has(h.item.path))return;ctx.lineWidth=3;ctx.strokeStyle='#2fae97';ctx.beginPath();ctx.roundRect(h.x+1.5,h.y+1.5,h.w-3,h.h-3,9);ctx.stroke();
    if(anPick.size&&h.w>22&&h.h>22){ctx.fillStyle='#2fae97';ctx.beginPath();ctx.arc(h.x+h.w-12,h.y+12,8,0,Math.PI*2);ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(h.x+h.w-16,h.y+12);ctx.lineTo(h.x+h.w-13,h.y+15);ctx.lineTo(h.x+h.w-8,h.y+9);ctx.stroke();}});
}
function renderAnCrumbs(){
  const cr=$('#an-crumbs');
  const cs=anMode==='cloud'?GD.source().crumbs(anPath||'root').filter(c=>c.path.length>=(anRoot||'root').length):X.crumbsOf(anPath||'',anRoot||'',anRoot?(anRoot.split(/[\\/]/).filter(Boolean).pop()||anRoot):'—',SEP);
  cr.innerHTML=cs.map((c,i)=>(i?'<i>›</i>':'')+'<a data-p="'+U.esc(c.path)+'">'+U.esc(c.label)+'</a>').join('');$('#an-up').disabled=!anPath||anPath===anRoot;}
function openItem(it){if(anMode==='cloud'){if(it.link)api.gd_open(it.link).catch(er=>U.toast(er.message));}else api.fs_open(it.path).catch(er=>U.toast(er.message));}
function revealItem(it){show('explorer');const par=it.dir?it.path:X.parentOf(it.path,'',SEP);if(exSrcKind!=='local')setExplorer('local',par);else ex.go(par);}
/** 選取項目能做的事（單選、多選、右鍵選單共用） */
function anActions(items){
  const one=items.length===1?items[0]:null, files=items.filter(i=>!i.dir), notRoot=items.filter(i=>i.path!==anRoot&&i.id!=='__other');
  const a=[];
  if(anMode==='cloud'){
    if(one&&!one.dir&&one.link)a.push(['open','在雲端硬碟開啟','k-g']);
    if(one&&one.dir&&one.path!==anPath)a.push(['into','打開資料夾','k-g']);
    if(files.length)a.push(['down','下載到電腦','k-c']);
    if(notRoot.length)a.push(['del','刪除（移到雲端垃圾桶）','k-r']);
  }else{
    if(one)a.push(['open',one.dir?'在檔案總管打開':'開啟','k-g']);
    if(one&&!one.dir)a.push(['reveal','在檔案總管顯示','k-c']);
    if(notRoot.length){a.push(['up','上傳雲端','k-o']);a.push(['move','移到雲端','k-p']);a.push(['del','刪除','k-r']);}
  }
  return a;
}
async function runAn(k,items){
  const real=items.filter(i=>i.path!==anRoot&&i.id!=='__other');
  if(k==='open'){const it=items[0];if(anMode==='local'&&it.dir)revealItem(it);else openItem(it);}
  else if(k==='into')openNode(items[0].path);
  else if(k==='reveal')revealItem(items[0]);
  else if(k==='up'||k==='move'){const ok=await cloudUpload(real.map(i=>({name:i.name,path:i.path})),null,k==='move');if(ok&&k==='move'){anPick.clear();startScan(anRoot);}}
  else if(k==='down'){const all=items.filter(i=>!i.dir),list=all.filter(i=>!i.gdoc),skip=all.length-list.length;
    if(!list.length){U.toast('Google 文件、試算表這類檔案請直接開啟');return;}
    const dl=(await api.fs_special()).find(x=>x.label==='下載');const dest=await X.pickFolder(localSource(),dl?dl.path:'','下載到電腦');if(dest==null)return;
    let n=0;xferStart('雲端→電腦',list);
    try{for(const i of list){xferName(i.name,list.length,n);await api.gd_download(cur,i.id,dest,i.name);n++;}U.toast('已下載 '+n+' 個檔案'+(skip?'（Google 文件類 '+skip+' 個請直接開啟）':''));}catch(er){U.toast(er.message);}
    xferEnd();}
  else if(k==='del'){if(!real.length)return;
    const msg=real.length===1?real[0].name:'共 '+real.length+' 個項目';
    if(!await U.confirmBox('確定刪除？',msg+(anMode==='cloud'?'（移到雲端硬碟的垃圾桶）':'（移到資源回收筒）'),'刪除',true))return;
    const done=U.busy('刪除中…');
    try{if(anMode==='cloud'){await GD.trash(real.map(i=>i.path));done();U.toast('已移到雲端硬碟的垃圾桶，重新分析');anPick.clear();const rid=anRoot==='root'?null:anRoot.split('/').pop();startCloud(rid,rid?GD.source().crumbs(anRoot).pop().label:null);}
      else{await api.fs_delete(real.map(i=>i.path));done();U.toast('已刪除，重新分析這個資料夾');anPick.clear();startScan(anRoot);}}
    catch(er){done();U.toast(er.message);}}
}
let ctxEl=null;
function closeCtx(){if(ctxEl){ctxEl.remove();ctxEl=null;}}
document.addEventListener('mousedown',e=>{if(ctxEl&&!ctxEl.contains(e.target))closeCtx();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeCtx();});
window.addEventListener('blur',closeCtx);
function ctxMenu(x,y,items){
  closeCtx();const acts=anActions(items);if(!acts.length)return;
  const tot=items.reduce((s,i)=>s+(i.size||0),0);
  ctxEl=U.el('<div class="ctxm glass"><div class="ch ell">'+(items.length===1?U.esc(items[0].name):'已選 '+U.num(items.length)+' 個')+'｜'+U.size(tot)+'</div>'+acts.map(a=>'<button data-k="'+a[0]+'"><span class="dot '+a[2]+'"></span>'+a[1]+'</button>').join('')+'</div>');
  document.body.appendChild(ctxEl);
  const w=ctxEl.offsetWidth,h=ctxEl.offsetHeight;ctxEl.style.left=Math.min(x,innerWidth-w-8)+'px';ctxEl.style.top=Math.min(y,innerHeight-h-8)+'px';
  ctxEl.onclick=e=>{const b=e.target.closest('button[data-k]');if(!b)return;closeCtx();runAn(b.dataset.k,items);};
}
function actsHtml(items){return '<div class="acts">'+anActions(items).map(a=>'<button class="btn '+a[2]+'" data-k="'+a[0]+'">'+a[1]+'</button>').join('')+'</div>';}
function renderPick(){
  const items=[...anPick.values()];
  if(!items.length){$('#an-sel').innerHTML='<span class="mut">'+(anMulti?'點方塊勾選，可一次選多個':'點方塊圖上的檔案或資料夾')+'</span>';return;}
  const tot=items.reduce((s,i)=>s+(i.size||0),0);
  $('#an-sel').innerHTML='<div>已選 '+U.num(items.length)+' 個｜合計 '+U.size(tot)+'</div><div class="picks">'+items.map(i=>{const t=i.dir?U.TYPE.folder:(U.TYPE[i.type]||U.TYPE.other);return '<div class="pk">'+U.bubble(t[0],t[1],24,13)+'<span class="ell">'+U.esc(i.name)+'</span><span class="mut">'+U.size(i.size)+'</span></div>';}).join('')+'</div>'+actsHtml(items);
  $('#an-sel').onclick=e=>{const a=e.target.closest('[data-k]');if(a)runAn(a.dataset.k,items);};
}
function selectItem(it){anSel=it;const t=it.dir?U.TYPE.folder:(U.TYPE[it.type]||U.TYPE.other);
  const loc=anMode==='cloud'?GD.source().crumbs(it.path).map(c=>c.label).join(' › '):it.path;
  $('#an-sel').innerHTML='<div style="display:flex;align-items:center;gap:10px">'+U.bubble(t[0],t[1],36,19)+'<span>'+U.esc(it.name)+'</span></div><div>大小：'+U.size(it.size)+'</div>'+(it.dir?'<div>檔案數：'+U.num(it.count)+'</div>':'<div>類型：'+t[2]+'</div>'+(it.mtime?'<div>修改日期：'+U.dt(it.mtime)+'</div>':''))+'<div class="mut">'+U.esc(loc)+'</div>'+actsHtml([it]);
  $('#an-sel').onclick=e=>{const a=e.target.closest('[data-k]');if(a)runAn(a.dataset.k,[it]);};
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
    if(/Unknown package/i.test(e))U.toast('手機還沒裝 Surge，無法設定自動關閉偵錯');else if(/not a changeable|has not requested/i.test(e))U.toast('手機 Surge 版本太舊，請更新後再按一次連線');}).catch(()=>{});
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
  pg.innerHTML='<div style="display:flex;gap:22px;flex:1;min-height:0;min-width:0">'+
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
  if(window.__pvActive){const ph=$('#mph');if(ph)ph.innerHTML='私密在線中，投影功能已停用<br><span class="note">到私密頁把「我的狀態」切成離線就能投影</span>';return;}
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
  pg.innerHTML='<div class="optpg">'+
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
  try{const i=await api.sys_info();SEP=i.sep;EDITION=i.edition||'main';if(EDITION==='outdoor'){const h=document.querySelector('.brand h1');if(h)h.textContent='Surge 電腦端（外出版）';document.title='Surge 外出版';}}catch(e){}
  explorerPage(); show('explorer'); statusBar();
  poll(); pollT=setInterval(poll,3000);
  initPv().catch(()=>{}); // 一開就套用私密的在線／離線，決定投影能不能用
})();
// 線上更新：新的畫面檔已下載好
api.on('installer:ready',async d=>{if(await U.confirmBox('Surge 新版 '+(d.version||'')+' 已下載好','要現在安裝嗎？Surge 會關閉，裝好自動重開；選「取消」的話，下次關掉 Surge 時會自動安裝。有時會跳 Windows 權限確認。','立即安裝'))api.installer_install().catch(er=>U.toast(er.message));});
api.on('update:ready',async d=>{if(await U.confirmBox('Surge 已更新到 '+(d.version||'新版'),'新的畫面與功能已下載好，要現在套用嗎？畫面會重新載入；也可以等下次開啟 Surge 再套用。','立即套用'))api.update_apply();});

// ---------- 書籤檢查：Chrome、Firefox 書籤的失效、異常、危險（Google 安全瀏覽）、重複 ----------
let bmInit=false, bmProfs=[], bmRes=null, bmPick=new Set(), bmRunning=false;
const BM_K={危險:'r',失效:'o',異常:'y',重複:'p',正常:'g'};
function initBm(){
  bmInit=true;const pg=$('#pg-bm');
  pg.innerHTML='<div style="display:flex;gap:18px;flex:1;min-height:0;min-width:0">'+
    '<div class="panel glass bm-main"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2>'+U.bubble('search','c',34,18)+'書籤檢查</h2><span class="hint">檢查前會先備份書籤檔；刪除或修改前瀏覽器要先關掉</span></div>'+
    '<div class="an-tools" id="bm-profs"><span class="mut">讀取瀏覽器設定檔…</span></div>'+
    '<div class="bm-key" id="bm-key"></div>'+
    '<div class="an-prog hidden" id="bm-prog"><span class="bar"><i></i></span><span id="bm-pt"></span><button class="btn k-r" id="bm-stop" style="height:34px">停止</button></div>'+
    '<div class="bm-bar hidden" id="bm-bar"><span class="mut" id="bm-sum"></span><button class="btn out" id="bm-all">全選</button><button class="btn k-r" id="bm-del">刪除勾選的書籤</button><button class="btn out" id="bm-exp">匯出清單</button></div>'+
    '<div class="bm-list" id="bm-list"><div class="ex-empty">選好瀏覽器，按「開始檢查」</div></div></div>'+
    '<div class="an-side"><div class="panel glass"><h2>'+U.bubble('oth','k',30,16)+'檢查結果</h2><div id="bm-cnt"><span class="mut">還沒檢查</span></div></div>'+
    '<div class="panel glass"><h2>'+U.bubble('search','c',30,16)+'判斷方式</h2><div class="selinfo" style="font-size:13px">危險：Google 安全瀏覽名單<br>失效：找不到網頁（404）、網域不存在、連不上<br>異常：被轉到別的網站、憑證有問題、網站出錯<br>重複：同一網址有多個書籤</div></div></div></div>';
  api.bm_profiles().then(ps=>{bmProfs=ps;const sel=new Set(ps.map(p=>p.id));const box=$('#bm-profs');
    if(!ps.length){box.innerHTML='<span class="mut">這台電腦找不到 Chrome 或 Firefox 的書籤</span>';return;}
    const draw=()=>{box.innerHTML=ps.map(p=>'<button class="btn '+(p.browser==='chrome'?'k-c':'k-o')+(sel.has(p.id)?' on':'')+'" data-id="'+U.esc(p.id)+'" aria-pressed="'+sel.has(p.id)+'">'+(sel.has(p.id)?U.ic('check','currentColor',16):'')+U.esc(p.label)+'</button>').join('')+'<button class="btn pri" id="bm-go">開始檢查</button><button class="btn out" id="bm-org">整理書籤（同網域放一起）</button>';};
    draw();
    box.onclick=e=>{const b=e.target.closest('button');if(!b||bmRunning)return;if(b.id==='bm-go'){if(!sel.size){U.toast('至少選一個瀏覽器');return;}runBm([...sel]);return;}
      if(b.id==='bm-org'){if(!sel.size){U.toast('至少選一個瀏覽器');return;}bmOrganize([...sel]);return;}
      const id=b.dataset.id;if(sel.has(id))sel.delete(id);else sel.add(id);draw();};
  }).catch(er=>{$('#bm-profs').innerHTML='<span class="mut">'+U.esc(er.message)+'</span>';});
  drawBmKey();
  $('#bm-key').onclick=async e=>{const b=e.target.closest('[data-a]');if(!b)return;
    if(b.dataset.a==='clear'){if(!await U.confirmBox('移除金鑰？','移除後書籤檢查就不判斷危險網站，要用時再貼一次。','移除',true))return;await api.bm_keyClear();drawBmKey();return;}
    const k=await U.prompt('貼上 Google 安全瀏覽金鑰','',  '驗證並儲存');if(k==null||!k.trim())return;
    const done=U.busy('驗證金鑰…');try{await api.bm_keySet(k.trim());done();U.toast('金鑰可以用，已加密存在這台電腦');drawBmKey();}catch(er){done();U.toast(er.message);}};
  $('#bm-stop').onclick=()=>api.bm_stop();
  api.on('bm:progress',p=>{if(!bmRunning)return;$('#bm-pt').textContent='已檢查 '+U.num(p.done)+' / '+U.num(p.total)+' 個網址（共 '+U.num(p.all)+' 個書籤）';const i=$('#bm-prog .bar i');i.style.animation='none';i.style.width=(p.total?Math.round(p.done/p.total*100):100)+'%';});
  $('#bm-all').onclick=()=>{const it=(bmRes&&bmRes.items)||[];if(bmPick.size===it.length)bmPick.clear();else it.forEach(x=>bmPick.add(x.key));drawBm();};
  $('#bm-del').onclick=()=>{const it=((bmRes&&bmRes.items)||[]).filter(x=>bmPick.has(x.key));if(!it.length){U.toast('先勾選要刪除的書籤');return;}bmApply(it.map(x=>({key:x.key,action:'delete'})),'刪除 '+it.length+' 個書籤？',it.length===1?it[0].title:'');};
  $('#bm-exp').onclick=async()=>{const it=(bmRes&&bmRes.items)||[];const q=v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"';
    const txt=['狀態,書籤名稱,網址,位置,原因'].concat(it.map(x=>[x.st,x.title,x.url,x.folder,x.why].map(q).join(','))).join('\r\n');
    try{if(await api.bm_export(txt))U.toast('已匯出');}catch(er){U.toast(er.message);}};
  $('#bm-list').onclick=async e=>{const b=e.target.closest('[data-a]');const row=e.target.closest('[data-k]');if(!row)return;const x=bmRes.items.find(i=>i.key===row.dataset.k);if(!x)return;
    if(!b){if(bmPick.has(x.key))bmPick.delete(x.key);else bmPick.add(x.key);drawBm();return;}
    const a=b.dataset.a;
    if(a==='open'){if(x.st==='危險'&&!await U.confirmBox('打開危險網站？','Google 安全瀏覽把這個網站列為'+x.why.replace('Google 安全瀏覽：','')+'，打開可能被騙或中毒。','仍要打開',true))return;api.bm_open(x.url).catch(er=>U.toast(er.message));}
    else if(a==='del')bmApply([{key:x.key,action:'delete'}],'刪除這個書籤？',x.title);
    else if(a==='fix')bmApply([{key:x.key,action:'url',url:x.newUrl}],'改成新網址？',x.title+'：'+x.url+' 改成 '+x.newUrl,true);};
}
function bmCloseNote(br){return (br.includes('Chrome')?'請先關掉 Chrome。':'')+(br.includes('Firefox')?'Firefox 會自動全部關閉（包含背景）。':'');}
async function bmOrganize(ids){
  const br=[...new Set(ids.map(i=>i.startsWith('chrome:')?'Chrome':'Firefox'))].join('、');
  if(!await U.confirmBox('整理書籤？','同網域有 2 個以上的書籤，全部搬進書籤列上以網域命名的資料夾（例如 movieffm.net），原本的資料夾會被打散，搬空的資料夾會刪掉；只有 1 個的留在原處。'+bmCloseNote(br)+'整理前會先備份書籤檔'+(br.includes('Chrome')?'；Chrome 有開同步的話，其他裝置的書籤也會跟著改':'')+'。','整理',true))return;
  const done=U.busy('整理書籤中…');
  try{const r=await api.bm_organize(ids);done();const m=r.moved?'搬動 '+U.num(r.moved)+' 個書籤，新增 '+U.num(r.made)+' 個網域資料夾，刪掉 '+U.num(r.removed)+' 個空資料夾。'+(bmRes?'書籤位置變了，要看最新位置再按一次開始檢查。':''):'沒有同網域 2 個以上的書籤。';
    const d=U.dialog('<h3>'+(r.moved?'整理好了':'不用整理')+'</h3><p>'+U.esc(m)+'</p><div class="acts"><button class="btn pri" data-a="ok">好</button></div>');d.node.querySelector('[data-a]').onclick=()=>d.close();}
  catch(er){done();U.toast(er.message);}
}
async function runBm(ids){
  bmRunning=true;bmPick.clear();$('#bm-prog').classList.remove('hidden');$('#bm-pt').textContent='讀取書籤…';$('#bm-prog .bar i').style.cssText='';
  const t0=Date.now();let r=null;
  try{r=await api.bm_check(ids);}catch(er){U.toast(er.message);}
  bmRunning=false;$('#bm-prog').classList.add('hidden');
  if(!r){if(!bmRes)$('#bm-list').innerHTML='<div class="ex-empty">已停止</div>';return;}
  r.secs=Math.round((Date.now()-t0)/1000);bmRes=r;drawBm();
  if(r.sbOff)U.toast(r.sbErr?r.sbErr+'，這次沒有判斷危險網站':'還沒貼 Google 安全瀏覽金鑰，這次沒有判斷危險網站');
}
async function drawBmKey(){let has=false;try{has=await api.bm_keyStatus();}catch(e){}
  $('#bm-key').innerHTML=has?'<span class="bm-kok">'+U.ic('check','currentColor',16)+'Google 安全瀏覽金鑰：已設定（加密存在這台電腦）</span><button class="btn out" data-a="set">更換</button><button class="btn out" data-a="clear">移除</button>'
    :'<span class="bm-kno">Google 安全瀏覽金鑰：還沒設定，沒有金鑰就不判斷危險網站</span><button class="btn pri" data-a="set">貼上金鑰</button>';}
function drawBm(){
  const r=bmRes;if(!r)return;const it=r.items;
  const c=r.counts;$('#bm-cnt').innerHTML='<table class="ct"><thead><tr><th>狀態</th><th>書籤數</th></tr></thead><tbody>'+
    ['危險','失效','異常','重複','正常'].map(k=>'<tr><th style="background:var(--'+BM_K[k]+'-t);color:#fff">'+k+'</th><td style="background:var(--'+BM_K[k]+'-l)">'+U.num(c[k])+'</td></tr>').join('')+
    '<tr><th style="background:var(--k-t);color:#fff">全部</th><td style="background:var(--k-l)">'+U.num(r.total)+'</td></tr></tbody></table>'+
    '<div class="mut" style="font-size:12px;margin-top:8px">'+(r.sbOff?'這次沒有判斷危險網站':'危險網站以 Google 安全瀏覽名單判斷')+'｜用時 '+(r.secs>=60?Math.floor(r.secs/60)+' 分 ':'')+(r.secs%60)+' 秒</div>';
  $('#bm-bar').classList.toggle('hidden',!it.length);
  $('#bm-sum').textContent='有問題的 '+U.num(it.length)+' 個（依危險、失效、異常、重複排）'+(bmPick.size?'｜已勾選 '+U.num(bmPick.size)+' 個':'');
  $('#bm-all').textContent=it.length&&bmPick.size===it.length?'全不選':'全選';
  $('#bm-list').innerHTML=it.length?it.map(x=>{const k=BM_K[x.st];return '<div class="bm-row'+(bmPick.has(x.key)?' sel':'')+'" data-k="'+U.esc(x.key)+'" style="background:var(--'+k+'-l)">'+
    '<span class="bm-ck" style="border-color:var(--'+k+'-t)'+(bmPick.has(x.key)?';background:var(--'+k+'-t)':'')+'">'+(bmPick.has(x.key)?U.ic('check','#fff',14,3):'')+'</span>'+
    '<span class="pill" style="background:var(--'+k+'-t);color:#fff">'+x.st+'</span>'+
    '<span class="bm-tx"><span class="ell">'+U.esc(x.title)+'</span><span class="ell mut">'+U.esc(x.url)+'</span><span class="ell mut">'+U.esc(x.folder)+'</span></span>'+
    '<span class="bm-why" style="color:var(--'+k+'-t)">'+U.esc(x.why)+'</span>'+
    '<span class="bm-acts">'+(x.newUrl?'<button class="btn out" data-a="fix">改成新網址</button>':'')+'<button class="btn out" data-a="open">開啟</button><button class="btn k-r" data-a="del">刪除</button></span></div>';}).join(''):'<div class="ex-empty">全部 '+U.num(r.total)+' 個書籤都正常</div>';
}
async function bmApply(changes,title,msg,noDanger){
  const br=[...new Set(changes.map(c=>c.key.startsWith('chrome:')?'Chrome':'Firefox'))].join('、');
  if(!await U.confirmBox(title,(msg?msg+'。':'')+bmCloseNote(br)+'修改前會再備份一次書籤檔'+(br.includes('Chrome')?'；Chrome 有開同步的話，其他裝置的書籤也會跟著改':'')+'。',noDanger?'改':'刪除',!noDanger))return;
  const done=U.busy('處理中…');
  try{const n=await api.bm_apply(changes);done();U.toast((noDanger?'已修改 ':'已刪除 ')+n+' 個書籤');
    const keys=new Set(changes.map(c=>c.key));
    if(noDanger)bmRes.items=bmRes.items.filter(x=>!keys.has(x.key));
    else{bmRes.items.forEach(x=>{if(keys.has(x.key))bmRes.counts[x.st]--;});bmRes.items=bmRes.items.filter(x=>!keys.has(x.key));bmRes.total-=keys.size;}
    if(noDanger)changes.forEach(()=>{bmRes.counts['異常']--;bmRes.counts['正常']++;});
    keys.forEach(k=>bmPick.delete(k));drawBm();}
  catch(er){done();U.toast(er.message);}
}
// ---------- 應用程式移除：列出已安裝程式 → 執行它自己的解除安裝 → 自動找殘留 → 清除 ----------
let apInit=false,APPS=[],apQ='',apSort='name',apType='all',apFlow=null,apLog=[];const APIC={};
const AP_K={dir:'o',lnk:'y',reg:'p',uninst:'r',task:'c'},AP_T={dir:'資料夾',lnk:'捷徑',reg:'登錄',uninst:'解除安裝項目',task:'排程工作'};
const apSleep=ms=>new Promise(r=>setTimeout(r,ms));

// ---------- 私密（手機、電腦互通：好友、聊天、傳檔案） ----------
let pvInit=false;
// 私密：聊天室的「相簿／檔案」，用檔案總管清單顯示（依日期分組，可多選複製、搬移到其他資料夾）
function pvAlbum(t,sub,list){
  const pg=$('#pg-pv');const w=U.el('<div class="pv-album"><div class="pv-ahead"><button class="btn out" data-a="x">‹ 回聊天</button><span class="ell">'+U.esc(t)+'｜'+U.esc(sub)+'</span></div><div class="pv-aex"></div></div>');
  pg.appendChild(w);list.forEach(e=>{e.loc=X.parentOf(e.path,'',SEP);});
  const base=localSource();const drop=ps=>{const g=new Set(ps);list=list.filter(e=>!g.has(e.path));};
  const ex=new X.Explorer(w.querySelector('.pv-aex'),{source:Object.assign({},base,{root:'',search:null,searchHint:'',
    list:async()=>list,parent:()=>null,crumbs:()=>[{label:t+' '+U.num(list.length)+' 個',path:''}],
    can:{mkdir:false,copy:true,move:true,rename:false,delete:true},canDrop:()=>false,dragMove:false,
    destSource:base,destStart:()=>'',delete:async ps=>{await base.delete(ps);drop(ps);},move:async(ps,d,m)=>{await base.move(ps,d,m);drop(ps);},actions:[]}),
    path:'',desktop:true,prefsKey:'pv-album',defaultView:'md'});
  ex.pref.sort='mtime';ex.pref.dir=-1;ex.svLabels();ex.render();
  const close=()=>{document.removeEventListener('mouseup',side,true);ex.destroy();w.remove();};
  const side=e=>{if(e.button===3&&document.body.contains(w)){e.preventDefault();e.stopPropagation();close();}};
  document.addEventListener('mouseup',side,true);
  w.querySelector('[data-a="x"]').onclick=close;
}
async function initPv(){if(pvInit)return;pvInit=true;
  const pg=$('#pg-pv');pg.innerHTML='<div class="pv-wrap glass"><div id="pv-root" style="flex:1;min-height:0;display:flex;flex-direction:column"></div></div>';
  let info={};try{info=await api.pv_device();}catch(e){}
  const furl=p=>'surge://lfile/?path='+encodeURIComponent(p);
  const H={deviceId:async()=>info.id,deviceName:()=>info.name||'電腦',version:info.version||'',saveDirLabel:info.dir||'下載 › Surge',
    readChunk:async(f,off,len)=>{const b=await api.pv_read(f.path,off,len);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);},
    pickFiles:()=>api.pv_pick(),
    // 拖進來的檔案：本機檔案直接用原路徑；從瀏覽器、通訊軟體等拖來沒有路徑的圖檔，先存一份到「下載／Surge」再傳
    dropFiles:async dt=>{const out=[],virt=[];const items=[...(dt.items||[])];
      [...dt.files].forEach((f,i)=>{const it=items[i],en=it&&it.webkitGetAsEntry&&it.webkitGetAsEntry();if(en&&en.isDirectory)return;let p='';try{p=api.filePath(f);}catch(e){}
        if(p)out.push({name:f.name,size:f.size,path:p});else if(f.size)virt.push(f);});
      for(const f of virt){let h=null;const CH=4*1024*1024;
        for(let off=0;off<f.size;off+=CH){h=await api.pv_save(h,new Uint8Array(await f.slice(off,off+CH).arrayBuffer()),off===0,f.name||'圖片.png');}
        const p=await api.pv_close(h);if(p)out.push({name:p.split(/[\\/]/).pop(),size:f.size,path:p});}
      return out;},
    saveWrite:(h,buf,first,name)=>api.pv_save(h,new Uint8Array(buf),first,name),
    saveClose:h=>api.pv_close(h),
    fileUrl:furl,thumbUrl:p=>'surge://thumb/?path='+encodeURIComponent(p),
    removeFile:p=>api.pv_remove(p),openFile:p=>api.pv_open(p),mail:u=>api.pv_mail(u),
    setActive:on=>{window.__pvActive=on;if(on&&mirrorOn){mirrorOn=false;api.pv_active(true);}},
    callRing:()=>{api.pv_ring().catch(()=>{});},
    openAlbum:(t,sub,list)=>pvAlbum(t,sub,list)};
  SPrivate.init(H,$('#pv-root'),{gear:true,base:'shared/'});}
function initApps(){
  apInit=true;const pg=$('#pg-app');
  pg.innerHTML='<div style="display:flex;gap:18px;flex:1;min-height:0;min-width:0">'+
    '<div class="panel glass bm-main"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2>'+U.bubble('trash','r',34,18)+'應用程式移除</h2><span class="hint">先執行程式自己的解除安裝，完成後自動找殘留；檔案丟資源回收筒，登錄先備份</span></div>'+
    '<div class="ap-tools"><label class="ex-search ap-q">'+U.ic('search','#8a7560',18)+'<input id="ap-q" type="text" placeholder="搜尋程式名稱或發行者"></label>'+
      '<span class="ap-seg" id="ap-type"><button class="btn out on" data-v="all">全部</button><button class="btn out" data-v="win">一般程式</button><button class="btn out" data-v="store">市集 App</button></span>'+
      '<span class="ap-seg" id="ap-sort"><button class="btn out on" data-v="name">名稱</button><button class="btn out" data-v="size">大小</button><button class="btn out" data-v="date">安裝日期</button></span>'+
      '<button class="btn out" id="ap-re">重新整理</button><button class="btn pri" id="ap-up">檢查更新</button></div>'+
    '<div class="ap-upd hidden" id="ap-upd"></div>'+
    '<div class="ap-flow hidden" id="ap-flow"></div>'+
    '<div class="mut ap-sum" id="ap-sum"></div>'+
    '<div class="bm-list" id="ap-list"><div class="ex-empty">讀取已安裝的程式…</div></div></div>'+
    '<div class="an-side"><div class="panel glass"><h2>'+U.bubble('pc','c',30,16)+'這台電腦</h2><div id="ap-cnt"><span class="mut">讀取中…</span></div></div>'+
    '<div class="panel glass"><h2>'+U.bubble('check','g',30,16)+'這次移除</h2><div id="ap-log" class="selinfo" style="font-size:13px"><span class="mut">還沒移除程式</span></div></div>'+
    '<div class="panel glass"><h2>'+U.bubble('search','k',30,16)+'做法</h2><div class="selinfo" style="font-size:13px">1. 執行程式自己的解除安裝程式<br>2. 找殘留：安裝資料夾、AppData、ProgramData、開始功能表與桌面捷徑、登錄、排程工作<br>3. 清除：檔案和資料夾丟資源回收筒，登錄先備份；Program Files 等位置會跳 Windows 權限確認</div></div></div></div>';
  $('#ap-q').oninput=e=>{apQ=e.target.value.trim().toLowerCase();drawApps();};
  const seg=(id,set)=>{$(id).onclick=e=>{const b=e.target.closest('button');if(!b)return;$(id).querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));set(b.dataset.v);drawApps();};};
  seg('#ap-type',v=>apType=v);seg('#ap-sort',v=>apSort=v);
  $('#ap-re').onclick=()=>{if(!apFlow)apLoad();};
  $('#ap-list').onclick=e=>{const b=e.target.closest('[data-a="rm"]');if(!b||apFlow)return;const a=APPS.find(x=>x.id===b.closest('[data-id]').dataset.id);if(a)apRemove(a);};
  $('#ap-flow').onclick=apFlowClick;
  $('#ap-up').onclick=()=>{if(!apUpBusy)apCheckUp();};
  $('#ap-upd').onclick=apUpClick;
  apLoad();
}
async function apLoad(){
  $('#ap-list').innerHTML='<div class="ex-empty">讀取已安裝的程式…</div>';
  try{APPS=await api.app_list();}catch(er){$('#ap-list').innerHTML='<div class="ex-empty">'+U.esc(er.message)+'</div>';return;}
  const w=APPS.filter(a=>a.type==='win').length,st=APPS.length-w;
  $('#ap-cnt').innerHTML='<table class="ct"><tbody>'+[['一般程式',w,'c'],['市集 App',st,'p'],['全部',APPS.length,'k']].map(r=>'<tr><th style="background:var(--'+r[2]+'-t);color:#fff">'+r[0]+'</th><td style="background:var(--'+r[2]+'-l)">'+U.num(r[1])+'</td></tr>').join('')+'</tbody></table>';
  drawApps();
}
function apShown(){let l=APPS.filter(a=>(apType==='all'||a.type===apType)&&(!apQ||(a.name+' '+a.pub).toLowerCase().includes(apQ)));
  if(apSort==='size')l=l.slice().sort((a,b)=>(b.size||0)-(a.size||0));else if(apSort==='date')l=l.slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''));return l;}
function drawApps(){
  const l=apShown();$('#ap-sum').textContent='共 '+U.num(l.length)+' 個'+(apQ||apType!=='all'?'（全部 '+U.num(APPS.length)+' 個）':'');
  $('#ap-list').innerHTML=l.length?l.map(a=>{const k=a.type==='store'?'p':'c';return '<div class="ap-row" data-id="'+U.esc(a.id)+'">'+
    '<span class="ap-ic" data-ic="'+U.esc(a.icon||'')+'">'+(APIC[a.icon]?'<img src="'+APIC[a.icon]+'" alt="">':U.ic(a.type==='store'?'app':'pc','var(--'+k+'-t)',22))+'</span>'+
    '<span class="bm-tx"><span class="ell">'+U.esc(a.name)+'</span><span class="ell mut">'+U.esc([a.pub,a.ver?'版本 '+a.ver:''].filter(Boolean).join('｜')||'　')+'</span></span>'+
    '<span class="ap-sz">'+(a.size?U.size(a.size):'')+'</span><span class="ap-dt">'+U.esc(a.date||'')+'</span>'+
    '<span class="pill" style="background:var(--'+k+'-t);color:#fff">'+(a.type==='store'?'市集 App':'一般程式')+'</span>'+
    '<button class="btn k-r" data-a="rm"'+(apFlow?' disabled':'')+'>移除</button></div>';}).join(''):'<div class="ex-empty">'+(APPS.length?'沒有符合的程式':'找不到已安裝的程式')+'</div>';
  apIcons();
}
let apIcBusy=false;
async function apIcons(){if(apIcBusy)return;apIcBusy=true;
  try{for(;;){const need=[...new Set([...document.querySelectorAll('#ap-list .ap-ic[data-ic]')].map(e=>e.dataset.ic).filter(p=>p&&!(p in APIC)))].slice(0,6);if(!need.length)break;
    await Promise.all(need.map(p=>api.app_icon(p).then(u=>{APIC[p]=u||'';}).catch(()=>{APIC[p]='';})));
    document.querySelectorAll('#ap-list .ap-ic[data-ic]').forEach(e=>{const u=APIC[e.dataset.ic];if(u&&!e.querySelector('img'))e.innerHTML='<img src="'+u+'" alt="">';});}}
  finally{apIcBusy=false;}}
function apLock(){document.querySelectorAll('#ap-list [data-a="rm"]').forEach(b=>b.disabled=!!apFlow);$('#ap-re').disabled=!!apFlow;}
async function apRemove(a){
  const ok=await U.confirmBox('移除「'+a.name+'」？',a.type==='store'?'會直接移除這個市集 App，完成後自動找殘留。':'會先開啟它自己的解除安裝程式，照它的畫面操作完成後，Surge 會自動找殘留。','移除',true);
  if(!ok)return;
  const f=apFlow={a,st:'run',note:''};apLock();drawFlow();
  let fin=false,res=null,err=null;
  api.app_uninstall(a.id).then(r=>{res=r;fin=true;}).catch(e=>{err=e;fin=true;});
  while(apFlow===f&&f.st==='run'){
    await apSleep(2000);
    if(apFlow!==f||f.st!=='run')return;
    if(!fin)continue;
    if(err){f.st='err';f.msg=err.message;drawFlow();return;}
    if(res.cancelled){U.toast('已取消解除安裝');apClose(false);return;}
    if(res.missing){f.note='找不到它的解除安裝程式，直接找殘留';break;}
    let ex=true;try{ex=await api.app_exists(a.id);}catch(e){}
    if(apFlow!==f||f.st!=='run')return;
    if(!ex)break;
    if(!f.wait){f.wait=true;drawFlow();}
  }
  if(apFlow===f&&f.st==='run')apScan(f);
}
async function apScan(f){
  f.st='scan';drawFlow();
  try{const r=await api.app_scan(f.a.id);if(apFlow!==f)return;f.items=r.items;f.pick=new Set(r.items.map((x,i)=>i));f.st='left';if(!r.items.length)apLogAdd(f.a.name,0,0);}
  catch(er){if(apFlow!==f)return;f.st='err';f.msg=er.message;f.scanned=true;}
  drawFlow();
}
function apClose(reload){apFlow=null;$('#ap-flow').classList.add('hidden');$('#ap-flow').innerHTML='';apLock();if(reload)apLoad();}
function apSteps(n){return '<div class="ap-steps">'+['執行解除安裝程式','找殘留','清除殘留'].map((t,i)=>'<span class="ap-st'+(i<n?' ok':i===n?' cur':'')+'"><b>'+(i<n?U.ic('check','#fff',14,3):i+1)+'</b>'+t+'</span>').join('<i></i>')+'</div>';}
function drawFlow(){
  const f=apFlow,box=$('#ap-flow');if(!f){box.classList.add('hidden');return;}box.classList.remove('hidden');
  const head='<div class="ap-fh"><span class="ell">移除「'+U.esc(f.a.name)+'」</span></div>';
  if(f.st==='run'){box.innerHTML=head+apSteps(0)+'<div class="an-prog"><span class="bar"><i></i></span><span>'+(f.a.type==='store'?'移除中…':f.wait?'解除安裝視窗操作完成後，會自動找殘留':'已開啟它的解除安裝程式，照它的畫面操作')+'</span></div>'+
    '<div class="ap-fb">'+(f.a.type==='store'?'':'<button class="btn out" data-f="done">已經解除安裝完了</button>')+'<button class="btn out" data-f="close">取消</button></div>';return;}
  if(f.st==='scan'){box.innerHTML=head+apSteps(1)+'<div class="an-prog"><span class="bar"><i></i></span><span>找殘留中…</span></div>';return;}
  if(f.st==='err'){box.innerHTML=head+'<div class="ap-err">'+U.esc(f.msg||'')+'</div><div class="ap-fb">'+(f.scanned?'':'<button class="btn out" data-f="scan">仍要找殘留</button>')+'<button class="btn out" data-f="close">關閉</button></div>';return;}
  if(f.st==='left'){const it=f.items||[];
    if(!it.length){box.innerHTML=head+apSteps(3)+'<div class="ap-ok">'+(f.note?U.esc(f.note)+'；':'')+'沒有找到殘留，已經乾淨了</div><div class="ap-fb"><button class="btn pri" data-f="fin">完成</button></div>';return;}
    const n=f.pick.size;
    box.innerHTML=head+apSteps(2)+(f.note?'<div class="mut" style="font-size:13px">'+U.esc(f.note)+'</div>':'')+
      '<div class="bm-bar"><span class="mut">找到 '+U.num(it.length)+' 項殘留'+(n?'｜已勾選 '+U.num(n)+' 項':'')+'</span><button class="btn out" data-f="all">'+(n===it.length?'全不選':'全選')+'</button><button class="btn k-r" data-f="clean">清除勾選的殘留</button><button class="btn out" data-f="skip">不清除</button></div>'+
      '<div class="ap-left">'+it.map((x,i)=>{const k=AP_K[x.kind],on=f.pick.has(i);return '<div class="bm-row'+(on?' sel':'')+'" data-i="'+i+'" style="background:var(--'+k+'-l)">'+
        '<span class="bm-ck" style="border-color:var(--'+k+'-t)'+(on?';background:var(--'+k+'-t)':'')+'">'+(on?U.ic('check','#fff',14,3):'')+'</span>'+
        '<span class="pill" style="background:var(--'+k+'-t);color:#fff">'+(x.kind==='dir'&&x.menu?'開始功能表':AP_T[x.kind])+'</span>'+
        '<span class="bm-tx"><span class="ell">'+U.esc(x.kind==='task'?x.name:x.path.split('\\').pop())+'</span><span class="ell mut">'+U.esc(x.kind==='lnk'?'指向 '+(x.target||''):x.kind==='uninst'?'解除安裝後還留在程式清單裡':x.path)+'</span></span>'+
        '<span class="bm-why" style="color:var(--'+k+'-t)">'+(x.kind==='dir'&&!x.menu?U.size(x.size||0)+(x.count?'｜'+U.num(x.count)+' 個檔案':''):'')+(x.admin?'<br>需要系統管理員':'')+'</span></div>';}).join('')+'</div>';
    return;}
  if(f.st==='clean'){box.innerHTML=head+apSteps(2)+'<div class="an-prog"><span class="bar"><i></i></span><span>清除中…（需要系統管理員的項目會跳 Windows 權限確認）</span></div>';return;}
  if(f.st==='done'){const r=f.res||{done:0,failed:[]};
    box.innerHTML=head+apSteps(3)+'<div class="ap-ok">已清除 '+U.num(r.done)+' 項殘留（檔案在資源回收筒'+(r.backup?'，登錄已備份':'')+'）</div>'+
      (r.failed&&r.failed.length?'<div class="ap-err">'+U.num(r.failed.length)+' 項沒清掉：<br>'+r.failed.map(x=>U.esc(x.path)+'：'+U.esc(x.why||'')).join('<br>')+'</div>':'')+
      '<div class="ap-fb"><button class="btn pri" data-f="fin">完成</button></div>';}
}
function apLogAdd(name,n,fail){apLog.push({name,n,fail});$('#ap-log').innerHTML=apLog.map(x=>U.esc(x.name)+'：'+(x.n<0?'沒有清除殘留':x.n?'清除 '+U.num(x.n)+' 項殘留'+(x.fail?'，'+U.num(x.fail)+' 項沒清掉':''):'沒有殘留')).join('<br>');}
async function apFlowClick(e){
  const f=apFlow;if(!f)return;const b=e.target.closest('[data-f]');const row=e.target.closest('[data-i]');
  if(!b&&row&&f.st==='left'){const i=+row.dataset.i;if(f.pick.has(i))f.pick.delete(i);else f.pick.add(i);drawFlow();return;}
  if(!b)return;const a=b.dataset.f;
  if(a==='close'){apClose(true);return;}
  if(a==='done'||a==='scan'){apScan(f);return;}
  if(a==='all'){if(f.pick.size===f.items.length)f.pick.clear();else f.items.forEach((x,i)=>f.pick.add(i));drawFlow();return;}
  if(a==='skip'){apLogAdd(f.a.name,-1,0);apClose(true);return;}
  if(a==='fin'){apClose(true);return;}
  if(a==='clean'){const sel=f.items.filter((x,i)=>f.pick.has(i));if(!sel.length){U.toast('先勾選要清除的殘留');return;}
    if(!await U.confirmBox('清除 '+sel.length+' 項殘留？','檔案和資料夾會丟到資源回收筒，登錄會先備份。'+(sel.some(x=>x.admin)?'有需要系統管理員的項目，會跳 Windows 權限確認。':''),'清除',true))return;
    if(apFlow!==f)return;f.st='clean';drawFlow();
    let r;try{r=await api.app_clean(sel);}catch(er){r={done:0,failed:sel.map(x=>({path:x.path,why:er.message}))};}
    if(apFlow!==f)return;f.res=r;f.st='done';apLogAdd(f.a.name,r.done,(r.failed||[]).length);drawFlow();}
}
// 更新：winget 找有新版的程式；更新時開 winget 的視窗，進度和條款在那裡看
let apUps=null,apUpBusy=false,apUpErr='';
async function apCheckUp(){
  apUpBusy=true;apUpErr='';$('#ap-up').disabled=true;const box=$('#ap-upd');box.classList.remove('hidden');
  box.innerHTML='<div class="an-prog"><span class="bar"><i></i></span><span>檢查哪些程式有新版…</span></div>';
  try{apUps=await api.app_updates();}catch(er){apUps=null;apUpErr=er.message;}
  apUpBusy=false;$('#ap-up').disabled=false;drawUps();
}
function drawUps(run){
  const box=$('#ap-upd');box.classList.remove('hidden');
  if(apUpErr){box.innerHTML='<div class="ap-fh"><span>檢查更新</span></div><div class="ap-err">'+U.esc(apUpErr)+'</div><div class="ap-fb"><button class="btn out" data-u="close">關閉</button></div>';return;}
  const l=apUps||[];
  if(!l.length){box.innerHTML='<div class="ap-fh"><span>檢查更新</span></div><div class="ap-ok">全部都是最新版</div><div class="ap-fb"><button class="btn out" data-u="close">關閉</button></div>';return;}
  box.innerHTML='<div class="bm-bar"><span class="mut">有新版的程式 '+U.num(l.length)+' 個'+(run?'｜'+U.esc(run):'')+'</span><button class="btn pri" data-u="all"'+(run?' disabled':'')+'>全部更新</button><button class="btn out" data-u="close"'+(run?' disabled':'')+'>關閉</button></div>'+
    '<div class="ap-left">'+l.map(x=>'<div class="ap-row ap-urow" data-id="'+U.esc(x.id)+'"><span class="ap-ic">'+U.ic('dl','var(--g-t)',20)+'</span>'+
      '<span class="bm-tx"><span class="ell">'+U.esc(x.name)+'</span><span class="ell mut">'+U.esc(x.id)+'</span></span>'+
      '<span class="ap-ver"><span>'+U.esc(x.ver)+'</span><i>→</i><b>'+U.esc(x.avail)+'</b></span>'+
      (x.st?'<span class="pill" style="background:var(--'+(x.st==='已更新'?'g':x.st==='更新中'?'c':'r')+'-t);color:#fff">'+x.st+'</span>':'')+
      '<button class="btn pri" data-u="one"'+(run||x.st==='已更新'?' disabled':'')+'>更新</button></div>').join('')+'</div>';
}
async function apUpClick(e){
  const b=e.target.closest('[data-u]');if(!b||b.disabled)return;const a=b.dataset.u;
  if(a==='close'){$('#ap-upd').classList.add('hidden');$('#ap-upd').innerHTML='';return;}
  const l=apUps||[];
  const targets=a==='all'?l.filter(x=>x.st!=='已更新'):[l.find(x=>x.id===b.closest('[data-id]').dataset.id)].filter(Boolean);
  if(!targets.length)return;
  if(!await U.confirmBox(a==='all'?'更新全部 '+targets.length+' 個程式？':'更新「'+targets[0].name+'」？','會開一個 winget 視窗下載安裝新版，進度和需要同意的條款都在那個視窗；有的程式會跳 Windows 權限確認。更新前最好先把那個程式關掉。','更新'))return;
  targets.forEach(x=>x.st='更新中');drawUps(a==='all'?'全部更新中，看 winget 視窗':'更新「'+targets[0].name+'」中，看 winget 視窗');
  let r=null,err='';try{r=await api.app_upgrade(a==='all'?'*':targets[0].id);}catch(er){err=er.message;}
  if(err){targets.forEach(x=>x.st='');drawUps();U.toast(err);return;}
  // 重新查一次，用結果判斷哪些真的更新好了
  let now=null;try{now=await api.app_updates();}catch(er){}
  const still=new Set((now||[]).map(x=>x.id));
  targets.forEach(x=>{x.st=now?(still.has(x.id)?'沒更新':'已更新'):(r&&r.ok?'已更新':'沒更新');});
  drawUps();const ok=targets.filter(x=>x.st==='已更新').length;
  U.toast(ok===targets.length?'更新好了':'更新好 '+ok+' 個，'+(targets.length-ok)+' 個沒更新（可能取消了或程式還開著）');
  apLoad();
}
// ---------- 防護：問題檔案、駭客檔案的偵測、阻擋、清除 ----------
var guInit=false,GU={items:[],ports:[],sel:new Set(),busy:false,done:false};
const guLv=l=>l==='bad'?'<span class="pill" style="background:var(--r-t);color:#fff">危險</span>':'<span class="pill" style="background:var(--o-t);color:#fff">可疑</span>';
const guKind={file:'檔案',dir:'資料夾',task:'排程',run:'開機啟動',svc:'服務',wmi:'WMI 常駐',proc:'執行中程式',port:'通訊埠',fw:'防火牆',reg:'遠端功能',svcoff:'服務（已停用）'};
const guDate=t=>{if(!t)return '';const d=new Date(t);return (d.getMonth()+1)+'/'+d.getDate()+' '+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');};
function initGuard(){guInit=true;const pg=$('#pg-guard');
  pg.innerHTML='<div style="display:flex;gap:18px;flex:1;min-height:0;min-width:0">'+
    '<div class="panel glass bm-main"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2>'+U.bubble('shield','r',34,18)+'問題檔案防護</h2>'+
      '<span class="hint">深度檢查排程、開機啟動、服務、WMI 常駐、執行中程式、遠端控制、對外連線、開放的通訊埠，以及下載、桌面、文件、暫存、ProgramData、AppData 裡的檔案</span></div>'+
      '<div class="gu-live" id="gu-live"></div>'+
      '<div class="ap-tools"><button class="btn pri" id="gu-scan">立即深度檢查</button><button class="btn k-r" id="gu-bad" disabled>清除全部危險項目</button>'+
        '<button class="btn k-o" id="gu-port" disabled>關閉通訊埠與遠端功能</button><button class="btn out" id="gu-q" disabled>隔離選取</button><button class="btn out" id="gu-d" disabled>刪除選取</button><span class="mut ap-sum" id="gu-sum"></span></div>'+
      '<div class="bm-list" id="gu-list"><div class="ex-empty">按「立即深度檢查」開始檢查這台電腦</div></div></div>'+
    '<div class="an-side"><div class="panel glass" style="flex:1;min-height:0"><h2>'+U.bubble('trash','o',30,16)+'隔離區</h2><span class="hint">隔離的檔案改名放在 Surge 自己的資料夾，不會被執行；確定沒問題可以還原</span><div class="ap-left" id="gu-qlist"></div></div>'+
      '<div class="panel glass" style="flex:1;min-height:0"><h2>'+U.bubble('check','g',30,16)+'自動阻擋紀錄</h2><div class="ap-left" id="gu-log"></div></div></div></div>';
  $('#gu-scan').onclick=guScan;
  $('#gu-bad').onclick=()=>guAct(GU.items.filter(x=>x.level==='bad').map(x=>x.id),'quarantine');
  $('#gu-q').onclick=()=>guAct([...GU.sel],'quarantine');
  $('#gu-port').onclick=async()=>{const l=GU.items.filter(x=>x.kind==='port'||x.kind==='fw'||x.kind==='reg');if(await U.confirmBox('關閉 '+l.length+' 個通訊埠與遠端功能','用 Windows 防火牆擋住外面連進來、關掉遠端桌面／遠端協助／遠端管理，偷開通訊埠的程式會一起隔離；Surge 自己投影、私密、更新用的連線不受影響。關閉的項目都在隔離區，可以還原。會跳出 Windows 權限確認。','關閉'))guAct(l.map(x=>x.id),'quarantine');};
  $('#gu-d').onclick=async()=>{if(await U.confirmBox('永久刪除 '+GU.sel.size+' 項','刪除後無法還原；不確定的話建議用「隔離」。','永久刪除',true))guAct([...GU.sel],'delete');};
  $('#gu-list').addEventListener('click',async e=>{const r=e.target.closest('.gu-row');if(!r)return;const id=r.dataset.id;const a=e.target.closest('[data-a]');
    if(a&&a.dataset.a==='q')return guAct([id],'quarantine');
    if(a&&a.dataset.a==='d'){if(await U.confirmBox('永久刪除','刪除後無法還原。','永久刪除',true))guAct([id],'delete');return;}
    if(a&&a.dataset.a==='loc'){const it=GU.items.find(x=>x.id===id);if(it)api.fs_reveal(it.exe||it.path).catch(()=>{});return;}
    if(GU.sel.has(id))GU.sel.delete(id);else GU.sel.add(id);guDraw();});
  $('#gu-qlist').addEventListener('click',async e=>{const a=e.target.closest('[data-a]');if(!a)return;const id=a.closest('[data-qid]').dataset.qid;
    try{if(a.dataset.a==='r'){if(!await U.confirmBox('還原這個項目','還原後會放回原本位置，可能再次執行。確定它沒有問題才還原。','還原'))return;await api.guard_restore(id);U.toast('已還原');}
      else{if(!await U.confirmBox('永久刪除','從隔離區刪除後無法還原。','永久刪除',true))return;await api.guard_purge(id);}}catch(er){U.toast(er.message);}guSide();});
  guLive();guSide();
}
async function guLive(){let s={on:false,dirs:[]};try{s=await api.guard_status();}catch(e){}
  $('#gu-live').innerHTML=s.on?U.ic('shield','var(--g-t)',18)+'<span>即時阻擋開啟中：Surge 開著時監看「'+s.dirs.map(d=>U.esc(d.split(/[\\/]/).pop())).join('、')+'」與木馬藏匿點，釣魚壓縮檔、偽裝檔、木馬檔一出現就自動隔離</span>':'<span class="mut">即時阻擋沒有啟動</span>';}
async function guSide(){
  let q=[],lg=[];try{q=await api.guard_quarantine();}catch(e){}try{lg=await api.guard_log();}catch(e){}
  $('#gu-qlist').innerHTML=q.length?q.map(x=>'<div class="gu-q" data-qid="'+U.esc(x.id)+'"><span class="bm-tx"><span class="ell">'+U.esc(x.name)+'</span><span class="ell mut">'+U.esc(guDate(x.time)+'｜'+x.orig)+'</span></span>'+(x.noRestore?'':'<button class="btn out" data-a="r">還原</button>')+'<button class="btn k-r" data-a="p">刪除</button></div>').join(''):'<div class="ex-empty">隔離區是空的</div>';
  $('#gu-log').innerHTML=lg.length?lg.slice(0,100).map(x=>'<div class="gu-q"><span class="bm-tx"><span class="ell">'+U.esc(x.name)+'</span><span class="ell mut">'+U.esc(guDate(x.time)+'｜'+(x.ok?'已自動隔離':'需要到這裡按清除')+'｜'+x.why)+'</span></span></div>').join(''):'<div class="ex-empty">還沒有自動阻擋過檔案</div>';
}
async function guScan(){if(GU.busy)return;GU.busy=true;GU.sel.clear();$('#gu-scan').disabled=true;
  $('#gu-list').innerHTML='<div class="o-load"><span class="spin"></span>深度檢查中…排程、開機啟動、服務、程序、連線與檔案都會看，約需一到數分鐘</div>';$('#gu-sum').textContent='';
  try{GU.items=await api.guard_scan();GU.ports=await api.guard_ports().catch(()=>[]);GU.done=true;}catch(er){$('#gu-list').innerHTML='<div class="ex-empty">'+U.esc(er.message)+'</div>';GU.items=[];}
  GU.busy=false;$('#gu-scan').disabled=false;guDraw();}
function guDraw(){const l=GU.items.slice().sort((a,b)=>(a.level===b.level?0:a.level==='bad'?-1:1));
  const nb=l.filter(x=>x.level==='bad').length;
  $('#gu-sum').textContent=GU.done?(l.length?'危險 '+nb+' 項、可疑 '+(l.length-nb)+' 項':''):'';
  $('#gu-bad').disabled=!nb||GU.busy;$('#gu-port').disabled=!l.some(x=>x.kind==='port'||x.kind==='fw'||x.kind==='reg')||GU.busy;$('#gu-q').disabled=$('#gu-d').disabled=!GU.sel.size||GU.busy;
  if(!GU.done)return;
  $('#gu-list').innerHTML=(l.length?l.map(x=>'<div class="gu-row bm-row'+(GU.sel.has(x.id)?' sel':'')+'" data-id="'+U.esc(x.id)+'"><span class="bm-ck" style="border-color:var(--teal);'+(GU.sel.has(x.id)?'background:var(--teal)':'')+'">'+(GU.sel.has(x.id)?U.ic('check','#fff',14,3):'')+'</span>'+guLv(x.level)+
    '<span class="bm-tx"><span class="ell">'+U.esc(x.name)+'</span><span class="ell mut">'+U.esc((guKind[x.kind]||'')+'｜'+(x.kind==='port'?String(x.path||'').replace(/^(System|系統)(?=｜|$)/,'Windows 系統'):(x.exe&&x.exe!==x.path?x.exe:x.path)))+'</span><span class="gu-why">'+U.esc(x.why)+'</span></span>'+
    '<span class="ap-dt">'+U.esc(guDate(x.date))+'</span><span class="bm-acts">'+(x.kind==='file'||x.kind==='dir'||x.kind==='proc'?'<button class="btn out" data-a="loc">位置</button>':'')+(x.kind==='port'||x.kind==='fw'||x.kind==='reg'?'<button class="btn k-o" data-a="q">關閉</button>':'<button class="btn out" data-a="q">隔離</button><button class="btn k-r" data-a="d">刪除</button>')+'</span></div>').join('')
    :'<div class="ex-empty">'+U.ic('shield','var(--g-t)',40)+'<br>沒有發現問題檔案、駭客程式或被偷開的通訊埠</div>')+guPorts();}
function guSys(n){return !n||/^(System|系統)$/i.test(n)?'Windows 系統':n;}
function guPorts(){const P=GU.ports||[];if(!P.length)return '';const st={ok:['正常','g'],high:['高風險','o'],bad:['被偷開','r'],check:['檢查中','k'],blocked:['已封鎖','g']};
  return '<div class="gu-ports"><div class="gu-ph">開放中的通訊埠（'+P.length+' 個）</div><table class="ct"><thead><tr><th>通訊埠</th><th>位址</th><th>程式</th><th>狀態</th></tr></thead><tbody>'+
    P.map(r=>{const k=st[r.state]||st.ok;return '<tr><td>'+r.port+'</td><td>'+U.esc(r.addr)+'</td><td class="gu-prog">'+U.esc(guSys(r.prog))+(r.path?'<br><span class="mut">'+U.esc(r.path)+'</span>':'')+'</td><td><span class="pill" style="background:var(--'+k[1]+'-t);color:#fff">'+k[0]+'</span></td></tr>';}).join('')+'</tbody></table></div>';}
async function guAct(ids,mode){if(!ids.length)return;GU.busy=true;guDraw();const d=U.busy(mode==='delete'?'刪除中…':'隔離中…（需要系統管理員的項目會跳出 Windows 權限確認）');
  try{const r=await api.guard_act(ids,mode);GU.items=GU.items.filter(x=>!r.done.includes(x.id));r.done.forEach(i=>GU.sel.delete(i));
    U.toast((mode==='delete'?'已刪除 ':'已隔離 ')+r.done.length+' 項'+(r.fail.length?'，'+r.fail.length+' 項沒成功：'+r.fail[0].msg:''));}catch(er){U.toast(er.message);}finally{d();}
  GU.busy=false;guDraw();guSide();}
// 即時阻擋：自動隔離後通知
api.on('guard:blocked',d=>{U.toast((d.ok?'已自動阻擋並隔離：':'發現病毒檔，請到「防護」清除：')+d.name);if(guInit)guSide();});

})();
