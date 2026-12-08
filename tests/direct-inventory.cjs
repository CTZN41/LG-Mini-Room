const assert=require('node:assert/strict');
const {randomUUID,randomInt}=require('node:crypto');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const {DatabaseSync}=require('node:sqlite');

async function check(base,desktop=false,file){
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
    const {dexTotal:expectedTotal}=await import('../public/dream-dex.mjs');
    const progress=page.locator('#bookProgress');
    const showBook=async()=>{
      await page.locator('[data-bag=routine]').tap();
      await page.locator('#routineScope [data-mode=book]').tap();
    };
    async function verifyProgress(expected){
      await page.getByText('드림룸 도감 '+expected+'/'+expectedTotal,{exact:true}).waitFor();
      assert.deepEqual(await progress.evaluate(el=>[el.value,el.max,el.hidden]),[expected,expectedTotal,false]);
    }
    if(file){
      await page.goto(base+'/inventory?space=my&app=thinq&book=1');
      await verifyProgress(0);
      const db=new DatabaseSync(file);
      try{
        const insert=db.prepare('INSERT INTO dex_award(owner,card) VALUES(?,?)');
        for(const id of ['B03','B03-01','B08'])insert.run(owner,id);
      }finally{db.close()}
    }
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const bag=page.locator('html[data-inventory-entry="ready"] #routineBag[open]');
    for(const route of ['/miniroom/home?space=dream','/miniroom/home?space=my','/members#search','/members#profile','/members?visit='+owner+'&space=dream#guestbook','/editor?space=my&app=thinq','/editor?space=dream&app=thinq']){
      await page.goto(base+route);
      const binding=page.locator(route.startsWith('/editor')?'#spaces':'#sheet');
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
      await showBook();
      if(file)await verifyProgress(3);
      await bag.locator('#routineScope [data-mode=mine]').tap();
      assert.ok(await progress.isHidden());
      await bag.locator('#routineScope [data-mode=book]').tap();
      if(file)await verifyProgress(3);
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
    if(file){
      const discoveries='**/api/members/dream-discoveries';
      await page.route(discoveries,route=>route.fulfill({status:503,body:'offline'}));
      await page.goto(base+'/inventory?space=my&app=thinq&book=1');
      const dexRetry=bag.getByRole('button',{name:'도감 기록 다시 확인'});
      await dexRetry.waitFor();
      assert.ok(await progress.isHidden());
      await page.unroute(discoveries);
      let complete;
      const waitForSwitch=new Promise(resolve=>{complete=resolve});
      await page.route(discoveries,async route=>{
        await waitForSwitch;
        await route.continue();
      },{times:1});
      const pending=page.waitForRequest(discoveries);
      await dexRetry.tap();await pending;
      await bag.getByRole('button',{name:'가구',exact:true}).tap();
      const loaded=page.waitForResponse(discoveries);
      complete();
      await loaded;
      assert.match(await page.locator('#bookCount').innerText(),/^가구 /);
      await showBook();await verifyProgress(3);
      const appliances='**/api/my-appliances';
      await page.route(appliances,route=>route.fulfill({status:503,body:'offline'}));
      await page.goto(base+'/inventory?space=dream&app=thinq&book=1');
      await verifyProgress(3);
      await page.unroute(appliances);
    }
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
if(require.main===module)withServer((base,file)=>check(base,false,file)).catch(e=>{console.error(e);process.exitCode=1});
module.exports=check;
