const assert=require('node:assert/strict');
const {randomUUID,randomInt}=require('node:crypto');
const {chromium}=require('playwright');
const capture=require('./support/capture-appliance.cjs');
const withServer=require('./member-server.cjs');

async function check(base){
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const api=base+'/api/members/';
    const account=await page.request.post(api+'join',{headers:{'X-Miniroom':'1'},data:{
      username:'qa-'+randomUUID().slice(0,16),name:'수집 검수',nickname:'수집 검수',completedIntro:true,
      password:String(randomInt(1000000)).padStart(6,'0')}});
    assert.equal(account.status(),201);
    const wallet=async()=>{const r=await page.request.get(api+'wallet');assert.ok(r.ok());return r.json()};
    const collect=async(modelCode,category)=>{
      await capture(page,{id:modelCode,modelCode,displayName:category,category});
      await page.getByRole('button',{name:'인벤토리에 보관',exact:true}).tap();
      await page.locator('#scanStored[open]').waitFor();
      await page.evaluate(()=>miniroomStorage.whenSynced());
    };
    const room=base+'/editor?space=dream';
    await page.goto(room);
    await collect('27U411A','모니터');
    async function checkTotal(n){
      await page.locator('#roomXpText').filter({hasText:new RegExp('^'+String(n/2).replace('.','\\.')+'/10$')}).waitFor({state:'attached',timeout:12000});
      const w=await wallet();assert.equal(w.xp,n/2);assert.equal(w.points,n);assert.equal(w.counts.collection,n);
    }
    await checkTotal(1);
    await page.goto(room);await collect('55LX1QKNA','TV');await checkTotal(2);
    await page.goto(room);await collect('55LX1QKNA','TV');await checkTotal(2);
    await page.goto(base+'/miniroom/home?space=dream');
    await page.locator('#xpText').filter({hasText:/^1\/10$/}).waitFor();
    console.log('PASS',base,'모니터 0.5 → TV 1 → 같은 TV 1 EXP, 재접속 홈 1/10');
  }finally{await browser.close()}
}
withServer(check).catch(error=>{console.error(error);process.exitCode=1});
