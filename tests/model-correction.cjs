const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.argv[2]||'http://127.0.0.1:4190';
const url=base+'/editor?space=dream';
const tv={id:'test-tv',category:'TV',modelCode:'55LX1QKNA',displayName:'LG 올레드 포제'};
const scanResult=url+'&camera=collect&lgcam=registered&lgcam_item='+encodeURIComponent(JSON.stringify(tv));

async function verify(browser,width,height){
  const context=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:true});
  const page=await context.newPage();
  page.setDefaultTimeout(20000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const state=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lg-miniroom.state')||'{}'));
  const layout=()=>page.evaluate(()=>JSON.parse(localStorage.dotroom));
  const dialog=page.locator('#modelCorrection');
  const open=()=>button('이 모델이 아닌가요? 정정하기').tap();
  try{
    await page.goto(scanResult);
    if(width===320)await page.route('**/api/catalog/camera-products',route=>route.fulfill({status:503,body:'unavailable'}),{times:1});
    await open();
    if(width===320)await button('다시 불러오기').tap();
    const choices=dialog.locator('#correctionCandidates button');
    await choices.nth(2).waitFor();
    assert.equal(await choices.count(),3);
    const bounds=await dialog.boundingBox();
    assert.ok(bounds.x>=-1&&bounds.y>=-1&&bounds.x+bounds.width<=width+1&&bounds.y+bounds.height<=height+1);
    if(process.env.C05_SCREENSHOT&&width===390)await page.screenshot({path:process.env.C05_SCREENSHOT});
    const alternative=await choices.nth(1).getAttribute('data-model');
    const originalLayout=await layout();
    await choices.nth(1).tap();
    assert.match(await page.locator('#collectedUse').innerText(),new RegExp(alternative));
    assert.deepEqual((await state()).collection||[],[]);
    await open();await button('모델 확인 뒤로 가기').tap();
    assert.match(await page.locator('#collectedUse').innerText(),new RegExp(alternative));
    await open();await page.locator('#correctionSearchOpen').tap();
    const query=page.getByLabel('모델명 또는 제품명');
    await query.fill('LZ-H154GB');
    assert.match(await page.locator('#correctionStatus').innerText(),/일치하는 제품이 없어요/);
    await query.fill('휘센');
    assert.ok(await dialog.locator('#correctionMatches button').count()>0);
    await query.fill('rd21gsgr');
    await dialog.locator('[data-model="RD21GSGR"]').tap();
    assert.match(await page.locator('#collectedUse').innerText(),/RD21GSGR/);
    assert.deepEqual((await state()).collection||[],[]);
    await button('인벤토리에 보관').tap();await button('인벤토리 보기').tap();
    await page.locator('#routineBag[open]').waitFor();
    const key='catalog:dryer:RD21GSGR';
    assert.deepEqual((await state()).collection,[key]);
    assert.equal((await state()).photoSelections[key].decision,'corrected');
    assert.deepEqual(await layout(),originalLayout);
    await page.reload();
    assert.deepEqual((await state()).collection,[key]);
    await button('＋ 가전 촬영').tap();
    await page.waitForURL('**/scan?**');
    await page.getByTestId('album-input').waitFor({state:'attached'});
    if(width===390){
      const png=await page.evaluate(()=>{
        const canvas=document.createElement('canvas');canvas.width=240;canvas.height=160;
        return canvas.toDataURL().split(',')[1];
      });
      await page.getByTestId('album-input').setInputFiles({name:'label.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
      await page.getByTestId('confirm').waitFor();
    }
    await page.getByRole('button',{name:'카탈로그에서 직접 찾기',exact:true}).first().click();
    await dialog.locator('#correctionQuery:enabled').waitFor();
    assert.equal(new URL(page.url()).search,'?space=dream');
    await query.fill(tv.modelCode);
    await dialog.locator('[data-model="'+tv.modelCode+'"]').tap();
    await open();await button('다시 촬영').tap();
    await page.waitForURL('**/scan?**');
    assert.equal(new URL(page.url()).searchParams.get('catalogSearch'),'1');
    await page.getByRole('button',{name:'닫기',exact:true}).tap();
    await page.waitForURL(url);
    assert.deepEqual((await state()).collection,[key]);
    assert.deepEqual(await layout(),originalLayout);
    if(width===390){
      await page.goto(scanResult);await open();
      await dialog.locator('[data-model="'+alternative+'"]').tap();
      await button('드림룸에 놓기').tap();await button('여기에 놓기').tap();await page.locator('#scanPlaced').waitFor();
      const placedKey='catalog:tv:'+alternative;
      const placed=await layout();
      assert.equal(placed.layouts[placed.room].filter(item=>item.k===placedKey).length,1);
      assert.deepEqual((await state()).collection,[key,placedKey]);
      await page.reload();assert.deepEqual((await state()).collection,[key,placedKey]);
    }
    assert.deepEqual(errors,[]);
    console.log(width+'×'+height+' PASS suggested model, back, excluded model, name/code search, save only on confirmation, reload, camera direct search and retake');
  }finally{await context.close()}
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{for(const size of [[320,568],[390,844]])await verify(browser,...size)}
  finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
