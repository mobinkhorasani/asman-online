const {chromium}=require(process.env.ASMAN_PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
module.exports=async function run(app,cookie){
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
  for(const view of ['dealer','customer']){
   await page.goto(app.url+'/modules/booking?view='+view+'&branch=main');
   if(view==='dealer')await click('ثبت نوبت جدید');
   const phone=page.locator(view==='dealer'?'.quick-booking form':'.customer-mobile-first').first();
   await phone.locator('input').first().fill('09000000000');
   await phone.evaluate(f=>f.requestSubmit());await page.locator(view==='dealer'?'.quick-car-choice':'.cp34-car-choice').first().click();
   if(view==='dealer'){
    await page.getByLabel('کارکرد خودرو · کیلومتر',{exact:true}).fill('15500');
    await click('انتخاب خدمات');
    const advice=page.locator('.service-advice-card');await advice.waitFor();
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
  const plate=dialog.locator('.iran-plate input');
  for(const [i,v] of ['34','ب','567','22'].entries())await plate.nth(i).fill(v);
  await dialog.getByRole('button',{name:'ثبت ورود',exact:true}).click();
  await page.locator('.gate-row').filter({hasText:'مراجعه آزمایشی'}).waitFor();
  console.log('Mobile gate: 390px form, accepted Persian digits, optional VIN blank, new vehicle visible.');
  assert.deepEqual(errors,[]);
 }catch(e){console.error('UI state:',(await page.locator('body').innerText()).slice(-1800),'errors:',errors);throw e}
 finally{await browser.close()}
};
