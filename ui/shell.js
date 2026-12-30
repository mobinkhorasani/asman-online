'use strict';
const q=s=>document.querySelector(s), id=s=>document.getElementById(s);
const create=(tag,txt,c)=>{const a=document.createElement(tag);if(txt!==undefined)a.textContent=txt;if(c)a.className=c;return a};
const catalog={
 'booking-dealer':['/modules/booking?view=dealer','نوبت‌دهی','calendar-days'],
 'booking-customer':['/modules/booking?view=customer','نوبت‌دهی مشتری','calendar-plus'],
 'vehicle':['/modules/vehicle','خودرو متوقف','car-front'],
 'parts':['/modules/parts','قطعه‌یاب','search'],
 'stock':['/modules/stock','انبارداری','warehouse'],
 'reports':['/modules/reports','مرکز گزارش','chart-column'],
 'users':['','کاربران و شعب','users'],
 'audit':['','رصد عملیات','activity'],
};
let requestedAuditModule='', session=null, active='', staff=null;
const fmt=new Intl.NumberFormat('fa-IR');
const dt=new Intl.DateTimeFormat('fa-IR',{dateStyle:'short',timeStyle:'short',timeZone:'Asia/Tehran'});
const available=k=>session?.modules?.includes(k);
const firstModule=()=>Object.keys(catalog).find(available)||'';
const unbookedHash='#booking-dealer/unbookedRequests';
const reviewHash='#booking-dealer/issueReview';
const pathTab=()=>[unbookedHash,reviewHash].includes(location.hash)?'booking-dealer':Object.hasOwn(catalog,location.hash.slice(1))?location.hash.slice(1):firstModule();
function restoreRoute(){
 const tab=pathTab();
 const managed=tab==='booking-dealer'&&allowedLeaf(tab,'management');
 const section=tab==='booking-dealer'&&location.hash===reviewHash&&allowedLeaf(tab,'issueReview')?'issueReview':managed&&location.hash===unbookedHash?'unbookedRequests':managed&&['unbookedRequests','issueReview'].includes(sectionName)?'management':'';
 activate(tab,false,section);
}
async function req(p,x){const r=await fetch(p,x===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(x)});let d;try{d=await r.json()}catch{throw Error('پاسخ برنامه قابل خواندن نیست.')};if(!r.ok)throw Error(d.error||'عملیات انجام نشد.');return d;}
function error(e){const el=id('error');el.textContent=e.message;el.hidden=false}
function clearError(){id('error').hidden=true}
function navLabel(node,name,icon){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('class','nav-icon');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');
 const use=document.createElementNS(svg.namespaceURI,'use');use.setAttribute('href','#nav-'+icon);svg.append(use);
 node.append(svg,document.createTextNode(name));return node;
}
function navBtn(k,name=catalog[k][1],icon=catalog[k][2]){
 const button=create('button',undefined,'nav-btn side-nav-button');button.type='button';button.dataset.tab=k;
 return navLabel(button,name,icon);
}
const trees={
 'booking-dealer':[['management','داشبورد مدیریت','layout-dashboard'],['unbookedRequests','نوبت‌های از دست رفته','calendar-x'],['issueReview','بررسی ایرادهای ناشناخته','list-checks'],['appointments','مدیریت نوبت‌ها','calendar-check'],['legacyHistory','سوابق سیستم قبلی','history'],['gate','حراست و ورود خودرو','shield-check'],['messageSettings','تنظیمات پیام','settings-2'],['messages','سوابق پیام','messages-square'],['blocklist','فهرست مسدودی','ban'],['settings-group','تنظیمات','settings',[['settings','تنظیمات شعبه','store'],['activities','شرح فعالیت‌ها','list-checks'],['vehicles','فهرست خودروها و برندها','car'],['receptionists','تخصیص پذیرشگر','user-round-check']]]],
 'booking-customer':[['start','ثبت و مدیریت نوبت','calendar-plus']],
 vehicle:[['active','پرونده‌های فعال','folder-open',null,`button[onclick="setView('active')"]`],['archive','بایگانی','archive',null,`button[onclick="setView('archive')"]`],['import','ورود پذیرش از اکسل','file-input',null,`button[onclick="openImport()"]`],['report','گزارش فعالیت‌ها','chart-column',null,`button[onclick="showReports()"]`],['kpi','عملکرد مسئولان','gauge',null,`button[onclick="showKpi()"]`],['approvals','تأیید قطعات','badge-check',null,`button[onclick="showApprovals()"]`],['reject','قطعات ردشده','circle-x',null,`button[onclick="showRejectedParts()"]`]],
 parts:[['search','جست‌وجوی قطعات','search',null,'#rotationSearchBtn'],['rotation','تحلیل گردش و پیشنهاد خرید','chart-no-axes-combined',null,'#rotationViewBtn'],['basePrices','فایل قیمت پایه','file-input',null,'#basePriceOpen'],['upload','بارگذاری موجودی','upload',null,'#menuUploadBtn'],['aliases','اتصال کدهای جانشین','link',null,'#rotationAliasBtn'],['backup','دریافت پشتیبان','download',null,'#inventoryBackup']],
 stock:[['desk','داشبورد انبار','layout-dashboard'],['catalog','کالاها','package'],['documents','اسناد','files'],['overview','مرکز گزارش‌های انبار','chart-column'],['ledger','کاردکس کالا','book-open'],['contacts','اشخاص','contact'],['settings-group','تنظیمات انبار','settings',[['settings','اطلاعات پایه','database'],['opening','ورود موجودی اولیه','package-plus'],['prefs','تنظیمات','sliders-horizontal'],['audit','تاریخچهٔ انبار','history'],['users','کاربران و دسترسی','users']]]],
 reports:[['asia','تحلیل نارضایتی · نمودارها و نظرسنجی','chart-pie'],['v4','تحلیل نارضایتی · کارنامه و جداول خروجی','table'],['9117','رضایت خدمات ۹۱۱۷','chart-column'],['upload','ورود فایل اکسل','file-input']]
};
const allowedBooking={
 senior:['management','appointments','gate','messageSettings','messages','blocklist','settings','activities','issueReview','vehicles','receptionists'],
 manager:['management','appointments','gate','messageSettings','messages','settings','activities','issueReview','receptionists'],
 supervisor:['management','appointments','gate','messages'],
 technical:['activities'],reception_operator:['appointments','gate'],reception_specialist:['appointments','gate','issueReview'],customer_care:['appointments','messages'],gate:['gate']
};
let bookingTabs=null,customerEligible=null,globalBranch='',sectionName='';
const expanded=new Set();
const dashboardLeaf=['dissatisfaction','داشبورد تحلیل نارضایتی','chart-pie'];
const reportNavigation=[dashboardLeaf,...trees.reports.filter(([key])=>key!=='asia'&&key!=='v4')];
const permissionLeaf=(k,key)=>k==='booking-dealer'&&key==='unbookedRequests'?'management':k==='parts'&&key==='basePrices'?'upload':key;
function allowedLeaf(k,key){
 const menus=session?.user?.menus;
 if(!menus)return true;
 if(k==='reports'&&key===dashboardLeaf[0])return menus.includes('reports:asia')||menus.includes('reports:v4');
 return menus.includes(k+':'+permissionLeaf(k,key));
}
function filterTree(k,items){
 const role=session?.user?.role;
 return items.filter(([key,_l,_i,items])=>{
  if(items)return filterTree(k,items).length>0;
  if(k==='booking-dealer'&&key==='legacyHistory'){
   const allowed=bookingTabs||allowedBooking[role]||[];
   return ['appointments','gate'].some(t=>allowed.includes(t)&&(!session?.user?.menus||session.user.menus.includes(k+':'+t)));
  }
  if(!allowedLeaf(k,key))return false;
  if(k==='booking-dealer')return (bookingTabs||allowedBooking[role]||[]).includes(permissionLeaf(k,key));
  if(k==='vehicle'&&['kpi','approvals','reject'].includes(key))return role==='senior';
  if(k==='vehicle'&&['import','archive','report'].includes(key))return ['senior','manager','supervisor'].includes(role);
  if(k==='parts'&&['upload','basePrices','aliases'].includes(key))return ['senior','manager','warehouse'].includes(role);
  if(k==='stock'&&['audit','users'].includes(key))return role==='senior';
  if(k==='stock'&&key==='opening')return ['senior','manager','warehouse'].includes(role);
  if(k==='reports'&&key==='upload')return ['senior','manager','customer_care'].includes(role);
  return true;
 });
}
function branchOptions(){
 const el=id('global-branch'),known=session?.branches||[];
 if(!known.some(b=>b.id===globalBranch))globalBranch=known[0]?.id||'';
 const marked=active==='booking-customer'&&Array.isArray(customerEligible)?new Set(customerEligible):null;
 el.replaceChildren(...known.map(b=>{const o=new Option(b.name,b.id,false,b.id===globalBranch);o.disabled=!!marked&&!marked.has(b.id);return o;}));
 if(!known.length)el.append(new Option('بدون شعبهٔ مجاز',''));
 el.disabled=!known.length;
}
function menuGroup(key,name,icon,content,nested=false){
 const group=create('details',undefined,nested?'side-tree tree-inner':'side-tree');
 group.dataset.group=key;
 group.open=expanded.has(key);
 group.addEventListener('toggle',()=>{
  if(!group.isConnected)return;
  if(group.open)expanded.add(key);else expanded.delete(key);
 });
 group.append(navLabel(create('summary'),name,icon),content);
 return group;
}
function drawTree(k,items){
 const body=create('div',undefined,'tree-leaves');
 for(const [key,name,icon,kids] of filterTree(k,items)){
  if(kids){body.append(menuGroup(k+':'+key,name,icon,drawTree(k,kids),true));continue;}
  const button=navBtn(k,name,icon);button.dataset.section=key;
  if(k===active&&key===sectionName)button.setAttribute('aria-current','page');
  body.append(button);
 }
 return body;
}
function updateNav(){
 const nav=id('side-nav'), groups=[];
 const focused=document.activeElement;
 const previous=nav.contains(focused)?focused:null;
 const scroll=nav.scrollTop;
 const dealer=available('booking-dealer'), customer=available('booking-customer')&&allowedLeaf('booking-customer','start');
 if(dealer||customer){
  const body=dealer?drawTree('booking-dealer',trees['booking-dealer']):create('div',undefined,'tree-leaves');
  if(customer){
   const button=navBtn('booking-customer');button.dataset.section='start';body.prepend(button);
  }
  groups.push(menuGroup('booking-dealer',catalog['booking-dealer'][1],catalog['booking-dealer'][2],body));
 }
 for(const k of ['vehicle','parts','stock','reports'].filter(available)){
  groups.push(menuGroup(k,catalog[k][1],catalog[k][2],drawTree(k,k==='reports'?reportNavigation:trees[k])));
 }
 nav.replaceChildren();
 if(groups.length)nav.append(create('p','عملیات خدمات','side-caption'),...groups);
 nav.append(create('p','مدیریت سامانه','side-caption'));
 if(available('audit'))nav.append(navBtn('audit'));
 const settings=create('div',undefined,'tree-leaves');
 if(available('users'))settings.append(navBtn('users'));
 settings.append(passwordButton);
 nav.append(menuGroup('general-settings','تنظیمات کلی','settings',settings));
 const first=Array.from(nav.querySelectorAll('[data-tab]')).find(b=>b.dataset.tab===active);
 for(const button of nav.querySelectorAll('[data-tab]')){
  const current=button.dataset.tab===active&&(!button.dataset.section||button.dataset.section===sectionName||(!sectionName&&button===first));
  if(current)button.setAttribute('aria-current','page');
 }
 if(previous){
  const replacement=Array.from(nav.querySelectorAll('button,summary')).find(el=>
   previous.id ? el.id===previous.id : previous.tagName==='SUMMARY'
    ? el.tagName==='SUMMARY'&&el.parentElement.dataset.group===previous.parentElement.dataset.group
    : el.dataset.tab===previous.dataset.tab&&el.dataset.section===previous.dataset.section);
  (replacement||id('menu-toggle')).focus({preventScroll:true});
 }
 nav.scrollTop=scroll;
}
function listAll(items){return items.flatMap(x=>x[3]?[x,...listAll(x[3])]:[x])}
function isBooking(k){return k.startsWith('booking-')}
function frameFor(k,branch=globalBranch){const f=id('frames');return [...f.children].find(x=>x.dataset.module===k&&(isBooking(k)||x.dataset.branch===branch));}
function linkFor(k,section='',embedded=true){
 const url=catalog[k][0];if(!url)return '';
 const u=new URL(url,location.origin);if(globalBranch)u.searchParams.set('branch',globalBranch);
 if(embedded)u.searchParams.set('shell','1');
 if(section&&isBooking(k)){
  u.searchParams.set('nav',permissionLeaf(k,section));
  if(k==='booking-dealer'&&section==='unbookedRequests')u.searchParams.set('panel',section);
 }
 return u.pathname+u.search;
}
function applySection(f,k,section){
 if(!section)return;
 if(isBooking(k)){
  if(k==='booking-dealer'&&!f.dataset.bookingReady)f.dataset.pendingSection=section;
  f.contentWindow?.postMessage({asmanShellNavigate:section},location.origin);
  return;
 }
 const doc=f.contentDocument,w=f.contentWindow;
 if(!doc||!w)return;
 if(k==='stock'){doc.querySelector('#stock-nav-tabs [data-view="'+section+'"]')?.click();return;}
 if(k==='reports'){
  if(section==='upload'){doc.querySelector('#open-upload:not(:disabled)')?.click();}
  else {
   const upload=doc.querySelector('#upload[open]');if(upload)upload.close();
   doc.querySelector('#views [data-view="'+section+'"]')?.click();
  }
  return;
 }
 const match=listAll(trees[k]||[]).find(x=>x[0]===section),el=match?.[4]&&doc.querySelector(match[4]);
 if(!el||el.disabled)return;
 if(k==='parts'&&section==='backup'&&el.hidden){error(new Error('برای این شعبه هنوز موجودی قطعات بارگذاری نشده است.'));return;}
 if(k==='vehicle'&&(el.hidden||el.classList.contains('hidden')))return;
 el.click();
}
const narrowMenu=matchMedia('(max-width:1000px)');
function setMenu(open){
 const toggle=id('menu-toggle'),side=id('side');
 const restoreFocus=document.activeElement===toggle||(!open&&side.contains(document.activeElement));
 const host=open?side.querySelector('.side-head'):q('.top-start');
 side.hidden=!open;
 if(toggle.parentElement!==host)host.prepend(toggle);
 const overlay=open&&narrowMenu.matches;
 id('work').inert=overlay;
 q('.top').inert=overlay;
 id('skip-work').inert=overlay;
 if(overlay){side.setAttribute('role','dialog');side.setAttribute('aria-modal','true');}
 else{side.removeAttribute('role');side.removeAttribute('aria-modal');}
 toggle.setAttribute('aria-expanded',String(open));
 toggle.setAttribute('aria-label',open?'بستن منوی اصلی':'باز کردن منوی اصلی');
 id('desktop').classList.toggle('menu-open',open);
 id('shade').hidden=!open;
 if(restoreFocus||overlay)toggle.focus({preventScroll:true});
}
function measure(){document.documentElement.style.setProperty('--top-height',id('desktop').querySelector('.top').offsetHeight+'px')}
function activate(k,push=true,requested=''){
 if(!Object.hasOwn(catalog,k)||!available(k)){k=firstModule();requested='';}
 if(trees[k]){
   const navigation=k==='reports'?reportNavigation:trees[k];
   const visibleLeaves=items=>filterTree(k,items).flatMap(row=>row[3]?visibleLeaves(row[3]):[row]);
   const leaves=visibleLeaves(navigation);
   if(requested&&!leaves.some(x=>x[0]===requested))return;
   if(!requested&&(active!==k||!sectionName)){
    const first=leaves.find(row=>row[0]!=='legacyHistory');
    if(first&&(isBooking(k)||k==='reports'||first[0]!==navigation[0][0]))requested=first[0];
   }
 }
 const old=active;
 if(old==='audit'&&k!==old)stopAudit();
 active=k;if(old!==k)branchOptions();clearError();const fr=id('frames'), raw=catalog[k]?.[0];
 if(requested)sectionName=requested;else if(old!==k)sectionName='';
 let show=frameFor(k);
 id('no-modules').hidden=!!k;
 ['users','audit'].forEach(x=>{id(x).hidden=x!==k});
 if(raw&&!show){
   const f=create('iframe');f.src=linkFor(k,sectionName);f.title=catalog[k][1];f.dataset.module=k;f.dataset.branch=globalBranch;
   f.addEventListener('load',()=>{
     if(f.dataset.module!==active||f.hidden)return;
     // Static embedded modules can navigate to their vetted local controls without loading another app.
     if(!isBooking(k)&&sectionName){let tries=0;const section=sectionName;const timer=setInterval(()=>{
       if(++tries>20||active!==k||section!==sectionName){clearInterval(timer);return;}
       const d=f.contentDocument;
       if(d&&(k==='stock'?d.querySelector('#stock-nav-tabs'):k==='reports'?d.body?.dataset.ready==='1':d.readyState==='complete')){clearInterval(timer);applySection(f,k,section);}
     },70);}
   });
   fr.append(f);show=f;
 }else if(show){
   if(isBooking(k))show.contentWindow?.postMessage({asmanShellBranch:globalBranch},location.origin);
   if(requested)applySection(show,k,requested);
 }
 for(const f of fr.children)f.hidden=f!==show;

 if(k==='users')expanded.add('general-settings');
 else if(trees[k]){
  expanded.add(isBooking(k)?'booking-dealer':k);
  const parent=trees[k].find(row=>row[3]?.some(child=>child[0]===sectionName));
  if(parent)expanded.add(k+':'+parent[0]);
 }
 updateNav();
 const targetHash=k==='booking-dealer'&&sectionName==='issueReview'?reviewHash:k==='booking-dealer'&&sectionName==='unbookedRequests'?unbookedHash:'#'+k;
 if(push&&location.hash!==targetHash)history.pushState(null,'',targetHash);
 if(!push&&k&&location.hash&&location.hash!==targetHash)history.replaceState(null,'',targetHash);
 if(!k&&location.hash)history.replaceState(null,'',location.pathname+location.search);
 if(k==='users')openUsers().catch(error);
 if(k==='audit')openAudit().catch(error);
}
function changeBranch(next){
 if(!session?.branches?.some(x=>x.id===next)||next===globalBranch)return;
 globalBranch=next;branchOptions();activate(active,false,sectionName);
}
id('global-branch').addEventListener('change',e=>changeBranch(e.target.value));
async function refresh(){
 session=await req('/shell/session');if(session.user?.role==='system'){location.replace('/system');return}id('desktop').hidden=!session.logged;id('account').hidden=session.logged;clearError();
 if(session.logged){
  id('signed-name').textContent=session.user.name;
  id('signed-name').title=session.user.name;
  id('company-name').textContent=session.company?.name||'';
  id('account-role').textContent=session.roles[session.user.role]||'';
  branchOptions();measure();restoreRoute();return;
 }
 id('people-search').value='';
 id('login-title').textContent=session.setup?'راه‌اندازی آسمان':'ورود به آسمان';id('login-help').textContent=session.setup?'حساب مدیر ارشد را بسازید. این حساب می‌تواند کاربران و شعبه‌ها را تعریف کند.':'با حساب کاری خود وارد شوید.';
 id('first-name').hidden=!session.setup;id('first-display').required=session.setup;
 id('retype').hidden=!session.setup;id('password2').required=session.setup;
 id('login-btn').textContent=session.setup?'ساخت حساب مدیر ارشد':'ورود';id('password').autocomplete=session.setup?'new-password':'current-password';
}
const passwordDialog=id('central-password'), passwordForm=id('central-password-form');
const passwordButton=navLabel(create('button',undefined,'nav-btn side-nav-button'),'تغییر گذرواژهٔ آسمان','key-round');
passwordButton.type='button';passwordButton.id='change-password';
passwordButton.onclick=()=>{passwordForm.reset();id('password-status').textContent='';passwordDialog.showModal();};
id('close-password').onclick=()=>passwordDialog.close();
passwordDialog.addEventListener('close',()=>passwordForm.reset());
passwordForm.addEventListener('submit',async event=>{
 event.preventDefault();
 const {current,next,repeat}=passwordForm.elements, submit=passwordForm.querySelector('[type=submit]');
 submit.disabled=true;
 try{
   if(next.value!==repeat.value)throw Error('تکرار گذرواژه یکسان نیست.');
   await req('/shell/password',{current:current.value,password:next.value});
   passwordForm.reset();passwordDialog.close();id('shell-account-status').textContent='گذرواژه تغییر کرد.';
 }catch(e){id('password-status').textContent=e.message;}finally{submit.disabled=false;}
});
id('login').addEventListener('submit',async e=>{e.preventDefault();clearError();id('login-btn').disabled=true;try{
 const password=id('password').value;if(session.setup&&password!==id('password2').value)throw Error('تکرار گذرواژه یکسان نیست.');
 await req(session.setup?'/shell/setup':'/shell/login',{username:id('username').value,password,name:id('first-display').value});e.target.reset();await refresh();
 }catch(e){error(e)}finally{id('login-btn').disabled=false}});
document.addEventListener('click',e=>{
 const b=e.target.closest('button[data-tab]');
 if(!b||!session?.logged)return;
 const fromSide=!!b.closest('#side');
 activate(b.dataset.tab,true,b.dataset.section||'');
 if(fromSide&&narrowMenu.matches){setMenu(false);id('work').focus();}
});
id('skip-work').onclick=()=>id('work').focus();
id('menu-toggle').onclick=()=>setMenu(id('side').hidden);
narrowMenu.addEventListener('change',()=>{if(!id('side').hidden)setMenu(false)});
id('shade').onclick=()=>{setMenu(false);id('menu-toggle').focus()};
document.addEventListener('keydown',e=>{
 if(id('side').hidden||document.querySelector('dialog[open]'))return;
 if(e.key==='Escape'){setMenu(false);id('menu-toggle').focus();return;}
 if(e.key==='Tab'&&narrowMenu.matches){
  const controls=Array.from(id('side').querySelectorAll('button:not(:disabled),summary')).filter(el=>el.getClientRects().length&&(!el.checkVisibility||el.checkVisibility()));
  const first=controls[0],last=controls.at(-1);
  if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
  else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
 }
});
id('logout').addEventListener('click',async()=>{try{if(id('frames').childElementCount&&!confirm('از آسمان خارج می‌شوی. تغییرات ذخیره‌نشده در ماژول‌ها بسته می‌شود. ادامه می‌دهی؟'))return;
 await req('/shell/logout',{});stopAudit();af.reset();id('audit-table').replaceChildren();id('audit-status').textContent='';aField('uid').replaceChildren();aField('branch').replaceChildren();id('frames').replaceChildren();active='';staff=null;bookingTabs=null;customerEligible=null;globalBranch='';sectionName='';expanded.clear();setMenu(false);history.replaceState(null,'',location.pathname);await refresh()}catch(e){error(e)}});
window.addEventListener('hashchange',()=>{if(session?.logged)restoreRoute()});
new ResizeObserver(measure).observe(id('desktop').querySelector('.top'));
const uf=id('user-form'), uField=k=>uf.elements.namedItem(k);
function clearSaveStatus(){id('users-status').textContent=''}
for(const form of [uf,id('branch-form')]){
 for(const event of ['input','change','reset','submit'])form.addEventListener(event,clearSaveStatus);
}
function editMenus(a={}){
 const role=uField('role').value, defaults=staff.defaults[role]||[], selected=new Set(a.menus??defaults);
 const root=id('menu-options'), count=create('output'),reset=create('button','پیش‌فرض نقش','quiet'),none=create('button','لغو انتخاب','quiet');
 const top=create('div',undefined,'rights-actions');reset.type=none.type='button';top.append(count,reset,none);
 root.replaceChildren(create('legend','دسترسی به منوها'),top);
 const live=[],groups=[],self=a.id===session.user.id;
 function sync(){
  for(const [el,children,counter] of groups){
   const n=children.filter(x=>x.checked).length;
   el.indeterminate=n>0&&n<children.length;el.checked=n===children.length;
   counter.textContent=fmt.format(n)+' از '+fmt.format(children.length);
  }
  count.textContent=fmt.format(live.filter(x=>x.checked).length)+' دسترسی';
 }
 const set=(children,value)=>{clearSaveStatus();for(const ck of children)if(!ck.disabled)ck.checked=value;sync()};
 reset.onclick=()=>set(live,true);none.onclick=()=>set(live,false);
 function add(k,items,label,host){
  const before=live.length,fold=create('details',undefined,'rights-group'),head=create('summary'),all=create('input'),tally=create('small');
  all.type='checkbox';all.setAttribute('aria-label','انتخاب همه: '+label);head.append(all,create('strong',label),tally);fold.append(head);
  for(const [key,name,,kids] of items){
   if(kids){add(k,kids,name,fold);continue}
   const right=k+':'+key;if(!defaults.includes(right))continue;
   const line=create('label',undefined,'right-leaf'),ck=create('input');ck.type='checkbox';ck.value=right;ck.name='menu';ck.checked=selected.has(right);
   if(self&&right==='users:manage')ck.disabled=true;
   live.push(ck);ck.onchange=sync;line.append(ck,document.createTextNode(name));fold.append(line);
  }
  const children=live.slice(before);if(!children.length)return;
  groups.push([all,children,tally]);all.disabled=children.every(x=>x.disabled);all.onchange=()=>set(children,all.checked);host.append(fold);
 }
 for(const [k,items] of Object.entries(trees))add(k,items,catalog[k][1],root);
 add('users',[['manage','مدیریت کاربران و شعب']],'کاربران و شعب',root);
 add('audit',[['read','مشاهدهٔ تاریخچهٔ عملیات']],'رصد عملیات',root);
 sync();
}

function editUser(obj){
 uf.reset();const a=obj||{};
 for(const k of ['id','name','username'])uField(k).value=a[k]||'';
 uField('role').value=a.role||'warehouse';uField('enabled').checked=a.enabled!==false;uField('editCapacity').checked=a.editCapacity===true;uField('grantVip').checked=a.grantVip===true;
 uField('password').required=!a.id;id('editor-title').textContent=a.id?'ویرایش حساب':'تعریف کاربر';
 const fs=id('branch-options');fs.replaceChildren(create('legend','شعبه‌های مجاز'));
 for(const b of staff.branches){const lab=create('label',undefined,'branch-check'), ck=create('input');ck.type='checkbox';ck.name='branch';ck.value=b.id;ck.checked=a.branches?.includes(b.id)||false;lab.append(ck,document.createTextNode(b.name));fs.append(lab)}
 fs.hidden=uField('role').value==='senior';editMenus(a);
 for(const row of id('people').querySelectorAll('[data-account]'))row.setAttribute('aria-pressed',String(row.dataset.account===a.id));
}
function accountQuery(value){
 return value.normalize('NFKC').toLowerCase()
  .replace(/[۰-۹]/g,digit=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))
  .replace(/[٠-٩]/g,digit=>'٠١٢٣٤٥٦٧٨٩'.indexOf(digit))
  .replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c]+/g,'');
}
function drawPeople(){
 if(!staff)return;
 const term=accountQuery(id('people-search').value);
 const rows=staff.users.filter(user=>[user.name,user.username].some(value=>accountQuery(value).includes(term)));
 id('people-count').textContent=fmt.format(rows.length)+' حساب';
 id('people-empty').hidden=rows.length!==0;
 AsmanList.nodes(id('people'),rows,x=>{
  const row=create('button',undefined,'person');
  row.type='button';row.dataset.account=x.id;row.setAttribute('aria-pressed',String(uField('id').value===x.id));
  const state=create('span',x.enabled?'فعال':'غیرفعال','account-state');state.dataset.enabled=String(!!x.enabled);
  const meta=create('small',staff.roles[x.role]+' · ');const username=create('bdi',x.username);username.dir='ltr';meta.append(username);
  row.append(create('strong',x.name),state,meta);
  row.onclick=()=>{editUser(x);uField('name').focus();};
  return row;
 },'people');
}
id('people-search').addEventListener('input',drawPeople);
async function openUsers(keep){
 staff=await req('/shell/users');const f=uField('role');f.replaceChildren(...Object.entries(staff.roles).map(([v,n])=>new Option(n,v)));
 drawPeople();
 const bx=id('brancheditor-list');AsmanList.nodes(bx,staff.branches,x=>{const b=create('button',x.name,'quiet');b.type='button';b.onclick=()=>{clearSaveStatus();const f=id('branch-form');f.elements.namedItem('id').value=x.id;f.elements.namedItem('id').readOnly=true;f.elements.namedItem('name').value=x.name;f.elements.namedItem('name').focus()};return b},'branches');
 editUser(keep&&staff.users.find(x=>x.id===keep));
}
uField('role').onchange=()=>{id('branch-options').hidden=uField('role').value==='senior';editMenus({id:uField('id').value})};
id('new-user').onclick=()=>editUser();
uf.onsubmit=async e=>{e.preventDefault();clearError();try{
 const a={};for(const k of ['id','name','username','role','password'])a[k]=uField(k).value;
 a.menus=[...uf.querySelectorAll('[name=menu]:checked')].map(e=>e.value);a.enabled=uField('enabled').checked;a.editCapacity=uField('editCapacity').checked;a.grantVip=uField('grantVip').checked;a.branches=[...uf.querySelectorAll('[name=branch]:checked')].map(x=>x.value);
 const r=await req('/shell/users',a);if(r.user.id===session.user.id){session=await req('/shell/session');id('frames').replaceChildren();bookingTabs=null;customerEligible=null;branchOptions();updateNav()}await openUsers(r.user.id);id('users-status').textContent='حساب ذخیره شد.';
 }catch(e){error(e)}};
id('clear-branch').onclick=()=>{id('branch-form').elements.namedItem('id').readOnly=true};
id('branch-form').onsubmit=async e=>{e.preventDefault();clearError();try{await req('/shell/branches',Object.fromEntries(new FormData(e.target)));e.target.reset();e.target.elements.namedItem('id').readOnly=true;session=await req('/shell/session');branchOptions();await openUsers();id('users-status').textContent='شعبه ذخیره شد.';}catch(e){error(e)}};
const af=id('audit-form');
const events={
 'booking.customer.open':'باز کردن پنل مشتری','booking.dealer.open':'باز کردن نوبت‌دهی نمایندگی','vehicle.open':'باز کردن خودرو متوقف','parts.open':'باز کردن قطعه‌یاب','stock.open':'باز کردن انبار','reports.open':'باز کردن مرکز گزارش‌ها',
 'booking.walkInArrival':'ورود بدون نوبت','booking.issueDelete':'حذف درخواست ناشناخته','booking.customerIntakeLookup':'جست‌وجوی سابقهٔ مشتری برای ثبت نوبت','booking.followUp':'ثبت نتیجهٔ پیگیری نوبت','booking.editAppointment':'ویرایش درخواست و خدمات نوبت','booking.appointmentHistory':'مشاهدهٔ سوابق نوبت‌ها','booking.receptionistSettings':'تنظیم پذیرشگران شعبه','booking.book':'ثبت نوبت مشتری','booking.operatorBook':'ثبت نوبت از نمایندگی','booking.estimate':'تعیین سهمیه و زمان مراجعه','booking.move':'جابه‌جایی نوبت','booking.status':'تغییر وضعیت نوبت','booking.transfer':'انتقال گروهی نوبت','booking.arrival':'ثبت یا اصلاح ورود واقعی','booking.capacity':'ویرایش ظرفیت پذیرش','booking.settings':'ویرایش فعالیت‌های شعبه','booking.branch':'تعریف شعبه','booking.branchSettings':'تنظیمات شعبه','booking.messageSettings':'تنظیمات پیامک','booking.remind':'ثبت پیام‌ یادآوری','booking.customMessage':'ثبت پیام دلخواه','booking.retry':'درخواست مجدد پیام','booking.vehicleCatalog':'ویرایش فهرست خودروها','booking.blocklistAdd':'افزودن به فهرست مسدودی','booking.blocklistDeactivate':'غیرفعال‌کردن مسدودی','booking.auditExport':'خروجی اکسل نوبت‌دهی',
 'session.password_changed':'تغییر گذرواژهٔ حساب','session.password_denied':'تغییر گذرواژهٔ ناموفق','session.login':'ورود','session.logout':'خروج','session.login_denied':'ورود ناموفق','system.initialized':'راه‌اندازی آسمان',
 'user.created':'ساخت کاربر','user.updated':'ویرایش کاربر','branch.created':'ساخت شعبه','branch.renamed':'تغییر نام شعبه',
 'parts.state_saved':'ذخیره تغییرات قطعه‌یاب','parts.state_cleared':'پاک کردن دادهٔ بارگذاری‌شده در قطعه‌یاب','parts.export':'خروجی قطعه‌یاب',
 'stock.document.cancel':'لغو پیش‌نویس انبار','stock.document.draft':'ثبت پیش‌نویس انبار','stock.document.post':'قطعی‌کردن سند انبار','stock.item.create':'تعریف کالا','stock.item.update':'ویرایش کالا',
 'stock.settings.update':'تغییر تنظیمات شعبه‌ای انبار','stock.recipe.create':'تعریف محصول ترکیبی','stock.doctype.create':'تعریف عنوان سند','stock.contacts.import':'ورود اکسل اشخاص','stock.contact.create':'ساخت طرف سند','stock.contact.update':'ویرایش طرف سند','stock.vocab.create':'تعریف اطلاعات پایه انبار','stock.opening.import':'ورود موجودی اولیه','stock.report.export':'خروجی گزارش انبار','stock.warehouse.create':'تعریف انبار',
 'vehicle.activity.create':'ثبت فعالیت خودرو متوقف','vehicle.activity.edit':'ویرایش فعالیت','vehicle.activity.history':'ثبت سابقهٔ فعالیت','vehicle.activity.refer':'ارجاع فعالیت',
 'vehicle.activity.transition':'تغییر وضعیت فعالیت','vehicle.case.archive':'بایگانی پرونده','vehicle.case.create':'ساخت پرونده خودرو متوقف','vehicle.case.delete':'حذف پرونده خودرو متوقف',
 'vehicle.case.edit':'ویرایش پرونده خودرو متوقف','vehicle.case.restore':'بازگردانی پرونده','vehicle.export.cases.pdf':'خروجی PDF پرونده‌ها','vehicle.export.kpi.pdf':'خروجی PDF عملکرد',
 'vehicle.export.pdf':'خروجی PDF خودرو متوقف','vehicle.export.xlsx':'خروجی اکسل خودرو متوقف','vehicle.part.create':'افزودن قطعه به پرونده','vehicle.part.edit':'ویرایش قطعهٔ پرونده',
 'vehicle.reception.import':'ورود پذیرش از اکسل','vehicle.supplier.decision':'تصمیم تأمین‌کننده','vehicle.supplier.quote':'ثبت استعلام تأمین','vehicle.supplier.request':'درخواست تأمین قطعه',
 'reports.import':'بارگذاری اکسل مرکز گزارش','reports.view':'مشاهدهٔ نما','reports.export':'خروجی مرکز گزارش','reports.print':'چاپ یا PDF مرکز گزارش'
};
const auditModules={booking:'نوبت‌دهی',vehicle:'خودرو متوقف',stock:'انبار',parts:'قطعه‌یاب',reports:'گزارش‌ها',user:'کاربران',branch:'شعب',session:'حساب کاربری',system:'سامانه'};
const labels={customerName:'مشتری',customerMobile:'موبایل مشتری',role:'نقش',enabled:'فعال',count:'تعداد',kind:'گروه',from:'از',to:'تا',status:'وضعیت',oldStatus:'وضعیت پیشین',type:'نوع',number:'شماره سند',lines:'ردیف‌ها',expiryDays:'روزهای انقضا',leadDays:'روزهای تأمین',beforeExpiryDays:'انقضای قبلی',beforeLeadDays:'تأمین قبلی',source:'منبع',minimum:'حداقل',item:'کالا',code:'کد فنی',format:'قالب',rev:'نسخه',key:'نوع اطلاعات',line:'ردیف',partCode:'کد قطعه',approvalStatus:'تأیید',sheets:'برگه‌ها',records:'رکوردها',view:'نما',added:'افزوده',updated:'ویرایش',unchanged:'بدون تغییر',skipped:'ردشده',orphan:'بی‌ارتباط',appointmentCode:'کد نوبت',appointmentDate:'تاریخ مراجعه',appointmentTime:'ساعت مراجعه',receptionistId:'پذیرشگر',id:'شناسه',recordId:'شناسه رکورد',document:'شناسه سند',warehouse:'شناسه انبار',destination:'شناسه مقصد'};
const dayFa=new Intl.DateTimeFormat('fa-IR',{dateStyle:'short',timeZone:'Asia/Tehran'});
const timeFa=new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZone:'Asia/Tehran'});
function renderDetails(a,users){
 const cell=create('td',undefined,'detail-code');
 const ids=[],readable=[];
 for(const [key,value] of Object.entries(a.details)){
  if(!Object.hasOwn(labels,key)||value===''||value==null)continue;
  let v=value;
  if(key==='role')v=session.roles[value]||value;
  if(key==='receptionistId'||(key==='id'&&a.event.startsWith('user.')))v=users.get(value)||value;
  if(typeof v==='number')v=fmt.format(v);
  if(typeof v==='boolean')v=v?'بله':'خیر';
  if(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v)))v=dayFa.format(new Date(v));
  const entry=create('span',labels[key]+': ');entry.append(create('bdi',v));
  (['recordId','document','warehouse','destination'].includes(key)||key==='id'&&v===value?ids:readable).push(entry);
 }
 cell.append(...readable);
 if(ids.length){const d=create('details');d.append(create('summary','شناسه‌ها'),...ids);cell.append(d);}
 if(!cell.children.length)cell.textContent='—';
 return cell;
}
const aField=k=>af.elements.namedItem(k);
let auditVersion=0,applied='',cursor=null,auditBusy=false,auditDirectory=null;
const auditMore=id('audit-more'),auditTable=id('audit-table'),auditStatus=id('audit-status');
const auditObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
 if(entries.some(entry=>entry.isIntersecting)&&cursor&&!auditBusy&&active==='audit')loadAudit(true);
},{rootMargin:'0px 0px 200px'}):null;
function stopAudit(){
 auditVersion++;auditObserver?.disconnect();auditBusy=false;cursor=null;auditDirectory=null;
 auditMore.hidden=true;auditTable.setAttribute('aria-busy','false');
}
aField('module').replaceChildren(new Option('همه',''),...Object.entries(auditModules).map(([v,n])=>new Option(n,v)));
function setActions(){
 const k=aField('module').value,prior=aField('action').value;
 const options=Object.entries(events).filter(([event])=>!k||event.startsWith(k+'.')).sort((a,b)=>a[1].localeCompare(b[1],'fa'));
 aField('action').replaceChildren(new Option('همه',''),...options.map(([event,n])=>new Option(n,event,false,event===prior)));
}
aField('module').onchange=setActions;
async function openAudit(){
 stopAudit();
 const ticket=auditVersion;
 auditTable.replaceChildren();auditStatus.textContent='در حال دریافت رویدادها…';
 let list;
 try{list=await req('/shell/audit-directory');}
 catch(e){
  if(ticket===auditVersion){
   auditStatus.textContent=e.message;auditMore.textContent='تلاش دوباره';auditMore.disabled=false;auditMore.hidden=false;
  }
  return;
 }
 if(ticket!==auditVersion||active!=='audit'||!available('audit'))return;
 auditDirectory=list;
 const setup=(k,list)=>{const f=aField(k),v=f.value;f.replaceChildren(new Option('همه',''),...list.map(x=>new Option(x.name,x.id)));f.value=[...f.options].some(o=>o.value===v)?v:''};
 setup('uid',list.users);setup('branch',list.branches);
 if(requestedAuditModule==='stock'||new URLSearchParams(location.search).get('audit-module')==='stock'){
   af.reset();aField('module').value='stock';requestedAuditModule='';history.replaceState(null,'','/#audit');
 }
 setActions();await loadAudit(false);
}
async function loadAudit(more){
 if(active!=='audit'||!auditDirectory||more&&(auditBusy||!cursor))return;
 auditObserver?.disconnect();
 if(!more){
  applied=new URLSearchParams(new FormData(af)).toString();cursor=null;auditTable.replaceChildren();
  auditMore.hidden=true;auditStatus.textContent='در حال دریافت رویدادها…';
 }
 const x=new URLSearchParams(applied);
 if(more)x.set('cursor',cursor);
 const ticket=++auditVersion;
 auditBusy=true;auditMore.disabled=true;auditTable.setAttribute('aria-busy','true');
 try{
  const r=await req('/shell/audit?'+x);
  if(ticket!==auditVersion||active!=='audit'||!available('audit'))return;
  const wrap=id('audit-table');let tbody=q('#audit-table tbody');
  const cols=['زمان (تهران)','کاربر','بخش','عملیات','شعبه','جزئیات'];
  if(!more||!tbody){
   const t=create('table'),h=create('thead'),hr=create('tr');
   for(const s of cols){const c=create('th',s);c.scope='col';hr.append(c);}
   h.append(hr);tbody=create('tbody');t.append(h,tbody);wrap.replaceChildren(t);
  }
  const users=new Map(auditDirectory.users.map(x=>[x.id,x.name])),branchNames=new Map(auditDirectory.branches.map(x=>[x.id,x.name]));
  const batch=document.createDocumentFragment();
  for(const a of r.rows){
   const tr=create('tr'),person=create('td',a.name||'بدون حساب'),time=create('td'),d=new Date(a.ts);
   time.append(create('bdi',dayFa.format(d)),create('small',timeFa.format(d)));
   if(a.role)person.append(create('small',session.roles[a.role]||a.role));
   const section=create('td');section.append(create('span',auditModules[a.event.split('.')[0]]||'سامانه','audit-tag'));
   tr.append(time,person,section,create('td',events[a.event]||a.event),create('td',branchNames.get(a.branch)||a.branch||'—'),renderDetails(a,users));
   Array.from(tr.cells,(cell,i)=>cell.dataset.label=cols[i]);tr.dataset.eventId=a.id;batch.append(tr);
  }
  tbody.append(batch);cursor=r.next;auditMore.hidden=!cursor;auditMore.textContent='رویدادهای قبلی';
  auditStatus.textContent=!tbody.children.length?'رویدادی با این فیلتر ثبت نشده.':'رویدادهای نمایش‌داده‌شده: '+fmt.format(tbody.children.length);
  if(cursor)auditObserver?.observe(auditMore);
 }catch(e){
  if(ticket!==auditVersion)return;
  auditStatus.textContent=e.message;auditMore.textContent='تلاش دوباره';auditMore.hidden=false;
 }finally{
  if(ticket===auditVersion){auditBusy=false;auditMore.disabled=false;auditTable.setAttribute('aria-busy','false');}
 }
}
af.onsubmit=e=>{e.preventDefault();clearError();loadAudit(false).catch(error)};
id('audit-reset').onclick=()=>{clearError();af.reset();setActions();loadAudit(false).catch(error)};
auditMore.onclick=()=>auditDirectory?loadAudit(!!cursor):openAudit();
window.addEventListener('message',ev=>{
 if(ev.origin!==location.origin||!ev.data||typeof ev.data!=='object')return;
 const bk=[...id('frames').children].find(f=>isBooking(f.dataset.module)&&ev.source===f.contentWindow);
 if(bk){
   if(bk.dataset.module==='booking-dealer'&&Array.isArray(ev.data.asmanBookingTabs)){
     bk.dataset.bookingReady='1';
     const pending=bk.dataset.pendingSection;
     delete bk.dataset.pendingSection;
     if(pending&&active==='booking-dealer'&&pending===sectionName)applySection(bk,active,pending);
     const a=ev.data.asmanBookingTabs.filter(t=>typeof t==='string');
     if(JSON.stringify(bookingTabs)!==JSON.stringify(a)){bookingTabs=a;updateNav();}
   }
   if(bk.dataset.module==='booking-customer'){
     if(Object.hasOwn(ev.data,'asmanBookingEligible')){
       const prior=JSON.stringify(customerEligible);
       customerEligible=Array.isArray(ev.data.asmanBookingEligible)?ev.data.asmanBookingEligible.filter(x=>session?.branches?.some(b=>b.id===x)):null;
       if(prior!==JSON.stringify(customerEligible)&&active==='booking-customer')branchOptions();
     }
     if(bk.dataset.module===active&&ev.data.asmanFocusBranch)id('global-branch').focus();
     if(bk.dataset.module===active&&typeof ev.data.asmanBookingBranch==='string')changeBranch(ev.data.asmanBookingBranch);
   }
   if(bk.dataset.module==='booking-dealer'&&typeof ev.data.asmanBookingBranchesChanged==='string'){
     req('/shell/session').then(d=>{session=d;branchOptions();changeBranch(ev.data.asmanBookingBranchesChanged);}).catch(error);
   }
   return;
 }
 const frame=frameFor('stock');
 const stockView=ev.data?.asmanStockView;
 if(ev.origin===location.origin&&frame&&ev.source===frame.contentWindow&&active==='stock'&&
    listAll(filterTree('stock',trees.stock)).some(row=>!row[3]&&row[0]===stockView)){
   sectionName=stockView;
   for(const b of id('side-nav').querySelectorAll('button[data-tab="stock"]'))
     b.setAttribute('aria-current',b.dataset.section===stockView?'page':'false');
   return;
 }
 const name=ev.data?.asmanStockNavigation;
 if(ev.origin!==location.origin||ev.source!==frame?.contentWindow||!['audit','users'].includes(name)||!available(name))return;
 if(name==='audit')requestedAuditModule='stock';
 activate(name);
});
refresh().catch(error);
