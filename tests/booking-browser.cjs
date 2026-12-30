const {chromium}=require(process.env.ASMAN_PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
module.exports=async function run(app,cookie,setupDashboard){
 const browser=await chromium.launch({executablePath:process.env.ASMAN_TEST_BROWSER,headless:true});
 const page=await browser.newPage({viewport:{width:1380,height:950}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const [name,value]=cookie.split('=');await page.context().addCookies([{name,value,url:app.url}]);page.setDefaultTimeout(5000);
 const click=async name=>page.getByRole('button',{name,exact:true}).filter({visible:true}).first().click();
 async function inspectCalendar(view){
  const c=page.locator('.asman-slot-calendar:visible');await c.waitFor();
  await c.locator('.asman-slot-days button:enabled').first().click();
  const slots=c.locator('.available-time');assert.equal(await slots.count(),5);
  await c.getByRole('button',{name:'نمایش بیشتر'}).click();assert.equal(await slots.count(),10);
  await c.getByRole('button',{name:'نمایش بیشتر'}).click();assert.equal(await slots.count(),12);
  await slots.last().click();assert.equal(await slots.last().getAttribute('aria-pressed'),'true');
  await c.locator('.asman-slot-days button:enabled').nth(1).click();assert.equal(await slots.count(),5);
  await c.getByRole('button',{name:'نمایش بیشتر'}).click();assert.equal(await slots.count(),6);
  console.log(view+' calendar: 5 -> 10 -> 12, selected last time, switched day: 5 -> 6');
 }
 try{
  for(const width of [1380,360]){
   await page.setViewportSize({width,height:900});
   await page.goto(app.url);
   await page.locator('#logout:visible').waitFor();
   const shell=await page.evaluate(()=>{
    const box=id=>document.querySelector(id).getBoundingClientRect();
    const theme=box('#theme-toggle'),logout=box('#logout'),user=box('#signed-name'),brand=box('.top-start .brand');
    return {paired:Math.abs(theme.y+theme.height/2-logout.y-logout.height/2)<4,name:user.width>0&&Math.abs(user.y+user.height/2-brand.y-brand.height/2)<4,fit:logout.x>=0&&brand.right<=innerWidth+1};
   });
   assert.deepEqual(shell,{paired:true,name:true,fit:true});
   const toggle=page.locator('#theme-toggle');await toggle.click();assert.equal(await toggle.getAttribute('aria-pressed'),'true');await toggle.click();
  }
  await page.setViewportSize({width:1380,height:950});
  await page.goto(app.url+'/modules/booking?view=dealer&branch=main&nav=activities');
  const categories=page.locator('.category-strip');await categories.waitFor();
  const top=await categories.getByRole('switch').evaluateAll(nodes=>nodes.map(n=>Math.round(n.getBoundingClientRect().top)));
  assert.equal(new Set(top).size,1);
  await page.getByLabel('نام دستهٔ جدید').fill('دستهٔ آزمایشی رابط');
  await click('افزودن دستهٔ فعالیت');
  const category=categories.getByRole('switch',{name:'دستهٔ آزمایشی رابط'});
  await category.click();assert.equal(await category.getAttribute('aria-checked'),'false');
  await click('گروه‌های ظرفیت و قواعد');await page.locator('.capacity-guide summary').click();assert.ok(await page.locator('.capacity-guide li').first().isVisible());
  for(const view of ['dealer','customer']){
   await page.goto(app.url+'/modules/booking?view='+view+'&branch=main');
   if(view==='dealer')await click('ثبت نوبت جدید');
   const phone=page.locator(view==='dealer'?'.quick-booking form':'.customer-mobile-first').first();
   if(view==='dealer'){
    await phone.locator('input').first().fill('09000000066');
    await phone.getByRole('alert').filter({hasText:'فهرست مسدودی'}).waitFor();
    assert.ok(await phone.getByRole('button',{name:'ادامه'}).isDisabled());
   }
   await phone.locator('input').first().fill('09000000000');
   await phone.evaluate(f=>f.requestSubmit());await page.locator(view==='dealer'?'.quick-car-choice':'.cp34-car-choice').first().click();
   const profile=page.locator('.journey-profile');
   for(const width of [1280,768,390,320]){
    await page.setViewportSize({width,height:900});
    const aligned=await profile.evaluate(panel=>{
     const contact=panel.querySelector('.journey-contact').getBoundingClientRect();
     const vehicle=panel.querySelector('.journey-vehicle').getBoundingClientRect();
     return {stacked:vehicle.top>=contact.bottom-1,fits:panel.scrollWidth<=panel.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1};
    });
    assert.ok(aligned.fits,view+' profile exceeds '+width+'px');
    if(width===1280||width<=390)assert.equal(aligned.stacked,width<=390);
   }
   await page.setViewportSize({width:1380,height:950});
   if(view==='dealer'){
    await page.getByLabel('کارکرد خودرو · کیلومتر',{exact:true}).fill('15500');
    await click('انتخاب خدمات');
    const advice=page.locator('.service-advice-card:not(.prior-periodic)');await advice.waitFor();
    const previous=page.locator('.prior-periodic');await previous.waitFor();assert.equal(await previous.count(),1);
    assert.match(await previous.innerText(),/طبق کیلومتر در بازه نیست/);
    await previous.getByRole('button').click();assert.equal(await previous.getByRole('button').getAttribute('aria-pressed'),'true');
    await previous.getByRole('button').click();
    const outside=page.getByLabel('شرح درخواست خارج از فهرست خدمات');
    await outside.fill('درخواست اختصاصی آزمون');
    const next=page.getByRole('button',{name:'بررسی زمان‌های مراجعه',exact:true});assert.ok(await next.isDisabled());
    await page.locator('.quick-group-picks input').first().fill('1');assert.ok(await next.isEnabled());
    await next.click();await page.locator('.asman-slot-calendar:visible').waitFor();
    await click('ویرایش خدمات');await outside.fill('');
    await page.getByPlaceholder('نام خدمت یا نشانه مشکل، مثلاً کولر خنک نمی‌کند').fill('بازدید آزمایشی خودرو');
    await page.locator('.operator-service-results button').filter({hasText:'بازدید آزمایشی خودرو'}).first().click();
    await click('بررسی زمان‌های مراجعه');
   }else{
    await page.getByPlaceholder('مثلاً 8900').fill('15500');await click('ادامه به انتخاب شعبه');await click('ادامه به شرح درخواست');
    await page.locator('.issue-guide-form textarea').fill('بازدید آزمایشی خودرو');await click('افزودن مورد');await click('ادامه به انتخاب خدمات');
    await page.locator('.service-layout').waitFor();
    const svc=page.locator('button').filter({hasText:'بازدید آزمایشی خودرو'}).filter({visible:true});
    if(await svc.count())await svc.first().click();
    await page.locator('.selected-services button.primary,.service-layout button.primary').filter({hasText:'زمان'}).last().click();
   }
   await inspectCalendar(view);
   if(view==='customer'){
    const tables=page.locator('.receipt-tables table');assert.equal(await tables.count(),2);
    for(const width of [1380,360]){
     await page.setViewportSize({width,height:900});
     const coords=await tables.evaluateAll(ts=>ts.map(x=>Math.round(x.getBoundingClientRect().top)));
     assert.equal(coords[0]===coords[1],width>680);
    }
   }
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(app.url+'/modules/booking?view=dealer&branch=main&nav=gate');
  await click('ثبت ورود بدون نوبت');
  const dialog=page.getByRole('dialog',{name:'ثبت ورود بدون نوبت'});
  await dialog.waitFor();
  const bounds=await dialog.boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=391);
  await dialog.getByLabel('نام مشتری').fill('مراجعه آزمایشی');
  await dialog.getByLabel('شماره موبایل').fill('۰۹۰۰۰۰۰۰۱۸۱');
  await dialog.getByLabel('نام خودرو').fill('خودرو آزمایشی');
  await dialog.getByLabel('کارکرد (کیلومتر)').fill('۱۵۰۰');
  await dialog.getByLabel('شماره شاسی (اختیاری)').fill('TESTVIN000000001');
  await dialog.getByLabel('پذیرشگر').selectOption({index:1});
  const plate=dialog.locator('.iran-plate input');
  for(const [i,v] of ['34','ب','567','22'].entries())await plate.nth(i).fill(v);
  await dialog.getByRole('button',{name:'ثبت ورود',exact:true}).click();
  await page.locator('.gate-row').filter({hasText:'مراجعه آزمایشی'}).waitFor();
  const row=page.locator('.gate-row').filter({hasText:'مراجعه آزمایشی'});
  assert.match(await row.locator('.gate-car').innerText(),/TESTVIN000000001/);
  assert.equal((await row.locator('.staff-creator').innerText()).trim(),'');
  assert.match(await row.locator('.staff-creator').getAttribute('aria-label'),/ورود بدون نوبت/);
  console.log('Mobile gate: 390px form, accepted Persian digits, VIN below vehicle, new vehicle visible.');
  const {today,tomorrow}=await setupDashboard();
  await page.setViewportSize({width:1380,height:950});
  await page.goto(app.url+'/modules/booking?view=dealer&branch=main&nav=management');
  const chart=page.locator('.forecast-grid');await chart.waitFor();
  assert.equal(await chart.locator('.forecast-day').count(),15);
  assert.match(await chart.locator('[data-forecast-date="'+today+'"]').innerText(),/امروز/);
  assert.match(await chart.locator('[data-forecast-date="'+tomorrow+'"]').innerText(),/تعطیل/);
  const station=page.locator('.station-chart');
  await station.locator('.recharts-bar-rectangle path').filter({visible:true}).last().hover({position:{x:12,y:6}});
  const free=station.locator('.recharts-tooltip-item').filter({hasText:'خالی'}).first();
  await free.waitFor();assert.equal(await free.evaluate(el=>getComputedStyle(el).color),'rgb(38, 59, 86)');
  assert.deepEqual(errors,[]);
 }catch(e){console.error('UI state:',(await page.locator('body').innerText()).slice(-1800),'errors:',errors);throw e}
 finally{await browser.close()}
};
