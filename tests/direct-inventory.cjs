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
    const frame=page.frameLocator('#inventoryFrame');
    const bag=frame.locator('#routineBag:modal');
    const ready=()=>frame.locator('html[data-inventory-entry="ready"] #routineBag:modal').waitFor();
    const host=page.locator('#inventoryOverlay');
    const link=page.locator('nav.side a[href^="/inventory"]');
    const routes=[
      ['/miniroom/home?space=dream'],['/miniroom/home?space=my'],
      ['/members#search','input[name=q]'],['/members#profile','#profileForm [name=nickname]'],
      ['/members?visit='+owner+'&space=dream#guestbook','#guestbook input'],['/members#quests']
    ];
    for(const [route,input] of routes){
      await page.goto(base+route);
      if(route.endsWith('#quests'))await page.locator('#dailyTasks li').first().waitFor();
      if(route.endsWith('#profile'))await page.locator('#accountDetails summary').tap();
      if(input)await page.locator(input).fill('팝업 열기 전 입력');
      await link.evaluate(a=>a.dataset.before='original');
      const scroll=await page.locator('main').first().evaluate(n=>{n.scrollTop=72;return n.scrollTop});
      await link.tap();await ready();
      assert.equal(page.url(),base+route);
      assert.ok(await host.evaluate(n=>n.matches(':modal')));
      const transparent=await bag.evaluate(n=>[n.ownerDocument.documentElement,n.ownerDocument.body].every(el=>getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)'));
      assert.ok(transparent);
      await bag.getByRole('button',{name:'루틴',exact:true}).tap();await bag.locator('#routineScope').waitFor();
      await bag.getByRole('button',{name:'가구',exact:true}).tap();
      if(route.endsWith('#profile'))await page.goBack();
      else if(route.endsWith('#search'))await bag.getByRole('button',{name:'인벤토리 닫기'}).tap();
      else await bag.getByRole('button',{name:'확인',exact:true}).tap();
      await host.waitFor({state:'detached'});
      assert.equal(page.url(),base+route);
      assert.equal(await link.getAttribute('data-before'),'original');
      assert.equal(await page.locator('main').first().evaluate(n=>n.scrollTop),scroll,route);
      if(input)assert.equal(await page.locator(input).inputValue(),'팝업 열기 전 입력');
    }
    await page.goto(base+'/miniroom/home?space=dream');await link.tap();await ready();
    await page.reload();await ready();assert.equal(page.url(),base+'/miniroom/home?space=dream');
    await bag.locator('#bookConfirm').tap();await host.waitFor({state:'detached'});
    const native=page.locator('#routineBag:modal');
    await page.goto(base+'/editor?space=my&app=thinq');await page.locator('#sideInventory').tap();await native.waitFor();
    await native.getByRole('button',{name:'인벤토리 닫기'}).tap();assert.equal(new URL(page.url()).pathname,'/editor');
    await page.goto(base+'/members#search');
    let resume,started;
    const blocked=new Promise(resolve=>{started=resolve}),hold=new Promise(resolve=>{resume=resolve});
    await page.route('**/dot-editor.js',async route=>{started();await hold;await route.continue()});
    await Promise.all([blocked,link.tap()]);
    try{await bag.getByRole('heading',{name:'인벤토리'}).waitFor();assert.ok(await link.isVisible())}
    finally{resume()}
    await ready();await page.keyboard.press('Escape');await host.waitFor({state:'detached'});
    await page.goto(base+'/miniroom/home?space=dream');await link.tap();await ready();
    await bag.locator('[data-family="TV"]').tap();await bag.locator('.bag-unit').first().tap();
    await page.waitForURL(base+'/editor?space=dream&app=thinq');await frame.locator('#bagPlaceConfirm').waitFor();
    await page.goBack();await host.waitFor({state:'detached'});
    await page.goto(base+'/inventory?space=dream&app=thinq');
    await page.locator('html[data-inventory-entry="ready"] #routineBag:modal').waitFor();
    await native.locator('[data-family="TV"]').tap();await native.locator('.bag-unit').first().tap();
    await page.waitForURL(base+'/editor?space=dream&app=thinq');await page.locator('#bagPlaceConfirm').waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS',base,'홈·마이룸·친구·설정·퀘스트, 가전·루틴·가구, 새로고침·복귀, 느린 로딩');
  }finally{await browser.close()}
}
if(require.main===module)withServer(base=>check(base)).catch(e=>{console.error(e);process.exitCode=1});
module.exports=check;
