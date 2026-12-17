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
    await open();
    const originalLayout=await layout();
    const query=dialog.locator('#correctionQuery');
    const search=async code=>{await query.fill(code);await query.press('Enter')};
    assert.equal(await dialog.locator('[data-model]').count(),0);
    await button('모델 확인 뒤로 가기').tap();
    await open();
    await search('휘센');await page.getByText(/일치하는 수집 제품이 없어요/).waitFor();
    await search('rd21gsgr');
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
    await page.goto(url);
    await page.waitForFunction(()=>typeof document.getElementById('libraryButton')?.onclick==='function');
    await page.locator('#scanDream').tap();
    await page.locator('.camera-entry .search').tap();
    await search(tv.modelCode);
    await dialog.locator('[data-model="'+tv.modelCode+'"]').tap();
    await open();
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),dialog.getByRole('button',{name:'카메라 사용'}).tap()]);
    assert.equal(await picker.element().getAttribute('capture'),'environment');
    assert.deepEqual((await state()).collection,[key]);
    assert.deepEqual(await layout(),originalLayout);
    assert.deepEqual(errors,[]);
    console.log(width+'×'+height+' PASS exact model search, correction, back, save only on confirmation, reload and retake');
  }finally{await context.close()}
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{for(const size of [[320,568],[390,844]])await verify(browser,...size)}
  finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
