'use strict';
const {DatabaseSync}=require('node:sqlite');
const {join}=require('node:path');
const {createHash}=require('node:crypto');
const {fail}=require('./access.cjs');
const {permit,legacyHistoryAllowed}=require('./menu-rights.cjs');
const format='asman-legacy-history-v1', maxBytes=16*1024*1024;
const sha=x=>createHash('sha256').update(x).digest('hex');
const mobileOK=s=>typeof s==='string'&&/^09[0-9]{9}$/.test(s);
function createLegacyHistory(dir,Database=DatabaseSync){
 const db=new Database(join(dir,'asman-legacy-history.sqlite'));
 db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS legacy_history(branch TEXT NOT NULL, row_key TEXT NOT NULL, mobile TEXT NOT NULL,
 date TEXT NOT NULL, time TEXT NOT NULL, name TEXT NOT NULL, car TEXT NOT NULL, note TEXT NOT NULL,
 PRIMARY KEY(branch,row_key));
 CREATE INDEX IF NOT EXISTS legacy_history_lookup ON legacy_history(branch,mobile,date DESC,time DESC);
 CREATE TABLE IF NOT EXISTS legacy_import(digest TEXT PRIMARY KEY, branch TEXT NOT NULL);`);
 const insert=db.prepare('INSERT OR IGNORE INTO legacy_history VALUES(?,?,?,?,?,?,?,?)');
 const exists=db.prepare('SELECT 1 FROM legacy_history WHERE branch=? AND mobile=? LIMIT 1');
 const visits=db.prepare('SELECT row_key id,date,time,car FROM legacy_history WHERE branch=? AND mobile=? ORDER BY date DESC,time DESC,row_key');
 const selectRows='SELECT row_key id,date,time,name,car,note FROM legacy_history WHERE branch=? AND mobile=?';
 const order=' ORDER BY date DESC,time DESC,row_key LIMIT ?';
 const lookup=db.prepare(selectRows+order);
 const cursorRow=db.prepare('SELECT date,time,row_key FROM legacy_history WHERE branch=? AND mobile=? AND row_key=?');
 const nextPage=db.prepare(selectRows+' AND (date<? OR (date=? AND time<?) OR (date=? AND time=? AND row_key>?))'+order);
 function importData(buf,branch){
  let x;
  try{x=JSON.parse(buf.toString('utf8'))}catch{throw fail('فایل سوابق قدیمی قابل خواندن نیست.')}
  if(x?.format!==format||!Array.isArray(x.rows)||x.rows.length===0||x.rows.length>150000)throw fail('فایل سوابق قدیمی آسمان معتبر نیست.');
  const digest=sha(JSON.stringify(x.rows));
  const previous=db.prepare('SELECT branch FROM legacy_import WHERE digest=?').get(digest);
  if(previous&&previous.branch!==branch)throw fail('این فایل قبلاً به شعبه دیگری اختصاص داده شده است.',409);
  if(previous)return {added:0,unchanged:x.rows.length};
  let added=0;
  const copies=new Map();
  db.exec('BEGIN IMMEDIATE');
  try{
   for(const row of x.rows){
    if(!Array.isArray(row)||row.length!==6||!row.every(v=>typeof v==='string'))throw fail('ردیف نامعتبر در فایل سوابق.');
    const [mobile,date,time,name,car,note]=row;
    if(!mobileOK(mobile)||!/^\d{4}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$|^$/.test(date)||!/^(?:[01]\d|2[0-3]):[0-5]\d$|^$/.test(time)||name.length>200||car.length>200||note.length>1000)throw fail('شماره یا جزئیات ردیف سوابق نامعتبر است.');
    const k=sha(JSON.stringify(row)), n=(copies.get(k)||0)+1;copies.set(k,n);
    added+=Number(insert.run(branch,k+':'+n,mobile,date,time,name,car,note).changes);
   }
   db.prepare('INSERT INTO legacy_import VALUES(?,?)').run(digest,branch);
   db.exec('COMMIT');
   return {added,unchanged:x.rows.length-added};
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 function rows(branch,mobile,cursor,limit=100){
  if(!mobileOK(mobile))throw fail('شماره موبایل معتبر نیست.');
  if(!Number.isInteger(limit)||limit<1||limit>100)throw fail('اندازهٔ صفحه معتبر نیست.');
  let records;
  if(cursor==null)records=lookup.all(branch,mobile,limit+1);
  else{
   const row=typeof cursor==='string'&&cursorRow.get(branch,mobile,cursor);
   if(!row)throw fail('ادامهٔ فهرست معتبر نیست.');
   records=nextPage.all(branch,mobile,row.date,row.date,row.time,row.date,row.time,row.row_key,limit+1);
  }
  const more=records.length>limit, page=records.slice(0,limit);
  return {rows:page,more,next:more?page.at(-1).id:null};
 }
 async function handle(c){
  const {req,res,url,user,json,body,can,branches,audit}=c;
  if(req.method!=='POST'||!can(user,'booking-dealer'))throw fail('به سوابق قدیمی دسترسی ندارید.',403);
  const branch=url.searchParams.get('branch');
  if(!branches.some(b=>b.id===branch))throw fail('این شعبه مجاز نیست.',403);
  if(url.pathname==='/api/booking-legacy/import'){
   if(!['senior','manager'].includes(user.role)||!permit(user,'booking-dealer','appointments'))throw fail('بارگذاری سوابق فقط برای مدیر مجاز است.',403);
   const r=importData(await body(req,maxBytes),branch);
   audit(user,'booking.legacyImport',{branch,added:r.added,unchanged:r.unchanged});
   return json(res,r);
  }
  if(!['/api/booking-legacy/lookup','/api/booking-legacy/exists'].includes(url.pathname)||!legacyHistoryAllowed(user))throw fail('به سوابق قدیمی دسترسی ندارید.',403);
  let b;
  try{b=JSON.parse((await body(req,1024)).toString())}catch(e){if(e.status)throw e;throw fail('شماره موبایل معتبر نیست.')}
  if(url.pathname==='/api/booking-legacy/exists'){
   if(!mobileOK(b?.mobile))throw fail('شماره موبایل معتبر نیست.');
   return json(res,{exists:!!exists.get(branch,b.mobile)});
  }
  const r=rows(branch,b?.mobile,b?.cursor,b?.limit);
  if(r.rows.length)audit(user,'booking.legacyHistory',{branch,count:r.rows.length});
  return json(res,r);
 }
 return {handle,customerVisits:(branch,mobile)=>visits.all(branch,mobile),close:()=>db.close()};
}
module.exports={createLegacyHistory};
