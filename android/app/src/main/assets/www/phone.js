/* Surge 手機端畫面 */
(function(){
const U=window.SUI, X=window.SExplorer;
const N=window.SurgeNative;
const ROOT='/storage/emulated/0';
const SHOT_DIR=ROOT+'/Pictures/Surge快速記錄';
const $=s=>document.querySelector(s);
const enc=encodeURIComponent;
U.setBase(1000); // 和手機設定顯示的容量一致

// ---------- 手機功能橋接 ----------
let seq=0; const cbs={};
window.__surgeCb=(id,ok,d)=>{const c=cbs[id];if(!c)return;delete cbs[id];ok?c.res(d):c.rej(new Error(d==null?'失敗':String(d)));};
const evh={}; window.__surgeEvent=(ev,d)=>{(evh[ev]||[]).slice().forEach(f=>f(d));};
function on(ev,f){(evh[ev]=evh[ev]||[]).push(f);return ()=>{evh[ev]=evh[ev].filter(x=>x!==f);};}
function call(m,a){return new Promise((res,rej)=>{const id='c'+(++seq);cbs[id]={res,rej};N.call(id,m,JSON.stringify(a||{}));});}
const isCancel=e=>e&&e.message==='cancel';
const GD=window.GD;
GD.init({status:()=>call('gdStatus'),login:()=>call('gdLogin'),logout:()=>call('gdLogout'),req:(m,u,b)=>call('gdReq',{method:m,url:u,body:b}),openLink:u=>call('gdOpen',{url:u}).catch(er=>U.toast(er.message))});
// 傳輸進度：顯示在處理中的提示上
// 傳輸進度：百分比、傳輸速度、預計剩餘時間（total：整批大小，不知道就 0）
function xferRun(label,total){const done=U.busy(label+'…');const tr=U.xtrack(total||0);let lt=0;
  const off=on('xfer',d=>{const r=tr(d);const now=Date.now();if(now-lt<250&&r.pct<100)return;lt=now;const b=document.querySelector('.busy .bm');
    if(b&&(d.total||d.overall))b.textContent=label+(d.name?'｜'+d.name:'')+' '+Math.round(r.pct)+'%\n'+r.speedTxt+(r.eta?'｜'+(r.etaThis?'這個檔案':'')+r.eta:'');});
  return ()=>{off();done();};}
const sumSize=sel=>sel.every(e=>!e.dir&&e.size>0)?sel.reduce((a,e)=>a+e.size,0):0;
/** 上傳到使用者自己的 Google 雲端硬碟（自己選資料夾） */
async function cloudUpload(sel){
  if(!sel.length||!await GD.ensure())return false;
  const dest=await GD.pickFolder('上傳到 Google 雲端硬碟');if(dest==null)return false;
  const stop=xferRun('上傳中',sumSize(sel));let n=0;
  try{for(const e of sel){await call('gdUpload',{path:e.path,parent:GD.idOf(dest)});n++;}stop();U.toast('已上傳 '+n+' 個項目到雲端硬碟');}
  catch(er){stop();U.toast((n?'已上傳 '+n+' 個，':'')+er.message);}
  return n>0;
}

// ---------- 畫面切換 ----------
const main=$('#main'); let stack=[]; let tab='opt';
function setHead(t,s){$('#title').textContent=t;const sb=$('#sub');sb.textContent=s||'';sb.classList.toggle('hidden',!s);}
function push(scr){if(stack.length){const top=stack[stack.length-1];top.el.classList.add('hidden');if(top.pause)top.pause();}
  const el=document.createElement('div');el.style.cssText='flex:1;min-height:0;display:flex;flex-direction:column';main.appendChild(el);
  scr.el=el; stack.push(scr); setHead(scr.title,scr.sub); scr.mount(el,scr);}
function pop(){if(stack.length<2)return false;const s=stack.pop();if(s.destroy)s.destroy();s.el.remove();const t=stack[stack.length-1];t.el.classList.remove('hidden');setHead(t.title,t.sub);if(t.resume)t.resume();return true;}
function setSub(scr,s){scr.sub=s;if(stack[stack.length-1]===scr)setHead(scr.title,s);}
function switchTab(t){tab=t;while(stack.length){const s=stack.pop();if(s.destroy)s.destroy();s.el.remove();}
  document.querySelectorAll('#nav button').forEach(b=>b.classList.toggle('on',b.dataset.tab===t));
  push(t==='opt'?optScreen():t==='files'?filesScreen():pvScreen());
  $('#pv-gear').classList.toggle('hidden',t!=='pv');}
document.querySelectorAll('#nav button').forEach(b=>{b.querySelector('.ni').innerHTML=U.ic(b.dataset.tab==='opt'?'bolt':b.dataset.tab==='pv'?'wifi':'fold','currentColor',20);b.addEventListener('click',()=>switchTab(b.dataset.tab));});
window.surgeBack=function(){if(U.closeTop())return true;const top=stack[stack.length-1];if(top&&top.back&&top.back())return true;if(pop())return true;if(pickMode)return false;if(tab!=='opt'){switchTab('opt');return true;}return false;};
on('resume',()=>{const top=stack[stack.length-1];if(top&&top.resume)top.resume();});

function ring(pct,k,val,unit){const r=38,c=2*Math.PI*r,off=c*(1-Math.max(0,Math.min(1,pct)));
  return '<svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="'+r+'" fill="none" stroke="var(--'+k+'-p)" stroke-width="10"/><circle cx="48" cy="48" r="'+r+'" fill="none" stroke="var(--'+k+'-t)" stroke-width="10" stroke-linecap="round" stroke-dasharray="'+c.toFixed(1)+'" stroke-dashoffset="'+off.toFixed(1)+'" transform="rotate(-90 48 48)"/></svg><span style="color:var(--'+k+'-t)"><b>'+val+'</b>'+(unit?'<small>'+unit+'</small>':'')+'</span>';}
function splitSize(b){const s=U.size(b);const i=s.lastIndexOf(' ');return [s.slice(0,i),s.slice(i+1)];}

// ---------- 權限 ----------
let perm={allFiles:false,usage:false};
async function refreshPerm(){try{perm=await call('perm');}catch(e){}return perm;}
function permCard(el,onGrant){
  el.innerHTML='<div class="page"><div class="perm glass">'+U.bubble('fold','y',64,34)+'<h3 style="margin:0;font-size:18px">需要開啟「所有檔案存取權」</h3><p>Surge 要讀取、整理手機裡的檔案（顯示容量、各類檔案、刪除、搬移、改名），需要這個權限。按下後在設定裡打開 Surge 的開關，再按手機返回鍵回來。</p><button class="btn pri" style="width:100%" data-a="go">前往開啟</button></div></div>';
  el.querySelector('[data-a="go"]').onclick=()=>call('reqAllFiles');
  return async()=>{await refreshPerm();if(perm.allFiles)onGrant();};
}

// ---------- 來源：手機檔案 ----------
function phoneSource(root,rootLabel,extra){
  root=root||ROOT;
  const s={
    root, sep:'/',
    list:p=>call('list',{path:p}),
    search:(p,q)=>call('search',{path:p,q}),
    parent:p=>p===root?null:X.parentOf(p,root,'/'),
    crumbs:p=>X.crumbsOf(p,root,rootLabel||'內部儲存','/'),
    thumb:e=>(e.type==='image'||e.type==='video')?'/thumb?path='+enc(e.path)+'&t='+(e.mtime||0):null,
    can:{mkdir:true,copy:true,move:true,rename:true,delete:true},
    mkdir:(d,n)=>call('mkdir',{dir:d,name:n}),
    rename:(p,n)=>call('rename',{path:p,name:n}),
    delete:ps=>call('delete',{paths:ps}),
    copy:(ps,d)=>{const stop=xferRun('複製中');return call('copy',{paths:ps,dest:d}).finally(stop);},
    move:(ps,d)=>{const stop=xferRun('搬移中');return call('move',{paths:ps,dest:d}).finally(stop);},
    open:(e,x)=>openLocal(e,x),
    actions:[]
  };
  if(root!==ROOT){s.destSource=phoneSource(ROOT);}
  if(pickMode){s.actions=[{label:'選取',pri:true,need:'file',run:sel=>call('pickResult',{paths:sel.map(e=>e.path)})}];s.can={};s.picking=true;}
  else s.actions=[{label:'上傳雲端',k:'o',need:'sel',run:sel=>cloudUpload(sel)}];
  return Object.assign(s,extra||{});
}
// 分類（圖片、影片…）：先依資料夾分組，可點進去或看全部
function catSource(cat,label,keep){
  let data=null;
  const load=async()=>{if(!data){data=await call('category',{cat});if(keep)data=data.filter(keep);}return data;};
  const base=phoneSource(ROOT);
  const inv=fn=>async(...a)=>{const r=await fn(...a);data=null;return r;};
  const dirOf=p=>p.slice(0,p.lastIndexOf('/'));
  const nameOf=p=>p.slice(p.lastIndexOf('/')+1)||p;
  const s=Object.assign({},base,{
    root:'',
    list:async p=>{const all=await load();
      if(p==='*')return all;
      if(p!=='')return all.filter(e=>dirOf(e.path)===p);
      const g={};all.forEach(e=>{const d=dirOf(e.path);const x=g[d]||(g[d]={name:nameOf(d),path:d,dir:true,count:0,size:0,mtime:0,type:'folder',loc:d.replace(ROOT,'內部儲存')});x.count++;x.size+=e.size;if(e.mtime>x.mtime)x.mtime=e.mtime;});
      const albums=Object.values(g);
      return [{name:'全部'+label,path:'*',dir:true,count:all.length,size:all.reduce((a,e)=>a+e.size,0),mtime:albums.reduce((a,e)=>Math.max(a,e.mtime),0),type:'folder'}].concat(albums);},
    search:async(p,q)=>{const all=await load();q=q.toLowerCase();return all.filter(e=>e.name.toLowerCase().includes(q)&&(p===''||p==='*'||dirOf(e.path)===p));},
    parent:p=>p===''?null:'',
    crumbs:p=>{const c=[{label:label,path:''}];if(p==='*')c.push({label:'全部',path:'*'});else if(p)c.push({label:nameOf(p),path:p});return c;},
    can:{mkdir:p=>p!==''&&p!=='*',copy:true,move:true,rename:true,delete:true},
    destSource:base, destStart:p=>(p&&p!=='*')?p:ROOT,
    mkdir:inv(base.mkdir),rename:inv(base.rename),delete:inv(base.delete),copy:inv(base.copy),move:inv(base.move)
  });
  if(pickMode)s.can={};
  return s;
}
// 固定清單（大型檔案、重複檔案、暫存清單）
function listSource(label,getList,opts){
  let data=null; opts=opts||{};
  const base=phoneSource(ROOT);
  const inv=fn=>async(...a)=>{const r=await fn(...a);data=null;return r;};
  return Object.assign({},base,{
    root:'',
    list:async()=>{if(!data)data=await getList();return data;},
    search:null,
    parent:()=>null, crumbs:()=>[{label,path:''}],
    can:Object.assign({mkdir:false,copy:true,move:true,rename:true,delete:true},opts.can||{}),
    destSource:base, destStart:()=>ROOT,
    rename:inv(base.rename),delete:inv(base.delete),copy:base.copy,move:inv(base.move),
    open:e=>{if(e.folder){openExplorer(e.name,'',phoneSource(e.path,e.name));return;}base.open(e);}
  });
}

function explorerScreen(title,sub,src,opt){
  opt=opt||{};
  let ex;
  return {title,sub,
    mount:(el,scr)=>{el.innerHTML='<div class="page fixed"></div>';ex=new X.Explorer(el.firstChild,Object.assign({source:src,prefsKey:opt.prefsKey||'phone',defaultView:opt.view||'list',multi:opt.multi,pick:pickMode},opt));scr.ex=ex;if(opt.after)opt.after(ex);},
    back:()=>ex&&ex.back(),
    resume:()=>{if(ex&&opt.reloadOnResume)ex.refresh();},
    destroy:()=>ex&&ex.destroy()};
}
// ---------- 手機的圖片、影片直接在 Surge 裡看（其他檔案照舊交給手機的 App） ----------
const isMedia=e=>e&&!e.dir&&(e.type==='image'||e.type==='video'||/\.(jpe?g|png|gif|webp|bmp|heic|heif|mp4|webm|mkv|mov|3gp|m4v)$/i.test(e.name||e.path||''));
const isVideo=e=>e.type==='video'||/\.(mp4|webm|mkv|mov|3gp|m4v)$/i.test(e.name||e.path||'');
function openLocal(e,x){
  if(!isMedia(e)){call('open',{path:e.path}).catch(er=>U.toast(er.message));return;}
  let list=((x&&x.shown)||[e]).filter(isMedia); let i=list.findIndex(o=>o.path===e.path); if(i<0){list=[e];i=0;}
  const v=U.el('<div class="viewer" role="dialog"><div class="v-top"><span class="v-name ell"></span><button class="btn out" data-a="ext">其他 App</button><button class="v-x" data-a="close" aria-label="關閉">'+U.ic('x','#5e4a3e',22)+'</button></div><div class="v-stage"></div><div class="v-foot"><button class="v-nav" data-a="prev" aria-label="上一個">‹</button><span class="v-count"></span><button class="v-nav" data-a="next" aria-label="下一個">›</button></div></div>');
  const stage=v.querySelector('.v-stage'); let zoom=false;
  const show=()=>{const it=list[i];zoom=false;v.classList.remove('zoom');
    v.querySelector('.v-name').textContent=it.name||'';v.querySelector('.v-count').textContent=(i+1)+' / '+list.length;
    v.querySelector('[data-a="prev"]').disabled=i<=0;v.querySelector('[data-a="next"]').disabled=i>=list.length-1;
    const src='/file?path='+enc(it.path)+'&t='+(it.mtime||0);
    stage.innerHTML=isVideo(it)?'<video src="'+src+'" controls autoplay playsinline></video>':'<img src="'+src+'" alt="">';
    stage.scrollTop=0;stage.scrollLeft=0;};
  const go=d=>{if(i+d<0||i+d>=list.length)return;i+=d;show();};
  const close=U.layer(v,()=>{const vd=stage.querySelector('video');if(vd){vd.pause();vd.removeAttribute('src');vd.load();}});
  v.addEventListener('click',ev=>{const b=ev.target.closest('[data-a]');if(!b)return;const a=b.dataset.a;
    if(a==='close')close();else if(a==='prev')go(-1);else if(a==='next')go(1);else if(a==='ext')call('open',{path:list[i].path}).catch(er=>U.toast(er.message));});
  // 左右滑換上一張、下一張；圖片點兩下放大／縮回
  let sx=null,sy=0;
  stage.addEventListener('touchstart',ev=>{if(zoom||ev.touches.length!==1||ev.target.tagName==='VIDEO'){sx=null;return;}sx=ev.touches[0].clientX;sy=ev.touches[0].clientY;},{passive:true});
  stage.addEventListener('touchend',ev=>{if(sx===null)return;const t=ev.changedTouches[0],dx=t.clientX-sx,dy=t.clientY-sy;sx=null;if(Math.abs(dx)>60&&Math.abs(dx)>Math.abs(dy)*1.5)go(dx<0?1:-1);});
  let lastTap=0;
  stage.addEventListener('click',ev=>{if(ev.target.tagName!=='IMG')return;const now=Date.now();if(now-lastTap<320){zoom=!zoom;v.classList.toggle('zoom',zoom);lastTap=0;}else lastTap=now;});
  show();
}
function openExplorer(title,sub,src,opt){push(explorerScreen(title,sub,src,opt));}

// ---------- 優化 ----------
function optScreen(){
  let el, scr, scan=null, big=null, dup=null, timer;
  const s={title:'Surge',sub:'優化',
    mount:(e,sc)=>{el=e;scr=sc;start();},
    resume:()=>{refreshMem();if(!perm.allFiles)start();},
    destroy:()=>clearInterval(timer)};
  async function start(){
    await refreshPerm();
    if(!perm.allFiles){s.resume=permCard(el,()=>{s.resume=()=>refreshMem();start();});return;}
    s.resume=()=>{refreshMem();loadScan();loadBig();};
    draw(); refreshMem(); loadScan(); loadBig();
    clearInterval(timer); timer=setInterval(refreshMem,5000);
  }
  function draw(){
    el.innerHTML='<div class="page">'+
     '<div class="rings glass"><div class="ring" id="o-mem"></div><span class="vsep"></span><div class="ring" id="o-cache"></div></div>'+
     '<div class="bigbtns"><button class="bigbtn a" data-a="boost"><span class="bi">'+U.ic('bolt','#0f6f5f',20)+'</span>一鍵加速</button><button class="bigbtn b" data-a="clean"><span class="bi">'+U.ic('trash','#b45a12',20)+'</span>清除暫存</button></div>'+
     '<div class="card glass"><div class="ttl"><span>清除暫存項目</span><span class="pill k-g">保留登入帳號</span></div><div class="tiles2" id="o-tiles"></div>'+
     '<span class="note">只清暫存檔，不動帳號登入資料與 App 設定。全部 App 暫存需連上電腦時清除。</span><div id="o-usage"></div></div>'+
     '<button class="lrow glass" style="background:var(--r-l)" data-a="guard">'+U.bubble('shield','r',34,18)+'<span class="t1" id="o-gu1">問題檔案防護</span><span id="o-gu2" style="font-size:14px;color:var(--r-t)"></span></button>'+
     '<div class="card glass"><span style="font-size:16px">大型與重複檔案</span>'+
       '<button class="lrow" style="background:var(--p-l)" data-a="big">'+U.bubble('big','p',34,18)+'<span class="t1" id="o-big1">大型檔案｜超過 500 MB｜計算中…</span><span id="o-big2" style="font-size:14px;color:var(--p-t)"></span></button>'+
       '<button class="lrow" style="background:var(--c-l)" data-a="dup">'+U.bubble('dup','c',34,18)+'<span class="t1" id="o-dup1">重複檔案｜內容相同｜計算中…</span><span id="o-dup2" style="font-size:14px;color:var(--c-t)"></span></button>'+
       '<div class="grid3b"><button class="btn k-r" data-a="del" style="height:42px;font-size:15px">刪除</button><button class="btn k-y" data-a="edit" style="height:42px;font-size:15px">修改</button><button class="btn k-g" data-a="add" style="height:42px;font-size:15px">新增</button></div></div>'+
    '</div>';
    drawTiles();
    el.querySelector('.page').addEventListener('click',onClick);
  }
  function drawTiles(){
    const t=el.querySelector('#o-tiles'); if(!t)return;
    const v=k=>scan?(k==='empty'?U.num(scan.empty)+' 個':(k==='appCache'&&scan.appCache<0?'需開權限':U.size(scan[k]))):'計算中…';
    const items=[['appCache','App 暫存','o','broom'],['thumbs','縮圖快取','p','thumb'],['residual','移除 App 後殘留檔','c','left'],['empty','空資料夾','k','empty']];
    t.innerHTML=items.map(x=>'<button class="ctile" style="background:var(--'+x[2]+'-l)" data-t="'+x[0]+'">'+U.bubble(x[3],x[2],38,20)+'<span class="tx"><span>'+x[1]+'</span><span style="color:var(--'+x[2]+'-t)">'+v(x[0])+'</span></span></button>').join('');
    const cr=el.querySelector('#o-cache');
    if(scan){const tot=scan.thumbs+scan.residual+scan.own+Math.max(0,scan.appCache);const [a,b]=splitSize(tot);cr.innerHTML='<div class="rv">'+ring(tot>0?1:0,'o',a,b)+'</div><span class="lab">可清除暫存</span><span class="sub2">'+(scan.appCache>=0?'共 '+U.num(scan.appCount)+' 個 App':'App 暫存未計入')+'</span>';}
    else cr.innerHTML='<div class="rv">'+ring(0,'o','…','')+'</div><span class="lab">可清除暫存</span><span class="sub2">計算中</span>';
    const ub=el.querySelector('#o-usage');
    ub.innerHTML=(scan&&!scan.usage)?'<div class="banner">'+U.ic('broom','#8f5f10',18)+'<span style="flex:1">要計算各 App 暫存與大小，需開啟「使用情形存取權」</span><button class="btn pri" data-a="usage">開啟</button></div>':'';
  }
  async function refreshMem(){try{const m=await call('memory');const used=m.total-m.avail;const pct=used/m.total;const x=el.querySelector('#o-mem');if(x)x.innerHTML='<div class="rv">'+ring(pct,'g',Math.round(pct*100)+'%','')+'</div><span class="lab">記憶體使用</span><span class="sub2">'+U.size(used)+'／'+U.size(m.total)+'</span>';}catch(e){}}
  async function loadScan(){try{scan=await call('cacheScan');}catch(e){scan=null;}drawTiles();}
  async function loadBig(){
    try{big=await call('bigFiles');const tot=big.reduce((a,e)=>a+e.size,0);const a=el.querySelector('#o-big1');if(a){a.textContent='大型檔案｜超過 500 MB｜'+U.num(big.length)+' 個';el.querySelector('#o-big2').textContent=U.size(tot);}}catch(e){}
    try{dup=await call('dupFiles');let n=0,w=0;dup.forEach(g=>{n++;w+=g[0].size*(g.length-1);});const a=el.querySelector('#o-dup1');if(a){a.textContent='重複檔案｜內容相同｜'+U.num(n)+' 組';el.querySelector('#o-dup2').textContent=U.size(w);}}catch(e){}
  }
  function dupList(){const out=[];(dup||[]).forEach((g,i)=>{const t=g[0].name+'｜'+g.length+' 個相同｜每個 '+U.size(g[0].size)+'｜留一個可省 '+U.size(g[0].size*(g.length-1));g.forEach(e=>{e.grp=i;e.grpTitle=t;e.note='';e.loc=e.path.slice(0,e.path.lastIndexOf('/')).replace(ROOT,'內部儲存');out.push(e);});});return out;}
  async function onClick(e){
    const t=e.target.closest('[data-t]'); if(t){openTile(t.dataset.t);return;}
    const a=e.target.closest('[data-a]'); if(!a)return;
    const k=a.dataset.a;
    if(k==='boost'){const done=U.busy('加速中…');try{const r=await call('boost');done();U.toast('已結束 '+U.num(r.apps)+' 個 App 的背景程式'+(r.freed>0?'，釋放 '+U.size(r.freed):''));refreshMem();}catch(er){done();U.toast(er.message);}}
    else if(k==='clean'){
      if(!scan){U.toast('還在計算暫存');return;}
      const tot=scan.thumbs+scan.residual+scan.own;
      const msg='縮圖快取 '+U.size(scan.thumbs)+'、移除 App 後殘留檔 '+U.size(scan.residual)+'（'+scan.residualCount+' 個資料夾）、空資料夾 '+U.num(scan.empty)+' 個、Surge 自己的暫存 '+U.size(scan.own)+'。帳號登入資料與 App 設定不會動。';
      if(!await U.confirmBox('清除暫存 '+U.size(tot)+'？',msg,'清除'))return;
      const done=U.busy('清除中…');try{const r=await call('cacheClean');done();U.toast('已清除 '+U.size(r.freed)+(r.empty?'，刪除 '+r.empty+' 個空資料夾':''));loadScan();}catch(er){done();U.toast(er.message);}
    }
    else if(k==='guard')push(guardScreen());
    else if(k==='usage')call('reqUsage');
    else if(k==='big'){if(!big){U.toast('還在計算');return;}openExplorer('大型檔案',U.num(big.length)+' 個',listSource('大型檔案',async()=>{big=await call('bigFiles');return big.map(e=>Object.assign(e,{loc:e.path.slice(0,e.path.lastIndexOf('/')).replace(ROOT,'內部儲存')}));}),{view:'content',prefsKey:'big',after:x=>{x.pref.sort='size';x.pref.dir=-1;x.svLabels();x.render();}});}
    else if(k==='dup'){if(!dup){U.toast('還在計算');return;}openExplorer('重複檔案',U.num(dup.length)+' 組',listSource('重複檔案',async()=>{dup=await call('dupFiles');return dupList();}),{view:'content',prefsKey:'dup',after:x=>{x.pref.sort='size';x.pref.dir=-1;x.svLabels();x.render();}});}
    else if(k==='del')openExplorer('刪除檔案','內部儲存',phoneSource(ROOT),{multi:true});
    else if(k==='edit')openExplorer('修改檔案','內部儲存',phoneSource(ROOT));
    else if(k==='add')openExplorer('新增','內部儲存',phoneSource(ROOT),{after:x=>setTimeout(()=>x.actMkdir(),300)});
  }
  function openTile(t){
    if(t==='appCache'){push(appsScreen('cache'));return;}
    const lab={thumbs:'縮圖快取',residual:'移除 App 後殘留檔',empty:'空資料夾'}[t];
    openExplorer(lab,'',listSource(lab,()=>call('cacheList',{kind:t})),{view:'content',prefsKey:'cache'});
  }
  return s;
}

// ---------- 問題檔案防護（手機）：釣魚壓縮檔、偽裝副檔名、病毒安裝檔、遠端控制 App；隔離、刪除、還原 ----------
const GR=window.SGuardRules, QDIR=ROOT+'/.SurgeQuarantine';
const RC_APPS=[[/^com\.anydesk\./,'AnyDesk'],[/^com\.teamviewer\./,'TeamViewer'],[/^com\.rustdesk\.|^com\.carriez\.flutter_hbb/,'RustDesk'],[/airdroid/,'AirDroid'],[/^com\.splashtop\./,'Splashtop'],[/^com\.realvnc\.|droidvnc|vncserver/,'VNC'],[/^com\.remotepc\./,'RemotePC'],[/screenconnect|connectwise/,'ScreenConnect'],[/^com\.zoho\.assist/,'Zoho Assist'],[/sunlogin|^com\.oray\./,'向日葵'],[/todesk/,'ToDesk'],[/ultraviewer/,'UltraViewer'],[/^com\.netsupport/,'NetSupport'],[/supremo/,'Supremo'],[/dwservice|dwagent/,'DWService'],[/getscreen/,'Getscreen'],[/^com\.mobizen\.|rsupport/,'RSupport 遠端'],[/^com\.awesun|aweray/,'AweSun']];
const STORES=/^(com\.android\.vending|com\.google\.android\.feedback|com\.heytap\.market|com\.oppo\.market|com\.oplus\.market|com\.huawei\.appmarket|com\.xiaomi\.market|com\.xiaomi\.mipicks|com\.sec\.android\.app\.samsungapps|com\.amazon\.venezia|com\.vivo\.appstore|com\.bbk\.appstore|com\.asus\.|com\.sonymobile\.|com\.coloros\.|com\.oplus\.)/;
const FAKE_APPS=[[/^LINE$/i,/^jp\.naver\.line\.android$/],[/^(Google|Google Play|Play 商店|Google Play 商店)$/i,/^com\.(google|android)\./],[/^Chrome$/i,/^com\.(android|chrome)\.chrome/],[/^(Facebook|臉書)$/i,/^com\.facebook\.katana$/],[/^Messenger$/i,/^com\.facebook\.orca$/],[/^Instagram$/i,/^com\.instagram\.android$/],[/^WhatsApp$/i,/^com\.whatsapp$/],[/^Telegram$/i,/^org\.telegram\./],[/^YouTube$/i,/^com\.google\.android\.youtube$/],[/^Gmail$/i,/^com\.google\.android\.gm$/],[/^(設定|Settings|系統更新|System Update|系統安全|安全更新|Android 系統|手機管家|Google 安全)$/i,/^(com\.android\.|com\.google\.android\.|com\.oplus\.|com\.coloros\.|com\.heytap\.)/],[/^(健保快易通|行動自然人憑證|台灣Pay|TWQR)$/i,/^tw\.gov\.|^com\.twnhi|^tw\.com\.twmp|^com\.fisc\./]];
let guLast=null;
async function guReadZip(f){try{const n=Math.min(f.size,70000);const r=await fetch('/file?path='+encodeURIComponent(f.path),{headers:{Range:'bytes='+(f.size-n)+'-'+(f.size-1)}});if(r.status!==206&&f.size>n)return null;let tail=await r.arrayBuffer();if(tail.byteLength>n)tail=tail.slice(tail.byteLength-n);
  let z=GR.zipNames(tail,f.size);if(z&&z.need){const r2=await fetch('/file?path='+encodeURIComponent(f.path),{headers:{Range:'bytes='+z.need[0]+'-'+(z.need[0]+z.need[1]-1)}});if(r2.status!==206)return null;z=GR.zipNames(tail,f.size,await r2.arrayBuffer());}return Array.isArray(z)?z:null;}catch(e){return null;}}
function guApkRule(f){const a=f.apk;if(!a||a.err||a.own)return null;const lb=a.label||'';
  const fake=FAKE_APPS.find(x=>x[0].test(lb)&&!x[1].test(a.pkg||''));
  if(fake)return {level:'bad',why:'冒充「'+lb+'」的安裝檔（名稱是官方 App，套件名稱「'+a.pkg+'」不是官方的），常見的木馬手法'};
  if(a.acc&&(a.sms||a.admin))return {level:'bad',why:'安裝檔內容有木馬特徵：會要「無障礙」控制權'+(a.sms?'，又能讀簡訊（偷驗證碼）':'，又會當裝置管理員（防止被移除）')};
  const m=RC_APPS.find(x=>x[0].test(a.pkg||''));if(m)return {level:'sus',why:'遠端控制 App 的安裝檔（'+m[1]+'），裝了別人就能遠端操控手機'};
  if(a.acc&&a.overlay)return {level:'sus',why:'安裝檔會要「無障礙」控制權又能蓋住畫面（盜帳號木馬常見組合）'};
  return null;}
// deep＝true：立即深度檢查（全部儲存空間、含隱藏資料夾、讀檔頭、壓縮檔與安裝檔內容）；開啟 Surge 自動檢查用快速版
async function guScan(prog,deep){
  const out=[],seen=new Set();const add=x=>{if(seen.has(x.id))return;seen.add(x.id);out.push(x);};
  const st={deep:!!deep,apps:0,own:0,sys:0,errs:[]};out.stats=st;
  if(deep){
    await refreshPerm();st.allFiles=perm.allFiles;
    if(perm.allFiles){
      prog&&prog('檢查全部儲存空間（含隱藏資料夾）…');
      const off=on('guardProg',d=>prog&&prog('已檢查 '+d.files+' 個檔案｜'+d.dir));
      let r=null;try{r=await call('guardFiles');}catch(e){st.errs.push('檔案檢查失敗：'+e.message);}off();
      if(r){Object.assign(st,{files:r.files,dirs:r.dirs,media:r.media,zips:r.zips,rars:r.rars,sevenz:r.sevenz,apks:r.apks,unreadDirs:r.unreadDirs,roots:(r.roots||[]).length});
        (r.list||[]).forEach(f=>{if(f.path.startsWith(QDIR))return;
          let res=f.dis?{level:'bad',why:f.dis}:null;
          const pick=x=>{if(x&&(!res||x.level==='bad'&&res.level!=='bad'))res=x;};
          pick(GR.checkName(f.name,{dl:true,size:f.size,phone:true}));
          if(Array.isArray(f.z)&&f.z.length)pick(GR.checkInside(f.name,f.z));
          pick(guApkRule(f));
          if(res)add({id:'file:'+f.path,kind:'file',level:res.level,name:f.name,why:res.why,path:f.path,size:f.size,date:f.mtime});});}
    }
  }else{
    const files=new Map();const put=l=>(l||[]).forEach(f=>{if(!f.dir&&!f.path.startsWith(QDIR))files.set(f.path,f);});
    for(const c of ['zip','apk'])try{const r=await call('category',{cat:c});put(r.list||r);}catch(e){}
    for(const d of ['/Download','/Documents','/Android/media/jp.naver.line.android','/Pictures/LINE','/Movies/LINE','/DCIM/LINE'])try{put(await call('search',{path:ROOT+d,q:'.'}));}catch(e){}
    for(const f of files.values()){
      let r=GR.checkName(f.name,{dl:true,size:f.size,phone:true});
      if((!r||r.level!=='bad')&&/\.zip$/i.test(f.name)){const names=await guReadZip(f);if(names){const r2=GR.checkInside(f.name,names);if(r2&&(!r||r2.level==='bad'))r=r2;}}
      if(r)add({id:'file:'+f.path,kind:'file',level:r.level,name:f.name,why:r.why,path:f.path,size:f.size,date:f.mtime});
    }
  }
  prog&&prog('深度檢查全部 App…');
  try{const g=await call('guardApps');const acc=new Set(g.acc||[]),adm=new Set(g.admin||[]),nl=new Set(g.nl||[]);
    (g.list||[]).forEach(p=>{st.apps++;if(p.own){st.own++;return;}
      const m=RC_APPS.find(x=>x[0].test(p.pkg));
      const base={id:'app:'+p.pkg,kind:'app',path:p.pkg,date:p.installed,acc:acc.has(p.pkg),admin:adm.has(p.pkg)};
      if(p.sys){st.sys++;
        if(!p.upd)return;
        if(m)add(Object.assign(base,{level:'sus',name:'遠端控制 App：'+(p.name||m[1]),why:'別人可以遠端看到並操控這支手機（詐騙集團常要求安裝），不是你自己要用的就移除'}));return;}
      const side=!STORES.test(p.installer||'');
      const fake=side&&FAKE_APPS.find(x=>x[0].test(p.name||'')&&!x[1].test(p.pkg));
      if(fake){add(Object.assign(base,{level:'bad',name:'冒充 App：'+p.name,why:'名字是「'+p.name+'」，但不是官方 App（不是從商店安裝、套件名稱也不對），常見的木馬手法'}));return;}
      if(side&&acc.has(p.pkg)&&(!p.launcher||adm.has(p.pkg)||p.sms)){add(Object.assign(base,{level:'bad',name:'木馬特徵：'+p.name,why:'不是從商店安裝，開著「無障礙」控制權'+(!p.launcher?'又把圖示藏起來':adm.has(p.pkg)?'又是裝置管理員（防止被移除）':'又能讀簡訊（偷驗證碼）')+'，是盜帳號木馬常見的組合'}));return;}
      if(m){add(Object.assign(base,{level:'sus',name:'遠端控制 App：'+(p.name||m[1]),why:'別人可以遠端看到並操控這支手機（詐騙集團常要求安裝），不是你自己要用的就移除'}));return;}
      if(side&&acc.has(p.pkg)){add(Object.assign(base,{level:'sus',name:'無障礙控制權：'+p.name,why:'不是從商店安裝，卻開著「無障礙」控制權，可以看到畫面、代替你點按；不是你自己開的就關掉或移除'}));return;}
      if(side&&adm.has(p.pkg)){add(Object.assign(base,{level:'sus',name:'裝置管理員：'+p.name,why:'不是從商店安裝，卻是裝置管理員（一般方法移除不了）；不是你自己設定的就先到設定取消再移除'}));return;}
      if(side&&nl.has(p.pkg)&&p.sms){add(Object.assign(base,{level:'sus',name:'讀通知與簡訊：'+p.name,why:'不是從商店安裝，可以讀全部通知又能讀簡訊（可偷看驗證碼）'}));return;}
      if(side&&!p.launcher&&(p.accD||p.admD||p.sms||p.inst)){add(Object.assign(base,{level:'sus',name:'隱藏圖示的 App：'+p.name,why:'不是從商店安裝、桌面沒有圖示，卻要'+[p.accD&&'無障礙控制',p.admD&&'裝置管理員',p.sms&&'讀簡訊',p.inst&&'安裝其他 App'].filter(Boolean).join('、')+'的權限（木馬常見的藏身方式）'}));return;}
      if(side&&p.accD&&(p.sms||p.admD)){add(Object.assign(base,{level:'sus',name:'木馬型權限：'+p.name,why:'不是從商店安裝，會要「無障礙」控制權又'+(p.sms?'能讀簡訊':'會當裝置管理員')+'（還沒開啟，不是你自己裝的就移除）'}));return;}
    });}catch(e){st.errs.push('App 檢查失敗：'+e.message);}
  out.sort((a,b)=>(a.level==='bad'?0:1)-(b.level==='bad'?0:1)||(b.date||0)-(a.date||0));
  return out;
}
async function guIndex(){try{const r=await fetch('/file?path='+encodeURIComponent(QDIR+'/index.txt')+'&t='+Date.now());if(!r.ok)return [];const j=JSON.parse(await r.text());return Array.isArray(j)?j:[];}catch(e){return [];}}
async function guSaveIndex(l){await call('saveNote',{path:QDIR+'/index.json',text:JSON.stringify(l)});}
async function guEnsureQ(){try{const l=await call('list',{path:ROOT,hidden:true});if((l.list||l).some(f=>f.path===QDIR))return;}catch(e){}await call('mkdir',{dir:ROOT,name:'.SurgeQuarantine'});}
async function guQuarantine(items){
  await guEnsureQ();const idx=await guIndex();const ok=[],fail=[];
  for(const x of items){try{const d=await call('mkdir',{dir:QDIR,name:'q'+Date.now()});await call('move',{paths:[x.path],dest:d});const np=d+'/'+x.name;await call('rename',{path:np,name:x.name+'.surge隔離'});idx.unshift({id:d.split('/').pop(),name:x.name,orig:x.path,why:x.why,time:Date.now(),q:np+'.surge隔離',dir:d});ok.push(x);}catch(e){fail.push(x.name+'：'+e.message);}}
  await guSaveIndex(idx);return {ok,fail};
}
async function guRestore(it){const dir=it.orig.slice(0,it.orig.lastIndexOf('/'));await call('rename',{path:it.q,name:it.name});await call('move',{paths:[it.dir+'/'+it.name],dest:dir});try{await call('delete',{paths:[it.dir]});}catch(e){}const idx=(await guIndex()).filter(x=>x.id!==it.id);await guSaveIndex(idx);}
async function guPurge(it){try{await call('delete',{paths:[it.dir]});}catch(e){}const idx=(await guIndex()).filter(x=>x.id!==it.id);await guSaveIndex(idx);}
// 開啟 Surge 時自動檢查：確定的危險檔（釣魚壓縮檔、偽裝檔、病毒安裝檔）直接隔離
async function guAuto(){try{await refreshPerm();if(!perm.allFiles)return;const l=await guScan();guLast=l;const bad=l.filter(x=>x.level==='bad'&&x.kind==='file');if(bad.length){const r=await guQuarantine(bad);if(r.ok.length)U.toast('已自動阻擋並隔離 '+r.ok.length+' 個問題檔案（'+r.ok[0].name+(r.ok.length>1?' 等':'')+'）');guLast=l.filter(x=>!r.ok.includes(x));}
  const n=guLast.length,a=$('#o-gu2');if(a)a.textContent=n?n+' 項':'安全';}catch(e){}}
function guStats(st){if(!st||!st.deep)return '';const n=v=>(v||0).toLocaleString();const w=[];
  if(!st.allFiles)w.push('沒有「所有檔案存取權」，這次檔案部分沒有檢查到（只檢查了 App）<br><button class="btn pri" data-a="perm" style="margin-top:8px">開啟所有檔案存取權</button>');
  (st.errs||[]).forEach(e=>w.push(U.esc(e)));
  if(st.sevenz)w.push(n(st.sevenz)+' 個 7z 壓縮檔看不到裡面的檔名（7z 連檔名一起壓縮，只依外面的檔名判斷）');
  if(st.unreadDirs)w.push(n(st.unreadDirs)+' 個資料夾系統不讓讀');
  return '<div class="card glass"><span style="font-size:16px">這次檢查</span><span class="note">'+(st.allFiles?(st.roots>1?'內部儲存＋SD 卡':'內部儲存')+'全部 '+n(st.dirs)+' 個資料夾（含隱藏資料夾）、'+n(st.files)+' 個檔案逐一讀檔頭核對真實格式；打開 '+n(st.zips)+' 個 ZIP、'+n(st.rars)+' 個 RAR 看裡面的檔名；分析 '+n(st.apks)+' 個安裝檔的內容。<br>':'')+
  '全部 App '+n(st.apps)+' 個（自己安裝 '+n(st.apps-st.sys-st.own)+'、手機內建 '+n(st.sys)+'、你自己簽章 '+n(st.own)+'）。App 的私有資料夾（Android/data）手機系統不讓任何 App 讀，看不到。</span>'+
  (w.length?'<span class="note" style="color:var(--r-t)">'+w.join('<br>')+'</span>':'')+'</div>';}
function guardScreen(){
  let el,items=guLast,sel=new Set(),busy=false;
  const s={title:'問題檔案防護',sub:'',mount:e=>{el=e;draw();if(!items)scan();else loadQ();},resume:()=>{scan();}};
  const lv=l=>l==='bad'?'<span class="pill" style="background:var(--r-t);color:#fff">危險</span>':'<span class="pill" style="background:var(--o-t);color:#fff">可疑</span>';
  function draw(){
    el.innerHTML='<div class="page">'+
      '<div class="card glass"><span class="note">立即深度檢查：內部儲存與 SD 卡的每個資料夾（含隱藏資料夾）、每個檔案都讀檔頭核對真實格式（抓副檔名偽裝的程式與安裝檔），打開 ZIP、RAR 看裡面的檔名，分析每個安裝檔的內容（冒充官方、無障礙＋讀簡訊、裝置管理員、遠端控制），再檢查全部 App（含隱藏圖示、木馬型權限）。從商店安裝的、你自己簽章的 App 不列。開啟 Surge 時會快速檢查下載、文件、LINE 收到的檔案，確定危險的直接隔離。手機看不到其他 App 開的通訊埠，通訊埠在電腦端檢查。</span>'+
      '<div class="grid3b"><button class="btn k-g" data-a="scan" style="height:42px">立即深度檢查</button><button class="btn k-o" data-a="q" style="height:42px">隔離選取</button><button class="btn k-r" data-a="d" style="height:42px">刪除選取</button></div></div>'+
      '<div id="gu-l"></div><div class="card glass"><span style="font-size:16px">隔離區</span><div id="gu-q"></div></div></div>';
    el.querySelector('.page').addEventListener('click',onClick);list();
  }
  function list(){const b=el.querySelector('#gu-l');if(!b)return;
    if(!items){b.innerHTML='<div class="card glass"><span class="note" id="gu-p">檢查中…</span></div>';return;}
    const st=items.stats||{},skip=st.deep&&!st.allFiles;const nb=items.filter(x=>x.level==='bad').length;setSub(s,items.length?'危險 '+nb+'、可疑 '+(items.length-nb):skip?'檔案未檢查':'沒有問題');
    b.innerHTML=guStats(st)+(items.length?items.map(x=>'<div class="card glass gu-it'+(sel.has(x.id)?' sel':'')+'" data-id="'+U.esc(x.id)+'"><div class="gu-h"><span class="chk" style="'+(sel.has(x.id)?'background:var(--teal);border-color:var(--teal)':'')+'">'+(sel.has(x.id)?U.ic('check','#FFFFFF',14,3):'')+'</span>'+lv(x.level)+'<span class="gu-n">'+U.esc(x.name)+'</span></div>'+
      '<span class="mut gu-p">'+U.esc(x.kind==='app'?x.path:x.path.replace(ROOT,'內部儲存'))+(x.size?'｜'+U.size(x.size):'')+(x.date?'｜'+U.dt(x.date):'')+'</span><span class="gu-w">'+U.esc(x.why)+'</span>'+
      '<div class="gu-b">'+(x.kind==='app'?((x.acc||x.admin)?'<button class="btn out" data-x="s">'+(x.admin?'取消裝置管理員':'關閉無障礙')+'</button>':'')+'<button class="btn k-r" data-x="u">移除 App</button>':'<button class="btn k-o" data-x="q">隔離</button><button class="btn k-r" data-x="d">刪除</button>')+'</div></div>').join('')
      :skip?'':'<div class="card glass" style="align-items:center">'+U.ic('shield','var(--g-t)',40)+'<span>沒有發現問題檔案、木馬或遠端控制 App</span></div>');
    const pg=b.querySelector('[data-a="perm"]');if(pg)pg.onclick=()=>call('reqAllFiles');}
  async function loadQ(){const q=await guIndex();const b=el.querySelector('#gu-q');if(!b)return;
    b.innerHTML=q.length?q.map(it=>'<div class="gu-qi" data-q="'+U.esc(it.id)+'"><span class="gu-n">'+U.esc(it.name)+'<br><span class="mut" style="font-size:12px">'+U.dt(it.time)+'｜'+U.esc(it.orig.replace(ROOT,'內部儲存'))+'</span></span><button class="btn out" data-r="r">還原</button><button class="btn k-r" data-r="p">刪除</button></div>').join(''):'<span class="note">隔離區是空的</span>';
    b._q=q;}
  async function scan(){if(busy)return;busy=true;items=null;sel.clear();list();try{items=await guScan(t=>{const p=el.querySelector('#gu-p');if(p)p.textContent=t;},true);guLast=items;}catch(e){items=[];U.toast(e.message);}busy=false;list();loadQ();const a=$('#o-gu2');if(a)a.textContent=items.length?items.length+' 項':'安全';}
  async function act(l,mode){l=l.filter(x=>x.kind==='file');if(!l.length)return;
    if(mode==='d'&&!await U.confirmBox('刪除 '+l.length+' 個問題檔案？','刪除後無法還原；不確定的話用「隔離」。','刪除'))return;
    const done=U.busy(mode==='d'?'刪除中…':'隔離中…');let ok=[],fail=[];
    try{if(mode==='d'){await call('delete',{paths:l.map(x=>x.path)});ok=l;}else{const r=await guQuarantine(l);ok=r.ok;fail=r.fail;}}catch(e){fail=[e.message];}
    done();items=items.filter(x=>!ok.includes(x));ok.forEach(x=>sel.delete(x.id));guLast=items;list();loadQ();
    U.toast((mode==='d'?'已刪除 ':'已隔離 ')+ok.length+' 個'+(fail.length?'，'+fail.length+' 個失敗：'+fail[0]:''));}
  async function onClick(e){
    const r=e.target.closest('[data-r]');if(r){const id=r.closest('[data-q]').dataset.q;const it=(el.querySelector('#gu-q')._q||[]).find(x=>x.id===id);if(!it)return;
      if(r.dataset.r==='r'){try{await guRestore(it);U.toast('已還原 '+it.name);}catch(er){U.toast(er.message);}}else if(await U.confirmBox('永久刪除 '+it.name+'？','刪除後無法還原。','刪除')){await guPurge(it);U.toast('已刪除');}loadQ();return;}
    const x=e.target.closest('[data-x]');const card=e.target.closest('[data-id]');const it=card&&items&&items.find(y=>y.id===card.dataset.id);
    if(x&&it){if(x.dataset.x==='u'){call('uninstall',{pkg:it.path});return;}if(x.dataset.x==='s'){call(it.admin?'openSecurity':'openAccessibility');return;}act([it],x.dataset.x);return;}
    if(card&&it){sel.has(it.id)?sel.delete(it.id):sel.add(it.id);list();return;}
    const a=e.target.closest('[data-a]');if(!a)return;
    if(a.dataset.a==='scan')scan();
    else{const l=items?items.filter(y=>sel.has(y.id)):[];if(!l.length){U.toast('先點選要處理的項目');return;}if(l.some(y=>y.kind==='app'))U.toast('遠端控制 App 要按「移除 App」');act(l,a.dataset.a);}
  }
  return s;
}

// ---------- PDF 工具 ----------
const pdfDir=p=>p.slice(0,p.lastIndexOf('/'));
const pdfB64=u=>{let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s);};
const PDF_CHUNK=786432; // 一次送給底層的大小（3 的倍數，base64 不用補字）
async function pdfSend(u,fn){for(let o=0,k=0;o<u.length||!k;o+=PDF_CHUNK,k++)await fn(pdfB64(u.subarray(o,o+PDF_CHUNK)),k===0,o+PDF_CHUNK>=u.length);}
window.SPdf.init({phone:true,base:'',
  pick:o=>new Promise(res=>{let done=false;const img=o.kind==='image';const ok=l=>{done=true;pop();res(l.map(e=>({name:e.name,size:e.size,path:e.path})));};
    const src=catSource(img?'image':'doc',img?'圖片':' PDF',img?null:e=>/\.pdf$/i.test(e.name));src.can={};src.picking=!!o.multi;src.actions=o.multi?[{label:'選取',pri:true,need:'file',run:ok}]:[];if(!o.multi)src.open=e=>ok([e]);
    const scr=explorerScreen(o.title,o.multi?'可以選很多個':'',src,{multi:o.multi,pick:false,prefsKey:'pdf-'+o.kind,view:img?'md':'list'});const od=scr.destroy;scr.destroy=()=>{if(od)od();if(!done)res([]);};push(scr);}),
  url:p=>'/file?path='+enc(p),thumb:p=>'/thumb?path='+enc(p),decodeUrl:p=>'/jpg?path='+enc(p),
  save:async(dir,sub,name,bytes,fresh)=>{let h='';await pdfSend(bytes,async(b64,first,last)=>{h=await call('pdfSave',first?{first,last,dir,sub,name,fresh:!!fresh,b64}:{h,last,b64});});return h;},
  dirOf:pdfDir,dirLabel:p=>pdfDir(p).replace(ROOT,'內部儲存').replace(/\//g,' › '),open:p=>call('open',{path:p}).catch(er=>U.toast(er.message)),
  reveal:p=>{const d=pdfDir(p);openExplorer(d.split('/').pop(),'',phoneSource(d,d.split('/').pop()));},openDir:d=>openExplorer(d.split('/').pop(),'',phoneSource(d,d.split('/').pop())),
  copy:t=>call('copyText',{text:t}),
  printers:async()=>{let l=[];try{l=await call('prnFind');}catch(e){}return l.concat([{system:true,uri:'system',name:'Android 系統列印',note:'其他印表機、列印外掛，或存成 PDF',papers:[],duplex:true}]);},
  addPrinter:async()=>{const v=await U.prompt('輸入印表機的網路位址','','加入');if(v==null||!v.trim())return null;const d=U.busy('連線中…');try{return await call('prnAdd',{host:v});}finally{d();}},addPrinterLabel:'輸入網路位址',noPrinter:'沒有找到印表機',
  printBegin:()=>call('prnBegin'),printPage:(job,n,bytes)=>pdfSend(bytes,(b64,first)=>call('prnPage',{job,n,b64,first})),
  printGo:(job,p,o)=>call('prnGo',Object.assign({job,uri:p.uri,system:!!p.system},o)),printEnd:job=>call('prnEnd',{job}).catch(()=>{}),
  openTool:(id,files)=>pdfTool(id,files)});
function pdfHome(){push({title:'PDF 工具',sub:window.SPdf.TOOLS.length+' 項',mount:el=>{el.innerHTML='<div class="page"></div>';el.firstChild.appendChild(window.SPdf.cats(id=>pdfTool(id)));}});}
function pdfTool(id,files){let m;const scr={title:window.SPdf.toolName(id)[1],sub:'',mount:(el,s)=>{el.innerHTML='<div class="page fixed"></div>';m=window.SPdf.mount(el.firstChild,id,files);},destroy:()=>m&&m.destroy()};push(scr);}

// ---------- 檔案管理首頁 ----------
const CATS=[['image','圖片','g','img'],['video','影片','o','vid'],['audio','音樂','p','mus'],['doc','文件','c','doc'],['apk','安裝檔','b','apk'],['zip','壓縮檔','l','zip'],['download','下載','r','dl'],['other','其他','k','oth'],['app','應用程式','y','app']];
function filesScreen(){
  let el, st=null, mode='phone';
  const s={title:'Surge',sub:'檔案管理',
    mount:e=>{el=e;start();},
    resume:()=>{if(mode==='phone')load();}};
  async function start(){
    await refreshPerm();
    if(!perm.allFiles){s.resume=permCard(el,()=>{s.resume=()=>{if(mode==='phone')load();};start();});return;}
    draw();
  }
  function seg(){return '<div class="seg"><button data-m="phone" class="'+(mode==='phone'?'on':'')+'">手機</button><button data-m="pc" class="'+(mode==='pc'?'on':'')+'">電腦</button><button data-m="cloud" class="'+(mode==='cloud'?'on':'')+'">雲端</button></div>';}
  function draw(){
    if(mode==='pc'){drawPc();return;}
    if(mode==='cloud'){drawCloud();return;}
    el.innerHTML='<div class="page">'+
     '<div class="card glass"><div class="cap"><div class="rv" id="f-ring"></div><div style="flex:1;display:flex;flex-direction:column;gap:6px">'+seg()+
     '<span class="kv"><span style="color:var(--ink2)">已用容量</span><span style="color:var(--o-t)" id="f-used">…</span></span>'+
     '<span class="kv"><span style="color:var(--ink2)">剩餘容量</span><span style="color:var(--g-t)" id="f-free">…</span></span>'+
     '<span class="kv" style="font-size:13px"><span class="mut">總容量</span><span class="mut" id="f-tot">…</span></span></div></div><div class="capbar" id="f-bar"></div></div>'+
     '<div class="cats" id="f-cats"></div>'+
     '<div class="quick"><button class="btn k-o" data-a="upload">'+U.ic('upload','currentColor',18)+'上傳</button><button class="btn k-p" data-a="qr">'+U.ic('qr','currentColor',18)+'QR Code</button><button class="btn k-c" data-a="shot">'+U.ic('cam','currentColor',18)+'快速拍照</button></div>'+
     '<button class="lrow glass" data-a="pdf" style="background:var(--c-l);width:100%">'+U.bubble('doc','c',34,18)+'<span style="flex:1;text-align:left;font-size:16px;color:var(--c-t)">PDF 工具</span><span style="font-size:13px;color:var(--c-t)">'+window.SPdf.TOOLS.length+' 項</span></button>'+
     '<div class="card glass"><span style="font-size:16px">最近檔案｜7 天內</span><div id="f-rec" style="display:flex;flex-direction:column;gap:6px"><div class="ex-empty" style="padding:12px">讀取中…</div></div></div>'+
    '</div>';
    el.querySelector('.page').addEventListener('click',onClick);
    paint(); load();
  }
  async function load(){
    try{st=await call('storage');}catch(e){U.toast(e.message);return;} paint();
    try{const rc=await call('recent');const r=el.querySelector('#f-rec');if(r){r.innerHTML=rc.length?rc.map((e,i)=>{const t=U.TYPE[e.type]||U.TYPE.other;return '<div class="rec" style="background:var(--'+t[1]+'-l)" data-r="'+i+'">'+U.bubble(t[0],t[1],32,17)+'<span class="tx"><span>'+U.esc(e.name)+'</span><span>'+U.dt(e.mtime)+'</span></span><span style="font-size:12px;color:var(--'+t[1]+'-t);white-space:nowrap">'+U.size(e.size)+'</span></div>';}).join(''):'<div class="ex-empty" style="padding:12px">7 天內沒有新檔案</div>';r._list=rc;}}catch(e){}
  }
  function paint(){
    const ringEl=el.querySelector('#f-ring'); if(!ringEl)return;
    const r=44,c=2*Math.PI*r; const pct=st?st.used/st.total:0;
    ringEl.innerHTML='<svg width="104" height="104" viewBox="0 0 104 104" aria-hidden="true"><circle cx="52" cy="52" r="'+r+'" fill="none" stroke="#cdeee2" stroke-width="12"/><circle cx="52" cy="52" r="'+r+'" fill="none" stroke="#e8a317" stroke-width="12" stroke-linecap="round" stroke-dasharray="'+c.toFixed(1)+'" stroke-dashoffset="'+(c*(1-pct)).toFixed(1)+'" transform="rotate(-90 52 52)"/></svg><span><span style="font-size:20px;color:#8f5f10">'+(st?Math.round(pct*100)+'%':'…')+'</span><span style="font-size:11px" class="mut">已使用</span></span>';
    if(!st){el.querySelector('#f-cats').innerHTML=CATS.map(x=>catTile(x,null)).join('');return;}
    el.querySelector('#f-used').textContent=U.size(st.used);el.querySelector('#f-free').textContent=U.size(st.free);el.querySelector('#f-tot').textContent=U.size(st.total);
    el.querySelector('#f-cats').innerHTML=CATS.map(x=>catTile(x,st.cats[x[0]])).join('');
    el.querySelector('#f-bar').innerHTML=['image','video','audio','doc','apk','zip','app','other'].map(k=>{const x=CATS.find(c=>c[0]===k);return '<span style="flex:'+Math.max(0,st.cats[k].size)+';background:var(--'+x[2]+'-t)"></span>';}).join('')+'<span style="flex:'+st.free+';background:rgba(255,255,255,.8)"></span>';
  }
  function catTile(x,c){
    const cnt=!c?'…':c.count<0?'':(U.num(c.count)+' 個');
    const sz=!c?'…':(x[0]==='app'&&!st.usage?'需開權限':U.size(c.size));
    return '<div class="cat" style="background:var(--'+x[2]+'-l)" data-c="'+x[0]+'">'+U.bubble(x[3],x[2],30,16)+'<span class="cn" style="color:var(--'+x[2]+'-t)">'+x[1]+'</span><span class="cs">'+sz+'</span><span class="cc">'+cnt+'&nbsp;</span></div>';
  }
  async function onClick(e){
    const m=e.target.closest('[data-m]'); if(m){mode=m.dataset.m;draw();return;}
    const c=e.target.closest('[data-c]'); if(c){openCat(c.dataset.c);return;}
    const r=e.target.closest('[data-r]'); if(r){const l=el.querySelector('#f-rec')._list;const it=l&&l[+r.dataset.r];if(it)openLocal(it,{shown:l});return;}
    const a=e.target.closest('[data-a]'); if(!a)return;
    if(a.dataset.a==='upload')openExplorer('上傳','選擇要上傳的檔案',phoneSource(ROOT),{multi:true});
    else if(a.dataset.a==='qr')scanQR();
    else if(a.dataset.a==='shot')quickShot();
    else if(a.dataset.a==='pdf')pdfHome();
  }
  function openCat(k){
    const x=CATS.find(c=>c[0]===k);
    const sub=st&&st.cats[k]&&st.cats[k].count>=0?U.num(st.cats[k].count)+' 個':'';
    if(k==='app'){push(appsScreen('installed'));return;}
    if(k==='download'){openExplorer('下載',sub,phoneSource(ROOT+'/Download','下載'),{prefsKey:'download'});return;}
    if(k==='other'){openExplorer('內部儲存',st?U.size(st.used):'',phoneSource(ROOT),{prefsKey:'phone'});return;}
    openExplorer(x[1],sub,catSource(k,x[1]),{prefsKey:'cat-'+k,view:(k==='image'||k==='video')?'lg':'list'});
  }
  function drawCloud(){
    el.innerHTML='<div class="page"><div class="card glass"><div style="display:flex;align-items:center;gap:10px">'+seg()+'</div></div><div id="gd-area" style="display:flex;flex-direction:column;gap:10px"></div></div>';
    el.querySelector('.page').addEventListener('click',onClick);
    cloudPanel(el.querySelector('#gd-area'));
  }
  function drawPc(){
    el.innerHTML='<div class="page"><div class="card glass"><div style="display:flex;align-items:center;gap:10px">'+seg()+'</div></div><div id="pc-area" style="display:flex;flex-direction:column;gap:10px"></div></div>';
    el.querySelector('.page').addEventListener('click',onClick);
    pcPanel(el.querySelector('#pc-area'));
  }
  return s;
}

// ---------- Google 雲端硬碟（使用者自己的帳號） ----------
async function cloudPanel(area){
  area.innerHTML='<div class="card glass"><div class="ex-empty" style="padding:12px">讀取中…</div></div>';
  const u=await GD.status();
  if(!u){
    area.innerHTML='<div class="card glass" style="align-items:center;text-align:center">'+U.bubble('upload','c',56,30)+'<span style="font-size:17px">Google 雲端硬碟</span><span class="note">用你自己的 Google 帳號登入，就能上傳、瀏覽、分析你自己的雲端硬碟。上傳到哪個資料夾由你自己選。</span><button class="btn pri" style="width:100%" id="gd-in">'+U.ic('plus','currentColor',18)+'登入 Google 帳號</button></div>';
    area.querySelector('#gd-in').onclick=async()=>{try{await GD.login();U.toast('已登入 '+GD.user().email);cloudPanel(area);}catch(er){U.toast(er.message);}};
    return;
  }
  area.innerHTML='<div class="card glass"><div class="ttl"><span class="ell">'+U.esc(u.email)+'</span><button class="btn out" id="gd-out" style="height:34px">登出</button></div><div id="gd-q" style="display:flex;flex-direction:column;gap:6px"><span class="note">讀取容量中…</span></div></div>'+
    '<div class="quick"><button class="btn k-c" data-g="browse">'+U.ic('fold','currentColor',18)+'瀏覽</button><button class="btn k-p" data-g="analyze">'+U.ic('chart','currentColor',18)+'檔案分布</button><button class="btn k-o" data-g="up">'+U.ic('upload','currentColor',18)+'上傳</button></div>';
  area.querySelector('#gd-out').onclick=async()=>{if(!await U.confirmBox('登出 Google 雲端硬碟？','登出後 Surge 不能再讀寫你的雲端硬碟，雲端上的檔案不受影響。','登出'))return;await GD.logout().catch(()=>{});U.toast('已登出');cloudPanel(area);};
  area.querySelector('.quick').onclick=e=>{const b=e.target.closest('[data-g]');if(!b)return;
    if(b.dataset.g==='browse')openExplorer('雲端硬碟',u.email,cloudSource(),{prefsKey:'cloud'});
    else if(b.dataset.g==='analyze')push(cloudMapScreen());
    else openExplorer('上傳','選擇要上傳的檔案',phoneSource(ROOT),{multi:true});};
  try{const a=await GD.about();const q=a.storageQuota||{};const used=+q.usage||0,lim=+q.limit||0;
    area.querySelector('#gd-q').innerHTML='<span class="kv"><span style="color:var(--ink2)">已用</span><span style="color:var(--o-t)">'+U.size(used)+'</span></span>'+(lim?'<span class="kv"><span style="color:var(--ink2)">剩餘</span><span style="color:var(--g-t)">'+U.size(Math.max(0,lim-used))+'</span></span><span class="kv" style="font-size:13px"><span class="mut">總容量</span><span class="mut">'+U.size(lim)+'</span></span><div class="capbar"><span style="flex:'+used+';background:var(--o-t)"></span><span style="flex:'+Math.max(0,lim-used)+';background:rgba(255,255,255,.8)"></span></div>':'<span class="note">容量不限</span>');
  }catch(er){area.querySelector('#gd-q').innerHTML='<span class="note">'+U.esc(er.message)+'</span>';}
}
function cloudSource(){
  return GD.source({actions:[{label:'下載到手機',pri:true,need:'file',run:sel=>cloudDownload(sel)}]});
}
async function cloudDownload(sel){
  const docs=sel.filter(e=>e.gdoc),list=sel.filter(e=>!e.dir&&!e.gdoc);
  if(!list.length){U.toast('Google 文件、試算表這類檔案請直接開啟');return;}
  const dest=await X.pickFolder(phoneSource(ROOT),ROOT+'/Download','下載到手機');if(dest==null)return;
  const stop=xferRun('下載中',sumSize(list));let n=0;
  try{for(const e of list){await call('gdDownload',{id:e.id,name:e.name,dir:dest});n++;}stop();U.toast('已下載 '+n+' 個檔案'+(docs.length?'（Google 文件類 '+docs.length+' 個略過）':''));}
  catch(er){stop();U.toast(er.message);}
}
/** 雲端硬碟檔案分布（方塊圖） */
function cloudMapScreen(){
  let el, tree=null, idx={}, cur='root', hits=[];
  const s={title:'雲端檔案分布',sub:'',
    mount:e=>{el=e;load();},
    back:()=>{if(cur!=='root'){go(cur.slice(0,cur.lastIndexOf('/')));return true;}return false;}};
  async function load(){
    el.innerHTML='<div class="page fixed"><div class="card glass"><div class="ex-empty" style="padding:12px" id="cm-p">讀取雲端硬碟中…</div></div></div>';
    try{tree=await GD.tree(n=>{const p=el.querySelector('#cm-p');if(p)p.textContent='已讀取 '+U.num(n)+' 個項目';});}
    catch(er){el.querySelector('#cm-p').textContent='讀取失敗：'+er.message;return;}
    const ix=n=>{idx[n.path]=n;(n.children||[]).forEach(ix);};ix(tree.root);
    const K=[['image','圖片','g'],['video','影片','o'],['audio','音樂','p'],['doc','文件','c'],['apk','安裝檔','b'],['zip','壓縮檔','l'],['other','其他','k']];
    el.innerHTML='<div class="page fixed" style="gap:8px"><div class="cmcats">'+K.filter(k=>tree.cats[k[0]].count).sort((a,b)=>tree.cats[b[0]].size-tree.cats[a[0]].size).map(k=>'<span class="pill" style="background:var(--'+k[2]+'-l);color:var(--'+k[2]+'-t)">'+k[1]+' '+U.size(tree.cats[k[0]].size)+'</span>').join('')+'</div>'+
      '<div class="ex-path"><button class="ex-up" id="cm-up" aria-label="上一層">'+U.ic('up','#5e4a3e',20)+'</button><div class="ex-crumbs" id="cm-cr"></div></div>'+
      '<div class="tm" id="cm-tm"><canvas></canvas></div><span class="note" style="text-align:center">點資料夾往下看，點檔案看資訊；共 '+U.num(tree.files)+' 個檔案，'+U.size(tree.bytes)+'</span></div>';
    el.querySelector('#cm-up').onclick=()=>s.back();
    el.querySelector('#cm-cr').onclick=e=>{const a=e.target.closest('a[data-p]');if(a)go(a.dataset.p);};
    const cv=el.querySelector('#cm-tm canvas');
    cv.addEventListener('click',e=>{const r=cv.getBoundingClientRect();const h=TM.hit(hits,e.clientX-r.left,e.clientY-r.top);if(!h)return;const it=h.item;
      if(it.dir&&it.path!==cur&&it.id!=='__other'){go(it.path);return;}if(it.dir&&it.id==='__other'){go(it.path);return;}if(!it.dir)info(it);});
    new ResizeObserver(()=>draw()).observe(el.querySelector('#cm-tm'));
    go('root');
  }
  function go(p){cur=p;const cs=GD.source().crumbs(p);const cr=el.querySelector('#cm-cr');cr.innerHTML=cs.map((c,i)=>(i?'<i>›</i>':'')+'<a data-p="'+U.esc(c.path)+'">'+U.esc(c.label)+'</a>').join('');cr.scrollLeft=cr.scrollWidth;el.querySelector('#cm-up').disabled=p==='root';setSub(s,U.size((idx[p]||{}).size||0));draw();}
  function draw(){const cv=el&&el.querySelector('#cm-tm canvas');if(!cv||!idx[cur])return;hits=TM.draw(cv,idx[cur],U.size);}
  function info(it){const t=U.TYPE[it.type]||U.TYPE.other;
    const sh=U.sheet('<h3>'+U.bubble(t[0],t[1],30,16)+'<span class="ell">'+U.esc(it.name)+'</span></h3><div class="note">'+U.size(it.size)+'｜'+t[2]+(it.mtime?'｜'+U.dt(it.mtime):'')+'</div><div class="note">'+U.esc(GD.source().crumbs(it.path).map(c=>c.label).join(' › '))+'</div><div class="grid3"><button class="btn k-g" data-a="open">開啟</button><button class="btn k-c" data-a="down">下載到手機</button><button class="btn k-r" data-a="del">刪除</button></div>');
    sh.node.addEventListener('click',async e=>{const b=e.target.closest('[data-a]');if(!b)return;sh.close();
      if(b.dataset.a==='open'){if(it.link)call('gdOpen',{url:it.link}).catch(er=>U.toast(er.message));}
      else if(b.dataset.a==='down')cloudDownload([it]);
      else if(b.dataset.a==='del'){if(!await U.confirmBox('確定刪除？',it.name+'（移到雲端硬碟的垃圾桶）','刪除',true))return;const done=U.busy('刪除中…');try{await GD.trash([it.path]);done();U.toast('已移到雲端硬碟的垃圾桶');load();}catch(er){done();U.toast(er.message);}}});}
  return s;
}

// ---------- 電腦連線 ----------
let pcConn=null; // {base,code,name} 只放在記憶體
function pcPanel(area){
  area.innerHTML='<div class="card glass"><div class="ttl"><span>讓電腦讀取這支手機</span><button class="btn out" id="sv-tg" style="height:36px">讀取中…</button></div><div id="sv-info"></div></div>'+
   '<div class="card glass"><div class="ttl"><span>讀取電腦檔案</span><button class="btn pri" id="pc-find" style="height:36px">'+U.ic('search','currentColor',16)+'搜尋電腦</button></div>'+
   '<span class="note">電腦也要開著 Surge。同一個網路會自動找到；用 USB 連接時選「USB 連接的電腦」。</span><div id="pc-list" style="display:flex;flex-direction:column;gap:6px"></div>'+
   '<button class="btn out" id="pc-ip">輸入電腦 IP</button></div>';
  const tg=area.querySelector('#sv-tg'), info=area.querySelector('#sv-info');
  async function showSv(i){
    tg.textContent=i.on?'關閉':'開啟'; tg.className='btn '+(i.on?'k-r':'pri'); tg.style.height='36px';
    info.innerHTML=i.on?'<span class="note" style="text-align:center">在電腦的 Surge 輸入這組配對碼</span><div class="code">'+i.code+'</div><span class="note" style="text-align:center">同網路：'+(i.ip||'未連上 Wi-Fi')+(i.ip?':'+i.port:'')+'｜USB 連接也要開啟</span>':'<span class="note">開啟後電腦可以讀取、整理這支手機的檔案，關掉就停止。</span>';
  }
  call('serverInfo').then(showSv);
  tg.onclick=async()=>{if(pvActive&&!(await call('serverInfo')).on){U.toast('私密在線中，投影功能已停用；到私密把「我的狀態」切成離線才能開啟');return;}const i=await call('serverInfo');await call(i.on?'serverStop':'serverStart');showSv(await call('serverInfo'));};
  const list=area.querySelector('#pc-list');
  async function find(){
    list.innerHTML='<div class="ex-empty" style="padding:10px">搜尋中…</div>';
    let pcs=[];try{pcs=await call('pcDiscover');}catch(e){}
    const rows=pcs.map(p=>({name:p.name||'電腦',base:'http://'+p.ip+':'+(p.port||8688),sub:p.ip})).concat([{name:'USB 連接的電腦',base:'http://127.0.0.1:8688',sub:'用 USB 線連接'}]);
    list.innerHTML=rows.map((r,i)=>'<div class="pcrow" data-i="'+i+'">'+U.bubble(r.sub==='用 USB 線連接'?'usb':'pc','b',36,19)+'<span style="flex:1;min-width:0;display:flex;flex-direction:column"><span class="ell" style="font-size:14px">'+U.esc(r.name)+'</span><span class="mut" style="font-size:12px">'+U.esc(r.sub)+'</span></span><span class="pill k-b">連線</span></div>').join('');
    list.onclick=e=>{const r=e.target.closest('[data-i]');if(r)connect(rows[+r.dataset.i]);};
  }
  area.querySelector('#pc-find').onclick=find;
  area.querySelector('#pc-ip').onclick=async()=>{const ip=await U.prompt('輸入電腦 IP（電腦 Surge 畫面上有）','','連線');if(ip&&ip.trim()){const v=ip.trim();connect({name:v,base:'http://'+(v.includes(':')?v:v+':8688'),sub:v});}};
  find();
}
async function connect(r){
  const code=await U.prompt('輸入電腦上顯示的配對碼','','連線'); if(code==null)return;
  const done=U.busy('連線中…');
  try{const info=JSON.parse(await call('pcRequest',{url:r.base+'/api/info',code:code.trim()}));done();
    pcConn={base:r.base,code:code.trim(),name:info.name||r.name};
    openExplorer('電腦檔案',pcConn.name+' 連線中',pcSource(info),{prefsKey:'pc'});
  }catch(e){done();U.toast(e.message==='配對碼不對'?'配對碼不對':'連不上這台電腦：'+e.message);}
}
function pcSource(info){
  const c=pcConn;
  const src=X.remoteSource({title:'電腦',base:c.base,root:info.root||'',rootLabel:info.rootLabel||'電腦',sep:info.sep||'\\',
    req:(url,method,body)=>call('pcRequest',{url,method,body:body||'',code:c.code}),
    thumbUrl:p=>c.base+'/api/thumb?path='+enc(p)+'&code='+enc(c.code),
    isVirtual:p=>p===(info.root||''),
    open:async e=>{const done=U.busy('開啟中…');try{const lp=await call('pcDownload',{url:c.base+'/api/file?path='+enc(e.path),name:e.name,code:c.code,dir:'cache'});done();await call('open',{path:lp});}catch(er){done();U.toast(er.message);}},
    actions:[{label:'存到手機',pri:true,need:'file',run:async sel=>{
      const dest=await X.pickFolder(phoneSource(ROOT),ROOT+'/Download','存到手機');if(dest==null)return;
      const done=xferRun('下載中',sumSize(sel));let n=0;
      try{for(const e of sel){await call('pcDownload',{url:c.base+'/api/file?path='+enc(e.path),name:e.name,code:c.code,dir:dest});n++;}done();U.toast('已存 '+n+' 個檔案到手機');}catch(er){done();U.toast(er.message);}}}]});
  return src;
}

// ---------- 應用程式 ----------
function appsScreen(sortKey){
  let el, data=null, sort=sortKey==='cache'?'cache':'installed', multi=false, sel=new Set(), queue=[];
  const SORT=[['installed','安裝日期'],['name','名稱'],['size','大小'],['cache','暫存']];
  const s={title:'應用程式',sub:'',
    mount:e=>{el=e;load();},
    resume:()=>{if(queue.length){const p=queue.shift();call('uninstall',{pkg:p});return;}load();},
    back:()=>{if(multi){multi=false;sel.clear();draw();return true;}return false;}};
  async function load(){try{data=await call('apps');}catch(e){U.toast(e.message);return;}const list=data.list.filter(a=>!a.self);setSub(s,U.num(list.length)+' 個');draw();}
  function sorted(){const l=data.list.filter(a=>!a.self);const col=new Intl.Collator('zh-Hant');
    return l.sort((a,b)=>sort==='name'?col.compare(a.name,b.name):sort==='size'?b.size-a.size:sort==='cache'?b.cache-a.cache:b.installed-a.installed);}
  function draw(){
    if(!data){el.innerHTML='<div class="page"><div class="ex-empty">讀取中…</div></div>';return;}
    const l=sorted(); const tot=l.reduce((a,x)=>a+x.size,0), cache=l.reduce((a,x)=>a+Math.max(0,x.cache),0);
    const stat=(ic,k,lab,v)=>'<div class="stat">'+U.bubble(ic,k,36,19)+'<span class="tx"><span>'+lab+'</span><span style="color:var(--'+k+'-t)">'+v+'</span></span></div>';
    const tags=a=>'<span class="k-y">總計 '+U.size(a.size)+'</span>'+(a.cache>=0?'<span style="background:#fdf1e0;color:#b45a12">暫存 '+U.size(a.cache)+'</span>':'');
    el.innerHTML='<div class="page">'+
      '<div class="glass" style="border-radius:24px;padding:10px 14px;display:flex;gap:10px">'+stat('app','y','佔用空間',data.usage?U.size(tot):'需開權限')+stat('broom','o','App 暫存',data.usage?U.size(cache):'需開權限')+'</div>'+
      (data.usage?'':'<div class="banner">'+U.ic('broom','#8f5f10',18)+'<span style="flex:1">開啟「使用情形存取權」才能算出各 App 大小與暫存</span><button class="btn pri" data-a="usage">開啟</button></div>')+
      '<div style="display:flex;gap:8px;align-items:center"><button class="btn out" data-a="sort" style="height:38px;flex:1;min-width:0">'+U.ic('sort','#0f6f5f',18)+'<span class="ell">排序：'+SORT.find(x=>x[0]===sort)[1]+(sort==='name'?' ↑':' ↓')+' ▾</span></button><button class="btn out'+(multi?' on':'')+'" data-a="multi" style="height:38px;width:64px">多選</button></div>'+
      (multi?'<div class="ex-batch"><span>已選 '+sel.size+' 個</span><button data-a="all">全選</button><button data-a="cancel">取消多選</button></div>':'<span class="note">按卡片進入 App 資訊頁可清除該 App 暫存；按「移除」後由手機確認。</span>')+
      l.map(a=>'<div class="appcard glass'+(sel.has(a.pkg)?' sel':'')+'" data-p="'+U.esc(a.pkg)+'">'+(multi?'<span class="chk" style="'+(sel.has(a.pkg)?'background:var(--teal);border-color:var(--teal)':'')+'">'+(sel.has(a.pkg)?U.ic('check','#FFFFFF',14,3):'')+'</span>':'')+'<img loading="lazy" src="/icon?pkg='+enc(a.pkg)+'" alt=""><span class="tx"><span class="an">'+U.esc(a.name)+'</span><span class="mut" style="font-size:11px">安裝 '+U.dt(a.installed)+'</span><span class="tags">'+tags(a)+'</span></span>'+(multi?'':'<button class="btn k-r" data-u="'+U.esc(a.pkg)+'" style="height:40px;width:64px;flex-shrink:0">移除</button>')+'</div>').join('')+
      (multi?'<div style="position:sticky;bottom:0;padding:8px;border-radius:24px" class="glass"><button class="btn k-r" data-a="batchu" style="width:100%"'+(sel.size?'':' disabled')+'>移除已選的 '+sel.size+' 個 App</button></div>':'')+
    '</div>';
    el.querySelector('.page').onclick=onClick;
  }
  function onClick(e){
    const u=e.target.closest('[data-u]'); if(u){e.stopPropagation();call('uninstall',{pkg:u.dataset.u});return;}
    const a=e.target.closest('[data-a]');
    if(a){const k=a.dataset.a;
      if(k==='usage')call('reqUsage');
      else if(k==='multi'){multi=!multi;sel.clear();draw();}
      else if(k==='cancel'){multi=false;sel.clear();draw();}
      else if(k==='all'){const l=sorted();if(sel.size===l.length)sel.clear();else l.forEach(x=>sel.add(x.pkg));draw();}
      else if(k==='batchu'){queue=[...sel];multi=false;sel.clear();const p=queue.shift();if(p)call('uninstall',{pkg:p});}
      else if(k==='sort'){const sh=U.sheet('<h3>'+U.ic('sort','#0f6f5f',20)+'排序</h3><div class="grid4">'+SORT.map(x=>'<button class="opt'+(x[0]===sort?' on':'')+'" data-s="'+x[0]+'">'+x[1]+'</button>').join('')+'</div>');
        sh.node.onclick=ev=>{const b=ev.target.closest('[data-s]');if(b){sort=b.dataset.s;sh.close();draw();}};}
      return;}
    const c=e.target.closest('[data-p]'); if(!c)return;
    if(multi){const p=c.dataset.p;sel.has(p)?sel.delete(p):sel.add(p);draw();return;}
    call('appSettings',{pkg:c.dataset.p});
  }
  return s;
}

// ---------- QR Code ----------
async function scanQR(){
  let r; try{r=await call('scanQR');}catch(e){if(!isCancel(e))U.toast('無法掃描：'+e.message);return;}
  const url=r.url||(/^https?:\/\//i.test(r.text)?r.text:'');
  const sh=U.sheet('<h3>'+U.ic('qr','#5f3dc4',20)+'掃描結果</h3><div class="qrbox">'+U.esc(r.text)+'</div><div class="grid3"><button class="btn k-c" data-a="copy">複製</button>'+(url?'<button class="btn k-g" data-a="open">開啟連結</button>':'<span></span>')+'<button class="btn k-p" data-a="again">再掃一次</button></div>');
  sh.node.onclick=e=>{const a=e.target.closest('[data-a]');if(!a)return;
    if(a.dataset.a==='copy'){call('copyText',{text:r.text});U.toast('已複製');}
    else if(a.dataset.a==='open'){location.href=url;}
    else if(a.dataset.a==='again'){sh.close();scanQR();}};
}

// ---------- 快速拍照記錄 ----------
function recordsSource(){
  const base=phoneSource(SHOT_DIR,'快速拍照記錄');
  const s=Object.assign({},base,{
    list:p=>p===SHOT_DIR?call('records'):base.list(p),
    delete:async ps=>{const all=[];ps.forEach(p=>{all.push(p);all.push(p.replace(/\.[^./]+$/,'.txt'));});return call('delete',{paths:all.filter((x,i)=>all.indexOf(x)===i)}).catch(async()=>{for(const p of ps){await call('delete',{paths:[p]});try{await call('delete',{paths:[p.replace(/\.[^./]+$/,'.txt')]});}catch(e){}}});},
    actions:[{label:'拍照',pri:true,need:'none',run:(sel,ex)=>quickShot(ex)},{label:'備註',k:'b',need:'one',run:async(sel,ex)=>{const n=await U.prompt('備註',sel[0].note||'','儲存',true);if(n==null)return;await call('saveNote',{path:sel[0].path,text:n});ex.refresh();}}].concat(base.actions)
  });
  return s;
}
async function quickShot(ex){
  let f; try{f=await call('shot');}catch(e){if(!isCancel(e))U.toast(e.message);return;}
  const n=await U.prompt('替這張照片加備註（可不填）','','儲存',true);
  if(n&&n.trim())await call('saveNote',{path:f.path,text:n.trim()});
  U.toast('已存到 圖片 › Surge快速記錄');
  if(ex){ex.refresh();return;}
  openExplorer('快速拍照記錄','',recordsSource(),{prefsKey:'records',view:'content'});
}


// ---------- 私密（手機、電腦互通：好友、聊天、傳檔案） ----------
let pvActive=false,pvHost=null;
const pvGear=$('#pv-gear');
function pvMakeHost(info){
  const furl=p=>'https://'+location.host+'/file?path='+enc(p);
  const b64=buf=>{const u=new Uint8Array(buf);let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode.apply(null,u.subarray(i,i+8192));return btoa(s);};
  return {deviceId:async()=>info.id,deviceName:()=>info.name||'手機',version:info.version||'',saveDirLabel:'Download › Surge',
    readChunk:async(f,off,len)=>{const r=await fetch(furl(f.path),{headers:{Range:'bytes='+off+'-'+(off+len-1)}});const b=await r.arrayBuffer();return b.byteLength>len?b.slice(off,off+len):b;},
    pickFiles:()=>new Promise(res=>{let done=false;
      const src=phoneSource(ROOT,'選擇要傳送的檔案',{actions:[{label:'傳送',pri:true,need:'file',run:sel=>{done=true;pop();res(sel.filter(e=>!e.dir).map(e=>({name:e.name,size:e.size,path:e.path})));}}]});
      const scr=explorerScreen('選擇要傳送的檔案','',src,{multi:true});const od=scr.destroy;scr.destroy=()=>{if(od)od();if(!done)res([]);};push(scr);}),
    saveWrite:(h,buf,first,name)=>call('pvSave',{h:h||'',b64:b64(buf),first:!!first,name}),
    saveClose:h=>call('pvClose',{h}),
    fileUrl:furl,thumbUrl:p=>'https://'+location.host+'/thumb?path='+enc(p),
    removeFile:p=>call('pvRemove',{path:p}).catch(()=>{}),openFile:p=>call('open',{path:p}).catch(er=>U.toast(er.message)),
    mail:u=>call('pvMail',{url:u}).catch(er=>U.toast(er.message)),
    setActive:on=>{pvActive=on;if(on)call('serverInfo').then(i=>{if(i.on)call('serverStop');}).catch(()=>{});},
    callAudio:(on,spk,name)=>{call('pvCall',{on:!!on,spk:!!spk,name:name||''}).catch(()=>{});},
    openAlbum:(t,sub,list)=>{list.forEach(e=>{e.loc=e.path.slice(0,e.path.lastIndexOf('/')).replace(ROOT,'內部儲存');});
      const src=listSource(t+' '+U.num(list.length)+' 個',async()=>list,{can:{rename:false}});
      src.delete=async ps=>{await phoneSource(ROOT).delete(ps);const g=new Set(ps);list=list.filter(e=>!g.has(e.path));};
      src.move=async(ps,d,m)=>{await phoneSource(ROOT).move(ps,d,m);const g=new Set(ps);list=list.filter(e=>!g.has(e.path));};
      openExplorer(t,sub,src,{prefsKey:'pv-album',view:'md',after:ex=>{ex.pref.sort='mtime';ex.pref.dir=-1;ex.svLabels();ex.render();}});}};
}
// 一開 Surge 就在背景載入私密（不顯示），依「我的狀態」決定投影能不能用
let pvBooting=null;
function pvBoot(){if(!pvBooting)pvBooting=(async()=>{let info={};try{info=await call('pvDevice');}catch(e){}pvHost=pvMakeHost(info);
  const hid=document.createElement('div');hid.style.display='none';document.body.appendChild(hid);SPrivate.init(pvHost,hid,{gear:false,base:''});})();return pvBooting;}
function pvScreen(){
  return {title:'Surge',sub:'私密',
    mount:async(el)=>{el.innerHTML='<div style="flex:1;min-height:0;display:flex;flex-direction:column"></div>';
      await pvBoot();SPrivate.init(pvHost,el.firstChild,{gear:false,base:''});},
    back:()=>SPrivate.back()};
}
pvGear.innerHTML='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5f3dc4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/></svg>';
pvGear.addEventListener('click',()=>{if(tab==='pv'){while(stack.length>1)pop();SPrivate.openSettings();}});

// ---------- 啟動 ----------
let pickMode=false;
async function boot(){
  let li={};try{li=JSON.parse(N.launchInfo());}catch(e){}
  pickMode=!!li.pick;
  if(pickMode){$('#nav').classList.add('hidden');await refreshPerm();
    stack=[];push(perm.allFiles?explorerScreen('選擇檔案','',phoneSource(ROOT),{}):{title:'Surge',sub:'',mount:(el,scr)=>{scr.resume=permCard(el,()=>location.reload());}});return;}
  switchTab(li.path?'files':'opt');
  pvBoot().catch(()=>{});
  setTimeout(guAuto,3000);
  if(li.path)openExplorer('檔案管理','',phoneSource(ROOT),{path:li.path});
}
// 線上更新：新的畫面檔已下載好
on('apkReady',async d=>{if(!await U.confirmBox('Surge 新版 '+(d&&d.version||'')+' 已下載好','要現在安裝嗎？會跳出手機的安裝畫面，按「安裝」就好；第一次會先開設定頁，請允許 Surge 安裝應用程式，回到 Surge 會自動接著安裝。','立即安裝'))return;try{const r=await call('installApk');if(r==='none')U.toast('找不到下載好的安裝檔，下次開啟會重新下載');}catch(er){U.toast(er.message||String(er));}});
on('updateReady',async d=>{if(await U.confirmBox('Surge 已更新到 '+(d&&d.version||'新版'),'新的畫面與功能已下載好，要現在套用嗎？畫面會重新載入；也可以等下次開啟 Surge 再套用。','立即套用'))call('applyUpdate');});
on('launch',d=>{if(d&&d.path){if(tab!=='files')switchTab('files');openExplorer('檔案管理','',phoneSource(ROOT),{path:d.path});}});
boot();
})();
