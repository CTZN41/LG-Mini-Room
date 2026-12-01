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
    assert.ok(await page.locator('#shoot').isHidden());
    await page.locator('#roomTab').tap();
    await page.locator('body.personal-browse[data-space=my]').waitFor();
    assert.ok(await page.locator('#roomShortcuts').isHidden());
    assert.ok(await page.locator('#roomCards').isHidden());
    assert.ok(await page.locator('#living').isHidden());
    assert.ok(await page.locator('#scanDream').isHidden());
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
    await page.locator('#roomCardsTitle').getByText('수집한 가전').waitFor();
    assert.ok(await page.locator('#living').isHidden());
    const camera=page.locator('#scanDream');
    assert.equal(await camera.evaluate(b=>getComputedStyle(b).boxShadow),'none');
    const chooser=page.waitForEvent('filechooser');await camera.tap();
    assert.equal(await (await chooser).element().getAttribute('capture'),'environment');
    assert.deepEqual(errors,[]);
    console.log('PASS 360×780 My Room controls, Dream collection and native capture input, shop guards, 5 ThinQ tabs');
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
