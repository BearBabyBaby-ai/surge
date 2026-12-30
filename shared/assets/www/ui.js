/* Surge 共用：圖示、格式、對話框、提示 */
(function(){
const P={shield:'<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',img:'<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m3 17 5-5 4 4 3-3 6 6"/>',
vid:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/>',
mus:'<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
doc:'<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h7M9 17h5"/>',
apk:'<path d="M21 8 12 3 3 8l9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8M12 13v8"/>',
zip:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 3v4M12 9v2M12 13v2"/><rect x="10.5" y="15" width="3" height="3"/>',
dl:'<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
oth:'<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
app:'<rect x="7" y="2" width="10" height="20" rx="3"/><path d="M11 18h2"/>',
fold:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
bolt:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
trash:'<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
broom:'<path d="M14 3 9 12M5 14h9l-1 7H6z"/>',
thumb:'<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
left:'<path d="M9 3h10v18H9M3 12h10M7 8l-4 4 4 4"/>',
empty:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" stroke-dasharray="3 3"/>',
big:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 3v18"/>',
dup:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
sort:'<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>',
view:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 15h7M14 19h5"/>',
up:'<path d="M15 18 9 12l6-6"/>',
usb:'<path d="M12 2v14M8 6l4-4 4 4M7 12v2a5 5 0 0 0 10 0v-2"/>',
wifi:'<path d="M2 9a15 15 0 0 1 20 0M5 13a10 10 0 0 1 14 0M8.5 16.5a5 5 0 0 1 7 0"/><circle cx="12" cy="20" r="1"/>',
pc:'<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
phone:'<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
check:'<path d="m5 12 5 5 9-10"/>',
full:'<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
upload:'<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>',
qr:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM18 14h3M14 18v3"/>',
cam:'<path d="M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="4"/>',
chart:'<path d="M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z"/>',
plus:'<path d="M12 5v14M5 12h14"/>',
x:'<path d="M6 6l12 12M18 6 6 18"/>'};
const SOLID={g:'#3fb1a5',o:'#f08a5b',p:'#9b85d6',c:'#5aa7dc',b:'#c58b55',l:'#93b04a',r:'#ec6b62',k:'#97a2ab',y:'#e5a93a'};
const TYPE={folder:['fold','y','資料夾'],image:['img','g','圖片'],video:['vid','o','影片'],audio:['mus','p','音樂'],doc:['doc','c','文件'],apk:['apk','b','安裝檔'],zip:['zip','l','壓縮檔'],other:['oth','k','其他']};
function ic(n,color,size,sw){size=size||20;return '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="'+(color||'currentColor')+'" stroke-width="'+(sw||2)+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(P[n]||'')+'</svg>';}
function bubble(n,k,size,isz){size=size||40;isz=isz||Math.round(size*.55);return '<span class="bubble" style="width:'+size+'px;height:'+size+'px;background:'+SOLID[k]+'">'+ic(n,'#FFFFFF',isz)+'</span>';}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
let BASE=1024;
function size(b){if(b==null||b<0)return '—';const k=BASE;if(b<k)return b+' B';const u=['KB','MB','GB','TB'];let i=-1;do{b/=k;i++;}while(b>=k&&i<u.length-1);return (b>=100?b.toFixed(0):b>=10?b.toFixed(1):b.toFixed(2))+' '+u[i];}
function pad(n){return n<10?'0'+n:''+n;}
function dt(ms){if(!ms)return '';const d=new Date(ms);return d.getFullYear()+'/'+pad(d.getMonth()+1)+'/'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes());}
function num(n){return Number(n||0).toLocaleString('en-US');}
function el(html){const t=document.createElement('template');t.innerHTML=html.trim();return t.content.firstElementChild;}
let layers=[];
function pushLayer(node,onClose){document.body.appendChild(node);const L={node,onClose};layers.push(L);return ()=>closeLayer(L);}
function closeLayer(L){const i=layers.indexOf(L);if(i<0)return;layers.splice(i,1);L.node.remove();if(L.onClose)L.onClose();}
function closeTop(){if(!layers.length)return false;closeLayer(layers[layers.length-1]);return true;}
function sheet(inner,onClose){const m=el('<div class="mask"><div class="sheet" role="dialog"><span class="grab" aria-hidden="true"></span></div></div>');m.firstElementChild.insertAdjacentHTML('beforeend',inner);let close;m.addEventListener('click',e=>{if(e.target===m)close();});close=pushLayer(m,onClose);return {node:m.firstElementChild,close};}
function dialog(inner){const m=el('<div class="mask center"><div class="dlg" role="dialog"></div></div>');m.firstElementChild.innerHTML=inner;let close=pushLayer(m);m.addEventListener('click',e=>{if(e.target===m)close();});return {node:m.firstElementChild,close};}
function confirmBox(title,msg,okText,danger){return new Promise(res=>{let done=false;const d=dialog('<h3>'+esc(title)+'</h3>'+(msg?'<p>'+esc(msg)+'</p>':'')+'<div class="acts"><button class="btn out" data-a="no">取消</button><button class="btn '+(danger?'k-r':'pri')+'" data-a="ok">'+esc(okText||'確定')+'</button></div>');
  d.node.addEventListener('click',e=>{const a=e.target.closest('[data-a]');if(!a)return;done=true;d.close();res(a.dataset.a==='ok');});
  const obs=new MutationObserver(()=>{if(!d.node.isConnected){obs.disconnect();if(!done)res(false);}});obs.observe(document.body,{childList:true});});}
function prompt(title,value,okText,multi){return new Promise(res=>{let done=false;const d=dialog('<h3>'+esc(title)+'</h3>'+(multi?'<textarea></textarea>':'<input type="text">')+'<div class="acts"><button class="btn out" data-a="no">取消</button><button class="btn pri" data-a="ok">'+esc(okText||'確定')+'</button></div>');
  const inp=d.node.querySelector(multi?'textarea':'input');inp.value=value||'';setTimeout(()=>{inp.focus();if(!multi){const i=inp.value.lastIndexOf('.');inp.setSelectionRange(0,i>0?i:inp.value.length);}},50);
  const finish=ok=>{done=true;d.close();res(ok?inp.value:null);};
  d.node.addEventListener('click',e=>{const a=e.target.closest('[data-a]');if(a)finish(a.dataset.a==='ok');});
  if(!multi)inp.addEventListener('keydown',e=>{if(e.key==='Enter')finish(true);});
  const obs=new MutationObserver(()=>{if(!d.node.isConnected){obs.disconnect();if(!done)res(null);}});obs.observe(document.body,{childList:true});});}
let toastT;function toast(msg){let t=document.querySelector('.toast');if(!t){t=el('<div class="toast"></div>');document.body.appendChild(t);}t.textContent=msg;t.style.opacity='1';clearTimeout(toastT);toastT=setTimeout(()=>{t.style.opacity='0';},2600);}
let busyN=0,busyEl;function busy(msg){busyN++;if(!busyEl){busyEl=el('<div class="busy"><div><span class="spin"></span><span class="bm"></span></div></div>');document.body.appendChild(busyEl);}busyEl.querySelector('.bm').textContent=msg||'處理中…';return ()=>{busyN--;if(busyN<=0){busyN=0;if(busyEl){busyEl.remove();busyEl=null;}}};}
/* 傳輸速度與預計剩餘時間：用最近 3 秒的平均速度估算 */
function xrate(){let pts=[];return {add(done){const t=Date.now();if(pts.length&&done<pts[pts.length-1][1])pts=[];pts.push([t,done]);while(pts.length>2&&t-pts[0][0]>3000)pts.shift();},
  speed(){if(pts.length<2)return 0;const a=pts[0],b=pts[pts.length-1],d=(b[0]-a[0])/1000;return d>=0.3?Math.max(0,(b[1]-a[1])/d):0;}};}
function speedTxt(bps){return bps>0?size(Math.round(bps))+'/s':'計算速度中';}
function etaTxt(sec){if(!isFinite(sec)||sec<0)return '';sec=Math.ceil(sec);if(sec<60)return '剩約 '+sec+' 秒';const m=Math.floor(sec/60),r=sec%60;if(m<60)return '剩約 '+m+' 分'+(r?' '+r+' 秒':'');return '剩約 '+Math.floor(m/60)+' 小時 '+(m%60)+' 分';}
/** 傳輸追蹤：多個檔案依序傳時累計；overall 表示 got/total 已是整批 */
function xtrack(total){const r=xrate();let base=0,name=null,curT=0,last=0;
  return function(d){let done,tot,pct;
    if(d.overall){done=d.got;tot=d.total;}else{if(d.name!==name){if(name!=null)base+=curT||last;name=d.name;}curT=d.total||0;last=d.got;done=base+d.got;tot=total||0;}
    r.add(done);const sp=r.speed();
    if(tot>0)pct=Math.min(100,done/tot*100);else pct=d.total?Math.min(100,d.got/d.total*100):0;
    const rem=tot>0?tot-done:(d.total?d.total-d.got:-1);
    return {pct,speed:sp,speedTxt:speedTxt(sp),eta:sp>0&&rem>=0?etaTxt(rem/sp):'',etaThis:!(tot>0)};};}
window.SUI={setBase:b=>{BASE=b;},xtrack,speedTxt,etaTxt,P,SOLID,TYPE,ic,bubble,esc,size,dt,num,el,sheet,dialog,confirmBox,prompt,toast,busy,closeTop,layer:pushLayer,layerCount:()=>layers.length};
})();
