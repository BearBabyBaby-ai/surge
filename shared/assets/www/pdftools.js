/* PDF 工具（手機、電腦共用）：15 項，電腦多 Word 兩項，全部在本機處理，不上傳；做好的存成新檔，不改原檔。
   平台差異由 H（host）提供：phone、base、pick、url、save、open、reveal、printers…；選項只放記憶體，不存裝置。 */
(function(){
const U=window.SUI, esc=U.esc, $q=(r,s)=>r.querySelector(s);
Object.assign(U.P,{
 zin:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.8-4.8M10.5 7.8v5.4M7.8 10.5h5.4"/>',zout:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.8-4.8M7.8 10.5h5.4"/>',
 prn:'<path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/>',
 rot:'<path d="M20 11a8 8 0 1 0-2.3 6M20 4v7h-7"/>',num:'<path d="M9 3 7 21M17 3l-2 18M4 8h17M3 16h17"/>',
 wm:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m8 15 7-7M10 18l6-6"/>',
 lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',unlock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
 form:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h4"/>',txt:'<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'});
const TOOLS=[['merge','合併','dup','g'],['split','拆分','sort','o'],['pages','刪除／重排頁面','trash','r'],['compress','壓縮','zip','l'],['rotate','旋轉頁面','rot','c'],['num','加頁碼','num','b'],['wm','加水印','wm','p'],['toimg','PDF 轉圖片','img','g'],['toimgpdf','圖片轉 PDF','doc','c'],['imgsize','圖片壓縮／放大','zin','l'],['lock','加密','lock','y'],['unlock','解密','unlock','l'],['form','填表單','form','o'],['text','提取文字','txt','k'],['print','快速列印','prn','p']];
/** 只有電腦版有（要用電腦裡的 Word 轉） */
const WORD=[['wordpdf','Word 轉 PDF','doc','b'],['wordimg','Word 轉圖片','img','o']];
// 紙張（直式，mm）；B4、B5 用台灣常見的 JIS 尺寸。pwg 是網路列印協定的紙張名稱
const SIZES=[['A4',210,297,'g','iso_a4_210x297mm'],['A3',297,420,'c','iso_a3_297x420mm'],['A5',148,210,'o','iso_a5_148x210mm'],['B4',257,364,'p','jis_b4_257x364mm'],['B5',182,257,'l','jis_b5_182x257mm'],['Letter',215.9,279.4,'b','na_letter_8.5x11in'],['Legal',215.9,355.6,'y','na_legal_8.5x14in'],['4×6 相片',101.6,152.4,'r','na_index-4x6_4x6in']];
const MM=72/25.4, PAD=3.4; // 列印時四周留 3.4 mm（L5190 等噴墨機印不到的邊）
let H=null, last=null; // last：上一個工具開的 PDF，換工具不用重選
const stem=n=>n.replace(/\.[^.]+$/,''), pad=(n,w)=>String(n).padStart(w,'0');
const today=()=>{const d=new Date();return d.getFullYear()+pad(d.getMonth()+1,2)+pad(d.getDate(),2);};
const fail=m=>{const e=new Error(m);e.user=true;return e;};
const tick=()=>new Promise(r=>setTimeout(r,0));

// ---------- 程式庫（用到才載入） ----------
const loaded={};
function script(f){return loaded[f]=loaded[f]||new Promise((ok,no)=>{const s=document.createElement('script');s.src=H.base+'vendor/pdf/'+f;s.onload=ok;s.onerror=()=>{delete loaded[f];no(fail('PDF 程式載入失敗'));};document.head.appendChild(s);});}
async function lib(){await script('pdf-lib.min.js');return window.PDFLib;}
let pjs=null,pjsBase='';
function pdfjs(){return pjs=pjs||(async()=>{const b=new URL(H.base+'vendor/pdf/',location.href).href;const m=await import(b+'pdf.min.js');const P=m.getDocument?m:(window.pdfjsLib||m.default);P.GlobalWorkerOptions.workerSrc=b+'pdf.worker.min.js';pjsBase=b;return P;})().catch(e=>{pjs=null;throw e;});}
let fontBytes=null;
async function embedFont(doc){await script('fontkit.min.js');if(!fontBytes)fontBytes=await (await fetch(H.base+'fonts/huninn-full.ttf')).arrayBuffer();doc.registerFontkit(window.fontkit);return doc.embedFont(fontBytes,{subset:true});}

// ---------- 開檔 ----------
async function readBytes(f){if(!f.bytes&&H.read){f.bytes=await H.read(f.path);if(!f.size)f.size=f.bytes.length;}if(!f.bytes){const r=await fetch(H.url(f.path));if(!r.ok)throw fail('讀不到檔案：'+f.name);f.bytes=new Uint8Array(await r.arrayBuffer());if(!f.size)f.size=f.bytes.length;}return f.bytes;}
/** 用 PDF.js 開啟（預覽、轉圖、文字、列印）；要密碼就問 */
async function openPdf(f){
  if(f.pdf)return f;
  const P=await pdfjs(), bytes=await readBytes(f);let pw=f.password,tries=0;
  for(;;){
    try{f.pdf=await P.getDocument({data:bytes.slice(),password:pw,cMapUrl:pjsBase+'cmaps/',cMapPacked:true,standardFontDataUrl:pjsBase+'standard_fonts/',isEvalSupported:false,useSystemFonts:true,useWorkerFetch:false}).promise;break;}
    catch(e){
      if(e&&e.name==='PasswordException'){const v=await askPw('「'+f.name+'」有密碼',tries++?'密碼不對，再輸入一次':'輸入開啟密碼');if(v==null)throw fail('cancel');pw=v;continue;}
      throw fail(e&&e.name==='InvalidPDFException'?'「'+f.name+'」不是 PDF，或檔案已損壞':'打不開「'+f.name+'」：'+(e&&e.message||e));
    }
  }
  f.password=pw;f.count=f.pdf.numPages;return f;
}
function askPw(title,msg){return new Promise(res=>{let v=null;const bz=[...document.querySelectorAll('.busy')];bz.forEach(b=>{b.style.visibility='hidden';});const d=U.dialog('<h3>'+esc(title)+'</h3><p>'+esc(msg)+'</p><input type="password" autocomplete="off"><div class="acts"><button class="btn out" data-a="no">取消</button><button class="btn pri" data-a="ok">確定</button></div>');
  const i=$q(d.node,'input');setTimeout(()=>i.focus(),50);const end=ok=>{if(ok)v=i.value;d.close();};
  d.node.addEventListener('click',e=>{const a=e.target.closest('[data-a]');if(a)end(a.dataset.a==='ok');});i.addEventListener('keydown',e=>{if(e.key==='Enter')end(true);});
  const o=new MutationObserver(()=>{if(!d.node.isConnected){o.disconnect();bz.forEach(b=>{b.style.visibility='';});res(v);}});o.observe(document.body,{childList:true});});}
/** 用 pdf-lib 開啟（要修改內容的工具）；有加密保護的請先解密 */
async function editPdf(f){const L=await lib();try{return await L.PDFDocument.load(await readBytes(f),{updateMetadata:false});}
  catch(e){if(f.password||/encrypt/i.test(e&&e.message||'')||e instanceof L.EncryptedPDFError)throw fail('「'+f.name+'」有密碼保護，請先用「解密」做成沒有密碼的檔案再處理');throw fail('「'+f.name+'」的內容有損壞，無法處理');}}
async function renderPage(f,n,width,maxPx){ // 回傳 canvas，寬度 width 像素
  const pg=await f.pdf.getPage(n),v0=pg.getViewport({scale:1});let s=width/v0.width;const lim=maxPx||6e7;if(v0.width*v0.height*s*s>lim)s=Math.sqrt(lim/(v0.width*v0.height));
  const v=pg.getViewport({scale:s}),c=document.createElement('canvas');c.width=Math.max(1,Math.round(v.width));c.height=Math.max(1,Math.round(v.height));
  const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);await pg.render({canvasContext:x,viewport:v,background:'#fff'}).promise;pg.cleanup();return c;}
const toBlob=(c,t,q)=>new Promise((ok,no)=>c.toBlob(b=>b?ok(b):no(fail('圖片太大，這台裝置的記憶體不夠')),t,q));
const bytesOf=async b=>new Uint8Array(await b.arrayBuffer());

// ---------- 圖片 ----------
function exifOrient(b){ // JPEG 的拍攝方向
  if(b[0]!==0xFF||b[1]!==0xD8)return 1;let i=2;
  while(i+4<b.length&&b[i]===0xFF){const m=b[i+1],n=b[i+2]<<8|b[i+3];if(m===0xE1&&b[i+4]===0x45&&b[i+5]===0x78){const t=i+10,le=b[t]===0x49;const g2=o=>le?b[o]|b[o+1]<<8:b[o]<<8|b[o+1],g4=o=>le?(b[o]|b[o+1]<<8|b[o+2]<<16|b[o+3]<<24)>>>0:(b[o]<<24|b[o+1]<<16|b[o+2]<<8|b[o+3])>>>0;
      const d=t+g4(t+4),c=g2(d);for(let k=0;k<c;k++){const e=d+2+k*12;if(e+10>b.length)break;if(g2(e)===0x0112)return g2(e+8)||1;}return 1;}
    if(m===0xDA)break;i+=2+n;}return 1;}
async function bitmapOf(f){let b=f.bytes||await readBytes(f);
  try{return await createImageBitmap(new Blob([b]));}catch(e){}
  if(H.decodeUrl){const r=await fetch(H.decodeUrl(f.path));if(r.ok)try{return await createImageBitmap(await r.blob());}catch(e){}}
  throw fail('「'+f.name+'」這種圖片格式'+(H.phone?'這支手機':'這台電腦')+'讀不到'+(/\.hei[cf]$/i.test(f.name)?'（HEIC 請先轉成 JPG）':''));}
/** 嵌進 PDF：JPG、PNG 原檔直接放（不失真），其他格式或拍攝方向要轉正的才重畫 */
async function embedImage(doc,f){
  const b=await readBytes(f);
  if(b[0]===0xFF&&b[1]===0xD8&&exifOrient(b)===1){try{return await doc.embedJpg(b);}catch(e){}}
  if(b[0]===0x89&&b[1]===0x50){try{return await doc.embedPng(b);}catch(e){}}
  const bm=await bitmapOf(f),c=document.createElement('canvas');c.width=bm.width;c.height=bm.height;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(bm,0,0);bm.close();
  return doc.embedJpg(await bytesOf(await toBlob(c,'image/jpeg',.93)));}

// ---------- 頁碼範圍 ----------
/** 「1-3,5」→ [1,2,3,5]；看不懂回傳 null */
function parseRange(t,max){t=String(t||'').replace(/[，、；;]/g,',').replace(/[－–—~～至到]/g,'-').replace(/\s+/g,'');if(!t)return [];const out=[];
  for(const p of t.split(',')){if(!p)continue;const m=/^(\d+)(?:-(\d+)?)?$/.exec(p);if(!m)return null;let a=+m[1],b=p.includes('-')?(m[2]?+m[2]:max):a;if(a<1||b<1||a>max)return null;b=Math.min(b,max);
    if(a<=b)for(let i=a;i<=b;i++)out.push(i);else for(let i=a;i>=b;i--)out.push(i);}return out;}
function rangeText(a){const o=[];let s=null,p=null;for(const n of a.concat([null])){if(s==null){s=p=n;continue;}if(n===p+1){p=n;continue;}o.push(s===p?''+s:s+'-'+p);s=p=n;}return o.join(',');}

// ---------- 頁碼、水印的位置（預覽與寫進 PDF 共用；座標以「看到的頁面」左下角為原點，單位 pt） ----------
function numPlan(o,i,total,vw,vh){const first=o.skip==='1'?1:0;if(i<first)return [];const n=(parseInt(o.start,10)||1)+i-first,all=(parseInt(o.start,10)||1)+total-first-1;
  const t=o.fmt==='zh'?'第 '+n+' 頁':o.fmt==='of'?n+' / '+all:String(n),size=+o.size,m=24;
  return [{t,size,x:o.pos[1]==='l'?m:o.pos[1]==='r'?vw-m:vw/2,y:o.pos[0]==='t'?vh-m-size*.3:m,al:o.pos[1],ang:0,op:1,col:'#333333'}];}
function wmPlan(o,vw,vh,wOf){const t=(o.text||'').trim();if(!t)return [];const ang=o.ang==='d'?45:0,op=+o.op,col=o.col,w1=wOf(t,1)||1,out=[];
  if(o.lay==='one'){const room=ang?Math.min(vw,vh)*1.15:vw*.86;const size=Math.min(room*(+o.size)/w1,Math.min(vw,vh)*.5);out.push({t,size,x:vw/2,y:vh/2,al:'m',ang,op,col});return out;}
  const size=Math.max(10,Math.min(vw,vh)*(+o.size)*.055),gx=w1*size+size*3,gy=size*(ang?6:5);let r=0;
  for(let y=gy/2;y<vh+gy;y+=gy,r++)for(let x=(r%2?0:gx/2);x<vw+gx;x+=gx)out.push({t,size,x,y,al:'m',ang,op,col});return out;}
function paintPlan(cv,plan,vw,vh,res){const W=cv.width=res||360,Hh=cv.height=Math.round(W*vh/vw),s=W/vw,x=cv.getContext('2d');x.clearRect(0,0,W,Hh);
  for(const p of plan){x.save();x.translate(p.x*s,Hh-p.y*s);x.rotate(-p.ang*Math.PI/180);x.globalAlpha=p.op;x.fillStyle=p.col;x.font=p.size*s+'px Huninn,"Noto Sans TC","Microsoft JhengHei",sans-serif';x.textAlign=p.al==='l'?'left':p.al==='r'?'right':'center';x.textBaseline=p.al==='m'&&p.ang!==undefined&&p.op<1?'middle':'alphabetic';x.fillText(p.t,0,0);x.restore();}}
/** 看到的頁面座標 → PDF 頁面座標（處理頁面旋轉與裁切框） */
function visual(pg){const b=pg.getCropBox(),r=((pg.getRotation().angle%360)+360)%360,sw=r%180!==0;return {vw:sw?b.height:b.width,vh:sw?b.width:b.height,r,
  at:(x,y)=>r===90?[b.x+b.width-y,b.y+x]:r===180?[b.x+b.width-x,b.y+b.height-y]:r===270?[b.x+y,b.y+b.height-x]:[b.x+x,b.y+y]};}
function drawPlan(L,pg,plan,font,v){for(const p of plan){const w=font.widthOfTextAtSize(p.t,p.size),a=p.ang*Math.PI/180,mid=p.op<1;const dx=p.al==='l'?0:p.al==='r'?-w:-w/2,dy=mid?-p.size*.36:0;
  const [x,y]=v.at(p.x+dx*Math.cos(a)-dy*Math.sin(a),p.y+dx*Math.sin(a)+dy*Math.cos(a));const c=parseInt(p.col.slice(1),16);
  pg.drawText(p.t,{x,y,size:p.size,font,opacity:p.op,rotate:L.degrees(p.ang+v.r),color:L.rgb((c>>16)/255,(c>>8&255)/255,(c&255)/255)});}}

// ---------- 壓縮：重新壓縮裡面的圖片，文字不動 ----------
async function compress(doc,L,lv,prog){
  const {PDFName:N,PDFRawStream:R,PDFNumber:Nu,PDFArray:A}=L,ctx=doc.context,max=lv==='s'?1100:1700,q=lv==='s'?.5:.72;let n=0;
  const list=ctx.enumerateIndirectObjects().filter(([,o])=>o instanceof R&&String(o.dict.get(N.of('Subtype')))==='/Image');
  const masks=new Set();list.forEach(([,o])=>{for(const k of ['SMask','Mask']){const m=o.dict.get(N.of(k));if(m)masks.add(String(m));}});
  let i=0;for(const [ref,o] of list){prog(++i,list.length);await tick();
    const d=o.dict,g=k=>d.lookup(N.of(k));if(masks.has(String(ref))||String(g('ImageMask'))==='true'||d.has(N.of('Decode'))||d.has(N.of('Mask'))||o.contents.length<20000)continue;
    let fl=g('Filter');if(fl instanceof A){if(fl.size()!==1)continue;fl=fl.lookup(0);}fl=String(fl);
    let cs=g('ColorSpace'),comp=0;if(cs instanceof A){const k=String(cs.lookup(0));if(k==='/ICCBased'){const p=cs.lookup(1);comp=p&&p.dict?+String(p.dict.lookup(N.of('N'))):0;}else if(k==='/CalRGB')comp=3;else if(k==='/CalGray')comp=1;}else comp={'/DeviceRGB':3,'/DeviceGray':1}[String(cs)]||0;
    if(comp!==3&&comp!==1)continue;const W=+String(g('Width')),Hh=+String(g('Height')),bpc=+String(g('BitsPerComponent')||8);if(!W||!Hh||W*Hh>1e8)continue;
    let bm;try{
      if(fl==='/DCTDecode'){if(exifOrient(o.contents)!==1)continue;bm=await createImageBitmap(new Blob([o.contents],{type:'image/jpeg'}));if(bm.width!==W||bm.height!==Hh)continue;}
      else if(fl==='/FlateDecode'&&bpc===8){let dp=g('DecodeParms');if(dp instanceof A)dp=dp.lookup(0);if(dp&&dp.lookup&&+String(dp.lookup(N.of('Predictor'))||1)>1)continue;
        const raw=L.decodePDFRawStream(o).decode();if(raw.length<W*Hh*comp)continue;const im=new ImageData(W,Hh),t=im.data;for(let p=0,a=0;p<W*Hh;p++){const k=p*4;if(comp===3){t[k]=raw[a++];t[k+1]=raw[a++];t[k+2]=raw[a++];}else t[k]=t[k+1]=t[k+2]=raw[a++];t[k+3]=255;}bm=await createImageBitmap(im);}
      else continue;
    }catch(e){continue;}
    const s=Math.min(1,max/Math.max(W,Hh)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(W*s));c.height=Math.max(1,Math.round(Hh*s));const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(bm,0,0,c.width,c.height);bm.close();
    const b=await bytesOf(await toBlob(c,'image/jpeg',q));if(b.length>o.contents.length*.92)continue;
    const nd=d.clone(ctx);nd.set(N.of('Width'),Nu.of(c.width));nd.set(N.of('Height'),Nu.of(c.height));nd.set(N.of('BitsPerComponent'),Nu.of(8));nd.set(N.of('ColorSpace'),N.of('DeviceRGB'));nd.set(N.of('Filter'),N.of('DCTDecode'));nd.delete(N.of('DecodeParms'));nd.set(N.of('Length'),Nu.of(b.length));
    ctx.assign(ref,R.of(nd,b));n++;}
  return n;}

// ---------- 提取文字 ----------
async function pageText(f,n){const pg=await f.pdf.getPage(n),c=await pg.getTextContent();let t='',py=null;for(const it of c.items){if(it.str===undefined)continue;const y=it.transform[5],h=it.height||10;if(py!=null&&Math.abs(y-py)>h*.6&&t&&!t.endsWith('\n'))t+='\n';t+=it.str;if(it.hasEOL&&!t.endsWith('\n')){t+='\n';py=null;}else if(it.str)py=y;}pg.cleanup();return t.replace(/[ \t]+\n/g,'\n').trim();}

// ---------- 列印 ----------
/** 列印順序：份數展開；雙面時奇數頁的份數補空白，避免下一份印在前一份背面。0 是空白頁 */
function printOrder(n,copies,duplex){const one=[];for(let i=1;i<=n;i++)one.push(i);const out=[];for(let c=0;c<copies;c++){out.push(...one);if(duplex&&n%2&&c<copies-1)out.push(0);}return out;}
/** 把一頁畫成整張紙（300 dpi）；橫的內容自動轉向，四周留印不到的邊 */
async function sheetOf(src,paper,gray){
  const [pw,ph]=paper,dpi=300,W=Math.round(pw/25.4*dpi),Hh=Math.round(ph/25.4*dpi),p=PAD/25.4*dpi,c=document.createElement('canvas');c.width=W;c.height=Hh;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,W,Hh);
  let im,iw,ih;if(src.pdf){const pg=await src.pdf.getPage(src.n),v=pg.getViewport({scale:1});iw=v.width;ih=v.height;}else{im=await bitmapOf(src.img);iw=im.width;ih=im.height;}
  const rot=(iw>ih)!==(W>Hh)&&iw!==ih,aw=W-2*p,ah=Hh-2*p,s=Math.min(aw/(rot?ih:iw),ah/(rot?iw:ih));if(!im)im=await renderPage(src,src.n,iw*s);
  x.imageSmoothingQuality='high';if(gray)x.filter='grayscale(1)';x.translate(W/2,Hh/2);if(rot)x.rotate(-Math.PI/2);x.drawImage(im,-iw*s/2,-ih*s/2,iw*s,ih*s);if(im.close)im.close();
  return bytesOf(await toBlob(c,'image/jpeg',.9));}
const isL5190=p=>/L5190/i.test((p.name||'')+' '+(p.model||''));
/** 印表機能不能印這種紙：先看印表機自己回報的紙張；L5190 最大到 Legal */
function paperOk(p,z){if(!p||p.system)return true;if(isL5190(p)&&(z[1]>216||z[2]>356))return false;if(!p.papers||!p.papers.length)return true;return p.papers.some(a=>Math.abs(a[0]-z[1])<3&&Math.abs(a[1]-z[2])<3);}

// ---------- 共用畫面元件 ----------
function sortable(box,sel,move){ // 拖動調整順序：滑鼠直接拖，手指按住再拖
  box.addEventListener('contextmenu',e=>{if(H.phone&&e.target.closest(sel))e.preventDefault();});
  box.addEventListener('pointerdown',e=>{const it=e.target.closest(sel);if(!it||e.button||e.target.closest('button'))return;const items=()=>[...box.querySelectorAll(sel)];
    let g=null,ok=e.pointerType==='mouse',sx=e.clientX,sy=e.clientY,to=null,cx=sx,cy=sy,sc=null;
    const begin=()=>{const r=it.getBoundingClientRect();g=it.cloneNode(true);const c0=it.querySelectorAll('canvas'),c1=g.querySelectorAll('canvas');c0.forEach((c,i)=>{c1[i].width=c.width;c1[i].height=c.height;if(c.width&&c.height)c1[i].getContext('2d').drawImage(c,0,0);});g.classList.add('pt-ghost');g.style.width=r.width+'px';g.style.height=r.height+'px';g._dx=sx-r.left;g._dy=sy-r.top;document.body.appendChild(g);it.classList.add('pt-drag');place();
      sc=setInterval(()=>{const b=box.getBoundingClientRect(),d=cy<b.top+50?-12:cy>b.bottom-50?12:0;if(d){box.scrollTop+=d;}},16);};
    const place=()=>{g.style.left=(cx-g._dx)+'px';g.style.top=(cy-g._dy)+'px';};
    const hold=ok?0:setTimeout(()=>{ok=true;begin();if(navigator.vibrate)try{navigator.vibrate(15);}catch(x){}},280);
    const mv=ev=>{cx=ev.clientX;cy=ev.clientY;if(!ok){if(Math.hypot(cx-sx,cy-sy)>8)end();return;}if(!g){if(Math.hypot(cx-sx,cy-sy)<6)return;begin();}ev.preventDefault();place();
      const o=items().find(n=>{const r=n.getBoundingClientRect();return n!==it&&cx>r.left&&cx<r.right&&cy>r.top&&cy<r.bottom;});if(o){to=o;const a=items(),i=a.indexOf(it),j=a.indexOf(o);o.parentNode.insertBefore(it,i<j?o.nextSibling:o);}};
    const tm=ev=>{if(g)ev.preventDefault();};
    const end=()=>{clearTimeout(hold);clearInterval(sc);window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',cancel);box.removeEventListener('touchmove',tm);
      if(g){g.remove();it.classList.remove('pt-drag');const ord=items().map(n=>+n.dataset.i);const sw=ev=>{ev.stopPropagation();ev.preventDefault();};window.addEventListener('click',sw,{capture:true,once:true});setTimeout(()=>window.removeEventListener('click',sw,true),60);if(to)move(ord);}};
    const cancel=()=>end();
    window.addEventListener('pointermove',mv,{passive:false});window.addEventListener('pointerup',end);window.addEventListener('pointercancel',cancel);box.addEventListener('touchmove',tm,{passive:false});});}

// ---------- 背景工作：圖片壓縮、放大。右下角一條進度條，不擋畫面，換分頁也繼續；一次做一件，其他排隊 ----------
const JOBS=[];let jobOn=false,jobBox=null;
function addJob(act,files,work){
  if(!jobBox||!jobBox.isConnected){jobBox=U.el('<div class="pt-jobs'+(H.phone?' ph':'')+'"></div>');document.body.appendChild(jobBox);}
  const j={act,files:files.map(f=>({path:f.path,name:f.name,size:f.size})),work,i:0,stop:false};
  j.el=U.el('<div class="pt-job"><div class="r"><span class="n"></span><button class="btn out" data-j="x">停止</button></div><div class="b"><i></i></div><div class="m"></div></div>');jobBox.appendChild(j.el);
  const n=$q(j.el,'.n'),t=$q(j.el,'.m'),b=$q(j.el,'.b i'),c=j.files.length;n.textContent=act+' '+(c>1?c+' 張圖片':j.files[0].name);t.textContent='排隊中';
  j.say=(p,x)=>{const f=j.files[j.i];n.textContent=act+(c>1?' '+(j.i+1)+' / '+c:'')+' '+f.name;t.textContent=Math.floor(p*100)+'%'+(x?'，'+x:'');b.style.width=(j.i+p)/c*100+'%';};
  $q(j.el,'[data-j]').onclick=()=>{j.stop=true;if(j.cancel)j.cancel();if(JOBS.includes(j)){JOBS.splice(JOBS.indexOf(j),1);j.el.remove();}};
  JOBS.push(j);nextJob();}
async function nextJob(){if(jobOn)return;const j=JOBS.shift();if(!j)return;jobOn=true;const bad=[];let path='',ok=0,a=0,b=0,note='';
  for(;j.i<j.files.length&&!j.stop;j.i++){const f=j.files[j.i];j.say(0,'');await tick();
    try{if(/\.gif$/i.test(f.name))throw fail('GIF 動圖不支援');const r=await j.work(f,await bitmapOf(f),j);if(j.stop)break;path=await H.save(H.dirOf(f.path),'',r[0],r[1]);ok++;a+=f.size;b+=r[1].length;note=r[2];}
    catch(e){if(j.stop)break;console.error(e);bad.push('「'+f.name+'」'+String(e&&e.message||e).replace('「'+f.name+'」',''));}finally{f.bytes=null;j.cancel=null;}}
  if(j.w){j.w.terminate();j.w=null;}
  const sz=U.size(a)+' → '+U.size(b),nm=ok===1?path.split(/[\\/]/).pop():ok+' 張圖片';
  if(!ok&&!bad.length)j.el.remove(); // 按停止，什麼都還沒存
  else{j.el.classList.add(ok?'ok':'bad');j.el.innerHTML='<div class="r"><span class="n"></span>'+(ok?'<button class="btn pri" data-j="d">打開資料夾</button>':'')+'<button class="pt-mini" data-j="x" aria-label="關閉">'+U.ic('x','currentColor',15)+'</button></div><div class="m"></div>';
    $q(j.el,'.n').textContent=ok?(j.stop?'已停止，存好 ':j.act+'完成 ')+nm:j.act+'沒有完成';$q(j.el,'.m').textContent=(ok?(ok===1?note+'｜':'')+sz:'')+(bad.length?(ok?'。':'')+'沒有做：'+bad.join('；'):'');
    j.el.onclick=e=>{const k=e.target.closest('[data-j]');if(!k)return;j.el.remove();if(k.dataset.j==='d'){if(ok===1)H.reveal(path);else H.openDir(H.dirOf(path));}};
    if(!bad.length)setTimeout(()=>j.el.remove(),30000);}
  jobOn=false;nextJob();}

function toolName(id){return TOOLS.find(t=>t[0]===id);}

/** 開一個工具。root 是空的容器；回傳 {destroy, addFiles, pick} */
function mount(root,id,init){
  const T=toolName(id),S={files:[],pages:[],o:{}},o=S.o;let dead=false,io=null,token=0,busy=false;
  const el=U.el('<div class="pt '+(H.phone?'pt-p':'pt-d')+'"><div class="pt-main glass"><div class="pt-h"></div><div class="pt-hint hidden"></div><div class="pt-body"></div></div><div class="pt-side glass"><div class="pt-opts"></div><div class="pt-go"></div></div></div>');root.appendChild(el);
  const head=$q(el,'.pt-h'),hint=$q(el,'.pt-hint'),body=$q(el,'.pt-body'),opts=$q(el,'.pt-opts'),go=$q(el,'.pt-go');
  const W=id==='wordpdf'||id==='wordimg',DW=!!H.word&&(id==='print'||id==='text'),multi=id==='merge'||W,IZ=id==='imgsize',IP=id==='toimgpdf'||IZ,imgs=()=>IP||(id==='print'&&S.kind==='image'),F=()=>S.files[0];
  // --- 預覽縮放：縮小、恢復、放大；放大後滑鼠直接拖著看 ---
  const ZL=[.6,.8,1,1.5,2,3,4,6,8];let Z=1,zw=0;
  const zbar=U.el('<div class="pt-zoom hidden"><button data-z="-1">'+U.ic('zout','currentColor',16)+'縮小</button><button data-z="0">恢復</button><button data-z="1">'+U.ic('zin','currentColor',16)+'放大</button></div>');$q(el,'.pt-main').appendChild(zbar);
  zbar.onclick=e=>{const b=e.target.closest('[data-z]');if(b)zoomBy(+b.dataset.z);};
  const zmax=()=>id==='text'?3:id==='form'?3:Math.min(8,1800/(zw||200));
  function zoomBy(d){const i=ZL.indexOf(Z),n=d?ZL[i+d]:1;if(!n||(d>0&&n>zmax())||n===Z)return;
    const b=body.getBoundingClientRect(),cx=b.left+b.width/2,cy=b.top+b.height/2;let c=null,bd=1e9;body.querySelectorAll('.pt-pg,.pt-fp').forEach(m=>{const r=m.getBoundingClientRect(),q=Math.hypot(Math.max(r.left-cx,0,cx-r.right),Math.max(r.top-cy,0,cy-r.bottom));if(q<bd){bd=q;c=m;}});
    let fx=.5,fy=.5;if(c){const r=c.getBoundingClientRect(),lim=v=>Math.max(0,Math.min(1,v));fx=lim((cx-r.left)/r.width);fy=lim((cy-r.top)/r.height);}
    const top=body.scrollTop<3&&n>1;Z=n;applyZoom(true);if(top){body.scrollTop=0;body.scrollLeft=(body.scrollWidth-body.clientWidth)/2;}else if(c){const r=c.getBoundingClientRect();body.scrollLeft+=r.left+r.width*fx-cx;body.scrollTop+=r.top+r.height*fy-cy;}}
  function applyZoom(again){const g=$q(body,'.pt-grid'),on=!!(g||$q(body,'.pt-txt,.pt-fp'));zbar.classList.toggle('hidden',!on);body.classList.toggle('pt-pan',Z>1&&id!=='text');if(!on)return;
    if(g){g.style.gridTemplateColumns='';const a=g.firstElementChild;zw=a?a.getBoundingClientRect().width:0;if(Z!==1&&zw)g.style.gridTemplateColumns='repeat(auto-fill,'+Math.round(zw*Z)+'px)';
      if(IMG()){if(Z>=2)body.querySelectorAll('.im img').forEach((m,i)=>{if(m._big)return;m._big=true;const t=m.src;m.onerror=()=>{m.onerror=null;m.src=t;};m.src=H.url(S.files[i].path);});}
      else if(again){thumbs();body.querySelectorAll('.pt-pg canvas').forEach(c=>overlay(c.closest('.pt-pg')));}}
    const t=$q(body,'.pt-txt');if(t)t.style.fontSize=14*Z+'px';
    body.querySelectorAll('.pt-fp').forEach(p=>{p.style.width=H.phone?Z*100+'%':Z===1?'min(760px,100%)':760*Z+'px';});
    const i=ZL.indexOf(Z);zbar.children[0].disabled=i===0;zbar.children[1].disabled=Z===1;zbar.children[2].disabled=!ZL[i+1]||ZL[i+1]>zmax();}
  body.addEventListener('pointerdown',e=>{if(!body.classList.contains('pt-pan')||e.pointerType!=='mouse'||e.button||e.target.closest('button,.f'))return;const r=body.getBoundingClientRect();if(e.clientX>r.left+body.clientWidth||e.clientY>r.top+body.clientHeight)return;
    e.stopImmediatePropagation();const x=e.clientX,y=e.clientY,l=body.scrollLeft,t=body.scrollTop;let mv=false;
    const go=v=>{if(!mv&&Math.hypot(v.clientX-x,v.clientY-y)<5)return;mv=true;body.classList.add('grab');body.scrollLeft=l-(v.clientX-x);body.scrollTop=t-(v.clientY-y);v.preventDefault();};
    const end=()=>{window.removeEventListener('pointermove',go);window.removeEventListener('pointerup',end);window.removeEventListener('pointercancel',end);body.classList.remove('grab');if(mv){const sw=v=>{v.stopPropagation();v.preventDefault();};window.addEventListener('click',sw,{capture:true,once:true});setTimeout(()=>window.removeEventListener('click',sw,true),60);}};
    window.addEventListener('pointermove',go);window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);},true);

  const sub=s=>{if(H.setSub)H.setSub(s);};
  const setHint=t=>{hint.textContent=t||'';hint.classList.toggle('hidden',!t);};

  // --- 右側選項 ---
  const row=(label,node,key)=>{const r=U.el('<div class="pt-row"><span>'+esc(label)+'</span></div>');if(key)r.dataset.k=key;r.appendChild(node);opts.appendChild(r);return r;};
  const seg=(key,label,list,def)=>{if(o[key]===undefined)o[key]=def;const n=U.el('<div class="pt-seg">'+list.map(x=>'<button data-v="'+x[0]+'">'+esc(x[1])+'</button>').join('')+'</div>');const paint=()=>n.querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.v===String(o[key])));paint();n.onclick=e=>{const b=e.target.closest('button');if(!b||b.disabled)return;o[key]=b.dataset.v;paint();changed(key);};n._paint=paint;return row(label,n,key);};
  const input=(key,label,ph,def,attr)=>{if(o[key]===undefined)o[key]=def||'';const n=U.el('<input class="pt-in" placeholder="'+esc(ph||'')+'" '+(attr||'')+'>');n.value=o[key];n.oninput=()=>{o[key]=n.value;changed(key);};return row(label,n,key);};
  const colors=(key,label,list)=>{if(o[key]===undefined)o[key]=list[0];const n=U.el('<div class="pt-cols">'+list.map(c=>'<button data-v="'+c+'" style="background:'+c+'" aria-label="顏色"></button>').join('')+'</div>');const p=()=>n.querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.v===o[key]));p();n.onclick=e=>{const b=e.target.closest('button');if(b){o[key]=b.dataset.v;p();changed(key);}};return row(label,n,key);};
  const show=(key,on)=>{const r=$q(opts,'[data-k="'+key+'"]');if(r)r.classList.toggle('hide',!on);};
  const text=t=>{const n=U.el('<div class="pt-hint"></div>');n.textContent=t;opts.appendChild(n);return n;};
  const button=(label,ic,k,fn)=>{const b=U.el('<button class="btn '+k+'">'+U.ic(ic,'currentColor',20)+'<span>'+esc(label)+'</span></button>');b.onclick=()=>run(fn);go.appendChild(b);return b;};
  const sizeKey=()=>o.paper==='custom'?(o.cw+'×'+o.ch+' mm'):o.paper==='same'?'不留白':(()=>{const z=SIZES.find(x=>x[0]===o.paper);return Math.round(z[1])+'×'+Math.round(z[2])+' mm';})();
  const sizeName=()=>o.paper==='custom'?'自訂尺寸':o.paper==='same'?'同圖片大小':o.paper;
  const sizeMm=()=>o.paper==='custom'?[+o.cw,+o.ch]:SIZES.find(x=>x[0]===o.paper).slice(1,3);
  function paperRow(forPrint){if(!o.paper)o.paper='A4';const btn=U.el('<button class="pt-in pt-sel"><span></span><span class="mut"></span></button>');const paint=()=>{btn.children[0].textContent=sizeName();btn.children[1].textContent=sizeKey()+' ▾';};paint();btn._paint=paint;
    btn.onclick=()=>{const sz=SIZES.filter(z=>!forPrint||paperOk(S.printer,z)).map(z=>[z[0],z[0],Math.round(z[1])+'×'+Math.round(z[2]),z[3]]);if(!forPrint)sz.push(['same','同圖片大小','不留白','k']);
      const sh=U.sheet('<h3>紙張大小</h3><div class="pt-sz">'+sz.map(z=>'<button data-z="'+z[0]+'" class="'+(o.paper===z[0]?'on':'')+'" style="background:var(--'+z[3]+'-l);color:var(--'+z[3]+'-t)"><span>'+z[1]+'</span><span>'+z[2]+'</span></button>').join('')+'</div><button class="btn out" data-z="custom" style="width:100%">自訂尺寸（輸入寬、高 mm）</button>'+(forPrint&&S.printer&&isL5190(S.printer)?'<span class="note" style="font-size:12px;color:var(--mut)">L5190 最大只能印到 Legal（216×356 mm），所以沒有 A3、B4</span>':''));
      sh.node.addEventListener('click',async e=>{const b=e.target.closest('[data-z]');if(!b)return;sh.close();if(b.dataset.z==='custom'){const v=await askSize(forPrint);if(!v)return;[o.cw,o.ch]=v;}o.paper=b.dataset.z;paint();changed('paper');});};
    row('紙張大小'.slice(0,H.phone?2:4),btn,'paper');return btn;}
  function askSize(forPrint){return new Promise(res=>{let v=null;const d=U.dialog('<h3>自訂尺寸（mm）</h3><div class="pt-row"><span>寬</span><input type="number" inputmode="decimal" data-i="w"></div><div class="pt-row"><span>高</span><input type="number" inputmode="decimal" data-i="h"></div><div class="acts"><button class="btn out" data-a="no">取消</button><button class="btn pri" data-a="ok">確定</button></div>');
    const a=$q(d.node,'[data-i="w"]'),b=$q(d.node,'[data-i="h"]');a.value=o.cw||210;b.value=o.ch||297;
    d.node.addEventListener('click',e=>{const k=e.target.closest('[data-a]');if(!k)return;if(k.dataset.a==='ok'){const w=+a.value,h=+b.value,mw=forPrint&&isL5190(S.printer||{})?215.9:1500,mh=forPrint&&isL5190(S.printer||{})?1200:1500;if(!(w>=50&&h>=50&&w<=mw&&h<=mh)){U.toast('寬要在 50～'+mw+'、高要在 50～'+mh+' mm 之間');return;}v=[w,h];}d.close();});
    const ob=new MutationObserver(()=>{if(!d.node.isConnected){ob.disconnect();res(v);}});ob.observe(document.body,{childList:true});});}

  // --- 檔案列 ---
  function fileRow(){let r=$q(opts,'.pt-file');const f=F();if(!f)return;if(!r){r=U.el('<div class="pt-file">'+U.bubble('doc','c',34,18)+'<span class="tx"><span></span><span></span></span><button class="btn out">換檔案</button>'+(H.phone?'<button class="pt-mini r" data-rm aria-label="移除檔案">'+U.ic('x','currentColor',15)+'</button>':'')+'</div>');$q(r,'.btn').onclick=()=>pick(F()&&F().word?'word':undefined);if(H.phone)$q(r,'[data-rm]').onclick=removeFile;(H.phone?body.parentNode:opts).insertBefore(r,H.phone?head:opts.firstChild);S.fr=r;}
    const t=r.querySelectorAll('.tx span');t[0].textContent=f.name;t[1].textContent=U.size(f.size)+(f.count?'｜'+f.count+' 頁':'');}
  const IMG=()=>imgs();
  /** 把開著的檔案從畫面拿掉（不動原檔），回到選檔案的畫面 */
  function removeFile(){if(busy)return;token++;if(io)io.disconnect();if(last===F())last=null;S.files=[];S.pages=[];S.kind='';S.val=null;S.valFor=null;S.txt=null;o.range='';opts.innerHTML='';go.innerHTML='';if(S.fr){S.fr.remove();S.fr=null;}empty();}
  function empty(){head.innerHTML=H.phone?'':'<span class="t">'+U.bubble(T[2],T[3],34,18)+esc(T[1])+'</span>';setHint('');const im=IP,both=id==='print';
    body.innerHTML='<div class="pt-empty">'+U.bubble(im?'img':'doc',im?'g':'c',66,34)+'<span>'+(H.phone?'':(W?'把 Word 檔拖進來，或':im?'把圖片拖進來，或':both?(DW?'把 PDF、Word 或圖片拖進來，或':'把 PDF 或圖片拖進來，或'):DW?'把 PDF 或 Word 拖進來，或':'把 PDF 拖進來，或')+'按下面的按鈕選檔案')+'</span></div>';
    const bx=$q(body,'.pt-empty');if(H.phone)$q(bx,'span:last-child').remove();
    const add=(t,k,kind)=>{const b=U.el('<button class="btn '+k+'">'+t+'</button>');b.onclick=()=>pick(kind);bx.appendChild(b);};
    if(both||DW){add('選 PDF','pri','pdf');if(DW)add('選 Word 檔','k-g','word');if(both)add('選圖片','k-c','image');}else add(W?'選 Word 檔':im?'選圖片':'選 PDF','pri');
    el.querySelector('.pt-side').classList.add('hidden');Z=1;applyZoom();sub('');}

  // --- 選檔 ---
  async function pick(kind){kind=kind||(W?'word':imgs()?'image':'pdf');const many=multi||kind==='image';let r;try{r=await H.pick({kind,multi:many,title:kind==='word'?'選 Word 檔':many?(kind==='image'?'選圖片':'選要合併的 PDF'):'選 PDF'});}catch(e){U.toast(e.message);return;}if(r&&r.length&&!dead)await addFiles(r,kind);}
  const typeOf=f=>H.word&&/\.(docx?|docm|rtf)$/i.test(f.name)&&!/^~\$/.test(f.name)?'word':/\.pdf$/i.test(f.name)?'pdf':/\.(jpe?g|png|webp|gif|bmp|hei[cf]|avif)$/i.test(f.name)?'image':'';
  async function addFiles(list,kind){
    if(busy)return;list=list.filter(f=>typeOf(f));if(!list.length){U.toast(W?'請選 Word 檔':IP?'請選圖片':'請選 PDF');return;}
    kind=kind||typeOf(list[0]);if(W)kind='word';else if(DW&&kind==='word');else if(IP)kind='image';else if(id!=='print')kind='pdf';
    list=list.filter(f=>typeOf(f)===kind);if(!list.length){U.toast(kind==='word'?'這裡要放 Word 檔':kind==='image'?'這裡要放圖片':'這裡要放 PDF');return;}
    const d=U.busy('開啟中…');busy=true;
    try{
      if(kind==='image'){if(S.kind!=='image')S.files=[];S.kind='image';S.files=S.files.concat(list.map(f=>({path:f.path,name:f.name,size:f.size})));}
      else if(W)S.files=S.files.concat(list.filter(f=>!S.files.some(x=>x.path===f.path)).map(f=>({path:f.path,name:f.name,size:f.size})));
      else if(multi){for(const f of list){const x={path:f.path,name:f.name,size:f.size};await openPdf(x);S.files.push(x);}}
      else{const x=list[0].pdf?list[0]:{path:list[0].path,name:list[0].name,size:list[0].size};
        if(id==='unlock'){await readBytes(x);const L=await lib();let need=false;try{await L.PDFDocument.load(x.bytes);}catch(e){need=true;}if(!need)throw fail('「'+x.name+'」沒有密碼保護，不用解密');}
        if(kind==='word'&&!x.pdf){const m=document.querySelector('.busy .bm');if(m)m.textContent='Word 轉換中…';x.bytes=await H.word(x.path);x.word=true;}
        await openPdf(x);S.files=[x];S.kind='pdf';if(!x.word)last=x;S.pages=Array.from({length:x.count},(_,i)=>({n:i+1,rot:0,sel:true}));o.range='';o.out=undefined;}
    }catch(e){if(e.message!=='cancel')U.toast(e.message);return;}finally{busy=false;d();}
    if(!dead)build();}

  // --- 縮圖 ---
  function thumbs(){if(io)io.disconnect();const my=++token;const q=[];let run=false;const want=Math.max(H.phone?300:420,Math.min(2400,Math.round((Z>1?zw*Z:0)*(window.devicePixelRatio||1))));
    io=new IntersectionObserver(es=>{es.forEach(e=>{if(e.isIntersecting&&!e.target._ok){e.target._ok=true;io.unobserve(e.target);q.push(e.target);}});pump();},{root:body,rootMargin:'300px'});
    async function pump(){if(run)return;run=true;while(q.length&&my===token&&!dead){const n=q.shift();try{const f=n._f,k=n._n;f.th=f.th||{};if(!f.th[k]||f.th[k].q<want*.9){const c=await renderPage(f,k,want),old=f.th[k];f.th[k]={u:URL.createObjectURL(await toBlob(c,'image/jpeg',.85)),w:c.width,h:c.height,q:want};c.width=0;if(old)setTimeout(()=>URL.revokeObjectURL(old.u),3000);}const t=f.th[k],im=$q(n,'img');im.src=t.u;fit(n,t.w,t.h);}catch(e){}}run=false;}
    body.querySelectorAll('.pt-pg[data-n]').forEach(n=>{n._ok=false;io.observe(n);});}
  function fit(n,w,h){const b=$q(n,'.im>div');n._w=w;n._h=h;const R=1/1.3,r=w/h;b.style.width=r>=R?'100%':(r/R*100)+'%';b.style.height=r>=R?(R/r*100)+'%':'100%';spin(n);const pv=$q(n,'canvas');if(pv)overlay(n);}
  function spin(n){const p=S.pages[+n.dataset.i];if(!p)return;const b=$q(n,'.im>div'),r=p.rot||0;let s=1;if(r%180&&n._w){const R=1/1.3,a=n._w/n._h,w=a>=R?1:a/R,h=(a>=R?R/a:1)/R;s=Math.min(1/h,1/R/w);}b.style.transform=r?'rotate('+r+'deg) scale('+s+')':'';}
  async function overlay(n){const c=$q(n,'canvas'),f=F();if(!c||!n._w||!f)return;const pg=await f.pdf.getPage(+n.dataset.n),v=pg.getViewport({scale:1}),i=+n.dataset.i;if(dead)return;
    const m=document.createElement('canvas').getContext('2d');m.font='100px Huninn,"Noto Sans TC",sans-serif';paintPlan(c,id==='num'?numPlan(o,i,f.count,v.width,v.height):wmPlan(o,v.width,v.height,(t,s)=>m.measureText(t).width/100*s),v.width,v.height,Math.round(Math.max(360,Math.min(1600,Z*zw*(window.devicePixelRatio||1)))));}

  // --- 頁面格 ---
  const mode={pages:'move',rotate:'sel',toimg:'sel',print:'sel',num:'see',wm:'see',split:'see',compress:'see',lock:'see',unlock:'see'}[id];
  function grid(){const f=F();body.innerHTML='<div class="pt-grid">'+S.pages.map((p,i)=>'<div class="pt-pg '+(mode==='sel'?'tap'+(p.sel?' sel':''):'')+'" data-i="'+i+'" data-n="'+p.n+'"><div class="im"><div><img alt="">'+(id==='num'||id==='wm'?'<canvas></canvas>':'')+'</div></div>'+
      (mode==='move'?'<button class="pt-mini r del" data-a="del" aria-label="刪除這頁">'+U.ic('x','currentColor',15)+'</button><div class="mv"><button class="pt-mini" data-a="l" aria-label="往前"'+(i?'':' disabled')+'>'+U.ic('up','currentColor',16)+'</button><span>第 '+p.n+' 頁</span><button class="pt-mini fl" data-a="r" aria-label="往後"'+(i<S.pages.length-1?'':' disabled')+'>'+U.ic('up','currentColor',16)+'</button></div>'
      :'<div class="lb">'+(mode==='sel'?'<span class="chk">'+U.ic('check','#fff',13,3)+'</span>':'')+'第 '+p.n+' 頁</div>')+'</div>').join('')+'</div>';
    body.querySelectorAll('.pt-pg').forEach(n=>{n._f=f;n._n=+n.dataset.n;});applyZoom();thumbs();}
  function repaint(){body.querySelectorAll('.pt-pg').forEach(n=>{const p=S.pages[+n.dataset.i];if(mode==='sel')n.classList.toggle('sel',p.sel);spin(n);});}
  const swap=(a,i,j)=>{const t=a[i];a[i]=a[j];a[j]=t;};
  body.addEventListener('click',e=>{const n=e.target.closest('.pt-pg,.pt-li');if(!n)return;const i=+n.dataset.i,a=e.target.closest('[data-a]'),list=IMG()||multi?S.files:S.pages;
    if(a){const k=a.dataset.a;if(k==='del'){if(list===S.pages&&list.length<2){U.toast('至少要留一頁');return;}list.splice(i,1);if(!list.length){S.kind='';empty();return;}}else if(k==='l'&&i)swap(list,i,i-1);else if(k==='r'&&i<list.length-1)swap(list,i,i+1);else return;const t=body.scrollTop;draw();body.scrollTop=t;status();return;}
    if(mode==='sel'&&!IMG()){S.pages[i].sel=!S.pages[i].sel;o.range=S.pages.every(p=>p.sel)?'':rangeText(S.pages.filter(p=>p.sel).map(p=>p.n));syncRange();repaint();status();}});
  sortable(body,'.pt-pg[data-mv],.pt-li',ord=>{const a=IMG()||multi?S.files:S.pages,c=a.slice();ord.forEach((k,j)=>{a[j]=c[k];});const t=body.scrollTop;draw();body.scrollTop=t;status();});

  // --- 圖片格、合併清單 ---
  function imageGrid(){if(io)io.disconnect();token++;body.innerHTML='<div class="pt-grid">'+S.files.map((f,i)=>'<div class="pt-pg" data-mv data-i="'+i+'"><div class="im"><img alt="" loading="lazy" src="'+esc(H.thumb(f.path))+'"></div><button class="pt-mini r del" data-a="del" aria-label="移除">'+U.ic('x','currentColor',15)+'</button><span class="nm">'+esc(f.name)+'</span>'+(IZ?'<div class="lb">'+U.size(f.size)+'</div></div>':'<div class="mv"><button class="pt-mini" data-a="l" aria-label="往前"'+(i?'':' disabled')+'>'+U.ic('up','currentColor',16)+'</button><span>第 '+(i+1)+' 頁</span><button class="pt-mini fl" data-a="r" aria-label="往後"'+(i<S.files.length-1?'':' disabled')+'>'+U.ic('up','currentColor',16)+'</button></div></div>')).join('')+'</div>';
    body.querySelectorAll('.im img').forEach((m,i)=>{m.onerror=()=>{m.onerror=null;m.src=H.url(S.files[i].path);};});applyZoom();} // 系統做不出縮圖就直接顯示原圖
  function fileList(){zbar.classList.add('hidden');body.innerHTML='<div class="pt-list">'+S.files.map((f,i)=>'<div class="pt-li" data-i="'+i+'"><span class="no">'+(i+1)+'</span>'+U.bubble('doc','c',34,18)+'<span class="tx"><span>'+esc(f.name)+'</span><span>'+U.size(f.size)+(W?'':'｜'+f.count+' 頁')+'</span></span>'+(W?'':'<button class="pt-mini" data-a="l" aria-label="往前"'+(i?'':' disabled')+'><span style="transform:rotate(90deg);display:flex">'+U.ic('up','currentColor',16)+'</span></button><button class="pt-mini" data-a="r" aria-label="往後"'+(i<S.files.length-1?'':' disabled')+'><span style="transform:rotate(-90deg);display:flex">'+U.ic('up','currentColor',16)+'</span></button>')+'<button class="pt-mini r" data-a="del" aria-label="移除">'+U.ic('x','currentColor',15)+'</button></div>').join('')+'</div>';}
  function draw(){if(IMG())imageGrid();else if(multi)fileList();else if(id==='text')textView();else if(id==='form')formView();else{grid();if(mode==='move')body.querySelectorAll('.pt-pg').forEach(n=>n.setAttribute('data-mv',''));}}

  // --- 範圍 ---
  function syncRange(){const n=$q(opts,'[data-k="range"] input');if(n&&document.activeElement!==n)n.value=o.range||'';}
  function applyRange(){if(id==='split'||!S.pages.length)return true;const r=parseRange(o.range,S.pages.length);if(r===null)return false;const s=new Set(r);S.pages.forEach(p=>{p.sel=!r.length||s.has(p.n);});repaint();return true;}
  const chosen=()=>S.pages.filter(p=>p.sel);

  // --- 各工具的選項 ---
  const DEF={
    merge(){input('out','檔名','','合併_'+today()+'.pdf');button('合併成一個 PDF','dup','pri',doMerge);},
    split(){seg('how','拆法',[['one','每頁一個'],['n','每幾頁'],['r','自訂範圍']],'one');input('n','幾頁','例如 2','2','inputmode="numeric"');input('ranges','範圍','例如 1-3,4-6（逗號分開就是一個檔）','');S.tip=text('');button('開始拆分','sort','pri',doSplit);},
    pages(){text('按 ✕ 刪除頁面，按左右箭頭或'+(H.phone?'按住':'直接')+'拖動調整順序');input('out','檔名','',stem(F().name)+'_整理.pdf');button('存成新檔','doc','pri',doPages);},
    compress(){seg('lv','程度',[['m','一般'],['s','最小']],'m');text('只重新壓縮裡面的圖片，文字不會變模糊。「最小」的圖片會比較不清楚。');input('out','檔名','',stem(F().name)+'_壓縮.pdf');button('開始壓縮','zip','pri',doCompress);},
    rotate(){const n=U.el('<div class="pt-seg"><button data-r="-90">左轉</button><button data-r="90">右轉</button><button data-r="180">轉 180°</button></div>');n.onclick=e=>{const b=e.target.closest('button');if(!b)return;const c=chosen();if(!c.length){U.toast('先勾選要轉的頁面');return;}c.forEach(p=>{p.rot=(p.rot+ +b.dataset.r+360)%360;});repaint();status();};row('方向',n);input('range','頁面','全部，或輸入 1-3,5','');input('out','檔名','',stem(F().name)+'_旋轉.pdf');button('存成新檔','rot','pri',doRotate);},
    num(){seg('pos','位置',[['bl','左下'],['bm','中下'],['br','右下'],['tr','右上']],'bm');seg('fmt','樣式',[['n','1'],['zh','第 1 頁'],['of','1 / 9']],'n');seg('size','大小',[['9','小'],['12','中'],['16','大']],'12');seg('skip','第一頁',[['0','也要加'],['1','封面不加']],'0');input('start','起始','1','1','inputmode="numeric"');input('out','檔名','',stem(F().name)+'_頁碼.pdf');button('加上頁碼','num','pri',()=>doStamp(false));},
    wm(){input('text','文字','例如 僅供參考','僅供參考');seg('lay','排法',[['one','中間一個'],['all','鋪滿']],'one');seg('ang','角度',[['d','斜的'],['h','平的']],'d');seg('size','大小',[['0.5','小'],['0.75','中'],['1','大']],'0.75');seg('op','濃淡',[['0.12','淡'],['0.22','中'],['0.4','濃']],'0.22');colors('col','顏色',['#7d6b5f','#b02a2a','#0b7285','#0f6f5f','#5f3dc4']);input('out','檔名','',stem(F().name)+'_水印.pdf');button('加上水印','wm','pri',()=>doStamp(true));},
    wordpdf(){button('轉成 PDF','doc','pri',()=>doWord(false));},
    wordimg(){seg('fmt','格式',[['jpg','JPG'],['png','PNG']],'jpg');seg('dpi','清晰度',[['150','一般 150'],['200','清晰 200'],['300','列印 300']],'200');button('轉成圖片','img','pri',()=>doWord(true));},
    toimg(){input('range','頁面','全部，或輸入 1-3,5','');seg('fmt','格式',[['jpg','JPG'],['png','PNG']],'jpg');seg('dpi','清晰度',[['150','一般 150'],['200','清晰 200'],['300','列印 300']],'200');S.tip=text('');S.b=button('開始轉換','img','pri',doToImg);},
    toimgpdf(){paperRow(false);seg('dir','方向',[['a','自動'],['p','直式'],['l','橫式']],'a');seg('mar','邊界',[['0','無'],['10','小'],['20','大']],'10');input('out','檔名','','圖片合併_'+today()+'.pdf');if(!H.phone)text('存到第一張圖片旁邊，不會改到原本的圖片');button('製作 PDF','doc','pri',doImgPdf);button('快速列印','prn','k-p',()=>{H.openTool('print',S.files.map(f=>({path:f.path,name:f.name,size:f.size})));});},
    imgsize(){seg('act','要做',[['c','壓縮'],['e','放大']],'c');seg('q','畫質',[['0.85','高'],['0.72','一般'],['0.5','最小檔']],'0.72');seg('px','尺寸',[['1','不變'],['0.75','75%'],['0.5','50%']],'1');seg('by','倍數',[['2','2 倍'],['4','4 倍']],'2');S.tip=text('');S.b=button('開始壓縮','zip','pri',()=>o.act==='e'?doEnlarge():doShrink());},
    lock(){input('pw','密碼','設定開啟密碼','','type="password" autocomplete="new-password"');input('pw2','再一次','再輸入一次','','type="password" autocomplete="new-password"');text('打開新檔時要輸入這個密碼（AES-256 加密）。密碼忘記就打不開，Surge 不會記住。');input('out','檔名','',stem(F().name)+'_加密.pdf');button('加上密碼','lock','pri',doLock);},
    unlock(){text('會存成一個不用密碼的新檔，原本的檔案不變。');input('out','檔名','',stem(F().name)+'_解密.pdf');button('存成沒有密碼的檔案','unlock','pri',doUnlock);},
    form(){seg('flat','填完後',[['0','還能再改'],['1','鎖定內容']],'0');input('out','檔名','',stem(F().name)+'_已填.pdf');button('存成新檔','form','pri',doForm);},
    text(){input('range','頁面','全部，或輸入 1-3,5','');button('複製全部','dup','k-c',doCopy);button('存成文字檔','txt','pri',doText);},
    print(){
      const b=U.el('<button class="pt-in pt-sel"><span class="ell"></span><span class="mut"></span></button>');b.onclick=choosePrinter;S.pb=b;row('印表機',b);
      S.paperBtn=paperRow(true);if(!IMG())input('range',H.phone?'範圍':'列印範圍','全部，或輸入 1-3,5','');
      const st=U.el('<div class="pt-step"><button class="btn k-c" data-d="-1" aria-label="減少">−</button><span></span><button class="btn k-c" data-d="1" aria-label="增加">＋</button></div>');if(!o.copies)o.copies=1;const p=()=>{$q(st,'span').textContent=o.copies;};p();st.onclick=e=>{const k=e.target.closest('[data-d]');if(k){o.copies=Math.max(1,Math.min(99,o.copies+ +k.dataset.d));p();status();}};row('份數',st);
      seg('color','顏色',[['c','彩色'],['g','黑白']],'c');seg('dup','單雙面',[['1','單面'],['2','雙面']],'1');S.tip=text('');S.b=button('列印','prn','k-p',doPrint);if(!S.printer)findPrinters(false);else paintPrinter();}
  };
  function changed(k){
    if(k==='range'){if(id!=='text')applyRange();}
    if((id==='num'||id==='wm')&&k!=='out')body.querySelectorAll('.pt-pg').forEach(n=>overlay(n));
    status();}
  /** 標題列、提示、按鈕上的數字 */
  function status(){
    if(!S.files.length)return;const n=S.pages.length,c=chosen().length;let pill='';
    if(W)pill='共 '+S.files.length+' 個檔案';else if(multi){const t=S.files.reduce((a,f)=>a+f.count,0);pill=S.files.length+' 個檔案，共 '+t+' 頁';}else if(IMG())pill='共 '+S.files.length+' 張';else if(mode==='sel')pill=(id==='print'?'印 ':'已選 ')+c+' 頁';else if(id==='pages')pill='剩 '+n+' 頁';else pill='共 '+F().count+' 頁';
    sub(pill);head.innerHTML=(H.phone?'<span style="flex:1;white-space:nowrap;font-size:15px">'+(IZ?'圖片':IMG()?'圖片順序':multi?'合併順序':id==='text'?'文字內容':id==='form'?'直接在格子裡填':'頁面')+'</span>':'<span class="t">'+U.bubble(T[2],T[3],34,18)+esc(T[1])+'</span><span class="pill k-g">'+pill+'</span><span class="sp"></span>');
    const add=(t,k,fn)=>{const b=U.el('<button class="btn '+k+'">'+t+'</button>');b.onclick=fn;head.appendChild(b);};
    if(IMG()||multi){add(U.ic('plus','currentColor',16)+(W?'加 Word 檔':multi?'加 PDF':'加圖片'),'k-g',()=>pick(W?'word':multi?'pdf':'image'));if(!H.phone||id==='print')add(id==='print'?'換檔案':'全部清除','out',()=>{S.files=[];S.pages=[];S.kind='';empty();});}
    else if(mode==='sel'){add('全選','k-g',()=>{S.pages.forEach(p=>{p.sel=true;});o.range='';syncRange();repaint();status();});add('全不選','out',()=>{S.pages.forEach(p=>{p.sel=false;});o.range='';syncRange();repaint();status();});}
    else if(id==='pages'&&(n!==F().count||S.pages.some((p,i)=>p.n!==i+1)))add('還原','out',()=>{S.pages=Array.from({length:F().count},(_,i)=>({n:i+1,rot:0,sel:true}));draw();status();});
    if(!H.phone&&!IMG()&&!multi)add('移除檔案','out',removeFile);
    if(id==='split'){show('n',o.how==='n');show('ranges',o.how==='r');const g=splitGroups();S.tip.textContent=g?'會做成 '+g.length+' 個檔案，放在原檔旁的「'+stem(F().name)+'_拆分」資料夾':'範圍看不懂，例如 1-3,4-6';}
    if(id==='toimg'){S.tip.textContent='存在原檔同一個資料夾，檔名「'+stem(F().name)+'_頁數」';$q(S.b,'span').textContent='開始轉換｜'+c+' 張圖片';}
    if(IZ){const e=o.act==='e';show('q',!e);show('px',!e);show('by',e);$q(S.b,'span').textContent=e?'開始放大':'開始壓縮';S.tip.textContent=e?'長寬各變 '+o.by+' 倍，像素真的增加，邊緣和線條會重新算清楚，不是只拉大。在'+(H.phone?'這支手機':'這台電腦')+'裡算，大張的要等一下。':'存成 JPG；有透明背景的存成 WebP，保留透明。照片裡的拍攝日期、地點不會留在新檔。';}
    if(id==='print'){const k=IMG()?S.files.length:c,sheets=(o.dup==='2'?Math.ceil(k/2):k)*o.copies;$q(S.b,'span').textContent=S.printer&&S.printer.system?'前往列印':'列印｜'+k+' 頁 × '+o.copies+' 份';S.tip.textContent='共用 '+sheets+' 張紙'+(o.dup==='2'&&S.printer&&!S.printer.duplex&&!S.printer.system?'。這台印表機沒有自動雙面，會先印一面，再請你把紙翻面放回去':'')+(S.printer&&S.printer.warn?'。印表機回報：'+S.printer.warn:'');}
  }
  function build(){el.querySelector('.pt-side').classList.remove('hidden');opts.innerHTML='';go.innerHTML='';if(S.fr){S.fr.remove();S.fr=null;}
    for(const k of ['out'])if(!multi&&!IP)delete o[k];
    DEF[id]();if(!IMG()&&!multi)fileRow();setHint(IZ?'做好的存成新檔放在原圖旁邊，原圖不動':W?'用這台電腦的 Word 在背景轉，不會打開視窗；新檔存在原檔旁邊':multi?'由上到下依序合併，按箭頭或'+(H.phone?'按住':'直接')+'拖動調整順序':id==='toimgpdf'?'一張圖片一頁，按左右箭頭或'+(H.phone?'按住':'直接')+'拖動調整順序':'');draw();status();}

  // --- 做事 ---
  async function run(fn){if(busy)return;busy=true;try{await fn();}catch(e){if(e&&e.message!=='cancel'){console.error(e);U.toast(e.user?e.message:'處理失敗：'+(e&&e.message||e));}}finally{busy=false;}}
  function progress(t){const d=U.busy(t);const f=x=>{const b=document.querySelector('.busy .bm');if(b)b.textContent=x;};return {d,f};}
  const outName=(def)=>{let n=(o.out||'').trim()||def;n=n.replace(/[\\/:*?"<>|]/g,'_');return /\.pdf$/i.test(n)?n:n+'.pdf';};
  function done(path,title,extra){const nm=path.split(/[\\/]/).pop(),dir=H.dirLabel(path);
    const d=U.dialog('<h3>'+esc(title)+'</h3><p>'+esc(nm)+'</p><p class="mut" style="font-size:13px">存在：'+esc(dir)+(extra?'<br>'+esc(extra):'')+'</p><div class="acts"><button class="btn out" data-a="x">好</button><button class="btn k-y" data-a="dir">打開資料夾</button><button class="btn pri" data-a="open">開啟</button></div>');
    d.node.addEventListener('click',e=>{const a=e.target.closest('[data-a]');if(!a)return;d.close();if(a.dataset.a==='open')H.open(path);if(a.dataset.a==='dir')H.reveal(path);});}
  async function savePdf(doc,def,title,extra){const b=doc instanceof Uint8Array?doc:await doc.save({useObjectStreams:true});const p=await H.save(H.dirOf(F().path),'',outName(def),b);done(p,title,(extra?extra(b.length):'')||U.size(b.length));return p;}
  async function copyTo(f,idx){const L=await lib(),src=f._src||(f._src=await editPdf(f)),n=await L.PDFDocument.create();(await n.copyPages(src,idx)).forEach(p=>n.addPage(p));return n;}
  async function doMerge(){if(S.files.length<2)throw fail('至少要兩個 PDF 才能合併');const p=progress('合併中…');try{const L=await lib(),out=await L.PDFDocument.create();let i=0;for(const f of S.files){p.f('合併中 '+(++i)+' / '+S.files.length);await tick();const s=await editPdf(f);(await out.copyPages(s,s.getPageIndices())).forEach(x=>out.addPage(x));}await savePdf(out,'合併.pdf','合併完成');}finally{p.d();}}
  function splitGroups(){const n=F().count,g=[];if(o.how==='one'){for(let i=1;i<=n;i++)g.push([i]);return g;}if(o.how==='n'){const k=Math.max(1,parseInt(o.n,10)||1);for(let i=1;i<=n;i+=k)g.push(Array.from({length:Math.min(k,n-i+1)},(_,j)=>i+j));return g;}
    const t=String(o.ranges||'').replace(/[，、；;]/g,',').split(',').filter(x=>x.trim());if(!t.length)return null;for(const x of t){const r=parseRange(x,n);if(!r||!r.length)return null;g.push(r);}return g;}
  async function doSplit(){const g=splitGroups(),f=F();if(!g)throw fail('請輸入範圍，例如 1-3,4-6');const p=progress('拆分中…');let path='';try{const w=String(f.count).length;let i=0;let sf=stem(f.name)+'_拆分';for(const r of g){p.f('拆分中 '+(++i)+' / '+g.length);const d=await copyTo(f,r.map(x=>x-1)),a=r[0],b=r[r.length-1];const x=await H.save(H.dirOf(f.path),sf,stem(f.name)+'_第'+pad(a,w)+(a===b?'':'-'+pad(b,w))+'頁.pdf',await d.save({useObjectStreams:true}),i===1);path=x;if(i===1)sf=H.dirOf(x).split(/[\\/]/).pop();}}finally{p.d();}doneDir(path,'拆分完成','共 '+g.length+' 個檔案');}
  function doneDir(path,title,extra){const dir=H.dirOf(path);const d=U.dialog('<h3>'+esc(title)+'</h3><p>'+esc(extra)+'</p><p class="mut" style="font-size:13px">存在：'+esc(H.dirLabel(path))+'</p><div class="acts"><button class="btn out" data-a="x">好</button><button class="btn pri" data-a="dir">打開資料夾</button></div>');d.node.addEventListener('click',e=>{const a=e.target.closest('[data-a]');if(!a)return;d.close();if(a.dataset.a==='dir')H.openDir(dir);});}
  async function doPages(){const f=F();if(S.pages.length===f.count&&S.pages.every((p,i)=>p.n===i+1))throw fail('還沒有刪除或移動任何頁面');const p=progress('處理中…');try{await savePdf(await copyTo(f,S.pages.map(x=>x.n-1)),'整理.pdf','完成',null);}finally{p.d();}}
  async function doCompress(){const f=F(),p=progress('壓縮中…');try{const L=await lib(),d=await editPdf(f);await compress(d,L,o.lv,(a,b)=>p.f('壓縮中 '+a+' / '+b));const b=await d.save({useObjectStreams:true});if(b.length>f.size*.97)throw fail('這份 PDF 已經很小，沒辦法再壓縮，沒有存新檔');await savePdf(b,'壓縮.pdf','壓縮完成',n=>U.size(f.size)+' → '+U.size(n)+'，少了 '+Math.round((1-n/f.size)*100)+'%');}finally{p.d();}}
  async function doRotate(){if(!S.pages.some(p=>p.rot))throw fail('還沒有轉任何頁面');const p=progress('處理中…');try{const L=await lib(),d=await editPdf(F());S.pages.forEach(x=>{if(x.rot){const g=d.getPage(x.n-1);g.setRotation(L.degrees((((g.getRotation().angle+x.rot)%360)+360)%360));}});await savePdf(d,'旋轉.pdf','完成');}finally{p.d();}}
  async function doStamp(w){if(w&&!o.text.trim())throw fail('請輸入水印文字');const p=progress('處理中…');try{const L=await lib(),d=await editPdf(F()),font=await embedFont(d),n=d.getPageCount();for(let i=0;i<n;i++){const g=d.getPage(i),v=visual(g);drawPlan(L,g,w?wmPlan(o,v.vw,v.vh,(t,s)=>font.widthOfTextAtSize(t,s)):numPlan(o,i,n,v.vw,v.vh),font,v);if(i%20===0){p.f('處理中 '+(i+1)+' / '+n);await tick();}}await savePdf(d,w?'水印.pdf':'頁碼.pdf','完成');}finally{p.d();}}
  /** Word 轉 PDF、轉圖片：一個一個轉，有失敗的繼續轉下一個，最後一起說明 */
  async function doWord(img){const fs=S.files.slice(),bad=[];let path='',ok=0,pg=0;const p=progress('轉換中…');
    try{let i=0;for(const f of fs){const at=fs.length>1?'（'+(++i)+' / '+fs.length+'）':'';p.f('Word 轉換中'+at);let x=null;
      try{const b=await H.word(f.path),dir=H.dirOf(f.path);
        if(!img)path=await H.save(dir,'',stem(f.name)+'.pdf',b);
        else{x={name:f.name,path:f.path,bytes:b};await openPdf(x);const w=Math.max(2,String(x.count).length);
          for(let n=1;n<=x.count;n++){p.f('存成圖片 '+n+' / '+x.count+at);const v=(await x.pdf.getPage(n)).getViewport({scale:1}),cv=await renderPage(x,n,v.width/72*+o.dpi),t=await bytesOf(await toBlob(cv,o.fmt==='png'?'image/png':'image/jpeg',.92));cv.width=0;path=await H.save(dir,'',stem(f.name)+'_'+pad(n,w)+'.'+o.fmt,t);pg++;}}
        ok++;}
      catch(e){if(/沒有安裝 Word/.test(e.message))throw fail(e.message);bad.push('「'+f.name+'」'+e.message);}finally{if(x&&x.pdf)x.pdf.destroy();}}
    }finally{p.d();}
    const no=bad.length?'沒有轉成：'+bad.join('；'):'';
    if(!ok)throw fail(no);
    if(!img&&fs.length===1)done(path,'轉換完成');else doneDir(path,bad.length?'部分完成':'轉換完成',(img?'共 '+pg+' 張圖片':'共 '+ok+' 個 PDF')+(no?'。'+no:''));}
  const hasAlpha=bm=>{const k=Math.min(1,600/Math.max(bm.width,bm.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(bm.width*k));c.height=Math.max(1,Math.round(bm.height*k));const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(bm,0,0,c.width,c.height);const d=x.getImageData(0,0,c.width,c.height).data;for(let i=3;i<d.length;i+=4)if(d[i]<250)return true;return false;};
  function doShrink(){const k=+o.px,q=+o.q;addJob('壓縮',S.files,async(f,bm)=>{const al=hasAlpha(bm),c=document.createElement('canvas');c.width=Math.max(1,Math.round(bm.width*k));c.height=Math.max(1,Math.round(bm.height*k));const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(bm,0,0,c.width,c.height);bm.close();
    const b=await bytesOf(await toBlob(c,al?'image/webp':'image/jpeg',q)),n=c.width+'×'+c.height;c.width=0;if(b.length>=f.size)throw fail('已經很小，再壓也不會變小');return [stem(f.name)+'_壓縮.'+(al?'webp':'jpg'),b,n];});}
  function doEnlarge(){const s=+o.by,big=H.phone?4e7:1.2e8;
    addJob('放大',S.files,async(f,bm,j)=>{const W=bm.width*s,Q=bm.height*s;if(W*Q>big||Math.max(W,Q)>16000)throw fail('原本是 '+bm.width+'×'+bm.height+'，放大 '+s+' 倍會太大，'+(s>2?'請改選 2 倍':(H.phone?'這支手機':'這台電腦')+'的記憶體不夠'));
      const al=hasAlpha(bm),ty=/\.webp$/i.test(f.name)?'webp':al||/\.(png|bmp)$/i.test(f.name)?'png':'jpeg';
      if(!j.w)j.w=new Worker(new URL(H.base+'vendor/sr/sr-worker.js',location.href));const w=j.w;let p0=0;
      const blob=await new Promise((ok,no)=>{j.cancel=()=>no(fail('cancel'));w.onerror=()=>no(fail('放大失敗'));w.onmessage=e=>{const d=e.data;if(d.blob)ok(d.blob);else if(d.err)no(fail(d.err));else{let t='';if(!p0)p0=[d.p,Date.now()];else{const left=(Date.now()-p0[1])/(d.p-p0[0])*(1-d.p)/1000;if(left>3)t='約剩 '+(left>=90?Math.round(left/60)+' 分鐘':Math.ceil(left)+' 秒');}j.say(d.p,t);}};w.postMessage({bitmap:bm,scale:s,type:'image/'+ty,alpha:al},[bm]);});
      return [stem(f.name)+'_放大'+s+'倍.'+(ty==='jpeg'?'jpg':ty),await bytesOf(blob),W+'×'+Q];});}
  async function doToImg(){const c=chosen(),f=F();if(!c.length)throw fail('先勾選要轉的頁面');const p=progress('轉換中…');let path='';try{const w=Math.max(2,String(f.count).length);let i=0;for(const x of c){p.f('轉換中 '+(++i)+' / '+c.length);const v=(await f.pdf.getPage(x.n)).getViewport({scale:1}),cv=await renderPage(f,x.n,v.width/72*+o.dpi),b=await bytesOf(await toBlob(cv,o.fmt==='png'?'image/png':'image/jpeg',.92));cv.width=0;path=await H.save(H.dirOf(f.path),'',stem(f.name)+'_'+pad(x.n,w)+'.'+o.fmt,b);}}finally{p.d();}doneDir(path,'轉換完成','共 '+c.length+' 張圖片');}
  async function doImgPdf(){const p=progress('製作中…');try{const L=await lib(),d=await L.PDFDocument.create();let i=0;for(const f of S.files){p.f('製作中 '+(++i)+' / '+S.files.length);await tick();const im=await embedImage(d,f);f.bytes=null;
      if(o.paper==='same'){const k=Math.min(.75,14400/Math.max(im.width,im.height));d.addPage([im.width*k,im.height*k]).drawImage(im,{x:0,y:0,width:im.width*k,height:im.height*k});continue;}
      let [w,h]=sizeMm().map(x=>x*MM);const land=o.dir==='l'||(o.dir==='a'&&im.width>im.height);if(land!==(w>h)&&!(o.dir==='a'&&im.width===im.height))[w,h]=[h,w];const m=Math.min(+o.mar*MM,Math.min(w,h)*.2),s=Math.min((w-2*m)/im.width,(h-2*m)/im.height);d.addPage([w,h]).drawImage(im,{x:(w-im.width*s)/2,y:(h-im.height*s)/2,width:im.width*s,height:im.height*s});}
    await savePdf(d,'圖片合併.pdf','PDF 做好了');}finally{p.d();}}
  async function doLock(){if(!o.pw)throw fail('請輸入密碼');if(o.pw!==o.pw2)throw fail('兩次輸入的密碼不一樣');const p=progress('加密中…');try{const d=await editPdf(F());d.encrypt({userPassword:o.pw,ownerPassword:o.pw,permissions:{printing:'highResolution',modifying:true,copying:true,annotating:true,fillingForms:true,contentAccessibility:true,documentAssembly:true}});await savePdf(d,'加密.pdf','已加上密碼');o.pw=o.pw2='';opts.querySelectorAll('input[type=password]').forEach(x=>{x.value='';});}finally{p.d();}}
  async function doUnlock(){const p=progress('解密中…');try{const L=await lib(),f=F();let d;try{d=await L.PDFDocument.load(f.bytes,{password:f.password||'',updateMetadata:false});}catch(e){throw fail('這種加密方式解不開：'+(e&&e.message||e));}
      const N=L.PDFName;for(const [r,x] of d.context.enumerateIndirectObjects())if(x instanceof L.PDFDict&&String(x.get(N.of('Filter')))==='/Standard'&&x.has(N.of('O'))&&x.has(N.of('U')))d.context.delete(r);
      await savePdf(d,'解密.pdf','已移除密碼');}finally{p.d();}}

  // --- 提取文字 ---
  async function textView(){const my=++token;body.innerHTML='<div class="pt-empty"><span class="spin"></span><span>讀取文字…</span></div>';const f=F();S.txt=[];let got=false;for(let i=1;i<=f.count;i++){const t=await pageText(f,i);if(my!==token||dead)return;S.txt.push(t);if(t)got=true;}
    if(!got){body.innerHTML='<div class="pt-empty">'+U.bubble('txt','k',66,34)+'<span>這份'+(f.word?'檔案':' PDF ')+'裡沒有文字（多半是掃描的圖片），取不出來</span></div>';return;}
    body.innerHTML='';S.ta=U.el('<textarea class="pt-txt" spellcheck="false"></textarea>');body.appendChild(S.ta);fillText();applyZoom();}
  function fillText(){if(!S.ta)return;const r=parseRange(o.range,F().count);const a=r&&r.length?r:S.txt.map((_,i)=>i+1);S.ta.value=a.map(n=>(a.length>1?'【第 '+n+' 頁】\n':'')+S.txt[n-1]).join('\n\n');}
  const needText=()=>{if(!S.ta||!S.ta.isConnected||!S.ta.value)throw fail('沒有文字可以'+'取出');return S.ta.value;};
  async function doCopy(){await H.copy(needText());U.toast('已複製文字');}
  async function doText(){const t=needText(),f=F();const p=await H.save(H.dirOf(f.path),'',stem(f.name)+'_文字.txt',new TextEncoder().encode('\ufeff'+t.replace(/\r?\n/g,'\r\n')));done(p,'已存成文字檔');}
  if(id==='text'){const c0=changed;changed=k=>{c0(k);if(k==='range')fillText();};}

  // --- 填表單：在頁面上直接填 ---
  async function formView(){const my=++token,f=F();body.innerHTML='<div class="pt-empty"><span class="spin"></span><span>讀取表單…</span></div>';S.val=S.val&&S.valFor===f?S.val:{};S.valFor=f;const ps=[];let cnt=0;
    for(let i=1;i<=f.count;i++){const pg=await f.pdf.getPage(i),an=(await pg.getAnnotations()).filter(a=>a.subtype==='Widget'&&a.fieldName&&!a.hidden&&(a.fieldType==='Tx'||a.fieldType==='Ch'||(a.fieldType==='Btn'&&(a.checkBox||a.radioButton))));if(my!==token||dead)return;if(an.length){ps.push([i,pg,an]);cnt+=an.length;}}
    if(!cnt){body.innerHTML='<div class="pt-empty">'+U.bubble('form','o',66,34)+'<span>這份 PDF 沒有可以填的欄位</span></div>';return;}
    const box=U.el('<div class="pt-form"></div>');body.innerHTML='';body.appendChild(box);
    for(const [i,pg,an] of ps){const v=pg.getViewport({scale:1}),fp=U.el('<div class="pt-fp" style="aspect-ratio:'+v.width+'/'+v.height+'"><img alt="第 '+i+' 頁"></div>');box.appendChild(fp);applyZoom();
      for(const a of an){const r=v.convertToViewportRectangle(a.rect),x=Math.min(r[0],r[2]),y=Math.min(r[1],r[3]),w=Math.abs(r[2]-r[0]),h=Math.abs(r[3]-r[1]),key=a.fieldName;let n;const ro=a.readOnly;
        if(a.fieldType==='Btn'){const val=a.checkBox?a.exportValue:a.buttonValue;n=U.el('<div class="f ck" data-t="'+(a.checkBox?'check':'radio')+'">'+U.ic('check','#0f6f5f',20,3)+'</div>');if(!(key in S.val)&&a.fieldValue&&a.fieldValue!=='Off')S.val[key]={t:a.checkBox?'check':'radio',v:a.fieldValue,init:true};n._k=key;n._v=val;
          const same=()=>box.querySelectorAll('.f.ck').forEach(m=>{if(m._k===key)m.classList.toggle('on',!!S.val[key]&&S.val[key].v===m._v);});if(!ro)n.onclick=()=>{const on=n.classList.contains('on');S.val[key]={t:a.checkBox?'check':'radio',v:on&&a.checkBox?'':val,i:a.checkBox?undefined:val};same();};n._s=same;}
        else if(a.fieldType==='Ch'){n=U.el('<select class="f"'+(a.multiSelect?' multiple':'')+'>'+(a.multiSelect?'':'<option value=""></option>')+(a.options||[]).map(z=>'<option value="'+esc(z.displayValue)+'">'+esc(z.displayValue)+'</option>').join('')+'</select>');const cur=[].concat(S.val[key]?S.val[key].v:a.fieldValue||[]);[...n.options].forEach(z=>{z.selected=cur.includes(z.value)||(a.options||[]).some(q=>q.displayValue===z.value&&cur.includes(q.exportValue)&&z.value);});n.onchange=()=>{S.val[key]={t:'choice',v:[...n.selectedOptions].map(z=>z.value).filter(Boolean)};};}
        else{n=U.el(a.multiLine?'<textarea class="f"></textarea>':'<input class="f">');n.value=S.val[key]?S.val[key].v:(a.fieldValue||'');if(a.maxLen)n.maxLength=a.maxLen;if(a.password)n.type='password';n._k=key;n.oninput=()=>{S.val[key]={t:'text',v:n.value};box.querySelectorAll('input.f,textarea.f').forEach(m=>{if(m!==n&&m._k===key)m.value=n.value;});};}
        if(ro)n.disabled=true;if(a.required)n.classList.add('req');const fs=a.multiLine?11:Math.max(6,Math.min(h*.62,16));n.style.cssText='left:'+x/v.width*100+'%;top:'+y/v.height*100+'%;width:'+w/v.width*100+'%;height:'+h/v.height*100+'%;font-size:'+(fs/v.width*100)+'cqw';if(a.alternativeText)n.title=a.alternativeText;fp.appendChild(n);if(n._s)n._s();}
      renderPage(f,i,H.phone?1100:1400).then(c=>toBlob(c,'image/jpeg',.88)).then(b=>{$q(fp,'img').src=URL.createObjectURL(b);}).catch(()=>{});}
  }
  async function doForm(){const ks=Object.keys(S.val||{}).filter(k=>!S.val[k].init);if(!ks.length)throw fail('還沒有填任何欄位');const p=progress('處理中…');try{const L=await lib(),d=await editPdf(F()),fm=d.getForm();if(fm.hasXFA&&fm.hasXFA())fm.deleteXFA();const font=await embedFont(d);
      for(const k of ks){const x=S.val[k],fd=fm.getFieldMaybe(k);if(!fd)continue;
        if(fd instanceof L.PDFTextField){if(fd.isRichFormatted&&fd.isRichFormatted())fd.disableRichFormatting();fd.setText(x.v||undefined);fd.updateAppearances(font);}
        else if(fd instanceof L.PDFCheckBox){x.v?fd.check():fd.uncheck();}
        else if(fd instanceof L.PDFRadioGroup){setRadio(L,fd,x.v);}
        else if(fd instanceof L.PDFDropdown||fd instanceof L.PDFOptionList){if(!x.v.length)fd.clear();else fd.select(x.v.length===1?x.v[0]:x.v);fd.updateAppearances(font);}}
      if(o.flat==='1')try{fm.flatten({updateFieldAppearances:false});}catch(e){fm.getFields().forEach(q=>q.enableReadOnly());}
      await savePdf(await d.save({useObjectStreams:true,updateFieldAppearances:false}),'已填.pdf','完成');}finally{p.d();}}
  function setRadio(L,fd,val){const N=L.PDFName,ws=fd.acroField.getWidgets();fd.acroField.dict.set(N.of('V'),N.of(val));ws.forEach(w=>{const on=w.getOnValue();w.setAppearanceState(on&&on.decodeText()===val?on:N.of('Off'));});}

  // --- 快速列印 ---
  function paintPrinter(){const p=S.printer;if(!S.pb)return;S.pb.children[0].textContent=p?p.name:S.finding?'尋找印表機…':'沒有找到印表機';S.pb.children[1].textContent=(p&&p.def?'預設 ':'')+'▾';if(p&&o.paper!=='custom'){const z=SIZES.find(x=>x[0]===o.paper);if(z&&!paperOk(p,z)){o.paper='A4';}}if(S.paperBtn)S.paperBtn._paint();status();}
  async function findPrinters(force){if(S.finding)return;S.finding=true;paintPrinter();try{S.list=await H.printers(force);S.list.forEach(p=>{if(isL5190(p))p.duplex=false;});}catch(e){S.list=[];S.perr=e.message;}S.finding=false;if(dead)return;
    // L5190 優先當預設，再來是系統預設的印表機
    if(!S.printer||force){S.printer=S.list.find(p=>isL5190(p)&&!p.offline)||S.list.find(isL5190)||S.list.find(p=>p.def)||S.list[0]||null;}if(id==='print'&&S.files.length)paintPrinter();}
  async function choosePrinter(){if(S.finding){U.toast('正在尋找印表機，請稍等');return;}
    const l=S.list||[];const sh=U.sheet('<h3>'+U.ic('prn','#5f3dc4',20)+'選印表機</h3><div style="display:flex;flex-direction:column;gap:8px">'+l.map((p,i)=>'<button class="pt-prow '+(p===S.printer?'on':'')+'" data-p="'+i+'">'+U.bubble(p.system?'app':'prn',p.system?'k':isL5190(p)?'g':'p',34,18)+'<span class="tx"><span class="ell">'+esc(p.name)+'</span><span>'+esc(p.note||'')+'</span></span></button>').join('')+(l.length?'':'<span class="pt-hint" style="font-size:14px">'+esc(H.noPrinter)+'</span>')+'</div><div class="grid2"><button class="btn out" data-a="re">重新尋找</button><button class="btn k-c" data-a="add">'+esc(H.addPrinterLabel)+'</button></div>');
    sh.node.addEventListener('click',async e=>{const b=e.target.closest('[data-p],[data-a]');if(!b)return;sh.close();if(b.dataset.p){S.printer=l[+b.dataset.p];paintPrinter();return;}if(b.dataset.a==='re'){findPrinters(true);return;}
      try{const n=await H.addPrinter();if(n){S.list=[n].concat(l.filter(x=>x.uri!==n.uri));S.printer=n;paintPrinter();}}catch(er){U.toast(er.message);}});}
  async function doPrint(){if(S.finding)throw fail('正在尋找印表機，請稍等');const pr=S.printer;if(!pr)throw fail('還沒有印表機，請按「印表機」選一台');
    const src=IMG()?S.files.map(f=>({img:f})):chosen().map(p=>({pdf:F().pdf,n:p.n}));if(!src.length)throw fail('先勾選要印的頁面');
    if(!IMG()&&parseRange(o.range,S.pages.length)===null)throw fail('列印範圍看不懂，例如 1-3,5');
    const mm=sizeMm(),duplex=o.dup==='2'&&src.length>1,gray=o.color==='g',z=SIZES.find(x=>x[0]===o.paper);const job=await H.printBegin();const p=progress('準備列印…');
    const info={w:mm[0],h:mm[1],pwg:z?z[4]:'custom_surge_'+mm[0]+'x'+mm[1]+'mm',color:!gray,title:(IMG()?S.files[0]:F()).name};
    try{
      let i=0;for(const s of src){p.f('準備列印 '+(++i)+' / '+src.length);await H.printPage(job,i,await sheetOf(s,mm,gray));if(s.img)s.img.bytes=null;}
      if(!duplex||pr.duplex||pr.system){p.f('送到印表機…');const r=await H.printGo(job,pr,Object.assign({duplex:duplex&&!pr.system,two:duplex,order:printOrder(src.length,o.copies,duplex)},info));p.d();U.toast(r||'已送出列印');}
      else{ // 沒有自動雙面：先印正面，翻面放回去再印背面
        const all=printOrder(src.length,o.copies,true);if(all.length%2)all.push(0);const fr=all.filter((_,k)=>k%2===0),bk=all.filter((_,k)=>k%2===1);while(bk.length&&bk[bk.length-1]===0)bk.pop();
        p.f('送出正面…');await H.printGo(job,pr,Object.assign({duplex:false,order:fr},info));p.d();
        const ok=await U.confirmBox('正面已送出，共 '+fr.length+' 張','等正面全部印完。把整疊紙拿起來，左右翻面（頁首一樣朝上），放回進紙匣，再按「印背面」。','印背面');
        if(ok){const q=progress('送出背面…');try{await H.printGo(job,pr,Object.assign({duplex:false,order:bk},info));U.toast('背面已送出');}finally{q.d();}}}
    }finally{p.d();H.printEnd(job);}}

  empty();
  if(init&&init.length)setTimeout(()=>addFiles(init),0);
  else if(last&&!multi&&!IP&&id!=='unlock'&&!H.phone)setTimeout(()=>{if(!dead&&!S.files.length)addFiles([last],'pdf');},0);
  return {addFiles:l=>addFiles(l),pick:()=>pick(),el,state:S,destroy(){dead=true;token++;if(io)io.disconnect();el.remove();}};
}
function cats(onPick){const n=U.el('<div class="pt-cats">'+TOOLS.map(t=>'<button class="pt-cat" data-t="'+t[0]+'" style="background:var(--'+t[3]+'-l);color:var(--'+t[3]+'-t)">'+U.bubble(t[2],t[3],42,22)+'<span>'+t[1]+'</span></button>').join('')+'</div>');n.onclick=e=>{const b=e.target.closest('[data-t]');if(b)onPick(b.dataset.t);};return n;}
window.SPdf={TOOLS,SIZES,init:h=>{H=h;if(h.word&&!toolName('wordpdf'))TOOLS.splice(TOOLS.findIndex(t=>t[0]==='toimgpdf')+1,0,...WORD);},mount,cats,toolName,_t:{parseRange,rangeText,printOrder,exifOrient,paperOk,numPlan,wmPlan}};
})();
