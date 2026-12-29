'use strict';
const byId=id=>document.getElementById(id);
const show=(id,visible)=>{byId(id).hidden=!visible};
const message=text=>{byId('status').textContent=text};
let directory, editing, token=new URLSearchParams(location.hash.slice(1)).get('activate');
if(token)history.replaceState(null,'',location.pathname);
async function request(path,data){
  const res=await fetch(path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined,cache:'no-store'});
  const value=await res.json();
  if(!res.ok)throw Error(value.error||'درخواست انجام نشد.');
  return value;
}
function choose(select,rows){
  select.replaceChildren(...rows.map(row=>new Option(row.name,row.id)));
}
function scoped(rows){return rows.filter(row=>row.company_id===byId('companies').value)}
function editor(person){
  const form=byId('user'),f=form.elements;
  editing=person?.id;
  form.reset();
  byId('editor-title').textContent=person?'ویرایش دسترسی':'افزودن کاربر';
  for(const key of ['name','username','role'])if(person)f[key].value=person[key];
  f.password.required=!person;f.enabled.checked=person?!!person.enabled:true;
  const list=byId('scope').querySelector('div');
  list.replaceChildren();
  for(const branch of scoped(directory.branches)){
    const label=document.createElement('label'),input=document.createElement('input');
    label.className='inline';input.type='checkbox';input.name='branches';input.value=branch.id;
    input.checked=!!person?.branches.includes(branch.id);label.append(input,branch.name);list.append(label);
  }
  show('scope',f.role.value!=='senior');show('user',true);f.name.focus();
}
function render(){
  show('user',false);
  const branches=byId('branches'),users=byId('users');
  branches.replaceChildren(...scoped(directory.branches).map(b=>{const li=document.createElement('li');li.textContent=b.name;return li}));
  users.replaceChildren(...scoped(directory.users).map(row=>{
    const button=document.createElement('button');button.type='button';button.className='person';
    button.textContent=row.name+' · '+directory.roles[row.role]+(row.enabled?'':' · غیرفعال');
    button.onclick=()=>editor(row);return button;
  }));
  if(!users.childElementCount)users.textContent='هنوز کاربری تعریف نشده است.';
}
async function reload(selected){
  directory=await request('/shell/system');
  choose(byId('companies'),directory.companies);
  if(selected&&directory.companies.some(c=>c.id===selected))byId('companies').value=selected;
  choose(byId('user').elements.role,Object.entries(directory.roles).map(([id,name])=>({id,name})));
  render();
}
async function init(){
  const session=await request('/shell/session');
  const admin=session.user?.role==='system';
  show('signin',!token&&!admin);show('activate',!!token&&!admin);show('console',admin);show('logout',admin);
  if(admin){token=null;await reload('asia-khodro')}
}
function submit(id,action){
  byId(id).onsubmit=async e=>{
    e.preventDefault();const form=e.currentTarget,button=form.querySelector('button');button.disabled=true;
    message('');
    try{await action(Object.fromEntries(new FormData(form)),form)}
    catch(err){message(err.message)}finally{button.disabled=false}
  };
}
submit('signin',async(data,form)=>{await request('/shell/login',data);form.reset();await init();if(!directory)location.replace('/')});
submit('activate',async(data,form)=>{if(data.password!==data.repeat)throw Error('تکرار گذرواژه یکسان نیست.');await request('/shell/system-activate',{token,password:data.password});form.reset();token=null;await init()});
submit('password',async(data,form)=>{await request('/shell/password',data);form.reset();message('گذرواژه تغییر کرد.')});
for(const action of ['company','branch','user'])submit(action,async(data,form)=>{
  const companyId=byId('companies').value;
  if(action==='user'){
    data.id=editing;data.enabled=form.elements.enabled.checked;
    data.branches=data.role==='senior'?[]:new FormData(form).getAll('branches');
  }
  const result=await request('/shell/system',{...data,action,companyId});form.reset();
  await reload(action==='company'?result.id:companyId);message('ذخیره شد.');
});
byId('companies').onchange=render;
byId('user').elements.role.onchange=e=>show('scope',e.target.value!=='senior');
byId('new').onclick=()=>editor();
byId('logout').onclick=async()=>{try{await request('/shell/logout',{});location.replace('/')}catch(err){message(err.message)}};
init().catch(err=>message(err.message));
