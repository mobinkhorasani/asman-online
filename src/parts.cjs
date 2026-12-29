'use strict';
const fs=require('node:fs'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {fail}=require('./access.cjs');
const {permit}=require('./menu-rights.cjs');
const editRoles=new Set(['senior','manager','warehouse']);
const keys=new Set(['inventory','rotation']);
const literal=s=>JSON.stringify(s).replace(/</g,'\\u003c');
function replace(s,r,t){const n=s.replace(r,t);if(n===s)throw Error('Missing matching original parts adapter anchor: '+r);return n}
function adapt(source,view){
 let s=require('./list-templates.cjs').pageTemplate(source,'parts');
 s=s.replace("const view=state.results.slice(0,state.visible);","const view=state.results;")
    .replace("$('loadMore').hidden=state.visible>=count;","$('loadMore').hidden=true;")
    .replace("rotNode('rotationMore').hidden=filtered.length<=rotRowsLimit","rotNode('rotationMore').hidden=true")
    .replace(' · ${rotFmt(Math.min(rotRowsLimit,filtered.length))} مورد نمایش داده شده','');

 const script=`<script>const asmanPartsView=${literal(view)},asmanPartsRev={};
 async function asmanPartsIO(key,method='GET',value){
  const u='/api/parts/state?branch='+encodeURIComponent(asmanPartsView.id)+'&key='+key;
  const r=await fetch(u,{method,headers:{'content-type':'application/json'},body:method==='GET'?undefined:JSON.stringify({value,rev:asmanPartsRev[key]??0})});
  const d=await r.json();if(!r.ok){const el=document.getElementById('asman-parts-message');if(el)el.textContent=d.error;throw Error(d.error)}
  asmanPartsRev[key]=d.rev;return d.value;
 }
 function asmanPartsExport(filename){fetch('/api/parts/export?branch='+encodeURIComponent(asmanPartsView.id),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({extension:String(filename).split('.').pop()}),keepalive:true}).catch(()=>{})}
 </script>`;
 const embeddedStyle=view.embedded?`<style>
  #asman-parts-toolbar label,.rot-mobile-nav,.side-menu > [data-standalone-nav]{display:none!important}
  #asman-parts-toolbar:has(#asman-parts-message:empty){display:none}
  .side-menu:not(:has(> :not([hidden],[data-standalone-nav]))){display:none!important}
  .side-menu:not(:has(> :not([hidden],[data-standalone-nav]))) + .main-content{grid-column:1/-1}
  @media(max-width:780px){.side-menu > .sidebar-last-update{order:-1}}
 </style>`:'';
 s=replace(s,/<\/head>/i,script+'<script src="/assets/list-pages.js"></script><link rel="stylesheet" href="/assets/modules.css">'+embeddedStyle+'</head>');
 s=replace(s,/(<body[^>]*>)/i,(_m,a)=>a+`<div id="asman-parts-toolbar"><label>شعبهٔ قطعه‌یاب <select id="asman-parts-branch"></select></label><span id="asman-parts-message" role="status"></span></div><style>#asman-parts-toolbar{display:flex;gap:12px;flex-wrap:wrap;align-items:center;padding:8px 18px;font-size:13px}#asman-parts-toolbar select{max-width:100%;margin-inline-start:6px;padding:4px 8px}#asman-parts-message{color:#a22626}</style>`);
 // Keep the catalogue and its reference prices. Start operation-specific inventory and month snapshots empty.
 s=s.replace(/^(const ROT_DEFAULT_MONTHS=).*;$/m,'$1{};');
 s=s.replace(/^(const ROT_DEFAULT_STOCK=).*;$/m,'$1[];');
 s=replace(s,/const safeStorage = \{get\(k\).*?\};/,'const safeStorage = {get(k){try{return localStorage.getItem("asman-v2-"+asmanPartsView.userId+"-"+k)}catch(e){return null}},set(k,v){try{localStorage.setItem("asman-v2-"+asmanPartsView.userId+"-"+k,v)}catch(e){}}};');
 s=replace(s,/    function openInventoryDB\(\)[\s\S]*?(?=    function parseXml)/,`    const saveToDB=snapshot=>asmanPartsIO('inventory','PUT',snapshot);
    const readFromDB=()=>asmanPartsIO('inventory');
    const deleteFromDB=()=>asmanPartsIO('inventory','DELETE');
    async function persistInventory(snapshot){await saveToDB(snapshot);inventoryStorage='idb';return 'idb'}
    async function restoreInventory(){
      const snap=await readFromDB();
      if(snap&&snap.version===1&&Array.isArray(snap.rows)){
        inventoryStorage='idb';registerDerivedParts(snap.inferred||[]);
        inventorySnapshot=snap;rebuildInventoryIndex();showInventorySummary();update();
      }
    }
 `);
 s=replace(s,/try\{await deleteFromDB\(\)\}catch\(e\)\{\}try\{localStorage.removeItem\(ITEM_STORAGE_KEY\)\}catch\(e\)\{\}/,"try{await deleteFromDB()}catch(e){toast(e.message);return}");
 s=replace(s,/async function rotOpenDB\(\)[\s\S]*?const ROT_KNOWN_SUFFIXES/,m=>{
   const retrieve=m.slice(m.indexOf('if(obj?.version===1)'),m.indexOf('const ROT_KNOWN_SUFFIXES'));
   return `const rotReadDB=()=>asmanPartsIO('rotation');
const rotWriteDB=value=>asmanPartsIO('rotation','PUT',value);
async function rotPersist(){const value={version:1,years:rotEdits.years,months:rotEdits.months,aliases:rotEdits.aliases,openings:rotEdits.openings};try{await rotWriteDB(value);rotStorage='idb'}catch(e){rotStorage='none';throw e}}
async function rotRestore(){let obj=null;try{obj=await rotReadDB();if(obj)rotStorage='idb'}catch(e){}`+retrieve+'const ROT_KNOWN_SUFFIXES';
 });
 s=replace(s,/ if\(!inventorySnapshot\)\{inventorySnapshot=\{version:1,filename:'Datalist\.xlsx[^\n]*\n/,"");
 s=s.replace('تغییرات قبلی از حافظه مرورگر بازیابی شدند.','تغییرات ذخیره‌شدهٔ شعبه بازیابی شد.').replace('گردش واقعی آسیا خودرو برای ماه‌های ۱ تا ۷ سال ۱۴۰۵ ثبت شده است. روزهای کاری پیش‌فرض ۲۶ روز و هنوز تأیید نشده‌اند.','برای شروع، سال و دادهٔ گردش را در همین شعبه وارد کنید.');
 s=replace(s,/function downloadFile\(filename,text,type\)\{/,'function downloadFile(filename,text,type){asmanPartsExport(filename);');
 s=replace(s,/در این مرورگر/g,'برای این شعبه');
 s=s.replace(/با گردش واقعی پیش‌فرض آسیا خودرو جایگزین شود/g,'به وضعیت پیش‌فرض بدون فایل گردش برگردد');
 const extra=`<script>
   if(asmanPartsView.menus){
    const leaves=asmanPartsView.menus;
    for(const [key,ids] of Object.entries({search:['rotationSearchBtn','rotationMobileSearch'],rotation:['rotationViewBtn','rotationMobileAnalysis'],upload:['menuUploadBtn','inventoryFile','inventoryRemove'],aliases:['rotationAliasBtn'],backup:['inventoryBackup']})){
     if(leaves.includes(key))continue;
     for(const id of ids){const b=document.getElementById(id);if(b){b.style.setProperty('display','none','important');b.disabled=true;}}
    }
    if(!leaves.includes('search')&&leaves.includes('rotation'))window.addEventListener('load',()=>document.getElementById('rotationViewBtn')?.click());
   }
   const bp=document.getElementById('asman-parts-branch');for(const b of asmanPartsView.branches){let opt=new Option(b.name,b.id);bp.add(opt);}
   bp.value=asmanPartsView.id;bp.addEventListener('change',()=>{location.href='/modules/parts?branch='+encodeURIComponent(bp.value)});
   if(!asmanPartsView.edit){const ids=['menuUploadBtn','inventoryFile','inventoryRemove','rotationAliasBtn','rotationOpeningFile','rotationOpeningConfirm','rotationYearSave','rotationMonthSave','rotationMonthReset'];
    document.addEventListener('click',e=>{const el=e.target.closest('button,input,select');if(el&&(ids.includes(el.id)||/ساخت سال|بارگذاری.*(افتتاحیه|ماه|گردش)|حذف (سال|ماه|موجودی)/.test(el.textContent||el.getAttribute('aria-label')||''))){e.preventDefault();e.stopImmediatePropagation();document.getElementById('asman-parts-message').textContent='این حساب دسترسی تغییر اطلاعات قطعه‌یاب را ندارد.'}},true);
   }
 </script>`;
 return replace(s,/<\/body>/i,extra+'</body>');
}
function createParts({Database=DatabaseSync,dir,originalHtml}){
 fs.mkdirSync(dir,{recursive:true});
 const db=new Database(path.join(dir,'parts.sqlite'));
 db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS state(branch TEXT,key TEXT, rev INTEGER NOT NULL,value TEXT,PRIMARY KEY(branch,key));');
 const read=db.prepare('SELECT rev,value FROM state WHERE branch=? AND key=?'),write=db.prepare('INSERT INTO state VALUES(?,?,?,?) ON CONFLICT(branch,key) DO UPDATE SET rev=excluded.rev,value=excluded.value');
 const prices=require('./parts-prices.cjs').priceStore(db);
 const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e}};
 transaction(()=>{for(const r of db.prepare('SELECT branch,key,value FROM state WHERE value IS NOT NULL').iterate())prices.snapshot(r.branch,r.key,JSON.parse(r.value));});
 const source=typeof originalHtml==='function'?originalHtml():originalHtml;
 async function handle({req,res,url,user,json,body,allow,branches,audit}){
  const p=url.pathname;if(p!=='/modules/parts'&&!p.startsWith('/api/parts/'))return false;
  const branch=url.searchParams.get('branch')??branches[0]?.id;
  if(!branches.some(b=>b.id===branch)||!allow(user,branch))throw fail('این شعبه در دسترس نیست.',403);
  const edit=editRoles.has(user.role);
  if(p==='/modules/parts'&&req.method==='GET'){
   res.setHeader('content-type','text/html; charset=utf-8');
   res.end(adapt(source,{id:branch,userId:user.id,branches,edit,menus:user.menus?.filter(m=>m.startsWith('parts:')).map(m=>m.split(':')[1]),embedded:url.searchParams.get('shell')==='1'}));return true;
  }
  if(p==='/api/parts/export'&&req.method==='POST'){
   const v=JSON.parse((await body(req,512)).toString());audit(user,'parts.export',{branch,format:String(v.extension??'').slice(0,8)});json(res,{ok:true});return true;
  }
  if(p==='/api/parts/backup'&&req.method==='GET'){
   if(!permit(user,'parts','backup'))throw fail('دسترسی دریافت پشتیبان ندارید.',403);
   const get=k=>JSON.parse(read.get(branch,k)?.value||'null');
   json(res,{kind:'asman-full-backup',version:1,createdAt:new Date().toISOString(),inventory:get('inventory'),rotation:get('rotation')||{version:1,years:[],months:{},openings:{},aliases:[]},prices:prices.archive(branch)});return true;
  }
  if(p==='/api/parts/restore'&&req.method==='POST'){
   if(!edit||!permit(user,'parts','upload'))throw fail('دسترسی بازیابی ندارید.',403);
   const input=JSON.parse((await body(req,128*1024*1024)).toString()),pack=input.pack;
   if(pack?.kind!=='asman-full-backup'||pack.version!==1||pack.inventory!=null&&(pack.inventory.version!==1||!Array.isArray(pack.inventory.rows)))throw fail('فایل پشتیبان معتبر نیست.');
   const v=pack.rotation;
   if(v?.version!==1||!Array.isArray(v.years)||!v.months||!Array.isArray(v.aliases))throw fail('گردش پشتیبان معتبر نیست.');
   v.openings||={};
   transaction(()=>{
    const prev=read.get(branch,'rotation'),prior=JSON.parse(prev?.value||'null')||{years:[],months:{},aliases:[],openings:{}};
    if(prices.version(branch)!==input.baseVersion||[...keys].some(k=>(read.get(branch,k)?.rev||0)!==(input.revs?.[k]||0)))throw fail('اطلاعات تغییر کرده است. صفحه را بازخوانی کنید.',409);
    if(!permit(user,'parts','aliases')&&JSON.stringify(v.aliases)!==JSON.stringify(prior.aliases)||!permit(user,'parts','rotation')&&['years','months','openings'].some(k=>JSON.stringify(prior[k])!==JSON.stringify(v[k])))throw fail('اجازهٔ تغییر این بخش را ندارید.',403);
    prices.merge(branch,pack.prices||[]);
    for(const k of keys){prices.snapshot(branch,k,pack[k]);write.run(branch,k,(read.get(branch,k)?.rev||0)+1,pack[k]?JSON.stringify(pack[k]):null);}
   });
   audit(user,'parts.backup_restored',{branch});json(res,{ok:true});return true;
  }
  if(p==='/api/parts/prices'&&req.method==='GET'){
   const t=url.searchParams.get('tech'),l=url.searchParams.get('log');
   json(res,t&&l?{rows:prices.history(branch,t,l)}:{version:prices.version(branch),rows:prices.list(branch)});return true;
  }
  if(p==='/api/parts/prices'&&req.method==='POST'){
   if(!edit||!permit(user,'parts','upload'))throw fail('دسترسی ثبت فایل قیمت ندارید.',403);
   const v=JSON.parse((await body(req,32*1024*1024)).toString());
   if(!v||!prices.dateOf(v.day)||prices.dateOf(v.day)!==v.day||!Array.isArray(v.rows)||!v.rows.length||v.rows.length>125000)throw fail('تاریخ یا ردیف‌های فایل قیمت معتبر نیست.');
   for(const r of v.rows)if(!r||!String(r.tech||'').trim()||!String(r.log||'').trim()||!String(r.name||'').trim()||(r.price!==null&&(!Number.isSafeInteger(r.price)||r.price<=0)))throw fail('کد، نام یا قیمت ردیف معتبر نیست.');
   const added=transaction(()=>{if(prices.version(branch)!==v.version)throw fail('فهرست قیمت تغییر کرده است. صفحه را بازخوانی کنید.',409);return prices.capture(branch,'base',v.day,v.filename,v.rows)});
   audit(user,'parts.prices_saved',{branch,rows:added});json(res,{added,version:prices.version(branch)});return true;
  }
  if(p!=='/api/parts/state')return false;
  const key=url.searchParams.get('key');if(!keys.has(key))throw fail('نوع اطلاعات نامعتبر است.');
  if(req.method==='GET'){const row=read.get(branch,key);json(res,{rev:row?.rev??0,value:row?.value?JSON.parse(row.value):null});return true}
  if(!edit||!['PUT','DELETE'].includes(req.method))throw fail('به تغییر اطلاعات این بخش دسترسی ندارید.',403);
  let input;
  try{input=JSON.parse((await body(req,32*1024*1024)).toString())}catch(e){if(e.status)throw e;throw fail('ساختار اطلاعات قطعه‌یاب معتبر نیست.')}
  const old=read.get(branch,key),prev=old?.rev??0;
  if(input.rev!==prev)throw fail('اطلاعات توسط پنجره دیگری تغییر کرده است. صفحه را بازخوانی کنید.',409);
  const v=input.value;
  if(req.method==='PUT'&&(!v||v.version!==1||(key==='inventory'?!Array.isArray(v.rows):(!Array.isArray(v.years)||!v.months||!Array.isArray(v.aliases)||!v.openings))))throw fail('ساختار اطلاعات قطعه‌یاب معتبر نیست.');
  if(key==='rotation'){
   const previous=old?.value?JSON.parse(old.value):{years:[],months:{},openings:{},aliases:[]};
   const next=req.method==='PUT'?v:{years:[],months:{},openings:{},aliases:[]};
   if((!permit(user,'parts','aliases')&&JSON.stringify(previous.aliases)!==JSON.stringify(next.aliases))||
    (!permit(user,'parts','rotation')&&['years','months','openings'].some(k=>JSON.stringify(previous[k])!==JSON.stringify(next[k]))))throw fail('برای تغییر این قسمت از گردش دسترسی ندارید.',403);
  }
  const rev=prev+1;transaction(()=>{if(req.method==='PUT')prices.snapshot(branch,key,v);write.run(branch,key,rev,req.method==='PUT'?JSON.stringify(v):null)});
  audit(user,req.method==='PUT'?'parts.state_saved':'parts.state_cleared',{branch,key,rev});
  json(res,{rev,value:null});return true;
 }
 function summary(user,listBranches){
  let loaded=0,months=0;
  for(const b of listBranches(user))for(const k of keys){const r=read.get(b.id,k);if(r?.value){const v=JSON.parse(r.value);if(k==='inventory')loaded++;else months+=Object.values(v.months??{}).filter(x=>x?.rows?.length).length;}}
  return {primary:loaded,secondary:months};
 }
 return {handle,summary,close:()=>db.close()};
}
module.exports={createParts,adapt};
