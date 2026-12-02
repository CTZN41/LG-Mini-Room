const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(12000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const res=await page.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},
      data:{name:'검수',nickname:'방 검수',username:'room-controls',password:'123456'}});
    assert.equal(res.status(),201);
    await page.goto(base+'/miniroom/home?space=my');
    await page.locator('#editMessage:not([disabled])').waitFor();
    assert.equal(await page.locator('#shoot').count(),0);
    await page.locator('#roomTab').tap();
    await page.locator('body.personal-browse[data-space=my]').waitFor();
    assert.ok(await page.locator('#roomShortcuts').isHidden());
    assert.ok(await page.locator('#living').isHidden());
    assert.equal(await page.locator('.camera, #scanDream').count(),0);
    assert.equal(await page.locator('#lifeActions button:visible').count(),0);
    assert.equal(await page.locator('.thinq-tabs a:visible').count(),5);
    await page.locator('#more').tap();await page.locator('#libraryButton').tap();await page.locator('#libraryDemo').waitFor();
    assert.equal(await page.getByRole('button',{name:/촬영|추가하기/}).count(),0);
    await page.locator('#libraryDemo').tap();
    await page.locator('#library .close').tap();
    assert.ok(await page.locator('#living').isHidden());
    await page.locator('#more').tap();await page.locator('#myRoomRoutines').tap();
    await page.locator('#routineTools').getByRole('button',{name:'＋ 추가'}).tap();
    await page.locator('#shelfAdd:modal').waitFor();await page.keyboard.press('Escape');
    await page.locator('#routineTools').getByRole('button',{name:'닫기'}).tap();
    await page.locator('#more').tap();await page.locator('#editMode').tap();
    await page.locator('body.personal-edit').waitFor();await page.locator('#editMode').tap();
    await page.locator('body.personal-browse').waitFor();
    assert.ok(await page.locator('#roomShortcuts').isHidden());
    await page.goto(base+'/editor?space=my&app=thinq&homeAction=shop&shopTab=sale');
    await page.locator('#decorShop:modal').waitFor();assert.ok(await page.locator('[data-shop=sale]').isHidden());
    await page.goto(base+'/editor?space=my&app=thinq&homeAction=scan');
    await page.locator('body.personal-browse').waitFor();assert.ok(page.url().startsWith(base+'/editor'));
    await page.goto(base+'/editor?space=dream&app=thinq');
    await page.locator('body.personal-browse[data-space=dream]').waitFor();
    assert.equal(await page.locator('#roomBelow').getByText('수집한 가전',{exact:true}).count(),0);
    assert.equal(await page.locator('#roomBelow').getByRole('button',{name:/전체 보기/}).count(),0);
    assert.ok(await page.locator('#living').isHidden());
    assert.equal(await page.locator('.room-stage #routineBagButton, .room-stage #editMode').count(),0);
    await page.locator('#sideInventory').tap();await page.locator('html[data-inventory-entry=ready] #routineBag[open]').waitFor();
    await page.locator('#sideMiniroom').tap();
    await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
    await page.locator('body.room-overview.personal-edit').waitFor();
    await page.locator('#overviewEdit').tap();await page.locator('#overview').tap();
    const camera=page.locator('#scanDream');
    // White button with a pink icon and a soft shadow, not the old dark offset shadow.
    assert.deepEqual(await camera.evaluate(b=>{const s=getComputedStyle(b);return [s.backgroundColor,s.color,s.boxShadow]}),
      ['rgb(255, 255, 255)','rgb(255, 95, 156)','rgba(38, 36, 54, 0.16) 0px 3px 10px 0px']);
    const chooser=page.waitForEvent('filechooser');await camera.tap();
    assert.equal(await (await chooser).element().getAttribute('capture'),'environment');
    assert.deepEqual(errors,[]);
    console.log('PASS 360×780 My Room controls, Dream room without collection strip and native capture input, shop guards, 5 ThinQ tabs');
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
