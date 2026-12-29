'use strict';
const {can}=require('./access.cjs');
const {permit,legacyHistoryAllowed}=require('./menu-rights.cjs');
const roles=new Set(['technical','senior','manager','supervisor','reception_operator','reception_specialist','customer_care','gate']);
const sensitive=/^(connection|content-length|host|cookie|oai-authenticated-.*|mf-.*|x-asman-.*|forwarded|x-forwarded-.*)$/i;
const isRead=m=>m==='GET'||m==='HEAD';
const allowed=(user,view)=>!!user&&roles.has(user.role)&&(view==='dealer'||user.role!=='gate');
const forbidden={error:'دسترسی به این بخش نوبت‌دهی مجاز نیست.'};
const auditEvents={
  issueDelete:'حذف ایراد ناشناخته',walkInArrival:'ثبت ورود بدون نوبت',changeKeyword:'تغییر کلیدواژهٔ فعالیت',issueApprove:'تأیید ارتباط ایراد و شرح فعالیت',customerPortal:'مشاهدهٔ پنل مشتری',customerIntakeLookup:'جست‌وجوی سابقهٔ مشتری برای ثبت نوبت',followUp:'ثبت نتیجهٔ پیگیری نوبت',editAppointment:'ویرایش درخواست و خدمات نوبت',appointmentHistory:'مشاهدهٔ سوابق نوبت‌ها',receptionistSettings:'تنظیم پذیرشگران شعبه',book:'ثبت نوبت مشتری',operatorBook:'ثبت نوبت از نمایندگی',estimate:'تعیین سهمیه و زمان مراجعه',move:'جابه‌جایی نوبت',status:'تغییر وضعیت نوبت',transfer:'انتقال گروهی نوبت',arrival:'ثبت یا اصلاح ورود واقعی',capacity:'ویرایش ظرفیت پذیرش',settings:'ویرایش فعالیت‌های شعبه',branch:'تعریف شعبه',branchSettings:'تنظیمات شعبه',messageSettings:'تنظیمات پیامک',remind:'ثبت پیام‌ یادآوری',customMessage:'ثبت پیام دلخواه',retry:'درخواست مجدد پیام',vehicleCatalog:'ویرایش فهرست خودروها',blocklistAdd:'افزودن به فهرست مسدودی',blocklistDeactivate:'غیرفعال‌کردن مسدودی',auditExport:'خروجی اکسل نوبت‌دهی'
};
const bounds=(v,n)=>typeof v==='string'?v.slice(0,n):'';
function createBookingAccess({customerVisits}={}){
 async function forward({req,res,url,user,mf,loopbackKey,branches,body,json,sendWorker,audit,onBranch,receptionistRoster}){
  const view=url.searchParams.get('view')==='customer'?'customer':'dealer';
  if(!allowed(user,view)||!can(user,"booking-"+view)||(url.searchParams.has("nav")&&!(view==='dealer'&&url.searchParams.get('nav')==='legacyHistory'?legacyHistoryAllowed(user):permit(user,"booking-"+view,url.searchParams.get("nav")))))return json(res,forbidden,user?403:401);
  if(!['/modules/booking','/api/booking'].includes(url.pathname))return json(res,{error:'مسیر پیدا نشد.'},404);
  if(!['GET','HEAD','POST'].includes(req.method)||url.pathname==='/modules/booking'&&!isRead(req.method))return json(res,{error:'روش درخواست مجاز نیست.'},405);
  const xBody=isRead(req.method)?undefined:await body(req,250000);
  let input;
  if(xBody){try{input=JSON.parse(xBody.toString('utf8'));if(!input||typeof input!=='object'||Array.isArray(input))throw Error();}catch{return json(res,{error:'درخواست نوبت‌دهی معتبر نیست.'},400)}}
  if(input?.action==='branch')return json(res,{error:'تعریف نمایندگی در پنل مدیر سیستم انجام می‌شود.'},403);
  const headers=new Headers();
  for(const [k,v] of Object.entries(req.headers)){if(!v||sensitive.test(k))continue;headers.set(k,Array.isArray(v)?v.join(', '):v)}
  if(xBody)headers.set('content-type','application/json; charset=utf-8');
  headers.set('x-asman-loopback-key',loopbackKey);
  const known=(branches||[]).filter(b=>b&&typeof b.id==='string'&&typeof b.name==='string'&&b.active!==false);
  const scope=Array.isArray(user.branches)?user.branches.filter(x=>typeof x==='string'):[];
  const roster=view==='dealer'&&receptionistRoster?receptionistRoster(user,known):[];
  const staffIntake=view==='customer'&&can(user,'booking-dealer')&&permit(user,'booking-dealer','appointments')
    &&['senior','manager','supervisor','reception_operator','reception_specialist'].includes(user.role);
  headers.set('x-asman-booking-context',Buffer.from(JSON.stringify({id:user.id,name:user.name,role:user.role,view,editCapacity:user.editCapacity===true,grantVip:user.grantVip===true,staffIntake,tabs:user.menus?.filter(m=>m.startsWith("booking-dealer:")).map(m=>m.split(":")[1]),roster,branches:known.map(b=>({id:b.id,name:b.name})),scope}),'utf8').toString('base64'));
  headers.set('oai-authenticated-user-id',String(user.id));
  headers.set('oai-authenticated-user-email','mrbgroup.co@gmail.com'); // compatibility with original owner-gated Vinext site shell; application access is enforced by signed loopback
  const workerUrl=new URL(url.pathname==='/modules/booking'?'/'+url.search:url.toString(),url.origin);
  const result=await mf.dispatchFetch(workerUrl.toString(),{method:req.method,headers,...(xBody?{body:xBody}:{})});
  if(!input||!result.ok)return await sendWorker(result);
  const output=await result.json(),meta=output.__audit,branch=output.__branch;
  delete output.__audit;delete output.__branch;
  if(!Object.hasOwn(auditEvents,input.action))return json(res,output,result.status);
  if(input.action==='customerPortal'&&meta?.historyMobile&&customerVisits){
    output.archivedVisits=customerVisits(meta.branch,meta.historyMobile);
  }
  if(branch&&onBranch)await onBranch({id:bounds(branch.id,140),name:bounds(branch.name,100)},user);
  if(meta&&audit){
    const details={module:'booking',action:input.action,branch:bounds(meta.branch,100),label:auditEvents[input.action],recordId:bounds(meta.recordId,100)};
    if(Number.isFinite(meta.count))details.count=meta.count;
    if(meta.staffAssisted===true)details.staffAssisted=true;
    if(['appointmentHistory','customerIntakeLookup','customerPortal'].includes(input.action))delete details.recordId;
    if(['book','operatorBook','move','estimate','editAppointment'].includes(input.action)&&output.appointment){
      const a=output.appointment;
      details.appointmentCode=bounds(a.code,40);
      details.appointmentDate=bounds(a.date,10);
      details.appointmentTime=bounds(a.time,5);
    }
    if(input.action==='blocklistAdd')details.recordId=bounds(output.entries?.at(-1)?.id,100);
    if(input.action==='arrival'&&output.arrival?.receptionistId)details.receptionistId=bounds(output.arrival.receptionistId,100);
    if(input.action==='auditExport')Object.assign(details,{kind:meta.kind,from:meta.from,to:meta.to});
    if(input.action==='status')details.status=bounds(input.status,40);
    if(Array.isArray(meta.contacts)&&meta.contacts.length){
      for(const c of meta.contacts)audit(user,'booking.'+input.action,{...details,recordId:c.id,appointmentCode:c.code,customerName:c.name,customerMobile:c.mobile});
    }else audit(user,'booking.'+input.action,details);
  }
  return json(res,output,result.status);
 }
 async function summary({mf,user,allow}){
  if(!user||!roles.has(user.role))return null;
  const d1=await mf.getD1Database('DB');const row=await d1.prepare("SELECT data FROM records WHERE id='booking-v2'").first();
  const {readBookingSnapshot}=await import('../booking/server/booking-state.mjs');
  const state=row?(await readBookingSnapshot(d1,row.data)).state:{appointments:[],messages:[]};
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const rows=state.appointments.filter(x=>allow(user,x.branchId));const live=rows.filter(x=>!['لغو شده','لغو توسط مشتری','لغو توسط نمایندگی','انصراف','عدم مراجعه'].includes(x.status)&&!x.needsReview);
  return {today:live.filter(x=>x.date===today&&x.source!=='walk-in').length,upcoming:live.filter(x=>x.date>today&&['قطعی','در انتظار تأیید مشتری'].includes(x.status)).length,awaiting:rows.filter(x=>x.needsReview&&x.status==='در انتظار بررسی').length,arrivals:live.filter(x=>x.date===today&&x.actualArrival).length};
 }
 return {forward,summary,allowed};
}
module.exports={createBookingAccess};
