'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {boot}=require('../launcher.cjs');

test('existing Asia database and separate dealership workspace',async t=>{
  for(const key of ['IPPANEL_9117_API_KEY','DATABASE_URL','BLOB_READ_WRITE_TOKEN','BLOB_STORE_ID','VERCEL_OIDC_TOKEN','ASMAN_ONLINE','SMS_WEBHOOK_URL','ASMAN_SRC'])delete process.env[key];
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'asman-companies-')), dataPath=path.join(root,'data');
  await fs.mkdir(dataPath);
  const old=new DatabaseSync(path.join(dataPath,'asman-control.sqlite'));
  old.exec("CREATE TABLE branches(id TEXT PRIMARY KEY,name TEXT NOT NULL); INSERT INTO branches VALUES('main','فونیکس ۹۱۱۷'),('example-366','۳۶۶'); CREATE TABLE audit(id INTEGER PRIMARY KEY,ts TEXT NOT NULL,uid TEXT,name TEXT,role TEXT,event TEXT NOT NULL,branch TEXT,details TEXT NOT NULL); INSERT INTO audit(ts,event,branch,details) VALUES('2020-01-01','stock.historical','example-366','{}')");
  old.close();
  const token=randomUUID()+randomUUID(), password=randomUUID();
  process.env.ASMAN_SYSTEM_ACTIVATION_DIGEST=createHash('sha256').update(token).digest('hex');
  let app=await boot({dataPath,port:0});
  t.after(async()=>{await app.close();await fs.rm(root,{recursive:true,force:true});delete process.env.ASMAN_SYSTEM_ACTIVATION_DIGEST});
  async function call(url,body,cookie='',status=200){
    const res=await fetch(app.url+url,{method:body?'POST':'GET',headers:{origin:app.url,'content-type':'application/json',cookie},...(body?{body:JSON.stringify(body)}:{})});
    const result=await res.json();assert.equal(res.status,status,url+' '+(result.error||''));
    return {result,cookie:res.headers.get('set-cookie')?.split(';')[0]};
  }
  const login=async username=>(await call('/shell/login',{username,password})).cookie;
  let asia=(await call('/shell/setup',{username:'asia.test',name:'مدیر آسیا',password})).cookie;
  const admin=(await call('/shell/system-activate',{token,password})).cookie;
  const tenant='tejarat-khosrovani', branch='phoenix-1932';
  await t.test('independent administrator manages company memberships only',async()=>{
    assert.equal((await call('/shell/session',null,admin)).result.user.role,'system');
    await call('/shell/system-activate',{token,password},'',403);
    await call('/api/summary',null,admin,403);
    await call('/shell/users',null,admin,403);
    const directory=(await call('/shell/system',null,admin)).result;
    assert.equal(directory.companies.length,2);
    assert.deepEqual(directory.branches.filter(b=>b.company_id===tenant).map(b=>b.id),[branch]);
    assert.deepEqual(directory.branches.filter(b=>b.company_id==='asia-khodro').map(b=>b.id).sort(),['example-366','main']);
    assert(!directory.users.some(u=>u.username==='0323317588'));
    await call('/shell/system',{action:'user',companyId:tenant,role:'senior',username:'tejarat.test',name:'مدیر تجارت',branches:[],password},admin);
    const {id}=(await call('/shell/system',{action:'company',name:'شرکت آزمون'},admin)).result;
    await call('/shell/system',{action:'branch',companyId:id,id:'third-branch',name:'شعبه آزمون'},admin);
    assert((await call('/shell/system',null,admin)).result.branches.some(b=>b.id==='third-branch'&&b.company_id===id));
  });
  let other=await login('tejarat.test');
  const sets=[[asia,'main',branch,'آسیا','asia.test'],[other,branch,'main','تجارت','tejarat.test']];
  const read=(endpoint,cookie)=>call(endpoint,null,cookie).then(r=>r.result);
  await t.test('senior access, branches, reports, exports, and directories in both companies',async()=>{
    for(const [cookie,own,foreign,,username] of sets){
      const session=await read('/shell/session',cookie);assert(session.branches.some(b=>b.id===own));assert(!session.branches.some(b=>b.id===foreign));
      assert.deepEqual((await read('/shell/users',cookie)).users.map(p=>p.username),[username]);
      await call('/shell/system',null,cookie,403);
      for(const module of ['/api/summary','/api/reports/config','/api/stock/meta','/api/booking-legacy/search'])await call(module+'?branch='+foreign,null,cookie,403);
      const data=await read('/api/booking?view=dealer',cookie);
      assert(data.branches.some(b=>b.id===own));assert(!data.branches.some(b=>b.id===foreign));
      await call('/api/booking?view=dealer',{action:'auditExport',kind:'appointments',branchId:foreign},cookie,403);
      await call('/shell/users',{name:'کارشناس',username:'staff.test',role:'manager',branches:[foreign],password},cookie,400);
    }
    assert((await read('/shell/audit',asia)).rows.some(r=>r.event==='stock.historical'));
    assert(!(await read('/shell/audit',other)).rows.some(r=>r.event==='stock.historical'));
  });
  await t.test('the same phone and plate have distinct arrivals, history and audit in both directions',async()=>{
    for(const [cookie,own,,label] of sets){
      const state=await read('/api/booking?view=dealer',cookie);
      const br=state.branches.find(b=>b.id===own),car=state.vehicleCatalog.find(v=>v.active!==false&&(br.supportedBrands||[]).includes(v.brand));
      assert(car,'active vehicle for '+own);
      await call('/api/booking?view=dealer',{action:'walkInArrival',branchId:own,name:'مشتری '+label,mobile:'09000000099',plate:'52ب712-33',at:new Date(Date.now()-120000).toISOString(),requestId:randomUUID(),vehicleId:car.id,car:car.name,mileage:15500,note:label},cookie);
      await call('/api/booking-legacy/import?branch='+own,{format:'asman-legacy-history-v1',rows:[['09000000099','1405/01/01','08:00','مشتری',label,'']]},cookie);
    }
    for(const [cookie,own,,label] of sets){
      const records=await read('/api/booking?view=dealer',cookie);
      assert.deepEqual(records.appointments.map(a=>a.name),['مشتری '+label]);
      const rows=(await read('/shell/audit?customer=09000000099',cookie)).rows;
      assert(rows.length);assert(rows.every(r=>r.branch===own));
    }
  });
  await t.test('identical upload keys and mobile lookups read only company-owned files',async()=>{
    const id=randomUUID().replaceAll('-',''),number='09000000055';
    for(const [cookie,,,label] of sets){
      const payload={format:'asman-legacy-history-v1',rows:[[number,'1405/01/01','08:00','نام',label,'']]};
      const response=await fetch(app.url+'/api/asman-chunk',{method:'POST',headers:{origin:app.url,cookie,'x-asman-upload':id,'x-asman-chunk':'0','x-asman-chunks':'1'},body:JSON.stringify(payload)});
      assert.equal(response.status,200);
    }
    for(const [cookie,own,,label] of sets){
      const response=await fetch(app.url+'/api/booking-legacy/import?branch='+own,{method:'POST',headers:{origin:app.url,cookie,'x-asman-upload':id}});
      assert.equal(response.status,200);
      const {rows}=(await call('/api/booking-legacy/lookup?branch='+own,{mobile:number},cookie)).result;
      assert.deepEqual(rows.map(row=>row.car),[label]);
    }
  });
  await t.test('independent databases persist across restart',async()=>{
    await app.close();app=await boot({dataPath,port:0});
    asia=await login('asia.test');other=await login('tejarat.test');
    assert.equal((await read('/api/booking?view=dealer',other)).appointments[0].name,'مشتری تجارت');
    assert.equal((await read('/api/booking?view=dealer',asia)).appointments[0].name,'مشتری آسیا');
    for(const file of ['stock.sqlite','parts.sqlite','reports.sqlite','asman-legacy-history.sqlite','stopped-vehicles.sqlite']){
      const a=await fs.stat(path.join(dataPath,file)),b=await fs.stat(path.join(dataPath+'-companies',tenant,file));
      assert.notEqual(a.ino,b.ino);
    }
  });
});
