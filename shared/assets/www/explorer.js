/* Surge 共用檔案總管元件：手機檔案、電腦檔案、分類、遠端都用同一套（檢視、排序、搜尋、多選、批次） */
(function(){
const U=window.SUI;
const VIEWS=[['xl','超大圖示','big'],['lg','大圖示','thumb'],['md','中圖示','thumb'],['sm','小圖示','oth'],['list','清單','doc'],['detail','詳細資料','view'],['tiles','並排','dup'],['content','內容','img']];
const SORTS=[['name','名稱'],['mtime','修改日期'],['type','類型'],['size','大小']];
const PREFS={}; // 只存在記憶體，不寫進裝置
const CHUNK=160;

function Explorer(host,opt){
  this.host=host; this.opt=opt; this.src=opt.source;
  const p=PREFS[opt.prefsKey||'def']||{sort:'mtime',dir:-1,view:opt.defaultView||'list'};
  PREFS[opt.prefsKey||'def']=p; this.pref=p;
  this.path=opt.path!=null?opt.path:this.src.root; this.entries=[]; this.shown=[]; this.sel=new Set(); this.multi=!!opt.multi; this.q=''; this.deep=null; this.anchor=-1;
  this.build(); this.load();
}
Explorer.prototype.build=function(){
  const o=this.opt;
  this.host.innerHTML='';
  const ex=U.el('<div class="ex"></div>'); this.ex=ex; this.host.appendChild(ex);
  const SV='<div class="ex-sv"><button class="btn out sort" data-a="sortv"></button><button class="btn out view" data-a="sortv2"></button><button class="btn out multi" data-a="multi" aria-pressed="false">多選</button></div>';
  // 電腦端：第一排是功能鈕＋右邊排序、檢視、多選；第二排是返回、路徑、搜尋框
  ex.innerHTML=(o.desktop?'<div class="ex-row1"><div class="ex-acts glass"></div>'+SV+'</div>':'')+'<div class="ex-top">'+
    (o.desktop?'':SV)+
    '<div class="ex-batch hidden"><span></span><button data-a="all">全選</button><button data-a="cancel">取消多選</button></div>'+
    (o.desktop?
    '<div class="ex-path"><button class="ex-up" data-a="up" aria-label="上一層">'+U.ic('up','#5e4a3e',20)+'</button><div class="ex-crumbs"></div></div>'+
    '<label class="ex-search">'+U.ic('search','#7d6b5f',18)+'<input type="search" placeholder="搜尋這裡的檔案" aria-label="搜尋這裡的檔案" enterkeyhint="search"></label>'
    :
    '<div class="ex-path"><button class="ex-up" data-a="up" aria-label="上一層">'+U.ic('up','#5e4a3e',20)+'</button><div class="ex-crumbs"></div>'+
    '<label class="ex-search">'+U.ic('search','#7d6b5f',18)+'<input type="search" placeholder="搜尋這裡的檔案" aria-label="搜尋這裡的檔案" enterkeyhint="search"></label>'+
    '<button class="ex-sbtn" data-a="sfind" aria-label="搜尋這裡的檔案">'+U.ic('search','#5e4a3e',20)+'</button></div>')+
  '</div><div class="ex-body"></div>'+(o.desktop?'':'<div class="ex-acts glass"></div>');
  this.body=ex.querySelector('.ex-body'); this.crumbs=ex.querySelector('.ex-crumbs'); this.batch=ex.querySelector('.ex-batch'); this.acts=ex.querySelector('.ex-acts');
  this.search=ex.querySelector('.ex-search input');
  // 手機選檔案（src.picking）：已選、全選、取消多選、選取收成最下面一列，中間留給檔案
  if(!o.desktop&&this.src.picking){this.batch.classList.add('ex-pick');this.batch.appendChild(U.el('<button class="btn pri" data-a="ok">選取</button>'));ex.insertBefore(this.batch,this.acts);}
  ex.addEventListener('click',e=>{const a=e.target.closest('.ex-top [data-a],.ex-sv [data-a],.ex-batch [data-a]');if(!a)return;
    const k=a.dataset.a; if(k==='sortv'||k==='sortv2')this.svSheet(); else if(k==='multi')this.setMulti(!this.multi); else if(k==='all')this.selectAll(); else if(k==='cancel')this.setMulti(false); else if(k==='ok'){const x=(this.src.actions||[])[0];if(x)x.run(this.selected(),this);} else if(k==='up')this.up(); else if(k==='sfind')this.toggleFind();});
  this.crumbs.addEventListener('click',e=>{const a=e.target.closest('a[data-p]');if(a)this.go(a.dataset.p);});
  let st; this.search.addEventListener('input',()=>{clearTimeout(st);st=setTimeout(()=>{this.q=this.search.value.trim();this.deep=null;this.render();},150);});
  if(!o.desktop)this.search.addEventListener('blur',()=>{if(!this.search.value.trim())this.ex.classList.remove('sopen');});
  this.search.addEventListener('keydown',e=>{if(e.key!=='Enter')return;
    // 電腦端：中文輸入法選字確認的 Enter 不算搜尋；搜尋用框裡現在的字
    if(this.opt.desktop){if(e.isComposing||e.keyCode===229)return;clearTimeout(st);this.q=this.search.value.trim();}
    if(this.q&&this.src.search)this.deepSearch();});
  this.acts.addEventListener('click',e=>{const b=e.target.closest('button[data-i]');if(b&&!b.disabled)this.doAct(+b.dataset.i);});
  this.body.addEventListener('click',e=>this.onItem(e,false));
  this.body.addEventListener('dblclick',e=>this.onItem(e,true));
  this.body.addEventListener('contextmenu',e=>{const it=e.target.closest('[data-ix]');if(it&&!this.opt.desktop){e.preventDefault();}});
  let lp; this.body.addEventListener('touchstart',e=>{const it=e.target.closest('[data-ix]');if(!it)return;lp=setTimeout(()=>{lp=null;this.longPress(+it.dataset.ix);},520);},{passive:true});
  const cancelLp=()=>{if(lp){clearTimeout(lp);lp=null;}};
  this.body.addEventListener('touchend',e=>{if(lp===null){e.preventDefault();lp=undefined;}else cancelLp();});
  this.body.addEventListener('touchmove',cancelLp,{passive:true});
  this.body.addEventListener('scroll',()=>{if(this.body.scrollTop+this.body.clientHeight>this.body.scrollHeight-600)this.more();});
  if(this.opt.desktop){
    this.keyH=e=>{const ae=document.activeElement;if(!this.ex.isConnected||U.layerCount()||ae===this.search||(ae&&(ae.tagName==='INPUT'||ae.tagName==='TEXTAREA'||ae.isContentEditable)))return;
      if(e.key==='Delete'){e.preventDefault();this.actDelete();}
      else if(e.key==='F2'){e.preventDefault();this.actRename();}
      else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){e.preventDefault();this.selectAll();}
      else if(e.key==='F5'){e.preventDefault();this.load();}
      else if(e.key==='Enter'&&this.sel.size===1){const p=[...this.sel][0];const en=this.shown.find(x=>x.path===p);if(en)this.openEntry(en);}};
    document.addEventListener('keydown',this.keyH);
    // 滑鼠側邊的「返回」鍵：回上一層（只作用在現在看得到的檔案總管）
    this.mouseH=e=>{if(e.button!==3)return;e.preventDefault();if(e.type!=='mouseup')return;if(!this.ex.isConnected||!this.ex.offsetParent||U.layerCount())return;this.back();};
    document.addEventListener('mousedown',this.mouseH);document.addEventListener('mouseup',this.mouseH);
    this.initMouse();
  }
  this.svLabels();
};
Explorer.prototype.destroy=function(){if(this.keyH)document.removeEventListener('keydown',this.keyH);if(this.mouseH){document.removeEventListener('mousedown',this.mouseH);document.removeEventListener('mouseup',this.mouseH);}};
Explorer.prototype.svLabels=function(){
  const s=SORTS.find(x=>x[0]===this.pref.sort)[1], v=VIEWS.find(x=>x[0]===this.pref.view)[1];
  const b=this.ex.querySelectorAll('.ex-sv .btn');
  b[0].innerHTML=U.ic('sort','#0f6f5f',16)+'<span class="ell">排序：'+s+' '+(this.pref.dir<0?'↓':'↑')+' ▾</span>';
  b[1].innerHTML=U.ic('view','#5f3dc4',16)+'<span class="ell">檢視：'+v+' ▾</span>';
};
Explorer.prototype.svSheet=function(){
  const so=SORTS.map(s=>'<button class="opt'+(s[0]===this.pref.sort?' on':'')+'" data-s="'+s[0]+'">'+s[1]+'</button>').join('');
  const asc=this.pref.sort==='name'||this.pref.sort==='type'?['由 A 到 Z ↑','由 Z 到 A ↓']:this.pref.sort==='size'?['由小到大 ↑','由大到小 ↓']:['由舊到新 ↑','由新到舊 ↓'];
  const vw=VIEWS.map(v=>'<button class="vopt'+(v[0]===this.pref.view?' on':'')+'" data-v="'+v[0]+'">'+U.ic(v[2],v[0]===this.pref.view?'#FFFFFF':'#5f3dc4',20)+v[1]+'</button>').join('');
  const sh=U.sheet('<h3>'+U.ic('sort','#0f6f5f',20)+'排序</h3><div class="grid4">'+so+'</div><div class="grid2"><button class="opt'+(this.pref.dir>0?' on':'')+'" data-d="1">'+asc[0]+'</button><button class="opt'+(this.pref.dir<0?' on':'')+'" data-d="-1">'+asc[1]+'</button></div><h3>'+U.ic('view','#5f3dc4',20)+'檢視</h3><div class="grid4">'+vw+'</div>');
  sh.node.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
    if(b.dataset.s){this.pref.sort=b.dataset.s;this.pref.dir=(b.dataset.s==='name'||b.dataset.s==='type')?1:-1;}
    else if(b.dataset.d)this.pref.dir=+b.dataset.d;
    else if(b.dataset.v)this.pref.view=b.dataset.v;
    sh.close();this.svLabels();this.render();});
};
Explorer.prototype.toggleFind=function(){const on=!this.ex.classList.contains('sopen');
  if(on){this.ex.classList.add('sopen');this.search.focus();}
  else{this.ex.classList.remove('sopen');if(this.search.value){this.search.value='';this.q='';this.deep=null;this.render();}}};
Explorer.prototype.setMulti=function(on){this.multi=on;if(!on)this.sel.clear();this.ex.classList.toggle('multi',on);const b=this.ex.querySelector('.ex-sv .multi');b.classList.toggle('on',on);b.setAttribute('aria-pressed',on);this.render(true);};
Explorer.prototype.selectAll=function(){const all=this.shown.length&&this.shown.every(e=>this.sel.has(e.path));this.sel.clear();if(!all)this.shown.forEach(e=>this.sel.add(e.path));this.paintSel();};
Explorer.prototype.up=function(){if(this.deep){this.deep=null;this.render();return true;}const p=this.src.parent(this.path);if(p==null)return false;this.go(p);return true;};
Explorer.prototype.back=function(){if(this.multi&&!this.opt.desktop&&!this.q&&!this.deep&&this.path!==this.src.root&&this.up())return true;if(this.multi||this.sel.size){this.setMulti(false);return true;}if(this.q||this.deep){this.search.value='';this.q='';this.deep=null;this.render();return true;}return this.up();};
Explorer.prototype.go=function(p){this.path=p;this.sel.clear();this.q='';this.deep=null;this.search.value='';this.load();if(this.opt.onPath)this.opt.onPath(p);};
Explorer.prototype.load=async function(keepScroll){
  const path=this.path, st=keepScroll?this.body.scrollTop:0;
  this.renderCrumbs(); this.body.innerHTML='<div class="ex-empty"><span class="spin" style="display:inline-block"></span></div>';
  try{const es=await this.src.list(path);if(path!==this.path)return;this.entries=es||[];}
  catch(e){if(path!==this.path)return;this.entries=[];this.body.innerHTML='<div class="ex-empty">'+U.esc(e.message||e)+'</div>';this.renderActs();return;}
  this.render(); if(st)this.body.scrollTop=st;
};
Explorer.prototype.deepSearch=async function(){
  const done=U.busy('搜尋中…'), my=this.searchSeq=(this.searchSeq||0)+1, q=this.q;
  let r=null;try{r=await this.src.search(this.path,q);}catch(e){U.toast(e.message||String(e));}
  done();
  // 被新的搜尋取代的那次，不顯示結果
  if(this.opt.desktop&&(my!==this.searchSeq||q!==this.q))return;
  this.deep=r; this.render();
};
Explorer.prototype.renderCrumbs=function(){
  const cs=this.src.crumbs(this.path);
  this.crumbs.innerHTML=cs.map((c,i)=>(i?'<i>›</i>':'')+'<a data-p="'+U.esc(c.path)+'">'+U.esc(c.label)+'</a>').join('');
  this.crumbs.scrollLeft=this.crumbs.scrollWidth;
  this.ex.querySelector('.ex-up').disabled=this.src.parent(this.path)==null;
};
Explorer.prototype.sorted=function(list){
  const k=this.pref.sort,d=this.pref.dir;
  const col=new Intl.Collator('zh-Hant',{numeric:true,sensitivity:'base'});
  return list.slice().sort((a,b)=>{
    // 分組清單（例如重複檔案）：先照組別順序，同一組裡再照選的排序
    if(a.grp!=null&&b.grp!=null&&a.grp!==b.grp)return a.grp-b.grp;
    if(a.dir!==b.dir)return a.dir?-1:1;
    let r=0;
    if(k==='name')r=col.compare(a.name,b.name);
    else if(k==='mtime')r=(a.mtime||0)-(b.mtime||0);
    else if(k==='size')r=(a.dir?(a.count||0):(a.size||0))-(b.dir?(b.count||0):(b.size||0));
    else if(k==='type'){r=col.compare(a.type||'',b.type||'');if(!r)r=col.compare(ext(a.name),ext(b.name));}
    if(!r)r=col.compare(a.name,b.name)*(k==='name'?1:d);
    return r*d;});
};
function ext(n){const i=n.lastIndexOf('.');return i>0?n.slice(i+1).toLowerCase():'';}
/**
 * 電腦端滑鼠：空白處按住拖出方框圈選；按住已選（或任一）項目拖到資料夾、路徑上的某一層或「上一層」鈕，就搬移過去
 */
Explorer.prototype.initMouse=function(){
  const body=this.body;let st=null;this.noClick=false;
  const okMove=()=>{const c=(this.src.can||{}).move;return !this.opt.pick&&this.src.move&&(typeof c==='function'?c(this.path):!!c)&&this.src.dragMove!==false;};
  const allow=t=>t!=null&&t!==''&&t!==this.path&&!this.sel.has(t)&&(!this.src.canDrop||this.src.canDrop(t))&&![...this.sel].some(p=>t===p||t.startsWith(p+(this.src.sep||'\\'))||t.startsWith(p+'/'));
  const pos=e=>{const r=body.getBoundingClientRect();return {x:e.clientX-r.left+body.scrollLeft,y:e.clientY-r.top+body.scrollTop};};
  const targetAt=e=>{const n=document.elementFromPoint(e.clientX,e.clientY);if(!n)return null;
    const it=n.closest('.ex-body [data-ix]');if(it&&this.ex.contains(it)){const en=this.shown[+it.dataset.ix];return en&&en.dir?{node:it,path:en.path,label:en.name}:null;}
    const a=n.closest('.ex-crumbs a[data-p]');if(a&&this.ex.contains(a))return {node:a,path:a.dataset.p,label:a.textContent};
    const up=n.closest('.ex-up');if(up&&this.ex.contains(up)){const pp=this.src.parent?this.src.parent(this.path):null;return pp!=null?{node:up,path:pp,label:'上一層'}:null;}
    return null;};
  const clearHot=()=>{this.ex.querySelectorAll('.ex-hot').forEach(n=>n.classList.remove('ex-hot'));};
  let scrollT=null;
  const autoScroll=e=>{const r=body.getBoundingClientRect();const d=e.clientY<r.top+30?-18:e.clientY>r.bottom-30?18:0;clearInterval(scrollT);scrollT=null;if(d)scrollT=setInterval(()=>{body.scrollTop+=d;if(st&&st.mode==='band')band(st.last);},30);};
  const band=e=>{st.last=e;const p=pos(e),x1=Math.min(p.x,st.p.x),y1=Math.min(p.y,st.p.y),x2=Math.max(p.x,st.p.x),y2=Math.max(p.y,st.p.y);
    Object.assign(st.box.style,{left:x1+'px',top:y1+'px',width:(x2-x1)+'px',height:(y2-y1)+'px'});
    const r=body.getBoundingClientRect(),ox=r.left-body.scrollLeft,oy=r.top-body.scrollTop;
    this.sel=new Set(st.keep);
    body.querySelectorAll('[data-ix]').forEach(n=>{const b=n.getBoundingClientRect(),bx=b.left-ox,by=b.top-oy;if(bx<x2&&bx+b.width>x1&&by<y2&&by+b.height>y1)this.sel.add(n.dataset.p);});
    this.paintSel();};
  const move=e=>{if(!st)return;
    if(!st.on){if(Math.abs(e.clientX-st.x)+Math.abs(e.clientY-st.y)<6)return;st.on=true;
      if(st.mode==='band'){st.box=U.el('<div class="ex-band"></div>');body.appendChild(st.box);}
      else{if(!this.sel.has(st.path)){this.sel.clear();this.sel.add(st.path);st.repaint=true;
          // 先只標示選取，不跳出上方「已選」列，免得畫面往下移、拖的目標跑掉
          body.querySelectorAll('[data-ix]').forEach(n=>n.classList.toggle('sel',this.sel.has(n.dataset.p)));}
        st.ghost=U.el('<div class="ex-ghost"></div>');document.body.appendChild(st.ghost);this.ex.classList.add('ex-dragging');}}
    if(st.mode==='band'){band(e);autoScroll(e);return;}
    clearHot();const t=targetAt(e);st.t=t&&allow(t.path)?t:null;if(st.t)st.t.node.classList.add('ex-hot');
    st.ghost.textContent=(st.t?'搬移到「'+st.t.label+'」｜':'')+U.num(this.sel.size)+' 個項目';
    Object.assign(st.ghost.style,{left:(e.clientX+14)+'px',top:(e.clientY+12)+'px'});
    autoScroll(e);};
  const up=e=>{if(!st)return;const s=st;st=null;clearInterval(scrollT);scrollT=null;
    document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',up);
    if(!s.on)return;this.noClick=true;setTimeout(()=>{this.noClick=false;},0);
    if(s.box)s.box.remove();if(s.ghost)s.ghost.remove();clearHot();this.ex.classList.remove('ex-dragging');if(s.repaint)this.paintSel();
    if(s.mode==='drag'&&s.t){const items=this.selected();if(items.length)this.xfer(true,items.map(x=>x.path),s.t.path);}};
  body.addEventListener('mousedown',e=>{if(e.button!==0||U.layerCount())return;
    if(e.target.closest('.hd,a,button,input'))return;
    let it=e.target.closest('[data-ix]');
    // 詳細資料、清單這類整行的檢視：按在名稱（圖示、檔名）上是拖曳，按在同一行的其他空白處是圈選（同 Windows）
    if(it&&it.classList.contains('row')&&!e.target.closest('.nmc,.thumb,.tx,.chk'))it=null;
    if(it){if(!okMove()||e.shiftKey||e.ctrlKey||e.metaKey)return;e.preventDefault();st={mode:'drag',x:e.clientX,y:e.clientY,path:it.dataset.p};}
    else{if(e.offsetX>body.clientWidth&&e.target===body)return;e.preventDefault();
      st={mode:'band',x:e.clientX,y:e.clientY,p:pos(e),keep:(e.ctrlKey||e.metaKey||this.multi)?new Set(this.sel):new Set()};
      if(!e.ctrlKey&&!e.metaKey&&!this.multi&&this.sel.size){this.sel.clear();this.paintSel();}}
    document.addEventListener('mousemove',move);document.addEventListener('mouseup',up);});
};
Explorer.prototype.render=function(keepScroll){
  let list=this.deep||this.entries;
  if(this.q&&!this.deep){const q=this.q.toLowerCase();list=list.filter(e=>e.name.toLowerCase().includes(q));}
  this.shown=this.sorted(list);
  for(const p of [...this.sel]) if(!this.shown.some(e=>e.path===p)) this.sel.delete(p);
  const st=keepScroll?this.body.scrollTop:0;
  this.body.innerHTML=''; this.cursor=0; this.wrap=null;
  if(!this.shown.length){this.body.innerHTML='<div class="ex-empty">'+(this.q?'這裡找不到符合的檔案'+(this.src.search&&!this.deep?(this.src.searchHint||'，按搜尋鍵可找子資料夾'):''):'這個資料夾是空的')+'</div>';this.paintSel();return;}
  const v=this.pref.view, wide=this.opt.desktop&&this.body.clientWidth>700;
  const cls={xl:'g xl',lg:'g lg',md:'g md',sm:'g sm',list:'l',content:'l content',detail:'d'+(wide?' wide':''),tiles:'t'}[v];
  this.wrap=U.el('<div class="'+cls+'"></div>');
  if(v==='detail'){const ar=k=>this.pref.sort===k?(this.pref.dir<0?' ↓':' ↑'):'';
    const hd=U.el('<div class="hd"><span class="c0"></span><span data-s="name">名稱'+ar('name')+'</span><span data-s="mtime">修改日期'+ar('mtime')+'</span>'+(wide?'<span data-s="type">類型'+ar('type')+'</span>':'')+'<span data-s="size">大小'+ar('size')+'</span></div>');
    if(!wide)hd.querySelector('[data-s="mtime"]').textContent='修改日期'+ar('mtime');
    hd.addEventListener('click',e=>{const s=e.target.closest('[data-s]');if(!s)return;e.stopPropagation();if(this.pref.sort===s.dataset.s)this.pref.dir*=-1;else{this.pref.sort=s.dataset.s;this.pref.dir=(s.dataset.s==='name'||s.dataset.s==='type')?1:-1;}this.svLabels();this.render(true);});
    this.wrap.appendChild(hd);}
  this.body.appendChild(this.wrap);
  this.body.appendChild(U.el('<div class="ex-info"></div>'));
  this.more();
  while(st&&this.body.scrollHeight<st+this.body.clientHeight&&this.cursor<this.shown.length)this.more();
  if(st)this.body.scrollTop=st;
  this.paintSel();
};
Explorer.prototype.more=function(){
  if(!this.wrap||this.cursor>=this.shown.length)return;
  const end=Math.min(this.shown.length,this.cursor+CHUNK); let h='';
  for(let i=this.cursor;i<end;i++){const e=this.shown[i];
    if(e.grp!=null&&(i===0||this.shown[i-1].grp!==e.grp))h+='<div class="ex-grp">'+U.esc(e.grpTitle||'')+'</div>';
    h+=this.itemHtml(e,i);}
  this.wrap.insertAdjacentHTML('beforeend',h); this.cursor=end;
  const info=this.body.querySelector('.ex-info');
  const nd=this.shown.filter(e=>e.dir).length, nf=this.shown.length-nd;
  info.textContent=(this.deep?'在這裡和子資料夾找到 ':'')+'共 '+U.num(this.shown.length)+' 個項目'+(nd&&nf?'（資料夾 '+U.num(nd)+'、檔案 '+U.num(nf)+'）':'');
};
Explorer.prototype.thumbHtml=function(e,size){
  const t=U.TYPE[e.dir?'folder':(e.type||'other')]||U.TYPE.other;
  const url=!e.dir&&this.src.thumb?this.src.thumb(e):null;
  const b=U.bubble(t[0],t[1],size,Math.round(size*.52));
  if(url)return '<span class="thumb"><img loading="lazy" src="'+U.esc(url)+'" alt="" onerror="this.parentNode.innerHTML=this.parentNode.dataset.f" ></span>';
  return '<span class="thumb">'+b+'</span>';
};
Explorer.prototype.itemHtml=function(e,i){
  const v=this.pref.view, t=U.TYPE[e.dir?'folder':(e.type||'other')]||U.TYPE.other;
  const sz=e.dir?(e.count!=null?U.num(e.count)+' 個':''):U.size(e.size);
  const ck='<span class="chk">'+U.ic('check','#FFFFFF',14,3)+'</span>';
  const bsz={xl:64,lg:44,md:40,sm:34,list:30,content:44,detail:24,tiles:30}[v];
  const fb=U.bubble(t[0],t[1],bsz,Math.round(bsz*.52));
  const th=this.thumbHtml(e,bsz).replace('<span class="thumb">','<span class="thumb" data-f="'+U.esc(fb)+'">');
  const note=e.note?'<span class="meta">'+U.esc(e.note)+'</span>':'';
  const at='data-ix="'+i+'" data-p="'+U.esc(e.path)+'"';
  if(v==='xl'||v==='lg'||v==='md'||v==='sm')
    return '<div class="it'+(e.dir?' dir':'')+'" '+at+'><span class="ck">'+ck+'</span>'+th+'<span class="nm" title="'+U.esc(e.name)+'">'+U.esc(e.name)+'</span><span class="meta"><span>'+U.dt(e.mtime)+'</span><span>'+sz+'</span></span></div>';
  if(v==='detail')
    return '<div class="row it" '+at+'>'+ck+'<span class="nmc">'+fb+'<span class="nm" title="'+U.esc(e.name)+'">'+U.esc(e.name)+'</span></span><span class="c2">'+U.dt(e.mtime)+'</span><span class="c4">'+t[2]+'</span><span class="c3">'+sz+'</span></div>';
  if(v==='tiles')
    return '<div class="it" '+at+'><span class="ck">'+ck+'</span>'+th+'<span class="tx"><span class="nm" title="'+U.esc(e.name)+'">'+U.esc(e.name)+'</span><span class="meta">'+t[2]+'｜'+sz+'</span></span></div>';
  if(v==='content')
    return '<div class="row it" '+at+'>'+ck+th+'<span class="tx"><span class="nm">'+U.esc(e.name)+'</span><span class="meta">'+t[2]+'｜'+sz+'</span><span class="meta">修改日期 '+U.dt(e.mtime)+'</span>'+(e.loc?'<span class="meta">'+U.esc(e.loc)+'</span>':'')+note+'</span></div>';
  return '<div class="row it" '+at+'>'+ck+th+'<span class="tx"><span class="nm">'+U.esc(e.name)+'</span><span class="meta">'+U.dt(e.mtime)+'｜'+t[2]+'</span>'+note+'</span><span class="sz" style="color:var(--'+t[1]+'-t)">'+sz+'</span></div>';
};
Explorer.prototype.onItem=function(ev,dbl){
  if(!dbl&&this.noClick)return;
  const it=ev.target.closest('[data-ix]'); if(!it)return;
  const i=+it.dataset.ix, e=this.shown[i]; if(!e)return;
  if(this.opt.desktop){
    if(dbl){this.openEntry(e);return;}
    if(this.multi){this.toggle(e.path);this.anchor=i;return;}
    if(ev.shiftKey&&this.anchor>=0){const a=Math.min(this.anchor,i),b=Math.max(this.anchor,i);if(!ev.ctrlKey)this.sel.clear();for(let k=a;k<=b;k++)this.sel.add(this.shown[k].path);this.paintSel();return;}
    if(ev.ctrlKey||ev.metaKey){this.toggle(e.path);this.anchor=i;return;}
    this.sel.clear();this.sel.add(e.path);this.anchor=i;this.paintSel();return;
  }
  if(dbl)return;
  // 手機多選時：點資料夾是打開（點左邊勾選框才是選資料夾），點檔案是勾選
  if(this.multi){if(e.dir&&!ev.target.closest('.chk,.ck')){this.go(e.path);return;}this.toggle(e.path);return;}
  this.openEntry(e);
};
Explorer.prototype.longPress=function(i){const e=this.shown[i];if(!e)return;if(!this.multi)this.setMulti(true);this.sel.add(e.path);this.paintSel();if(navigator.vibrate)navigator.vibrate(18);};
Explorer.prototype.toggle=function(p){if(this.sel.has(p))this.sel.delete(p);else this.sel.add(p);this.paintSel();};
Explorer.prototype.openEntry=function(e){if(e.dir){this.go(e.path);return;}if(this.opt.pick){this.sel.clear();this.sel.add(e.path);this.paintSel();return;}this.src.open(e,this);};
Explorer.prototype.selected=function(){return this.shown.filter(e=>this.sel.has(e.path));};
Explorer.prototype.paintSel=function(){
  this.body.querySelectorAll('[data-ix]').forEach(n=>n.classList.toggle('sel',this.sel.has(n.dataset.p)));
  const s=this.selected(), show=this.multi||s.length>0;
  this.batch.classList.toggle('hidden',!show);
  if(show){const tot=s.reduce((a,e)=>a+(e.dir?0:(e.size||0)),0);this.batch.querySelector('span').textContent='已選 '+U.num(s.length)+' 個'+(tot&&!this.batch.classList.contains('ex-pick')?'｜'+U.size(tot):'');
    const all=this.shown.length&&s.length===this.shown.length;this.batch.querySelector('[data-a="all"]').textContent=all?'全不選':'全選';
    this.batch.querySelector('[data-a="cancel"]').textContent=this.multi?'取消多選':'取消選取';}
  const okb=this.batch.querySelector('[data-a="ok"]');if(okb){okb.disabled=!s.length||s.some(e=>e.dir);}
  this.renderActs();
};
Explorer.prototype.actList=function(){
  const c=this.src.can||{}, path=this.path;
  const a=[];
  const ok=f=>typeof f==='function'?f(path):!!f;
  if(!this.opt.pick){
    a.push({label:'新增資料夾',k:'g',need:'none',run:()=>this.actMkdir(),dis:!ok(c.mkdir)});
    a.push({label:'複製',k:'c',need:'sel',run:()=>this.actCopy(false),dis:!ok(c.copy)});
    a.push({label:'搬移',k:'p',need:'sel',run:()=>this.actCopy(true),dis:!ok(c.move)});
    a.push({label:'改名',k:'y',need:'one',run:()=>this.actRename(),dis:!ok(c.rename)});
    a.push({label:'刪除',k:'r',need:'sel',run:()=>this.actDelete(),dis:!ok(c.delete)});
  }
  (this.src.actions||[]).forEach(x=>a.push(x));
  return a;
};
Explorer.prototype.renderActs=function(){
  if(!this.opt.desktop&&this.src.picking){this.acts.classList.add('hidden');return;}
  const a=this.actList(), n=this.selected().length; this._acts=a;
  const isDis=x=>x.dis||(x.need==='sel'&&!n)||(x.need==='one'&&n!==1)||(x.need==='file'&&(!n||this.selected().some(e=>e.dir)));
  // 手機：沒在多選時只留現在按得了的鈕，收成一列
  const shown=a.map((x,i)=>({x,i})).filter(o=>this.opt.desktop||this.multi||n||!isDis(o.x));
  if(!shown.length){this.acts.classList.add('hidden');return;}
  this.acts.classList.remove('hidden');
  this.acts.style.gridTemplateColumns='repeat('+(this.opt.desktop?Math.min(a.length,8):Math.min(shown.length,3))+',minmax(0,1fr))';
  this.acts.innerHTML=shown.map(({x,i})=>{const dis=isDis(x);
    return '<button class="btn '+(x.pri?'pri':'k-'+x.k)+'" data-i="'+i+'"'+(dis?' disabled':'')+'>'+U.esc(x.label)+'</button>';}).join('');
};
Explorer.prototype.doAct=function(i){const a=this._acts[i];if(a)a.run(this.selected(),this);};
Explorer.prototype.refresh=function(){this.sel.clear();if(this.deep){this.deepSearch();return;}this.load(true);};
Explorer.prototype.wrapOp=async function(msg,fn,okMsg){const done=U.busy(msg);try{await fn();done();if(okMsg)U.toast(okMsg);if(this.multi)this.setMulti(false);this.refresh();}catch(e){done();U.toast(e.message||String(e));this.refresh();}};
Explorer.prototype.actMkdir=async function(){const n=await U.prompt('新增資料夾','新資料夾','新增');if(n==null||!n.trim())return;this.wrapOp('新增中…',()=>this.src.mkdir(this.path,n.trim()),'已新增資料夾');};
Explorer.prototype.actRename=async function(){const s=this.selected();if(s.length!==1)return;if(!((this.src.can||{}).rename))return;const n=await U.prompt('改名',s[0].name,'改名');if(n==null||!n.trim()||n.trim()===s[0].name)return;this.wrapOp('改名中…',()=>this.src.rename(s[0].path,n.trim()),'已改名');};
Explorer.prototype.actDelete=async function(){const s=this.selected();if(!s.length)return;if(!((this.src.can||{}).delete))return;
  const msg=s.length===1?s[0].name:('共 '+s.length+' 個項目');
  if(!await U.confirmBox('確定刪除？',msg+(this.src.trashLabel?'（'+this.src.trashLabel+'）':this.src.trash?'（移到資源回收筒）':'（刪除後無法復原）'),'刪除',true))return;
  this.wrapOp('刪除中…',()=>this.src.delete(s.map(e=>e.path)),'已刪除');};
Explorer.prototype.actCopy=async function(move){const s=this.selected();if(!s.length)return;
  const dest=await pickFolder(this.src.destSource||this.src,this.src.destStart?this.src.destStart(this.path):this.path,move?'搬移到':'複製到');
  if(dest==null)return;
  this.xfer(move,s.map(e=>e.path),dest);};
/** 複製／搬移：來源有同名偵測（電腦本機）就先問，按取消就不做 */
Explorer.prototype.xfer=async function(move,ps,dest){let m;
  if(this.src.askConflict){m=await this.src.askConflict(ps,dest);if(m==null)return;}
  this.wrapOp(move?'搬移中…':'複製中…',()=>(move?this.src.move:this.src.copy).call(this.src,ps,dest,m),move?'已搬移':'已複製');};

/** 選資料夾（複製、搬移、存檔的目的地） */
function pickFolder(src,start,title){return new Promise(res=>{
  let path=start!=null?start:src.root, done=false;
  const sh=U.sheet('<h3>'+U.ic('fold','#8f5f10',20)+U.esc(title)+'</h3><div class="ex-path"><button class="ex-up" data-a="up" aria-label="上一層">'+U.ic('up','#5e4a3e',20)+'</button><div class="ex-crumbs"></div></div><div class="pick-list"></div><div class="grid3"><button class="btn k-g" data-a="mk">新增資料夾</button><button class="btn out" data-a="no">取消</button><button class="btn pri" data-a="ok">放到這裡</button></div>',()=>{if(!done)res(null);});
  const cr=sh.node.querySelector('.ex-crumbs'), li=sh.node.querySelector('.pick-list');
  async function show(p){path=p;
    cr.innerHTML=src.crumbs(p).map((c,i)=>(i?'<i>›</i>':'')+'<a data-p="'+U.esc(c.path)+'">'+U.esc(c.label)+'</a>').join('');cr.scrollLeft=cr.scrollWidth;
    sh.node.querySelector('[data-a="up"]').disabled=src.parent(p)==null;
    li.innerHTML='<div class="ex-empty"><span class="spin" style="display:inline-block"></span></div>';
    try{const es=(await src.list(p)).filter(e=>e.dir).sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant',{numeric:true}));
      li.innerHTML=es.length?es.map(e=>'<div class="row" data-p="'+U.esc(e.path)+'">'+U.bubble('fold','y',32,17)+'<span class="ell" style="flex:1;font-size:14px">'+U.esc(e.name)+'</span></div>').join(''):'<div class="ex-empty">沒有子資料夾</div>';
    }catch(e){li.innerHTML='<div class="ex-empty">'+U.esc(e.message||e)+'</div>';}
    const okb=sh.node.querySelector('[data-a="ok"]'); okb.disabled=src.canDrop?!src.canDrop(p):false;
    sh.node.querySelector('[data-a="mk"]').disabled=okb.disabled;}
  sh.node.addEventListener('click',async e=>{const r=e.target.closest('[data-p]');if(r){show(r.dataset.p);return;}
    const a=e.target.closest('[data-a]');if(!a||a.disabled)return;
    if(a.dataset.a==='up'){const pp=src.parent(path);if(pp!=null)show(pp);}
    else if(a.dataset.a==='no'){sh.close();}
    else if(a.dataset.a==='ok'){done=true;sh.close();res(path);}
    else if(a.dataset.a==='mk'){const n=await U.prompt('新增資料夾','新資料夾','新增');if(n&&n.trim()){try{await src.mkdir(path,n.trim());show(path);}catch(er){U.toast(er.message||String(er));}}}});
  show(path);
});}

/** 遠端來源（手機讀電腦、電腦讀手機都用同一組連線規格） */
function remoteSource(o){
  // o: {title, base, code, req(url,method,body)->text, root, sep, thumbUrl(path), open(e), actions}
  const sep=o.sep||'/';
  const enc=encodeURIComponent;
  const call=async(path,method,body)=>{const t=await o.req(o.base+path,method||'GET',body);return t?JSON.parse(t):null;};
  const s={
    title:o.title, root:o.root, sep,
    list:async p=>(await call('/api/list?path='+enc(p)))||[],
    search:async(p,q)=>(await call('/api/search?path='+enc(p)+'&q='+enc(q)))||[],
    parent:p=>parentOf(p,o.root,sep),
    crumbs:p=>crumbsOf(p,o.root,o.rootLabel||'根目錄',sep),
    thumb:e=>(e.type==='image'||e.type==='video')&&o.thumbUrl?o.thumbUrl(e.path):null,
    can:{mkdir:p=>!o.isVirtual||!o.isVirtual(p),copy:true,move:true,rename:true,delete:true},
    canDrop:p=>!o.isVirtual||!o.isVirtual(p),
    mkdir:(d,n)=>call('/api/op','POST',JSON.stringify({op:'mkdir',dir:d,name:n})),
    rename:(p,n)=>call('/api/op','POST',JSON.stringify({op:'rename',path:p,name:n})),
    delete:ps=>call('/api/op','POST',JSON.stringify({op:'delete',paths:ps})),
    copy:(ps,d)=>call('/api/op','POST',JSON.stringify({op:'copy',paths:ps,dest:d})),
    move:(ps,d)=>call('/api/op','POST',JSON.stringify({op:'move',paths:ps,dest:d})),
    open:o.open, actions:o.actions||[], fileUrl:p=>o.base+'/api/file?path='+enc(p)
  };
  return s;
}
function norm(p,sep){return sep==='\\'?p.replace(/\//g,'\\'):p;}
function parentOf(p,root,sep){
  if(p==null||p===root)return null;
  if(root===''&&sep==='\\'){ // Windows 本機：根目錄是「本機」（各磁碟）
    if(/^[A-Za-z]:\\?$/.test(p))return '';
  }
  let q=p.replace(/[\\/]+$/,''); const i=Math.max(q.lastIndexOf('/'),q.lastIndexOf('\\'));
  if(i<0)return root; let par=q.slice(0,i); if(/^[A-Za-z]:$/.test(par))par+='\\';
  if(root&&par.length<root.length)return root; if(par==='')return sep==='/'?'/':root;
  return par;
}
function crumbsOf(p,root,rootLabel,sep){
  const out=[{label:rootLabel,path:root}];
  if(p==null||p===root)return out;
  let rest=root&&p.startsWith(root)?p.slice(root.length):p;
  let acc=root&&p.startsWith(root)?root:'';
  rest.split(/[\\/]/).filter(Boolean).forEach((seg,i)=>{
    if(acc===''&&sep==='\\'&&/^[A-Za-z]:$/.test(seg)){acc=seg+'\\';out.push({label:seg,path:acc});return;}
    acc=acc?(acc.endsWith(sep)||acc.endsWith('/')?acc+seg:acc+sep+seg):(sep==='/'?'/'+seg:seg);
    out.push({label:seg,path:acc});
  });
  return out;
}
window.SExplorer={Explorer,pickFolder,remoteSource,parentOf,crumbsOf,VIEWS,SORTS};
})();
