let priceEvents=new Map(),basePriceVersion=0;
function priceSource(kind){return ({base:'قیمت پایه',inventory:'فایل موجودی',opening:'موجودی افتتاحیه'})[kind]||'قیمت مرجع';}
function priceEndpoint(){return '/api/parts/prices?branch='+encodeURIComponent(asmanPartsView.id);}
function latestPartPrice(tech,log){return priceEvents.get(keyFor(tech,log))?.filter(r=>r.price>0).at(-1);}
function priceAtMonth(tech,log,month){
 const rows=priceEvents.get(keyFor(tech,log))||[];
 for(let i=rows.length-1;i>=0;i--)if(rows[i].day&&rows[i].day.slice(0,7)<=month&&rows[i].price>0)return rows[i].price;
 return null;
}
async function loadPriceSeries(){
 const res=await fetch(priceEndpoint());if(!res.ok)throw Error('خواندن سوابق قیمت انجام نشد.');
 const data=await res.json(),byKey=new Map(),catalog=new Map(PARTS.map((p,i)=>[keyForPart(p),i]));
 for(const r of data.rows){
   const key=keyFor(r.tech,r.log);if(!byKey.has(key))byKey.set(key,[]);byKey.get(key).push(r);
   if(r.kind!=='base')continue;
   if(catalog.has(key)){
     const i=catalog.get(key),p=PARTS[i];if(r.name&&p[NAME]!==r.name){p[NAME]=r.name;searchIndex[i].name=fold(r.name);}
   }else{
     const p=[r.tech,r.log,r.name,[],[],null,-1,0];
     catalog.set(key,PARTS.length);PARTS.push(p);searchIndex.push(createSearchRecord(p));catalogKeys.add(key);
     catalogByLog.set(fold(r.log).toUpperCase(),fold(r.tech).toUpperCase());
     const code=fold(r.tech).toUpperCase();if(!catalogByTech.has(code))catalogByTech.set(code,[]);catalogByTech.get(code).push(p);
   }
 }
 priceEvents=byKey;basePriceVersion=data.version;
 if(byKey.size){rotNode('inventoryBackup').hidden=false;rotNode('backupPanel').hidden=false;}
}
async function showPriceHistory(p){
 const dlg=document.getElementById('detailDialog');let box=dlg.querySelector('#partPriceHistory');
 if(!box){box=document.createElement('section');box.id='partPriceHistory';(dlg.querySelector('.dialog-content')||dlg).append(box);}
 const stamp=keyForPart(p);box.dataset.part=stamp;box.replaceChildren();
 const h=document.createElement('h3');h.textContent='روند قیمت قطعه (ریال)';box.append(h);
 try{
 const r=await fetch(priceEndpoint()+'&tech='+encodeURIComponent(p[TECH])+'&log='+encodeURIComponent(p[LOG]));
 if(!r.ok)throw Error();const {rows}=await r.json();if(box.dataset.part!==stamp)return;
 const table=document.createElement('table');table.className='rotation-table';const head=table.createTHead().insertRow();
 for(const title of ['تاریخ مؤثر','منبع','قیمت (ریال)','تغییر نسبت به قبل']){const th=document.createElement('th');th.textContent=title;head.append(th);}
 const body=table.createTBody();let prior=null;
 for(const row of rows.filter(x=>x.price>0)){
  const tr=body.insertRow(),delta=prior===null?null:row.price-prior;
  for(const v of [row.day||'نامعلوم',priceSource(row.kind),rotFmt(row.price),delta===null?'—':(delta>0?'+':'')+rotFmt(delta)])tr.insertCell().textContent=v;
  prior=row.price;
 }
 if(body.rows.length)box.append(table);else box.append('هنوز قیمت تاریخ‌دار برای این قطعه ثبت نشده است.');
 }catch{if(box.dataset.part===stamp)box.append('دریافت تاریخچهٔ قیمت انجام نشد.');}
}
function wireBasePrices(){
 const status=rotNode('baseStatus'),save=rotNode('baseSave');
 const canEdit=asmanPartsView.edit&&(!asmanPartsView.menus||asmanPartsView.menus.includes('upload'));
 for(const id of ['basePriceOpen','baseSave','baseFile','baseDay'])rotNode(id).disabled=!canEdit;
 rotNode('basePriceOpen').onclick=()=>showDialog('basePriceDialog');
 rotNode('baseDownload').onclick=async()=>{
  const header=['TechnicalCode','LogisticsCode','PartNamePer','Price'];
  const rows=new Map();
  for(const p of PARTS){const history=priceEvents.get(keyForPart(p))||[];const base=history.filter(r=>r.kind==='base').at(-1);
    rows.set(keyForPart(p),[p[TECH],p[LOG],p[NAME],base?base.price:(p[PRICE]>0?p[PRICE]:null)]);
  }
  try{await writePartsWorkbook([{name:'قیمت پایه',rows:[header,...rows.values()]}],'base-prices');}catch(e){status.textContent=e.message;}
 };
 save.onclick=async()=>{
  const file=rotNode('baseFile').files[0],day=partsDate(rotNode('baseDay').value);
  if(!day||!file){status.textContent='تاریخ مؤثر و فایل اکسل را مشخص کنید.';return;}
  save.disabled=true;
  try{
    const sheet=await readWorkbookRows(file);
    const start=sheet.findIndex(row=>row.map(rotHeader).includes('technicalcode'));
    const cols=(sheet[start]||[]).map(rotHeader);
    const indices=['technicalcode','logisticscode','partnameper','price'].map(x=>cols.indexOf(x));
    if(indices.includes(-1)||cols.includes('remaindqty'))throw Error('از قالب اکسل قیمت پایه استفاده کنید.');
    const rows=[];
    for(const [i,row] of sheet.slice(start+1).entries()){
      if(!row.some(x=>String(x??'').trim()))continue;
      const [tech,log,name,text]=indices.map(j=>String(row[j]??'').trim());
      const price=text?rotNumeric(text):null;
      if(!tech||!log||!name||(text&&(!Number.isSafeInteger(price)||price<=0)))throw Error('کد، نام یا قیمت ردیف '+rotFmt(start+i+2)+' معتبر نیست.');
      rows.push({tech,log,name,price});
    }
    const r=await fetch(priceEndpoint(),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({day,filename:file.name,version:basePriceVersion,rows})});
    const result=await r.json();if(!r.ok)throw Error(result.error||'ثبت قیمت انجام نشد.');
    await loadPriceSeries();update();rotAnalyze();status.textContent=result.added?rotFmt(result.added)+' ردیف قیمت پایه ثبت شد.':'این فایل با همین تاریخ قبلاً ثبت شده است.';
  }catch(e){status.textContent=e.message;}finally{save.disabled=false;}
 };
}

