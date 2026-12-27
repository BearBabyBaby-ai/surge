/* 手機畫面投影：把 H.264 畫面解碼後畫在畫布上 */
(function(){
function codecFromSps(sps){ // sps: NAL 內容（不含起始碼）
  const h=b=>b.toString(16).padStart(2,'0');
  return 'avc1.'+h(sps[1])+h(sps[2])+h(sps[3]);
}
function findSps(buf){
  for(let i=0;i+4<buf.length;i++){
    let sc=0;
    if(buf[i]===0&&buf[i+1]===0&&buf[i+2]===1)sc=3;else if(buf[i]===0&&buf[i+1]===0&&buf[i+2]===0&&buf[i+3]===1)sc=4;
    if(sc&&(buf[i+sc]&0x1f)===7)return buf.subarray(i+sc);
  }
  return null;
}
function Mirror(canvas,onSize){
  this.canvas=canvas; this.ctx=canvas.getContext('2d'); this.onSize=onSize; this.cfg=null; this.dec=null; this.pending=null; this.needKey=true;
}
Mirror.prototype.reset=function(){try{this.dec&&this.dec.close();}catch(e){}this.dec=null;this.cfg=null;this.pending=null;this.needKey=true;};
Mirror.prototype.make=function(codec){
  try{this.dec&&this.dec.close();}catch(e){}
  this.dec=new VideoDecoder({output:f=>{const c=this.canvas;if(c.width!==f.displayWidth||c.height!==f.displayHeight){c.width=f.displayWidth;c.height=f.displayHeight;if(this.onSize)this.onSize(c.width,c.height);}this.ctx.drawImage(f,0,0);f.close();},error:e=>{console.warn('decode',e);this.needKey=true;}});
  this.dec.configure({codec,optimizeForLatency:true,hardwareAcceleration:'no-preference'});
};
Mirror.prototype.packet=function(p){
  if(p.meta)return;
  const data=p.data instanceof Uint8Array?p.data:new Uint8Array(p.data);
  if(p.config){const sps=findSps(data);if(sps){const codec=codecFromSps(sps);if(codec!==this.cfg||!this.dec||this.dec.state==='closed'){this.cfg=codec;this.make(codec);}}this.pending=data;this.needKey=true;return;}
  if(!this.dec||this.dec.state!=='configured')return;
  let buf=data;
  if(this.pending&&p.key){buf=new Uint8Array(this.pending.length+data.length);buf.set(this.pending,0);buf.set(data,this.pending.length);this.pending=null;}
  if(this.needKey&&!p.key)return;
  this.needKey=false;
  try{this.dec.decode(new EncodedVideoChunk({type:p.key?'key':'delta',timestamp:p.pts||0,data:buf}));}catch(e){this.needKey=true;}
};
window.SMirror=Mirror;
})();
