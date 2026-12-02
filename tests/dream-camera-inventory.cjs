const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.argv[2]||'http://127.0.0.1:4174';
const tv={id:'test-tv',modelCode:'55LX1QKNA',displayName:'LG 올레드 포제',category:'TV'};
const key='catalog:tv:55LX1QKNA';

async function exercise(browser,width,height){
  const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,reducedMotion:width===320?'reduce':'no-preference'});
  page.setDefaultTimeout(8000);
  const errors=[];page.on('pageerror',err=>errors.push(err.message));
  const button=name=>page.getByRole('button',{name,exact:true});
  const tap=name=>button(name).tap();
  const state=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lg-miniroom.state')||'{}'));
  const layout=()=>page.evaluate(()=>JSON.parse(localStorage.dotroom));
  const dream=base+'/editor?space=dream';
  const scan=item=>require('./support/capture-appliance.cjs')(page,item);
  try{
    await page.route('**/api/my-appliances',route=>route.fulfill({json:{mode:'demo'}}));
    await page.goto(dream);await page.locator('#scanDream').waitFor();
    const original=await layout();
    await scan(null);assert.match(await page.locator('#notice').innerText(),/취소/);
    assert.ok(await page.locator('#library').isHidden());
    await scan({...tv,modelCode:'UNKNOWN'});await page.locator('#notice').filter({hasText:'일치하는 수집 모델이 없어요'}).waitFor();
    assert.ok(await page.locator('#library').isHidden());
    await scan({...tv,fullCode:tv.modelCode+'.BAD'});
    await page.locator('#scanReview[open]').waitFor();
    assert.equal((await state()).collection?.length||0,0);
    await tap('이 제품이 맞아요');
    assert.equal((await state()).collection?.length||0,0);
    await tap('인벤토리에 보관');await tap('인벤토리 보기');await page.locator('#bagItems li').waitFor();
    assert.equal(await page.locator('#bagItems li').count(),1);assert.equal(await page.locator('#bagItems .bag-unit').count(),1);
    assert.deepEqual(await layout(),original);
    await page.locator('#sideMiniroom').tap();await page.waitForURL(dream);await scan(tv);
    await page.getByText('이미 등록된 가전입니다.').waitFor();await page.waitForURL(base+'/?tab=home');
    await page.goto(dream);await page.locator('#roomListItems').getByRole('button',{name:'TV',exact:true}).tap();
    await page.locator('#bagItems [data-item="'+key+'"] .bag-unit').tap();await tap('여기에 놓기');
    await page.locator('#overviewEdit').tap();await page.reload();await page.locator('body.personal-browse').waitFor();
    const saved=await state(),room=await layout();
    assert.deepEqual(saved.collection,[key]);assert.equal(saved.collectionSources[key],'photo');
    assert.equal(saved.photoSelections[key].provider,'lg-camera');assert.equal(saved.cameraAppliances,undefined);
    assert.equal(room.layouts[room.room].filter(o=>o.k===key).length,1);
    await page.locator('#sideInventory').tap();await page.locator('[data-bag=routine]').tap();await page.locator('[data-mode=book]').tap();const movie=page.locator('[data-card-id="movie-night"]');
    await movie.locator('.routine-card').tap();
    const detail=page.locator('.book-sheet:modal');
    await detail.waitFor();assert.match(await detail.innerText(),/영화 보기/);
    assert.match(await detail.innerText(),/TV 켜기 · 필수 · 가능/);
    assert.match(await detail.innerText(),/커튼 닫기 · 선택 · 기기 없음/);
    await detail.getByRole('button',{name:'미리보기',exact:true}).tap();await tap('재생 종료');
    await page.reload();await page.locator('#sideInventory').tap();await page.locator('[data-bag=routine]').tap();await page.locator('[data-mode=book]').tap();await movie.waitFor();
    assert.equal(await page.locator('#bagRows article').count(),1);
    await movie.locator('.routine-card').tap();
    await detail.getByRole('button',{name:'다시 미리보기',exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log(width+'×'+height+' PASS scan handoff, cancel, unknown, store, rescan and place, reload, room isolation and routine details');
  }finally{await page.context().close();}
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{for(const [w,h] of [[320,568],[390,844]])await exercise(browser,w,h);}
  finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
