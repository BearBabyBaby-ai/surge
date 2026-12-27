/* 檔案分析方塊圖（squarified treemap），大小依面積，顏色依檔案類型 */
(function(){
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
// 每個第一層資料夾一個色系，越往下越淺；檔案用該色系的淡色立體方塊
const HUES=['#3fb1a5','#f08a5b','#9b85d6','#5aa7dc','#e5a93a','#93b04a','#ec6b62','#c58b55','#39b6c9','#d17fb8'];
const SLATE='#97a2ab';
function mix(hex,w){const n=parseInt(hex.slice(1),16),r=n>>16,g=(n>>8)&255,b=n&255;const f=c=>Math.round(c+(255-c)*w);return 'rgb('+f(r)+','+f(g)+','+f(b)+')';}
function draw(canvas,node,size){
  const dpr=window.devicePixelRatio||1, W=canvas.clientWidth, H=canvas.clientHeight;
  canvas.width=W*dpr; canvas.height=H*dpr;
  const ctx=canvas.getContext('2d'); ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,W,H);
  const hits=[];
  const font="'Huninn','Microsoft JhengHei',sans-serif";
  const GAP=3;
  function rr(x,y,w,h,r){ctx.beginPath();ctx.roundRect(x,y,w,h,Math.max(0,Math.min(r,w/2,h/2)));}
  function box(n,x,y,w,h,depth,hue){
    const bx=x+GAP/2,by=y+GAP/2,bw=w-GAP,bh=h-GAP;
    if(bw<1.5||bh<1.5)return;
    hits.push({x:bx,y:by,w:bw,h:bh,item:n,depth});
    const kids=n.dir&&n.children&&n.children.length;
    if(n.dir){
      const head=kids&&bh>40&&bw>48?(depth===0?24:20):0;
      // 資料夾本體：色系淡色底
      ctx.fillStyle=mix(hue,depth===0?0.82:0.88); rr(bx,by,bw,bh,10); ctx.fill();
      if(head){
        // 標題列：第一層用飽和色白字，往下用淺一階的顏色深字
        ctx.save(); rr(bx,by,bw,bh,10); ctx.clip();
        ctx.fillStyle=depth===0?hue:mix(hue,0.45); ctx.fillRect(bx,by,bw,head); ctx.restore();
        ctx.fillStyle=depth===0?'#ffffff':'#4a3a32'; ctx.font=(depth===0?14:12)+'px '+font; ctx.textBaseline='middle';
        const nm=fit(ctx,n.name,bw-16), sz=size(n.size);
        const szw=ctx.measureText(sz).width;
        if(ctx.measureText(nm).width+szw+24<bw){ctx.fillText(nm,bx+8,by+head/2+1);ctx.globalAlpha=.85;ctx.fillText(sz,bx+bw-8-szw,by+head/2+1);ctx.globalAlpha=1;}
        else ctx.fillText(nm,bx+8,by+head/2+1);
        const items=n.children.map(c=>({v:c.size,it:c}));
        squarify(items,bx+2,by+head+1,bw-4,bh-head-3).forEach(rc=>box(rc.item,rc.x,rc.y,rc.w,rc.h,depth+1,hue));
      }else{
        ctx.strokeStyle=mix(hue,0.4); ctx.lineWidth=1.5; rr(bx+.75,by+.75,bw-1.5,bh-1.5,10); ctx.stroke();
        label(n,bx,by,bw,bh,depth===0);
      }
      return;
    }
    // 檔案：立體方塊（左上亮、右下深）
    const g=ctx.createLinearGradient(bx,by,bx+bw,by+bh);
    g.addColorStop(0,mix(hue,0.78)); g.addColorStop(1,mix(hue,0.5));
    ctx.fillStyle=g; rr(bx,by,bw,bh,8); ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,.9)'; ctx.lineWidth=1; rr(bx+.5,by+.5,bw-1,bh-1,8); ctx.stroke();
    label(n,bx,by,bw,bh,false);
  }
  function label(n,bx,by,bw,bh,big){
    if(bw<44||bh<20)return;
    ctx.fillStyle='#4a3a32'; ctx.font=(big?14:12)+'px '+font; ctx.textBaseline='top';
    ctx.fillText(fit(ctx,n.name,bw-12),bx+7,by+6);
    if(bh>38){ctx.fillStyle='#6b5a4e';ctx.font='12px '+font;ctx.fillText(fit(ctx,size(n.size),bw-12),bx+7,by+23);}
  }
  if(node&&node.children){
    const items=node.children.map(c=>({v:c.size,it:c}));
    let i=0;
    squarify(items,0,0,W,H).forEach(rc=>{const hue=rc.item.dir?HUES[(i++)%HUES.length]:SLATE;box(rc.item,rc.x,rc.y,rc.w,rc.h,0,hue);});
  }
  return hits;
}
function hit(hits,x,y){let best=null;for(const h of hits)if(x>=h.x&&x<h.x+h.w&&y>=h.y&&y<h.y+h.h)best=h;return best;}
window.TM={draw,hit};
})();
