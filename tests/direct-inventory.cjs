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
    const bag=page.locator('#routineBag:modal');
    const ready=()=>page.locator('html[data-inventory-entry="ready"] #routineBag:modal').waitFor();
    const routes=['/miniroom/home?space=dream','/miniroom/home?space=my','/members#search','/members#profile','/members#quests'];
    for(const route of routes){
      await page.goto(base+route);
      const link=page.getByRole('navigation',{name:'미니홈피 메뉴'}).getByRole('link',{name:'인벤토리',exact:true});
      await link.tap();await ready();
      assert.equal(new URL(page.url()).pathname,'/inventory');
      await bag.getByRole('button',{name:'루틴',exact:true}).tap();await bag.locator('#routineScope').waitFor();
      await bag.getByRole('button',{name:'가구',exact:true}).tap();
      if(route.endsWith('dream')){await page.reload();await ready()}
      await bag.getByRole('button',{name:'확인',exact:true}).tap();
      await page.waitForURL(base+route);
    }
    await page.goto(base+'/editor?space=my&app=thinq');await page.locator('#sideInventory').tap();await bag.waitFor();
    await bag.getByRole('button',{name:'인벤토리 닫기'}).tap();assert.equal(new URL(page.url()).pathname,'/editor');
    await page.goto(base+'/members#search');
    let resume,started;
    const blocked=new Promise(resolve=>{started=resolve}),hold=new Promise(resolve=>{resume=resolve});
    await page.route('**/dot-editor.js',async route=>{started();await hold;await route.continue()});
    await Promise.all([blocked,page.locator('nav.side a[href^="/inventory"]').evaluate(a=>a.click())]);
    try{await bag.getByRole('heading',{name:'인벤토리'}).waitFor();assert.equal(await page.locator('#view').isVisible(),false)}
    finally{resume()}
    await ready();await page.keyboard.press('Escape');await page.waitForURL(base+'/members#search');
    await page.goto(base+'/inventory?space=dream&app=thinq');await ready();
    await bag.locator('[data-family="TV"]').tap();await bag.locator('.bag-unit').first().tap();
    await page.waitForURL(base+'/editor?space=dream&app=thinq');
    await page.locator('#bagPlaceConfirm').waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS',base,'홈·마이룸·친구·설정·퀘스트, 가전·루틴·가구, 새로고침·복귀, 느린 로딩');
  }finally{await browser.close()}
}
if(require.main===module)withServer(base=>check(base)).catch(e=>{console.error(e);process.exitCode=1});
module.exports=check;
