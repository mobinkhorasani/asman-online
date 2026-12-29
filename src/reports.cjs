'use strict';
const fs=require('node:fs'),path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const XLSX=require('./reports-ui/xlsx.full.min.cjs');
const ui=path.join(__dirname,'reports-ui');
const roles=new Set(['senior','manager','supervisor','customer_care']);
const types=['case','complaint','followup','action','root','survey5','survey10'];
const sheets={'اطلاعات کلی':'case','شکایات':'complaint','تاریخچه پیگیری':'followup','اقدامات':'action','علل ریشه نارضایتی':'root'};
const files={asia:'asia.html',v4:'v4.html','9117':'9117.html'};
const fieldNames={
 'اطلاعات کلی':{tracking_no:'شماره پیگیری',acceptance_no:'شماره پذیرش',customer_name:'نام',phone:'شماره موبایل',product_model:'مدل محصول',accept_date:'تاریخ پذیرش',release_date:'تاریخ ترخیص',delivery_date:'تاریخ تحویل',chassis_no:'شماره شاسی',tag:'تگ',description2:'توضیحات 2',plate_no:'شماره پلاک',km_at_accept:'کیلومتر پذیرش',amount:'مبلغ',description:'توضیحات',waiting_days:'روزهای در انتظار',status:'وضعیت',created_at:'تاریخ ایجاد',final_status_date:'تاریخ ثبت وضعیت نهایی',final_status_by:'ثبت‌کننده وضعیت نهایی',final_status_desc:'شرح وضعیت نهایی',final_status:'وضعیت نهایی',manager_confirm:'تأیید مدیر',manager_confirm_date:'تاریخ تأیید مدیر',manager_name:'نام مدیر'},
 'شکایات':{subject:'موضوع شکایت',description:'شرح شکایت',registered_by:'ثبت‌کننده',created_at:'تاریخ ثبت'},
 'تاریخچه پیگیری':{description:'توضیحات',followup_date:'تاریخ پیگیری',registered_by:'ثبت‌کننده',created_at:'تاریخ ثبت'},
 'اقدامات':{action_subject:'موضوع اقدام',action_desc:'شرح اقدام',due_date:'مهلت اقدام',priority:'اولویت',responsibles_text:'مسئولین',creator:'ایجادکننده',created_at:'تاریخ ایجاد'},
 'علل ریشه نارضایتی':{topic:'موضوع',root_cause:'علت ریشه‌ای',responsibles_text:'مسئولین',registered_by:'ثبت‌کننده',created_at:'تاریخ ثبت'}
};
const survey5=['id','name','date','operator','q_behavior','behavior_owner','behavior_note','q_done','done_owner','done_note','q_invoice','invoice_owner','invoice_note','q_duration','duration_owner','duration_note','q_explain','explain_owner','explain_note','channel','channel_owner','channel_note','rating','rating_owner','rating_note','general_note','general_owner','general_extra'];
const str=v=>String(v??'').trim();
const digits=v=>str(v).replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
const norm=v=>digits(v).normalize('NFKC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c\u200d]+/g,' ').trim().toLowerCase();
const key=v=>norm(v).replace(/[\s\-‐–]/g,'').replace(/\.0$/,'');
const date=v=>{
 const a=digits(v),m=a.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})(.*)$/);
 if(!m)return a;
 const [,y,mo,d,t]=m;
 let out=`${y}/${mo.padStart(2,'0')}/${d.padStart(2,'0')}${t}`;
 if(+y>=1700){
  const day=new Date(Date.UTC(+y,+mo-1,+d));
  if(!Number.isNaN(+day)&&day.getUTCFullYear()===+y&&day.getUTCMonth()===+mo-1&&day.getUTCDate()===+d){
   const parts=Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-persian',{timeZone:'UTC',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(day).map(x=>[x.type,x.value]));
   out=`${parts.year}/${parts.month}/${parts.day}${t}`;
  }
 }
 return out;
};
const hash=x=>createHash('sha256').update(x).digest('hex');
const stable=v=>JSON.stringify(Array.isArray(v)?v:Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])));
const showKind={case:'پرونده',complaint:'شکایت',followup:'پیگیری',action:'اقدام اصلاحی',root:'علت ریشه‌ای',survey5:'نظرسنجی ۱ تا ۵',survey10:'نظرسنجی ۹۱۱۷'};
const fail=(message,status=400)=>Object.assign(new Error(message),{status,reportInput:true});
function sheetRows(sh){
 if(!sh||!sh['!ref'])return [];
 const range=XLSX.utils.decode_range(sh['!ref']);
 if(range.e.r>50001||range.e.c>180)throw fail('تعداد سطر یا ستون از حد مجاز بیشتر است.',413);
 // Formula cells are never run or replaced by possibly stale cached values on a data import.
 for(const k of Object.keys(sh))if(k[0]!=='!'&&sh[k]?.f)throw fail('فایل ورودی نباید سلول فرمول‌دار داشته باشد. خروجی خام سیستم را انتخاب کنید.');
 return XLSX.utils.sheet_to_json(sh,{header:1,defval:null,raw:true,blankrows:true});
}
function cell(v){
 if(typeof v==='number'&&!Number.isSafeInteger(v)&&(!Number.isFinite(v)||v.toString().length>24))throw fail('عدد خارج از محدودهٔ معتبر است.');
 if(typeof v==='string'&&v.length>10000)throw fail('طول متن یک سلول از حد مجاز بیشتر است.');
 return v;
}
function checkXlsxContainer(b){
 if(!Buffer.isBuffer(b)||b.length<22||b.readUInt32LE(0)!==0x04034b50)throw fail('فقط فایل معتبر XLSX پذیرفته می‌شود.');
 let e=b.length-22;
 while(e>=Math.max(0,b.length-65557)&&(b.readUInt32LE(e)!==0x06054b50||e+22+b.readUInt16LE(e+20)!==b.length))e--;
 if(e<Math.max(0,b.length-65557))throw fail('پایان فایل اکسل ناقص است.');
 const count=b.readUInt16LE(e+10), offset=b.readUInt32LE(e+16);
 if(count>2000||offset>=e||b.readUInt16LE(e+4)!==0||b.readUInt16LE(e+6)!==0)throw fail('ساختار بستهٔ اکسل پشتیبانی نمی‌شود.');
 let at=offset,unpacked=0;
 for(let i=0;i<count;i++){
  if(at+46>e||b.readUInt32LE(at)!==0x02014b50)throw fail('فهرست فایل اکسل معتبر نیست.');
  unpacked+=b.readUInt32LE(at+24);
  if(unpacked>95e6)throw fail('حجم محتوای استخراج‌شدهٔ فایل بیش از حد مجاز است.',413);
  at+=46+b.readUInt16LE(at+28)+b.readUInt16LE(at+30)+b.readUInt16LE(at+32);
 }
 if(at>e)throw fail('ساختار فایل اکسل ناقص است.');
}
function parseWorkbook(buffer){
 checkXlsxContainer(buffer);
 let b;try{b=XLSX.read(buffer,{type:'buffer',cellFormula:true,cellDates:false,bookVBA:false,sheetRows:50003});}catch{throw fail('فایل اکسل قابل خواندن نیست.');}
 if(b.SheetNames.length>20)throw fail('فایل بیش از حد شیت دارد.');
 let out=[],found=[];
 const actual=new Map(b.SheetNames.map(k=>[norm(k),k]));
 if(Object.keys(sheets).some(n=>actual.has(norm(n)))){
  for(const [name,kind] of Object.entries(sheets)){
   const t=actual.get(norm(name)); if(!t)continue;
   const rows=sheetRows(b.Sheets[t]),h=(rows.shift()||[]).map(norm),track=h.indexOf(norm('شماره پیگیری'));
   if(track<0)throw fail('ستون شماره پیگیری در شیت «'+name+'» پیدا نشد.');
   const fields=new Set(['شماره پیگیری',...Object.values(fieldNames[name]),'نام مشتری','شناسه رکورد','شناسه یکتا','شناسه سیستمی']);
   const cols=[...fields].map(k=>[k,h.indexOf(norm(k))]).filter(([,i])=>i>=0);
   if(cols.length<=1)throw fail('ساختار ستون‌های شیت «'+name+'» شناخته نشد.');
   const seen=new Set();
   rows.forEach((row,n)=>{
    if(!row.some(x=>x!==null&&str(x)))return;
    const id=key(row[track]);
    if(!/^[a-z0-9._]{1,60}$/.test(id))throw fail('شماره پیگیری خالی یا نامعتبر در «'+name+'»، ردیف '+(n+2));
    if(typeof row[track]==='number'&&!Number.isSafeInteger(row[track]))throw fail('شماره پیگیری طولانی را به فرمت متن ذخیره کنید.');
    const data={}; for(const [k,i] of cols){const c=cell(row[i]);data[k]=k.startsWith('تاریخ')||k==='مهلت اقدام'?date(c):str(c);}
    data['شماره پیگیری']=id;
    let recordId=key(data['شناسه رکورد']||data['شناسه یکتا']||data['شناسه سیستمی']);
    if(kind==='case')recordId=id;
    const anchor=(kind==='action'?'تاریخ ایجاد':'تاریخ ثبت') in data?norm(data[kind==='action'?'تاریخ ایجاد':'تاریخ ثبت']):'';
    const rec={kind,caseId:id,anchor:anchor?id+'|'+anchor:id,key:recordId?(kind==='case'?recordId:id+'|'+recordId):null,data,row:n+2};
    if(rec.key&&seen.has(rec.key))throw fail('شناسهٔ تکراری در «'+name+'»، ردیف '+(n+2));
    if(rec.key)seen.add(rec.key);
    out.push(rec);
   }); found.push(name);
  }
  if(!actual.has(norm('اطلاعات کلی')))throw fail('برای ورود ریز پرونده‌ها، شیت اطلاعات کلی هم باید در فایل باشد.');
 }
 if(actual.has(norm('گزارش نظرسنجی'))){
  const t=actual.get(norm('گزارش نظرسنجی')),r=sheetRows(b.Sheets[t]),headers=(r.shift()||[]).map(norm);
  if(headers[0]!==norm('کد مشتری')||headers[2]!==norm('تاریخ تماس')||!headers[4]?.includes(norm('از برخورد پرسنل'))||!headers[22]?.includes(norm('به خدمات ارائه شده')))throw fail('ستون‌های خروجی نظرسنجی ۱ تا ۵ با نمونهٔ آسیا خودرو منطبق نیست.');
  const seen=new Set();
  r.forEach((row,n)=>{
   if(!row.some(x=>x!==null&&str(x)))return;
   const client=key(row[0]),at=date(row[2]),k=client+'|'+at;
   if(!client||!/^[0-9]{4}[/][0-9]{2}[/][0-9]{2}/.test(at)||seen.has(k))throw fail('کد مشتری یا تاریخ تماس خالی/نامعتبر/تکراری در ردیف '+(n+2)+' نظرسنجی.');
   if(typeof row[0]==='number'&&!Number.isSafeInteger(row[0]))throw fail('کد مشتری طولانی باید از نوع متن باشد.');
   const data=Object.fromEntries(survey5.map((f,i)=>[f,str(cell(row[i]))]));
   seen.add(k); data.id=k;data.date=at; data.source_customer_code=client;
   data.rating=digits(data.rating);
   if(data.rating&&!/^[1-5]$/.test(data.rating))throw fail('امتیاز کل باید بین ۱ تا ۵ باشد؛ ردیف '+(n+2));
   out.push({kind:'survey5',caseId:client,anchor:k,key:k,data,row:n+2});
  });found.push(t);
 }
 for(const t of b.SheetNames){
  if(found.includes(t))continue;
  const sh=b.Sheets[t];const pre=XLSX.utils.sheet_to_json(sh,{header:1,defval:null,raw:true,blankrows:true,range:'A1:M3'});
  if(norm(pre[0]?.[0])!=='bcode')continue;
  if(key(pre[0]?.[1])!=='9117')throw fail('کد نمایندگی فایل نظرسنجی باید ۹۱۱۷ باشد.');
  const r=sheetRows(sh),h=r[2]?.map(norm)??[];
  if(h[0]!=='row labels'||h[1]!=='product'||h[9]!=='serialno'||h[11]!=='calldate'||!h[12]?.includes(norm('تا چه میزان از خدمات')))throw fail('ساختار شیت نظرسنجی ۹۱۱۷ شناخته نشد.');
  const seen=new Set();
  r.slice(3).forEach((row,n)=>{
   if(!row.some(x=>x!==null&&str(x))||['grandtotal','جمعکل','مجموعکل'].includes(key(row[0])))return;
   const id=key(row[0]);
   if(!/^[0-9]+$/.test(id)||seen.has(id))throw fail('شناسه نظرسنجی ۹۱۱۷ در ردیف '+(n+4)+' خالی/تکراری/نامعتبر است.');
   const data=Array.from({length:37},(_,i)=>cell(row[i]??null)),score=data[12];
   data[0]=Number(id);if(!Number.isSafeInteger(data[0])||String(data[0])!==id)throw fail('شناسهٔ استاندارد نظرسنجی در ردیف '+(n+4)+' مورد انتظار است.');
   if(score!==null&&score!==''&&(!Number.isInteger(Number(digits(score)))||Number(digits(score))<0||Number(digits(score))>10))throw fail('امتیاز رضایت ۹۱۱۷ خارج از مقیاس صفر تا ۱۰، ردیف '+(n+4));
   if(score!==null&&score!=='')data[12]=Number(digits(score));
   for(const i of [14,15,17,19,21,22,23,24,25,26,27,28])if(data[i]!==null&&data[i]!==''&&/^\d+$/.test(digits(data[i])))data[i]=Number(digits(data[i]));
   data[8]=str(data[8]);data[11]=date(data[11]);seen.add(id);
   out.push({kind:'survey10',caseId:id,anchor:id,key:id,data,row:n+4});
  });found.push(t);
 }
 if(!found.length)throw fail('قالب شناخته نشد. خروجی خام ۵ شیت آسمان، نظرسنجی آسیا خودرو یا نظرسنجی ۹۱۱۷ را انتخاب کنید.');
 if(out.length>30000)throw fail('برای هر ورود، حداکثر ۳۰ هزار رکورد قابل بررسی است.',413);
 return {found,records:out};
}
const safeJson=v=>JSON.stringify(v).replace(/[<>&\u2028\u2029]/g,x=>'\\u'+x.charCodeAt(0).toString(16).padStart(4,'0'));
function createReports({Database=DatabaseSync,dir}){
 fs.mkdirSync(dir,{recursive:true});
 const db=new Database(path.join(dir,'reports.sqlite'));
 db.exec(`
 PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS reports_settings (key TEXT PRIMARY KEY, rev INTEGER NOT NULL);
 INSERT OR IGNORE INTO reports_settings VALUES ('revision', 0);
 CREATE TABLE IF NOT EXISTS reports_records (branch TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, caseid TEXT NOT NULL, anchor TEXT NOT NULL, data TEXT NOT NULL, rev INTEGER NOT NULL, PRIMARY KEY(branch, kind, id));
 CREATE INDEX IF NOT EXISTS reports_anchor ON reports_records(branch,kind,anchor);
 CREATE TABLE IF NOT EXISTS reports_history (seq INTEGER PRIMARY KEY, branch TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, previous TEXT NOT NULL, revision INTEGER NOT NULL);
 `);
 const atBranch=db.prepare('SELECT kind,id,caseid,anchor,data FROM reports_records WHERE branch=?');
 const change=db.prepare('INSERT INTO reports_records VALUES(?,?,?,?,?,?,?) ON CONFLICT(branch,kind,id) DO UPDATE SET data=excluded.data,caseid=excluded.caseid,anchor=excluded.anchor,rev=excluded.rev');
 const history=db.prepare('INSERT INTO reports_history(branch,kind,id,previous,revision) VALUES(?,?,?,?,?)');
 const current=db.prepare("SELECT rev FROM reports_settings WHERE key='revision'");
 const bump=db.prepare("UPDATE reports_settings SET rev=? WHERE key='revision'");
 const store=new Map();
 const get=branch=>atBranch.all(branch).map(r=>({...r,data:JSON.parse(r.data)}));
 const templates={...Object.fromEntries(Object.entries(files).map(([k,f])=>[k,fs.readFileSync(path.join(ui,f),'utf8')]))};
 const summary=(user,branch)=>{
  if(!roles.has(user?.role))return {};
  const out={case:0,survey5:0,survey10:0,action:0};
  for(const row of db.prepare('SELECT branch,kind,count(*) AS n FROM reports_records GROUP BY branch,kind').all()){
   if(branch&&row.branch!==branch||!(user.role==='senior'||user.branches?.some(b=>String(b?.id??b)===row.branch))||!(row.kind in out))continue;
   out[row.kind]+=row.n;
  }
  return {...out,cases:out.case,surveys:out.survey5+out.survey10,actions:out.action};
 };
 function planning(branch,items){
  const previous=get(branch),ids=new Map(previous.map(x=>[x.kind+'|'+x.id,x]));
  const anchors=new Map(),historyKeys=new Set();
  const lookup=(r)=>r.kind+'\x1f'+r.anchor;
  const fingerprints=new Set(previous.map(r=>r.kind+'\x1f'+stable(r.data)));
  for(const r of previous)if(r.kind!=='case'&&r.kind!=='survey5'&&r.kind!=='survey10'){const a=lookup(r);if(!anchors.has(a))anchors.set(a,[]);anchors.get(a).push(r);}
  const parents=new Set(previous.filter(r=>r.kind==='case').map(r=>r.id).concat(items.filter(r=>r.kind==='case').map(r=>r.key)));
  const ops=[],conflicts=[];let same=0, orphan=0;
  for(const r of items){
   if(!['case','survey5','survey10'].includes(r.kind)&&!parents.has(r.caseId)){orphan++;continue;}
   const prior=r.key&&ids.get(r.kind+'|'+r.key);
   if(prior){
    const data=Array.isArray(r.data)?r.data:{...prior.data,...r.data};
    if(stable(prior.data)===stable(data)){same++;continue;}
    ops.push({...r,id:prior.id,data,previous:prior.data});continue;
   }
   const digest=r.kind+'\x1f'+stable(r.data);
   if(!r.key&&(fingerprints.has(digest)||historyKeys.has(digest))){same++;continue;}
   historyKeys.add(digest);
   if(!r.key){
    const matches=anchors.get(lookup(r))??[];
    if(matches.length){
     conflicts.push({...r,choices:matches.map(x=>({id:x.id,data:x.data}))});
     continue;
    }
   }
   ops.push({...r,id:r.key??'r-'+hash(digest).slice(0,32)});
  }
  return {ops,conflicts,same,orphan};
 }
 const brief=d=>{if(Array.isArray(d))return '';return ['موضوع شکایت','موضوع اقدام','موضوع','علت ریشه‌ای','شرح شکایت','شرح اقدام','توضیحات','تاریخ ثبت','تاریخ ایجاد'].map(k=>d[k]).filter(Boolean).join(' | ').slice(0,350);};
 function send(res,html,status=200,mime='text/html; charset=utf-8'){
  res.statusCode=status;res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Type',mime);
  res.setHeader('Content-Security-Policy',"default-src 'self';script-src 'self' 'unsafe-inline';style-src 'self' 'unsafe-inline';font-src 'self' data:;img-src 'self' data: blob:;connect-src 'self';object-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'self'");
  res.end(html);
 }
 function view(name,branch,params){
  let data=get(branch);
  const from=params.get('from')||'',to=params.get('to')||'';
  if(from||to){
   const normalize=v=>require('../ui/persian-date.js').normalize(v,true);
   if(from&&normalize(from)!==from||to&&normalize(to)!==to||from&&to&&from>to)throw fail('بازه گزارش معتبر نیست.');
   const matches=v=>{const d=normalize(str(v));return d&&(!from||d>=from)&&(!to||d<=to)};
   const parents=new Set(data.filter(r=>r.kind==='case'&&matches(r.data['تاریخ ترخیص'])).map(r=>r.id));
   data=data.filter(r=>r.kind==='survey5'?matches(r.data.date):r.kind==='survey10'?matches(r.data[11]):parents.has(r.caseid));
  }
  const bank=Object.fromEntries(Object.entries(sheets).map(([s,k])=>[s,data.filter(x=>x.kind===k).map(x=>x.data)]));
  if(name==='asia')return templates.asia.replace('__ASMAN_REPORT_CASES__',()=>safeJson(bank)).replace('__ASMAN_REPORT_SURVEY__',()=>safeJson(data.filter(r=>r.kind==='survey5').map(r=>r.data)));
  if(name==='9117')return templates['9117'].replace('__ASMAN_REPORT_9117__',()=>safeJson(data.filter(r=>r.kind==='survey10').map(r=>r.data)));
  const raw=Object.fromEntries(Object.entries(bank).map(([s,rows])=>[s,rows.map(r=>({tracking_no:r['شماره پیگیری'],...Object.fromEntries(Object.entries(fieldNames[s]).map(([a,b])=>[a,r[b]??'']))}))]));
  const meta={meta:{report_month:'همه دوره‌ها',cases_count:0,complaints_count:0,followups_count:0,actions_count:0,roots_count:0,staff_count:0,final_desc_missing_count:0,root_responsible_missing_count:0},summary:{rootTopics:[],rootCauses:[],complaintSubjects:[],finalStatuses:[],staffRanking:[]},cases:[],complaints:[],followups:[],actions:[],roots:[],staff:[]};
  return templates.v4.replace('__ASMAN_REPORT_META__',()=>safeJson(meta)).replace('__ASMAN_REPORT_V4_RAW__',()=>safeJson(raw));
 }
 async function handle({req,res,url,user,json,body,allow,audit,branches=[]}){
  const p=url.pathname;
  if(!(p==='/modules/reports'||p.startsWith('/modules/reports/')||p.startsWith('/api/reports/')))return false;
  const j=(v,c=200)=>{json(res,v,c);return true;},getReq=req.method==='GET';
  if(!user||!roles.has(user.role))return j({error:'دسترسی مرکز گزارش‌ها مجاز نیست.'},403);
  const scope=branches.map(b=>({id:String(b.id),name:b.name}));
  const branch=String(url.searchParams.get('branch')??'');
  const permitted=()=>!!branch&&scope.some(x=>x.id===branch)&&allow(user,branch);
  try{
   if(getReq&&p==='/modules/reports'){send(res,fs.readFileSync(path.join(ui,'index.html'),'utf8'));return true;}
   if(getReq&&p==='/api/reports/theme.css'){send(res,fs.readFileSync(path.join(ui,'theme.css'),'utf8'),200,'text/css; charset=utf-8');return true;}
   if(getReq&&p==='/api/reports/center.js'){send(res,fs.readFileSync(path.join(ui,'center.js'),'utf8'),200,'text/javascript; charset=utf-8');return true;}
   if(getReq&&p==='/api/reports/config')return j({branches:scope,summary:summary(user),canImport:['senior','manager','customer_care'].includes(user.role)});
   if(p.startsWith('/modules/reports/view/')&&getReq){
    const name=p.split('/').pop();
    if(!Object.hasOwn(files,name))return j({error:'گزارش یافت نشد.'},404);
    if(!permitted())return j({error:'شعبه مجاز نیست.'},403);
    audit(user,'reports.view',{branch,view:name});
    const page=view(name,branch,url.searchParams).replace(/(<\/body>\s*<\/html>\s*)$/i,'<script src="/api/reports/view-events.js"></script>$1');
    send(res,page);return true;
   }
   if(getReq&&p==='/api/reports/summary')return j(summary(user));
   if(getReq&&p==='/api/reports/view-events.js'){send(res,fs.readFileSync(path.join(ui,'view-events.js'),'utf8'),200,'text/javascript; charset=utf-8');return true;}
   if(req.method==='POST'&&p==='/api/reports/activity'&&permitted()){
    const raw=await body(req,400);let event;try{event=JSON.parse(raw.toString());}catch{throw fail('درخواست نامعتبر است.');}
    if(!['export','print'].includes(event?.type)||!Object.hasOwn(files,event?.view))throw fail('عملیات گزارش نامعتبر است.');
    audit(user,'reports.'+event.type,{branch,view:event.view});
    return j({ok:true});
   }
   if(!['senior','manager','customer_care'].includes(user.role)||!permitted())return j({error:'عملیات یا شعبه مجاز نیست.'},403);
   if(!getReq&&req.method==='POST'&&p==='/api/reports/preview'){
    const now=Date.now(); for(const [k,v] of store)if(v.expires<now)store.delete(k);
    if(store.size>=8)throw fail('پیش‌نمایش‌های باز بیش از حد است؛ چند دقیقه دیگر دوباره تلاش کنید.',429);
    if(!/^application\/octet-stream(?:;|$)/i.test(req.headers['content-type']||''))throw fail('نوع ورودی باید فایل اکسل باشد.',415);
    const bytes=await body(req,25e6),parsed=parseWorkbook(bytes),plan=planning(branch,parsed.records);
    if(plan.conflicts.length>750)throw fail('بیش از ۷۵۰ تطبیق مبهم است. فایل را به بازه‌های کوچک‌تر تقسیم کنید.');
    const token=randomUUID();
    store.set(token,{branch,user:user.id,rev:current.get().rev,expires:now+300000,plan});
    const {ops,same,orphan,conflicts}=plan;
    return j({token,found:parsed.found,added:ops.filter(x=>!x.previous).length,updated:ops.filter(x=>x.previous).length,same,orphan,conflicts:conflicts.map((x,i)=>({i,kind:showKind[x.kind],tracking:x.caseId,row:x.row,imported:brief(x.data),choices:x.choices.map(ch=>({id:ch.id,summary:brief(ch.data)}))}))});
   }
   if(req.method==='POST'&&p==='/api/reports/commit'){
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw fail('درخواست نامعتبر است.',415);
    let reqData;try{reqData=JSON.parse((await body(req,125000)).toString());}catch{throw fail('درخواست نامعتبر است.');}
    const pending=store.get(reqData?.token);
    if(!pending||pending.branch!==branch||pending.user!==user.id||pending.expires<Date.now()||pending.rev!==current.get().rev)throw fail('پیش‌نمایش منقضی یا داده‌ها تغییر کرده‌اند؛ فایل را دوباره بررسی کنید.',409);
    const {plan}=pending,ops=[...plan.ops],used=new Set(ops.map(r=>r.kind+'|'+r.id));let skipped=0;
    for(const [i,x] of plan.conflicts.entries()){
     const choice=reqData.choices?.[i];
     if(choice==='skip'){skipped++;continue;}
     if(choice==='add'){ops.push({...x,id:'r-'+hash(x.kind+'\x1f'+stable(x.data)).slice(0,32)});continue;}
     const prior=x.choices.find(y=>y.id===choice);
     if(!prior)throw fail('برای هر ردیف مبهم یک تصمیم ثبت کنید.');
     if(used.has(x.kind+'|'+prior.id))throw fail('یک رکورد موجود برای بیش از یک جایگزینی انتخاب شده است.');
     used.add(x.kind+'|'+prior.id);ops.push({...x,id:prior.id,previous:prior.data,data:{...prior.data,...x.data}});
    }
    const rev=pending.rev+1;
    const counts={branch,added:0,updated:0,unchanged:plan.same,skipped,orphan:plan.orphan};
    db.exec('BEGIN IMMEDIATE');
    try{
     if(ops.length)bump.run(rev);
     for(const r of ops){
      if(r.previous){history.run(branch,r.kind,r.id,stable(r.previous),rev);counts.updated++;}
      else counts.added++;
      change.run(branch,r.kind,r.id,r.caseId,r.anchor,stable(r.data),rev);
     }
     db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
    store.delete(reqData.token);
    audit(user,'reports.import',counts);
    return j(counts);
   }
   return j({error:'مسیر گزارش یافت نشد.'},404);
  }catch(e){if(!e.reportInput&&!e.status)console.error('reports:',e.message);return j({error:e.reportInput?e.message:'پردازش داده گزارش ناموفق بود.'},e.status??500);}
 }
 return {handle,summary,close:()=>db.close()};
}
module.exports={createReports,parseWorkbook};
