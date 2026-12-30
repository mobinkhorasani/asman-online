'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const http=require('node:http'),{Readable}=require('node:stream');
const {randomBytes,timingSafeEqual}=require('node:crypto');
const {Miniflare,Log,LogLevel}=require(process.env.ASMAN_TEST_MINIFLARE||'miniflare');
const dir=__dirname,src=process.env.ASMAN_SRC||path.join(dir,'src'),assetDir=path.join(dir,'booking/client');
const {createAccess,fail}=require(path.join(src,'access.cjs'));
const {createParts}=require(path.join(src,'parts.cjs'));
const {createVehicle}=require(path.join(src,'vehicle.cjs'));
const {createStock}=require(path.join(src,'stock.cjs'));
const {createReports}=require(path.join(src,'reports.cjs'));
const {createLegacyHistory}=require(path.join(src,'legacy-history.cjs'));
const {createBookingAccess}=require(path.join(src,'booking-access.cjs'));
const bookingPersist=require(path.join(src,'booking-persist.cjs'));
const blobPersist=require(path.join(src,'blob-persist.cjs'));
const read=f=>{const p=path.join(dir,f);if(fs.existsSync(p))return fs.readFileSync(p);const gz=p+'.gz';if(fs.existsSync(gz))return zlib.gunzipSync(fs.readFileSync(gz));const parts=[];for(let i=0;fs.existsSync(p+'.part'+i);i++)parts.push(fs.readFileSync(p+'.part'+i));if(parts.length)return Buffer.concat(parts);return fs.readFileSync(p);}, ud=f=>path.join(dir,'ui',f);
const media=Object.freeze({'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff'});
const csp="default-src 'self';script-src 'self' 'unsafe-inline';style-src 'self' 'unsafe-inline';font-src 'self' data:;img-src 'self' data: blob:;connect-src 'self';object-src 'none';base-uri 'none';frame-ancestors 'self';form-action 'self'";
function reqBody(req,limit=262144){if(req._asmanBody){const buf=req._asmanBody;return buf.length>limit?Promise.reject(fail('حجم درخواست مجاز نیست.',413)):Promise.resolve(buf);}return new Promise((resolve,reject)=>{let chunks=[],size=0;req.on('data',c=>{size+=c.length;if(size<=limit)chunks.push(c)});req.on('end',()=>size>limit?reject(fail('حجم درخواست مجاز نیست.',413)):resolve(Buffer.concat(chunks)));req.on('error',reject);});}
function reveal(r,f,mime){if(!f||!fs.statSync(f,{throwIfNoEntry:false})?.isFile())return false;r.setHeader('content-type',mime||media[path.extname(f)]||'application/octet-stream');r.end(fs.readFileSync(f));return true}
function json(res,x,status=200){res.statusCode=status;res.setHeader('content-type','application/json; charset=utf-8');res.end(JSON.stringify(x));}
function shell(res){return reveal(res,ud('shell.html'))}
const assets=new Set(['list-pages.js','persian-date.js','parts-ledger.js','parts-prices.js','global-theme.css','theme.js','shell.js','shell.css','modules.css','Vazir.woff2','Vazir-Bold.woff2','logo.png','online-upload.js','system.js','system.css']);
async function boot({onStage=()=>{},bookingOutboundService,inboxIntervalMs=45000,dataPath=process.env.ASMAN_DATA_DIR||path.join(dir,'local-data-v2'),port=Number(process.env.PORT||process.env.ASMAN_PORT||(process.env.ASMAN_ONLINE==='1'?80:47844))}={}){
 fs.mkdirSync(dataPath,{recursive:true});
 onStage('directory');
 const access=createAccess(dataPath);
 const {listBranches,listUsers,allow,can,audit,allBranches,onBranch}=access;
 const {ASIA}=require(path.join(src,'access.cjs'));
 const companySms=JSON.parse(process.env.ASMAN_COMPANY_SMS||'{}');
 const lineKey=process.env.IPPANEL_9117_API_KEY?.trim();
 const smsFor=id=>id===ASIA?{webhookUrl:process.env.SMS_WEBHOOK_URL,webhookToken:process.env.SMS_WEBHOOK_TOKEN,replyToken:process.env.ASMAN_SMS_REPLY_TOKEN}:companySms[id]||{};
 const partsHtml=read('modules/parts-original.html').toString('utf8');
 const vehicleHtml=read('modules/vehicle-original.html').toString('utf8');
 async function openRuntime(dataPath,companyId){
  const legacy=companyId===ASIA, sms=smsFor(companyId);
  const partsSource=legacy?partsHtml:partsHtml.replace(/^(\s*const (?:ASIA_STOCK_ONLY_ROWS|DERIVED_BASE_PARTS)\s*=).*;$/gm,'$1[];');
  const Database=legacy?undefined:process.getBuiltinModule('node:sqlite').DatabaseSync;
  fs.mkdirSync(dataPath,{recursive:true});
  let bookingGeneration=legacy?await bookingPersist.restore(dataPath):0;

  const parts=createParts({dir:dataPath,Database,originalHtml:partsSource});
  const vehicle=createVehicle({dir:dataPath,Database,originalHtml:vehicleHtml,listBranches,listUsers});
  const stock=createStock({dir:dataPath,Database,readParts:()=>partsSource,listBranches});
  const reports=createReports({dir:dataPath,Database,listBranches});
  const legacyHistory=createLegacyHistory(dataPath,Database);
  const booking=createBookingAccess({customerVisits:legacyHistory.customerVisits});
  const modulesRoot=path.join(dir,'booking/server'), first='local-entry.js',loopbackKey=randomBytes(32).toString('hex');
  const modules=[first,...fs.readdirSync(modulesRoot,{recursive:true}).map(String).filter(x=>(x.endsWith('.js')||x.endsWith('.mjs'))&&x!==first)].map(f=>({type:'ESModule',path:path.join(modulesRoot,f)}));
  const openBooking=()=>new Miniflare({host:'127.0.0.1',port:0,log:new Log(LogLevel.ERROR),rootPath:dir,modules,modulesRoot,
   compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],
   ...(bookingOutboundService?{outboundService:bookingOutboundService}:{}),
   bindings:{ASMAN_LOOPBACK_KEY:loopbackKey,...(legacy&&lineKey?{IPPANEL_9117_API_KEY:lineKey}:{}),...(sms.webhookUrl?{SMS_WEBHOOK_URL:sms.webhookUrl,...(sms.webhookToken?{SMS_WEBHOOK_TOKEN:sms.webhookToken}:{})}:{})},d1Databases:{DB:'asman-original-booking-v1'},d1Persist:path.join(dataPath,'booking-d1'),cf:{},liveReload:false});
  let mf=openBooking();
  const prepareBooking=async()=>{const db=await mf.getD1Database('DB');const sql=read('booking/schema.sql').toString('utf8').replace(/CREATE TABLE /i,'CREATE TABLE IF NOT EXISTS ');await db.prepare(sql.trim().replace(/;$/,'')).run();
    if(!legacy)await db.prepare("INSERT OR IGNORE INTO records(id,kind,data) VALUES('booking-v2','state',?)").bind(JSON.stringify({branches:[],appointments:[],messages:[],revision:0,exampleBranchesSeeded:true})).run();};
  try{await prepareBooking();}
  catch(e){await mf.dispose();throw e}
  const refreshBooking=async()=>{
   if(!legacy||!process.env.DATABASE_URL)return;
   const remote=await bookingPersist.generation();
   if(remote===bookingGeneration)return;
   await mf.dispose();
   bookingGeneration=await bookingPersist.restore(dataPath);
   mf=openBooking();
   await prepareBooking();
  };
  const persistBooking=async()=>{if(legacy)bookingGeneration=await bookingPersist.save(mf,dataPath,bookingGeneration);};
  return {dataPath,parts,vehicle,stock,reports,legacyHistory,booking,get mf(){return mf},loopbackKey,refreshBooking,persistBooking,
   close:async()=>{await mf.dispose();for(const service of [parts,vehicle,stock,reports,legacyHistory])await service.close?.()}};
 }
 onStage('primary');
 const primary=await openRuntime(dataPath,ASIA);
 let primaryTail=Promise.resolve();
 function withPrimaryBooking(work){
  if(!lineKey)return work();
  const task=primaryTail.then(()=>bookingPersist.withBookingLock(work));
  primaryTail=task.catch(()=>{});
  return task;
 }
 let polling=null, nextPoll=0, inboxDirty=false;
 async function syncInbox(){
  if(!lineKey)return;
  if(polling)return polling;
  if(Date.now()<nextPoll)return;
  nextPoll=Date.now()+inboxIntervalMs;
  polling=withPrimaryBooking(async()=>{
   await primary.refreshBooking();
   const reply=await primary.mf.dispatchFetch('http://asman.internal/internal/ippanel-inbox',{method:'POST',headers:{'x-asman-loopback-key':primary.loopbackKey}});
   if(!reply.ok)throw Error('IPPanel inbox unavailable');
   if((await reply.json()).changed)inboxDirty=true;
   if(inboxDirty){
    await primary.persistBooking();
    if(!process.env.DATABASE_URL)await blobPersist.save(dataPath);
    inboxDirty=false;
   }
  }).catch(()=>console.error('IPPanel 9117 inbox sync failed; scheduled for retry')).finally(()=>{polling=null});
  return polling;
 }
 const databases=require(path.join(src,'company-databases.cjs')).createCompanyDatabases(dataPath+'-companies',openRuntime);
 onStage('company-database');
 if(process.env.ASMAN_ONLINE==='1')await databases.provision('tejarat-khosrovani');
 const server=http.createServer(async(req,res)=>{
  const end=res.end.bind(res);
  res.end=(chunk,enc,cb)=>{
   if(chunk!=null&&!res.headersSent&&!res.getHeader('content-encoding')){
    const buf=Buffer.isBuffer(chunk)?chunk:Buffer.from(String(chunk),typeof enc==='string'?enc:'utf8');
    const type=String(res.getHeader('content-type')||'');
    if(/text\/html/.test(type)&&!buf.includes(Buffer.from('/assets/online-upload.js'))){
     const html=buf.toString('utf8');
     const tag='<script src="/assets/online-upload.js"></script>';
     const next=html.includes('<head>')?html.replace('<head>','<head>'+tag):tag+html;
     return res.end(Buffer.from(next),cb);
    }
    let out=buf;
    if(buf.length>1024&&/\bgzip\b/.test(String(req.headers['accept-encoding']||''))&&/text\/|javascript|json|svg|xml/.test(type)){
     out=zlib.gzipSync(buf);res.setHeader('content-encoding','gzip');res.setHeader('vary','Accept-Encoding');
    }
    if(out.length>3500000){
     res.removeHeader('content-length');
     for(let i=0;i<out.length;i+=1024*1024){const piece=out.subarray(i,i+1024*1024);if(i+piece.length<out.length)res.write(piece);else return end(piece,cb);}
    }
    return end(out,cb);
   }
   return end(chunk,enc,cb);
  };
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');
  const portNow=server.address()?.port, localHost='127.0.0.1:'+portNow, reqHost=String(req.headers.host||'').toLowerCase();
  const hostName=h=>h.endsWith(':443')?h.slice(0,-4):h;
  const publicHosts=new Set(String(process.env.ASMAN_PUBLIC_HOST||'').split(',').map(h=>hostName(h.trim().toLowerCase())).filter(Boolean));
  const hostFile=process.env.ASMAN_PUBLIC_HOST_FILE;
  if(hostFile){try{for(const line of fs.readFileSync(hostFile,'utf8').split(/\n/)){const h=hostName(line.trim().toLowerCase());if(h)publicHosts.add(h);}}catch{}}
  const fwdHost=hostName(String(req.headers['x-forwarded-host']||'').split(',')[0].trim().toLowerCase());
  const reqName=hostName(reqHost);
  const online=process.env.ASMAN_ONLINE==='1';
  const vercelName=[reqName,fwdHost].find(h=>h.endsWith('.vercel.app'))||'';
  if(vercelName)publicHosts.add(vercelName);
  const publicOk=publicHosts.has(reqName)||publicHosts.has(fwdHost)||!!vercelName;
  const publicName=publicHosts.has(reqName)?reqName:(publicHosts.has(fwdHost)?fwdHost:vercelName);
  const localOk=reqHost===localHost||reqHost==='localhost:'+portNow||(online&&(reqHost==='127.0.0.1'||reqHost==='localhost'));
  const remoteOk=online||req.socket.remoteAddress==='127.0.0.1'||req.socket.remoteAddress==='::ffff:127.0.0.1';
  if((!localOk&&!publicOk)||!remoteOk)return json(res,{error:'این سامانه فقط روی همین رایانه است.'},403);
  const origin=publicOk&&!localOk?'https://'+publicName:'http://'+reqHost,url=new URL(req.url,origin),p=url.pathname,isGet=req.method==='GET'||req.method==='HEAD';
  const allowedOrigins=new Set(['http://'+localHost,'http://127.0.0.1:'+portNow,'http://localhost:'+portNow,...[...publicHosts].map(h=>'https://'+h)]);
  if(url.origin!==origin||(!isGet&&(req.headers.origin&&!allowedOrigins.has(String(req.headers.origin))||req.headers['sec-fetch-site']==='cross-site')))return json(res,{error:'مبدأ درخواست معتبر نیست.'},403);
  const {user,key}=access.auth(req);
  async function sendWorker(r){res.statusCode=r.status;for(const [k,v] of r.headers){if(!['content-length','content-encoding','transfer-encoding','connection','set-cookie','cache-control'].includes(k))res.setHeader(k,v)}
   if(req.method==='HEAD'||!r.body)return res.end();
   if(!isGet&&user?.companyId&&user.companyId!==ASIA)return res.end(Buffer.from(await r.arrayBuffer()));
   Readable.fromWeb(r.body).on('error',e=>res.destroy(e)).pipe(res);}
  try{
   const smsRoute=/^\/api\/sms\/attendance(?:\/([a-z0-9-]{1,48}))?$/.exec(p);
   if(smsRoute){
    const companyId=smsRoute[1]||ASIA;
    if(req.method!=='POST')return json(res,{error:'روش درخواست مجاز نیست.'},405);
    const secret=smsFor(companyId).replyToken;
    const supplied=Buffer.from(req.headers.authorization||''),expected=Buffer.from('Bearer '+(secret||''));
    if(!secret||supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return json(res,{error:'دسترسی مجاز نیست.'},403);
    const body=await reqBody(req,8192);
    if(!access.company(companyId))throw fail('شرکت معتبر نیست.',404);
    const deliver=async runtime=>{
     await runtime.refreshBooking();
     const reply=await runtime.mf.dispatchFetch(origin+'/api/sms/attendance',{method:'POST',headers:{'content-type':'application/json','x-asman-loopback-key':runtime.loopbackKey},body});
     const response={data:await reply.text(),status:reply.status};if(reply.ok)await runtime.persistBooking();return response;
    };
    const reply=companyId===ASIA?await withPrimaryBooking(()=>deliver(primary)):await databases.run(companyId,true,deliver);
    res.statusCode=reply.status;res.setHeader('content-type','application/json; charset=utf-8');return res.end(reply.data);
   }
   if(isGet&&p.startsWith('/assets/')&&assets.has(p.slice(8)))return reveal(res,ud(p.slice(8)));
   if(isGet&&p==='/system')return reveal(res,ud('system.html'));
   if(isGet&&p==='/')return shell(res);
   if(isGet&&p==='/health')return json(res,{ready:true,build:'asman-v3.6',companyIsolation:1});
   const c={req,res,url,user,key,json,body:reqBody,allow,audit,branches:user?listBranches(user):[],listBranches,listUsers,can};
   if(await access.handle(c)){if(!isGet&&!process.env.DATABASE_URL)await blobPersist.save(dataPath);return;}
   if(!user){if(isGet&&p.startsWith('/modules/')){res.statusCode=303;res.setHeader('Location','/');return res.end();}return json(res,{error:'ابتدا وارد نرم‌افزار آسمان شوید.'},401)}
   if(user.role==='system')throw fail('حساب مدیر سیستم ویژهٔ مدیریت شرکت‌ها و حساب‌ها است.',403);
   const target=url.searchParams.get('branch');
   if(target&&!allow(user,target))throw fail('این شعبه مجاز نیست.',403);
   const operate=async runtime=>{
   const {parts,vehicle,stock,reports,booking,legacyHistory,dataPath,loopbackKey,refreshBooking,persistBooking}=runtime;
   const saveLegacy=()=>user.companyId===ASIA&&!process.env.DATABASE_URL?blobPersist.save(dataPath):Promise.resolve();
   if(p==='/api/asman-chunk'){
    if(req.method!=='POST')return json(res,{error:'روش درخواست مجاز نیست.'},405);
    const chunk=await reqBody(req,3600000);
    await blobPersist.saveChunk(dataPath,String(req.headers['x-asman-upload']||''),Number(req.headers['x-asman-chunk']),Number(req.headers['x-asman-chunks']),chunk,user.companyId);
    return json(res,{ok:true});
   }
   if(req.headers['x-asman-upload'])req._asmanBody=await blobPersist.loadUpload(dataPath,String(req.headers['x-asman-upload']),user.companyId);
   if(isGet&&p==='/api/summary'){
    const out={}, requested=url.searchParams.get('branch');
    if(requested&&!listBranches(user).some(x=>x.id===requested))throw fail('این شعبه مجاز نیست.',403);
    const only=(u,b)=>allow(u,b)&&(!requested||requested===b);
    const inScope=u=>listBranches(u).filter(b=>only(u,b.id));
    const get=async(k,fn)=>{if(can(user,k))try{out[k]=await fn()}catch(err){console.error(k,err.message)}};
    await refreshBooking();
    await Promise.all([get('parts',()=>parts.summary(user,inScope)),get('vehicle',()=>vehicle.summary(user,requested)),get('stock',()=>stock.summary(user,only)),get('reports',()=>reports.summary(user,requested)),get('booking-dealer',()=>booking.summary?.({user,mf:runtime.mf,allow:only}))]);
    return json(res,out);
   }
   // Record only authorized module loads, not asset requests, rejected requests or polling.
   const logOpen=name=>{
     if(req.method!=='GET'||!user)return;
     const branch=url.searchParams.get('branch');
     res.once('finish',()=>{
       if(res.statusCode!==200)return;
       try{audit(user,name+'.open',{branch:c.branches.find(b=>b.id===branch)?.id});}
       catch(e){console.error('audit open:',e.message);}
     });
   };
   for(const [name,service] of Object.entries({parts,vehicle,stock,reports})){
    if(p==='/modules/'+name||p.startsWith('/modules/'+name+'/')||p.startsWith('/api/'+name+'/')){
     if(!can(user,name)||!require(path.join(src,'menu-rights.cjs')).checkRoute(user,name,url,req.method))throw fail('به این ماژول دسترسی ندارید.',403);
     if(p==='/modules/'+name)logOpen(name);
     if(p==='/api/stock/meta'||p==='/api/reports/config'){
      const leaves=user.menus.filter(k=>k.startsWith(name+':')).map(k=>k.split(':')[1]);
      c.json=(res,data,status)=>json(res,{...data,menus:leaves,...(name==='reports'?{canImport:data.canImport&&leaves.includes('upload')}:{})},status);
     }
     res.setHeader('Content-Security-Policy',csp);if(await service.handle(c)){if(!isGet)await saveLegacy();return;}break;
    }
   }
   if(isGet&&p.startsWith('/api/parts-history/')){if(!can(user,'vehicle'))throw fail('به این ماژول دسترسی ندارید.',403);return json(res,{ok:false,message:'منبع تاریخچهٔ قطعات در نسخهٔ آفلاین تنظیم نشده است.'},503);}
   if(isGet&&p==='/asman-logo.png')return reveal(res,path.join(assetDir,'asman-logo.png'));
   if(isGet&&p==='/modules/vehicle-logo.png')return reveal(res,path.join(dir,'modules/vehicle-logo.png'));
   if(isGet&&(p.startsWith('/_next/')||p.startsWith('/brands/')||p.startsWith('/fonts/')||p==='/favicon.svg')){
    if(!can(user,'booking-customer')&&!can(user,'booking-dealer'))throw fail('به این ماژول دسترسی ندارید.',403);
    const target=path.resolve(assetDir,'.'+decodeURIComponent(p));if(target.startsWith(assetDir+path.sep)&&reveal(res,target))return;throw fail('فایل برنامه پیدا نشد.',404);
   }
   if(p.startsWith('/api/booking-legacy/')){const handled=await legacyHistory.handle(c);if(handled&&!isGet)await saveLegacy();return handled;}
   if(p==='/modules/booking'||p==='/api/booking'){
    if(p==='/modules/booking'){
     const v=url.searchParams.get('view')==='customer'?'booking-customer':'booking-dealer';
     if(!can(user,v))throw fail('به این نمای نوبت‌دهی دسترسی ندارید.',403);
     logOpen(v==='booking-customer'?'booking.customer':'booking.dealer');
    }else if(!can(user,'booking-customer')&&!can(user,'booking-dealer'))throw fail('به نوبت‌دهی دسترسی ندارید.',403);
    await refreshBooking();
    const forwarded=await booking.forward({...c,mf:runtime.mf,loopbackKey,branches:allBranches(user.companyId),receptionistRoster:access.receptionistRoster,sendWorker,onBranch:(b,u)=>{if(u.role==='senior')return onBranch(b,u);return listBranches(u).find(x=>x.id===b.id);}});
    if(!isGet){await persistBooking();await saveLegacy();}
    return forwarded;
   }
   return json(res,{error:'مسیر پیدا نشد.'},404);
   };
   if(user.companyId===ASIA){
    if(['/modules/booking','/api/booking','/api/summary'].includes(p)){
     // Also catch up when a serverless instance wakes for a dealership visit.
     if(isGet&&can(user,'booking-dealer')&&allow(user,'main'))await syncInbox();
     return await withPrimaryBooking(()=>operate(primary));
    }
    return await operate(primary);
   }
   // Mutating responses are released only after the independent database is durable.
   if(isGet)return await databases.run(user.companyId,false,operate);
   const originalEnd=res.end,originalWrite=res.write, chunks=[];
   res.write=(bytes)=>{chunks.push(Buffer.from(bytes));return true};
   res.end=(bytes)=>{if(bytes!=null)chunks.push(Buffer.from(bytes));return res};
   try{await databases.run(user.companyId,true,operate)}
   finally{res.end=originalEnd;res.write=originalWrite}
   return res.end(Buffer.concat(chunks));
  }catch(e){if(!e.status||e.status>=500)console.error(e.message);if(!res.headersSent)json(res,{error:e.status?e.message:'در اجرای برنامه خطا رخ داد؛ پنجره اجرا را بررسی کنید.'},e.status||500);else res.destroy();}
 });
 const listenHost=process.env.ASMAN_ONLINE==='1'?'0.0.0.0':'127.0.0.1';
 try{await new Promise((ok,no)=>{server.once('error',no);server.listen(port,listenHost,ok);});}
 catch(e){await primary.close();throw e}
 const pollTimer=lineKey?setInterval(syncInbox,inboxIntervalMs):null;
 pollTimer?.unref();
 return {server,get mf(){return primary.mf},url:'http://127.0.0.1:'+server.address().port,close:async()=>{clearInterval(pollTimer);await new Promise(r=>server.close(r));await primaryTail;await databases.close();await primary.close();access.close()}};
}
module.exports={boot};
if(require.main===module)boot().then(x=>{console.log('Asman Online | '+x.url);const stop=()=>x.close().then(()=>process.exit(0));process.once('SIGINT',stop);process.once('SIGTERM',stop);}).catch(e=>{console.error(e);process.exitCode=1;});
