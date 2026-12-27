'use strict';
const q=id=>document.getElementById(id);
const fa=n=>Number(n).toLocaleString('fa-IR');
const request=async(url,params)=>{const r=await fetch(url,params);const j=await r.json();if(!r.ok)throw Error(j.error||'عملیات انجام نشد.');return j;};
const branch=()=>q('branch').value;
let pending=null,active='',viewable=false,availableViews=[];
let reportRange={from:'',to:''};
const forBranch=url=>url+'?'+new URLSearchParams({branch:branch(),...(url.includes('/view/')?reportRange:{})});
const normDay=value=>AsmanDay.normalize(value);
function changeRange(){
 const form=q('report-range'),start=form.elements.from.value.trim(),end=form.elements.to.value.trim(),from=normDay(start),to=normDay(end);
 if(start&&!from||end&&!to||from&&to&&from>to){q('range-status').textContent='تاریخ‌ها را به ترتیب و به شکل سال/ماه/روز وارد کنید.';return;}
 reportRange={from,to};q('range-status').textContent=(from||'ابتدا')+' تا '+(to||'انتهای داده‌ها')+' · تاریخ ترخیص پرونده / تماس نظرسنجی';
 for(const key of engines)q(key).removeAttribute('src');if(active)switchView(active);
}
q('report-range').onsubmit=e=>{e.preventDefault();changeRange()};
q('clear-range').onclick=()=>{q('report-range').reset();changeRange()};
q('close-upload').onclick=()=>q('upload').close();
q('open-upload').onclick=()=>{if(!q('open-upload').disabled&&!q('upload').open)q('upload').showModal()};

// Both sets of reports read the same branch's case bank. Keep each section's
// filters and selected records alive when moving between charts and tables.
const sections=[
 ['overview','نمای کلی','تحلیل عملکرد','خلاصهٔ دوره'],
 ['cases','پرونده‌ها','بررسی پرونده','ردگیری و خروجی اکسل'],
 ['complaints','شکایات','تحلیل شکایات','جدول و خروجی اکسل'],
 ['followups','پیگیری‌ها',null,'سوابق پیگیری'],
 ['actions','اقدامات اصلاحی','تحلیل اقدامات','جدول و خروجی اکسل'],
 ['roots','علل ریشه‌ای','تحلیل علت‌ها','جدول و خروجی اکسل'],
 ['staff','کارنامه مسئولین',null,'کارنامه مسئولین'],
 ['survey','نظرسنجی مشتریان','نظرسنجی پنج‌امتیازی',null],
 ['quality','کیفیت داده‌ها','کیفیت داده‌ها',null]
];
const engines=['asia','v4'];
let section='overview',engine='asia',caseViews=[];
function modes(row){return engines.filter((key,i)=>caseViews.includes(key)&&row[i+2]);}
function control(container,label,value,action){
 const button=add(container,'button',label);
 button.type='button';button.value=value;button.onclick=action;
 return button;
}
function updateControls(){
 const row=sections.find(r=>r[0]===section),choices=modes(row);
 for(const b of q('dashboard-sections').children)b.setAttribute('aria-pressed',String(b.value===section));
 const box=q('dashboard-modes');box.replaceChildren();box.hidden=choices.length<2;
 for(const key of choices){
  const button=control(box,row[2+engines.indexOf(key)],key,()=>openSection(section,key,true));
  button.setAttribute('aria-pressed',String(key===engine));
 }

}
function applySection(frame){
 const doc=frame.contentDocument,api=frame.contentWindow?.caseDashboard;
 if(!api||active!=='dissatisfaction'||frame.id!==engine)return;
 const button=doc.querySelector('[data-tab="'+section+'"]');
 if(button&&!button.classList.contains('active'))button.click();
}
function openSection(key,source,focusMode=false){
 const choices=modes(sections.find(row=>row[0]===key));
 section=key;engine=choices.includes(source)?source:choices[0];
 updateControls();
 if(focusMode)q('dashboard-modes').querySelector('[aria-pressed=true]')?.focus();
 for(const id of engines)q(id).hidden=id!==engine;
 const frame=q(engine);
 if(!frame.hasAttribute('src'))frame.src=forBranch('/modules/reports/view/'+engine)+'&dashboard=1';
 else applySection(frame);
}
for(const key of engines){
 const frame=q(key);
 frame.addEventListener('load',()=>{
  const doc=frame.contentDocument;
  if(!frame.contentWindow?.caseDashboard)return;
  const nav=doc.querySelector(key==='asia'?'.nav':'.tabs');
  // Internal drill-downs can select the case list from a chart or staff card.
  new MutationObserver(()=>{
   if(frame.hidden||active!=='dissatisfaction')return;
   const next=nav.querySelector('.active')?.dataset.tab;
   if(next!==section&&sections.some(row=>row[0]===next&&modes(row).includes(key))){
    section=next;updateControls();
   }
  }).observe(nav,{subtree:true,attributes:true,attributeFilter:['class']});
  applySection(frame);
 });
}

function resetDashboard(){
 for(const key of engines)q(key).removeAttribute('src');
 section='overview';engine=caseViews[0];
}
function switchView(name){
 if(!viewable||!branch()||!availableViews.includes(name))return;
 active=name;
 for(const b of q('views').querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String(b.dataset.view===active));
 const unified=name==='dissatisfaction';
 q('dissatisfaction').hidden=!unified;q('report').hidden=unified;q('placeholder').hidden=true;
 if(unified)openSection(section,engine);
 else {
  for(const key of engines)q(key).hidden=true;
  q('report').src=forBranch('/modules/reports/view/'+name);
 }
}
function reset(){
 pending=null;
 q('review').hidden=true;
 q('result').textContent='';
 q('conflicts').replaceChildren();
}
function add(parent,k,t){
 const e=document.createElement(k);
 e.textContent=t;
 parent.append(e);
 return e;
}
q('workbook').addEventListener('change',reset);
q('branch').addEventListener('change',()=>{reset();resetDashboard();if(active)switchView(active);});
q('views').addEventListener('click',e=>{const b=e.target.closest('button[data-view]');if(b)switchView(b.dataset.view);});
q('preview').addEventListener('click',async()=>{
 const file=q('workbook').files[0];
 reset();
 if(!file||!branch()){q('result').textContent='شعبه و فایل اکسل را انتخاب کنید.';return;}
 if(file.size>25e6){q('result').textContent='حداکثر حجم ورودی ۲۵ مگابایت است.';return;}
 const start=branch();
 q('preview').disabled=true;q('result').textContent='در حال تطبیق رکوردها…';
 try{
  const x=await request(forBranch('/api/reports/preview'),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file});
  if(start!==branch()||q('workbook').files[0]!==file)return;
  pending=x;
  q('result').textContent='ساختار فایل شناسایی شد: '+x.found.join('، ');
  q('counts').textContent=`جدید: ${fa(x.added)} | تغییرکرده: ${fa(x.updated)} | بدون تغییر: ${fa(x.same)} | نیازمند تصمیم: ${fa(x.conflicts.length)} | فاقد پروندهٔ اصلی: ${fa(x.orphan)}`;
  q('review').hidden=false;
  if(x.conflicts.length){
   add(q('conflicts'),'p','ردیف‌های مبهم ثبت نمی‌شوند، مگر اینکه اضافه‌کردن یا جایگزینی یک مورد موجود را صریحاً انتخاب کنید.');
   const items=add(q('conflicts'),'div','');
   AsmanList.nodes(items,x.conflicts,c=>{
    const row=document.createElement('article');
    row.className='collision';
    add(row,'strong',c.kind+' | شماره پیگیری '+c.tracking+' | ردیف '+fa(c.row));
    add(row,'p','ورودی: '+(c.imported||'—'));
    const select=add(row,'select','');
    select.dataset.index=c.i;
    select.setAttribute('aria-label','تصمیم ردیف '+c.row);
    for(const [id,title] of [['skip','ثبت نشود'],['add','ردیف مستقل اضافه شود'],...c.choices.map(ch=>[ch.id,'جایگزین شود: '+(ch.summary||'رکورد موجود')])]){
     const op=add(select,'option',title);op.value=id;
    }
    const list=add(row,'details','');add(list,'summary','متن رکوردهای موجود');
    const choices=add(list,'div','');
    AsmanList.nodes(choices,c.choices,(ch,i)=>{const entry=document.createElement('p');entry.textContent=fa(i+1)+' · '+ch.summary;return entry});
    return row;
   });
  }
 }catch(e){if(start===branch())q('result').textContent=e.message;}finally{q('preview').disabled=false;}
});
q('commit').addEventListener('click',async()=>{
 if(!pending)return;
 const from=branch(),choices=Object.fromEntries([...q('conflicts').querySelectorAll('select')].map(e=>[e.dataset.index,e.value]));
 q('preview').disabled=q('commit').disabled=true;
 try{
  const r=await request(forBranch('/api/reports/commit'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:pending.token,choices})});
  if(from!==branch())return;
  reset();
  q('result').textContent=`ثبت شد: ${fa(r.added)} جدید، ${fa(r.updated)} به‌روزرسانی، ${fa(r.unchanged)} بدون تغییر، ${fa(r.skipped+r.orphan)} ثبت‌نشده.`;
  resetDashboard();if(active)switchView(active);
 }catch(e){q('result').textContent=e.message;}finally{q('preview').disabled=q('commit').disabled=false;}
});
request('/api/reports/config').then(x=>{
 q('branch').replaceChildren();
 if(!x.branches.length){
  q('branch').disabled=true;
  q('info').textContent='شعبه‌ای در دسترسی شما نیست. از مدیر ارشد بخواهید شعبه تعریف یا به حساب شما اضافه کند.';
  return;
 }
 for(const b of x.branches){const o=add(q('branch'),'option',b.name??b.id);o.value=b.id;}
 const options=new URLSearchParams(location.search),requested=options.get('branch');
 if(x.branches.some(b=>b.id===requested))q('branch').value=requested;
 if(window.parent!==window&&options.get('shell')==='1'){
   q('branch-box').hidden=true;q('views').hidden=true;
 }
 q('open-upload').disabled=!x.canImport;q('open-upload').hidden=!x.canImport||options.get('shell')==='1';viewable=true;
 const rights=x.menus||['asia','v4','9117'];
 caseViews=engines.filter(key=>rights.includes(key));
 availableViews=[...(caseViews.length?['dissatisfaction']:[]),...(rights.includes('9117')?['9117']:[])];
 for(const row of sections.filter(row=>modes(row).length)){
  control(q('dashboard-sections'),row[1],row[0],()=>openSection(row[0],engine));
 }
 for(const b of q('views').querySelectorAll('[data-view]'))b.hidden=!availableViews.includes(b.dataset.view);
 q('report-range').hidden=!availableViews.length;if(availableViews.length)switchView(availableViews[0]);else {if(x.canImport)q('open-upload').click();q('placeholder').hidden=true;}document.body.dataset.ready='1';
}).catch(e=>{q('info').textContent=e.message;});
