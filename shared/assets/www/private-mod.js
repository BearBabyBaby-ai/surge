/* Surge 私密：自動防護（廣告、辱罵、色情）。全部在本機判斷，不連任何外部服務。
   文字用關鍵字與規則；圖片用本機辨識模型（vendor/nsfw，第一次用到才載入）。 */
(function(){
const norm=s=>String(s||'').toLowerCase()
  .replace(/[\uff01-\uff5e]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0)) // 全形轉半形
  .replace(/[\s\u200b\u3000·・．。，,、_\-~*#|\\/'"`^]+/g,'');
// 辱罵
const ABUSE=['幹你娘','幹您娘','幹妳娘','操你媽','操你妈','肏你','靠北','靠杯','靠腰','雞掰','機掰','雞巴','鸡巴','白癡','白痴','智障','腦殘','脑残','低能','廢物','垃圾人','去死','死全家','賤人','贱人','婊子','臭婊','賤貨','王八蛋','畜生','畜牲','人渣','狗娘養','你媽死','你媽的','他媽的','媽的','三小','北七','fuck','fxck','fuk','shit','bitch','motherfucker','asshole','cunt','dick head','retard','傻逼','傻屄','煞筆','尼瑪','草泥馬','幹拎娘','幹林娘','幹恁娘','忘八'];
// 色情
const PORN=['做愛','性愛','約炮','約砲','打炮','打砲','一夜情','援交','援助交際','叫小姐','外送茶','定點服務','口交','肛交','乳交','自慰','打手槍','打飛機','裸聊','裸照','裸體','露點','性交','淫','陰莖','陰道','陰蒂','射精','奶子','巨乳','騷貨','騷逼','成人影片','a片','av女優','色情','情色','porn','nude','nsfw','onlyfans','hentai','番號','無碼','69式','包養','買春','賣淫','嫖'];
// 廣告：推銷字詞（分數）＋聯絡方式／連結（加分）
const AD=['加賴','加line','加我line','line id','lineid','加微信','加wechat','wechat','加telegram','telegram','tg群','私訊我','私聊','點擊連結','點我','立即註冊','免費領取','限時優惠','優惠碼','折扣碼','推薦碼','邀請碼','代儲','代購','代辦','博弈','娛樂城','百家樂','老虎機','彩金','儲值送','首儲','體驗金','現金版','運彩','下注','賭場','網賭','加群','進群','直銷','微商','廣告','行銷','團購價','貸款','借款','信貸','當日撥款'];
// 股票、投資、詐騙、廣告：任何一個字眼出現就算（作者規定：有出現直接封鎖）
const STOCK={strong:['報明牌','帶單','老師帶','股票群','飆股群','投顧群','內線消息','保證漲','必漲股','跟單','主力進場','抓飆股','漲停板保證','免費領飆股'],
  weak:['股票','飆股','明牌','漲停','主力','投顧','操盤','選股','當沖','台股','美股','個股','入群','老師','分析師','穩賺','獲利']};
const INVEST={strong:['保證獲利','穩賺不賠','保本保息','高報酬低風險','投資群','理財群','虛擬貨幣投資','幣圈帶單','出金','入金','代操','保證收益','日息','月息'],
  weak:['投資','理財','報酬','收益','年化','虛擬貨幣','比特幣','以太幣','usdt','泰達幣','挖礦','外匯','期貨','基金','平台','穩賺','翻倍','獲利','本金','分紅']};
const SCAM={strong:['高薪打工','輕鬆賺錢','刷單','帳戶出租','出租帳戶','收購帳戶','代收包裹','解除分期','取消分期','監管帳戶','安全帳戶','解凍金','保證金','中獎通知','恭喜中獎','操作atm','提供驗證碼','手續費先','免經驗高薪','一天賺','月入十萬','月入10萬','兼職日結'],
  weak:['高薪','打工','兼職','賺錢','日領','在家工作','在家賺錢','輕鬆賺','日結','免經驗','簡單工作','時薪','月入','日賺','中獎','退款','驗證碼','帳戶','匯款','轉帳','包裹','客服','解除','凍結']};
const URL_RE=/(https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|tw|cc|io|me|xyz|top|vip|shop|link|ly|gl)\b)/i;
const PHONE_RE=/(09\d{8}|\+?886\d{8,9}|\d{2,4}-\d{6,8})/;
const ID_RE=/(line|賴|id|微信|wechat|tg|telegram)[:：=]?@?[a-z0-9_.-]{4,}/i;
function hit(list,s){return list.some(w=>s.includes(norm(w)));}
function cnt(list,s){let n=0;list.forEach(w=>{if(s.includes(norm(w)))n++;});return n;}
function cat(c,raw,s,contact){return hit(c.strong,s)||hit(c.weak,s);} // 出現就算（作者規定）
function adScore(raw,s){let n=0;AD.forEach(w=>{if(s.includes(norm(w)))n++;});
  const contact=URL_RE.test(raw)||PHONE_RE.test(raw.replace(/\s/g,''))||ID_RE.test(s);
  return n>=1;} // 出現就算（作者規定）
/** 文字檢查：回傳 'abuse'｜'porn'｜'scam'｜'stock'｜'invest'｜'ad'｜null；opt 是各類開關 */
function checkText(text,opt){opt=opt||{ad:true,abuse:true,porn:true,stock:true,invest:true,scam:true};const raw=String(text||'');const s=norm(raw);if(!s)return null;
  const contact=URL_RE.test(raw)||PHONE_RE.test(raw.replace(/\s/g,''))||ID_RE.test(s);
  if(opt.abuse&&hit(ABUSE,s))return 'abuse';
  if(opt.porn&&hit(PORN,s))return 'porn';
  if(opt.scam&&cat(SCAM,raw,s,contact))return 'scam';
  if(opt.stock&&cat(STOCK,raw,s,contact))return 'stock';
  if(opt.invest&&cat(INVEST,raw,s,contact))return 'invest';
  if(opt.ad&&adScore(raw,s))return 'ad';
  return null;}
// 圖片：第一次用到才載入本機模型
let modelP=null;
function loadScript(src){return new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.onload=res;s.onerror=()=>rej(new Error('載入失敗 '+src));document.head.appendChild(s);});}
function model(base){if(!modelP)modelP=(async()=>{await loadScript(base+'vendor/nsfw/nsfwjs.min.js');await loadScript(base+'vendor/nsfw/model.min.js');await loadScript(base+'vendor/nsfw/group1-shard1of1.min.js');return window.nsfwjs.load();})().catch(e=>{modelP=null;throw e;});return modelP;}
/** 圖片檢查：url 是本機可讀的圖片網址；色情或過度裸露回傳 'porn' */
async function checkImage(url,base,opt){opt=opt||{porn:true};if(!opt.porn)return null;
  try{const m=await model(base||'');
    const img=await new Promise((res,rej)=>{const i=new Image();i.crossOrigin='anonymous';i.onload=()=>res(i);i.onerror=rej;i.src=url;});
    const p=await m.classify(img);const v={};p.forEach(x=>v[x.className]=x.probability);
    return ((v.Porn||0)+(v.Hentai||0)>0.6||(v.Porn||0)>0.45||(v.Sexy||0)>0.85)?'porn':null;
  }catch(e){return null;}}
window.SPrivateMod={checkText,checkImage,KINDS:['ad','abuse','porn','stock','invest','scam'],label:k=>({ad:'廣告',abuse:'辱罵',porn:'色情',stock:'股票',invest:'投資',scam:'詐騙'})[k]||'違規'};
})();
