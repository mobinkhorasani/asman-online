// Resolve annual carry-in by logistics code. The underlying imported rows are immutable.
function partsDate(value){return AsmanDay.normalize(value);}
function partsSnapshotDate(snapshot){return partsDate(snapshot?.asOfDate)||AsmanDay.normalize(snapshot?.filename,true);}
function partsBalances(rows){
  const totals=new Map();
  for(const row of rows||[])totals.set(rotTech(row.log),(totals.get(rotTech(row.log))||0)+Number(row.qty||0));
  return totals;
}
function partsMismatch(a,b) {
  let codes=0,units=0;
  for(const code of new Set([...a.keys(),...b.keys()])){
    const diff=Math.abs((a.get(code)||0)-(b.get(code)||0));if(diff){codes++;units+=diff;}
  }
  return {codes,units};
}
function partsLedgerPlan(){
  const keys=rotMonthKeys().sort(), date=partsSnapshotDate(inventorySnapshot);
  const closeKey=date.slice(0,7), m=Number(date.slice(5,7)), d=Number(date.slice(8));
  const monthEnd=m<=6?31:m<=11?30:AsmanDay.isLeap(Number(date.slice(0,4)))?30:29;
  const stock=partsBalances(rotInventory()), result=new Map();
  const segments=[];let segment=null,previous='';
  for(const k of keys){
    const mo=rotGetMonth(k),opening=k.endsWith('/01')&&rotEdits.openings[k.slice(0,4)];
    if(opening?.complete){
      const base=partsBalances(opening.rows);
      if(segment&&segment.keys.at(-1)===previous&&rotMonthsBetween(previous,k).length===2)
        segment.anchors.push({key:previous,stock:base});
      segment={base,keys:[],anchors:[]};segments.push(segment);
    }
    else if(previous&&rotMonthsBetween(previous,k).length!==2)segment=null;
    if(!Array.isArray(mo.rows)||!mo.hasInflow||mo.rows.some(r=>r[3]==null))segment=null;
    if(segment)segment.keys.push(k);
    previous=k;
  }
  for(const seg of segments){
    if(d===monthEnd&&seg.keys.includes(closeKey))seg.anchors.push({key:closeKey,stock});
    const lastEvidence=seg.anchors.map(a=>a.key).sort().at(-1)||'';
    function run(selected,explore){
      let bal=new Map(seg.base),matched=seg.anchors.length>0,history=new Map();
      for(const k of seg.keys){
        const mo=rotGetMonth(k),begin=new Map(bal),inc=new Map(),jan=k.endsWith('/01');
        for(const row of mo.rows){const key=rotTech(row[1]);inc.set(key,(inc.get(key)||0)+row[3]);}
        const feasible=jan&&[...begin.values()].some(q=>q>0)&&[...begin].every(([key,q])=>q>=0&&(inc.get(key)||0)>=q);
        const mode=mo.carryMode||'auto';
        if(feasible&&k<=lastEvidence&&mode==='auto'&&explore&&!selected.has(k))return {fork:k};
        const deduct=feasible&&(mode==='included'||(mode==='auto'&&selected.get(k)===true));
        const carry=deduct?new Map(begin):new Map();
        for(const [key,q] of carry)bal.set(key,bal.get(key)-q);
        for(const row of mo.rows){const log=rotTech(row[1]);bal.set(log,(bal.get(log)||0)+row[3]-row[4]);}
        history.set(k,{begin,end:new Map(bal),carry,mode,feasible,invalid:mode==='included'&&!feasible});
        for(const anchor of seg.anchors.filter(a=>a.key===k)){
          const check=partsMismatch(bal,anchor.stock);
          if(check.codes)matched=false;
          const previousCheck=history.get(k).check;
          if(!previousCheck||previousCheck.units<check.units)history.get(k).check=check;
        }
      }
      return {history,matched};
    }
    const queue=[new Map()],solutions=[];
    for(let i=0;i<queue.length&&queue.length<=64;i++){
      const selected=queue[i],test=run(selected,true);
      if(test.fork){for(const choice of [false,true])queue.push(new Map([...selected,[test.fork,choice]]));}
      else if(test.matched)solutions.push(test);
    }
    const best=solutions.length===1&&queue.length<=64?solutions[0]:run(new Map(),false);
    for(const [k,entry] of best.history){
      entry.confirmed=solutions.length===1&&queue.length<=64&&k<=lastEvidence;entry.inferred=entry.carry.size>0&&entry.mode==='auto';
      result.set(k,entry);
    }
  }
  return result;
}
function partsOperationalRows(key,month,ledger){
  const carry=new Map(ledger.get(key)?.carry||[]);
  return (month?.rows||[]).map(row=>{
    const log=rotTech(row[1]),q=Math.min(carry.get(log)||0,row[3]||0);
    if(!q)return row;
    carry.set(log,carry.get(log)-q);
    const copy=row.slice();copy[3]-=q;return copy;
  });
}
function partsForecastScore(families,end){
  const keys=rotMonthKeys().filter(k=>k<=end&&Array.isArray(rotGetMonth(k)?.rows));
  if(keys.length<7)return null;
  const canon=rotBuildAliases(),daily=new Map();
  for(const k of keys){
    const mo=rotGetMonth(k),map=new Map();daily.set(k,map);
    for(const r of mo.rows){const t=canon(r[0]);map.set(t,(map.get(t)||0)+Number(r[4]||0));}
  }
  let error=0,actual=0,bias=0,months=0;
  for(const k of keys.slice(-9)){
    const prior=rotWindow(k,7).slice(0,6);if(!prior.every(x=>daily.has(x)))continue;
    months++;for(const f of families){
      const rates=prior.map(x=>(daily.get(x).get(f.code)||0)*26/rotGetMonth(x).workdays);
      const mean=n=>rates.slice(-n).reduce((a,b)=>a+b,0)/n;
      const estimate=(.5*mean(1)+.3*mean(3)+.2*mean(6))*rotGetMonth(k).workdays/26;
      const out=daily.get(k).get(f.code)||0;actual+=out;error+=Math.abs(estimate-out);bias+=estimate-out;
    }
  }
  return actual?{months,error:100*error/actual,bias:100*bias/actual}:null;
}

