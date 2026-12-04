const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(8000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    let now=Date.parse('2026-12-04T05:58:00+09:00'),humidity=69;
    await page.clock.setFixedTime(now);
    await page.route('**/api/routine-context?*',r=>r.fulfill({json:{placeId:'seoul-jongno',
      weather:{temperature:28,humidity,observedAt:new Date(now).toISOString(),raining:false}}}));
    const earned=()=>page.evaluate(()=>['B01-01','B01-02'].filter(id=>JSON.parse(localStorage.getItem('miniroom.demo.dream-dex.v1')||'{}').earned?.includes(id)));
    for(const [category,modelCode,id] of [['에어컨','FQ16ET4HSN','catalog:ac:FQ16ET4HSN'],['공기청정기','AS235DWSA','catalog:purifier:AS235DWSA']]){
      const query=new URLSearchParams({space:'dream',camera:'collect',lgcam:'registered',lgcam_item:JSON.stringify({id,category,modelCode,displayName:modelCode})});
      await page.goto(base+'/editor?'+query);await page.getByRole('button',{name:'인벤토리에 보관',exact:true}).tap();
      await page.locator('#storedBook').tap();
      await page.locator('[data-item="'+id+'"] .bag-unit').tap();
      assert.deepEqual(await earned(),[]);await page.locator('#bagPlaceConfirm').tap();
      await page.getByRole('button',{name:'배치 완료',exact:true}).tap();
    }
    assert.deepEqual(await earned(),[]);
    now+=120000;await page.clock.setFixedTime(now);
    await page.reload();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('miniroom.demo.dream-dex.v1')||'{}').earned?.includes('B01-01'));
    assert.deepEqual(await earned(),['B01-01']);
    humidity=70;now+=60001;await page.clock.setFixedTime(now);
    await page.reload();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('miniroom.demo.dream-dex.v1')||'{}').earned?.includes('B01-02'));
    await page.goto(base+'/inventory?space=dream&book=1');
    await page.getByRole('button',{name:'드림룸 도감 열기'}).tap();await page.locator('[data-dex-id=B01]').tap();
    for(const id of ['B01-01','B01-02']){
      await page.locator('[data-card="'+id+'"] summary').tap();
      assert.ok(await page.locator('[data-register-card="'+id+'"]').isVisible());
    }
    assert.deepEqual(errors,[]);
    console.log('PASS mobile Chrome 390x844: collect two real catalog models, confirm placements, wait through dawn and humidity 69→70, reopen both unlocked cards');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
