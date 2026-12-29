'use strict';

const {DatabaseSync} = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const {permit}=require('./menu-rights.cjs');
const senior = u => u?.role === 'senior';
const management = u => senior(u) || u?.role === 'manager';
const technician = u => u?.role === 'technician';
const roles = new Set(['senior','manager','supervisor','commercial','technical','reception_operator','reception_specialist','customer_care','warehouse','warehouse_assistant','technician']);
const canUse = u => roles.has(u?.role);
const faRoles = {senior:'مدیر ارشد',manager:'مدیر',supervisor:'سرپرست',commercial:'کارشناس بازرگانی',technical:'کارشناس فنی',reception_operator:'اپراتور پذیرش',reception_specialist:'کارشناس پذیرش',customer_care:'امور مشتریان',warehouse:'انباردار',warehouse_assistant:'کمک انباردار',technician:'تکنسین'};
const statuses = new Set(['در انتظار بررسی','عیب‌یابی','نیاز به هماهنگی','فنی مهندسی / مجوز','تأمین قطعه','در صف تعمیرات','در حال تعمیر','کنترل کیفی','ترخیص / خروج','انجام‌شده','لغوشده']);
const market = 'تأمین از بازار';
const unassigned = 'تعیین وضعیت نشده';
const terminal = a => a.archived || ['انجام‌شده','لغوشده'].includes(a.status);
const same = (a,b) => {try{assert.deepStrictEqual(a,b);return true;}catch{return false;}};
const has = (o,k) => Object.hasOwn(o||{},k);
function fail(status,msg) { throw Object.assign(new Error(msg),{status}); }
const denied = () => fail(403,'دسترسی لازم برای ثبت این تغییر را ندارید.');
const invalid = (msg='داده‌های پرونده یا فعالیت معتبر نیستند.') => fail(422,msg);
const toNumber = s => String(s??'').replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
const scrub = (v,limit=4000) => {
 if (typeof v !== 'string' || v.length > limit || /[\u0000]/.test(v)) invalid();
 return v;
};
const subset = (a,fields) => Object.fromEntries(fields.filter(k=>has(a,k)).map(k=>[k,a[k]]));
const caseText = ['id','name','phone','car','admissionTime','deliveryTime','plate','vin','date','delivery','pyramid','claim','caseType','sourceReceptionStatus','returnReceptionNumber','completedAt','archivedAt'];
const caseBool = ['vip','returned','exit','archived','archivedCritical'];
const actText = ['desc','tech','unit','owner','status','priority','due','caseType'];
const partText = ['code','name','status','requestCode','requester','requestDate','arrivalDate','deliveryDate','documentName','documentUrl','note','managerNote','selectedQuoteId','approvalStatus'];

function cleanDocData(value) {
 const s = scrub(value,700000);
 if (s && !/^data:(?:application\/(?:pdf|octet-stream)|image\/(?:png|jpeg|gif|webp|bmp|heic|heif|tiff)|text\/plain)?;base64,[A-Za-z0-9+/=]+$/i.test(s)) invalid('نوع مستند پیوست معتبر نیست؛ از PDF یا تصویر استفاده کنید.');
 return s;
}
function cleanSnapshot(o) {
 if (o===undefined||o===null) return o;
 if (!o || !Array.isArray(o.headers) || !Array.isArray(o.cells) || o.headers.length>350 || o.cells.length>350) invalid('ردیف پذیرش معتبر نیست.');
 return {headers:o.headers.map(x=>scrub(String(x??''),300)),cells:o.cells.map(x=>scrub(String(x??''),8000))};
}
function staff(directory,name) { return directory.find(d=>d.name===name); }
function staffName(directory,id,fallback) { return directory.find(d=>d.id===id)?.name ?? fallback ?? ''; }
function matched(a,u) { if(management(u))return true; return technician(u)?a._tech===u.id||a._owner===u.id:a._owner===u.id||a._tech===u.id; }
const visible = (c,u) => management(u) || (c.acts||[]).some(a=>matched(a,u));
function projectAct(a,directory) {
 const {_owner,_tech,...rest}=a;
 return {...rest,owner:staffName(directory,_owner,a.owner),tech:staffName(directory,_tech,a.tech)};
}
function projectCase(c,user,directory) {
 const out={...c,acts:(c.acts||[]).filter(a=>matched(a,user)).map(a=>projectAct(a,directory))};
 if(!management(user))delete out.sourceSnapshot;
 if(technician(user)){delete out.accidentParts;delete out.accidentEstimate;}
 return out;
}
function checkHistory(list,prior,user) {
 if(!Array.isArray(list)||list.length>2000) invalid('سابقهٔ فعالیت معتبر نیست.');
 const now=new Date().toLocaleString('fa-IR',{timeZone:'Asia/Tehran'});
 let seen=0;
 return list.map(x=>{
  const raw=scrub(x,8000);
  const old=prior.indexOf(raw,seen);
  if(old>=0){seen=old+1;return raw;}
  const pieces=raw.split(' · ');
  const note=pieces.length>2?pieces.slice(2).join(' · '):pieces.length===2?pieces[1]:raw;
  return now+' · '+user.name+' · '+note;
 });
}
function cleanKpi(list, user, prior) {
 if(!Array.isArray(list)||list.length>1000) invalid('سوابق دورهٔ ارجاع معتبر نیست.');
 return list.map((o,i)=>{
  if(!o||typeof o!=='object')invalid();
  const x = subset(o,['owner','unit','due','startedAt','baseline','closedAt','outcome','note','actor']);
  for (const [k,v] of Object.entries(x)) {
   if(k==='baseline') { if(typeof v!=='boolean')invalid(); }
   else if(v!==null)scrub(v);
  }
  if(x.closedAt && !prior?.kpiPeriods?.[i]?.closedAt){x.actor=user.name;x.closedAt=new Date().toISOString();}
  return x;
 });
}
function cleanAct(a,prior,user,directory) {
 if(!a || typeof a!=='object' || Array.isArray(a))invalid();
 let x={};
 for(const k of actText)if(has(a,k))x[k]=scrub(a[k],k==='desc'?8000:240);
 if(!x.desc?.trim()||!x.unit||!x.owner||!statuses.has(x.status))invalid('شرح، مسئول، واحد و وضعیت فعالیت را بررسی کنید.');
 if(!terminal(a)&&!x.due)invalid('مهلت پیگیری فعالیت باز را مشخص کنید.');
 if(has(a,'archived')){if(typeof a.archived!=='boolean')invalid();x.archived=a.archived;}
 if(has(a,'coordinationProgress')){if(a.coordinationProgress!==null&&(!Number.isFinite(a.coordinationProgress)||a.coordinationProgress<0||a.coordinationProgress>100))invalid();x.coordinationProgress=a.coordinationProgress;}
 if(has(a,'kpiPeriods'))x.kpiPeriods=cleanKpi(a.kpiPeriods,user,prior);
 x.history=checkHistory(a.history||[],prior?.history||[],user);
 const prev=prior&&projectAct(prior,directory);
 if(!management(user)){
  if(!prior||!matched(prior,user))denied();
  if(technician(user)){
   for(const k of ['tech','unit','owner','priority','due','archived','coordinationProgress'])if(!same(x[k],prev[k]))denied();
   if(x.status!==prev.status && x.status!=='انجام‌شده')denied();
   if(!prev.history.every((row,i)=>x.history[i]===row))denied();
  }else if(x.due!==prev.due && !(terminal(x)&&!x.due)){denied();}
  // Existing staff may refer their own work, but cannot rewrite KPI attribution for a closed period.
  for(const [i,p] of (prior.kpiPeriods||[]).entries())if(p.closedAt&&!same(x.kpiPeriods?.[i],p))denied();
 }
 for(const [k,id] of [['owner','_owner'],['tech','_tech']]){
  if(prior && x[k]===prev[k]) x[id]=prior[id]??null;
  else if(x[k]){
   const u=staff(directory,x[k]);
   if(!u||!canUse(u))invalid('مسئول یا تکنسین باید کاربر مجاز همان شعبه باشد.');
   x[id]=u.id;
  } else x[id]=null;
 }
 return x;
}
function cleanParts(parts,previous,user) {
 if(!Array.isArray(parts)||parts.length>500 || parts.length<(previous||[]).length)invalid('فهرست قطعات معتبر نیست.');
 return parts.map((p,i)=>{
  if(!p||typeof p!=='object'||Array.isArray(p))invalid();
  const prior=previous?.[i];
  const out={};
  for(const k of partText)if(has(p,k))out[k]=(['selectedQuoteId','approvalStatus'].includes(k)&&p[k]===null)?null:scrub(p[k],k==='note'||k==='managerNote'?8000:4000);
  if(!out.code||!out.name)invalid('نام و کد فنی قطعه لازم است.');
  if(out.documentUrl&&!/^https?:\/\/[^\s]+$/i.test(out.documentUrl))invalid('آدرس مستند معتبر نیست.');
  if(has(p,'documentData'))out.documentData=cleanDocData(p.documentData);
  for(const k of ['quantity','supplied','delivered']){
   const v=p[k];if(!Number.isSafeInteger(v)||v<0||v>10000000)invalid('تعداد قطعه معتبر نیست.');
   out[k]=v;
  }
  if(out.quantity<1||out.supplied>out.quantity||out.delivered>out.supplied||out.delivered>0&&!out.deliveryDate)invalid('تعداد یا تاریخ تحویل با تعداد تأمین‌شده هم‌خوان نیست.');
  for(const k of ['companyPrice','marketPrice'])if(has(p,k)){const v=p[k];if(v!==null&&(!Number.isSafeInteger(v)||v<0))invalid('مبلغ قطعه نامعتبر است.');out[k]=v;}
  for(const k of ['unused','warehouseReady'])if(has(p,k)){if(typeof p[k]!=='boolean')invalid();out[k]=p[k];}
  if(![undefined,null,'pending','approved','rejected'].includes(out.approvalStatus))invalid();
  if(has(p,'history')){
   if(!Array.isArray(p.history)||p.history.length>1000)invalid();
   out.history=p.history.map((h,j)=>{
    if(!h||typeof h!=='object')invalid(); let row={at:scrub(h.at??'',100),actor:scrub(h.actor??'',180),detail:scrub(h.detail??'',8000)};
    if(j>=(prior?.history||[]).length)row={...row,at:new Date().toISOString(),actor:user.name};
    return row;
   });
   if(!(prior?.history||[]).every((h,j)=>same(out.history[j],h)))denied();
  }else if(prior?.history?.length)denied();
  if(has(p,'quotes')){
   if(!Array.isArray(p.quotes)||p.quotes.length>50)invalid();
   const ids=new Set();
   out.quotes=p.quotes.map((q,j)=>{
    if(!q||typeof q!=='object'||typeof q.id!=='string'||!/^[a-f0-9-]{36}$/i.test(q.id)||ids.has(q.id)||!Number.isSafeInteger(q.price)||q.price<0)invalid('استعلام معتبر نیست.');
    ids.add(q.id); let y={id:q.id,name:scrub(q.name,180),phone:scrub(q.phone,15),price:q.price,fileName:scrub(q.fileName??'',255),fileData:cleanDocData(q.fileData??''),note:scrub(q.note??'',8000),at:scrub(q.at??'',100),actor:scrub(q.actor??'',180)};
    if(!y.name||!/^0\d{9,10}$/.test(y.phone))invalid('نام و تلفن استعلام معتبر نیست.');
    if(j>=(prior?.quotes||[]).length)y={...y,at:new Date().toISOString(),actor:user.name};
    return y;
   });
  }
  if(!(prior?.quotes||[]).every((q,j)=>same(out.quotes?.[j],q)))denied();
  const newDecision=['approved','rejected'].includes(out.approvalStatus) && out.approvalStatus!==prior?.approvalStatus;
  if(!senior(user)){
   if(newDecision||((out.selectedQuoteId??null)!==(prior?.selectedQuoteId??null)&&out.selectedQuoteId!==null)||((out.managerNote??'')!==(prior?.managerNote??'')))denied();
   if(prior?.approvalStatus==='pending'&&!out.approvalStatus)denied();
   if(['approved','rejected'].includes(prior?.approvalStatus)&&out.approvalStatus!==prior.approvalStatus&&out.approvalStatus!=='pending')denied();
   if(prior?.selectedQuoteId&&out.selectedQuoteId!==prior.selectedQuoteId&&out.approvalStatus!=='pending')denied();
   if(prior&&((out.quotes||[]).length||prior.approvalStatus)&&!same(out.marketPrice,prior.marketPrice))denied();
   if(out.status===market&&out.approvalStatus!=='approved'&&((out.quotes||[]).length||out.approvalStatus||prior?.approvalStatus))denied();
  }
  if(newDecision&&!permit(user,'vehicle','approvals'))denied();
  if(newDecision&&prior?.approvalStatus!=='pending')invalid('درخواست برای تصمیم مدیر ارشد ثبت نشده است.');
  if(out.selectedQuoteId&&!out.quotes?.some(q=>q.id===out.selectedQuoteId))invalid('تأمین‌کننده از میان استعلام‌های همان قطعه انتخاب شود.');
  if(out.approvalStatus==='approved'&&out.quotes?.length){
   const q=out.quotes.find(q=>q.id===out.selectedQuoteId);
   if(!q||out.marketPrice!==q.price)invalid('تأمین‌کننده و مبلغ تأییدشده باید مطابق یک استعلام معتبر باشند.');
  }
  return out;
 });
}
function cleanHeader(c) {
 let x={};
 if (!c||typeof c!=='object'||!/^\d{1,32}$/.test(c.id))invalid('شماره پذیرش باید فقط رقم باشد.');
 for(const k of caseText)if(has(c,k))x[k]=scrub(c[k],k==='claim'?18000:500);
 for(const k of caseBool)if(has(c,k)){if(typeof c[k]!=='boolean')invalid();x[k]=c[k];}
 if(has(c,'archivedDays')){if(c.archivedDays!==null&&(!Number.isInteger(c.archivedDays)||c.archivedDays<0||c.archivedDays>100000))invalid();x.archivedDays=c.archivedDays;}
 if(has(c,'sourceSnapshot'))x.sourceSnapshot=cleanSnapshot(c.sourceSnapshot);
 if(has(c,'accidentEstimate')){if(c.accidentEstimate!==null&&(!Number.isSafeInteger(c.accidentEstimate)||c.accidentEstimate<0))invalid('مبلغ اعلام‌شده معتبر نیست.');x.accidentEstimate=c.accidentEstimate;}
 if(!x.name||!x.car||!x.date)invalid('نام، خودرو و تاریخ پذیرش لازم است.');
 return x;
}
function mergeState(current,incoming,user,directory) {
 if(!Array.isArray(incoming)||incoming.length>10000)invalid('فهرست پرونده‌ها معتبر نیست.');
 let byId=new Map(), consumes=new Set(), output=[];
 for(const c of incoming){if(!c||typeof c!=='object'||!/^\d{1,32}$/.test(c.id)||byId.has(c.id))invalid('شماره پذیرش نامعتبر یا تکراری است.');byId.set(c.id,c);}
 const currentById=new Map(current.map(c=>[c.id,c]));
 for(const prior of current){
  if(!visible(prior,user)){if(byId.has(prior.id))denied();output.push(prior);continue;}
  const c=byId.get(prior.id);
  if(!c){if(!senior(user)||!permit(user,'vehicle',prior.archived?'archive':'active'))denied();continue;}
  consumes.add(c.id);
  const oldProjected=projectCase(prior,user,directory);
  if(same(c,oldProjected)){output.push(prior);continue;}
  if(!permit(user,'vehicle',prior.archived?'archive':'active')&&(!permit(user,'vehicle','approvals')&&!permit(user,'vehicle','reject')||!same({...c,accidentParts:null},{...oldProjected,accidentParts:null})))denied();
  let h=cleanHeader(c);
  if(!management(user)){
   let unchecked=cleanHeader(oldProjected);
   if(!same(subset(h,caseText.concat(caseBool,['archivedDays'])),subset(unchecked,caseText.concat(caseBool,['archivedDays'])))||has(h,'sourceSnapshot'))denied();
   if(technician(user)&&(has(h,'accidentEstimate')||has(c,'accidentParts')))denied();
   h={...prior,...(has(h,'accidentEstimate')?{accidentEstimate:h.accidentEstimate}:{})};
  }
  if(!Array.isArray(c.acts)||c.acts.length>300||c.acts.length<(oldProjected.acts||[]).length)invalid('فعالیت‌ها باید از مسیر آرشیو بسته شوند.');
  if(!management(user)&&c.acts.length!==oldProjected.acts.length)denied();
  let ix=0;
  let acts=prior.acts.map(old=>{
   if(!matched(old,user))return old;
   let a=c.acts[ix++];
   return same(a,projectAct(old,directory))?old:cleanAct(a,old,user,directory);
  });
  for(;ix<c.acts.length;ix++)acts.push(cleanAct(c.acts[ix],null,user,directory));
  if(h.completedAt&&!prior.completedAt&&(!acts.length||acts.some(a=>!terminal(a))))invalid('قبل از پایان پرونده، همهٔ فعالیت‌ها را تکمیل کنید.');
  if(has(c,'accidentParts')&&!same(c.accidentParts,prior.accidentParts))h.accidentParts=cleanParts(c.accidentParts,prior.accidentParts,user);
  else if(has(prior,'accidentParts'))h.accidentParts=prior.accidentParts;
  output.push({...h,acts});
 }
 const added=[];
 for(const c of byId.values())if(!consumes.has(c.id)){
  if(!management(user)||currentById.has(c.id)||(!permit(user,'vehicle','active')&&!permit(user,'vehicle','import')))denied();
  const h=cleanHeader(c);
  if(!Array.isArray(c.acts)||!c.acts.length||c.acts.length>300)invalid('پرونده باید حداقل یک فعالیت معتبر داشته باشد.');
  const acts=c.acts.map(a=>cleanAct(a,null,user,directory));
  if(has(c,'accidentParts'))h.accidentParts=cleanParts(c.accidentParts,[],user);
  added.push({...h,acts});
 }
 let pyramids=new Set();
 for(const x of output.concat(added)){
  const p=toNumber(x.pyramid).trim();
  if(p&&!x.archived&&!x.exit){if(pyramids.has(p))invalid('این شماره هرم برای خودروی فعال دیگری ثبت شده است.');pyramids.add(p);}
 }
 return added.concat(output);
}

function auditChanges(prev,next,emit){
 const old=new Map(prev.map(c=>[c.id,c])), now=new Map(next.map(c=>[c.id,c]));
 for(const [id,c] of now){
  const p=old.get(id), d={recordId:id};
  if(!p){emit('vehicle.case.create',d);continue;}
  if(same(p,c))continue;
  if(!!p.archived!==!!c.archived)emit(c.archived?'vehicle.case.archive':'vehicle.case.restore',d);
  if(!same(subset(p,caseText.concat(caseBool,['archivedDays','accidentEstimate','sourceSnapshot'])),subset(c,caseText.concat(caseBool,['archivedDays','accidentEstimate','sourceSnapshot']))))emit('vehicle.case.edit',d);
  for(const [i,a] of c.acts.entries()){
   const q=p.acts[i]; if(same(q,a))continue;
   emit(!q?'vehicle.activity.create':q.status!==a.status?'vehicle.activity.transition':q._owner!==a._owner?'vehicle.activity.refer':!same(q.history,a.history)?'vehicle.activity.history':'vehicle.activity.edit',{...d,line:i+1,status:a.status,oldStatus:q?.status??null});
  }
  for(const [i,a] of (c.accidentParts||[]).entries()){
   const q=p.accidentParts?.[i]; if(same(q,a))continue;
   emit(!q?'vehicle.part.create':q.approvalStatus!==a.approvalStatus&&['approved','rejected'].includes(a.approvalStatus)?'vehicle.supplier.decision':(a.quotes||[]).length!==(q.quotes||[]).length?'vehicle.supplier.quote':q.approvalStatus!==a.approvalStatus&&a.approvalStatus==='pending'?'vehicle.supplier.request':'vehicle.part.edit',{...d,line:i+1,partCode:a.code,approvalStatus:a.approvalStatus??null});
  }
 }
 for(const [id] of old)if(!now.has(id))emit('vehicle.case.delete',{recordId:id});
}

const bridge = fs.readFileSync(path.join(__dirname,'vehicle-ui','bridge.js'),'utf8');
const css = `<style>@font-face{font-family:Vazirmatn;src:url('/assets/Vazir.woff2') format('woff2');font-weight:100 600;font-display:swap}@font-face{font-family:Vazirmatn;src:url('/assets/Vazir-Bold.woff2') format('woff2');font-weight:601 900;font-display:swap}.app-embedded .logo{display:none!important}.app-embedded .rail{padding-top:16px}.app-embedded .sidebar-toggle{top:7px}.asman-branch-label{display:flex;align-items:center;gap:7px;color:var(--text);font-size:12px}.asman-branch-label select{max-inline-size:min(25vw,220px);min-inline-size:75px;width:auto}.app-shell-link{font:inherit;text-decoration:none}.header-title{white-space:normal}@media(max-width:680px){#accountInfo{display:none}.asman-branch-label{display:block}.asman-branch-label select{display:block;margin-block-start:2px;max-inline-size:34vw}.headleft{gap:4px}}</style>`;
const escapeHtml = s => String(s).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const scriptValue = value => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,s=>'\\u'+s.codePointAt(0).toString(16).padStart(4,'0'));
function substitute(html,old,replacement) {
 if(!html.includes(old))throw new Error('Stopped vehicle source adapter: expected source marker not found.');
 return html.replace(old,()=>replacement);
}
function adapt(originalHtml){
 let h=require('./list-templates.cjs').pageTemplate(String(originalHtml),'vehicle');
 h=h.replace(/@import url\('https:\/\/fonts\.googleapis\.com\/[^']*'\);/g,'');
 h=substitute(h,'</head>',css+'<script src="/assets/list-pages.js"></script></head>');
 h=substitute(h,'<div id="loginOverlay"><div id="loginCard"></div></div>','');
 h=substitute(h,'<img src="asman-logo.png" alt="آسمان">','<img src="/assets/logo.png" alt="آسمان">');
 h=substitute(h,'<span id="accountInfo"></span><button class="btn" onclick="logout()">خروج</button>','<label class="asman-branch-label">شعبه<select class="switcher" id="asman-branch-pick" aria-label="شعبه"></select></label><span id="accountInfo"></span><a class="btn app-shell-link" data-shell-home href="/" target="_top">بازگشت به آسمان</a>');
 h=substitute(h,'<button class="nav" data-managers-only title="مدیریت کاربران" onclick="managePeople()">','<button class="nav" data-senior-only title="مدیریت کاربران" onclick="window.top.location.href=\'/#users\'">');
 h=substitute(h,'<button class="nav" data-managers-only title="گزارش عملکرد سیستم" onclick="showAudit()">','<button class="nav" data-senior-only title="گزارش عملکرد سیستم" onclick="window.top.location.href=\'/#audit\'">');
 h=h.replace(/<select style="display:none" class="switcher" id="role"[^>]*>[^]*?<\/select>/,'');
 h=substitute(h,'<script>','<script>const asmanVehicle=/* ASMAN BOOTSTRAP */null;\n'+bridge+'\n');
 h=substitute(h,"const people=JSON.parse(localStorage.getItem('asman_people_v1')||'null')||['علی رضایی','سارا محمدی','مهدی کریمی'];","const people=asmanVehicle.people;");
 const s=h.indexOf('const sample=');
 const e=h.indexOf("view='active',filter='همه',expanded=null;",s);
 if(s<0||e<0)throw new Error('Stopped vehicle source adapter: no demo-data marker.');
 h=h.slice(0,s)+'let data=asmanVehicle.cases,'+h.slice(e);
 h=substitute(h,"auditChanges(lastSavedData,data);localStorage.setItem('asman_demo_v2',JSON.stringify(data));","data=asmanVehicleStore(data);");
 h=substitute(h,"localStorage.setItem('asman_demo_v2',JSON.stringify(data));lastSavedData","data=asmanVehicleStore(data);lastSavedData");
 h=substitute(h,"try{localStorage.setItem('asman_reception_source_v1',JSON.stringify({name:importState.name,sheets:importState.parsed}));return true}catch(e){toast('ذخیره فایل ممکن نشد؛ حجم ذخیره‌سازی مرورگر کافی نیست.');return false}","return asmanVehicleReceptionSave({name:importState.name,sheets:importState.parsed})");
 h=substitute(h,"let source;try{source=JSON.parse(localStorage.getItem('asman_reception_source_v1')||'null')}catch(e){return []}","let source=asmanVehicleReceptionRead();");
 // Central write events are derived server-side, not from caller-provided activity labels.
 h=h.replace(/function auditRead\(\)\{[^\n]*\}/,'function auditRead(){return []}');
 h=h.replace(/function auditWrite\(action,detail\)\{[^\n]*\}/,'function auditWrite(){}');
 h=h.replace(/function auditChanges\(before,after\)\{[^\n]*\}\n/,'');
 const legacyUserStart=h.indexOf('function legacyRefreshPeople('),legacyUserEnd=h.indexOf('function reportExportRows(',legacyUserStart);
 if(legacyUserStart<0||legacyUserEnd<0)throw new Error('Stopped vehicle source adapter: no old user-directory marker.');
 h=h.slice(0,legacyUserStart)+h.slice(legacyUserEnd);
 // Drop demo account management and separate login; preserve the original authorization-aware controls.
 const authStart=h.indexOf('let demoAccounts='),authEnd=h.indexOf('const originalRenderList=',authStart);
 if(authStart<0||authEnd<0)throw new Error('Stopped vehicle source adapter: no demo-account marker.');
 h=h.slice(0,authStart)+`
const currentAccount={name:asmanVehicle.name,role:asmanVehicle.uiRole};
function isManager(){return currentAccount.role==='senior'||currentAccount.role==='manager'}
function role(){return currentAccount.name}
function matched(a){return true}
function caseAllowed(c){return !!c}
function visibleActs(c){return c.acts.filter(a=>!a.archived&&!['انجام‌شده','لغوشده'].includes(a.status))}
function caseActs(c){return c.acts.filter(a=>!a.archived&&a.status!=='لغوشده')}
function activeCases(){return data.filter(c=>!c.archived)}
function refreshPeople(){}
`+h.slice(authEnd);
 h=substitute(h,"kpiInit();\nloginScreen();\n\nrender();","kpiInit();\nasmanVehicleStart();");
 // Owner/technician see and can update their individual activities; case-wide ops stay with branch managers.
 h=substitute(h,"if(!isManager()&&currentAccount?.role!=='owner')return;if(!caseAllowed(find(args[0])))","if(!isManager()&&!(['archiveAct','restoreActivity','deleteHistory'].includes(name)&&currentAccount?.role==='owner'))return;if(!caseAllowed(find(args[0])))");
 h=substitute(h,"if(currentAccount.role==='tech'){card.querySelectorAll", "if(!isManager()){card.querySelectorAll('.expanded-top .row,.case-action-buttons button:not([title=\"قطعات تصادفی\"]):not([title=\"بررسی سفارش قطعات\"])').forEach(x=>x.hidden=true)}if(currentAccount.role==='tech'){card.querySelectorAll");
 // Keep access to accident parts and source details through allowed individual buttons.
 h=substitute(h,"if(!caseAllowed(c)||currentAccount?.role==='tech'&&(!a||!matched(a)))return;","if(!caseAllowed(c)||i<0&&!isManager()||currentAccount?.role==='tech'&&(!a||!matched(a)))return;");
 h=substitute(h,"if(!caseAllowed(c)||currentAccount?.role==='tech'&&(i<0||!matched(c.acts[i])))return;","if(!caseAllowed(c)||i<0&&!isManager()||currentAccount?.role==='tech'&&(i<0||!matched(c.acts[i])))return;");
 h=substitute(h,"if(caseAllowed(find(id))&&currentAccount?.role!=='tech')originalEditCase(id)","if(caseAllowed(find(id))&&isManager())originalEditCase(id)");
 h=substitute(h,"if(!caseAllowed(c)||currentAccount?.role==='tech')return;let old=c.delivery;","if(!caseAllowed(c)||!isManager())return;let old=c.delivery;");
 h=h.replace("toast('فضای ذخیره‌سازی مرورگر کافی نیست');","toast(e.message||'ذخیرهٔ استعلام انجام نشد');");
 h=substitute(h,"a.due=$('due').value}else{a.due=''}","a.due=$('due').value}else if(currentAccount?.role!=='owner'){a.due=''}");
 // Apply the same role-specific controls to newly appended records.
 const accessStart=h.indexOf("document.querySelectorAll('.case').forEach(card=>");
 const accessEnd=h.indexOf('};',accessStart);
 if(accessStart<0||accessEnd<0)throw Error('Missing vehicle record access controls');
 const restrict=h.slice(accessStart,accessEnd);
 h=h.slice(0,accessStart)+"asmanRestrictCases(document)"+h.slice(accessEnd);
 h=h.replace('const originalRenderList=',()=> "function asmanRestrictCases(scope){"+restrict.replace('document.querySelectorAll','scope.querySelectorAll')+"}document.addEventListener('asman-list-appended',()=>asmanRestrictCases(document));const originalRenderList=");
 return h;
}
function cleanSource(s){
 if(!s||typeof s!=='object'||!Array.isArray(s.sheets)||s.sheets.length<1||s.sheets.length>60)invalid('فایل پذیرش معتبر نیست.');
 let count=0;
 return {name:scrub(s.name,400),sheets:s.sheets.map(o=>{
  if(!o||!Array.isArray(o.rows)||o.rows.length>25000)invalid('ساختار ردیف‌های فایل پذیرش قابل قبول نیست.');
  count+=o.rows.length;
  if(count>75000)invalid('تعداد ردیف‌های فایل پذیرش بیش از حد مجاز است.');
  return {name:scrub(o.name??'',400),rows:o.rows.map(r=>{
    if(!r||!Number.isSafeInteger(r.number)||r.number<1||!Array.isArray(r.cells)||r.cells.length>350)invalid('ساختار ستون‌های فایل پذیرش قابل قبول نیست.');
    return {number:r.number,cells:r.cells.map(x=>typeof x==='number'&&Number.isFinite(x)?x:scrub(String(x??''),8000))};
  })};
 })};
}
function createVehicle({Database=DatabaseSync,dir,originalHtml,listBranches=u=>(u?.branches||[]).map(id=>({id,name:id})),listUsers=()=>[]}){
 const html=adapt(originalHtml);
 fs.mkdirSync(dir,{recursive:true});
 const db=new Database(path.join(dir,'stopped-vehicles.sqlite'));
 db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS stopped_state (branch TEXT PRIMARY KEY, rev INTEGER NOT NULL, payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS stopped_receptions (branch TEXT PRIMARY KEY, payload TEXT NOT NULL);');
 const stateQuery=db.prepare('SELECT rev,payload FROM stopped_state WHERE branch=?');
 const putState=db.prepare('INSERT INTO stopped_state(branch,rev,payload) VALUES(?,?,?) ON CONFLICT(branch) DO UPDATE SET rev=excluded.rev,payload=excluded.payload');
 const sourceQuery=db.prepare('SELECT payload FROM stopped_receptions WHERE branch=?');
 const putSource=db.prepare('INSERT INTO stopped_receptions(branch,payload) VALUES(?,?) ON CONFLICT(branch) DO UPDATE SET payload=excluded.payload');
 const get=branch=>{let r=stateQuery.get(String(branch));return r?{revision:r.rev,cases:JSON.parse(r.payload)}:{revision:0,cases:[]};};
 const directory=(u,branch)=>{
  let seen=new Set(), source=[...listUsers(branch),u];
  return source.filter(d=>d?.id&&d?.name&&d.enabled!==false&&!seen.has(d.id)&&(seen.add(d.id),true));
 };
 const emit=(audit,user,branch,event,detail={})=>audit(user,event,{module:'vehicle',branch,branchId:branch,...detail});
 function summary(user,branch){
  if(!canUse(user))return null;
  let active=0,critical=0,supply=0;
  let today=new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-latn',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  for(const b of listBranches(user).filter(x=>!branch||x.id===branch))for(const c of get(b.id).cases){
   if(c.archived||!visible(c,user))continue;
   active++;
   const d=toNumber(c.delivery).match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
   if(d&&d.slice(1).map((s,i)=>i?s.padStart(2,'0'):s).join('/')<today)critical++;
   if(c.acts.some(a=>matched(a,user)&&!terminal(a)&&a.status==='تأمین قطعه'))supply++;
  }
  return {active,critical,supply};
 }
 async function handle({req,res,url,user,json,body,allow,audit}){
  const dest=url.pathname;
  if(dest!=='/modules/vehicle'&&!dest.startsWith('/api/vehicle/'))return false;
  const page=dest==='/modules/vehicle';
  const write=(status,value)=>{res.statusCode=status;res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'self';script-src 'self' 'unsafe-inline';style-src 'self' 'unsafe-inline';font-src 'self' data:;img-src 'self' data: blob:;connect-src 'self';object-src 'none';base-uri 'none';frame-ancestors 'self';form-action 'self'");res.end(req.method==='HEAD'?undefined:value);};
  try{
   if(!canUse(user))denied();
   const branches=listBranches(user).filter(b=>allow(user,b.id));
   const requested=url.searchParams.get('branch');
   const b=requested===null?branches[0]:branches.find(x=>String(x.id)===requested);
   if(!b){if(requested!==null||!page)denied();write(200,'<!doctype html><html dir="rtl" lang="fa"><meta charset="utf-8"><title>خودرو متوقف</title>'+css+'<main style="font:1rem Vazirmatn,Tahoma;padding:2rem;color:#173154"><h1>خودرو متوقف</h1><p>برای شروع، در تنظیمات آسمان یک شعبه تعریف کنید یا از مدیر ارشد بخواهید دسترسی شعبه را بدهد.</p><a href="/#users" target="_top">بازگشت به آسمان</a></main></html>');return true;}
   const branch=String(b.id);
   // Consult current scope again, before accessing stores with the selected branch key.
   if(!allow(user,b.id))denied();
   const people=directory(user,b.id);
   if(page&&(req.method==='GET'||req.method==='HEAD')){
    const cur=get(branch);
    const boot={branches:branches.map(z=>({id:String(z.id),name:z.name})),branch,revision:cur.revision,cases:cur.cases.filter(c=>visible(c,user)).map(c=>projectCase(c,user,people)),roleName:faRoles[user.role],uiRole:management(user)?user.role:technician(user)?'tech':'owner',people:people.filter(canUse).map(x=>x.name),name:user.name};
    const embedded=url.searchParams.get('shell')==='1';
    let pageHtml=html.replace('/* ASMAN BOOTSTRAP */null',()=>scriptValue(boot));
    const actions={import:'openImport',report:'showReports',kpi:'showKpi',approvals:'showApprovals',reject:'showRejectedParts'};
    const hide=[];
    for(const [leaf,fn] of Object.entries(actions))if(!permit(user,'vehicle',leaf)){
      hide.push('[onclick^="'+fn+'("]');pageHtml=pageHtml.replace('function '+fn+'(){','function '+fn+'(){return;');
    }
    for(const leaf of ['active','archive'])if(!permit(user,'vehicle',leaf)){
      hide.push('#archbtn',"[onclick*=\"setView('"+leaf+"')\"]");
      pageHtml=pageHtml.replace('function setView(v){',"function setView(v){if(v==='"+leaf+"')return;");
    }
    if(!permit(user,'vehicle','active')&&permit(user,'vehicle','archive'))pageHtml=pageHtml.replace("view='active',filter='همه',expanded=null;", "view='archive',filter='همه',expanded=null;");
    if(hide.length)pageHtml=pageHtml.replace('</head>','<style>'+hide.join(',')+'{display:none!important}</style></head>');
    write(200,embedded?pageHtml.replace('</head>','<style>#sidebar,.asman-branch-label{display:none!important}.shell{grid-template-columns:minmax(0,1fr)!important}.shell>main{grid-column:1/-1!important}</style></head>'):pageHtml);
    return true;
   }
   if(dest==='/api/vehicle/source'&&req.method==='GET'){
    if(!management(user))denied(); const r=sourceQuery.get(branch);
    json(res,{source:r?JSON.parse(r.payload):null});return true;
   }
   if(dest==='/api/vehicle/state'&&req.method==='GET'){
    const cur=get(branch);json(res,{revision:cur.revision,cases:cur.cases.filter(c=>visible(c,user)).map(c=>projectCase(c,user,people))});return true;
   }
   if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))fail(415,'نوع درخواست معتبر نیست.');
   if(dest==='/api/vehicle/source'&&req.method==='PUT'){
    if(!management(user))denied();
    const source=cleanSource(JSON.parse((await body(req,40000000)).toString()));
    putSource.run(branch,JSON.stringify(source)); emit(audit,user,branch,'vehicle.reception.import',{sheets:source.sheets.length,records:source.sheets.reduce((n,x)=>n+x.rows.length,0)});
    json(res,{ok:true});return true;
   }
   if(dest==='/api/vehicle/state'&&req.method==='POST'){
    const incoming=JSON.parse((await body(req,40000000)).toString());
    const cur=get(branch);
    if(!Number.isSafeInteger(incoming?.revision)||incoming.revision!==cur.revision)fail(409,'اطلاعات شعبه در پنجره دیگری تغییر کرده است. صفحه را تازه‌سازی و دوباره تلاش کنید.');
    const next=mergeState(cur.cases,incoming.cases,user,people);
    let revision=cur.revision;
    if(!same(cur.cases,next)){
     putState.run(branch,++revision,JSON.stringify(next));auditChanges(cur.cases,next,(event,details)=>emit(audit,user,branch,event,details));
    }
    json(res,{revision,cases:next.filter(c=>visible(c,user)).map(c=>projectCase(c,user,people))});return true;
   }
   if(dest==='/api/vehicle/log'&&req.method==='POST'){
    if(!management(user))denied();
    const {event}=JSON.parse((await body(req,1000)).toString());
    if(!['vehicle.export.xlsx','vehicle.export.pdf','vehicle.export.cases.pdf','vehicle.export.kpi.pdf'].includes(event))invalid();
    if(event==='vehicle.export.kpi.pdf'&&(!senior(user)||!permit(user,'vehicle','kpi')))denied();
    emit(audit,user,branch,event);json(res,{ok:true});return true;
   }
   fail(404,'مسیر خودرو متوقف پیدا نشد.');
  }catch(e){
   const code=e.status||(e instanceof SyntaxError?400:500), msg=code===500?'ذخیره یا خواندن اطلاعات خودرو متوقف انجام نشد.':code===400?'درخواست خودرو متوقف معتبر نیست.':e.message;
   if(code===500)console.error('stopped-vehicle:',e.message);
   if(page)write(code,'<!doctype html><html dir="rtl" lang="fa"><meta charset="utf-8"><title>خودرو متوقف</title>'+css+'<main style="font:1rem Vazirmatn,Tahoma;padding:2rem;color:#173154"><h1>خودرو متوقف</h1><p>'+escapeHtml(msg)+'</p><a href="/" target="_top">بازگشت به آسمان</a></main></html>');
   else json(res,{error:msg},code);
  }
  return true;
 }
 return {handle,summary,close:()=>db.close()};
}
module.exports={ createVehicle, canUseVehicle:canUse, _internals:{adapt,mergeState,projectCase,visible} };
