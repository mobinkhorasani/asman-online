'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {boot}=require('../launcher.cjs');

test('booking capacity and dealership workflows on the packaged application',async t=>{
  for(const key of ['IPPANEL_9117_API_KEY','DATABASE_URL','BLOB_READ_WRITE_TOKEN','BLOB_STORE_ID','VERCEL_OIDC_TOKEN','SMS_WEBHOOK_TOKEN','ASMAN_SRC','ASMAN_COOKIE_SECURE','ASMAN_ONLINE','SMS_WEBHOOK_URL'])delete process.env[key];
  const dataPath=await fs.mkdtemp(path.join(os.tmpdir(),'asman-capacity-'));
  const app=await boot({dataPath,port:0});
  t.after(async()=>{await app.close();await fs.rm(dataPath,{recursive:true,force:true})});
  let admin='';
  async function call(url,body,cookie=admin,status=200){
    const res=await fetch(app.url+url,{method:body?'POST':'GET',headers:{origin:app.url,'content-type':'application/json',cookie},...(body?{body:JSON.stringify(body)}:{})});
    const result=await res.json();
    assert.equal(res.status,status,(body?.action||url)+': '+JSON.stringify(result.error||''));
    return {result,cookie:res.headers.get('set-cookie')?.split(';')[0]};
  }
  const customer='/api/booking?view=customer',dealer='/api/booking?view=dealer',branchId='main';
  const date='2090-10-12',next='2090-10-13',last='2090-10-14';
  admin=(await call('/shell/setup',{username:'suite.admin',name:'مدیر آزمون',password:randomUUID()})).cookie;
  const initial=(await call(dealer)).result;
  const br=initial.branches.find(b=>b.id===branchId);
  const vehicle=initial.vehicleCatalog.find(v=>v.active!==false&&(br.supportedBrands||[]).includes(v.brand));
  const service={id:'fixture-service',name:'بازدید آزمایشی خودرو',group:'Service',admissionGroup:'Service',minutes:15};
  const config={action:'settings',branchId,services:[...br.services,service],groupCombinations:br.groupCombinations,admissionGroups:br.admissionGroups,disabledCategories:[]};
  const profile={branchId,vehicleId:vehicle.id,car:vehicle.name,name:'مشتری کیانی',mobile:'09000000001',plate:'12ب345-67',vin:'',mileage:15500,note:'',serviceIds:[service.id]};
  const identity={mobile:profile.mobile,plate:profile.plate};
  const day={start:8,end:16,interval:15,capacity:2,daily:0,budgets:{},quotas:[{group:'Service',start:8,end:9,quota:40},{group:'Service',start:9,end:10,quota:0},{group:'Service',start:14,end:16,quota:11}]};
  const saveCapacity=(dates,program)=>({action:'capacity',branchId,dates,day:program,manual:true});
  async function staff(role,editCapacity=false,grantVip=false){
    const username='user.'+role,password=randomUUID();
    await call('/shell/users',{username,name:'آزمون '+role,role,password,enabled:true,branches:[branchId],editCapacity,grantVip});
    return (await call('/shell/login',{username,password})).cookie;
  }
  const manager=await staff('manager',true),tech=await staff('technical'),gate=await staff('gate');
  const suggestions=async(view,auth=admin)=> (await call(view,{action:view===dealer?'operatorSuggest':'suggest',branchId,serviceIds:[service.id],demands:{Service:1},identity},auth)).result.suggestions;
  async function compare(){
    const a=await suggestions(customer),b=await suggestions(dealer);
    assert.deepEqual(a,b);return Object.fromEntries(a.map(d=>[d.date,d.times]));
  }
  await t.test('activities can be edited by all three roles, disabled and restored',async()=>{
    for(const user of [admin,manager,tech])await call(dealer,config,user);
    const disable={...config,services:config.services.map(s=>s.id===service.id?{...s,disabled:true}:s)};
    await call(dealer,disable,tech);
    await call(customer,{action:'suggest',branchId,identity,serviceIds:[service.id]},admin,400);
    await call(dealer,{action:'operatorSuggest',branchId,identity,serviceIds:[service.id],demands:{Service:1}},manager,400);
    await call(dealer,{...config,disabledCategories:['Service']},manager);
    await call(dealer,{action:'operatorSuggest',branchId,identity,serviceIds:[],demands:{Service:1}},manager,400);
    assert.ok(!(await call(customer)).result.branches.find(b=>b.id===branchId).services.some(s=>s.group==='Service'));
    await call(dealer,config,tech);
    await call(dealer,config,gate,403);
  });
  await t.test('capacity requires an explicit grant including preview and quick edits',async()=>{
    await call(dealer,saveCapacity([date],day),admin,403);
    await call(dealer,{...saveCapacity([date],day),action:'capacityPreview'},manager);
    await call(dealer,{...saveCapacity([date],day),action:'capacityPreview'},admin,403);
    await call(dealer,{action:'capacity',branchId,dates:[date],quotaDelta:{group:'Service',delta:1}},admin,403);
    assert.equal((await call(dealer,null,manager)).result.localAccess.capacityEdit,true);
    await call(dealer,saveCapacity([date],day),manager);
    await call(dealer,saveCapacity([next],{...day,interval:10,quotas:[{group:'Service',start:8,end:9,quota:14}]}),manager);
    await call(dealer,saveCapacity([last],{...day,interval:30,daily:1,quotas:[{group:'Service',start:8,end:9,quota:4}]}),manager);
  });
  await t.test('customers and operators receive every slot and the same exact distribution',async()=>{
    const times=await compare();
    assert.deepEqual(times[date].map(x=>x.time),['08:00','08:15','08:30','08:45','14:00','14:15','14:30','14:45','15:00','15:15','15:30','15:45']);
    assert.deepEqual(times[date].map(x=>x.remaining),[10,10,10,10,2,2,2,1,1,1,1,1]);
    assert.deepEqual(times[next].map(x=>x.remaining),[3,3,2,2,2,2]);
    assert.deepEqual(times[last].map(x=>x.remaining),[1,1]);
  });
  const book=async(view,n,d,time)=>{
    const appointment={...profile,date:d,time,plate:'12ب'+String(300+n)+'-67',mobile:String(9000000000+n).padStart(11,'0')};
    const payload={action:view===customer?'book':'operatorBook',appointment,demands:{Service:1},...(view===customer?{customer:true}:{})};
    return (await call(view,payload)).result.appointment;
  };
  await t.test('both booking paths exhaust one slot, preserve later windows and release a cancellation',async()=>{
    let first;
    for(let i=0;i<10;i++){const view=i%2?dealer:customer;const booked=await book(view,i,date,'08:00');assert.equal(booked.source,i%2?'dealer':'customer');if(!i)first=booked;}
    let times=await compare();
    assert.equal(times[date].length,11);assert.equal(times[date][0].time,'08:15');assert.equal(times[date].at(-1).time,'15:45');
    await call(customer,{action:'status',id:first.id,branchId,customer:true,status:'لغو توسط مشتری',reason:'آزمون لغو'});
    times=await compare();assert.equal(times[date][0].remaining,1);
    const daily=await book(dealer,21,last,'08:00');
    assert.equal((await compare())[last],undefined);
    await call(dealer,{action:'status',id:daily.id,branchId,status:'لغو توسط نمایندگی',reason:'آزمون لغو'});
    assert.equal((await compare())[last].length,2);
  });
  await t.test('concurrent customer and operator requests cannot both take the last place',async()=>{
    const attempts=await Promise.all([customer,dealer].map(async(view,i)=>{
      const appointment={...profile,date:last,time:'08:30',plate:'12ب'+(730+i)+'-67'};
      const response=await fetch(app.url+view,{method:'POST',headers:{origin:app.url,'content-type':'application/json',cookie:admin},body:JSON.stringify({action:i?'operatorBook':'book',customer:!i,appointment,demands:{Service:1}})});
      return {ok:response.ok,document:await response.json()};
    }));
    assert.equal(attempts.filter(x=>x.ok&&x.document.appointment).length,1);
    assert.equal((await compare())[last],undefined);
  });
  await t.test('gate admission without prior booking is idempotent and has a searchable customer audit',async()=>{
    const at=new Date(Date.now()-120000).toISOString();
    const body={...profile,action:'walkInArrival',branchId,plate:'52ب712-33',name:'کیان آزمون',mobile:'09000000099',at,requestId:randomUUID()};
    const entry=(await call(dealer,body,gate)).result.appointment;
    assert.equal(entry.source,'walk-in');assert.equal(entry.status,'پذیرش‌شده');
    assert.equal((await call(dealer,body,gate)).result.appointment.id,entry.id);
    await call(dealer,{...body,requestId:randomUUID()},gate,400);
    const rows=(await call(dealer,null,gate)).result.appointments.filter(x=>x.id===entry.id);
    assert.equal(rows.length,1);assert.equal(rows[0].actualArrival.at,at);
    for(const term of ['كيان آزمون','۰۹۰۰۰۰۰۰۰۹۹']){
      const logs=(await call('/shell/audit?customer='+encodeURIComponent(term))).result.rows;
      assert.ok(logs.length);assert.ok(logs.every(x=>x.details.customerName==='کیان آزمون'&&x.details.customerMobile===body.mobile));
    }
  });
  await t.test('expert review deletes only the selected branch and only the pending issue',async()=>{
    const db=await app.mf.getD1Database('DB');
    await call(dealer,{action:'issueQueue',branchId});
    for(const branch of [branchId,'example-366'])await db.prepare("INSERT INTO issue_activity_review(branch,term,label,updated) VALUES(?,?,?,?)").bind(branch,'عبارت آزمایشی','عبارت آزمایشی',new Date().toISOString()).run();
    await call(dealer,{action:'issueDelete',branchId,term:'عبارت آزمایشی'},gate,403);
    await call(dealer,{action:'issueDelete',branchId,term:'عبارت آزمایشی'});
    const others=await db.prepare('SELECT branch FROM issue_activity_review WHERE term=?').bind('عبارت آزمایشی').all();
    assert.deepEqual(others.results.map(x=>x.branch),['example-366']);
  });
  await t.test('independent normal and VIP grants apply to both API and view',async()=>{
    const vip=await staff('reception_operator',false,true);
    const rights=(await call(dealer,null,vip)).result.localAccess;
    assert.equal(rights.capacityEdit,false);
    assert.equal(rights.grantVip,true);
    assert.equal((await call(dealer,null,manager)).result.localAccess.grantVip,false);
    await call(dealer,saveCapacity([date],day),vip,403);
    const payload={action:'operatorBook',special:true,reason:'آزمون مجوز مستقل',demands:{Service:1},appointment:{...profile,date,time:'13:00',plate:'12ب927-67'}};
    await call(dealer,payload,manager,403);
    const {appointment}= (await call(dealer,payload,vip)).result;
    assert.equal(appointment.special.capacity.Service,1);
  });
  await t.test('outside-catalog request requires its own quota and survives booking',async()=>{
    const description='بازدید مورد درخواستی خارج از فهرست';
    const quota={Service:2};
    const query={action:'operatorSuggest',branchId,identity,serviceIds:[],note:description,demands:quota};
    await call(dealer,query,manager,400);
    const options=(await call(dealer,{...query,outsideQuota:quota},manager)).result.suggestions;
    assert.ok(options.some(d=>d.date===next&&d.times.length));
    const payload={action:'operatorBook',demands:quota,appointment:{...profile,serviceIds:[],customerDescription:description,plate:'12ب926-67',date:next,time:'08:10'}};
    await call(dealer,payload,manager,400);
    const booked=(await call(dealer,{...payload,outsideQuota:quota},manager)).result.appointment;
    assert.equal(booked.customerDescription,description);
    assert.deepEqual(booked.demands,quota);
  });
  await t.test('branch activity category persists, can be disabled and re-enabled',async()=>{
    const name='تهویه و تبرید',service={id:'fixture-cooling',name:'تست مدار تهویه',group:name,admissionGroup:'Service',minutes:0};
    const settings={...config,customCategories:[name],services:[...config.services,service]};
    await call(dealer,settings,tech);
    const visible=async()=> (await call(customer)).result.branches.find(b=>b.id===branchId).services.some(s=>s.id===service.id);
    assert.equal(await visible(),true);
    await call(dealer,{...settings,disabledCategories:[name]},tech);
    assert.equal(await visible(),false);
    await call(dealer,settings,tech);
    assert.equal(await visible(),true);
    await call(dealer,{...settings,customCategories:['سرویس و نگهداری']},tech,400);
  });
  await t.test('blocked phone stops lookup before customer and vehicle records',async()=>{
    await call(dealer,{action:'blocklistAdd',identity:{mobile:'09000000066'},reason:'آزمون مسدودی'});
    const lookup=mobile=>call(dealer,{action:'customerIntakeLookup',branchId,mobile},manager);
    assert.deepEqual((await lookup('۰۹۰۰۰۰۰۰۰۶۶')).result,{blocked:true});
    assert.ok((await lookup('09000000000')).result.customer.vehicles.length);
  });
  if(process.env.ASMAN_BROWSER_TESTS==='1')await require('./booking-browser.cjs')(app,admin,async()=>{
    const tehran=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'});
    const today=tehran.format(new Date()),tomorrow=tehran.format(new Date(Date.now()+86400000));
    await call(dealer,saveCapacity([today],day),manager);
    await call(dealer,saveCapacity([tomorrow],{...day,closed:true}),manager);
    return {today,tomorrow};
  });
});
