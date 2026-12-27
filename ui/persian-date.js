(function(scope){
 const digits=value=>String(value??'').replace(/[۰-۹]/g,c=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(c)).replace(/[٠-٩]/g,c=>'٠١٢٣٤٥٦٧٨٩'.indexOf(c));
 const leapYears=new Map();
 function isLeap(y){
   if(!leapYears.has(y)){
     const formatter=new Intl.DateTimeFormat('en-US-u-ca-persian',{day:'numeric',month:'numeric',year:'numeric',timeZone:'UTC'});
     let leap=false;
     for(let i=19;i<=22;i++){
       const p=Object.fromEntries(formatter.formatToParts(Date.UTC(y+622,2,i)).map(x=>[x.type,x.value]));
       if(+p.year===y&&+p.month===12&&+p.day===30)leap=true;
     }
     leapYears.set(y,leap);
   }
   return leapYears.get(y);
 }
 function normalize(value,embedded=false){
   const text=digits(value).trim();
   const re=embedded?/(?<!\d)(1[34]\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/:/^(1[34]\d{2})[-/.](\d{1,2})[-/.](\d{1,2})$/;
   const match=re.exec(text);if(!match)return '';
   const year=+match[1],month=+match[2],day=+match[3],max=month<=6?31:month<=11?30:isLeap(year)?30:29;
   return month>=1&&month<=12&&day>=1&&day<=max?[year,String(month).padStart(2,'0'),String(day).padStart(2,'0')].join('/'):'';
 }
 const api={normalize,isLeap};
 if(typeof module==='object'&&module.exports)module.exports=api;
 else scope.AsmanDay=api;
})(globalThis);

