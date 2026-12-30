'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {boot} = require('../launcher.cjs');

test('9117 attendance messages use the dedicated line and verified inbox records', async t => {
  for (const key of ['DATABASE_URL','BLOB_READ_WRITE_TOKEN','BLOB_STORE_ID','VERCEL_OIDC_TOKEN','ASMAN_SRC','ASMAN_ONLINE','SMS_WEBHOOK_URL','ASMAN_COOKIE_SECURE']) delete process.env[key];
  process.env.IPPANEL_9117_API_KEY = 'test-fixture';
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'asman-ippanel-'));
  const sent = [], inbox = [], line = '+9890008743';
  const app = await boot({dataPath:dir, port:0, inboxIntervalMs:1000, bookingOutboundService:async req => {
    assert.equal(new URL(req.url).origin, 'https://edge.ippanel.com');
    assert.equal(req.headers.get('authorization'), 'test-fixture');
    const body = await req.json();
    if (new URL(req.url).pathname.endsWith('/api/send')) {
      sent.push(body);
      return Response.json({data:{message_outbox_ids:[sent.length]},meta:{status:true}});
    }
    assert.equal(new URL(req.url).pathname,'/v1/api/report/messages-inbox');
    const rows = inbox.filter(row => row.messages_inbox_id > (body.filters?.from_id ?? -1)).reverse();
    return Response.json({data:rows.slice(0,body.per_page),meta:{status:true,last_page:1}});
  }});
  t.after(async()=>{await app.close();await fs.rm(dir,{recursive:true,force:true});delete process.env.IPPANEL_9117_API_KEY});
  const origin=app.url;
  const setup=await fetch(origin+'/shell/setup',{method:'POST',headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({name:'مدیر آزمون',username:'test.sms',password:randomUUID()})});
  assert.equal(setup.status,200);
  const headers={origin,cookie:setup.headers.get('set-cookie').split(';')[0],'content-type':'application/json'};
  const url=origin+'/api/booking?view=dealer';
  const initial=await (await fetch(url,{headers})).json();
  assert.deepEqual(initial.bookingSmsBranches,['main']);
  assert.equal(initial.smsConnected,false); // Customer OTP still has its own gateway.
  const db=await app.mf.getD1Database('DB');
  const state=JSON.parse((await db.prepare("SELECT data FROM records WHERE id='booking-v2'").first()).data);
  const appointment=(id, number, branchId)=>({id,code:id,name:'نمونه',owner:'fixture',date:'2090-10-12',time:'09:00',mobile:number,
    branchId,car:'نمونه',serviceIds:[],serviceNames:[],allocations:[],demands:{},status:'در انتظار تأیید مشتری',history:[]});
  state.appointments=[appointment('first','09000000001','main'),appointment('second','09000000002','main'),
    appointment('other','09000000001','example-366'),appointment('amb-a','09000000003','main'),appointment('amb-b','09000000003','main')];
  await db.prepare("UPDATE records SET data=? WHERE id='booking-v2'").bind(JSON.stringify(state)).run();
  const inbound=(id,number,text,senderLine=line,delta=0)=>({messages_inbox_id:id,number:senderLine,
    from:'+98'+number.slice(1),message:text,time:Math.floor(Date.now()/1000)+delta});
  inbox.push(inbound(40,'09000000001','2'));
  for(const [branchId,ids] of [['main',['first','second','amb-a','amb-b']],['example-366',['other']]]){
    const res=await fetch(url,{method:'POST',headers,body:JSON.stringify({action:'remind',branchId,ids})});
    assert.equal(res.status,200,await res.text());
  }
  const deliveryState=JSON.parse((await db.prepare("SELECT data FROM records WHERE id='booking-v2'").first()).data);
  assert.equal(sent.length,4,JSON.stringify(deliveryState.messages.map(m=>[m.event,m.status,m.error])));
  assert.deepEqual(sent[0].params.recipients,['+989000000001']);
  assert.ok(sent.every(m=>m.from_number===line&&m.sending_type==='webservice'&&/[۱1]/.test(m.message)&&/[۲2]/.test(m.message)));
  inbox.push(inbound(41,'09000000001','2','+981000111'),inbound(42,'09000000002','1',line,-300),
    inbound(43,'09000000001','۱'),inbound(44,'09000000002','۲'),inbound(45,'09000000003','۱'));
  // Exercise the same scheduled poll as production and inspect the persisted records.
  let updated;
  const deadline=Date.now()+10000;
  do {
    updated=JSON.parse((await db.prepare("SELECT data FROM records WHERE id='booking-v2'").first()).data);
    if(updated.ippanel9117Cursor===45)break;
    await new Promise(resolve=>setTimeout(resolve,500));
  } while(Date.now()<deadline);
  assert.equal(updated.ippanel9117Cursor,45);
  const rows=Object.fromEntries(updated.appointments.map(a=>[a.id,a]));
  assert.equal(rows.first.status,'قطعی');
  assert.equal(rows.first.attendance.answer,1);
  assert.equal(rows.second.status,'لغو توسط مشتری');
  assert.equal(rows.second.attendance.answer,2);
  for(const id of ['other','amb-a','amb-b'])assert.equal(rows[id].status,'در انتظار تأیید مشتری');
  const reply=updated.messages.find(m=>m.appointmentId==='first');
  assert.equal(reply.reply.eventId,'ippanel:43');
  assert.equal(reply.providerId,'1');
});
