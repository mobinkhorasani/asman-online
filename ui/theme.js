'use strict';
const themeKey='asman-display-theme';
const attachedTheme=new WeakSet();
function displayTheme(){return localStorage.getItem(themeKey)==='dark'?'dark':'light';}
function syncTheme(doc=document){
 if(!doc?.documentElement||!doc.head)return;
 const mode=displayTheme(),dark=mode==='dark';
 doc.documentElement.dataset.theme=mode;
 doc.documentElement.classList.toggle('asman-dark',dark);
 if(doc.body?.querySelector('#periodSelect')||doc.location?.pathname==='/modules/vehicle')doc.body?.classList.toggle('dark',dark);
 if(!doc.querySelector('link[href="/assets/global-theme.css"]')){
  const link=doc.createElement('link');
  link.rel='stylesheet';link.href='/assets/global-theme.css';doc.head.append(link);
 }
 if(!attachedTheme.has(doc)){
  attachedTheme.add(doc);
  doc.addEventListener('load',event=>{
   if(event.target?.tagName==='IFRAME')syncTheme(event.target.contentDocument);
  },true);
 }
 for(const frame of doc.querySelectorAll('iframe'))syncTheme(frame.contentDocument);
 const chrome=doc.querySelector('meta[name="theme-color"]');
 if(chrome)chrome.content=dark?'#192637':'#ffffff';
 const button=doc.getElementById('theme-toggle');
 if(button){
  const label=dark?'فعال کردن نمای روشن':'فعال کردن نمای تیره';
  button.title=label;
  button.setAttribute('aria-label',label);
  button.setAttribute('aria-pressed',String(dark));
 }
}
document.getElementById('theme-toggle').addEventListener('click',()=>{
 localStorage.setItem(themeKey,displayTheme()==='dark'?'light':'dark');
 syncTheme();
});
window.addEventListener('storage',event=>{if(event.key===themeKey)syncTheme()});
syncTheme();
