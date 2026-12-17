const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
// Submit the same result as the camera and use the regular collection and placement controls.
async function collect(base,page,category,modelCode){
  const key=await page.evaluate(([family,model])=>ProductCatalog.matchModel(family,model),[category,modelCode]);
  assert.ok(key,category+' '+modelCode+' is in the live catalog');
  const query=new URLSearchParams({space:'dream',camera:'collect',lgcam:'registered',
    lgcam_item:JSON.stringify({id:key,modelCode,category,displayName:modelCode})});
  await page.goto(base+'/editor?'+query);
  await page.getByRole('button',{name:'인벤토리에 보관',exact:true}).tap();
  await page.locator('#storedBook').tap();
  const bag=page.locator('#routineBag');
  await bag.locator('[data-item="'+key+'"] .bag-unit').tap();
  await page.locator('#bagPlaceConfirm').tap();
  return key;
}
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const viewport of [{width:320,height:568},{width:390,height:844},{width:1150,height:750}]){
      const page=await browser.newPage({viewport,hasTouch:true,isMobile:viewport.width<700});
      page.setDefaultTimeout(9000);
      await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'thinq',devices:[
        {id:'unit-one',name:'거실 TV',category:'TV',modelCode:'55LX1QKNA'},
        {id:'unit-two',name:'침실 TV',category:'TV',modelCode:'55LX1QKNA'}]}}));
      // A saved routine may only bind a TV placed in My Room.
      for(const id of ['unit-one','unit-two']){
        await page.goto(base+'/editor?space=my&placeItem=catalog:tv:55LX1QKNA&deviceId='+id);
        await page.locator('#bagPlaceConfirm').tap();
        await page.getByRole('button',{name:'배치 완료',exact:true}).tap();
        await page.evaluate(()=>roomStorage.whenSynced?.());
      }
      await page.goto(base+'/editor?space=dream');
      await page.locator('#sideInventory').waitFor();
      await require('./support/place-movie-lighting.cjs')(page,base,{movieUnlocks:false});
      for(const [category,code] of [['TV','55LX1QKNA'],['로봇청소기','R560BL1']]){
        await collect(base,page,category,code);
        await page.locator('#dreamDex:modal .close').tap();
        await page.getByRole('button',{name:'배치 완료',exact:true}).tap();
      }
      await page.goto(base+'/inventory?space=dream&book=1');
      await page.getByRole('button',{name:'드림룸 도감 열기'}).tap();
      const dex=page.locator('#dreamDex:modal');
      await dex.locator('[data-dex-id=B13]').tap();assert.equal(await dex.locator('[data-register-card=B13]').count(),0);assert.match(await dex.innerText(),/모션·조도센서/);
      await dex.getByRole('button',{name:'전체 도감'}).tap();await dex.locator('[data-dex-id=B03]').tap();
      await dex.locator('[data-register-card=B03]').tap();
      const settings=page.locator('#dexPersonal:modal'),tv=settings.getByLabel('TV 켜기 · 필수');
      assert.equal(await tv.inputValue(),'');
      assert.equal(await tv.locator('option').count(),3);
      await tv.selectOption('unit-two');await settings.getByRole('button',{name:'내 루틴에 저장'}).tap();
      await settings.waitFor({state:'hidden'});await page.reload();await page.locator('#roomListAll').tap();
      const saved=page.locator('#lifeActions .shelf-row[data-routine-id]');
      await saved.getByRole('button',{name:'상세',exact:true}).tap();
      await page.locator('#inventoryRoutineDetail:modal').getByRole('button',{name:'수정',exact:true}).tap();
      assert.equal(await tv.inputValue(),'unit-two');await page.context().close();
      console.log('PASS',viewport,'inventory discovery, owned TV instances, reload and personal settings');
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
