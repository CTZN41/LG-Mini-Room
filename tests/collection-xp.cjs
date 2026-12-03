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
    // A new appliance pays 10 EXP (one level) and 20 coins.
    async function checkTotal(n){
      await page.locator('#roomLevel').filter({hasText:'LV.'+(n+1)}).waitFor({state:'attached',timeout:12000});
      const w=await wallet();assert.equal(w.xp,n*10);assert.equal(w.points,n*20);assert.equal(w.counts.collection,n);
    }
    await checkTotal(1);
    await page.goto(room);await collect('55LX1QKNA','TV');await checkTotal(2);
    await page.goto(room);await capture(page,{id:'55LX1QKNA',modelCode:'55LX1QKNA',category:'TV',displayName:'TV'});
    await page.waitForURL(base+'/miniroom/home?space=dream');
    assert.equal((await wallet()).xp,20);
    await page.locator('#level').filter({hasText:'LV.3'}).waitFor();
    // Follow the first-level path through real controls with just one TV.
    const solo=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    solo.setDefaultTimeout(12000);
    const signup=await solo.request.post(api+'join',{headers:{'X-Miniroom':'1'},data:{
      username:'solo-'+randomUUID().slice(0,12),name:'첫 레벨',nickname:'첫 레벨',password:'184632',completedIntro:true}});
    assert.equal(signup.status(),201);
    await solo.goto(room);
    await capture(solo,{id:'55LX1QKNA',modelCode:'55LX1QKNA',category:'TV',displayName:'TV'});
    await solo.locator('#placeCollected').tap();
    // Collecting the first appliance already reaches LV.2: the level-up card has to be closed before going on.
    await solo.locator('.fx-level .fx-close').tap();await solo.locator('.fx-level').waitFor({state:'detached'});
    await solo.locator('#bagPlaceConfirm').tap();
    await solo.locator('#roomXpText').filter({hasText:'3/10'}).waitFor({state:'attached'});
    await solo.locator('#placedNext').tap();
    const sheet=solo.locator('.book-sheet[open]');
    await sheet.getByText('도감 첫 열람 +3 EXP').waitFor();
    await sheet.getByRole('button',{name:'다시 미리보기'}).tap();
    await solo.locator('#roomXpText').filter({hasText:'8/10'}).waitFor({state:'attached'});
    await solo.reload();
    const result=await (await solo.request.get(api+'wallet')).json();
    assert.equal(result.xp,18);assert.equal(result.level,2);assert.equal(result.points,320);
    await solo.close();
    console.log('PASS 360×780 처음 수집 → 배치 → 도감 상세 → 실행 → 새로고침, LV.2 · 320코인');
    console.log('PASS',base,'모니터 2 → TV 4 → 같은 TV 20 EXP, 재접속 홈 LV.3');
  }finally{await browser.close()}
}
withServer(check).catch(error=>{console.error(error);process.exitCode=1});
