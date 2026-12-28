'use strict';
// Stable leaf IDs shared by the shell, backend and the offline booking bridge.
const tree={
 'booking-customer':['start'],
 'booking-dealer':['management','appointments','gate','messageSettings','messages','blocklist','settings','activities','issueReview','vehicles','receptionists'],
 vehicle:['active','archive','import','report','kpi','approvals','reject'],
 parts:['search','rotation','upload','aliases','backup'],
 stock:['desk','catalog','documents','overview','ledger','contacts','settings','opening','prefs','audit','users'],
 reports:['asia','v4','9117','upload'],
 users:['manage'],audit:['read']
};
const dealer={technical:['activities'],manager:['management','appointments','gate','messageSettings','messages','settings','activities','issueReview','receptionists'],supervisor:['management','appointments','gate','messages'],reception_operator:['appointments','gate'],reception_specialist:['appointments','gate','issueReview'],customer_care:['appointments','messages'],gate:['gate']};
function eligible(role,rule){
 return Object.entries(tree).flatMap(([k,arr])=>{
  if(role!=='senior'&&!rule[k].includes(role))return [];
  return arr.filter(v=>{
   if(role==='senior')return true;
   if(k==='booking-dealer')return dealer[role]?.includes(v);
   if(k==='vehicle')return v==='active'||(['archive','report','import'].includes(v)&&role==='manager');
   if(k==='parts'&&['upload','aliases'].includes(v))return ['manager','warehouse'].includes(role);
   if(k==='stock'&&['audit','users'].includes(v))return false;
   if(k==='stock'&&v==='opening')return ['manager','warehouse'].includes(role);
   if(k==='reports'&&v==='upload')return ['manager','customer_care'].includes(role);
   return true;
  }).map(v=>k+':'+v);
 });
}
const permit=(u,key,leaf)=>!!u&&(!Array.isArray(u.menus)||u.menus.includes(key+':'+leaf));
function checkRoute(u,k,url,method){
 const p=url.pathname,read=['GET','HEAD'].includes(method),any=(...ls)=>ls.some(l=>permit(u,k,l));
 if(p==='/modules/'+k&&url.searchParams.has('nav')&&!any(url.searchParams.get('nav')))return false;
 if(k==='reports'){
  if(p.startsWith('/modules/reports/view/'))return any(p.split('/').pop());
  if(['/api/reports/preview','/api/reports/commit'].includes(p))return any('upload');
 }
 if(k==='vehicle'){
  if(p==='/api/vehicle/source')return any('import');
  if(p==='/api/vehicle/state'&&!read)return any('active','archive','approvals','reject','import');
  if(p==='/api/vehicle/log')return any('report','kpi','active','archive');
 }
 if(k==='parts'&&p==='/api/parts/state'&&!read)return url.searchParams.get('key')==='inventory'?any('upload'):any('aliases','rotation');
 if(k==='stock'&&p.startsWith('/api/stock/')){
  const id=p.slice('/api/stock/'.length);
  const allow={suggest:['catalog'],report:url.searchParams.get('item')?['ledger','overview']:['overview'],dashboard:['desk'],documents:['documents'],loans:['documents'],settings:['prefs'],recipes:['documents','settings'],doctypes:['documents','settings'],contacts:['documents','contacts'],vocab:read?['catalog','settings']:['settings'],warehouse:['settings'],recipe:['settings'],doctype:['settings'],contact:['contacts'],'contacts-preview':['contacts'],'contacts-import':['contacts'],item:['catalog'],document:['documents'],post:['documents'],cancel:['documents'],reverse:['documents'],'opening-preview':['opening'],'opening-import':['opening']};
  if(Object.hasOwn(allow,id))return any(...allow[id]);
 }
 return true;
}
const legacyHistoryAllowed=u=>['appointments','gate'].some(t=>permit(u,'booking-dealer',t));
module.exports={eligible,tree,permit,checkRoute,legacyHistoryAllowed};
