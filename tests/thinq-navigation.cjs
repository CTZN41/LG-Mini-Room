const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const tapItem=require('./support/tap-room-item.cjs');

async function check(base,browser, width, height) {
  const page = await browser.newPage({viewport:{width,height}, isMobile:true, hasTouch:true});
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  page.on('response',response => { if (response.status() >= 400) errors.push(response.url()); });
  const nav = page.getByRole('navigation',{name:'ThinQ 하단 메뉴'});
  const tab = name => nav.getByRole('link',{name,exact:true});
  async function enterMiniHome(){
    await page.waitForURL('**/miniroom/start');
    await page.getByRole('link',{name:'문 열고 들어가기'}).tap();
    await page.getByRole('button',{name:'건너뛰기',exact:true}).tap();
    await page.waitForURL('**/miniroom/home?space=dream');
  }
  async function checkNav(name) {
    // A tab tap slides the highlight first and opens the page about 0.2s later, so wait for the new page.
    await nav.locator('a[aria-current=page]').filter({hasText:name}).waitFor();
    await nav.waitFor();
    const labels=['홈','디바이스','마이룸','케어','메뉴'];
    assert.equal(await nav.getByRole('link').count(),labels.length);
    for(const [i,label] of labels.entries()){
      assert.equal(await tab(label).count(),1);
      assert.equal(await nav.getByRole('link').nth(i).getAttribute('href'),await tab(label).getAttribute('href'));
    }
    assert.equal(await tab(name).getAttribute('aria-current'),'page');
    for (const link of await nav.getByRole('link').all()) {
      const r = await link.boundingBox();
      assert.ok(r.width >= 44 && r.height >= 44 && r.x >= 0 && r.y+r.height <= height+1);
    }
  }
  const myState = () => page.evaluate(() => roomStorage.getItem('lg-miniroom.dot.my'));
  try {
    await join(page,base,'nav-'+width);await page.goto(base);
    await checkNav('홈');
    assert.ok(await page.locator('.home-art').evaluate(img => img.complete && img.naturalWidth > 0));
    for (const name of ['디바이스','케어','메뉴']) { await tab(name).tap(); await checkNav(name); }
    await page.getByRole('link',{name:'LG 미니룸'}).tap();
    await enterMiniHome();
    await checkNav('마이룸');
    await tab('홈').tap();await tab('마이룸').tap();
    await page.waitForURL('**/miniroom/home?space=dream');await page.locator('#roomTab').tap();await page.locator('#myLink').tap();
    await page.waitForURL('**/editor?space=my&app=thinq');
    await page.goto(base+'/editor?space=my&homeAction=registered&app=thinq');
    await page.locator('#libraryDemo').tap();await page.locator('#library .close').tap();
    await page.locator('#rooms [data-room=B]').tap();
    const before=JSON.parse(await myState()).layouts.B.length;
    const bag=page.locator('#routineBag');
    await page.locator('#sideInventory').tap();
    await bag.locator('[data-family="냉장고"]').tap();await bag.locator('.bag-unit').filter({hasText:'미배치'}).first().tap();
    await page.getByRole('button',{name:'여기에 놓기'}).tap();
    await page.locator('body.personal-edit #editMode').tap();
    assert.equal(JSON.parse(await myState()).layouts.B.length,before+1);
    await page.locator('#sideInventory').tap();await bag.locator('[data-bag=routine]').tap();
    await bag.locator('[data-mode=book]').tap();await bag.locator('[data-card-id="movie-night"] .routine-card').tap();
    await bag.getByRole('button',{name:'루틴 가져오기',exact:true}).tap();
    const dialog=page.locator('#importRoutineDialog:modal');
    await dialog.getByLabel(/TV 켜기/).selectOption('my-tv-2');
    await dialog.getByRole('button',{name:'내 루틴에 추가'}).tap();
    await bag.locator('#savedRoutineList [data-routine-id="movie-night"]').waitFor();
    await page.locator('#sideMiniroom').tap();await page.locator('body.personal-browse #overview').waitFor();
    await page.evaluate(()=>roomStorage.whenSynced());const layout = await myState();
    assert.equal(JSON.parse(layout).room,'B');
    await checkNav('마이룸');
    const scene = await page.locator('#view').boundingBox();
    const bar = await nav.boundingBox();
    assert.ok(scene.height > 80 && scene.y+scene.height <= bar.y);
    await tab('홈').tap();
    await checkNav('홈');
    await page.goBack();
    await checkNav('마이룸');
    await page.reload();
    await page.locator('body.personal-browse #sideInventory').waitFor();
    assert.equal(await myState(), layout);
    await tab('메뉴').tap(); await checkNav('메뉴'); await tab('마이룸').tap();
    await page.waitForURL('**/miniroom/home?space=dream');await checkNav('마이룸');await page.locator('#roomTab').tap();await page.locator('#myLink').tap();await page.waitForURL('**/editor?space=my&app=thinq');await page.locator('body.personal-browse #sideInventory').waitFor();
    assert.equal(await myState(),layout);
    assert.deepEqual(errors,[]);
    console.log(width+'×'+height+' passed menus, room entry, movie save and restore');
  } finally { await page.context().close(); }
}
async function checkImportedEntry(base,browser,width,height){
  const p=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  const button=name=>p.getByRole('button',{name,exact:true});
  const tap=name=>button(name).tap();
  p.setDefaultTimeout(8000);
  try{
    await join(p,base,'import-'+width);await p.goto(base+'/editor?space=dream&app=thinq');
    const item={id:'test-robot',modelCode:'R560BL1',displayName:'로봇청소기',category:'로봇청소기'};
    const result=new URL(p.url());
    result.searchParams.set('camera','collect');result.searchParams.set('lgcam','registered');
    result.searchParams.set('lgcam_item',JSON.stringify(item));
    await p.goto(result.href);await p.locator('#placeCollected').tap();
    await tap('여기에 놓기');await tap('배치 완료 안내 닫기');
    const robotId=await p.evaluate(()=>{
      const s=JSON.parse(roomStorage.getItem('dotroom'));
      return s.layouts[s.room].find(o=>o.k==='catalog:robot:R560BL1').id;
    });
    await tapItem(p,robotId,'dotroom');await tap('청소 시간');await tap('미리보기');await tap('내 방에 맞추기');
    await button('방 둘러보기').waitFor();
    assert.equal(await p.locator('#lifeTitle').innerText(),'청소 시간 연결');
    const entry=p.url();
    await tap('방 둘러보기');await p.reload();await p.locator('body.personal-browse').waitFor();
    assert.ok(await p.locator('#living').isHidden());
    assert.ok(!new URL(p.url()).searchParams.has('connect'));
    await p.goto(entry);await button('방 둘러보기').waitFor();await p.reload();await tap('가전 목록 불러오기');
    await button('등록 로봇청소기 배치').waitFor();
    assert.equal(await p.locator('#lifeTitle').innerText(),'청소 시간');
    assert.equal(await p.getByLabel('재생할 TV').count(),0);
    await p.reload();await p.locator('body.personal-browse #sideInventory').waitFor();
    await p.goto(entry);await button('등록 로봇청소기 배치').waitFor();
    assert.equal(await button('가전 목록 불러오기').count(),0);
    await p.goto(base+'/editor?space=my&connect=1&template=unknown-template');
    await p.locator('body.personal-browse #sideInventory').waitFor();
    assert.equal(await p.getByLabel('재생할 TV').count(),0);
    let devices=[];
    await p.route('**/api/my-appliances',route=>route.fulfill({json:{mode:'thinq',devices}}));
    await p.goto(base+'/editor?space=my&app=thinq');await p.locator('body.personal-browse #sideInventory').waitFor();
    await p.goto(base+'/editor?space=my&homeAction=registered&app=thinq');await p.locator('#library:modal').waitFor();
    assert.equal(await button('가전 목록 불러오기').count(),0);
    devices=[{id:'registered-tv',name:'내 TV',category:'TV',modelCode:'55LX1QKNA'}];
    await p.reload();await p.locator('body.personal-browse #sideInventory').waitFor();
    await p.goto(base+'/editor?space=my&homeAction=registered&app=thinq');await p.locator('#libraryItems [data-product]').first().waitFor();
    await p.goto(base+'/editor?space=my&app=thinq&connect=1');await p.getByLabel('재생할 TV').waitFor();
    await p.getByLabel('재생할 TV').selectOption('registered-tv');await tap('방 둘러보기');
    await p.reload();await p.locator('body.personal-browse #sideInventory').waitFor();
    assert.equal(await p.getByLabel('재생할 TV').count(),0);
    console.log(width+'×'+height+' passed Dream Room import, cancel, refresh, existing and empty account entry');
  }finally{await p.context().close()}
}
withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try { for (const size of [[320,568],[390,844]]) {await check(base,browser,...size);await checkImportedEntry(base,browser,...size);} }
  finally { await browser.close(); }
}).catch(error => { console.error(error); process.exitCode=1; });
