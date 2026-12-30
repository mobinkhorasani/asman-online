'use strict';
const root = document.querySelector('#root'), status = document.querySelector('#status');
const stockQuery=new URLSearchParams(location.search),stockEmbedded=window.parent!==window&&stockQuery.get('shell')==='1';
const selectedWarehouses=()=>stockEmbedded&&stockQuery.get('branch')?state.meta.warehouses.filter(w=>w.branch===stockQuery.get('branch')):state.meta.warehouses;
const state={meta:null,items:[],view:'desk',dash:null,contacts:[],vocab:[],loans:[],recipes:[],customTypes:[],docFilters:{},itemFilters:{},reportMode:'monthly',warehouse:'',report:null,docs:[],filters:{},selectedItem:'',opening:null,edit:null};
const labels={desk:'داشبورد',catalog:'کالاها',documents:'اسناد',overview:'مرکز گزارش‌های انبار',ledger:'کاردکس کالا',contacts:'اشخاص',settings:'اطلاعات پایه',opening:'ورود موجودی اولیه',prefs:'تنظیمات',audit:'تاریخچه فعالیت',users:'کاربران و دسترسی'};
const glyph={desk:'◫',catalog:'▦',documents:'▤',overview:'▥',ledger:'▧',contacts:'♙',settings:'⚙',opening:'⇧',prefs:'◈',audit:'◷',users:'♟'};
const stateLabel={posted:'قطعی',draft:'پیش‌نویس',cancelled:'لغوشده'};
const personType={supplier:'تأمین‌کننده',recipient:'تحویل‌گیرنده',both:'هر دو'};
const loanBack=['loan_in_back','loan_out_back'];
const stockKinds=['purchase','issue','return_in','return_out','transfer','count','bom_issue','loan_in','loan_out','loan_in_back','loan_out_back'];
const vocabType={category:'گروه کالا',unit:'واحد',location:'محل نگهداری',tag:'برچسب'};
const reportKinds={monthly:'گردش و مانده ماهانه',all:'گردش و مانده بازه',current:'موجودی کالاها',value:'ارزش موجودی',group:'به تفکیک گروه',location:'به تفکیک محل',low:'نقطه سفارش',expiry:'تاریخ انقضا',rate:'نرخ مصرف'};
const el=(s)=>document.querySelector(s);
const e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const nf=new Intl.NumberFormat('fa-IR',{maximumFractionDigits:3});
const dateFmt=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'});
const number=v=>v===null||v===undefined?'—':nf.format(v);
const pd=v=>v?dateFmt.format(new Date(v.length===10?v+'T00:00:00Z':v)):'—';
const previous=(date)=>new Date(Date.parse(date+'T00:00:00Z')-29*864e5).toISOString().slice(0,10);
const strictPersian=new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-latn',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'});
const displayDate=d=>d?strictPersian.format(new Date(d+'T00:00:00Z')):'';
function toSystemDate(value){
 let t=kText(value).replace(/[\u200e\u200f]/g,'').trim();if(!t)return '';
 if(/^(13|14)\d{6}$/.test(t))t=t.slice(0,4)+'/'+t.slice(4,6)+'/'+t.slice(6);
 if(/^20\d\d-\d\d-\d\d$/.test(t))return t;
 const m=t.match(/^((?:13|14)\d\d)[\/-](\d{1,2})[\/-](\d{1,2})$/);
 const yr=Number(m?.[1]),mo=Number(m?.[2]),da=Number(m?.[3]);
 if(!m||mo<1||mo>12||da<1||da>31)throw Error('تاریخ شمسی را مانند ۱۴۰۵/۰۹/۱۶ وارد کنید.');
 const key=m[1]+'/'+m[2].padStart(2,'0')+'/'+m[3].padStart(2,'0');
 const first=Date.UTC(yr+621,2,18);
 for(let i=0;i<369;i++){const d=new Date(first+i*864e5);if(strictPersian.format(d)===key)return d.toISOString().slice(0,10);}
 throw Error('روز واردشده در تقویم شمسی معتبر نیست.');
}
const dateField=(name,value='',required=false)=>`<input data-fa-date name="${name}" type="text" inputmode="numeric" dir="ltr" autocomplete="off" maxlength="10" placeholder="۱۴۰۵/۰۹/۱۶" value="${e(displayDate(value))}"${required?' required':''}>`;
const type=k=>state.meta.types[k]||k;
const whName=id=>state.meta.warehouses.find(w=>w.id===id)?.name||'—';
const branchName=id=>state.meta.branches.find(b=>b.id===id)?.name||id;
const opt=(v,l,sel)=>`<option value="${e(v)}"${String(v)===String(sel)?' selected':''}>${e(l)}</option>`;
const callout=t=>`<p class="callout">${e(t)}</p>`;
const selItem=(code='')=>opt('','انتخاب کالا',code)+state.items.map(i=>opt(i.code,`${i.code} · ${i.name}`,code)).join('');
const views=()=>Object.keys(labels).filter(k=>!state.meta.menus||state.meta.menus.includes(k)).filter(v=>v!=='opening'||state.meta.post).filter(v=>!['audit','users'].includes(v)||state.meta.role==='senior');
const kText=x=>String(x??'').normalize('NFKC').replace(/[۰-۹٠-٩]/g,d=>('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩'.indexOf(d)%10)).replace(/[يى]/g,'ی').replace(/ك/g,'ک').toLowerCase().trim();
const bookContact=(id='')=>opt('','بدون انتخاب',id)+state.contacts.map(x=>opt(x.id,x.name,id)).join('');
const action=(txt,act,extra='')=>`<button type="button" class="subtle" data-action="${act}" ${extra}>${txt}</button>`;
let toastTimer;
function notify(msg){clearTimeout(toastTimer);status.textContent=msg;toastTimer=setTimeout(()=>status.textContent='',6500);}
async function api(path, args){
  const r=await fetch('/api/stock/'+path,args===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(args)});
  const body=await r.json();if(!r.ok)throw Error(body.error||'عملیات انجام نشد.');return body;
}
function reqParams(scope={}){
  return new URLSearchParams(Object.fromEntries(Object.entries({warehouse:state.warehouse,...scope}).filter(([,v])=>v!==''&&v!==undefined))).toString();
}
function tab(d){return `<button type="button" role="tab" aria-selected="${d===state.view}" data-view="${d}"><span aria-hidden="true">${glyph[d]}</span>${labels[d]}</button>`}
function header(){
 const m=state.meta,ws=selectedWarehouses();
 return `<aside ${stockEmbedded?'hidden':''} class="navpane${state.navOpen?' nav-open':''}"><button type="button" class="local-menu-toggle" data-action="stock-menu" aria-expanded="${Boolean(state.navOpen)}" aria-controls="stock-nav-tabs">☰ همهٔ بخش‌های انبار</button><div class="navtitle"><strong>عملیات انبار</strong><small>آسمان · آفلاین</small></div>
 <div class="tabs" id="stock-nav-tabs" role="tablist" aria-label="بخش‌های انبارداری">${views().map(tab).join('')}</div></aside>
 <div class="hero"><div class="stock-crumb"><span>انبارداری آسمان</span><span aria-hidden="true">/</span><strong>${e(labels[state.view])}</strong></div>
 <label>${stockEmbedded?'انبار فعال':'شعبه و انبار فعال'}<select id="warehouse">${ws.length?ws.map(w=>opt(w.id,stockEmbedded?w.name:`${branchName(w.branch)} / ${w.name}`,state.warehouse)).join(''):opt('','هنوز انباری تعریف نشده است')}</select></label></div>`;
}
function dashboard(){
 const d=state.dash;
 if(!d){
   const canCreate=state.meta.admin&&views().includes('settings');
   return `<section class="banner stock-desk"><div><h1>نمای کلی انبار</h1><p>${canCreate?'برای ثبت اولین کالا، یک انبار در شعبه تعریف کنید.':'برای این شعبه هنوز انباری در دسترس شما نیست.'}</p></div>
   ${canCreate?action('＋ ایجاد اولین انبار','go','data-next="settings"'):''}</section>`;
 }
 const metric=(title,val,next='',filter='')=>`<button class="metric-card" type="button" data-action="go" data-next="${next}" ${filter==='loans'?'data-focus="loans"':''} data-filter="${filter}"><span>${title}</span><b>${number(val)}</b><small>${filter==='low'?'موجودی در حد سفارش':filter==='expiry'?'منقضی یا تا '+number(d.expiryDays)+' روز آینده':'مشاهدهٔ جزئیات'}</small></button>`;
 const mx=Math.max(1,...d.days.flatMap(x=>[x.in,x.out]));
 const panel=(name,body,more='')=>`<section class="panel dashbox"><div class="card-title"><h3>${name}</h3>${more}</div>${body}</section>`;
 const bar=(n,color)=>`<span class="bar-unit ${color}" title="${number(n)}" aria-label="${number(n)}">${'<i></i>'.repeat(n?Math.max(1,Math.ceil(n*12/mx)):0)}</span>`;
 const chart=`<div class="week">${d.days.map(x=>`<div class="day"><div class="pair">${bar(x.in,'receipts')}${bar(x.out,'issues')}</div><small>${pd(x.date).split('/').slice(-2).join('/')}</small></div>`).join('')}</div><p class="legend"><span>● ورود</span><span>● خروج</span> <small>تعداد اسناد قطعی در انبار فعال</small></p>`;
 const smallItems=(r,expiry)=>table(['کالا',expiry?'انقضای اعلامی':'موجودی / حد سفارش'],r.map(x=>[`<button type="button" class="linkish" data-action="ledger" data-item="${e(x.code)}">${e(x.name)}</button>`,expiry?pd(x.expires):number(x.current)+' / '+number(x.minimum)]),expiry?'کالای دارای انقضای اعلامی در این محدوده نیست.':'کالایی در حد سفارش نیست.');
 return `<section class="banner stock-desk"><div><h1>نمای کلی انبار</h1><p>${e(whName(state.warehouse))} · ${pd(state.meta.today)}</p></div>
 <div class="actions">
 ${state.meta.draft?action('＋ سند جدید','go','data-next="documents" data-focus="purchase"'):''}
 ${action('کالاها','go','data-next="catalog"')}
 ${action('خروجی اکسل موجودی','dashboard-export')}</div></section>
 <div class="metrics">${metric('اقلام دارای موجودی',d.active,'overview','current')}${metric('نیازمند سفارش',d.low,'overview','low')}${metric('نزدیک انقضا یا منقضی',d.expiring,'overview','expiry')}</div>
 <asman-card-grid class="dashgrid">
 ${panel('گردش اسناد ۷ روز اخیر',chart,action('گزارش گردش','go','data-next="overview"'))}
 ${panel('اسناد اخیر',table(['سند','تاریخ','نوع / وضعیت'],d.recent.map(x=>[number(x.seq),pd(x.date),e(x.display_type||type(x.kind))+' · '+e(stateLabel[x.status])]),'هنوز سندی ثبت نشده است.'),action('همه اسناد','go','data-next="documents"'))}
 ${panel('هشدار موجودی',smallItems(d.alerts,false),action('همه هشدارها','go','data-next="overview" data-filter="low"'))}
 ${panel('نزدیک انقضا یا منقضی',smallItems(d.due,true),action('گزارش تاریخ انقضا','go','data-next="overview" data-filter="expiry"'))}
 ${panel('موجودی به تفکیک انبار',table(['انبار','اقلام دارای موجودی',...state.meta.money?['ارزش ثبت‌شده']:[]],d.ware.filter(w=>selectedWarehouses().some(row=>row.id===w.id)).map(w=>[`<button type="button" class="linkish" data-action="choose-warehouse" data-id="${e(w.id)}">${e(w.name)}</button>`,number(w.active),...state.meta.money?[number(w.value)+(w.unknown?' + اقلام بدون بها':'')]:[]])))}
 ${panel('اقلام با بیشترین موجودی',smallItems(d.top,false))}
 </asman-card-grid>`;
}
let renderListBatches=false;
root.addEventListener("asman-list-appended",event=>applyMenuAccess(event.target));
function table(headers,rows,empty='موردی برای نمایش نیست.',showEmptyHeader=false){
 if(!rows.length&&!showEmptyHeader)return `<p class="muted">${e(empty)}</p>`;
 const rowMarkup=r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`;
 const body=renderListBatches?AsmanList.html(rows,rowMarkup,'tr'):rows.map(rowMarkup).join('');
 return `<div class="scroller"><table data-total="${rows.length}"><thead><tr>${headers.map(h=>`<th scope="col">${e(h)}</th>`).join('')}</tr></thead>
 <tbody>${body||`<tr><td class="empty-state" colspan="${headers.length}">${e(empty)}</td></tr>`}</tbody></table></div>`;
}
function filterForm(isLedger){
 const {from,to,q='',model='',lead=state.report?.lead??14}=state.filters, end=to||state.meta.today;
 const groups=[...(state.report?.categories||new Set(state.items.map(i=>i.category).filter(Boolean)))].sort((a,b)=>a.localeCompare(b,'fa'));
 return `<form id="filters"><div class="form-grid">
 ${isLedger?`<label>کالا<select name="item" required>${selItem(state.selectedItem)}</select></label>`:`<label>گروه کالا<select name="category">${opt('','همه گروه‌ها')}${groups.map(g=>opt(g,g,state.filters.category)).join('')}</select></label>
 <label>نام یا کد کالا<input name="q" value="${e(q)}"></label>`}
 <label>از تاریخ (شمسی)${dateField('from',from||state.report?.from||previous(end),true)}</label>
 <label>تا تاریخ (شمسی)${dateField('to',end,true)}</label></div>
 ${!isLedger?`<details class="extra-filters"${model||state.filters.location||state.filters.tag?' open':''}><summary>فیلترهای بیشتر</summary><div class="form-grid"><label>مدل خودرو<input name="model" value="${e(model)}"></label><label>مکان<input name="location" value="${e(state.filters.location)}"></label><label>برچسب<input name="tag" value="${e(state.filters.tag)}"></label><label>زمان تأمین (روز)<input name="lead" type="number" min="0" max="365" value="${e(lead)}"></label></div></details>`:''}
 <div class="actions"><button type="submit" class="primary">نمایش گزارش</button><button type="button" data-action="download" data-kind="${isLedger?'ledger':state.reportMode==='rate'?'rate':'report'}"${!state.report||isLedger&&!state.selectedItem?' disabled':''}>${!isLedger&&state.reportMode==='monthly'?'اکسل جمع‌بندی و ریز ماهانه':'خروجی اکسل'}</button></div></form>`;
}
function reportRows(r=state.report){
 const today=state.meta.today,limit=new Date(Date.parse(today+'T00:00:00Z')+(r?.expiryDays??30)*864e5).toISOString().slice(0,10);
 return (r?.rows||[]).filter(i=>state.reportMode==='low'?i.low&&i.minimum>0:state.reportMode==='expiry'?!!i.expires&&i.expires<=limit&&i.current>0:state.reportMode==='current'||state.reportMode==='value'?i.current>0:true);
}
function report(r=state.report){
 const m=state.meta.money;
 const heads=['کد فنی','کالا','واحد','موجودی اول بازه','ورودی','خروجی','ماندهٔ پایان بازه','موجودی فعلی','مصرف خالص','مصرف روزانه','پوشش روز','پیشنهاد سفارش','هشدار'];
 if(m)heads.push('ارزش ورود (ریال)','ارزش خروج (ریال)','ارزش ماندهٔ پایان (ریال)','میانگین واحد (ریال)');
 const rows=reportRows(r).map(i=>[`<button data-action="ledger" data-item="${e(i.code)}">${e(i.code)}</button>`,e(i.name),e(i.unit),number(i.opening),number(i.in),number(i.out),number(i.ending),number(i.current),number(i.consumed),number(i.daily),number(i.coverage),number(i.reorder),i.low?'<span class="badge warn">حداقل موجودی</span>':'—',...m?[number(i.inValue)+(i.unknownIn?' + '+number(i.unknownIn)+' گردش بدون بها':''),number(i.outValue)+(i.unknownOut?' + '+number(i.unknownOut)+' گردش بدون بها':''),i.endingValue===null?'ناقص: بدون بها':number(i.endingValue),number(i.average)]:[]]);
 const variants=Object.keys(reportKinds).filter(k=>k!=='value'||m);
 const tabstrip=`<nav class="report-tabs" aria-label="نماهای گزارش"><h3>گزارش‌های موجودی</h3>${variants.map(v=>`<button type="button" data-action="report-mode" data-mode="${v}" aria-pressed="${v===state.reportMode}">${reportKinds[v]}</button>`).join('')}</nav>`;
 const selected=reportRows(r);
 const v=state.reportMode;
 const modeRows=v==='monthly'?table(['ماه شمسی','کد فنی','نام کالا','واحد','مانده اول','ورود','خروج','مانده پایان',...m?['ارزش پایان (ریال)']:[]],(r?.monthly||[]).map(i=>[e(i.month),e(i.code),e(i.name),e(i.unit),number(i.opening),number(i.in),number(i.out),number(i.ending),...m?[i.value===null?'بدون بهای کامل':number(i.value)]:[]]))
 :v==='expiry'||v==='current'||v==='low'||v==='value'?table(['کد فنی','نام کالا','محل','واحد','موجودی فعلی','حداقل','انقضای ثبت‌شده',...m&&v==='value'?['ارزش (ریال)']:[]],selected.map(i=>[`<button type="button" class="linkish" data-action="ledger" data-item="${e(i.code)}">${e(i.code)}</button>`,e(i.name),e(i.location||'—'),e(i.unit),number(i.current),number(i.minimum),pd(i.expires),...m&&v==='value'?[i.currentValue===null?'بدون بهای کامل':number(i.currentValue)]:[]]))
 :v==='rate'?table(['کد فنی','کالا','واحد','مصرف خالص','مصرف روزانه','پوشش روز','پیشنهاد سفارش'],selected.map(i=>[e(i.code),e(i.name),e(i.unit),number(i.consumed),number(i.daily),number(i.coverage),number(i.reorder)]))
 :v==='group'||v==='location'?table(['کد فنی','کالا',v==='group'?'گروه':'محل','واحد','ورود','خروج','موجودی فعلی'],[...selected].sort((a,b)=>(v==='group'?a.category:a.location).localeCompare(v==='group'?b.category:b.location,'fa')).map(i=>[e(i.code),e(i.name),e((v==='group'?i.category:i.location)||'—'),e(i.unit),number(i.in),number(i.out),number(i.current)]))
 :table(heads,rows,'کالایی در این گزارش پیدا نشد.');
 return `<section class="report-layout">${tabstrip}<div class="panel report-body"><div class="card-title"><h2>${e(reportKinds[v])}</h2>${action('دفتر اسناد قطعی','go','data-next="documents" data-filter="posted"')}</div>${filterForm(false)}
 ${v==='expiry'?callout('این نما تاریخ انقضای ثبت‌شده در سطح کالا و انبار را نشان می‌دهد، نه مانده به تفکیک بچ یا سری ساخت.'):''}
 ${v==='rate'?callout('مصرف روزانه از تقسیم مصرف خالص تعمیرگاه بر تعداد روزهای بازه به دست می‌آید.'):''}
 ${r?`<p class="muted">بازهٔ گزارش: ${pd(r.from)} تا ${pd(r.to)} · ${number(r.duration)} روز · ${number(r.itemCount??selected.length)} قلم</p>`:''}
 ${modeRows}</div></section>`;
}
function ledger(){
 const r=state.report,m=state.meta.money,a=r?.rows[0];
 const heads=['شماره سند','تاریخ','نوع گردش','مرجع','تعداد','مانده','کاربر','توضیحات'];if(m)heads.push('مبلغ گردش (ریال)','ارزش مانده (ریال)');
 const rows=(r?.ledger||[]).map(l=>[number(l.sequence),pd(l.date),e(type(l.kind)),e(l.ref||'—'),number(l.qty),number(l.balance),e(l.actor||'—'),e(l.note||'—'),...(m?[l.value===null?'بدون بها':number(l.value),l.balanceValue===null?'ناقص: بدون بها':number(l.balanceValue)]:[])]);
 return `<section class="panel"><h2>کاردکس گردش کالا</h2>${filterForm(true)}
 ${a?`<p class="callout">${e(a.name)} · موجودی اول بازه: ${number(a.opening)} · موجودی پایان بازه: ${number(a.ending)} · موجودی فعلی: ${number(a.current)}</p>`:''}
 ${table(heads,rows,state.selectedItem?'گردش ثبت‌شده‌ای در این بازه وجود ندارد.':'کالا و بازه را انتخاب کنید.')}</section>`;
}
const itemLocations=i=>Array.isArray(i.locations)?i.locations:i.location?[i.location]:[];
async function internalCode(){
 const list=(await api('items?'+reqParams())).items;
 const used=new Set(list.flatMap(i=>[i.code,i.logistics]).map(kText));
 let code;
 do{code='AS-'+crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase().padStart(7,'0')}while(used.has(kText(code)));
 return code;
}
function addressRow(address=''){
 return `<div class="address-row"><input name="location" aria-label="نشانی نگهداری" dir="auto" list="base-location" maxlength="70" placeholder="مثلاً سالن ۲، راهرو ب، قفسه ۱۲" value="${e(address)}">
 <button class="danger" type="button" data-action="remove-location" aria-label="حذف نشانی">حذف</button></div>`;
}
function modal(id,title,contents){
 return `<dialog id="${id}" class="stock-dialog" aria-labelledby="${id}-title"><header><h2 id="${id}-title">${e(title)}</h2>${action('×','close-dialog','aria-label="بستن پنجره"')}</header>
 <div class="dialog-body">${contents}<p class="dialog-error error" role="alert" hidden></p></div></dialog>`;
}
function showModal(markup,field){
 root.insertAdjacentHTML('beforeend',markup);
 const dialog=root.lastElementChild;
 const opener=activeControl;
 dialog.addEventListener('cancel',ev=>{if(busy)ev.preventDefault();});
 dialog.addEventListener('close',()=>{
   dialog.remove();
   requestAnimationFrame(()=>{
     if(opener?.isConnected&&!opener.disabled&&(!root.querySelector('dialog[open]')||opener.closest('dialog[open]')))opener.focus();
   });
 },{once:true});
 dialog.showModal();
 if(field)focusAfter(field);
 return dialog;
}
function openItem(a){
 state.edit=a;
 const readOnly=a.update&&state.meta.role!=='senior'?' readonly':'';
 const addresses=itemLocations(a);
 const form=`<form id="item-builder"><div class="product-fields">
 <label>شرح کالا<input name="name" maxlength="160" required value="${e(a.name)}"${readOnly}></label>
 <label>انبار<input readonly value="${e(whName(state.warehouse))}"></label>
 <label>کد فنی یا داخلی<span class="input-action"><input name="code" maxlength="100" placeholder="کد فنی یا ساخت کد داخلی" value="${e(a.code)}"${a.update?' readonly':''}>${a.update?'':action('ساخت کد','generate-code')}</span></label>
 <label>گروه کالا<input name="category" list="base-category" maxlength="60" value="${e(a.category)}"${readOnly}></label>
 <label>واحد سنجش<input name="unit" list="base-unit" maxlength="30" value="${e(a.unit||'عدد')}"${a.update?' readonly':''}></label>
 ${!a.update&&views().includes('opening')?`<label>موجودی اولیه<input name="openingQty" type="number" min="0" step=".001" value="0"></label>`:''}</div>
 <details class="item-extra"${a.update?' open':''}><summary>اطلاعات تکمیلی کالا</summary><div class="form-grid">
 ${!a.update&&views().includes('opening')&&state.meta.money?'<label>بهای واحد افتتاحیه (ریال)<input name="openingCost" type="number" min="0" step="1"></label>':''}
 <label>کد لجستیک<input dir="ltr" name="logistics" maxlength="100" value="${e(a.logistics||a.alternate)}"></label>
 <label>نقطه سفارش<input name="minimum" type="number" step=".001" min="0" value="${e(a.minimum??0)}" required></label>
 <label>مدل خودروها (جدا با ویرگول)<input name="models" value="${e(a.models?.join('، '))}"${readOnly}></label>
 <label>برچسب<input name="tag" list="base-tag" maxlength="70" value="${e(a.tag)}"></label>
 <label>انقضای کالا (شمسی)${dateField('expires',a.expires)}</label>
 </div><fieldset class="addresses"><legend>نشانی‌های نگهداری</legend><div id="locations">${(addresses.length?addresses:['']).map(addressRow).join('')}</div>
 ${action('＋ افزودن نشانی','add-location')}</fieldset></details>
 <div class="actions"><button class="primary" type="submit">${a.update?'ثبت تغییرات':'ذخیره کالا'}</button>${!a.update?'<button type="submit" name="next">ذخیره و کالای بعدی</button>':''}${action('انصراف','close-dialog')}</div></form>`;
 const dialog=showModal(modal('item-editor',a.update?'ویرایش کالا':'کالای جدید',form),'#item-builder [name=name]');
 dialog.addEventListener('close',()=>{if(state.edit===a)state.edit=null},{once:true});
}
const catalogColumns=['کد کالا','شرح کالا','گروه','واحد','برچسب','مکان','موجودی فعلی','نقطه سفارش','انقضا','عملیات'];
function catalogRow(i){
 const item='data-item="'+e(i.code)+'"';
 const values=[
  `<bdi dir="ltr">${e(i.code)}</bdi>${i.logistics?`<small><bdi>${e(i.logistics)}</bdi></small>`:''}`,
  e(i.name),e(i.category||'—'),e(i.unit),e(i.tag||'—'),e(itemLocations(i).join('، ')||'—'),
  number(i.current),number(i.minimum),pd(i.expires),
  `<div class="inline">${state.meta.admin?action('ویرایش','edit-item',item):''}${views().includes('ledger')?action('کاردکس','ledger',item):''}${action('بارکد','label',item)}</div>`
 ];
 return `<tr class="catalog-row">${values.map((value,i)=>`<td data-label="${catalogColumns[i]}">${value}</td>`).join('')}</tr>`;
}
function catalogTable(items){
 return `<div class="scroller catalog-table"><table aria-label="فهرست کالاها"><thead><tr>${catalogColumns.map(n=>`<th scope="col">${n}</th>`).join('')}</tr></thead>
 <tbody>${items.map(catalogRow).join('')||`<tr><td class="empty-state" colspan="10">${state.items.length?'کالایی با این مشخصات پیدا نشد.':'هنوز کالایی تعریف نشده است.'}</td></tr>`}</tbody></table></div>`;
}
function catalog(){
 const fp=state.itemFilters;
 const suggestionsFor=k=>state.vocab.filter(x=>x.kind===k).map(x=>opt(x.label,x.label)).join('');

 return `${Object.keys(vocabType).map(k=>`<datalist id="base-${k}">${suggestionsFor(k)}</datalist>`).join('')}
 <section class="panel inventory">
 <div class="card-title"><h2>فهرست کالاها <small>${number(state.itemsTotal)} قلم</small></h2>
 <div class="actions">${state.meta.post?'<button class="primary" type="button" data-action="new-item">＋ کالای جدید</button>':''}
 ${state.meta.post?action('ورود افتتاحیه از اکسل','go','data-next="opening"'):''}${action('خروجی اکسل','catalog-export')}${action('چاپ فهرست','print')}</div></div>
 <form id="item-filters">
 <div class="finder"><input name="q" type="search" dir="auto" aria-label="جست‌وجوی کالا" placeholder="نام، بارکد، کد لجستیک یا نشانی" value="${e(fp.q)}"><button type="submit">جست‌وجو</button></div>
 <div class="stock-filters"><label>وضعیت موجودی<select name="stock">${[['','همه موجودی‌ها'],['positive','دارای موجودی'],['zero','موجودی صفر'],['negative','موجودی منفی']].map(([v,n])=>opt(v,n,fp.stock)).join('')}</select></label>
 ${['category','location','tag'].map(k=>`<label>${vocabType[k]}<input name="${k}" list="base-${k}" value="${e(fp[k])}"></label>`).join('')}
 <button type="submit">اعمال فیلتر</button>${action('پاک کردن','clear-items')}</div></form>
 <details class="suggest-panel"><summary>پیشنهاد از قطعه‌یاب</summary><form id="suggest" class="finder"><input name="q" type="search" aria-label="نام یا کد در قطعه‌یاب" autocomplete="off" minlength="2" required><button type="submit">جست‌وجو</button></form><div id="suggestions"></div>
 <small>فقط نام، کد و مدل خودرو منتقل می‌شود.</small></details>
 ${catalogTable(state.items)}
 </section>`;
}
let lineNo=0;
function line(kind='purchase'){
 const cost=['purchase','return_in','count'].includes(kind),id=++lineNo;
 return `<div class="line${cost?'':' no-cost'}"><label for="code-${id}">کد کالا<input name="code" id="code-${id}" list="item-codes" required maxlength="100"><small class="line-unit" aria-live="polite"></small></label>
 <label><span>${kind==='count'?'مقدار شمارش‌شده':'تعداد'}</span><input name="qty" type="number" min="${kind==='count'?0:.001}" step=".001" required></label>
 <label class="price${cost?'':' hidden'}"><span>${kind==='count'?'بهای اضافه (اختیاری)':'بهای واحد، ریال (اختیاری)'}</span><input name="cost" type="number" min="0" step="1"${cost?'':' disabled'}></label>
 <label>سریال<input name="serial" dir="auto" maxlength="100"></label>
 <label>یادداشت ردیف<input name="lineNote" maxlength="400"></label>
 <button type="button" data-action="remove-line" aria-label="حذف ردیف">حذف</button></div>`;
}
const directions={
 in:{label:'ورود',kinds:['purchase','return_in']},
 out:{label:'خروج',kinds:['issue','return_out']},
 transfer:{label:'انتقال بین انبارها',kinds:['transfer']},
 other:{label:'سایر گردش‌ها',kinds:['count','loan_in','loan_out','loan_in_back','loan_out_back','bom_issue']}
};
function setDirection(direction,kind){
 el('#direction').value=direction;
 const kinds=directions[direction].kinds;
 const custom=state.customTypes.filter(t=>kinds.includes(t.kind));
 const choices=el('#doc-type-choice');
 choices.innerHTML=kinds.map(k=>opt(k,type(k),kind)).join('')+custom.map(t=>opt(t.id,t.name)).join('');
 selectDocType(choices.value);
}
function selectDocType(value){
 const custom=state.customTypes.find(t=>t.id===value);
 el('#kind').value=custom?.kind||value;
 el('#custom-doc-type').value=custom?.id||'';
 updateKind();
}
async function openDocument(kind='purchase'){
 await allItems();
 const direction=Object.keys(directions).find(key=>directions[key].kinds.includes(kind))||'in';
 showModal(modal('doc-compose','صدور سند',`<form id="document-builder">
 <div class="form-grid"><label>گروه گردش<select id="direction">${Object.entries(directions).map(([v,d])=>opt(v,d.label)).join('')}</select></label>
 <label>نوع سند<select id="doc-type-choice"></select></label>
 <input type="hidden" name="kind" id="kind"><input type="hidden" name="docType" id="custom-doc-type">
 <label id="loan-label" hidden>سند امانی اصلی<select name="loan"><option value="">انتخاب سند</option></select></label>
 <label id="recipe-label" hidden>محصول ترکیبی<select name="recipe">${opt('','انتخاب ترکیب')}${state.recipes.map(r=>opt(r.id,r.code+' · '+r.name)).join('')}</select></label>
 <label id="recipe-qty-label" hidden>تعداد محصول ترکیبی<input name="recipeQty" type="number" step=".001" min=".001" value="1"></label>
 <label>تاریخ سند (شمسی)${dateField("date",state.meta.today,true)}</label>
 <label id="dest-label" hidden>انبار مقصد<select name="dest"><option value="">انتخاب مقصد</option>${state.meta.warehouses.filter(w=>w.id!==state.warehouse).map(w=>opt(w.id,`${branchName(w.branch)} / ${w.name}`)).join('')}</select></label>
 <label><span id="ref-title">شماره مرجع / فاکتور</span><input name="ref" maxlength="80"></label>
 <label>طرف سند (تأمین‌کننده / تحویل‌گیرنده)<span class="input-action"><select name="contact">${bookContact()}</select>${views().includes('contacts')?action('＋','quick-person','aria-label="تعریف شخص جدید"'):''}</span></label>
 <label>نام تحویل‌گیرنده<input name="receiver" maxlength="100"></label>
 <label class="wide">توضیحات و دلیل <textarea id="doc-note" name="note" rows="2" maxlength="400"></textarea></label></div>
 <datalist id="item-codes">${state.items.map(i=>opt(i.code,i.name)).join('')}</datalist>
 <div id="doc-lines">${line()}</div><div class="actions"><button type="button" id="add-doc-line" data-action="add-line">＋ افزودن کالا</button><button type="submit">ثبت پیش‌نویس</button>${state.meta.post?'<button type="submit" name="commit" class="primary">ثبت قطعی سند</button>':''}${action('انصراف','close-dialog')}</div></form>`),'#direction');
 el('#document-builder').dataset.requestId=crypto.randomUUID();
 setDirection(direction,kind);
}
function documents(records=state.docs){
 const edit=state.meta.draft, post=state.meta.post, canReview=state.meta.countReview;
 const docs=records.map(d=>{
   const counts=d.lines.map(l=>(d.kind==='count'?`${e(l.code)}: سیستم ${number(l.qty)}، شمارش ${number(l.counted)}، مغایرت ${number(l.counted-l.qty)}`:`${e(l.code)}: ${number(l.qty)}`)+[l.serial,l.note].filter(Boolean).map(x=>' · '+e(x)).join(''));
   const mayPost=d.status==='draft'&&(d.kind==='count'?canReview:post);
   const mayUndo=d.status==='posted'&&state.meta.admin&&!['reversal','loan_in','loan_out','loan_in_back','loan_out_back'].includes(d.kind)&&!d.reversed&&!state.docs.some(x=>x.target===d.id);
   return [
     number(d.seq),pd(d.date),e(d.display_type||type(d.kind)),e(d.dest?`${whName(d.source)} ← ${whName(d.dest)}`:whName(d.source)),
     d.status==='posted'?'<span class="badge ok">قطعی</span>':d.status==='draft'?'<span class="badge warn">پیش‌نویس</span>':'<span class="badge">لغوشده</span>',
     e(d.contact_name||'—'),e(d.receiver||'—'),e(d.actor_name),`<details class="details"><summary>${number(d.lines.length)} قلم</summary><p>${counts.join('<br>')}</p><p>${e(d.ref||'')}${d.ref&&d.note?' · ':''}${e(d.note||'')}</p>${d.recipe?`<p>ترکیب: ${e(d.recipe)}</p>`:''}</details>`,
     `<div class="inline">${action('چاپ سند','print-doc','data-id="'+e(d.id)+'"')}${mayPost?`<button data-action="post" data-id="${e(d.id)}">تأیید و قطعی‌کردن</button>`:''}${mayUndo?`<button data-action="reverse" data-id="${e(d.id)}">سند برگشتی</button>`:''}${edit&&d.status==='draft'?`<button class="danger" data-action="cancel" data-id="${e(d.id)}">لغو پیش‌نویس</button>`:''}</div>`];
 });
 return `<section class="panel"><div class="card-title"><h2>اسناد انبار</h2>
 <div class="actions">${edit?'<button type="button" class="primary" data-action="new-doc">＋ سند جدید</button>'+action('انتقال بین انبارها','new-doc','data-kind="transfer"'):''}${action('خروجی اکسل','documents-export')}${action('چاپ فهرست','print')}</div></div>
 <form id="doc-filters" class="form-grid"><label>جست‌وجو در اسناد<input name="q" value="${e(state.docFilters.q)}" placeholder="شماره، مرجع، نوع سند، شخص یا شرح"></label>
 <label>نوع سند<select name="kind">${opt('','همه')}${Object.keys(state.meta.types).map(k=>opt(k,type(k),state.docFilters.kind)).join('')}</select></label>
 <label>وضعیت<select name="status">${opt('','همه')}${Object.entries(stateLabel).map(([v,n])=>opt(v,n,state.docFilters.status)).join('')}</select></label>
 <label>طرف سند<select name="contact">${bookContact(state.docFilters.contact)}</select></label>
 <label>از تاریخ (شمسی)${dateField("from",state.docFilters.from)}</label><label>تا تاریخ (شمسی)${dateField("to",state.docFilters.to)}</label>
 <div class="actions"><button type="submit">اعمال فیلتر</button></div></form>
 <div class="actions">${action('همه اسناد','doc-preset','data-status=""')}${action('در انتظار تأیید','doc-preset','data-status="draft"')}${action('خلاصه قطعی‌ها','doc-preset','data-status="posted"')}${action('انتقال‌ها','doc-kind','data-kind="transfer"')}</div>

 ${state.docFilters.status==='posted'?callout(Object.entries(state.docCounts||{}).map(([k,n])=>type(k)+': '+number(n)).join(' · ')||'سند قطعی در این فیلتر وجود ندارد.'):''}
  ${state.loans.length?`<details id="loans-heading"><summary>ماندهٔ امانی (${number(state.loans.length)})</summary><p class="muted">امانی دریافتی داراییِ طرف سند است و وارد ارزش موجودی آسمان نمی‌شود. امانی ارسالی با عودت، به موجودی انبار برمی‌گردد.</p>
 ${table(['سند','نوع','طرف سند','ماندهٔ اقلام','عودت'],state.loans.map(l=>[number(l.seq),e(type(l.kind)),e(l.contact_name),l.lines.map(x=>e(x.code)+': '+number(x.remain)).join('<br>'),state.meta.draft?action('ثبت عودت','return-loan','data-id="'+e(l.id)+'"'):'—']),'امانی باز ثبت نشده.') }</details>`:''}
 ${table(['سند','تاریخ','نوع','انبارها','وضعیت','طرف سند','تحویل‌گیرنده','ثبت‌کننده','اقلام و توضیحات','عملیات'],docs,'سندی با این مشخصات پیدا نشد.',true)}</section>`;
}
function opening(){
 const a=state.opening;
 return `<section class="panel"><h2>ورود موجودی افتتاحیه از اکسل</h2>
 ${callout('ستون‌ها: کد فنی، نام کالا، واحد، تعداد و بهای واحد. اگر کالا تازه است، نام اجباری است. موجودی اولیه فقط پیش از اولین گردش کالا وارد می‌شود. فایل یکسان برای همان انبار دوباره ثبت نمی‌شود.')}
 <form id="opening-form"><div class="form-grid"><label>فایل Excel<input name="file" type="file" accept=".xlsx,.xls" required></label><label>تاریخ افتتاحیه<input type="date" name="date" max="${state.meta.today}" value="${e(a?.date||state.meta.today)}" required></label></div><div class="actions"><button class="primary">پیش‌نمایش فایل</button><button type="button" data-action="opening-template">دریافت الگوی اکسل</button></div></form>
 ${a?`<div id="opening-preview"><div class="callout">فایل <bdi class="stock-filename">${e(a.filename)}</bdi> · تاریخ افتتاحیه ${pd(a.date)}<br>ردیف قابل‌شناسایی: ${number(a.preview.count)} · خطا: ${number(a.preview.errors.length)}${a.preview.duplicate?' · این فایل قبلاً ثبت شده است.':''}</div>
 ${a.preview.errors.length?table(['ردیف','خطا'],a.preview.errors.map(x=>[number(x.row),e(x.error)])):''}
 ${table(['ردیف','کد فنی','تعداد','کالای جدید'],a.preview.rows.map(x=>[number(x.row),e(x.code),number(x.qty),x.newItem?'بله':'خیر']))}
 ${a.preview.count>100?'<p class="muted">۱۰۰ ردیف اول برای پیش‌نمایش نشان داده شده‌اند.</p>':''}
 <div class="actions"><button class="primary" type="button" data-action="confirm-opening"${a.preview.errors.length||a.preview.duplicate?' disabled':''}>ثبت موجودی افتتاحیه</button></div></div>`:''}</section>`;
}
function openPerson(person,fromDocument=false){
 const x=person||{};
 const form=`<form id="contact-builder" data-from-document="${fromDocument}" class="product-fields">
 <input type="hidden" name="id" value="${e(x.id)}">
 <label>نام شخص<input name="name" maxlength="100" required value="${e(x.name)}"></label>
 <label>نوع شخص<select name="kind">${Object.entries(personType).map(([a,b])=>opt(a,b,x.kind||'both')).join('')}</select></label>
 <label class="wide">برچسب<input name="tag" maxlength="70" value="${e(x.tag)}"></label>
 <label>تلفن (اختیاری)<input type="tel" dir="ltr" name="phone" maxlength="50" value="${e(x.phone)}"></label>
 <label>آدرس (اختیاری)<textarea name="address" maxlength="190" rows="2">${e(x.address)}</textarea></label>
 <div class="actions wide"><button class="primary" type="submit">ذخیره شخص</button>${action('انصراف','close-dialog')}</div></form>`;
 showModal(modal('person-editor',x.id?'ویرایش شخص':'تعریف شخص جدید',form),'#contact-builder [name=name]');
}
function people(){
 const imp=state.importPeople;
 return `<section class="panel"><div class="card-title"><h2>اشخاص</h2>${state.meta.draft?'<button class="primary" type="button" data-action="new-person">＋ شخص جدید</button>':''}</div>
 <form id="contact-filters" class="finder"><input aria-label="جست‌وجوی اشخاص" placeholder="نام، برچسب یا تلفن" name="q" value="${e(state.contactQuery)}"><button type="submit">جست‌وجو</button></form>
 ${state.meta.draft?`<details class="item-extra" ${imp?'open':''}><summary>ورود اشخاص از اکسل</summary>
 <form id="contacts-import" class="form-grid"><label>فایل Excel<input name="file" type="file" accept=".xlsx,.xls" required></label><div class="actions"><button type="submit">پیش‌نمایش اشخاص</button>${action('دریافت الگوی اشخاص','contact-template')}</div></form>
 ${imp?`<div id="contacts-preview"><p class="callout">فایل <bdi class="stock-filename">${e(imp.filename)}</bdi><br>${number(imp.preview.insert)} شخص جدید · ${number(imp.preview.count-imp.preview.insert)} تکراری در شعبه · ${number(imp.preview.errors.length)} خطا</p>
 ${imp.preview.errors.length?table(['ردیف','خطا'],imp.preview.errors.map(x=>[number(x.row),e(x.error)])):''}
 ${table(['ردیف','نام','نوع','نتیجه'],imp.preview.rows.map(x=>[number(x.row),e(x.name),e(personType[x.kind]),x.duplicate?'موجود، بدون تغییر':'جدید']))}
 <button type="button" class="primary" data-action="contact-confirm"${imp.preview.errors.length||!imp.preview.insert?' disabled':''}>ثبت اشخاص جدید</button></div>`:''}</details>`:''}
 ${table(['نام','نوع','برچسب','تلفن','نشانی','اسناد قطعی این انبار','عملیات'],state.contacts.filter(a=>kText([a.name,a.tag,a.phone].join(' ')).includes(kText(state.contactQuery))).map(a=>[e(a.name),e(personType[a.kind]),e(a.tag||'—'),e(a.phone||'—'),e(a.address||'—'),number(a.documents),`<div class="inline">${action('اسناد شخص','person-docs','data-id="'+e(a.id)+'"')}${state.meta.draft?action('ویرایش','contact-edit','data-id="'+e(a.id)+'"'):''}</div>`]),'شخصی با این مشخصات پیدا نشد.',true)}</section>`;
}
function recipeLine(){return `<div class="recipe-line line no-cost"><label>کد مؤلفه<select name="code" required>${selItem()}</select></label><label>مقدار برای یک واحد ترکیب<input name="qty" type="number" min=".001" step=".001" required></label>${action('حذف','recipe-remove')}</div>`;}
function settings(){
 return `<section class="panel"><h2>تعریف انبار در شعبه</h2>
 ${!state.meta.branches.length?callout('ابتدا از بخش مدیریت سامانه یک شعبه تعریف کنید.'):''}
 ${state.meta.admin?`<form id="warehouse-builder"><div class="form-grid">${stockEmbedded?`<input type="hidden" name="branch" value="${e(stockQuery.get('branch'))}">`:`<label>شعبه<select name="branch" required>${state.meta.branches.map(b=>opt(b.id,b.name)).join('')}</select></label>`}<label>نام انبار<input name="name" maxlength="100" required></label></div><button class="primary" type="submit"${state.meta.branches.length?'':' disabled'}>ایجاد انبار</button></form>`:''}
 ${table(['شعبه','نام انبار'],state.meta.warehouses.map(w=>[e(branchName(w.branch)),e(w.name)]))}
 ${state.warehouse?`<h3>گروه، واحد، محل و برچسب</h3>${state.meta.admin?`<form id="vocab-builder" class="form-grid"><label>نوع<select name="kind">${Object.entries(vocabType).map(([v,k])=>opt(v,k)).join('')}</select></label><label>نام<input name="label" maxlength="60" required></label><div class="actions"><button class="primary">ثبت اطلاعات پایه</button></div></form>`:''}
 ${table(['نوع','نام'],state.vocab.map(v=>[e(vocabType[v.kind]),e(v.label)]))}
 <h3>انواع سند اختصاصی</h3>
 ${state.meta.admin?`<form id="doctype-builder" class="form-grid"><label>عنوان<input name="name" maxlength="100" required></label><label>گردش پایه<select name="kind">${stockKinds.map(k=>opt(k,type(k))).join('')}</select></label>
 <label>پیش‌کد نمایشی<input name="prefix" maxlength="25"></label><div class="actions"><button type="submit">تعریف نوع سند</button></div></form>`:''}
 ${table(['عنوان','گردش پایه','پیش‌کد'],state.customTypes.map(x=>[e(x.name),e(type(x.kind)),e(x.prefix||'—')]))}
 <details class="item-extra"><summary>محصولات ترکیبی (BOM)</summary><p class="muted">هنگام صدور سند خروج ترکیبی، مواد اولیه به نسبت تعداد محصول از موجودی کم می‌شوند.</p>
 ${state.meta.admin?`<form id="recipe-builder"><div class="form-grid"><label>کد ترکیب<input name="recipeCode" maxlength="100" required></label><label>نام ترکیب<input name="recipeName" maxlength="100" required></label></div>
 <div id="recipe-lines">${recipeLine()}</div><div class="actions">${action('افزودن مؤلفه','recipe-add')}<button class="primary" type="submit">تعریف ترکیب</button></div></form>`:''}
 ${table(['کد','نام','اجزا برای یک واحد'],state.recipes.map(r=>[e(r.code),e(r.name),r.lines.map(x=>e(x.code)+': '+number(x.qty/1000)).join('<br>')]))}</details>`:''}</section>`;
}
const screens={desk:dashboard,overview:report,catalog,documents,ledger,opening,contacts:people,settings,
 prefs:()=>`<section class="panel"><h2>تنظیمات و راهنمای انبار</h2>${callout('واحد ارزش‌گذاری ریال است. خروج بیشتر از موجودی و ثبت کد فنی تکراری مجاز نیست. اسناد قطعی حذف نمی‌شوند. پشتیبان کامل: پس از بستن برنامه پوشهٔ local-data-v2 را کپی کنید.')}${state.warehouse&&state.meta.admin?`<form id="stock-pref" class="form-grid"><label>آستانه هشدار انقضا در این شعبه (روز)<input name="expiry" type="number" min="0" max="365" value="${e(state.prefs?.expiry_days??30)}" required></label>
 <label>روز پیش‌فرض تأمین در این شعبه<input name="lead" type="number" min="0" max="365" value="${e(state.prefs?.lead_days??14)}" required></label><div class="actions"><button type="submit" class="primary">ذخیره تنظیمات شعبه</button></div></form>`:''}
 ${action('مدیریت اطلاعات پایه','go','data-next="settings"')}${state.meta.post?action('دریافت الگوی موجودی اولیه','opening-template'):''}</section>`,
 audit:()=>`<section class="panel"><h2>تاریخچهٔ فعالیت‌های انبار</h2><p>فیلتر نوع عملیات، کاربر، شعبه و تاریخ در پنل یکپارچهٔ رصد آسمان.</p><a class="outside" href="/?audit-module=stock#audit" data-stock-central="audit" target="_top">باز کردن تاریخچهٔ انبار ↗</a></section>`,
 users:()=>`<section class="panel"><h2>کاربران و دسترسی</h2><p>ساخت حساب، دسترسی به شعبه و نقش کاربران از پنل مرکزی آسمان انجام می‌شود.</p><a class="outside" href="/#users" data-stock-central="users" target="_top">مدیریت کاربران و شعب ↗</a></section>`};
function applyMenuAccess(scope){
 for(const b of scope.querySelectorAll('[data-next], [data-action="person-docs"], [data-action="ledger"], [data-action="dashboard-export"]')){
   const target=b.dataset.next||({'person-docs':'documents','dashboard-export':'overview',ledger:'ledger'})[b.dataset.action];
   if(target&&!views().includes(target)){b.disabled=true;b.setAttribute('aria-disabled','true');}
 }
}
function render(){
 root.removeAttribute('aria-busy');
 renderListBatches=true;
 try{
 root.innerHTML=header()+`<main class="stock-main">`+((state.warehouse||['desk','settings','prefs','audit','users'].includes(state.view))?screens[state.view]():`<section class="panel">${callout(state.meta.admin?'برای شروع، در «اطلاعات پایه» یک انبار ایجاد کنید.':'هنوز انباری برای شعبه‌های حساب شما تعریف نشده است.')}</section>`)+'</main>';
 }finally{renderListBatches=false;}
 applyMenuAccess(root);
 bindStockLists();
 if(stockEmbedded)root.classList.add('embedded-stock');
}
const pageSize=25;
let pageObserver=null, pageVersion=0;
function stopPaging(){
 pageVersion++;pageObserver?.disconnect();pageObserver=null;
}
async function allItems(){state.items=(await api('items?'+reqParams())).items;}
function reportParams(scope={}){
 const monthly=state.reportMode==='monthly',end=state.filters.to||state.meta.today;
 const from=monthly&&!state.filters.from?toSystemDate(displayDate(end).slice(0,-2)+'01'):state.filters.from;
 return reqParams({...state.filters,from,monthly:monthly?'1':'',mode:state.reportMode,...scope});
}
function fetchStockPage(offset,limit=pageSize){
 const page={offset,limit};
 if(state.view==='catalog')return api('items?'+reqParams({...state.itemFilters,...page}));
 if(state.view==='documents')return api('documents?'+reqParams({...state.docFilters,...page}));
 return api('report?'+reportParams(page));
}
async function allDocuments(){
 const docs=[];
 let page;
 do{page=await fetchStockPage(docs.length,500);docs.push(...page.docs);}while(page.docs.length&&docs.length<page.total);
 return docs;
}
function bindStockLists(){
 stopPaging();
 if(state.view==='desk'){
   for(const card of root.querySelectorAll('.dashbox')){
     const extraCount=Number(card.querySelector('table')?.dataset.total||0)-5;
     if(extraCount<=0)continue;
     const button=document.createElement('button');
     button.className='card-expand';button.type='button';
     const title=card.querySelector('h3').textContent;
     function expand(open){
       for(const row of [...card.querySelectorAll('tbody tr')].slice(5))row.hidden=!open;
       button.textContent=open?'نمایش کمتر':'نمایش بیشتر ('+number(extraCount)+')';
       button.setAttribute('aria-expanded',String(open));
       button.setAttribute('aria-label',button.textContent+' · '+title);
     }
     expand(false);button.onclick=()=>expand(button.getAttribute('aria-expanded')==='false');card.append(button);
   }
   return;
 }
 const view=state.view;
 if(!['catalog','documents','overview'].includes(view))return;
 const selector={catalog:'.catalog-table table',documents:'#doc-filters ~ .scroller > table',overview:'.report-body > .scroller > table'};
 const table=root.querySelector(selector[view]);
 if(!table)return;
 const body=table.tBodies[0],version=pageVersion;
 const reportKey=state.reportMode==='monthly'?'monthly':'rows';
 let total=view==='catalog'?state.itemsTotal:view==='documents'?state.docsTotal:state.report?.total;
 let offset=view==='catalog'?state.items.length:view==='documents'?state.docs.length:state.report?.[reportKey]?.length||0;
 if(offset>=total)return;
 const button=document.createElement('button');
 button.type='button';button.className='list-more';button.textContent='نمایش ردیف‌های بعدی';
 table.closest('.scroller').after(button);
 let pending=false;
 async function next(){
   if(pending||version!==pageVersion)return;
   pending=true;button.disabled=true;pageObserver?.unobserve(button);
   try{
     const data=await fetchStockPage(offset);
     if(version!==pageVersion||!button.isConnected)return;
     let markup,records;
     if(view==='catalog'){records=data.items;state.items.push(...records);markup=catalogTable(records);}
     else if(view==='documents'){records=data.docs;state.docs.push(...records);markup=documents(records);}
     else{records=data[reportKey];state.report[reportKey].push(...records);markup=report(data);}
     if(records.length){
       const tmp=document.createElement('template');tmp.innerHTML=markup;
       const tables=tmp.content.querySelectorAll('table');
       const newBody=tables[tables.length-1].tBodies[0];
       applyMenuAccess(newBody);body.append(...Array.from(newBody.rows));
     }
     offset+=records.length;total=data.total;
     if(!records.length||offset>=total){button.remove();return;}
     pageObserver?.observe(button);
   }catch(err){if(version===pageVersion){button.textContent='تلاش دوباره برای دریافت ردیف‌ها';notify(err.message);}}
   finally{pending=false;button.disabled=false;}
 }
 button.onclick=next;
 pageObserver=new IntersectionObserver(entries=>{if(entries.some(x=>x.isIntersecting))void next();},{rootMargin:'0px 0px 120px'});
 pageObserver.observe(button);
}
async function loadView(){
 stopPaging();state.report=null;state.docs=[];state.dash=null;
 if(state.warehouse&&['ledger','settings'].includes(state.view))await allItems();
 if(state.warehouse&&state.view==='catalog'){
   const list=await fetchStockPage(0);state.items=list.items;state.itemsTotal=list.total;
 }
 if(!state.warehouse)return;
 if(state.view==='prefs')state.prefs=await api('settings?'+reqParams());
 if(state.view==='desk')state.dash=await api('dashboard?'+reqParams());
 if(state.view==='overview'){
   state.report=await fetchStockPage(0);
 }
 if(state.view==='ledger'&&state.selectedItem)state.report=await api('report?'+reqParams({from:state.filters.from,to:state.filters.to,item:state.selectedItem}));
 if(state.view==='documents'){
   const [list,loans]=await Promise.all([fetchStockPage(0),api('loans?'+reqParams())]);
   state.docs=list.docs;state.docsTotal=list.total;state.docCounts=list.counts;state.loans=loans.loans;
 }
 if(['settings','documents'].includes(state.view)){
   const [recipes,types]=await Promise.all([api('recipes?'+reqParams()),api('doctypes?'+reqParams())]);
   state.recipes=recipes.recipes;state.customTypes=types.types;
 }
 if(['catalog','settings'].includes(state.view))state.vocab=(await api('vocab?'+reqParams())).entries;
 if(['contacts','documents'].includes(state.view))state.contacts=(await api('contacts?'+reqParams())).contacts;
}
async function refresh(target){
 const previous={...state};
 try{
   state.meta=await api('meta');
   const ws=selectedWarehouses();
   if(target&&!ws.some(w=>w.id===target))throw Error('این انبار در شعبهٔ فعال در دسترس نیست.');
   const warehouse=target||(ws.some(w=>w.id===state.warehouse)?state.warehouse:ws[0]?.id||'');
   if(warehouse!==state.warehouse){
     Object.assign(state,{warehouse,opening:null,importPeople:null,edit:null,contactQuery:'',
       docFilters:{},itemFilters:{},filters:{},selectedItem:'',reportMode:'monthly',
       contacts:[],vocab:[],loans:[],recipes:[],customTypes:[],prefs:null,docsTotal:0});
   }
   state.items=[];
   if(!views().includes(state.view))state.view=views()[0];
   await loadView();
   render();
 }catch(error){
   Object.assign(state,previous);
   const select=el('#warehouse');if(select)select.value=state.warehouse;
   throw error;
 }
}
function updateKind(){
 const kind=el('#kind').value,cost=['purchase','return_in','count'].includes(kind),isLoanBack=loanBack.includes(kind),bom=kind==='bom_issue';
 const linked=el('#loan-label'),loanSelect=linked.querySelector('select'),contact=el('#document-builder [name=contact]'), oldLoan=loanSelect.value;
 linked.hidden=!isLoanBack;loanSelect.required=isLoanBack;loanSelect.disabled=!isLoanBack;
 loanSelect.innerHTML=opt('','انتخاب سند')+state.loans.filter(x=>x.kind===kind.replace('_back','')).map(x=>opt(x.id,number(x.seq)+' · '+x.contact_name,oldLoan)).join('');
 contact.disabled=isLoanBack;contact.required=kind==='loan_in'||kind==='loan_out';
 el('#recipe-label').hidden=!bom;el('#recipe-label select').disabled=!bom;el('#recipe-label select').required=bom;
 el('#recipe-qty-label').hidden=!bom;el('#recipe-qty-label input').disabled=!bom;el('#recipe-qty-label input').required=bom;
 el('#doc-lines').hidden=bom;el('#add-doc-line').hidden=bom;
 const commit=el('#document-builder [name=commit]');if(commit)commit.hidden=kind==='count'&&!state.meta.countReview;
 el('#dest-label').hidden=kind!=='transfer';el('#dest-label select').required=kind==='transfer';el('#dest-label select').disabled=kind!=='transfer';
 el('#doc-note').required=kind==='count';
 el('#ref-title').textContent=kind==='issue'?'شماره پذیرش (در صورت وجود)':'شماره مرجع / فاکتور';
 for(const l of document.querySelectorAll('.line')){
   l.classList.toggle('no-cost',!cost);
   l.querySelector('.price').classList.toggle('hidden',!cost);
   l.querySelector('input[name=cost]').disabled=!cost||bom;
   l.querySelector('input[name=code]').disabled=bom;l.querySelector('input[name=qty]').disabled=bom;
   l.querySelector('input[name=qty]').min=kind==='count'?0:.001;
   l.querySelector('label:nth-child(2) span').textContent=kind==='count'?'مقدار شمارش‌شده':'تعداد';
   l.querySelector('.price span').textContent=kind==='count'?'بهای اضافه، ریال (اختیاری)':'بهای واحد، ریال (اختیاری)';
 }
}
function workbook(name,headers,rows, file,sheetName='گزارش',items,additionalSheet){
 if(!window.XLSX)throw Error('موتور اکسل در دسترس نیست.');
 if(items)rows=rows.map(row=>row.map(cell=>typeof cell==='string'&&cell.length>32767?'برگهٔ نشانی‌ها را ببینید':cell));
 const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet([headers,...rows]);
 if(name!=='الگو')sheet['!autofilter']={ref:sheet['!ref']};
 sheet['!cols']=headers.map(h=>({wch:Math.max(14,Math.min(36,h.length+7))}));
 book.Workbook={Views:[{RTL:true}]};
 XLSX.utils.book_append_sheet(book,sheet,sheetName);
 if(items){
   const bins=items.flatMap(item=>item.locations.map(address=>[item.code,item.name,address]));
   if(bins.length){
     const details=XLSX.utils.aoa_to_sheet([['کد کالا','نام کالا','نشانی'],...bins]);
     details['!cols']=[{wch:22},{wch:38},{wch:56}];
     details['!autofilter']={ref:details['!ref']};
     XLSX.utils.book_append_sheet(book,details,'نشانی‌ها');
   }
 }
 if(additionalSheet){
   const detail=XLSX.utils.aoa_to_sheet([additionalSheet.headers,...additionalSheet.rows]);
   detail['!cols']=additionalSheet.headers.map(h=>({wch:Math.max(14,h.length+6)}));
   detail['!autofilter']={ref:detail['!ref']};
   XLSX.utils.book_append_sheet(book,detail,additionalSheet.name);
 }
 XLSX.writeFile(book,file);
}
function key(raw){return String(raw??'').normalize('NFKC').trim().replace(/[\s\u200c]/g,'').replace(/ك/g,'ک').replace(/ي/g,'ی').toLowerCase()}
async function parseFile(file){
 if(!file?.size||file.size>10*1024*1024)throw Error('فایل قابل‌استفاده نیست یا بیش از ۱۰ مگابایت است.');
 if(!window.XLSX)throw Error('موتور اکسل در دسترس نیست.');
 const book=XLSX.read(await file.arrayBuffer()); const sheet=book.Sheets[book.SheetNames[0]];
 if(!sheet?.['!ref'])throw Error('شیت اول اکسل خالی است.');
 const range=XLSX.utils.decode_range(sheet['!ref']);
 if(range.e.r-range.s.r>1800||range.e.c-range.s.c>60)throw Error('ابعاد فایل فراتر از حد مجاز است.');
 for(const [k,x] of Object.entries(sheet))if(!k.startsWith('!')&&x.f)throw Error('فرمول در فایل ورود موجودی مجاز نیست. مقدار را جایگزین کنید.');
 const [head,...rows]=XLSX.utils.sheet_to_json(sheet,{raw:false,header:1,defval:'',blankrows:true});
 const rawRows=XLSX.utils.sheet_to_json(sheet,{raw:true,header:1,defval:'',blankrows:true}).slice(1);
 const aliases={
  code:['کدفنی','شمارهفنی','کدکالا','code'],name:['نامکالا','شرحکالا','نام','name'],
  unit:['واحد','unit'],qty:['تعداد','مقدار','موجودی','موجودیاولیه','qty'],cost:['بهایواحد','بهایواحدریال','قیمتواحد','بهایواحد(ریال)','cost']
 };
 const findCol=names=>head.findIndex(h=>names.includes(key(h)));
 const cols=Object.fromEntries(Object.entries(aliases).map(([k,a])=>[k,findCol(a)]));
 if(cols.code===-1||cols.qty===-1)throw Error('برای شیت اول ستون‌های «کد فنی» و «تعداد» لازم است.');
 return rows.map((a,n)=>({row:range.s.r+n+2,...Object.fromEntries(Object.entries(cols).map(([k,i])=>[k,i<0?'':(['qty','cost'].includes(k)&&typeof rawRows[n]?.[i]==='number')?rawRows[n][i]:a[i]]))})).filter(row=>['code','qty','name','cost'].some(k=>String(row[k]??'').trim()!==''));
}
async function parseContactsFile(file){
 if(!file?.size||file.size>10*1024*1024||!window.XLSX)throw Error('فایل اکسل قابل استفاده نیست یا بیش از ۱۰ مگابایت است.');
 const book=XLSX.read(await file.arrayBuffer());const sheet=book.Sheets[book.SheetNames[0]];
 if(!sheet?.['!ref'])throw Error('شیت اول اکسل خالی است.');
 const range=XLSX.utils.decode_range(sheet['!ref']);
 if(range.e.r-range.s.r>1500||range.e.c-range.s.c>30)throw Error('حداکثر ۱۵۰۰ سطر و ۳۰ ستون پذیرفته می‌شود.');
 for(const [k,v] of Object.entries(sheet))if(!k.startsWith('!')&&v.f)throw Error('فایل اشخاص باید فقط مقدار، بدون فرمول داشته باشد.');
 const [head,...rows]=XLSX.utils.sheet_to_json(sheet,{raw:false,header:1,defval:'',blankrows:false});
 const get=(r,names)=>{const j=head.findIndex(h=>names.includes(key(h)));return j<0?'':String(r[j]??'').trim();};
 if(!head.some(h=>['نام','نامشخص','name'].includes(key(h))))throw Error('ستون «نام شخص» در فایل وجود ندارد.');
 const typeMap={'تأمینکننده':'supplier','تامینکننده':'supplier','تحویلگیرنده':'recipient','هر دو':'both','هردو':'both',supplier:'supplier',recipient:'recipient',both:'both'};
 return rows.map(r=>({name:get(r,['نام','نامشخص','name']),kind:typeMap[key(get(r,['نوع','نوعشخص','type']))]||'',
   tag:get(r,['برچسب','tag']),phone:get(r,['تلفن','شمارهتلفن','phone']),address:get(r,['نشانی','آدرس','address'])}));
}
async function exportReport(kind){
 if(!state.report)return;
 const r=kind==='ledger'?state.report:await api('report?'+reportParams());
 const monthly=kind==='report'&&state.reportMode==='monthly';
 await api('export',{warehouse:state.warehouse,kind:monthly?'monthly':kind,from:r.from,to:r.to,item:kind==='ledger'?state.selectedItem:undefined});
 const money=state.meta.money;
 const stamp=`${r.from} تا ${r.to}`;
 if(monthly){
   const headers=['کد کالا','شرح کالا','واحد','مانده اول','ورود','خروج','مانده پایان',...money?['ارزش پایان (ریال)']:[]];
   const summary=r.rows.map(i=>[i.code,i.name,i.unit,i.opening,i.in,i.out,i.ending,...money?[i.endingValue??'بدون بهای کامل']:[]]);
   const detail=r.monthly.map(i=>[i.month,i.code,i.name,i.unit,i.opening,i.in,i.out,i.ending,...money?[i.value??'بدون بهای کامل']:[]]);
   return workbook('گردش ماهانه',headers,summary,'گردش ماهانه '+stamp+'.xlsx','جمع‌بندی',null,{name:'ریز ماهانه',headers:['ماه شمسی',...headers],rows:detail});
 }
 if(kind==='ledger'){
  const cols=['شماره سند','تاریخ شمسی','نوع گردش','مرجع','مقدار','مانده','کاربر','توضیحات',...money?['مبلغ گردش (ریال)','ارزش مانده (ریال)']:[]];
  return workbook('کاردکس',cols,r.ledger.map(v=>[v.sequence,pd(v.date),type(v.kind),v.ref,v.qty,v.balance,v.actor,v.note,...money?[v.value??'بدون بها',v.balanceValue??'ناقص']:[]]),'کاردکس '+state.selectedItem+' '+stamp+'.xlsx','کاردکس');
 }
 const cols=kind==='rate'?['کد فنی','نام','واحد','مصرف خالص بازه','مصرف روزانه','مانده پایان بازه','روز پوشش','روز تا تأمین','تعداد پیشنهاد سفارش','حداقل','موجودی فعلی','وضعیت']
 :['کد فنی','نام','گروه','مدل خودروها','نشانی','انقضا','واحد','اول بازه','ورود','خروج','پایان بازه','موجودی فعلی','حداقل','وضعیت',...money?['ارزش ثبت‌شده ورودی','گردش ورودی فاقد بها','ارزش ثبت‌شده خروجی','گردش خروجی فاقد بها','ارزش ماندهٔ پایان','ارزش فعلی','میانگین بهای واحد']:[]];
 const rows=reportRows(r).map(i=>kind==='rate'?[i.code,i.name,i.unit,i.consumed,i.daily,i.ending,i.coverage??'—',r.lead,i.reorder,i.minimum,i.current,i.low?'هشدار کسری':'عادی']:
 [i.code,i.name,i.category,i.models.join('، '),i.location,pd(i.expires),i.unit,i.opening,i.in,i.out,i.ending,i.current,i.minimum,i.low?'هشدار کسری':'عادی',...(money?[i.inValue,i.unknownIn,i.outValue,i.unknownOut,i.endingValue??'ناقص',i.currentValue??'ناقص',i.average??'—']:[])]);
 workbook(kind,cols,rows,(kind==='rate'?'نرخ مصرف ':'گزارش انبار ')+stamp+'.xlsx',kind==='rate'?'نرخ مصرف':'انبار',kind==='rate'?undefined:reportRows(r));
}
let suggestions=[];
function focusAfter(selector){
 requestAnimationFrame(()=>el(selector)?.focus());
}
async function updateCatalog(filters){
 state.itemFilters=filters;await loadView();render();focusAfter('#item-filters [name=q]');
}
function labelLayout(o,modules){
 const {width:w,height:h,padding:p,qty,columns:c,gap:x,rowGap:y,paper,dpi}=o;
 if(!Number.isInteger(qty)||qty<1||qty>1000)throw Error('تعداد لیبل باید بین ۱ تا ۱۰۰۰ باشد.');
 if(![203,300,600].includes(dpi)||!['roll','sheet'].includes(paper)||!Number.isInteger(c)||c<1||c>8||
   ![w,h,p,x,y].every(Number.isFinite)||w<15||w>210||h<10||h>297||p<0||p>12||x<0||x>30||y<0||y>30||h-2*p<9)
   throw Error('ابعاد، فاصله یا حاشیه مناسب نیست. دست‌کم ۹ میلی‌متر ارتفاع مفید لازم است.');
 const sheet=paper==='sheet',span=w*c+x*(c-1);
 const rows=sheet?Math.floor((297+y)/(h+y)):1;
 if(sheet&&(span>210||!rows))throw Error('چیدمان از عرض برگه A4 بیشتر است. تعداد ستون یا عرض را کم کنید.');
 const dots=Math.min(Math.floor((w-2*p)*dpi/25.4/modules),Math.round(dpi/80));
 if(dots<1)throw Error('عرض لیبل برای این بارکد کافی نیست. عرض یا وضوح چاپگر را افزایش دهید.');
 return {dots,barW:dots*modules*25.4/dpi,perPage:c*rows,pages:Math.ceil(qty/(rows*c)),pageW:sheet?210:span,pageH:sheet?297:h,rows};
}
function stockSticker(i,o){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 JsBarcode(svg,i.code,{format:'CODE128',width:1,height:40,displayValue:false,margin:0,marginLeft:10,marginRight:10});
 const modules=parseFloat(svg.getAttribute('width'));
 const g=labelLayout(o,modules);
 svg.setAttribute('viewBox','0 0 '+modules+' 40');
 svg.setAttribute('preserveAspectRatio','none');
 svg.setAttribute('shape-rendering','crispEdges');
 svg.style.width=g.barW+'mm';
 const box=document.createElement('div');
 box.className='stock-sticker';
 box.style.cssText='width:'+o.width+'mm;height:'+o.height+'mm;padding:'+o.padding+'mm';
 const text=(cls,value)=>{const line=document.createElement('div');line.className=cls;line.textContent=value;box.append(line)};
 const useful=o.height-2*o.padding;
 if(o.name&&useful>=14)text('sticker-name',i.name);
 box.append(svg);
 text('sticker-code',i.code);
 if(o.logistics&&i.logistics&&useful>=22)text('sticker-extra',i.logistics);
 if(o.bin&&useful>=19&&itemLocations(i).length)text('sticker-bins',itemLocations(i).join(' · '));
 return {box,g};
}
const labelSizes=['30x20','35x25','40x30','50x25','50x30','60x40','70x50','80x40','100x50','100x150','64x33'];
function labelOptions(panel){
 const val=k=>panel.querySelector('[name="'+k+'"]');
 const num=k=>val(k).value.trim()?Number(kText(val(k).value).replace('٫','.')):NaN;
 return {paper:val('paper').value,qty:num('qty'),width:num('width'),height:num('height'),columns:num('columns'),gap:num('gap'),rowGap:val('paper').value==='roll'?0:num('rowGap'),padding:num('padding'),dpi:num('dpi'),name:val('name').checked,bin:val('bin').checked,logistics:val('logistics').checked};
}
function labelPages(box,o,g){
 const holder=document.createElement('div');holder.id='stock-label-print';
 for(let n=0;n<o.qty;n+=g.perPage){
   const page=document.createElement('div');page.className='stock-label-page';
   page.style.cssText='width:'+g.pageW+'mm;height:'+g.pageH+'mm;grid-template-columns:repeat('+o.columns+','+o.width+'mm);grid-template-rows:repeat('+g.rows+','+o.height+'mm);gap:'+o.rowGap+'mm '+o.gap+'mm';
   for(let j=0;j<Math.min(o.qty-n,g.perPage);j++)page.append(box.cloneNode(true));
   holder.append(page);
 }
 return holder;
}
function showLabels(i,button){
 el('#label-preview')?.remove();el('[data-preview-trigger]')?.removeAttribute('data-preview-trigger');
 button.dataset.previewTrigger='';
 const panel=document.createElement('section');panel.id='label-preview';
 const field=(k,title,val)=>'<label>'+title+'<input type="text" inputmode="'+(['qty','columns'].includes(k)?'numeric':'decimal')+'" dir="ltr" name="'+k+'" value="'+val+'"></label>';
 panel.innerHTML=`<div class="card-title"><h3>چاپ لیبل بارکد</h3>${action('بستن','close-label')}</div>
 <div class="label-layout"><div class="label-fields">
 <label>نوع کاغذ<select name="paper"><option value="roll">رول لیبل‌پرینتر</option><option value="sheet">برگه A4</option></select></label>
 <label>اندازه لیبل (میلی‌متر)<select dir="ltr" name="size">${labelSizes.map(k=>opt(k,k.replace('x',' × '),'50x30')).join('')}${opt('custom','سفارشی')}</select></label>
 ${field('width','عرض (میلی‌متر)',50)}${field('height','ارتفاع (میلی‌متر)',30)}
 ${field('qty','تعداد لیبل',1)}${field('columns','تعداد ستون',1)}
 <label>وضوح چاپگر<select name="dpi" dir="ltr"><option value="203">203 dpi</option><option value="300">300 dpi</option><option value="600">600 dpi</option></select></label>
 ${field('padding','حاشیه داخلی (میلی‌متر)',2)}${field('gap','فاصله ستون‌ها (میلی‌متر)',2)}${field('rowGap','فاصله ردیف‌ها (میلی‌متر)',2)}
 <label class="inline"><input name="name" type="checkbox" checked>نام کالا</label>
 <label class="inline"><input name="logistics" type="checkbox" checked>کد لجستیک</label>
 <label class="inline"><input name="bin" type="checkbox" checked>نشانی</label>
 </div><div class="label-sample"><div class="label-paper"></div><output aria-live="polite"></output>
 <small>مقیاس چاپ ۱۰۰٪، حاشیه صفر و تعداد نسخه در پنجره چاپ ۱ باشد. برای رول، فاصله بین ردیف‌ها را روی چاپگر تنظیم کنید.</small>
 <button class="primary" type="button" data-action="print-label" data-item="${e(i.code)}">چاپ بارکد</button></div></div>`;
 button.closest('.catalog-table').after(panel);
 const get=k=>panel.querySelector('[name="'+k+'"]');
 const draw=ev=>{
   const t=ev?.target,area=panel.querySelector('.label-paper'),note=panel.querySelector('output'),print=panel.querySelector('[data-action=print-label]');
   if(t===get('paper')){
     get('size').value=t.value==='sheet'?'64x33':'50x30';
     get('columns').value=t.value==='sheet'?3:1;
   }
   if((t===get('size')||t===get('paper'))&&get('size').value!=='custom'){
     [get('width').value,get('height').value]=get('size').value.split('x');
   }else if(t===get('width')||t===get('height'))get('size').value='custom';
   const o=labelOptions(panel);
   get('rowGap').closest('label').hidden=o.paper!=='sheet';
   area.replaceChildren();print.disabled=true;
   try{
     const {box,g}=stockSticker(i,o);
     area.append(box);print.disabled=false;
     note.textContent=number(o.qty)+' لیبل · '+number(g.pages)+(o.paper==='sheet'?' برگه':' ردیف رول')+' · \u2066'+number(g.pageW)+' × '+number(g.pageH)+'\u2069 میلی‌متر'+(g.dots*25.4/o.dpi<0.18?' · نوار باریک است، ابتدا یک نمونه را اسکن کنید.':'');
   }catch(err){note.textContent=err.message}
 };
 panel.addEventListener('input',draw);
 panel.addEventListener('change',draw);
 draw();panel.scrollIntoView({block:'nearest'});get('qty').focus({preventScroll:true});
}
async function printLabels(i){
 const o=labelOptions(el('#label-preview'));
 const {box,g}=stockSticker(i,o);
 const holder=labelPages(box,o,g);
 await api('export',{warehouse:state.warehouse,kind:'label',item:i.code,format:'print'});
 const sheet=document.querySelector('link[rel="stylesheet"][href$="/style.css"]')?.sheet;
 if(!sheet)throw Error('شیوه‌نامه چاپ در دسترس نیست. صفحه را دوباره بارگذاری کنید.');
 const index=sheet.insertRule('@page{size:'+g.pageW+'mm '+g.pageH+'mm;margin:0}',sheet.cssRules.length);
 try{
   document.body.append(holder);document.body.classList.add('single-label');
   await document.fonts.ready;
   window.print();
 }finally{
   holder.remove();document.body.classList.remove('single-label');sheet.deleteRule(index);
 }
}


async function act(button){
 const v=button.dataset;
 if(v.action==='close-dialog'){button.closest('dialog').close();return;}
 const target=v.view||v.next||({'person-docs':'documents','dashboard-export':'overview',ledger:'ledger'})[v.action];
 if(target&&!views().includes(target))return notify('دسترسی به این منو مجاز نیست.');
 if(v.action==='stock-menu'){state.navOpen=!state.navOpen;button.setAttribute('aria-expanded',String(state.navOpen));button.closest('.navpane').classList.toggle('nav-open',state.navOpen);return;}
 if(v.view||v.action==='go'){
   state.view=v.view||v.next;state.navOpen=false;
   if(v.filter&&state.view==='overview'){state.reportMode=v.filter;state.filters={}}
   if(state.view==='documents'&&v.action==='go')state.docFilters=v.filter&&v.focus!=='loans'?(stockKinds.includes(v.filter)?{kind:v.filter}:{status:v.filter}):{};
   state.edit=null;
   await loadView();render();
   if(v.focus==='new-item'&&state.meta.post){openItem({});return;}
   if(state.view==='documents'&&state.meta.draft&&v.focus)await openDocument(v.focus==='issue'?'issue':'purchase');
   return;
 }
 if(v.action==='new-doc'){if(state.meta.draft)await openDocument(v.kind);return;}
 if(v.action==='quick-person'){openPerson(null,true);return;}
 if(v.action==='return-loan'){
   const l=state.loans.find(x=>x.id===v.id);
   if(l){await openDocument(l.kind+'_back');el('#loan-label select').value=l.id;el('#doc-lines').innerHTML=l.lines.map(()=>line(el('#kind').value)).join('');
     Array.from(el('#doc-lines').children).forEach((row,i)=>{row.querySelector('[name=code]').value=l.lines[i].code;row.querySelector('[name=qty]').value=l.lines[i].remain;});
     }return;
 }
 if(v.action==='recipe-add'){el('#recipe-lines').insertAdjacentHTML('beforeend',recipeLine());return;}
 if(v.action==='recipe-remove'){if(el('#recipe-lines').children.length>1)button.closest('.recipe-line').remove();return;}
 if(v.action==='choose-warehouse'){if(!selectedWarehouses().some(w=>w.id===v.id))throw Error('برای دیدن این انبار، شعبه را از هدر اصلی تغییر دهید.');await refresh(v.id);return;}
 if(v.action==='report-mode'){const old=state.reportMode;state.reportMode=v.mode;try{await loadView();render();}catch(e){state.reportMode=old;await loadView();render();throw e}return;}
 if(v.action==='doc-preset'||v.action==='doc-kind'){state.docFilters=v.action==='doc-preset'?{status:v.status}:{kind:v.kind};await loadView();render();return;}
 if(v.action==='person-docs'){state.view='documents';state.docFilters={contact:v.id};await loadView();render();return;}
 if(v.action==='contact-template'){
  return workbook('الگو',['نام شخص','نوع','برچسب','تلفن','نشانی'],[['نام نمونه (حذف کنید)','تأمین‌کننده','','','']],'الگوی اشخاص انبار آسمان.xlsx','اشخاص');
 }
 if(v.action==='contact-confirm'){
   const a=state.importPeople;if(!a?.preview?.digest||a.warehouse!==state.warehouse)return;
   const o=await api('contacts-import',{warehouse:state.warehouse,rows:a.rows,digest:a.preview.digest});
   state.importPeople=null;await loadView();render();notify(number(o.count)+' شخص ثبت شد.');return;
 }
 if(v.action==='new-person'||v.action==='contact-edit'){openPerson(state.contacts.find(x=>x.id===v.id));return;}
 if(v.action==='dashboard-export'){state.view='overview';state.filters={};state.reportMode='current';await loadView();render();await exportReport('report');return;}
 if(v.action==='documents-export'){
  const docs=await allDocuments();
  const dates=docs.map(x=>x.date).sort();
  await api('export',{warehouse:state.warehouse,kind:'documents',from:state.docFilters.from||dates[0]||state.meta.today,to:state.docFilters.to||dates.at(-1)||state.meta.today});
  return workbook('اسناد',['سند','تاریخ','نوع','وضعیت','طرف سند','تحویل‌گیرنده','شماره پذیرش یا مرجع','ثبت‌کننده','شرح'],docs.map(d=>[d.seq,pd(d.date),d.display_type||type(d.kind),stateLabel[d.status],d.contact_name,d.receiver,d.ref,d.actor_name,d.note]),'اسناد انبار آسمان.xlsx','اسناد');
 }
 if(v.action==='catalog-export'){
  await api('export',{warehouse:state.warehouse,kind:'catalog'});
  const rows=(await api('items?'+reqParams(state.itemFilters))).items;
  return workbook('کالاها',['کد فنی یا داخلی','لجستیک','نام','گروه','محل','برچسب','واحد','موجودی','حد سفارش','انقضا'],rows.map(i=>[i.code,i.logistics,i.name,i.category,itemLocations(i).join(' | '),i.tag,i.unit,i.current,i.minimum,i.expires?pd(i.expires):'']),'کاتالوگ انبار آسمان.xlsx','کالاها',rows.map(i=>({code:i.code,name:i.name,locations:itemLocations(i)})));
 }
 if(v.action==='print-doc'){
   await allItems();
   const d=state.docs.find(x=>x.id===v.id);
   if(!d)return;
   await api('export',{warehouse:state.warehouse,kind:'documents',from:d.date,to:d.date,format:'print',document:d.id});
   const card=document.createElement('section');card.id='stock-doc-print';
   card.innerHTML=`<h1>${e(d.display_type||type(d.kind))} · سند ${number(d.seq)}</h1>
   <p>${pd(d.date)} · ${e(whName(d.source))}${d.dest?' ← '+e(whName(d.dest)):''} · ${e(stateLabel[d.status])}</p>
   <p>طرف سند: ${e(d.contact_name||'—')} · تحویل‌گیرنده: ${e(d.receiver||'—')} · شماره مرجع: ${e(d.ref||'—')}</p><p>${e(d.note||'')}</p>
   ${table(['کد فنی','نام کالا','تعداد','سریال','یادداشت',...state.meta.money?['بهای واحد ثبت‌شده (ریال)']:[]],d.lines.map(l=>[e(l.code),e(state.items.find(q=>q.code===l.code)?.name||''),number(d.kind==='count'?l.counted:l.qty),e(l.serial||'—'),e(l.note||'—'),...state.meta.money?[number(l.cost)]:[]]))}
   <p class="signatures">ثبت‌کننده: ${e(d.actor_name)} <span>امضای انباردار: ........................</span><span>امضای تحویل‌گیرنده: ........................</span></p>`;
   document.body.append(card);document.body.classList.add('single-doc');
   try{window.print()}finally{card.remove();document.body.classList.remove('single-doc')}
   return;
 }
 if(v.action==='close-label'){el('#label-preview')?.remove();focusAfter('[data-preview-trigger]');return;}
 if(v.action==='label'||v.action==='print-label'){
   const i=state.items.find(x=>x.code===v.item);
   if(!i)return;
   if(!window.JsBarcode)throw Error('موتور چاپ بارکد آماده نیست.');
   if(v.action==='label')showLabels(i,button);
   else await printLabels(i);
   return;
 }
 if(v.action==='print'){
   await api('export',{warehouse:state.warehouse,kind:state.view==='documents'?'documents':'catalog',format:'print'});
   if(state.view==='documents'){
     const docs=await allDocuments(),box=el('#doc-filters').closest('.panel'),template=document.createElement('template');
     template.innerHTML=documents(docs);const sheet=template.content.firstElementChild;
     box.replaceWith(sheet);try{window.print()}finally{sheet.replaceWith(box)}
   }else{
     const list=el('.inventory'),sheet=document.createElement('section');
     sheet.className='inventory';
     const {items}=await api('items?'+reqParams(state.itemFilters));
     sheet.innerHTML=`<h2>فهرست کالاها · ${e(whName(state.warehouse))}</h2>${catalogTable(items)}`;
     list.replaceWith(sheet);try{window.print()}finally{sheet.replaceWith(list)}
   }
   return;
 }
 if(v.action==='ledger'){state.selectedItem=v.item;state.view='ledger';await loadView();render();return;}
 if(v.action==='add-line'){el('#doc-lines').insertAdjacentHTML('beforeend',line(el('#kind').value));return;}
 if(v.action==='remove-line'){if(document.querySelectorAll('.line').length>1)button.closest('.line').remove();return;}
 if(v.action==='clear-items'){await updateCatalog({});return;}
 if(v.action==='new-item'||v.action==='edit-item'){
   if(!state.meta.post||v.action==='edit-item'&&!state.meta.admin)return;
   openItem(v.action==='new-item'?{}:{...state.items.find(i=>i.code===v.item),update:true});return;
 }
 if(v.action==='generate-code'){el('#item-builder [name=code]').value=await internalCode();focusAfter('#item-builder [name=code]');return;}
 if(v.action==='add-location'){el('#locations').insertAdjacentHTML('beforeend',addressRow());focusAfter('#locations .address-row:last-child input');return;}
 if(v.action==='remove-location'){button.closest('.address-row').remove();focusAfter('[data-action=add-location]');return;}
 if(v.action==='select-suggest'){
   const a=suggestions[Number(v.index)];if(!a||!state.meta.post)return;
   openItem({...a});return;
 }
 if(v.action==='download'){await exportReport(v.kind);return;}
 if(v.action==='opening-template'){
   workbook('الگو',['کد فنی','نام کالا','واحد','تعداد','بهای واحد'],[],'الگوی ورود موجودی افتتاحیه آسمان.xlsx','موجودی افتتاحیه');return;
 }
 if(v.action==='confirm-opening'){
   if(!state.opening?.preview?.digest||state.opening.warehouse!==state.warehouse)return;
   const o=state.opening;const result=await api('opening-import',{warehouse:state.warehouse,date:o.date,rows:o.rows,digest:o.preview.digest});
   state.opening=null;await refresh();
   notify(result.duplicate?'این فایل قبلاً ثبت شده است.':`موجودی با سند ${number(result.number)} ثبت شد.`);return;
 }
 if(v.action==='post'){
   if(!window.confirm('این سند قطعی شود و موجودی تغییر کند؟'))return;
   await api('post',{id:v.id});await refresh();notify('سند قطعی شد.');return;
 }
 if(v.action==='cancel'||v.action==='reverse'){
   const reason=window.prompt(v.action==='cancel'?'دلیل لغو پیش‌نویس':'دلیل ثبت سند برگشتی');
   if(!reason?.trim())return;
   await api(v.action,{id:v.id,reason});await refresh();notify(v.action==='cancel'?'پیش‌نویس لغو شد.':'سند برگشتی ثبت شد.');return;
 }
}
async function submit(form,submitter){
 const data=Object.fromEntries(new FormData(form));
 for(const field of form.querySelectorAll('input[data-fa-date]'))data[field.name]=toSystemDate(data[field.name]);
 switch(form.getAttribute('id')){
   case 'doc-filters': state.docFilters=data;await loadView();render();return;
   case 'desk-search':
     if(!views().includes('catalog'))return;
     state.view='catalog';state.edit=null;state.itemFilters=data;await loadView();render();return;
   case 'item-filters':await updateCatalog(data);return;
   case 'contact-filters': state.contactQuery=data.q;render();return;
   case 'contacts-import':{
      const rows=await parseContactsFile(data.file);
      const preview=await api('contacts-preview',{warehouse:state.warehouse,rows});
      state.importPeople={rows,preview,warehouse:state.warehouse,filename:data.file.name};render();return;
   }
   case 'contact-builder':{
     const saved=await api('contact',{...data,warehouse:state.warehouse});
     if(form.dataset.fromDocument==='true'){
       state.contacts.push({...data,id:saved.id,name:data.name.trim(),documents:0});
       el('#document-builder [name=contact]').innerHTML=bookContact(saved.id);
       form.closest('dialog').close();
       focusAfter('#document-builder [name=contact]');
     }else{await loadView();render();focusAfter('[data-action=new-person]');}
     notify('شخص ذخیره شد.');return;
   }
   case 'doctype-builder': await api('doctype',{...data,warehouse:state.warehouse});await loadView();render();notify('نوع سند ذخیره شد.');return;
   case 'recipe-builder':{
     const lines=Array.from(form.querySelectorAll('.recipe-line'),r=>({code:r.querySelector('[name=code]').value,qty:r.querySelector('[name=qty]').value}));
     await api('recipe',{code:data.recipeCode,name:data.recipeName,warehouse:state.warehouse,lines});await loadView();render();notify('محصول ترکیبی ذخیره شد.');return;
   }
   case 'stock-pref': await api('settings',{...data,warehouse:state.warehouse});await loadView();render();notify('تنظیمات ذخیره شد.');return;
   case 'vocab-builder': await api('vocab',{...data,warehouse:state.warehouse});await loadView();render();notify('اطلاعات پایه ذخیره شد.');return;
   case 'filters':
     if(state.view==='ledger')state.selectedItem=data.item;
     state.filters={...state.filters,...Object.fromEntries(Object.entries(data).filter(([k])=>k!=='item'))};
     await loadView();render();return;
   case 'suggest':
     suggestions=(await api('suggest?'+new URLSearchParams({q:data.q}))).items;
     el('#suggestions').innerHTML=table(['کد فنی','کالا','مدل‌ها','انتخاب'],suggestions.map((a,i)=>[e(a.code),e(a.name),e(a.models.slice(0,8).join('، ')),state.meta.post?`<button type="button" data-action="select-suggest" data-index="${i}">انتخاب</button>`:'—']),'پیشنهادی پیدا نشد.');return;
   case 'item-builder':{
     if(!state.meta.multiLocation)throw Error('برای ثبت نشانی‌ها برنامه آسمان را ببندید و دوباره اجرا کنید.');
     if(Number(data.openingQty)>0&&!state.meta.stockWorkspace)throw Error('برای ثبت موجودی اولیه، آسمان را ببندید و START-ASMAN.cmd را دوباره اجرا کنید.');
     if(!data.code.trim()&&!state.edit?.update)data.code=form.elements.code.value=await internalCode();
     const locations=new FormData(form).getAll('location').map(x=>x.trim()).filter(Boolean);
     delete data.location;
     const saved=await api('item',{...data,locations,warehouse:state.warehouse,update:Boolean(state.edit?.update)});
     form.closest('dialog').close();
     state.edit=null;state.itemFilters={q:saved.item.code};
     try{await refresh();}catch{throw Error('کالا ذخیره شد. برای دیدن کالا در فهرست، صفحه را تازه کنید.');}
     if(submitter?.name==='next')openItem({});else focusAfter('[data-action=new-item]');notify('کالا ذخیره شد.');return;
   }
   case 'document-builder':{
     const lines=Array.from(form.querySelectorAll('.line'),l=>Object.fromEntries([...l.querySelectorAll('input:not(:disabled)')].map(i=>[i.name==='lineNote'?'note':i.name,i.value])));
     const commit=submitter?.name==='commit';
     if(!state.meta.stockWorkspace)throw Error('برای صدور سند با فرم جدید، پنجرهٔ اجرای آسمان را ببندید و START-ASMAN.cmd را دوباره اجرا کنید.');
     const saved=await api('document',{...data,source:state.warehouse,lines,commit,requestId:form.dataset.requestId});
     form.closest('dialog').close();
     state.docFilters={};
     try{await refresh();}catch{throw Error('سند '+number(saved.document.seq)+' ثبت شد. برای دیدن فهرست به‌روز، صفحه را تازه کنید.');}
     focusAfter('[data-action=new-doc]');notify(commit?'سند قطعی و موجودی به‌روز شد.':'پیش‌نویس ثبت شد.');return;
   }
   case 'warehouse-builder':{
     const b=await api('warehouse',data);try{await refresh(b.warehouse.id)}catch{throw Error('انبار ساخته شد. برای دیدن آن صفحه را دوباره بارگذاری کنید.');}notify('انبار ساخته شد.');return;
   }
   case 'opening-form':{
     const rows=await parseFile(data.file);
     const preview=await api('opening-preview',{warehouse:state.warehouse,date:data.date,rows});
     state.opening={rows,preview,date:data.date,warehouse:state.warehouse,filename:data.file.name};
     render();return;
   }
 }
}
let busy=false,activeControl=null;
async function lock(button,callback){
 if(busy)return;
 const previousView=state.view;
 activeControl=button||document.activeElement;
 busy=true;root.inert=true;root.classList.add('loading');
 try{if(button)button.disabled=true;await callback();
   if(stockEmbedded&&previousView!==state.view)window.parent.postMessage({asmanStockView:state.view},location.origin);
 }
 catch(error){const alert=Array.from(root.querySelectorAll('dialog[open] .dialog-error')).at(-1);if(alert){alert.textContent=error.message;alert.hidden=false;}else notify(error.message);}
 finally{activeControl=null;busy=false;root.inert=false;root.classList.remove('loading');if(button)button.disabled=false;}
}
root.addEventListener('click',ev=>{
 const central=ev.target.closest('a[data-stock-central]');
 if(central&&window.parent!==window){ev.preventDefault();window.parent.postMessage({asmanStockNavigation:central.dataset.stockCentral},location.origin);return;}

 const b=ev.target.closest('button[data-action],button[data-view]');if(!b)return;
 ev.preventDefault();lock(b,()=>act(b));
});
root.addEventListener('submit',ev=>{ev.preventDefault();lock(ev.submitter,()=>submit(ev.target,ev.submitter));});
function invalidatePreview({target}){
 if(target.form?.id==='opening-form'&&state.opening){
   state.opening=null;el('#opening-preview')?.remove();
 }
 if(target.form?.id==='contacts-import'&&state.importPeople){
   state.importPeople=null;el('#contacts-preview')?.remove();
 }
}
root.addEventListener('input',ev=>{
 invalidatePreview(ev);
 if(ev.target.matches('#doc-lines [name=code]')){
   const item=state.items.find(i=>kText(i.code)===kText(ev.target.value));
   ev.target.closest('label').querySelector('.line-unit').textContent=item?item.name+' · '+number(item.current)+' '+item.unit:'';
 }
});
root.addEventListener('change',ev=>{
 invalidatePreview(ev);
 if(ev.target.id==='direction')setDirection(ev.target.value);
 if(ev.target.id==='doc-type-choice')selectDocType(ev.target.value);
 if(ev.target.id==='warehouse'){
   const id=ev.target.value;lock(null,()=>refresh(id));
 }
});
refresh().catch(error=>{root.removeAttribute('aria-busy');root.innerHTML=`<p class="error">${e(error.message)}</p>`});
