/* 檔案分析方塊圖（squarified treemap），大小依面積，顏色依檔案類型 */
(function(){
const FILL={image:['#cdeee2','#3fb1a5'],video:['#fbe3c2','#f08a5b'],audio:['#ece4ff','#9b85d6'],doc:['#dcf5f7','#5aa7dc'],apk:['#f6ead9','#c58b55'],zip:['#eef3c8','#93b04a'],other:['#e9ecef','#97a2ab']};
const DIRC=['#fdf3dc','#fbf7ec','#fffaf0','#fdf7e5'];
function squarify(items,x,y,w,h){
  const out=[]; let list=items.slice(); const total=list.reduce((a,b)=>a+b.v,0); if(total<=0||w<=0||h<=0)return out;
  const scale=w*h/total; list.forEach(i=>i.a=i.v*scale);
  let row=[];
  const worst=(r,len)=>{const s=r.reduce((a,b)=>a+b.a,0);let mx=-Infinity,mn=Infinity;r.forEach(i=>{mx=Math.max(mx,i.a);mn=Math.min(mn,i.a);});const s2=s*s,l2=len*len;return Math.max(l2*mx/s2,s2/(l2*mn));};
  function layout(r){const s=r.reduce((a,b)=>a+b.a,0);
    if(w>=h){const cw=s/h;let cy=y;r.forEach(i=>{const ih=i.a/cw;out.push({x,y:cy,w:cw,h:ih,item:i.it});cy+=ih;});x+=cw;w-=cw;}
    else{const ch=s/w;let cx=x;r.forEach(i=>{const iw=i.a/ch;out.push({x:cx,y,w:iw,h:ch,item:i.it});cx+=iw;});y+=ch;h-=ch;}}
  while(list.length){const it=list[0];const len=Math.min(w,h);
    if(!row.length||worst(row.concat([it]),len)<=worst(row,len)){row.push(it);list.shift();}
    else{layout(row);row=[];}}
  if(row.length)layout(row);
  return out;
}
function fit(ctx,t,maxw){if(ctx.measureText(t).width<=maxw)return t;let lo=0,hi=t.length;while(lo<hi){const m=(lo+hi+1)>>1;if(ctx.measureText(t.slice(0,m)+'…').width<=maxw)lo=m;else hi=m-1;}return lo?t.slice(0,lo)+'…':'';}
function draw(canvas,node,size){
  const dpr=window.devicePixelRatio||1, W=canvas.clientWidth, H=canvas.clientHeight;
  canvas.width=W*dpr; canvas.height=H*dpr;
  const ctx=canvas.getContext('2d'); ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,W,H);
  const hits=[];
  const font="'Huninn','Microsoft JhengHei',sans-serif";
  function box(n,x,y,w,h,depth){
    if(w<2||h<2)return;
    const isDir=n.dir;
    const f=isDir?DIRC[depth%DIRC.length]:(FILL[n.type]||FILL.other)[0];
    const st=isDir?'rgba(196,150,90,.55)':(FILL[n.type]||FILL.other)[1];
    ctx.fillStyle=f; ctx.strokeStyle=st; ctx.lineWidth=1;
    const r=Math.min(8,w/4,h/4);
    ctx.beginPath(); ctx.roundRect(x+.5,y+.5,w-1,h-1,r); ctx.fill(); ctx.stroke();
    hits.push({x,y,w,h,item:n,depth});
    const head=isDir&&n.children&&n.children.length&&h>34&&w>40?20:0;
    if(w>46&&h>18){
      ctx.fillStyle='#4a3a32'; ctx.font=(depth===0?14:12)+'px '+font; ctx.textBaseline='top';
      const label=n.name+'｜'+size(n.size);
      if(head){ctx.fillText(fit(ctx,label,w-10),x+6,y+4);}
      else if(!isDir||!n.children){const t1=fit(ctx,n.name,w-10);ctx.fillText(t1,x+6,y+5);if(h>36){ctx.fillStyle='#7d6b5f';ctx.fillText(fit(ctx,size(n.size),w-10),x+6,y+21);}}
    }
    if(isDir&&n.children&&n.children.length&&w>24&&h>(head?40:24)){
      const pad=3, ix=x+pad, iy=y+(head||pad), iw=w-pad*2, ih=h-(head||pad)-pad;
      const items=n.children.map(c=>({v:c.size,it:c}));
      squarify(items,ix,iy,iw,ih).forEach(rc=>box(rc.item,rc.x,rc.y,rc.w,rc.h,depth+1));
    }
  }
  if(node&&node.children){
    const items=node.children.map(c=>({v:c.size,it:c}));
    squarify(items,0,0,W,H).forEach(rc=>box(rc.item,rc.x,rc.y,rc.w,rc.h,0));
  }
  return hits;
}
function hit(hits,x,y){let best=null;for(const h of hits)if(x>=h.x&&x<h.x+h.w&&y>=h.y&&y<h.y+h.h)best=h;return best;}
window.TM={draw,hit,FILL};
})();
