'use strict';
const fs = require('node:fs');
const {permit} = require('./menu-rights.cjs');
const path = require('node:path');
const {randomUUID, createHash} = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');

const ACCESS = new Set(['senior','manager','supervisor','warehouse','warehouse_assistant','accountant']);
const POST = new Set(['senior','manager','warehouse']);
const DRAFT = new Set([...POST,'warehouse_assistant','supervisor']);
const MONEY = new Set(['senior','manager','accountant']);
const ADMIN = new Set(['senior','manager']);
const COUNT_REVIEW = new Set(['senior','manager']);
const FORM_TYPE = {purchase:'رسید خرید',issue:'حواله مصرف تعمیرگاه',return_in:'برگشت از مصرف',return_out:'مرجوعی به تأمین‌کننده',transfer:'انتقال',opening:'موجودی افتتاحیه',count:'اصلاح انبارگردانی',bom_issue:'خروج ترکیبی (BOM)',loan_in:'امانی دریافتی',loan_out:'امانی ارسالی',loan_in_back:'عودت امانی دریافتی',loan_out_back:'عودت امانی ارسالی',reversal:'برگشت سند'};
const loans=new Set(['loan_in','loan_out','loan_in_back','loan_out_back']);
const postedSign={loan_in:'loan_in_back',loan_out:'loan_out_back'};
const namedKinds=['purchase','issue','return_in','return_out','transfer','count','bom_issue','loan_in','loan_out','loan_in_back','loan_out_back'];
const DIGITS = '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩';
const ascii = s => String(s ?? '').normalize('NFKC').replace(/[۰-۹٠-٩]/g,d=>DIGITS.indexOf(d)%10);
const norm = v => ascii(v).replace(/[‐‑‒–—−_]/g,'-').replace(/\s+/g,'').toUpperCase();
const keyword = v => ascii(v).trim().toLowerCase().replace(/ك/g,'ک').replace(/ي/g,'ی').replace(/\s+/g,' ');
const bad = (message,status=400) => Object.assign(new Error(message), {status});
const required = (v, max=200) => {const t=String(v??'').trim();if(!t||t.length>max||/[\u0000-\u001f]/.test(t))throw bad('فیلد الزامی خالی است یا طول مجاز ندارد.');return t};
const memo = (v,mandatory=false) => {const t=String(v??'').trim();if((mandatory&&!t)||t.length>400||/[\u0000-\u0008\u000B-\u001F]/.test(t))throw bad('توضیح یا دلیل معتبر نیست یا بیش از ۴۰۰ نویسه است.');return t};
const opt = (v,max=200) => String(v ?? '').trim() ? required(v,max) : '';
// Legacy addresses and each new entry exclude line breaks, so a single address needs no migration.
function profileLocation(input,previous){
  if(!Object.hasOwn(input,'locations')){
    if(!Object.hasOwn(input,'location')||input.location===previous.replaceAll('\n','، '))return previous;
    return opt(input.location,70);
  }
  if(!Array.isArray(input.locations))throw bad('فهرست نشانی‌های انبار معتبر نیست.');
  const entries=new Map();
  for(const raw of input.locations){
    if(typeof raw!=='string')throw bad('نشانی انبار باید متن باشد.');
    const address=opt(raw.trim().replace(/ +/g,' '),70),key=keyword(address);
    if(key&&!entries.has(key))entries.set(key,address);
  }
  return [...entries.values()].join('\n');
}
const role = (user)=>user?.role;
const deny = ()=>{throw bad('دسترسی لازم به این عملیات یا انبار را ندارید.',403)};
const day = v => {
  const x = ascii(v);
  if(!/^20\d\d-\d\d-\d\d$/.test(x))throw bad('تاریخ معتبر انتخاب کنید.');
  const d=new Date(x+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==x)throw bad('تاریخ معتبر انتخاب کنید.');return x;
};
const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const DAY = 864e5;
const previous = (date, offset)=>new Date(Date.parse(date+'T00:00:00Z')+offset*DAY).toISOString().slice(0,10);
function number(v, name, scale, negative=false) {
  const s=ascii(v).trim().replace(/[٬,]/g,'').replace(/٫/g,'.');
  const rx=scale===1000?/^-?\d+(?:\.\d{1,3})?$/:/^-?\d+$/;
  const n=Number(s);
  if(!rx.test(s)||(!negative&&n<0)||n>1e10||n< -1e10)throw bad(name+' معتبر نیست.');
  return Math.round(n*scale);
}
function total(v){if(!Number.isSafeInteger(v)||v<0)throw bad('ارزش ریالی خارج از محدودهٔ قابل ثبت است.');return v}
function roundValue(a,b,by){const d=BigInt(by);return total(Number((BigInt(a)*BigInt(b)+d/2n)/d))}
function localeCode(v){if(!['string','number'].includes(typeof v))throw bad('کد فنی معتبر نیست.');const c=norm(v);if(!c||c.length>100||!/^[A-Z0-9./-]+$/.test(c))throw bad('کد فنی را با حروف لاتین، عدد و نشانه‌های مجاز وارد کنید.');return c}
function parseCatalog(source){
  const readArray = key=>{
    const re=new RegExp('const '+key+'\\s*=\\s*(\\[[^\\n]+?\\]);(?:\\r?\\n|$)');
    try{return JSON.parse(source.match(re)?.[1]||'[]')}catch{return []}
  };
  const names=readArray('CAR_PERSIAN');
  const all=[...readArray('PARTS'),...readArray('DERIVED_BASE_PARTS'),...readArray('ASIA_STOCK_ONLY_ROWS')];
  return all.map(x=>({code:norm(x[0]),alternate:norm(x[1]),name:String(x[2]||''),models:Array.isArray(x[3])?x[3].map(i=>names[i]).filter(Boolean):[],aliases:Array.isArray(x[4])?x[4].map(norm):[]})).filter(x=>x.code&&x.name);
}
const catalogueCache = new WeakMap();
const STATIC = new Map([
 ['','index.html'],['/','index.html'],['/style.css','style.css'],['/app.js','app.js'],['/xlsx.full.min.js','xlsx.full.min.js'],['/barcode.min.js','barcode.min.js'],
]);
function createStock({Database=DatabaseSync,dir,readParts=()=>''}){
  fs.mkdirSync(dir,{recursive:true});
  const db=new Database(path.join(dir,'stock.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2500;
  CREATE TABLE IF NOT EXISTS stock_items(code TEXT PRIMARY KEY,name TEXT NOT NULL,unit TEXT NOT NULL,minimum INTEGER NOT NULL,category TEXT NOT NULL,models TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS stock_warehouses(id TEXT PRIMARY KEY,branch TEXT NOT NULL,name TEXT NOT NULL,UNIQUE(branch,name));
  CREATE TABLE IF NOT EXISTS stock_docs(id TEXT PRIMARY KEY,seq INTEGER NOT NULL UNIQUE,kind TEXT NOT NULL,date TEXT NOT NULL,source TEXT NOT NULL REFERENCES stock_warehouses(id),dest TEXT REFERENCES stock_warehouses(id),ref TEXT NOT NULL,note TEXT NOT NULL,status TEXT NOT NULL,actor TEXT NOT NULL,actor_name TEXT NOT NULL,created TEXT NOT NULL,target TEXT REFERENCES stock_docs(id), reviewed TEXT, reviewed_by TEXT);
  CREATE UNIQUE INDEX IF NOT EXISTS stock_one_reversal ON stock_docs(target) WHERE kind='reversal';
  CREATE TABLE IF NOT EXISTS stock_lines(doc TEXT NOT NULL REFERENCES stock_docs(id),code TEXT NOT NULL REFERENCES stock_items(code),qty INTEGER NOT NULL,cost INTEGER,counted INTEGER,PRIMARY KEY(doc,code));
  CREATE TABLE IF NOT EXISTS stock_submissions(actor TEXT NOT NULL,request_id TEXT NOT NULL,digest TEXT NOT NULL,doc TEXT NOT NULL REFERENCES stock_docs(id),PRIMARY KEY(actor,request_id));
  CREATE TABLE IF NOT EXISTS stock_line_details(doc TEXT NOT NULL,code TEXT NOT NULL,serial TEXT NOT NULL,note TEXT NOT NULL,PRIMARY KEY(doc,code),FOREIGN KEY(doc,code) REFERENCES stock_lines(doc,code));
  CREATE TABLE IF NOT EXISTS stock_ledger(w TEXT NOT NULL REFERENCES stock_warehouses(id),code TEXT NOT NULL REFERENCES stock_items(code),doc TEXT NOT NULL REFERENCES stock_docs(id),qty INTEGER NOT NULL,value_delta INTEGER,balance INTEGER NOT NULL,value_balance INTEGER, PRIMARY KEY(w,code,doc));
  CREATE INDEX IF NOT EXISTS stock_by_item ON stock_ledger(w,code);
  CREATE TABLE IF NOT EXISTS stock_balances(w TEXT NOT NULL REFERENCES stock_warehouses(id),code TEXT NOT NULL REFERENCES stock_items(code),qty INTEGER NOT NULL,value INTEGER,PRIMARY KEY(w,code));
  CREATE TABLE IF NOT EXISTS stock_limits(w TEXT NOT NULL REFERENCES stock_warehouses(id),code TEXT NOT NULL REFERENCES stock_items(code),minimum INTEGER NOT NULL,PRIMARY KEY(w,code));
  CREATE TABLE IF NOT EXISTS stock_contacts(id TEXT PRIMARY KEY, branch TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, tag TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, UNIQUE(branch,name,kind));
  CREATE TABLE IF NOT EXISTS stock_doc_contacts(doc TEXT PRIMARY KEY REFERENCES stock_docs(id), contact TEXT REFERENCES stock_contacts(id), contact_name TEXT NOT NULL, receiver TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS stock_contact_docs ON stock_doc_contacts(contact);
  CREATE TABLE IF NOT EXISTS stock_profile(w TEXT NOT NULL REFERENCES stock_warehouses(id),code TEXT NOT NULL REFERENCES stock_items(code),logistics TEXT NOT NULL,location TEXT NOT NULL,tag TEXT NOT NULL,expires TEXT NOT NULL,PRIMARY KEY(w,code));
  CREATE TABLE IF NOT EXISTS stock_vocab(branch TEXT NOT NULL,kind TEXT NOT NULL,label TEXT NOT NULL,PRIMARY KEY(branch,kind,label));
  CREATE TABLE IF NOT EXISTS stock_recipes(id TEXT PRIMARY KEY,branch TEXT NOT NULL,code TEXT NOT NULL,name TEXT NOT NULL,lines TEXT NOT NULL,UNIQUE(branch,code));
  CREATE TABLE IF NOT EXISTS stock_doc_types(id TEXT PRIMARY KEY,branch TEXT NOT NULL,name TEXT NOT NULL,kind TEXT NOT NULL,prefix TEXT NOT NULL,UNIQUE(branch,name));
  CREATE TABLE IF NOT EXISTS stock_extensions(doc TEXT PRIMARY KEY REFERENCES stock_docs(id),borrow_doc TEXT REFERENCES stock_docs(id),display_type TEXT NOT NULL, recipe TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS stock_loan_by_doc ON stock_extensions(borrow_doc);
  CREATE TABLE IF NOT EXISTS stock_prefs(branch TEXT PRIMARY KEY, expiry_days INTEGER NOT NULL, lead_days INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS stock_imports(w TEXT NOT NULL REFERENCES stock_warehouses(id),digest TEXT NOT NULL,doc TEXT NOT NULL REFERENCES stock_docs(id),PRIMARY KEY(w,digest));`);
  const query=(q,...p)=>db.prepare(q).all(...p);
  const get=(q,...p)=>db.prepare(q).get(...p);
  const run=(q,...p)=>db.prepare(q).run(...p);
  function tx(action){
    db.exec('BEGIN IMMEDIATE');
    try{const r=action();db.exec('COMMIT');return r}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  function warehouse(id,ctx){
    if(typeof id!=='string')throw bad('انبار مشخص نیست.');
    const w=get('SELECT * FROM stock_warehouses WHERE id=?',id);
    if(!w)throw bad('انبار یافت نشد.',404);
    if(!ctx.allow(ctx.user,w.branch))deny();
    return w;
  }
  function warehouses(user,allow){
    return query('SELECT * FROM stock_warehouses ORDER BY branch,name').filter(x=>allow(user,x.branch));
  }
  function item(code){
    const c=localeCode(code);
    const i=get('SELECT * FROM stock_items WHERE code=?',c);if(!i)throw bad('کالا در فهرست انبار تعریف نشده است.',404);return i;
  }
  function displayItem(x){
    const locations=x.location?x.location.split('\n'):[];
    return {...x,minimum:x.minimum/1000,models:JSON.parse(x.models),locations,location:locations.join('، ')};
  }
  const quantity=(w,code)=>get('SELECT qty,value FROM stock_balances WHERE w=? AND code=?',w,code)||{qty:0,value:0};
  function nextDoc(ctx,x,status='draft'){
    const id=randomUUID(),seq=get('SELECT coalesce(max(seq),0)+1 n FROM stock_docs').n;
    run('INSERT INTO stock_docs(id,seq,kind,date,source,dest,ref,note,status,actor,actor_name,created,target) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id,seq,x.kind,x.date,x.source,x.dest??null,x.ref||'',x.note||'',status,String(ctx.user.id),String(ctx.user.name),new Date().toISOString(),x.target??null);
    if(x.loan||x.displayType||x.recipe)run('INSERT INTO stock_extensions VALUES(?,?,?,?)',id,x.loan??null,x.displayType??'',x.recipe??'');
    if(x.contact||x.receiver)run('INSERT INTO stock_doc_contacts VALUES(?,?,?,?)',id,x.contact?.id??null,x.contact?.name??'',x.receiver??'');
    for(const l of x.lines){
      run('INSERT INTO stock_lines(doc,code,qty,cost,counted) VALUES(?,?,?,?,?)',id,l.code,l.qty,l.cost??null,l.counted??null);
      if(l.serial||l.note)run('INSERT INTO stock_line_details VALUES(?,?,?,?)',id,l.code,l.serial||'',l.note||'');
    }
    return get('SELECT * FROM stock_docs WHERE id=?',id);
  }
  function activeLines(id){return query('SELECT l.*,x.serial,x.note FROM stock_lines l LEFT JOIN stock_line_details x USING(doc,code) WHERE l.doc=? ORDER BY l.code',id)}
  function leg(doc,w,code,n,inputValue,reason){
    const b=quantity(w,code), q=b.qty+n;
    if(q<0)throw bad(`موجودی کالای ${code} در انبار مبدأ کافی نیست.`,409);
    if(!Number.isSafeInteger(q))throw bad('مقدار موجودی خارج از محدوده است.');
    const last=get('SELECT max(d.date) AS recent FROM stock_ledger l JOIN stock_docs d ON d.id=l.doc WHERE l.w=? AND l.code=?',w,code)?.recent;
    if(last&&doc.date<last)throw bad('تاریخ سند نمی‌تواند قبل از آخرین گردش همان کالا در انبار باشد.',409);
    let delta, v;
    if(n===0){delta=0;v=b.value}
    else if(n>0){delta=inputValue;v=b.value===null||delta===null?null:total(b.value+delta)}
    else if(b.value===null){delta=null;v=q===0?0:null}
    else{
      const used=-n===b.qty?b.value:Math.min(b.value,roundValue(b.value,-n,b.qty));
      delta=-used;v=b.value-used;
    }
    run('INSERT INTO stock_ledger(w,code,doc,qty,value_delta,balance,value_balance) VALUES (?,?,?,?,?,?,?)',w,code,doc.id,n,delta,q,v);
    run('INSERT INTO stock_balances(w,code,qty,value) VALUES(?,?,?,?) ON CONFLICT(w,code) DO UPDATE SET qty=excluded.qty,value=excluded.value',w,code,q,v);
    return delta;
  }
  function formatDoc(d,money){const contact=get('SELECT contact,contact_name,receiver FROM stock_doc_contacts WHERE doc=?',d.id),extra=get('SELECT display_type,recipe,borrow_doc FROM stock_extensions WHERE doc=?',d.id);return {...d,display_type:extra?.display_type||'',recipe:extra?.recipe||'',borrow_doc:extra?.borrow_doc??null,contact:contact?.contact??null,contact_name:contact?.contact_name??'',receiver:contact?.receiver??'',lines:activeLines(d.id).map(l=>({code:l.code,qty:l.qty/1000,serial:l.serial||'',note:l.note||'',...(money?{cost:l.cost}:{}),counted:l.counted===null?null:l.counted/1000}))}}
  function auditWith(ctx,event,w,details={}){
    ctx.audit(ctx.user,event,{module:'stock',branch:w.branch,warehouse:w.id,...details});
  }
  function ensureDoc(id,ctx){
    const d=get('SELECT * FROM stock_docs WHERE id=?',id);if(!d)throw bad('سند پیدا نشد.',404);
    const src=warehouse(d.source,ctx);
    if(d.dest)warehouse(d.dest,ctx);
    if(d.status==='draft'&&!ADMIN.has(role(ctx.user))&&ctx.user.id!==d.actor&&role(ctx.user)!=='warehouse')deny();
    return [d,src];
  }
  function loanReturns(id,code){
    return get(`SELECT coalesce(sum(l.qty),0) AS returned FROM stock_extensions x JOIN stock_docs d ON d.id=x.doc JOIN stock_lines l ON l.doc=d.id
      WHERE x.borrow_doc=? AND l.code=? AND d.status='posted'`,id,code).returned;
  }
  function loanOpen(w){
    const orig=query(`SELECT d.*,c.contact_name FROM stock_docs d JOIN stock_doc_contacts c ON c.doc=d.id
       WHERE d.source=? AND d.kind IN ('loan_in','loan_out') AND d.status='posted' ORDER BY d.date,d.seq`,w.id);
    return orig.map(d=>{
      const lines=activeLines(d.id).map(l=>({code:l.code,original:l.qty/1000,remain:(l.qty-loanReturns(d.id,l.code))/1000})).filter(l=>l.remain>0);
      return {id:d.id,seq:d.seq,date:d.date,kind:d.kind,contact_name:d.contact_name,lines};
    }).filter(d=>d.lines.length);
  }
  function recipesFor(w){return query('SELECT * FROM stock_recipes WHERE branch=? ORDER BY name',w.branch).map(x=>({...x,lines:JSON.parse(x.lines)}))}
  function docTypesFor(w){return query('SELECT * FROM stock_doc_types WHERE branch=? ORDER BY name',w.branch)}
  function post(ctx,d,w){
    if(d.status!=='draft')throw bad('سند دیگر در وضعیت پیش‌نویس نیست.',409);
    if(d.kind==='count'&&!COUNT_REVIEW.has(role(ctx.user)))deny();
    if(d.kind!=='count'&&!POST.has(role(ctx.user)))deny();
    if(d.date>today())throw bad('سند قطعی با تاریخ آینده مجاز نیست.');
    const lines=activeLines(d.id);
    for(const l of lines){
      let v=null;
      if(l.cost!==null&&d.kind!=='count')v=roundValue(l.qty,l.cost,1000);
      switch(d.kind){
        case 'purchase': case 'return_in': case 'opening':
          if(d.kind==='opening'&&get('SELECT 1 FROM stock_ledger WHERE w=? AND code=? LIMIT 1',w.id,l.code))throw bad('موجودی افتتاحیه فقط قبل از اولین گردش کالا مجاز است.',409);
          leg(d,w.id,l.code,l.qty,v,d.kind);break;
        case 'loan_in': break; // Third-party property is kept out of owned inventory and valuation.
        case 'loan_out': leg(d,w.id,l.code,-l.qty,null,d.kind);break;
        case 'loan_in_back': case 'loan_out_back':{
          const id=get('SELECT borrow_doc FROM stock_extensions WHERE doc=?',d.id)?.borrow_doc;
          const orig=id?get("SELECT * FROM stock_docs WHERE id=? AND source=? AND status='posted'",id,w.id):null;
          const base=orig&&postedSign[orig.kind]===d.kind?get('SELECT qty FROM stock_lines WHERE doc=? AND code=?',id,l.code):null;
          const before=base?loanReturns(id,l.code):0;
          if(!base||d.date<orig.date||before+l.qty>base.qty)throw bad('تعداد عودت از ماندهٔ امانی بیشتر است یا سند مرجع معتبر نیست.',409);
          if(d.kind==='loan_out_back'){
            const value=get('SELECT value_delta FROM stock_ledger WHERE doc=? AND w=? AND code=?',id,w.id,l.code)?.value_delta;
            const prev=value==null?null:roundValue(-value,before,base.qty), next=value==null?null:roundValue(-value,before+l.qty,base.qty);
            leg(d,w.id,l.code,l.qty,prev===null?null:next-prev,d.kind);
          }
          break;
        }
        case 'issue': case 'bom_issue': case 'return_out':
          leg(d,w.id,l.code,-l.qty,null,d.kind);break;
        case 'transfer':{
          const sourceValue=leg(d,w.id,l.code,-l.qty,null,d.kind);
          leg(d,d.dest,l.code,l.qty,sourceValue===null?null:-sourceValue,d.kind);break;
        }
        case 'count':{
          const present=quantity(w.id,l.code).qty;
          if(present!==l.qty)throw bad('موجودی پس از ثبت شمارش تغییر کرده؛ شمارش جدید ثبت کنید.',409);
          const n=l.counted-present;
          const val=n>0&&l.cost!==null?roundValue(n,l.cost,1000):null;
          leg(d,w.id,l.code,n,val,d.kind);break;
        }
        case 'reversal': {
          const prior=query('SELECT * FROM stock_ledger WHERE doc=? AND code=? ORDER BY qty DESC',d.target,l.code);
          if(!prior.length)throw bad('گردش سند اصلی یافت نشد.',409);
          if(d.dest){
            const latest=leg(d,d.dest,l.code,-l.qty,null,d.kind);
            leg(d,d.source,l.code,l.qty,latest===null?null:-latest,d.kind);
          }else for(const old of prior){
            if(old.qty===0)continue;
            leg(d,old.w,l.code,-old.qty,old.value_delta===null?null:Math.abs(old.value_delta),d.kind);
          }
          break;
        }
        default:throw bad('نوع سند ناشناخته است.');
      }
    }
    run("UPDATE stock_docs SET status='posted',reviewed=?,reviewed_by=? WHERE id=?",new Date().toISOString(),String(ctx.user.id),d.id);
    auditWith(ctx,'stock.document.post',w,{document:d.id,type:d.kind,number:d.seq,lines:lines.length,destination:d.dest||undefined});
    return get('SELECT * FROM stock_docs WHERE id=?',d.id);
  }
  function cleanLines(raw,ctx,w,kind){
    if(!Array.isArray(raw)||!raw.length||raw.length>1500)throw bad('سند باید بین ۱ تا ۱۵۰۰ ردیف داشته باشد.');
    const used=new Set();
    return raw.map(l=>{
      if(!l||typeof l!=='object')throw bad('ردیف نامعتبر است.');
      const code=item(l.code).code, cost=l.cost===null||l.cost===undefined||l.cost===''?null:number(l.cost,'بهای واحد',1);
      if(used.has(code))throw bad('کد فنی تکراری در سند: '+code);used.add(code);
      const details={serial:opt(l.serial,100),note:memo(l.note)};
      if(kind==='count')return {code,...details,qty:quantity(w.id,code).qty,counted:number(l.qty,'تعداد شمارش‌شده',1000),cost};
      if(!['purchase','return_in','opening'].includes(kind)&&cost!==null)throw bad('بهای گردش خروجی و انتقال با میانگین موجودی محاسبه می‌شود.');
      const qty=number(l.qty,'تعداد',1000);
      if(qty<=0)throw bad('تعداد کالا باید بیشتر از صفر باشد.');
      return {code,qty,cost,...details};
    });
  }
  function knownProducts(){
    if(!catalogueCache.has(readParts))catalogueCache.set(readParts,parseCatalog(String(readParts())));
    return catalogueCache.get(readParts);
  }
  function suggest(q){
    const input=keyword(q),code=norm(input);if(input.length<2)return [];
    const exact=[],prefix=[],general=[],used=new Set();
    for(const x of knownProducts()){
      if(used.has(x.code))continue;
      if(x.code===code || x.alternate===code || x.aliases.includes(code)){exact.push(x);used.add(x.code)}
      else if(prefix.length<20&&(x.code.startsWith(code)||x.alternate.startsWith(code)||x.aliases.some(a=>a.startsWith(code)))) {prefix.push(x);used.add(x.code)}
      else if(general.length<20&&keyword(x.name).includes(input)){general.push(x);used.add(x.code)}
    }
    return [...exact,...prefix,...general].slice(0,20);
  }
  function effectiveBranches(ctx){
    const input=ctx.branches??[];
    const rows=Array.isArray(input)?input:[];
    return rows.map(i=>typeof i==='string'?{id:i,name:i}:{id:String(i.id),name:i.name??i.label??String(i.id)}).filter(x=>ctx.allow(ctx.user,x.id));
  }
  function openRows(data,w){
    if(!Array.isArray(data.rows)||!data.rows.length||data.rows.length>1500)throw bad('فایل باید بین ۱ تا ۱۵۰۰ ردیف داشته باشد.');
    const good=[],errors=[],seen=new Set();
    data.rows.forEach((l,i)=>{
      const row=Number.isInteger(l?.row)&&l.row>=2&&l.row<=2000?l.row:i+2;
      try{
        const code=localeCode(l.code);
        if(seen.has(code))throw bad('کد فنی تکراری در همین فایل است.')
        seen.add(code);
        const existing=get('SELECT 1 FROM stock_items WHERE code=?',code);
        const preMovement=!!get('SELECT 1 FROM stock_ledger WHERE w=? AND code=? LIMIT 1',w.id,code);
        const qty=number(l.qty,'تعداد افتتاحیه',1000);
        if(qty<=0)throw bad('تعداد افتتاحیه باید مثبت باشد.');
        const cost=l.cost===''||l.cost===null||l.cost===undefined?null:number(l.cost,'بهای واحد',1);
        const name=existing?null:required(l.name,160), unit=existing?null:opt(l.unit,30)||'عدد';
        good.push({row,code,qty,cost,name,unit,preMovement});
      }catch(e){if(!e.status)throw e;errors.push({row,error:e.message})}
    });
    const dataKey=good.map(r=>[r.code,r.qty,r.cost]).sort((a,b)=>a[0].localeCompare(b[0]));
    const digest=createHash('sha256').update(JSON.stringify(dataKey)).digest('hex');
    const previous=get('SELECT doc FROM stock_imports WHERE w=? AND digest=?',w.id,digest);
    if(!previous)for(const r of good)if(r.preMovement)errors.push({row:r.row,error:'برای این کالا در انبار گردش ثبت شده است.'});
    return {good,errors,digest,duplicate:Boolean(previous),document:previous?.doc??null};
  }
  function checkContact(v){
    const kind=v.kind;
    if(!['supplier','recipient','both'].includes(kind))throw bad('نوع شخص معتبر نیست.');
    return {name:required(v.name,100),kind,tag:opt(v.tag,70),phone:opt(v.phone,50),address:opt(v.address,190)};
  }
  function contactImport(input,w){
    if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>1500)throw bad('فایل اشخاص باید بین ۱ تا ۱۵۰۰ ردیف داشته باشد.');
    const seen=new Set(),rows=[],errors=[];
    const existing=new Set(stockContacts(w).map(c=>keyword(c.name)+'|'+c.kind));
    input.rows.forEach((v,i)=>{
      try{
        const data=checkContact(v),key=keyword(data.name)+'|'+data.kind;
        if(seen.has(key))throw bad('نام و نوع شخص در همین فایل تکراری است.');
        seen.add(key);rows.push({...data,row:i+2,duplicate:existing.has(key)});
      }catch(e){if(!e.status)throw e;errors.push({row:i+2,error:e.message});}
    });
    const newRows=rows.filter(x=>!x.duplicate);
    const digest=createHash('sha256').update(JSON.stringify([w.branch,rows])).digest('hex');
    return {rows,errors,newRows,digest};
  }
  function stockContacts(w){
    return query(`SELECT c.*, (SELECT count(*) FROM stock_doc_contacts dc JOIN stock_docs d ON d.id=dc.doc WHERE dc.contact=c.id AND d.source=? AND d.status='posted') AS documents
      FROM stock_contacts c WHERE c.branch=? ORDER BY c.name`,w.id,w.branch);
  }
  function stockVocab(w){
    return query('SELECT kind,label FROM stock_vocab WHERE branch=? ORDER BY kind,label',w.branch);
  }
  function windowOf(rows,p,defaultSize=rows.length){
    if(!p?.has('limit'))return rows.slice(0,defaultSize);
    const start=Number(p.get('offset')||0),size=Number(p.get('limit'));
    if(!Number.isSafeInteger(start)||start<0||!Number.isInteger(size)||size<1||size>500)throw bad('محدودهٔ فهرست معتبر نیست.');
    return rows.slice(start,start+size);
  }
  function catalogItems(items,p){
    const stock=p.get('stock');
    const rows=items.filter(i=>{
      if(stock==='positive'&&i.current<=0||stock==='zero'&&i.current!==0||stock==='negative'&&i.current>=0)return false;
      const location=(i.locations||[i.location]).join(' ');
      const fields={location,category:i.category,tag:i.tag,q:[i.code,i.logistics,i.name,i.category,i.tag,location,...(i.models||[])].join(' ')};
      return Object.entries(fields).every(([key,value])=>!p.get(key)||keyword(value).includes(keyword(p.get(key))));
    });
    return {items:windowOf(rows,p),total:rows.length};
  }
  function docList(w,ctx,p,limit=500){
    const from=p?.get('from')?day(p.get('from')):'',to=p?.get('to')?day(p.get('to')):'',contact=p?.get('contact')||'',kind=p?.get('kind')||'',status=p?.get('status')||'',q=keyword(p?.get('q'));
    if(from&&to&&from>to)throw bad('ترتیب تاریخ‌ها درست نیست.');
    if(kind&&!Object.hasOwn(FORM_TYPE,kind)||status&&!['draft','posted','cancelled'].includes(status))throw bad('نوع یا وضعیت سند معتبر نیست.');
    const ids=new Set(warehouses(ctx.user,ctx.allow).map(v=>v.id));
    const read=query(`SELECT d.*,c.contact,c.contact_name,c.receiver,x.display_type,
      EXISTS(SELECT 1 FROM stock_docs r WHERE r.target=d.id AND r.kind='reversal' AND r.status='posted') AS reversed
      FROM stock_docs d LEFT JOIN stock_doc_contacts c ON c.doc=d.id LEFT JOIN stock_extensions x ON x.doc=d.id
      WHERE (d.source=? OR d.dest=?) AND (?='' OR d.date>=?) AND (?='' OR d.date<=?) AND (?='' OR d.kind=?) AND (?='' OR d.status=?) AND (?='' OR c.contact=?)
      ORDER BY d.date DESC,d.seq DESC`,w.id,w.id,from,from,to,to,kind,kind,status,status,contact,contact);
    const visible=read.filter(d=>ids.has(d.source)&&(!d.dest||ids.has(d.dest))&&(d.status!=='draft'||d.actor===ctx.user.id||ADMIN.has(role(ctx.user))||role(ctx.user)==='warehouse'));
    const matches=visible.filter(d=>!q||keyword([d.seq,d.ref,d.note,d.contact_name,d.receiver,d.display_type,FORM_TYPE[d.kind]].join(' ')).includes(q));
    return {docs:windowOf(matches,p,limit).map(d=>formatDoc(d,MONEY.has(role(ctx.user)))),total:matches.length,...(p?.get('status')==='posted'?{counts:matches.reduce((c,d)=>(c[d.kind]=(c[d.kind]||0)+1,c),{})}:{})};
  }
  const prefs=w=>get('SELECT expiry_days,lead_days FROM stock_prefs WHERE branch=?',w.branch)||{expiry_days:30,lead_days:14};
  function operationalDashboard(w,ctx){
    const ts=today(),from=previous(ts,-6),money=MONEY.has(role(ctx.user));
    const expiryDays=prefs(w).expiry_days,expiryTo=previous(ts,expiryDays);
    const statsRows=warehouseItems(w.id).filter(i=>i.assigned || i.current>0);
    const flags=statsRows.filter(i=>i.current<=i.minimum&&i.minimum>0);
    const due=statsRows.filter(i=>i.current>0&&i.expires&&i.expires<=expiryTo).sort((a,b)=>a.expires.localeCompare(b.expires));
    const moves=query(`SELECT d.date,count(DISTINCT CASE WHEN l.qty>0 THEN l.doc END) AS entries,count(DISTINCT CASE WHEN l.qty<0 THEN l.doc END) AS issues
      FROM stock_ledger l JOIN stock_docs d ON d.id=l.doc WHERE l.w=? AND d.date>=? AND d.date<=? GROUP BY d.date`,w.id,from,ts);
    const reportByDay=new Map(moves.map(m=>[m.date,m]));
    const days=Array.from({length:7},(_,i)=>{let date=previous(ts,i-6),m=reportByDay.get(date);return {date,in:m?.entries??0,out:m?.issues??0}});
    const recent=docList(w,ctx,null,7).docs;
    const pending=docList(w,ctx,new URLSearchParams({status:'draft'}),0).total;
    const alerts=flags.slice().sort((a,b)=>(b.minimum-b.current)-(a.minimum-a.current));
    const ware=warehouses(ctx.user,ctx.allow).map(x=>{
      const row=get('SELECT count(CASE WHEN qty>0 THEN 1 END) active,sum(CASE WHEN value IS NULL AND qty>0 THEN 1 ELSE 0 END) unknown,sum(coalesce(value,0)) value FROM stock_balances WHERE w=?',x.id);
      return {...x,active:row.active,...(money?{value:row.value??0,unknown:row.unknown??0}:{})};
    });
    const inScope=ware.find(x=>x.id===w.id),loan=loanOpen(w);
    return {days,recent,pending,expiryDays,loanCount:loan.length,loans:loan.slice(0,7),total:statsRows.length,active:inScope?.active??0,low:flags.length,expiring:due.length,alerts,due,top:statsRows.filter(i=>i.current>0).sort((a,b)=>a.unit.localeCompare(b.unit,'fa')||b.current-a.current),ware,
      ...(money?{value:inScope?.value??0,unknown:inScope?.unknown??0}:{})};
  }
  const islamicMonth=new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-latn',{timeZone:'UTC',year:'numeric',month:'2-digit'});
  const monthId=iso=>islamicMonth.format(new Date(iso+'T00:00:00Z'));
  function monthlyRows(from,to,items,ledger,money,duration){
    const periods=[];
    if(duration>745)throw bad('برای گردش ماهانه، بازه را به حداکثر دو سال محدود کنید.');
    for(let i=0;i<duration;i++){
      const iso=previous(from,i),key=monthId(iso),last=periods.at(-1);
      if(last?.key===key)last.end=iso;else periods.push({key,start:iso,end:iso});
    }
    const byItem=new Map();
    for(const l of ledger){if(!byItem.has(l.code))byItem.set(l.code,[]);byItem.get(l.code).push(l);}
    const result=[];
    for(const item of items){
      const lg=byItem.get(item.code);if(!lg)continue;let ptr=0,bal=0,val=0;
      for(const mo of periods){
        while(lg[ptr]?.date<mo.start){bal=lg[ptr].balance;val=lg[ptr++].value_balance;}
        let start=bal,enter=0,out=0,seen=false;
        while(lg[ptr]?.date<=mo.end){const l=lg[ptr++];if(l.qty>=0)enter+=l.qty;else out-=l.qty;bal=l.balance;val=l.value_balance;seen=true;}
        if(seen||start||bal)result.push({month:mo.key,code:item.code,name:item.name,unit:item.unit,opening:start/1000,in:enter/1000,out:out/1000,ending:bal/1000,...money?{value:val}:{}});
        if(result.length>12000)throw bad('نتیجهٔ گزارش ماهانه بیش از ۱۲ هزار سطر است؛ بازه یا فیلتر کالا را محدود کنید.');
      }
    }
    return result.sort((a,b)=>a.month.localeCompare(b.month)||a.code.localeCompare(b.code));
  }
  function getReport(ctx,url,w){
    const p=url.searchParams;
    const to=p.get('to')?day(p.get('to')):today(), from=p.get('from')?day(p.get('from')):previous(to,-29);
    const duration=Math.round((Date.parse(to)-Date.parse(from))/DAY)+1;
    if(duration<=0||duration>3660)throw bad('بازه گزارش صحیح نیست (حداکثر ۳۶۶۰ روز).');
    const lead=p.get('lead')?number(p.get('lead'),'روز تأمین',1):prefs(w).lead_days;if(lead>365)throw bad('روز تأمین باید حداکثر ۳۶۵ باشد.');
    const q=keyword(p.get('q')),filterLocation=keyword(p.get('location')),filterCategory=keyword(p.get('category')),filterTag=keyword(p.get('tag')),filterModel=keyword(p.get('model')), exactly=p.get('item')?localeCode(p.get('item')):null;
    const money=MONEY.has(role(ctx.user));
    const catalog=warehouseItems(w.id);
    const items=catalog.filter(i=>(!exactly||i.code===exactly)&&(!q||keyword(i.name+' '+i.code+' '+i.category+' '+i.logistics+' '+i.location).includes(q))&&(!filterLocation||keyword(i.location).includes(filterLocation))&&(!filterCategory||keyword(i.category)===filterCategory)&&(!filterTag||keyword(i.tag).includes(filterTag))&&(!filterModel||i.models.map(keyword).some(v=>v.includes(filterModel))||keyword(i.category).includes(filterModel)));
    const cumulative=query(`SELECT l.*, d.seq,d.date,d.kind,d.ref,d.note,d.actor_name,d.target,d.source,d.dest,t.kind AS reversed_kind
          FROM stock_ledger l JOIN stock_docs d ON l.doc=d.id LEFT JOIN stock_docs t ON t.id=d.target WHERE l.w=? AND d.date<=? ORDER BY d.date,l.rowid`,w.id,to);
    const allBalances=query('SELECT code, qty,value FROM stock_balances WHERE w=?',w.id);
    const current=new Map(allBalances.map(b=>[b.code,b]));
    const itemIndex=new Set(items.map(i=>i.code)), scopedWarehouses=new Set(warehouses(ctx.user,ctx.allow).map(v=>v.id)),aggregate=new Map(),ledgerRows=[];
    const row=(code)=>{if(!aggregate.has(code))aggregate.set(code,{in:0,out:0,consume:0,opening:0,ending:0,endingValue:0,inValue:0,outValue:0,unknownIn:0,unknownOut:0});return aggregate.get(code)};
    for(const e of cumulative){
      if(!itemIndex.has(e.code))continue;
      const a=row(e.code);
      if(e.date<from){a.opening=e.balance;a.ending=e.balance;a.endingValue=e.value_balance;continue}
      a.ending=e.balance;a.endingValue=e.value_balance;
      if(e.qty>0){a.in+=e.qty;if(e.value_delta===null)a.unknownIn++;else a.inValue+=e.value_delta}
      if(e.qty<0){a.out-=e.qty;if(e.value_delta===null)a.unknownOut++;else a.outValue-=e.value_delta}
      if(['issue','return_in','bom_issue'].includes(e.kind)||(e.kind==='reversal'&&['issue','return_in','bom_issue'].includes(e.reversed_kind)))a.consume-=e.qty;
      if(exactly){
        const full=scopedWarehouses.has(e.source)&&(!e.dest||scopedWarehouses.has(e.dest));
        ledgerRows.push({sequence:e.seq,date:e.date,kind:e.kind,ref:full?e.ref:'',note:full?e.note:'',actor:full?e.actor_name:'',qty:e.qty/1000,balance:e.balance/1000,...(money?{value:e.value_delta,balanceValue:e.value_balance}:{})});
      }
    }
    const rows=items.map(i=>{
      const a=row(i.code), live=current.get(i.code)||{qty:0,value:0};
      const use=Math.max(a.consume/1000,0), rate=use/duration, onHand=live.qty/1000;
      return {...i,opening:a.opening/1000,in:a.in/1000,out:a.out/1000,ending:a.ending/1000,current:live.qty/1000,
        consumed:a.consume/1000,daily:rate,coverage:rate>0?onHand/rate:null,low:onHand<=i.minimum,
        reorder:Math.max(0,Math.ceil((i.minimum+lead*rate-onHand)*1000)/1000),
        ...(money?{endingValue:a.endingValue,currentValue:live.value,inValue:a.inValue,outValue:a.outValue,unknownIn:a.unknownIn,unknownOut:a.unknownOut,
          average:a.ending===0||a.endingValue===null?null:roundValue(a.endingValue,1000,a.ending)}:{})};
    });
    const result={from,to,duration,lead,expiryDays:prefs(w).expiry_days,rows,ledger:ledgerRows,types:FORM_TYPE,money,...p.get('monthly')==='1'?{monthly:monthlyRows(from,to,items,cumulative,money,duration)}:{}};
    if(!p.has('limit'))return result;
    const mode=p.get('mode'), expiry=previous(today(),result.expiryDays);
    let selected=rows;
    if(mode==='low')selected=rows.filter(i=>i.low&&i.minimum>0);
    if(mode==='expiry')selected=rows.filter(i=>i.current>0&&i.expires&&i.expires<=expiry);
    if(mode==='current'||mode==='value')selected=rows.filter(i=>i.current>0);
    if(mode==='group'||mode==='location'){
      const field=mode==='group'?'category':'location';
      selected=[...rows].sort((a,b)=>(a[field]||'').localeCompare(b[field]||'','fa'));
    }
    const monthly=mode==='monthly'&&Array.isArray(result.monthly),records=monthly?result.monthly:selected;
    return {...result,total:records.length,itemCount:selected.length,categories:[...new Set(catalog.map(i=>i.category).filter(Boolean))],
      rows:monthly?[]:windowOf(records,p),...(monthly?{monthly:windowOf(records,p)}:{})};

  }
  function warehouseItems(w){
    return query(`SELECT i.code,i.name,i.unit,coalesce(l.minimum,i.minimum) AS minimum,i.category,i.models,
      coalesce(p.logistics,'') logistics,coalesce(p.location,'') location,coalesce(p.tag,'') tag,coalesce(p.expires,'') expires,
      coalesce(b.qty,0) / 1000.0 AS current,(l.code IS NOT NULL OR p.code IS NOT NULL OR b.code IS NOT NULL) AS assigned
      FROM stock_items i LEFT JOIN stock_limits l ON l.code=i.code AND l.w=? LEFT JOIN stock_profile p ON p.code=i.code AND p.w=?
      LEFT JOIN stock_balances b ON b.code=i.code AND b.w=? ORDER BY i.code`,w,w,w).map(displayItem);
  }
  function summary(user,allowFn=(u,b)=>u.role==='senior'||u.branches?.some(x=>String(typeof x==='object'?x.id:x)===b)){
    if(!ACCESS.has(role(user)))return null;const allowed=warehouses(user,allowFn);
    let active=0,low=0;
    for(const w of allowed){
      const by=query('SELECT b.qty,coalesce(l.minimum,i.minimum) AS minimum FROM stock_balances b JOIN stock_items i ON i.code=b.code LEFT JOIN stock_limits l ON l.w=b.w AND l.code=b.code WHERE b.w=?',w.id);
      active+=by.filter(b=>b.qty>0).length;low+=by.filter(b=>b.minimum>0&&b.qty<=b.minimum).length;
    }
    return {warehouses:allowed.length,active,low};
  }
  async function handle(ctx){
    const {req,res,url,user,json,body,allow}=ctx;
    const p=url.pathname, standard='/modules/stock', api='/api/stock/';
    if(p!==standard&&!p.startsWith(standard+'/')&&!p.startsWith(api))return false;
    const j=(v,s=200)=>{json(res,v,s);return true};
    try{
      if(!ACCESS.has(role(user)))deny();
      if(p===standard||p.startsWith(standard+'/')){
        const asset=STATIC.get(p.slice(standard.length));
        if(!asset||!['GET','HEAD'].includes(req.method))return j({error:'فایل یافت نشد.'},404);
        const message=fs.readFileSync(path.join(__dirname,'stock-ui',asset));
        res.setHeader('content-type',asset.endsWith('.html')?'text/html; charset=utf-8':asset.endsWith('.css')?'text/css; charset=utf-8':'application/javascript; charset=utf-8');
        res.setHeader('Content-Security-Policy',"default-src 'self';script-src 'self';style-src 'self';font-src 'self';img-src 'self' data:;connect-src 'self';object-src 'none';base-uri 'none';frame-ancestors 'self'");
        res.end(req.method==='HEAD'?undefined:message);return true;
      }
      const sub=p.slice(api.length), queryParam=key=>url.searchParams.get(key), isGet=req.method==='GET';
      if(isGet){
        if(sub==='meta') return j({stockWorkspace:true,multiLocation:true,branches:effectiveBranches(ctx),warehouses:warehouses(user,allow),role:user.role,money:MONEY.has(role(user)),post:POST.has(role(user)),draft:DRAFT.has(role(user)),admin:ADMIN.has(role(user)),countReview:COUNT_REVIEW.has(role(user)),summary:summary(user,allow),today:today(),types:FORM_TYPE});
        if(sub==='items'){
          const w=warehouse(queryParam('warehouse'),ctx);return j(catalogItems(warehouseItems(w.id),url.searchParams));
        }
        if(sub==='suggest'){
          if(!DRAFT.has(role(user)))deny();
          return j({items:suggest(queryParam('q')??'')});
        }
        if(sub==='report')return j(getReport(ctx,url,warehouse(queryParam('warehouse'),ctx)));
        if(sub==='documents')return j(docList(warehouse(queryParam('warehouse'),ctx),ctx,url.searchParams));
        if(sub==='dashboard')return j(operationalDashboard(warehouse(queryParam('warehouse'),ctx),ctx));
        if(sub==='contacts')return j({contacts:stockContacts(warehouse(queryParam('warehouse'),ctx))});
        if(sub==='settings')return j(prefs(warehouse(queryParam('warehouse'),ctx)));
        if(sub==='loans')return j({loans:loanOpen(warehouse(queryParam('warehouse'),ctx))});
        if(sub==='recipes')return j({recipes:recipesFor(warehouse(queryParam('warehouse'),ctx))});
        if(sub==='doctypes')return j({types:docTypesFor(warehouse(queryParam('warehouse'),ctx))});
        if(sub==='vocab')return j({entries:stockVocab(warehouse(queryParam('warehouse'),ctx))});
        return j({error:'مسیر پیدا نشد.'},404);
      }
      if(req.method!=='POST')return j({error:'روش ارسال نامعتبر است.'},405);
      let input;
      try{input=JSON.parse((await body(req,2e6)).toString());if(!input||typeof input!=='object'||Array.isArray(input))throw bad('بدنه معتبر نیست.');}
      catch(e){if(e.status)throw e;throw bad('بدنه معتبر نیست.');}
      if(sub==='warehouse'){
        if(!ADMIN.has(role(user)))deny();
        const branch=required(input.branch,100),name=required(input.name,100);
        if(!effectiveBranches(ctx).some(b=>b.id===branch))deny();
        return j(tx(()=>{
          const w={id:randomUUID(),branch,name};
          if(get('SELECT 1 FROM stock_warehouses WHERE branch=? AND name=?',branch,name))throw bad('این انبار در شعبه تعریف شده است.',409);
          run('INSERT INTO stock_warehouses(id,branch,name) VALUES(?,?,?)',w.id,branch,name);
          auditWith(ctx,'stock.warehouse.create',w,{label:name});return {warehouse:w};
        }),201);
      }
      if(sub==='settings'){
        if(!ADMIN.has(role(user)))deny();
        const w=warehouse(input.warehouse,ctx),expiry=number(input.expiry,'روز هشدار انقضا',1),lead=number(input.lead,'روز تأمین',1);
        if(expiry>365||lead>365)throw bad('تعداد روز باید بین صفر تا ۳۶۵ باشد.');
        return j(tx(()=>{
          const previous=prefs(w);
          run('INSERT INTO stock_prefs VALUES(?,?,?) ON CONFLICT(branch) DO UPDATE SET expiry_days=excluded.expiry_days,lead_days=excluded.lead_days',w.branch,expiry,lead);
          auditWith(ctx,'stock.settings.update',w,{expiryDays:expiry,leadDays:lead,beforeExpiryDays:previous.expiry_days,beforeLeadDays:previous.lead_days});return {ok:true};
        }));
      }
      if(sub==='recipe'||sub==='doctype'){
        if(!ADMIN.has(role(user)))deny();
        const w=warehouse(input.warehouse,ctx),name=required(input.name,100);
        const recipe=sub==='recipe';
        const code=recipe?localeCode(input.code):null;
        let lines=null,prefix=null,kind=null;
        if(recipe)lines=cleanLines(input.lines,ctx,w,'bom_issue').map(x=>({code:x.code,qty:x.qty}));
        else{kind=input.kind;prefix=opt(input.prefix,25);if(!namedKinds.includes(kind))throw bad('نوع عملیاتی سند نامعتبر است.');}
        return j(tx(()=>{
          const id=randomUUID();
          if(recipe){
            if(get('SELECT 1 FROM stock_recipes WHERE branch=? AND code=?',w.branch,code))throw bad('این کد ترکیب در شعبه تکراری است.',409);
            run('INSERT INTO stock_recipes VALUES(?,?,?,?,?)',id,w.branch,code,name,JSON.stringify(lines));
          }else{
            if(get('SELECT 1 FROM stock_doc_types WHERE branch=? AND name=?',w.branch,name))throw bad('این عنوان سند در شعبه تکراری است.',409);
            run('INSERT INTO stock_doc_types VALUES(?,?,?,?,?)',id,w.branch,name,kind,prefix);
          }
          auditWith(ctx,recipe?'stock.recipe.create':'stock.doctype.create',w,{id,label:name});return {id};
        }),201);
      }
      if(sub==='contacts-preview'||sub==='contacts-import'){
        if(!DRAFT.has(role(user)))deny();
        const w=warehouse(input.warehouse,ctx);
        if(sub==='contacts-preview'){
          const x=contactImport(input,w);
          return j({rows:x.rows.slice(0,100),errors:x.errors,count:x.rows.length,insert:x.newRows.length,digest:x.digest});
        }
        return j(tx(()=>{
          const x=contactImport(input,w);
          if(x.errors.length||input.digest!==x.digest)throw bad('پیش‌نمایش معتبر نیست یا اطلاعات شعبه تغییر کرده است. فایل را دوباره بررسی کنید.',409);
          for(const data of x.newRows){
            const id=randomUUID();run('INSERT INTO stock_contacts VALUES(?,?,?,?,?,?,?)',id,w.branch,data.name,data.kind,data.tag,data.phone,data.address);
            auditWith(ctx,'stock.contact.create',w,{id,kind:data.kind,source:'excel'});
          }
          if(x.newRows.length)auditWith(ctx,'stock.contacts.import',w,{count:x.newRows.length});
          return {count:x.newRows.length};
        }));
      }
      if(sub==='contact'){
        if(!DRAFT.has(role(user)))deny();
        const w=warehouse(input.warehouse,ctx),name=required(input.name,100),kind=input.kind,tag=opt(input.tag,70),phone=opt(input.phone,50),address=opt(input.address,190);
        if(!['supplier','recipient','both'].includes(kind))throw bad('نوع شخص معتبر نیست.');
        return j(tx(()=>{
          const previous=input.id?get('SELECT * FROM stock_contacts WHERE id=? AND branch=?',input.id,w.branch):null;
          if(input.id&&!previous)throw bad('شخص یافت نشد.',404);
          const id=previous?.id??randomUUID();
          if(get('SELECT 1 FROM stock_contacts WHERE branch=? AND name=? AND kind=? AND id<>?',w.branch,name,kind,id))throw bad('شخص مشابه از قبل در همین شعبه تعریف شده است.',409);
          run('INSERT INTO stock_contacts VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,kind=excluded.kind,tag=excluded.tag,phone=excluded.phone,address=excluded.address',id,w.branch,name,kind,tag,phone,address);
          auditWith(ctx,previous?'stock.contact.update':'stock.contact.create',w,{id,kind});return {id};
        }),input.id?200:201);
      }
      if(sub==='vocab'){
        if(!ADMIN.has(role(user)))deny();
        const w=warehouse(input.warehouse,ctx),kind=input.kind,label=required(input.label,60);
        if(!['category','unit','location','tag'].includes(kind))throw bad('نوع اطلاعات پایه معتبر نیست.');
        return j(tx(()=>{const a=run('INSERT OR IGNORE INTO stock_vocab VALUES(?,?,?)',w.branch,kind,label);if(a.changes)auditWith(ctx,'stock.vocab.create',w,{kind,label});return {ok:true,unchanged:!a.changes}}));
      }
      if(sub==='item'){
        if(!POST.has(role(user)))deny();
        const w=warehouse(input.warehouse,ctx), code=localeCode(input.code);
        return j(tx(()=>{
          const old=get('SELECT * FROM stock_items WHERE code=?',code);
          const name=required(input.name,160);
          const unit=input.unit===undefined&&old?old.unit:opt(input.unit,30)||'عدد';
          const category=input.category===undefined&&old?old.category:opt(input.category,60);
          const minimum=input.minimum===undefined&&old
            ?get('SELECT minimum FROM stock_limits WHERE w=? AND code=?',w.id,code)?.minimum??old.minimum
            :number(input.minimum??0,'حداقل موجودی',1000);
          const models=input.models===undefined&&old?JSON.parse(old.models)
            :[...new Set((Array.isArray(input.models)?input.models:String(input.models??'').split(/[،,]/)).slice(0,115).map(m=>opt(m,80)).filter(Boolean))];
          if(old&&!input.update)throw bad('این کد فنی از قبل تعریف شده است.',409);
          if(old&&(!ADMIN.has(role(user))||old.unit!==unit))throw bad('ویرایش کالا فقط برای مدیر ممکن است و واحد ثبت‌شده تغییر نمی‌کند.',409);
          if(!old)run('INSERT INTO stock_items(code,name,unit,minimum,category,models) VALUES(?,?,?,?,?,?)',code,name,unit,0,category,JSON.stringify(models));
          else if(role(user)==='senior')run('UPDATE stock_items SET name=?,category=?,models=? WHERE code=?',name,category,JSON.stringify(models),code);
          else if(old.name!==name||old.category!==category||old.models!==JSON.stringify(models))deny();
          run('INSERT INTO stock_limits(w,code,minimum) VALUES(?,?,?) ON CONFLICT(w,code) DO UPDATE SET minimum=excluded.minimum',w.id,code,minimum);
          const previous=get('SELECT * FROM stock_profile WHERE w=? AND code=?',w.id,code);
          const location=profileLocation(input,previous?.location??'');
          if(['logistics','location','locations','tag','expires'].some(k=>Object.hasOwn(input,k))){
            const logistics=opt(Object.hasOwn(input,'logistics')?input.logistics:previous?.logistics,100);
            const tag=opt(Object.hasOwn(input,'tag')?input.tag:previous?.tag,70);
            const expiry=Object.hasOwn(input,'expires')?input.expires:previous?.expires;
            const expires=expiry?day(expiry):'';
            run('INSERT INTO stock_profile VALUES(?,?,?,?,?,?) ON CONFLICT(w,code) DO UPDATE SET logistics=excluded.logistics,location=excluded.location,tag=excluded.tag,expires=excluded.expires',w.id,code,logistics,location,tag,expires);
          }
          const openingQty=number(input.openingQty||0,'موجودی اولیه',1000);
          if(openingQty){
            if(!permit(user,'stock','opening'))deny();
            if(old)throw bad('موجودی اولیه فقط هنگام تعریف کالا قابل ثبت است.');
            const cost=input.openingCost?number(input.openingCost,'بهای واحد',1):null;
            if(cost!==null&&!MONEY.has(role(user)))deny();
            const doc=nextDoc(ctx,{kind:'opening',date:today(),source:w.id,lines:[{code,qty:openingQty,cost}]});
            post(ctx,doc,w);
          }
          auditWith(ctx,old?'stock.item.update':'stock.item.create',w,{code,minimum:minimum/1000});return {item:displayItem({...item(code),minimum,location})};
        }),201);
      }
      if(sub==='document'){
        if(!DRAFT.has(role(user)))deny();
        const kind=input.kind,w=warehouse(input.source,ctx),date=day(input.date);
        if(!namedKinds.includes(kind))throw bad('نوع سند نامعتبر است.');
        let dest=null;
        if(kind==='transfer'){dest=warehouse(input.dest,ctx).id;if(dest===w.id)throw bad('انبار مبدأ و مقصد باید متفاوت باشند.');}
        const ref=opt(input.ref,80),note=memo(input.note,kind==='count'),receiver=opt(input.receiver,100);
        let contact=input.contact?get('SELECT id,name FROM stock_contacts WHERE id=? AND branch=?',required(input.contact,60),w.branch):null;
        if(input.contact&&!contact)throw bad('طرف سند باید در همین شعبه تعریف شده باشد.',403);
        const isBack=['loan_in_back','loan_out_back'].includes(kind);
        if(loans.has(kind)&&!isBack&&!contact)throw bad('طرف سند امانی اجباری است.');
        let loan=null,recipe=null;
        if(isBack){
          const oid=required(input.loan,60);
          const origin=get(`SELECT d.*,c.contact,c.contact_name,c.receiver FROM stock_docs d JOIN stock_doc_contacts c ON c.doc=d.id
             WHERE d.id=? AND d.source=? AND d.status='posted'`,oid,w.id);
          if(!origin||postedSign[origin.kind]!==kind||date<origin.date)throw bad('سند امانی اصلی معتبر نیست.',409);
          loan=origin.id;contact={id:origin.contact,name:origin.contact_name};
        }
        if(kind==='bom_issue'){
          recipe=get('SELECT * FROM stock_recipes WHERE id=? AND branch=?',required(input.recipe,60),w.branch);
          if(!recipe)throw bad('محصول ترکیبی در این شعبه تعریف نشده است.',404);
        }
        const custom=input.docType?get('SELECT * FROM stock_doc_types WHERE id=? AND branch=? AND kind=?',required(input.docType,60),w.branch,kind):null;
        if(input.docType&&!custom)throw bad('عنوان سند با گردش انتخاب‌شده یا شعبه هماهنگ نیست.');
        const requestId=opt(input.requestId,80);
        const digest=requestId?createHash('sha256').update(JSON.stringify(input)).digest('hex'):null;
        return j(tx(()=>{
          if(requestId){
            const prior=get('SELECT digest,doc FROM stock_submissions WHERE actor=? AND request_id=?',user.id,requestId);
            if(prior){
              if(prior.digest!==digest)throw bad('این فرم پیش‌تر ثبت شده است. فهرست اسناد را تازه کنید.',409);
              return {document:formatDoc(ensureDoc(prior.doc,ctx)[0],MONEY.has(role(user)))};
            }
          }
          let lines;
          if(recipe){
            const mult=number(input.recipeQty,'تعداد محصول ترکیبی',1000);
            if(!mult)throw bad('تعداد محصول ترکیبی باید بزرگ‌تر از صفر باشد.');
            lines=JSON.parse(recipe.lines).map(l=>{const qty=roundValue(l.qty,mult,1000);if(!qty||qty>1e13)throw bad('تعداد مؤلفه پس از محاسبه معتبر نیست.');return {code:l.code,qty};});
          }else lines=cleanLines(input.lines,ctx,w,kind);
          const displayType=custom?(custom.prefix?custom.prefix+' · ':'')+custom.name:'';
          const d=nextDoc(ctx,{kind,date,source:w.id,dest,ref,note,contact,receiver,loan,displayType,recipe:recipe?recipe.code+' · '+recipe.name:'',lines});
          if(requestId)run('INSERT INTO stock_submissions VALUES(?,?,?,?)',user.id,requestId,digest,d.id);
          if(input.commit===true)return {document:formatDoc(post(ctx,d,w),MONEY.has(role(user)))};
          auditWith(ctx,'stock.document.draft',w,{document:d.id,number:d.seq,type:kind});
          return {document:formatDoc(d,MONEY.has(role(user)))};
        }),201);
      }
      if(['post','cancel','reverse'].includes(sub))return j(tx(()=>{
        const [d,w]=ensureDoc(required(input.id,60),ctx);
        if(sub==='post')return {document:formatDoc(post(ctx,d,w),MONEY.has(role(user)))};
        if(sub==='cancel'){
          if(!DRAFT.has(role(user))||d.status!=='draft')deny();
          const reason=memo(input.reason,true);
          run("UPDATE stock_docs SET status='cancelled',reviewed=?,reviewed_by=? WHERE id=?",new Date().toISOString(),String(user.id),d.id);
          auditWith(ctx,'stock.document.cancel',w,{document:d.id,number:d.seq,reason});return {ok:true};
        }
        if(!ADMIN.has(role(user)))deny();
        if(d.status!=='posted'||d.kind==='reversal'||loans.has(d.kind)||get("SELECT 1 FROM stock_docs WHERE target=? AND kind='reversal'",d.id))throw bad('این سند قابل برگشت نیست یا قبلاً برگشت شده است.',409);
        const rev=nextDoc(ctx,{kind:'reversal',date:day(input.date||today()),source:d.source,dest:d.dest,ref:'سند '+d.seq,note:memo(input.reason,true),target:d.id,lines:activeLines(d.id)});
        const done=post(ctx,rev,w);
        return {document:formatDoc(done,MONEY.has(role(user)))};
      }));
      if(sub==='opening-preview'||sub==='opening-import'){
        if(!POST.has(role(user)))deny();
        const w=warehouse(input.warehouse,ctx),date=day(input.date);
        if(date>today())throw bad('موجودی افتتاحیه با تاریخ آینده مجاز نیست.');
        if(sub==='opening-preview'){
          const x=openRows(input,w);
          return j({rows:x.good.slice(0,100).map(r=>({row:r.row,code:r.code,qty:r.qty/1000,...(MONEY.has(role(user))?{cost:r.cost}:{}),newItem:r.name!==null})),errors:x.errors,count:x.good.length,duplicate:x.duplicate,digest:x.digest});
        }
        return j(tx(()=>{
          const x=openRows(input,w);
          if(x.errors.length)throw bad('ردیف‌های دارای خطا باید در فایل اصلاح شوند.');
          if(x.duplicate)return {duplicate:true,document:x.document};
          if(input.digest!==x.digest)throw bad('ابتدا پیش‌نمایش همین فایل را بررسی کنید.',409);
          for(const r of x.good)if(r.name!==null)run('INSERT INTO stock_items VALUES(?,?,?,?,?,?)',r.code,r.name,r.unit,0,'','[]');
          const d=nextDoc(ctx,{kind:'opening',date,source:w.id,ref:'ورود اکسل',note:memo(input.note),lines:x.good});
          post(ctx,d,w);run('INSERT INTO stock_imports VALUES(?,?,?)',w.id,x.digest,d.id);
          auditWith(ctx,'stock.opening.import',w,{document:d.id,number:d.seq,lines:x.good.length});return {document:d.id,number:d.seq};
        }));
      }
      if(sub==='export'){
        const w=warehouse(input.warehouse,ctx),kind=required(input.kind,30);
        if(!['report','ledger','rate','documents','catalog','label','monthly'].includes(kind))throw bad('نوع خروجی نامعتبر است.');
        const from=day(input.from||today()),to=day(input.to||today());
        const doc=input.document?ensureDoc(required(input.document,60),ctx)[0]:null;
        if(doc&&doc.source!==w.id&&doc.dest!==w.id)deny();
        auditWith(ctx,'stock.report.export',w,{kind,from,to,format:input.format==='print'?'print':'xlsx',document:doc?.id,number:doc?.seq,item:input.item?localeCode(input.item):undefined});
        return j({ok:true});
      }
      return j({error:'مسیر پیدا نشد.'},404);
    }catch(e){
      if(!e.status)throw e;
      return j({error:e.message},e.status);
    }
  }
  return {handle,summary,close:()=>db.close()};
}
module.exports={createStock,parseCatalog};
