'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createHash,randomBytes,randomUUID,scryptSync,timingSafeEqual}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const roles=Object.freeze({
 senior:'مدیر ارشد',manager:'مدیر',supervisor:'سرپرست',commercial:'کارشناس بازرگانی',technical:'کارشناس فنی',
 reception_operator:'اپراتور پذیرش',reception_specialist:'کارشناس پذیرش',customer_care:'امور مشتریان',warehouse:'انباردار',
 warehouse_assistant:'کمک انباردار',accountant:'حسابدار',gate:'اطلاعات / حراست',technician:'تکنسین'
});
const rule={
 'booking-customer':['manager','supervisor','reception_operator','reception_specialist','customer_care'],
 'booking-dealer':['technical','manager','supervisor','reception_operator','reception_specialist','customer_care','gate'],
 vehicle:['manager','supervisor','commercial','technical','reception_operator','reception_specialist','customer_care','warehouse','warehouse_assistant','technician'],
 parts:['manager','supervisor','commercial','technical','reception_specialist','warehouse','warehouse_assistant','accountant','technician'],
 stock:['manager','supervisor','warehouse','warehouse_assistant','accountant'],
 reports:['manager','supervisor','customer_care'],users:[],audit:[]
};
const fail=(msg,status=400)=>Object.assign(Error(msg),{status});
const clean=(x,max=100)=>typeof x==='string'?x.normalize('NFKC').trim().slice(0,max):'';
const identity=x=>clean(x,50).toLowerCase();
const validName=x=>/^[a-z0-9._-]{3,48}$/.test(x);
const validBranch=x=>/^[a-z0-9][a-z0-9_-]{0,47}$/.test(x);
const pwOK=x=>typeof x==='string'&&x.length>=10&&x.length<=120;
const {eligible,permit}=require('./menu-rights.cjs');
const defaults=Object.fromEntries(Object.keys(roles).map(r=>[r,eligible(r,rule)]));
const can=(u,p)=>!!u&&(!Array.isArray(u.menus)||u.menus.some(m=>m.startsWith(p+':')))&&(u.role==='senior'||(Object.hasOwn(rule,p)&&rule[p].includes(u.role)));
const legacyAllow=(u,b)=>!!u&&typeof b==='string'&&(u.role==='senior'||u.branches.includes(b));
const dummy=randomBytes(16).toString('hex');
const digest=(p,s)=>scryptSync(p,s,32);
const ASIA='asia-khodro', KHOSROVANI='tejarat-khosrovani', SYSTEM='system:administrator', SYSTEM_LOGIN='0323317588';
function createAccess(dir){
 fs.mkdirSync(dir,{recursive:true});
 const db=new DatabaseSync(path.join(dir,'asman-control.sqlite'));
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS branches(id TEXT PRIMARY KEY,name TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS people(id TEXT PRIMARY KEY,username TEXT UNIQUE NOT NULL,name TEXT UNIQUE NOT NULL,role TEXT NOT NULL,branches TEXT NOT NULL,enabled INTEGER NOT NULL,salt TEXT NOT NULL,hash TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,ts TEXT NOT NULL,uid TEXT,name TEXT,role TEXT,event TEXT NOT NULL,branch TEXT,details TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS audit_time ON audit(ts,id);
 CREATE INDEX IF NOT EXISTS audit_actor ON audit(uid,id);
 CREATE INDEX IF NOT EXISTS audit_action ON audit(event,id);
 CREATE TABLE IF NOT EXISTS companies(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE);
 CREATE TABLE IF NOT EXISTS system_identity(id TEXT PRIMARY KEY,salt TEXT NOT NULL,hash TEXT NOT NULL,rev INTEGER NOT NULL);
 INSERT OR IGNORE INTO companies(id,name) VALUES('asia-khodro','آسیا خودرو'),('tejarat-khosrovani','تجارت خودرو خسروانی');
 INSERT OR IGNORE INTO branches(id,name) VALUES('main','VIP فونیکس ۹۱۱۷'),('example-366','مدیران خودرو ۳۶۶');`);
 const company=id=>db.prepare('SELECT id,name FROM companies WHERE id=?').get(id);
 const systemUser={id:SYSTEM,username:SYSTEM_LOGIN,name:'مدیر سیستم',role:'system',enabled:true,branches:[],menus:[],companyId:null};
 const systemIdentity=()=>db.prepare('SELECT * FROM system_identity WHERE id=?').get(SYSTEM);
 if(!db.prepare('PRAGMA table_info(audit)').all().some(x=>x.name==='customer_search'))db.exec("ALTER TABLE audit ADD COLUMN customer_search TEXT NOT NULL DEFAULT ''");
 if(!db.prepare('PRAGMA table_info(people)').all().some(x=>x.name==='edit_capacity'))db.exec('ALTER TABLE people ADD COLUMN edit_capacity INTEGER NOT NULL DEFAULT 0');
 if(!db.prepare('PRAGMA table_info(people)').all().some(x=>x.name==='grant_vip')){
  db.exec(`BEGIN IMMEDIATE;
   ALTER TABLE people ADD COLUMN grant_vip INTEGER NOT NULL DEFAULT 0;
   UPDATE people SET grant_vip=1 WHERE edit_capacity=1 AND role IN ('senior','manager','supervisor');
   COMMIT;`);
 }
 if(!db.prepare('PRAGMA table_info(people)').all().some(x=>x.name==='menus'))db.exec('ALTER TABLE people ADD COLUMN menus TEXT');
 db.exec(`BEGIN IMMEDIATE;
  CREATE TABLE IF NOT EXISTS access_migrations(name TEXT PRIMARY KEY);
  UPDATE people SET menus=json_insert(menus,'$[#]','booking-dealer:issueReview')
  WHERE role IN ('senior','manager') AND menus IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM access_migrations WHERE name='issue-review-menu')
    AND EXISTS(SELECT 1 FROM json_each(people.menus) WHERE value='booking-dealer:activities')
    AND NOT EXISTS(SELECT 1 FROM json_each(people.menus) WHERE value='booking-dealer:issueReview');
  INSERT OR IGNORE INTO access_migrations(name) VALUES('issue-review-menu');
  COMMIT;`);
 // Keep the original three tables compatible with existing Asia deployments and backups.
 // A deployment predating company support cannot list another company's identities or log.
 db.exec(`CREATE TABLE IF NOT EXISTS company_people(
  id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
  branches TEXT NOT NULL, enabled INTEGER NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL,
  rev INTEGER NOT NULL, menus TEXT, edit_capacity INTEGER NOT NULL, grant_vip INTEGER NOT NULL,
  company_id TEXT NOT NULL REFERENCES companies(id));
 CREATE TABLE IF NOT EXISTS company_branches(id TEXT PRIMARY KEY,name TEXT NOT NULL,company_id TEXT NOT NULL REFERENCES companies(id));
 CREATE TABLE IF NOT EXISTS company_audit(id INTEGER PRIMARY KEY,ts TEXT NOT NULL,uid TEXT,name TEXT,role TEXT,event TEXT NOT NULL,branch TEXT,details TEXT NOT NULL,customer_search TEXT NOT NULL,company_id TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS company_people_scope ON company_people(company_id);
 CREATE INDEX IF NOT EXISTS company_audit_scope ON company_audit(company_id,id);
 INSERT OR IGNORE INTO company_branches(id,name,company_id) VALUES('phoenix-1932','فونیکس ۱۹۳۲','tejarat-khosrovani');`);
 for(const [table,columns] of Object.entries({
   people:'id,username,name,role,branches,enabled,salt,hash,rev,menus,edit_capacity,grant_vip',
   branches:'id,name',audit:'id,ts,uid,name,role,event,branch,details,customer_search'
 })){
   db.exec(`CREATE VIEW IF NOT EXISTS directory_${table} AS SELECT ${columns},'asia-khodro' AS company_id FROM ${table} UNION ALL SELECT ${columns},company_id FROM company_${table}`);
 }
 const tableFor=(name,companyId)=>companyId===ASIA?name:'company_'+name;
 const sessions=new Map(), failures=new Map();
 const persistSessions=!!(process.env.DATABASE_URL||process.env.ASMAN_ONLINE==='1');
 if(persistSessions)db.exec('CREATE TABLE IF NOT EXISTS asman_sessions(key TEXT PRIMARY KEY, uid TEXT NOT NULL, rev INTEGER NOT NULL, until BIGINT NOT NULL)');
 const readSession=key=>{
  if(!persistSessions)return sessions.get(key);
  const row=db.prepare('SELECT uid AS id, rev, until FROM asman_sessions WHERE key=?').get(key);
  return row?{id:row.id,rev:row.rev,until:Number(row.until)}:undefined;
 };
 const writeSession=(key,ses)=>{
  if(!persistSessions){sessions.set(key,ses);return;}
  db.prepare('INSERT INTO asman_sessions(key,uid,rev,until) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET uid=excluded.uid,rev=excluded.rev,until=excluded.until').run(key,ses.id,ses.rev,ses.until);
 };
 const dropSession=key=>{
  if(!key)return;
  sessions.delete(key);
  if(persistSessions)db.prepare('DELETE FROM asman_sessions WHERE key=?').run(key);
 };
 // Allow only structured, operational data. Never copy forms, credentials, notes or message bodies.
 const allowedKeys=new Set(('customerName customerMobile id role enabled branch branchId module warehouse recordId action count kind from to status oldStatus destination document type number lines expiryDays leadDays beforeExpiryDays beforeLeadDays source minimum item code format rev key line partCode approvalStatus sheets records view added updated unchanged skipped orphan appointmentCode appointmentDate appointmentTime receptionistId').split(' '));
 function safeDetails(details){
   const out={};
   for(const [k,v] of Object.entries(details||{})){
     if(!allowedKeys.has(k)||!['string','number','boolean'].includes(typeof v)||v==='')continue;
     out[k]=typeof v==='string'?v.slice(0,140):v;
   }
   return out;
 }
 const customerKey=value=>String(value||'').normalize('NFKC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)%16)).replace(/[\s\u200c-]+/g,'').toLowerCase();
 const audit=(u,event,details={})=>{
   const slim=safeDetails(details);
   const companyId=u?.companyId??(u?.role==='system'?'platform':ASIA);
   db.prepare('INSERT INTO '+tableFor('audit',companyId)+'(ts,uid,name,role,event,branch,details,customer_search'+(companyId===ASIA?'':',company_id')+') VALUES(?,?,?,?,?,?,?,?'+(companyId===ASIA?'':',?')+')').run(new Date().toISOString(),u?.id??null,u?.name??null,u?.role??null,clean(event,90)||'operation',typeof (slim.branchId??slim.branch)==='string'?(slim.branchId??slim.branch):null,JSON.stringify(slim),customerKey(slim.customerName)+" "+customerKey(slim.customerMobile),...(companyId===ASIA?[]:[companyId]));
 };
 const them=row=>row?{id:row.id,companyId:row.company_id,username:row.username,menus:row.menus==null?defaults[row.role]:defaults[row.role].filter(k=>JSON.parse(row.menus).includes(k)),editCapacity:!!row.edit_capacity,grantVip:!!row.grant_vip,name:row.name,role:row.role,branches:JSON.parse(row.branches),enabled:!!row.enabled}:null;
 const configured=()=>!!db.prepare('SELECT 1 FROM directory_people WHERE company_id=? LIMIT 1').get(ASIA);
 const allBranches=(id=ASIA)=>db.prepare('SELECT id,name FROM directory_branches WHERE company_id=? ORDER BY CASE id WHEN ? THEN 0 ELSE 1 END,name').all(id,'main');
 // auth() creates a fresh user for each request. Avoid a database lookup per
 // appointment when a dashboard filters thousands of rows.
 const branchScopes=new WeakMap();
 function allow(u,b){
   if(!legacyAllow(u,b))return false;
   let scope=branchScopes.get(u);
   if(!scope){scope=new Set(allBranches(u.companyId||ASIA).map(row=>row.id));branchScopes.set(u,scope)}
   return scope.has(b);
 }
 const listBranches=u=>allBranches(u.companyId).filter(b=>allow(u,b.id));
 const listUsers=branchId=>db.prepare('SELECT * FROM directory_people WHERE enabled=1 AND company_id=(SELECT company_id FROM directory_branches WHERE id=?) ORDER BY name').all(branchId).map(them).filter(u=>legacyAllow(u,branchId)).map(({id,name,role,username})=>({id,name,role,username}));
 const receptionistRoster=(user,known)=>{
   if(!['senior','manager','supervisor','reception_operator','reception_specialist','gate'].includes(user.role))return [];
   const permitted=new Set(known.filter(b=>allow(user,b.id)).map(b=>b.id));
   return db.prepare("SELECT id,name,role,branches FROM directory_people WHERE enabled=1 AND company_id=? AND role IN ('reception_operator','reception_specialist') ORDER BY name,id")
     .all(user.companyId||ASIA).map(row=>({...row,branches:JSON.parse(row.branches).filter(id=>permitted.has(id))})).filter(row=>row.branches.length);
 };
 const sessionCookie=req=>process.env.ASMAN_ONLINE==='1'?'asman_v2_sid':(req.socket.localPort===47844?'asman_v2_sid':'asman_v2_sid_'+req.socket.localPort);
 function auth(req){
   const prefix=sessionCookie(req)+'=';
   const key=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(prefix))?.slice(prefix.length);
   if(!key)return {};
   const ses=readSession(key);if(!ses||ses.until<Date.now()){dropSession(key);return {}}
   if(ses.id===SYSTEM){const r=systemIdentity();if(r&&r.rev===ses.rev)return {user:systemUser,key};dropSession(key);return {}}
   const r=db.prepare('SELECT * FROM directory_people WHERE id=? AND enabled=1 AND rev=?').get(ses.id,ses.rev);if(!r){dropSession(key);return {}}
   return {user:them(r),key};
 }
 function issue(res,row){
   for(const [k,s] of sessions)if(s.until<Date.now())sessions.delete(k);
   const key=randomBytes(32).toString('hex');writeSession(key,{id:row.id,rev:row.rev,until:Date.now()+12*3600e3});
   res.setHeader('Set-Cookie',`${sessionCookie(res.req)}=${key}; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200${process.env.ASMAN_COOKIE_SECURE==='1'?'; Secure':''}`);
 }
 function parseBody(x,companyId){
  const usr=identity(x.username),name=clean(x.name,100);
  if(!validName(usr)||usr===SYSTEM_LOGIN)throw fail('نام کاربری باید ۳ تا ۴۸ نویسهٔ لاتین باشد.');
  if(!name)throw fail('نام نمایشی الزامی است.');
  if(!Object.hasOwn(roles,x.role))throw fail('نقش معتبر نیست.');
  if(!Array.isArray(x.branches)||x.branches.length>100)throw fail('فهرست شعب نامعتبر است.');
  const known=new Set(allBranches(companyId).map(b=>b.id));
  const branches=[...new Set(x.branches)];
  if(x.role!=='senior'&&(!branches.length||branches.some(b=>!known.has(b))))throw fail('دست‌کم یک شعبهٔ معتبر انتخاب کنید.');
  if(x.password&&!pwOK(x.password))throw fail('گذرواژه باید بین ۱۰ تا ۱۲۰ نویسه داشته باشد.');
  return {usr,name,branches:x.role==='senior'?[]:branches};
 }
 function saveUser(x,actor,first=false,companyId=actor?.companyId||ASIA){
   const {usr,name,branches}=parseBody(x,companyId);
   const prev=x.id?db.prepare('SELECT * FROM directory_people WHERE id=? AND company_id=?').get(x.id,companyId):null;
   if(x.id&&!prev)throw fail('کاربر پیدا نشد.',404);
   const enabled=x.enabled!==false;
   if(!prev&&!pwOK(x.password))throw fail('برای کاربر جدید گذرواژه تعیین کنید.');
   if(prev?.id===actor?.id&&(!enabled||x.role!=='senior'))throw fail('نقش مدیر ارشدِ حاضر یا فعال‌بودن حساب خودش قابل حذف نیست.');
   if(prev?.role==='senior'&&prev.enabled&&(!enabled||x.role!=='senior')&&db.prepare("SELECT count(*) n FROM directory_people WHERE role='senior' AND enabled=1 AND company_id=?").get(companyId).n<=1)throw fail('دست‌کم یک مدیر ارشد فعال لازم است.');
   const ceiling=defaults[x.role];
   let menus=first?null:x.menus===undefined?(prev?.menus?JSON.parse(prev.menus).filter(k=>ceiling.includes(k)):null):x.menus;
   if(menus!==null&&(!Array.isArray(menus)||menus.length>ceiling.length||menus.some(k=>!ceiling.includes(k))))throw fail('دسترسی انتخاب‌شده با نقش کاربر سازگار نیست.');
   if(menus!==null)menus=ceiling.filter(k=>menus.includes(k));
   if(menus?.length===ceiling.length)menus=null;
   if(prev?.id===actor?.id&&menus&&!menus.includes('users:manage'))throw fail('دسترسی مدیریت کاربران خودتان را نمی‌توانید حذف کنید.');
   if(prev?.role==='senior'&&prev.enabled&&(!enabled||x.role!=='senior'||(menus&&!menus.includes('users:manage')))&&!db.prepare("SELECT * FROM directory_people WHERE role='senior' AND enabled=1 AND id<>? AND company_id=?").all(prev.id,companyId).some(r=>can(them(r),'users')))throw fail('مدیریت کاربران باید برای یک مدیر ارشد فعال بماند.');
   const encoded=menus===null?null:JSON.stringify(menus);
   const clashes=db.prepare('SELECT id FROM directory_people WHERE (username=? OR (name=? AND company_id=?)) AND id<>?').get(usr,name,companyId,prev?.id??'');
   if(clashes)throw fail('نام کاربری یا نام نمایشی قبلاً استفاده شده است.',409);
   const salt=x.password?randomBytes(24).toString('hex'):prev.salt,hash=x.password?digest(x.password,salt).toString('hex'):prev.hash;
   const id=prev?.id??randomUUID();
   const editCapacity=x.editCapacity===undefined?!!prev?.edit_capacity:x.editCapacity===true;
   const grantVip=x.grantVip===undefined?!!prev?.grant_vip:x.grantVip===true;
   const rev=prev?prev.rev+Number(!!prev.edit_capacity!==editCapacity||!!prev.grant_vip!==grantVip||prev.menus!==encoded||x.password||[usr,name,x.role,JSON.stringify(branches),+enabled].some((v,i)=>v!==[prev.username,prev.name,prev.role,prev.branches,prev.enabled][i])?1:0):1;
   db.prepare('INSERT INTO '+tableFor('people',companyId)+'(id,username,name,role,branches,enabled,salt,hash,rev,menus,edit_capacity,grant_vip'+(companyId===ASIA?'':',company_id')+') VALUES(?,?,?,?,?,?,?,?,?,?,?,?'+(companyId===ASIA?'':',?')+') ON CONFLICT(id) DO UPDATE SET username=excluded.username,name=excluded.name,role=excluded.role,branches=excluded.branches,enabled=excluded.enabled,salt=excluded.salt,hash=excluded.hash,rev=excluded.rev,menus=excluded.menus,edit_capacity=excluded.edit_capacity,grant_vip=excluded.grant_vip').run(id,usr,name,x.role,JSON.stringify(branches),+enabled,salt,hash,rev,encoded,+editCapacity,+grantVip,...(companyId===ASIA?[]:[companyId]));
   const row=db.prepare('SELECT * FROM directory_people WHERE id=?').get(id);
   audit(actor||them(row),first?'system.initialized':prev?'user.updated':'user.created',{id,role:x.role,enabled,count:(menus||ceiling).length});
   return row;
 }
 function onBranch(x,u,companyId=u?.companyId||ASIA){
   if(!['system','senior'].includes(u?.role))throw fail('فقط مدیر ارشد مجاز است.',403);
   const id=clean(x.id,48),name=clean(x.name,100);
   if(!validBranch(id)||!name)throw fail('کد و نام شعبه را درست وارد کنید.');
   const previous=db.prepare('SELECT name,company_id FROM directory_branches WHERE id=?').get(id);
   if(previous&&previous.company_id!==companyId)throw fail('کد شعبه در دسترس نیست.',409);
   if(!previous&&u.role!=='system')throw fail('تعریف شعبه با مدیر سیستم است.',403);
   if(previous?.name!==name){const table=tableFor('branches',companyId);
    if(previous)db.prepare('UPDATE '+table+' SET name=? WHERE id=?'+(companyId===ASIA?'':' AND company_id=?')).run(name,id,...(companyId===ASIA?[]:[companyId]));
    else db.prepare('INSERT INTO '+table+'(id,name'+(companyId===ASIA?'':',company_id')+') VALUES(?,?'+(companyId===ASIA?'':',?')+')').run(id,name,...(companyId===ASIA?[]:[companyId]));audit(u,previous?'branch.renamed':'branch.created',{branch:id});}
   return {id,name};
 }
 async function handle({req,res,url,user:u,key,body,json}){
  const p=url.pathname;
  if(!p.startsWith('/shell/'))return false;
  const get=req.method==='GET';
  if(get&&p==='/shell/session'){json(res,{setup:process.env.ASMAN_ONLINE!=='1'&&!configured(),logged:!!u,user:u||null,company:u?.companyId?company(u.companyId):null,branches:u?listBranches(u):[],roles:{...roles,system:'مدیر سیستم'},modules:u?Object.keys(rule).filter(m=>can(u,m)):[]});return true}
  if(!get&&req.method!=='POST')throw fail('روش درخواست معتبر نیست.',405);
  const parse=async()=>{if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw fail('محتوا باید JSON باشد.',415);try{return JSON.parse((await body(req,32768)).toString())}catch(e){if(e.status)throw e;throw fail('دادهٔ درخواست معتبر نیست.')}};
  if(!get&&p==='/shell/setup'){
    const a=await parse();if(process.env.ASMAN_ONLINE==='1'||configured())throw fail('حساب اولیه قبلاً ساخته شده است.',409);
    const row=saveUser({...a,id:undefined,role:'senior',branches:[],enabled:true},null,true);issue(res,row);json(res,{ok:true});return true;
  }
  if(!get&&p==='/shell/login'){
    const a=await parse(),usr=identity(a.username);
    const bucket=Math.floor(Date.now()/60000);for(const [id,b] of failures)if(b.bucket!==bucket)failures.delete(id);
    const n=failures.get('all')?.count||0;if(n>=30)throw fail('یک دقیقه صبر کنید و دوباره امتحان کنید.',429);
    if(!pwOK(a.password)||!validName(usr))throw fail('نام کاربری یا گذرواژه درست نیست.',401);
    const platform=usr===SYSTEM_LOGIN;
    const row=platform?systemIdentity():db.prepare('SELECT * FROM directory_people WHERE username=? AND enabled=1').get(usr);
    const ok=timingSafeEqual(digest(a.password,row?.salt??dummy),row?Buffer.from(row.hash,'hex'):Buffer.alloc(32));
    if(!row||!ok){failures.set('all',{bucket,count:n+1});audit(null,'session.login_denied',{});throw fail('نام کاربری یا گذرواژه درست نیست.',401)}
    issue(res,row);audit(platform?systemUser:them(row),'session.login');json(res,{ok:true});return true;
  }
  if(!get&&p==='/shell/logout'){
    if(key)dropSession(key);if(u)audit(u,'session.logout');res.setHeader('Set-Cookie',sessionCookie(req)+'=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0'+(process.env.ASMAN_COOKIE_SECURE==='1'?'; Secure':''));json(res,{ok:true});return true;
  }
  if(!get&&p==='/shell/system-activate'){
    const a=await parse(), expected=process.env.ASMAN_SYSTEM_ACTIVATION_DIGEST||require('./system-bootstrap.json').digest;
    const digestInput=createHash('sha256').update(String(a.token||'')).digest('hex');
    if(systemIdentity()||!timingSafeEqual(Buffer.from(digestInput),Buffer.from(expected)))throw fail('پیوند فعال‌سازی معتبر نیست یا قبلاً استفاده شده است.',403);
    if(!pwOK(a.password))throw fail('گذرواژه باید بین ۱۰ تا ۱۲۰ نویسه داشته باشد.');
    const salt=randomBytes(24).toString('hex');
    const changed=db.prepare('INSERT OR IGNORE INTO system_identity(id,salt,hash,rev) VALUES(?,?,?,1)').run(SYSTEM,salt,digest(a.password,salt).toString('hex'));
    if(!changed.changes)throw fail('حساب فعال شده است.',409);
    issue(res,systemIdentity());json(res,{ok:true});return true;
  }
  if(!u)throw fail('ابتدا وارد نرم‌افزار آسمان شوید.',401);
  if(!get&&p==='/shell/password'){
    const a=await parse(), row=u.role==='system'?systemIdentity():db.prepare('SELECT * FROM directory_people WHERE id=? AND enabled=1').get(u.id);
    if(!pwOK(a.password)||a.current===a.password)throw fail('گذرواژه جدید باید متفاوت و بین ۱۰ تا ۱۲۰ نویسه باشد.');
    const bucket=Math.floor(Date.now()/60000),lock='pw:'+u.id,f=failures.get(lock);
    if(f?.bucket===bucket&&f.count>=6)throw fail('یک دقیقه صبر کنید و دوباره امتحان کنید.',429);
    if(!pwOK(a.current)||!row||!timingSafeEqual(digest(a.current,row.salt),Buffer.from(row.hash,'hex'))){
      failures.set(lock,{bucket,count:f?.bucket===bucket?f.count+1:1});audit(u,'session.password_denied');throw fail('گذرواژه فعلی درست نیست.',401);
    }
    const salt=randomBytes(24).toString('hex'),hash=digest(a.password,salt).toString('hex');
    db.prepare('UPDATE '+(u.role==='system'?'system_identity':tableFor('people',u.companyId))+' SET salt=?,hash=?,rev=rev+1 WHERE id=?').run(salt,hash,u.id);
    failures.delete(lock);issue(res,{...row,rev:row.rev+1});audit(u,'session.password_changed');
    json(res,{ok:true});return true;
  }
  if(p==='/shell/system'){
    if(u.role!=='system')throw fail('این بخش ویژهٔ مدیر سیستم است.',403);
    if(get){
      json(res,{companies:db.prepare('SELECT id,name FROM companies ORDER BY name').all(),
        branches:db.prepare('SELECT id,name,company_id FROM directory_branches ORDER BY name').all(),
        users:db.prepare('SELECT id,name,username,role,enabled,branches,company_id FROM directory_people ORDER BY name').all().map(row=>({...row,branches:JSON.parse(row.branches)})),roles});return true;
    }
    const a=await parse();
    if(a.action==='company'){
      const name=clean(a.name,100);
      if(!name)throw fail('نام شرکت را وارد کنید.');
      const id=randomUUID();
      if(!db.prepare('INSERT OR IGNORE INTO companies(id,name) VALUES(?,?)').run(id,name).changes)throw fail('نام شرکت تکراری است.',409);
      audit(u,'system.company_created',{id});json(res,{id});return true;
    }
    if(!company(a.companyId))throw fail('شرکت معتبر نیست.');
    if(a.action==='branch')json(res,{branch:onBranch(a,u,a.companyId)});
    else if(a.action==='user')json(res,{user:them(saveUser(a,u,false,a.companyId))});
    else throw fail('عملیات معتبر نیست.');
    return true;
  }
  if(u.role!=='senior')throw fail('به این بخش دسترسی ندارید.',403);
  if(get&&p==='/shell/audit-directory'&&can(u,'audit')){
    json(res,{users:db.prepare('SELECT id,name FROM directory_people WHERE company_id=? ORDER BY name').all(u.companyId),branches:allBranches(u.companyId)});return true;
  }
  if(!can(u,p==='/shell/audit'?'audit':'users'))throw fail('دسترسی به این منو مجاز نیست.',403);
  if(p==='/shell/users'){
    if(get)json(res,{users:db.prepare('SELECT * FROM directory_people WHERE company_id=? ORDER BY name').all(u.companyId).map(them),branches:allBranches(u.companyId),roles,defaults});
    else{const a=await parse();const row=saveUser(a,u);if(row.id===u.id)issue(res,row);json(res,{user:them(row)});}
    return true;
  }
  if(p==='/shell/branches'){
    json(res,get?{branches:allBranches(u.companyId)}:{branch:onBranch(await parse(),u)});return true;
  }
  if(p==='/shell/audit'&&get){
    const filt=url.searchParams;
    const userId=clean(filt.get('uid'),90),branch=clean(filt.get('branch'),48),event=clean(filt.get('event'),90);
    const moduleId=clean(filt.get('module'),24),action=clean(filt.get('action'),90);
    if(moduleId&&!['booking','vehicle','stock','reports','parts','user','session','branch','system'].includes(moduleId))throw fail('بخش انتخاب‌شده معتبر نیست.');
    const date=k=>{
      const s=filt.get(k);if(!s)return '';
      if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)throw fail('تاریخ معتبر انتخاب کنید.');
      return s;
    };
    const dayBelow=date('from'),dayAbove=date('to');
    if(dayBelow&&dayAbove&&dayBelow>dayAbove)throw fail('تاریخ شروع باید قبل از تاریخ پایان یا برابر با آن باشد.');
    const since=dayBelow?dayBelow+'T00:00:00+03:30':'';
    const until=dayAbove?dayAbove+'T23:59:59.999+03:30':'';
    const toISO=s=>s&&!Number.isNaN(Date.parse(s))?new Date(s).toISOString():'';
    const customer=customerKey(filt.get('customer')).slice(0,140);
    const rows=db.prepare(`SELECT * FROM directory_audit WHERE company_id=? AND (?='' OR instr(customer_search,?)>0) AND (?='' OR uid=?) AND (?='' OR branch=?) AND (?='' OR instr(event,?)>0)
      AND (?='' OR substr(event,1,instr(event,'.')-1)=?) AND (?='' OR event=?) AND (?='' OR ts>=?) AND (?='' OR ts<=?) AND id<? ORDER BY id DESC LIMIT 201`)
     .all(u.companyId,customer,customer,userId,userId,branch,branch,event,event,moduleId,moduleId,action,action,toISO(since),toISO(since),toISO(until),toISO(until),Math.max(1,Number(filt.get('cursor')||Number.MAX_SAFE_INTEGER)||Number.MAX_SAFE_INTEGER));
    json(res,{rows:rows.slice(0,200).map(r=>({...r,details:safeDetails(JSON.parse(r.details))})),next:rows.length>200?rows[199].id:null});return true;
  }
  return false;
 }
 return {company,allow,can,audit,auth,handle,onBranch,listBranches,listUsers,allBranches,receptionistRoster,close:()=>db.close()};
}
module.exports={createAccess,can,allow:legacyAllow,roles,fail,ASIA};
