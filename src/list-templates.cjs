'use strict';
// Locate the record renderers in the bundled reference templates without changing the originals.
const edits={
 vehicle:[
  ["cs.map(",0,0,"AsmanList.html(cs,"],
  ["cle>`}).join(''):'<div",6,6,",\"div\",\"vehicle:renderList:cs\")"],
  ["shown.map(",0,0,"AsmanList.html(shown,"],
  [",a)).join('')||'",3,3,",\"div\",\"vehicle:renderList:shown\")"],
  ["entries.map((x,index)=>({x,index})).reverse().map(",0,0,"AsmanList.html(entries.map((x,index)=>({x,index})).reverse(),"],
  ["div>`}).join(''):'<p c",6,6,",\"div\",\"vehicle:historyMarkup:entries.map((x,index)=>({x,index})).reverse()\")"],
  ["sheet.rows.slice(1).map(",0,0,"AsmanList.html(sheet.rows.slice(1),"],
  ["/tr>`}).join('')}</tbo",6,6,",\"tr\",\"vehicle:showRawSheet:sheet.rows.slice(1)\")"],
  ["dy=rows.map((r,",3,3,"AsmanList.html(rows,"],
  ["v>`).join('');po",3,3,",\"div\",\"vehicle:showExcelDetails:rows\")"],
  ["st.result.map(",0,0,"AsmanList.html(st.result,"],
  ["me)}</td></tr>`).join('')}</tbody></tabl",15,15,",\"tr\",\"vehicle:previewImport:st.result\")"],
  ["items.map(",0,0,"AsmanList.html(items,"],
  [",i)).join(''):'<",3,3,",\"div\",\"vehicle:partsRender:items\")"],
  [">${reportGroups.map((g,",3,3,"AsmanList.html(reportGroups,"],
  ["`).join('')}</tr>`).join('')}</tbody></table>$",18,18,",\"tr\",\"vehicle:renderReport:reportGroups\")"],
  ["th?entries.map(({c",3,3,"AsmanList.html(entries,"],
  ["tton>`).join(''):'<div",6,6,",\"div\",\"vehicle:reportDetails:entries\")"],
  ["rn names.map((na",3,3,"AsmanList.html(names,"],
  ["/tr>`}).join('')}\nfunc",6,6,",\"tr\",\"vehicle:kpiTableRows:names\")"],
  ["dy=rows.map(({c",3,3,"AsmanList.html(rows,"],
  ["e>`).join('');po",3,3,",\"div\",\"vehicle:showKpiNumber:rows\")"],
  ["cases.map(",0,0,"AsmanList.html(cases,"],
  ["n>`).join('')||'",3,3,",\"div\",\"vehicle:kpiRender:cases\")"],
  ["ws=(c.acts||[]).map(a=>",3,3,"AsmanList.html((c.acts||[]),"],
  ["n>`).join('');po",3,3,",\"div\",\"vehicle:showKpiCase:(c.acts||[])\")"],
  [">${(a.kpiPeriods||[]).map(p=>",3,3,"AsmanList.html((a.kpiPeriods||[]),"],
  [">`}).join('')||'",3,3,",\"div\",\"vehicle:showKpiCase:(a.kpiPeriods||[])\")"],
  ["(a.history||[]).map(",0,0,"AsmanList.html((a.history||[]),"],
  ["p>`).join('')||'",3,3,",\"div\",\"vehicle:showKpiCase:(a.history||[])\")"],
  ["parts.map(",0,0,"AsmanList.html(parts,"],
  ["row).join('')}</",3,3,",\"tr\",\"vehicle:openAccident:parts\")"],
  ["(p.history||[]).slice().reverse().map(",0,0,"AsmanList.html((p.history||[]).slice().reverse(),"],
  ["v>`).join('');mo",3,3,",\"div\",\"vehicle:editAccidentPart:(p.history||[]).slice().reverse()\")"],
  ["[...groups.values()].map(",0,0,"AsmanList.html([...groups.values()],"],
  ["ion>`}).join('')}\nfunc",6,6,",\"div\",\"vehicle:renderPartGroups:[...groups.values()]\")"],
  ["group.map(",0,0,"AsmanList.html(group,"],
  ["/div>`).join('')}</sec",6,6,",\"div\",\"vehicle:renderPartGroups:group\")"],
  ["rn (p.quotes||[]).map(q=>",3,3,"AsmanList.html((p.quotes||[]),"],
  ["v>`).join('')||'",3,3,",\"div\",\"vehicle:quoteList:(p.quotes||[])\")"],
  [">${(p.quotes||[]).map(q=>",3,3,"AsmanList.html((p.quotes||[]),"],
  ["l>`).join('')||'",3,3,",\"div\",\"vehicle:openManagerDecision:(p.quotes||[])\")"]
 ],
 parts:[
  ["visible.map(",0,0,"AsmanList.html(visible,"],
  ["  }).join(''):`<",3,3,",\"div\",\"parts:showMissingPriceItems:visible\")"],
  ["view.map(",0,0,"AsmanList.html(state.results,"],
  ["ard).join(''):`<",3,3,",\"div\",\"parts:render:view\")"],
  ["sorted.map(",0,0,"AsmanList.html(sorted,"],
  ["  }).join('')||'",3,3,",\"div\",\"parts:showVehicles:sorted\")"],
  ["selected.slice(0,75).map(",0,0,"AsmanList.html(selected,"],
  ["٪</td></tr>`).join('')||'<tr><td c",12,12,",\"tr\",\"parts:rotRenderPareto:selected.slice(0,75)\")"],
  ["filtered.slice(0,rotRowsLimit).map(",0,0,"AsmanList.html(filtered,"],
  ["ت</button></td></tr>`).join('')||'<tr><td colspan=\"8",21,21,",\"tr\",\"parts:rotRenderAnalysis:filtered.slice(0,rotRowsLimit)\")"],
  ["rotPurchase.slice(0,65).map(",0,0,"AsmanList.html(rotPurchase,"],
  ["pan></td></tr>`).join('')||'<tr><td cols",15,15,",\"tr\",\"parts:rotRenderPurchases:rotPurchase.slice(0,65)\")"],
  ["rotEdits.aliases.map(",0,0,"AsmanList.html(rotEdits.aliases,"],
  ["v>`).join('')||'",3,3,",\"div\",\"parts:rotRenderAliasList:rotEdits.aliases\")"],
  ["filtered.slice(0,300).map(",0,0,"AsmanList.html(filtered,"],
  ["ت</button></td></tr>`).join('')||'<tr><td colspan=\"7",21,21,",\"tr\",\"parts:rotRenderGroup:filtered.slice(0,300)\")"]
 ],
};
const cache=new Map();
function pageTemplate(source,module){
 const previous=cache.get(module);
 if(previous?.source===source)return previous.result;
 const original=source;
 const changes=edits[module].map(([anchor,left,right,text])=>{
  const start=source.indexOf(anchor);
  if(start<0||source.indexOf(anchor,start+1)!==-1)throw Error('Missing list template in '+module);
  return {start:start+left,end:start+anchor.length-right,text};
 }).sort((a,b)=>b.start-a.start);
 for(const c of changes)source=source.slice(0,c.start)+c.text+source.slice(c.end);
 cache.set(module,{source:original,result:source});
 return source;
}
module.exports={pageTemplate};
