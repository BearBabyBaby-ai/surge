/* Surge 共用：Google 雲端硬碟（使用者用自己的 Google 帳號登入，只讀寫他自己的雲端硬碟）
   手機與電腦共用同一套邏輯；登入、上傳、下載與實際連線由各平台的 transport 提供：
   T = {status()->{email}|null, login()->{email}, logout(), req(method,url,body)->text, upload(items,parentId), download(list,dest), openLink(url)} */
(function(){
const U=window.SUI;
const API='https://www.googleapis.com/drive/v3';
const FOLDER='application/vnd.google-apps.folder';
const FIELDS='id,name,mimeType,size,quotaBytesUsed,modifiedTime,webViewLink,parents';
let T=null, user=null;
const names={root:'我的雲端硬碟'}, meta={};

function typeOf(mime,name){
  if(mime===FOLDER)return 'folder';
  const m=mime||'', e=(name||'').toLowerCase().split('.').pop();
  if(m.startsWith('image/'))return 'image';
  if(m.startsWith('video/'))return 'video';
  if(m.startsWith('audio/'))return 'audio';
  if(e==='apk')return 'apk';
  if(/zip|rar|7z|tar|gzip|compressed/.test(m)||/^(zip|rar|7z|tar|gz)$/.test(e))return 'zip';
  if(m.startsWith('application/vnd.google-apps.')||m.startsWith('text/')||/pdf|word|excel|sheet|presentation|powerpoint|document|msword|rtf|json/.test(m))return 'doc';
  return 'other';
}
function sizeOf(f){return +(f.size||f.quotaBytesUsed||0);}
async function J(method,url,body){const t=await T.req(method,url,body==null?null:JSON.stringify(body));return t?JSON.parse(t):null;}
async function pages(q,fields,onPage){
  let tok='', all=[];
  do{const r=await J('GET',API+'/files?pageSize=1000&q='+encodeURIComponent(q)+'&fields='+encodeURIComponent('nextPageToken,files('+fields+')')+(tok?'&pageToken='+encodeURIComponent(tok):''));
    all=all.concat(r.files||[]); tok=r.nextPageToken||''; if(onPage)onPage(all.length);}while(tok);
  return all;
}
function toEntry(f,parentPath){
  names[f.id]=f.name; meta[f.id]=f;
  const dir=f.mimeType===FOLDER;
  return {name:f.name,path:parentPath+'/'+f.id,id:f.id,dir,type:dir?undefined:typeOf(f.mimeType,f.name),size:dir?0:sizeOf(f),mtime:f.modifiedTime?Date.parse(f.modifiedTime):0,link:f.webViewLink,gdoc:/^application\/vnd\.google-apps\./.test(f.mimeType)&&!dir};
}
const idOf=p=>String(p).split('/').pop();

const GD={
  init(t){T=t;},
  user:()=>user,
  async status(){try{user=await T.status();}catch(e){user=null;}return user;},
  async login(){user=await T.login();return user;},
  async logout(){await T.logout();user=null;},
  /** 沒登入就先問要不要登入；回傳 true 表示已登入可以繼續 */
  async ensure(){
    if(user||await GD.status())return true;
    if(!await U.confirmBox('登入 Google 雲端硬碟','用你自己的 Google 帳號登入，Surge 只會讀寫你自己的雲端硬碟。','登入'))return false;
    try{await GD.login();U.toast('已登入 '+(user&&user.email||''));return true;}catch(e){U.toast(e.message||String(e));return false;}
  },
  async about(){return J('GET',API+'/about?fields='+encodeURIComponent('user(emailAddress,displayName),storageQuota'));},
  async list(path){
    const id=idOf(path);
    const fs=await pages("'"+id+"' in parents and trashed=false",FIELDS);
    return fs.map(f=>toEntry(f,path));
  },
  async search(path,q){
    const fs=await pages("name contains '"+q.replace(/\\/g,'\\\\').replace(/'/g,"\\'")+"' and trashed=false and 'me' in owners",FIELDS);
    return fs.map(f=>toEntry(f,'root/'+(f.parents&&f.parents[0]||'root')));
  },
  async mkdir(path,name){const f=await J('POST',API+'/files?fields=id,name',{name,mimeType:FOLDER,parents:[idOf(path)]});names[f.id]=f.name;return f;},
  async rename(path,name){return J('PATCH',API+'/files/'+idOf(path)+'?fields=id,name',{name});},
  async trash(paths){for(const p of paths)await J('PATCH',API+'/files/'+idOf(p)+'?fields=id',{trashed:true});return true;},
  async move(paths,dest){const d=idOf(dest);
    for(const p of paths){const id=idOf(p);const f=await J('GET',API+'/files/'+id+'?fields=parents');
      await J('PATCH',API+'/files/'+id+'?addParents='+d+'&removeParents='+encodeURIComponent((f.parents||[]).join(','))+'&fields=id',{});}return true;},
  async copy(paths,dest){const d=idOf(dest);
    for(const p of paths){const id=idOf(p);const m=meta[id];if(m&&m.mimeType===FOLDER)throw new Error('雲端硬碟的資料夾不能直接複製，請進資料夾選檔案');
      await J('POST',API+'/files/'+id+'/copy?fields=id',{parents:[d]});}return true;},
  /** 整個雲端硬碟（自己擁有的檔案）做成方塊圖用的樹 */
  async tree(onProgress){
    const root=await J('GET',API+'/files/root?fields=id');
    const fs=await pages("'me' in owners and trashed=false",'id,name,mimeType,size,quotaBytesUsed,parents,modifiedTime,webViewLink,md5Checksum',onProgress);
    const nodes={}, kids={};
    const top={name:'我的雲端硬碟',path:'root',id:root.id,dir:true,size:0,count:0,children:[]};
    nodes[root.id]=top;
    fs.forEach(f=>{const dir=f.mimeType===FOLDER;names[f.id]=f.name;meta[f.id]=f;
      nodes[f.id]={name:f.name,id:f.id,dir,gdoc:!dir&&/^application\/vnd\.google-apps\./.test(f.mimeType),type:dir?undefined:typeOf(f.mimeType,f.name),size:dir?0:sizeOf(f),count:dir?0:1,mtime:f.modifiedTime?Date.parse(f.modifiedTime):0,link:f.webViewLink,md5:f.md5Checksum,children:dir?[]:undefined,parent:(f.parents&&f.parents[0])||null};});
    const cats={image:{size:0,count:0},video:{size:0,count:0},audio:{size:0,count:0},doc:{size:0,count:0},apk:{size:0,count:0},zip:{size:0,count:0},other:{size:0,count:0}};
    let orphan=null;
    Object.values(nodes).forEach(n=>{if(n===top)return;
      let p=nodes[n.parent];
      if(!p){if(!orphan){orphan={name:'其他位置',id:'__other',dir:true,size:0,count:0,children:[],parent:root.id};}p=orphan;}
      p.children.push(n);
      if(!n.dir){cats[n.type].size+=n.size;cats[n.type].count++;}});
    if(orphan)top.children.push(orphan);
    const fill=(n,path)=>{n.path=path;if(!n.dir)return n.size;let s=0,c=0;n.children.forEach(k=>{s+=fill(k,path+'/'+k.id);c+=k.dir?k.count:1;});n.size=s;n.count=c;return s;};
    fill(top,'root');
    const bytes=top.size, files=top.count;
    return {root:top,cats,bytes,files};
  },
  /** 只分析某個雲端資料夾（一層層讀下去） */
  async treeOf(id,name,onProgress){
    const top={name,id,dir:true,size:0,count:0,children:[],path:'root/'+id};names[id]=name;
    const cats={image:{size:0,count:0},video:{size:0,count:0},audio:{size:0,count:0},doc:{size:0,count:0},apk:{size:0,count:0},zip:{size:0,count:0},other:{size:0,count:0}};
    let queue=[top], seen=0;
    while(queue.length){
      const batch=queue.splice(0,6);
      const res=await Promise.all(batch.map(n=>pages("'"+n.id+"' in parents and trashed=false",'id,name,mimeType,size,quotaBytesUsed,modifiedTime,webViewLink,md5Checksum')));
      batch.forEach((n,i)=>res[i].forEach(f=>{const dir=f.mimeType===FOLDER;names[f.id]=f.name;meta[f.id]=f;
        const k={name:f.name,id:f.id,dir,gdoc:!dir&&/^application\/vnd\.google-apps\./.test(f.mimeType),type:dir?undefined:typeOf(f.mimeType,f.name),size:dir?0:sizeOf(f),count:dir?0:1,mtime:f.modifiedTime?Date.parse(f.modifiedTime):0,link:f.webViewLink,md5:f.md5Checksum,children:dir?[]:undefined,path:n.path+'/'+f.id};
        n.children.push(k); if(dir)queue.push(k); else {cats[k.type].size+=k.size;cats[k.type].count++;}
        seen++;}));
      if(onProgress)onProgress(seen);
    }
    const fill=n=>{if(!n.dir)return n.size;let s=0,c=0;n.children.forEach(k=>{s+=fill(k);c+=k.dir?k.count:1;});n.size=s;n.count=c;return s;};
    fill(top);
    return {root:top,cats,bytes:top.size,files:top.count};
  },
  /** 檔案總管與選資料夾用的來源；路徑是 root/資料夾id/資料夾id… */
  source(o){o=o||{};
    return {
      title:'Google 雲端硬碟', root:'root', sep:'/', cloud:true,
      list:p=>GD.list(p), search:(p,q)=>GD.search(p,q),
      parent:p=>p==='root'?null:p.slice(0,p.lastIndexOf('/')),
      crumbs:p=>{const seg=p.split('/');let acc='';return seg.map((s,i)=>{acc=i?acc+'/'+s:s;return {label:names[s]||(i?'…':'我的雲端硬碟'),path:acc};});},
      can:{mkdir:true,copy:true,move:true,rename:true,delete:true}, canDrop:()=>true, trash:true, trashLabel:'移到雲端硬碟的垃圾桶',
      mkdir:(d,n)=>GD.mkdir(d,n), rename:(p,n)=>GD.rename(p,n), delete:ps=>GD.trash(ps),
      copy:(ps,d)=>GD.copy(ps,d), move:(ps,d)=>GD.move(ps,d),
      open:e=>{if(e.link)T.openLink(e.link);},
      actions:o.actions||[]
    };
  },
  /** 選雲端硬碟資料夾（不預設任何資料夾，從「我的雲端硬碟」開始由使用者選） */
  pickFolder(title){return window.SExplorer.pickFolder(GD.source(),'root',title||'上傳到 Google 雲端硬碟');},
  idOf, typeOf
};
window.GD=GD;
})();
