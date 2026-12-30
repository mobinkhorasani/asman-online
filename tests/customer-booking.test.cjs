'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {boot}=require('../launcher.cjs');

for(const sms of [false,true]){
 test(sms?'verified mobile can read its dealership and archive history':'booking history respects branch, phone and staff permissions',async t=>{
  // Never run the integration fixture against configured external storage or delivery.
  for(const key of ['IPPANEL_9117_API_KEY','DATABASE_URL','BLOB_READ_WRITE_TOKEN','BLOB_STORE_ID','VERCEL_OIDC_TOKEN','SMS_WEBHOOK_TOKEN','ASMAN_SRC','ASMAN_COOKIE_SECURE','ASMAN_ONLINE','SMS_WEBHOOK_URL']){
   const original=process.env[key];
   delete process.env[key];
   t.after(()=>{if(original===undefined)delete process.env[key];else process.env[key]=original});
  }
  if(sms)process.env.SMS_WEBHOOK_URL='http://127.0.0.1:1/test-unused';
  const dataPath=await fs.mkdtemp(path.join(os.tmpdir(),'asman-booking-history-'));
  const app=await boot({dataPath,port:0});
  t.after(async()=>{await app.close();await fs.rm(dataPath,{recursive:true,force:true})});
  const http=async(endpoint,body,cookie='',status=200)=>{
   const response=await fetch(app.url+endpoint,{method:body?'POST':'GET',headers:{origin:app.url,'content-type':'application/json',cookie},...(body?{body:JSON.stringify(body)}:{})});
   const data=await response.json();
   assert.equal(response.status,status,endpoint+' '+(data.error||''));
   return {data,cookie:response.headers.get('set-cookie')?.split(';')[0]};
  };
  const password=randomUUID();
  const {cookie}=await http('/shell/setup',{username:'desk.test',name:'کارشناس آزمون',password});
  const {user}= (await http('/shell/session',null,cookie)).data;
  const customer='/api/booking?view=customer',dealer='/api/booking?view=dealer';
  const start=(await http(customer,null,cookie)).data;
  const desk=(await http(dealer,null,cookie)).data;
  assert.deepEqual(start.vehicleCatalog,desk.vehicleCatalog);
  assert.deepEqual(start.vehicleBrands,desk.vehicleBrands);
  assert.equal(start.localAccess.staffIntake,true);
  const number='09000000001',branchId='main';
  const db=await app.mf.getD1Database('DB');
  const state=JSON.parse((await db.prepare("SELECT data FROM records WHERE id='booking-v2'").first()).data);
  const base={date:'2090-10-12',time:'08:00',created:'2026-01-01T10:00:00Z',name:'مشتری آزمون',car:'خودرو الف',plate:'12ب345-67',vin:'ABCD123456789012',mobile:number,branchId,serviceNames:['سرویس'],serviceIds:[],history:[],allocations:[],demands:{},status:'در انتظار تأیید مشتری',note:'یادداشت داخلی'};
  const row=(id,fields)=>({...base,code:id,id,owner:user.id,source:'customer',...fields});
  state.appointments=[
   row('own',{mobile:'+۹۸ ۹۰۰۰۰۰۰۰۰۱'}),
   row('assisted',{source:'dealer',owner:'operator',createdBy:{id:'operator',name:'کارشناس'}}),
   row('other-phone',{mobile:'09000000002'}),row('other-branch',{branchId:'example-366'})
  ];
  const save=()=>db.prepare("UPDATE records SET data=? WHERE id='booking-v2'").bind(JSON.stringify(state)).run();
  await save();
  const upload={format:'asman-legacy-history-v1',rows:[[number,'1405/01/01','08:00','نام آزمون','خودرو قدیمی','خصوصی'],['09000000002','1405/01/01','09:00','نام دوم','خودرو دیگر','خصوصی']]};
  await http('/api/booking-legacy/import?branch=main',upload,cookie);
  const portal={action:'customerPortal',mobile:number,branchId};
  if(sms){
   await http(customer,portal,cookie,400);
   state.mobileChecks={[user.id]:{mobile:number,verified:true,expires:Date.now()+60000}};
   await save();
  }
  const read=async(payload,auth=cookie)=>(await http(customer,payload,auth)).data;
  const own=await read(portal);
  assert.deepEqual(own.appointments.map(x=>x.id).sort(),sms?['assisted','own']:['own']);
  assert.ok(own.customer.vehicles.length);
  assert.equal(own.appointments.find(x=>x.id==='own').historyReadOnly,false);
  const full=sms?own:await read({...portal,staffAssisted:true});
  assert.deepEqual(full.appointments.map(x=>x.id).sort(),['assisted','own']);
  assert.equal(full.appointments.find(x=>x.id==='assisted').historyReadOnly,!sms);
  assert.equal(full.archivedVisits.length,1);
  assert.deepEqual(Object.keys(full.archivedVisits[0]).sort(),['car','date','id','time']);
  assert.ok(full.appointments.every(x=>!x.createdBy&&!x.note&&!x.followUps));
  const other=await read({...portal,branchId:'example-366',staffAssisted:!sms});
  assert.deepEqual(other.appointments.map(x=>x.id),['other-branch']);
  assert.deepEqual(other.archivedVisits,[]);
  if(!sms){
   assert.equal(own.archivedVisits,undefined);
   await http(customer,{action:'status',id:'assisted',branchId,customer:true,status:'لغو توسط مشتری',reason:'تست'},cookie,403);
   const second={username:'portal.only',password:randomUUID(),name:'حساب محدود',role:'manager',branches:['main'],menus:['booking-customer:start']};
   await http('/shell/users',second,cookie);
   const limited=(await http('/shell/login',{username:second.username,password:second.password})).cookie;
   assert.equal((await http(customer,null,limited)).data.localAccess.staffIntake,false);
   assert.deepEqual((await read(portal,limited)).appointments,[]);
   await http(customer,{...portal,staffAssisted:true},limited,403);
   await http(customer,{...portal,branchId:'example-366'},limited,403);
  }
 });
}
