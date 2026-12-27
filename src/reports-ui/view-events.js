'use strict';
document.addEventListener('click',e=>{
 const button=e.target.closest('button');
 if(!button)return;
 const call=button.getAttribute('onclick')??'';
 const text=button.textContent.trim();
 const type=/^(?:window\.)?print|print(?:Staff|Case)|چاپ|ذخیره PDF/i.test(call)||/چاپ|ذخیره PDF/.test(text)?'print':/^(?:export|csv)|خروجی|دانلود/i.test(call)||/خروجی|دانلود/.test(text)?'export':'';
 if(!type)return;
 const view=location.pathname.split('/').pop();
 fetch('/api/reports/activity'+location.search,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type,view}),keepalive:true}).catch(()=>{});
},true);


function stackReportCards(grid) {
  const stack = document.createElement('asman-card-grid');
  stack.className = grid.className;
  stack.append(...grid.children);
  grid.replaceWith(stack);
}
const reportView = location.pathname.split('/').pop();
if (reportView === 'asia') {
  document.querySelectorAll('div.dashboard-grid').forEach(stackReportCards);
} else if (reportView === '9117') {
  const content = document.getElementById('content');
  function stackSurveyCards() {
    content.querySelectorAll('div.grid').forEach(stackReportCards);
  }
  stackSurveyCards();
  new MutationObserver(stackSurveyCards).observe(content, {childList:true});
} else if (reportView === 'v4') {
  const rows = document.querySelectorAll('#tab-overview > div.grid-2');
  if (rows.length === 2 && rows[0].nextElementSibling === rows[1]) {
    rows[0].append(...rows[1].children);
    rows[1].remove();
    stackReportCards(rows[0]);
  }
}
