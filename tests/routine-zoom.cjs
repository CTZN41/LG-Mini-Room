const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const withServer=require('./member-server.cjs');
withServer(async base=>{
  const engine=process.argv.includes('--webkit')?webkit:chromium;
  const browser=await engine.launch(engine===webkit?{}:{channel:'chrome'});
  try{
    const context=await browser.newContext({isMobile:true,hasTouch:true,viewport:{width:393,height:852},deviceScaleFactor:2,reducedMotion:'reduce'});
    const member=await context.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},
      data:{username:'zoom-owner',name:'zoom-owner',password:'012345',nickname:'zoom-owner'}});
    assert.equal(member.status(),201);
    const {id}=await member.json();
    const ac='camera-unit:FQ16ET4HSN';
    await require('./support/placed-routine-devices.cjs')(base,context,id,[['ac','에어컨','FQ16ET4HSN']]);
    const page=await context.newPage();
    page.setDefaultTimeout(9000);
    const tap=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'}).tap();
    const modal=page.locator('#dexPersonal:modal');
    const checkForm=async()=>{
      const fields=await modal.locator('input:not([type=radio],[type=checkbox]):visible,select:visible').evaluateAll(list=>
        list.map(el=>[el.getAttribute('aria-label'),parseFloat(getComputedStyle(el).fontSize)]));
      assert.ok(fields.length>=4&&fields.every(([,size])=>size>=16));
      assert.ok(await modal.evaluate(el=>el.querySelector('section').scrollWidth<=el.querySelector('section').clientWidth+1));
    };
    const bounds=()=>page.evaluate(()=>[visualViewport.scale,visualViewport.offsetLeft,visualViewport.offsetTop,
      scrollX,scrollY,document.documentElement.scrollWidth,document.body.getBoundingClientRect().width]);
    await page.goto(base+'/editor?space=my&app=thinq');
    await page.locator('#roomListAll').tap();
    const before=await bounds();
    await tap(page,'＋ 추가');await tap(page,'직접 만들기');
    await modal.getByLabel('루틴 이름').fill('냉방 테스트');
    await modal.getByLabel('시작 방식').selectOption('context');
    await modal.getByLabel('가전',{exact:true}).selectOption(ac);
    await modal.getByLabel('동작',{exact:true}).selectOption('air-cool');
    await modal.getByLabel('냉방 목표 온도').fill('23');
    await checkForm();
    await modal.getByLabel('시작 방식').selectOption('manual');
    await tap(modal,'내 루틴에 저장');await modal.waitFor({state:'hidden'});
    await page.evaluate(()=>roomStorage.whenSynced());
    assert.deepEqual(await bounds(),before);
    for(const width of [393,320]){
      await page.setViewportSize({width,height:width===320?568:852});
      await page.locator('.shelf-row').first().waitFor();
      const initial=await bounds();
      await tap(page,'상세');await tap(page.locator('#inventoryRoutineDetail:modal'),/^(수정|내 설정)$/);
      await modal.getByLabel('냉방 목표 온도').fill('24');
      await checkForm();
      await tap(modal,width===320?'설정 닫기':/^(수정 저장|내 루틴에 저장)$/);
      await modal.waitFor({state:'hidden'});
      await page.locator('.shelf-row').first().waitFor();
      assert.deepEqual(await bounds(),initial);
    }
    console.log('PASS',engine.name(),'create / edit / cancel, stable viewport');
  }finally{await browser.close()}
}).catch(err=>{console.error(err);process.exitCode=1});
