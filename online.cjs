'use strict';
const path = require('node:path');
const Module = require('node:module');
const load = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'node:sqlite' && process.env.DATABASE_URL) return require('./src/sqlite-pg.cjs');
  return load.apply(this, arguments);
};
const blobPersist = require('./src/blob-persist.cjs');
const dataPath = process.env.ASMAN_DATA_DIR || path.join(__dirname, 'local-data-v2');
const seedDir = process.env.ASMAN_SEED_DIR || path.join(__dirname, 'seed');

let stage='restore';
(async () => {
  if (!process.env.DATABASE_URL) await blobPersist.restore(dataPath, seedDir);
  const {boot} = require('./launcher.cjs');
  const app = await boot({dataPath,onStage:name=>{stage=name}});
  if (!process.env.DATABASE_URL) await blobPersist.save(dataPath);
  console.log('Asman Online | ' + app.url);
  const stop = () => app.close().then(() => process.env.DATABASE_URL ? undefined : blobPersist.save(dataPath)).then(() => process.exit(0)).catch(() => process.exit(0));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
})().catch(err=>{
  console.error(err);
  if(process.env.ASMAN_ONLINE!=='1'){process.exitCode=1;return;}
  // Keep the readiness probe available when storage fails. Only return fixed
  // categories; provider messages can include deployment details.
  const reason=[[/no blob credentials|no storeId/i,'store-unconfigured'],[/blob.*(denied|forbidden|authorized)|permission denied/i,'storage-permission'],
    [/already exists/i,'schema-conflict'],[/not found|does not exist/i,'storage-missing'],[/SQLITE|D1_ERROR/i,'sqlite'],
    [/connection|connect|پاسخ نداد/i,'connection'],[/workerd|Miniflare|spawn/i,'worker']].find(([rx])=>rx.test(err.message))?.[1]||'storage';
  const fallback=require('node:http').createServer((req,res)=>{
    res.writeHead(503,{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':'30'});
    res.end(JSON.stringify(req.url==='/health'?{ready:false,stage,reason}:{ready:false}));
  });
  fallback.on('error',()=>{process.exitCode=1});
  fallback.listen(Number(process.env.PORT||80),'0.0.0.0');
  // Give the host a chance to restart after a transient storage error.
  setTimeout(()=>process.exit(1),60000).unref();
});
