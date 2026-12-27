/* Adapt the original stopped-vehicle workflows to the workspace login and branch state. */
function asmanVehicleRequest(route,method='GET',payload){
  const xhr=new XMLHttpRequest();
  xhr.open(method,'/api/vehicle/'+route+'?branch='+encodeURIComponent(asmanVehicle.branch),false);
  xhr.setRequestHeader('Accept','application/json');
  if(payload!==undefined)xhr.setRequestHeader('Content-Type','application/json');
  xhr.send(payload===undefined?null:JSON.stringify(payload));
  let response;
  try {response=JSON.parse(xhr.responseText);}catch{response=null;}
  if(xhr.status<200||xhr.status>=300)throw new Error(response?.error||'سرویس محلی در دسترس نیست؛ ارتباط را بررسی و صفحه را تازه‌سازی کنید.');
  return response;
}
function asmanVehicleStore(cases){
  try{
    const reply=asmanVehicleRequest('state','POST',{revision:asmanVehicle.revision,cases});
    asmanVehicle.revision=reply.revision;
    return reply.cases;
  }catch(error){
    data=structuredClone(lastSavedData);
    toast(error.message);
    render();
    throw error;
  }
}
let asmanVehicleSource;
function asmanVehicleReceptionRead(){
  if(!isManager())return null;
  if(asmanVehicleSource!==undefined)return asmanVehicleSource;
  try{return asmanVehicleSource=asmanVehicleRequest('source')?.source||null;}catch(e){toast(e.message);return null;}
}
function asmanVehicleReceptionSave(source){
  try {asmanVehicleRequest('source','PUT',source);asmanVehicleSource=source;return true;}
  catch(e){toast(e.message);return false;}
}
function asmanVehicleStart(){
  if(window.top!==window){
    document.body.classList.add('app-embedded');
    document.querySelectorAll('.logo').forEach(x=>x.hidden=true);
  }
  $('accountInfo').textContent=currentAccount.name+' · '+asmanVehicle.roleName;
  document.querySelectorAll('[data-managers-only]').forEach(x=>x.hidden=!isManager());
  document.querySelectorAll('[data-senior-only]').forEach(x=>x.hidden=currentAccount.role!=='senior');
  $('archbtn').hidden=!isManager();
  document.querySelector('.floating').hidden=!isManager();
  $('asman-branch-pick').innerHTML=asmanVehicle.branches.map(b=>'<option value="'+esc(b.id)+'"'+(b.id===asmanVehicle.branch?' selected':'')+'>'+esc(b.name)+'</option>').join('');
  $('asman-branch-pick').addEventListener('change',e=>location.assign('/modules/vehicle?branch='+encodeURIComponent(e.target.value)));
  if(window.top!==window)document.querySelector('[data-shell-home]').hidden=true;
  const actions=new Map([
    [exportReportXlsx,'vehicle.export.xlsx'],[exportReportPdf,'vehicle.export.pdf'],[exportCasesPdf,'vehicle.export.cases.pdf']
  ]);
  const log=(event)=>{try {asmanVehicleRequest('log','POST',{event});}catch(e){toast(e.message);}};
  const xl=exportReportXlsx,pdf=exportReportPdf,all=exportCasesPdf,person=printKpiPerson;
  exportReportXlsx=function(...args){if(isManager()){log(actions.get(xl));return xl(...args);}};
  exportReportPdf=function(...args){if(isManager()){log(actions.get(pdf));return pdf(...args);}};
  exportCasesPdf=function(...args){if(isManager()){log(actions.get(all));return all(...args);}};
  printKpiPerson=function(...args){if(currentAccount?.role==='senior'){log('vehicle.export.kpi.pdf');return person(...args);}};
  render();
}
