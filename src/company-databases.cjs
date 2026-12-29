'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {gzipSync, gunzipSync} = require('node:zlib');
const {Pool} = require('pg');
const blobStore = require('./blob-persist.cjs');

// Each new company owns a separate set of native SQLite files, including its D1
// database. Only a compressed private snapshot is shared with the durable host.
async function pack(dir) {
  const {DatabaseSync,backup}=process.getBuiltinModule('node:sqlite');
  const files={};
  const scratch=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'asman-snapshot-'));
  async function visit(folder){
    for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
      if(entry.name==='uploads'||/-(shm|wal|journal)$/.test(entry.name))continue;
      const filename=path.join(folder,entry.name);
      if(entry.isDirectory()){await visit(filename);continue}
      if(!entry.isFile())continue;
      const key=path.relative(dir,filename).split(path.sep).join('/');
      if(entry.name.endsWith('.sqlite')){
        const db=new DatabaseSync(filename,{readOnly:true});
        const copy=path.join(scratch,'copy.sqlite');
        try{await backup(db,copy);files[key]=fs.readFileSync(copy).toString('base64')}
        finally{db.close();fs.rmSync(copy,{force:true})}
      }else files[key]=fs.readFileSync(filename).toString('base64');
    }
  }
  try{await visit(dir);return gzipSync(JSON.stringify(files))}
  finally{fs.rmSync(scratch,{recursive:true,force:true})}
}

function unpack(dir, bytes) {
  const files = bytes ? JSON.parse(gunzipSync(bytes).toString()) : {};
  fs.mkdirSync(dir,{recursive:true});
  // The target is an internal per-company cache. Upload chunks have their own lifetime.
  for (const entry of fs.readdirSync(dir)) {
    if (entry !== 'uploads') fs.rmSync(path.join(dir,entry),{force:true,recursive:true});
  }
  for (const [name,data] of Object.entries(files)) {
    const file = path.resolve(dir,name);
    if (!file.startsWith(dir+path.sep)) throw Error('نام فایل پایگاه شرکت معتبر نیست.');
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,Buffer.from(data,'base64'));
  }
}

function createCompanyDatabases(root, open) {
  const entries = new Map();
  const url = process.env.DATABASE_URL;
  const pool = url ? new Pool({connectionString:url,max:3,ssl:/supabase\.|neon\.tech|sslmode=require/i.test(url)?{rejectUnauthorized:false}:undefined}) : null;
  let initialized;
  async function withStore(id, fn) {
    if (pool) {
      if (!initialized) initialized = (async()=>{
        const db=await pool.connect();
        try{await require('./private-pg-relation.cjs').privateRelation(db,'asman_company_databases','CREATE TABLE IF NOT EXISTS asman_company_databases(company_id TEXT PRIMARY KEY, version BIGINT NOT NULL, snapshot BYTEA)')}
        finally{db.release()}
      })().catch(err=>{initialized=null;throw err});
      await initialized;
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('INSERT INTO asman_company_databases(company_id,version) VALUES($1,0) ON CONFLICT DO NOTHING',[id]);
        const {rows:[row]} = await db.query('SELECT version FROM asman_company_databases WHERE company_id=$1 FOR UPDATE',[id]);
        const result = await fn(Number(row.version), async ()=>(await db.query('SELECT snapshot FROM asman_company_databases WHERE company_id=$1',[id])).rows[0].snapshot,
          async bytes=>{await db.query('UPDATE asman_company_databases SET version=version+1,snapshot=$2 WHERE company_id=$1',[id,bytes]);return Number(row.version)+1;});
        await db.query('COMMIT');
        return result;
      } catch(err) {await db.query('ROLLBACK').catch(()=>{});throw err}
      finally {db.release()}
    }
    if (blobStore.enabled()) {
      const {get,head,put,BlobNotFoundError} = await import('@vercel/blob');
      const name='asman/companies/'+id+'/database.gz';
      let meta;
      try {meta=await head(name)} catch(err) {if(!(err instanceof BlobNotFoundError))throw err}
      return fn(meta?.etag||0, async ()=>{
        if(!meta)return null;
        const result=await get(name,{access:'private',useCache:false});
        if(!result||result.statusCode!==200||result.blob.etag!==meta.etag)throw Object.assign(Error('داده تغییر کرده است. دوباره تلاش کنید.'),{status:409});
        return Buffer.from(await new Response(result.stream).arrayBuffer());
      },async bytes=>(await put(name,bytes,{access:'private',addRandomSuffix:false,allowOverwrite:!!meta,ifMatch:meta?.etag,contentType:'application/gzip'})).etag);
    }
    return fn(null,null,null);
  }
  async function run(id,write,fn,provision=false) {
    if(!/^[a-z0-9][a-z0-9-]{0,47}$/.test(id))throw Error('شناسهٔ شرکت معتبر نیست.');
    let entry=entries.get(id);
    if(!entry) {entry={dir:path.resolve(root,id),tail:Promise.resolve(),version:undefined,runtime:null};entries.set(id,entry)}
    const work=entry.tail.then(async()=>{
      try {
        return await withStore(id,async(version,load,save)=>{
          if(provision&&(version>0||typeof version==='string'||version===null&&fs.existsSync(path.join(entry.dir,'asman-legacy-history.sqlite'))))return;
          if(!entry.runtime||entry.version!==version){
            if(entry.runtime)await entry.runtime.close();
            entry.runtime=null;
            if(load)unpack(entry.dir,await load());
            entry.runtime=await open(entry.dir,id);
            entry.version=version;
          }
          const result=await fn(entry.runtime);
          if(save&&(write||version===0)){
            entry.version=await save(await pack(entry.dir));
          }
          return result;
        });
      } catch(err){
        if(entry.runtime){await entry.runtime.close();entry.runtime=null}
        throw err;
      }
    });
    entry.tail=work.catch(()=>{});
    return work;
  }
  async function close(){
    for(const entry of entries.values()){await entry.tail;if(entry.runtime)await entry.runtime.close()}
    await pool?.end();
  }
  return {run,close,provision:id=>run(id,false,()=>{},true)};
}
module.exports={createCompanyDatabases};
