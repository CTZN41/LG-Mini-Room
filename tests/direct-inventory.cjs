const assert=require('node:assert/strict');
const {randomUUID,randomInt}=require('node:crypto');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

async function check(base,desktop=false){
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:desktop?{width:1280,height:800}:{width:390,height:844},hasTouch:true,isMobile:!desktop});
    const signup=await page.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{
      name:'인벤토리 검수',nickname:'인벤토리 검수',username:'qa-'+randomUUID().slice(0,16),
      password:String(randomInt(1000000)).padStart(6,'0'),completedIntro:true}});
    assert.equal(signup.status(),201);
    const {id:owner}=await signup.json();
    const seeded=await page.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},data:{owner,
      key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:['catalog:tv:55LX1QKNA'],
        dreamLayout:{},myLayout:{},savedRoutines:[]})}});
    assert.ok(seeded.ok());
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const bag=page.locator('html[data-inventory-entry="ready"] #routineBag[open]');
    for(const route of ['/miniroom/home?space=dream','/miniroom/home?space=my','/members#search','/members#profile','/members?visit='+owner+'&space=dream#guestbook','/editor?space=my&app=thinq']){
      await page.goto(base+route);
      const binding=page.locator(route.startsWith('/editor')?'#spaces':route.startsWith('/members')?'.notebook:not([hidden])':'#sheet');
      await binding.waitFor();
      const rings=await binding.evaluate(n=>getComputedStyle(n,'::before').backgroundImage);
      assert.match(rings,/radial-gradient/,route);
      const border=route.startsWith('/members')?page.locator('#sheet'):binding;
      assert.equal(await border.evaluate(n=>getComputedStyle(n).borderTopStyle),'solid',route);
      const link=page.locator('nav.side a[href^="/inventory"],#sideInventory').first();
      await link.tap();await bag.waitFor();
      assert.equal(new URL(page.url()).pathname,'/inventory');
      assert.equal(await page.locator('#inventoryFrame,dialog:modal').count(),0);
      if(process.env.MINIROOM_INVENTORY_SCREENSHOT)await page.screenshot({path:process.env.MINIROOM_INVENTORY_SCREENSHOT});
      assert.equal(await page.locator('#sideInventory').getAttribute('aria-current'),'page');
      const [paper,nav]=await Promise.all([bag.boundingBox(),page.locator('#roomSide').boundingBox()]);
      assert.ok(paper.width>180 && paper.height>240 && paper.x+paper.width<=nav.x+2);
      assert.equal(await bag.evaluate(n=>getComputedStyle(n).borderTopStyle),'solid');
      assert.match(await bag.evaluate(n=>getComputedStyle(n,'::before').backgroundImage),/radial-gradient/);
      await bag.getByRole('button',{name:'루틴',exact:true}).tap();await bag.locator('#routineScope').waitFor();
      await bag.getByRole('button',{name:'가구',exact:true}).tap();await page.reload();await bag.waitFor();
      await page.goBack();assert.equal(page.url(),base+route);
    }
    await page.goto(base+'/inventory?space=dream&app=thinq');await bag.waitFor();
    await bag.locator('[data-family="TV"]').tap();await bag.locator('.bag-unit').first().tap();
    await page.waitForURL(base+'/editor?space=dream&app=thinq');await page.locator('#bagPlaceConfirm').waitFor();
    await page.goBack();await page.locator('body.personal-browse:not(.room-overview)').waitFor();
    assert.ok(await page.locator('#bagPlaceConfirm').isHidden());
    await page.goBack();await bag.waitFor();
    await page.locator('#sideMiniroom').tap();await page.waitForURL(base+'/editor?space=dream&app=thinq');
    const catalog='**/api/catalog/models?labels=1';
    await page.route(catalog,route=>route.fulfill({status:503,body:'offline'}));
    await page.goto(base+'/inventory?space=my&app=thinq');
    const retry=page.locator('#inventoryLoading button');
    await retry.waitFor();assert.ok(await page.locator('#roomSide').isVisible());
    await page.unroute(catalog);await retry.tap();await bag.waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS',base,'홈·미니룸·친구·설정·방명록의 고리와 실선, 독립 인벤토리, 배치·새로고침·뒤로 가기');
  }finally{await browser.close()}
}
if(require.main===module)withServer(base=>check(base)).catch(e=>{console.error(e);process.exitCode=1});
module.exports=check;
