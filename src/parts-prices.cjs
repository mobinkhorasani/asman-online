'use strict';
const {createHash}=require('node:crypto');
const {fail}=require('./access.cjs');
const norm=v=>String(v??'').trim().toUpperCase();
const {normalize}=require('../ui/persian-date.js');
const dateOf=value=>normalize(value,true);
function priceStore(db){
 db.exec('CREATE TABLE IF NOT EXISTS price_files(id INTEGER PRIMARY KEY,branch TEXT NOT NULL,kind TEXT NOT NULL,day TEXT NOT NULL,filename TEXT NOT NULL,digest TEXT NOT NULL,recorded TEXT NOT NULL,UNIQUE(branch,kind,day,digest)); CREATE TABLE IF NOT EXISTS part_prices(file INTEGER NOT NULL,tech TEXT NOT NULL,log TEXT NOT NULL,name TEXT NOT NULL,price REAL,PRIMARY KEY(file,tech,log)); CREATE INDEX IF NOT EXISTS price_part_lookup ON part_prices(tech,log,file);');
 const add=db.prepare('INSERT OR IGNORE INTO price_files(branch,kind,day,filename,digest,recorded) VALUES(?,?,?,?,?,?)');
 const row=db.prepare('INSERT INTO part_prices VALUES(?,?,?,?,?)');
 function capture(branch,kind,day,filename,items,at){
   const grouped=new Map();
   for(const r of items||[]){
     const tech=norm(r.tech),log=norm(r.log),p=Number(r.price);
     if(!tech||!log||(!Number.isFinite(p)||p<=0)&&kind!=='base')continue;
     const key=JSON.stringify([tech,log]),prev=grouped.get(key);
     const entry=[tech,log,String(r.name||''),p>0?p:null];
     if(prev&&kind==='base')throw fail('کد فنی و لجستیک در فایل قیمت تکراری است.');
     if(!prev||((entry[3]||0)>(prev[3]||0)))grouped.set(key,entry);
   }
   if(!grouped.size)return 0;
   const rows=[...grouped.values()].sort((a,b)=>a[1].localeCompare(b[1])||a[0].localeCompare(b[0]));
   const digest=createHash('sha256').update(JSON.stringify(rows)).digest('hex');
   const batch=add.run(branch,kind,day||'',String(filename||''),digest,at||new Date().toISOString());
   if(batch.changes)for(const r of rows)row.run(batch.lastInsertRowid,...r);
   return Number(batch.changes)?rows.length:0;
 }
 function snapshot(branch,key,v){
   if(!v)return;
   if(key==='inventory')capture(branch,'inventory',dateOf(v.asOfDate)||dateOf(v.filename),v.filename,v.allRows||v.rows,v.uploadedAt);
   if(key==='rotation')for(const s of Object.values(v.openings||{}))capture(branch,'opening',dateOf(s.asOf),s.filename,s.rows,s.importedAt);
 }
 const series='SELECT p.tech,p.log,p.name,p.price,f.day,f.kind,f.id,f.filename,f.recorded FROM part_prices p JOIN price_files f ON f.id=p.file WHERE f.branch=?';
 function archive(branch){
   const files=db.prepare('SELECT id,kind,day,filename,recorded FROM price_files WHERE branch=? ORDER BY id').all(branch);
   const get=db.prepare('SELECT tech,log,name,price FROM part_prices WHERE file=? ORDER BY tech,log');
   return files.map(({id,...file})=>({...file,rows:get.all(id)}));
 }
 function merge(branch,files){
   if(!Array.isArray(files))throw fail('تاریخچهٔ قیمت نامعتبر است.');
   for(const batch of files){
     if(!batch||!['base','opening','inventory'].includes(batch.kind)||batch.day&&dateOf(batch.day)!==batch.day||!Array.isArray(batch.rows)||!batch.rows.length)throw fail('فایل قیمت پشتیبان معتبر نیست.');
     for(const r of batch.rows)if(!r||!norm(r.tech)||!norm(r.log)||(r.price!==null&&(!Number.isFinite(r.price)||r.price<=0)))throw fail('ردیف تاریخچهٔ قیمت معتبر نیست.');
     capture(branch,batch.kind,batch.day,batch.filename,batch.rows,batch.recorded);
   }
 }
 return {snapshot,capture,dateOf,archive,merge,
    list:branch=>db.prepare('SELECT p.tech,p.log,p.name,p.price,f.day,f.kind,f.id FROM part_prices p JOIN price_files f ON f.id=p.file WHERE f.branch=? ORDER BY f.day,f.id').all(branch),
    history:(b,t,l)=>db.prepare(series+' AND p.tech=? AND p.log=? ORDER BY f.day,f.id').all(b,norm(t),norm(l)),
    version:b=>db.prepare("SELECT coalesce(max(id),0) AS n FROM price_files WHERE branch=? AND kind='base'").get(b).n};
}
module.exports={priceStore};

