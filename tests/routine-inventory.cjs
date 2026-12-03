const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.argv[2]||'http://127.0.0.1:4173';
const products=[
  ['TV','55LX1QKNA','영화 보기'],
  ['세탁기','FG19WNR','의류 관리'],
  ['로봇청소기','R560BL1','청소 시간']
];

// Submit the same result as the camera and use the regular collection and placement controls.
async function collect(page,category,modelCode){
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
async function check(browser,viewport){
  const p=await browser.newPage({viewport,isMobile:viewport.width<700,hasTouch:true});
  p.setDefaultTimeout(5500);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'demo'}}));
  const btn=n=>p.getByRole('button',{name:n,exact:true});
  const tap=n=>btn(n).tap();
  const bag=p.locator('#routineBag');
  const row=name=>bag.locator('article').filter({has:p.getByRole('button',{name:name+' 상세',exact:true})});
  const press=async(name,action)=>{
    await row(name).getByRole('button',{name:name+' 상세'}).tap();
    await bag.locator('.book-sheet[open]').getByRole('button',{name:action,exact:true}).tap();
  };
  const open=async()=>{await tap('인벤토리');await p.locator('[data-bag=routine]').tap();await p.locator('[data-mode=book]').tap();await row('영화 보기').waitFor()};
  const close=()=>tap('인벤토리 닫기');
  async function checkMissingAirConditioner(){
    const card=row('쾌적한 방');
    assert.match(await card.innerText(),/미발견.*에어컨 필수/);
    await card.getByRole('button',{name:'쾌적한 방 상세'}).tap();
    const sheet=bag.locator('.book-sheet[open]');
    await sheet.waitFor();
    assert.equal(await sheet.getByRole('button',{name:/미리보기/}).count(),0);
    await sheet.getByRole('button',{name:'닫기',exact:true}).tap();
  }
  const state=()=>p.evaluate(()=>JSON.parse(localStorage['lg-miniroom.state']||'{}'));
  const discoveries=()=>p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('lg-miniroom.discovered.')).sort());
  await p.goto(base+'/editor?space=dream');
  await open();assert.equal(await row('영화 보기').locator('strong').first().innerText(),'???');assert.equal(await bag.locator('article').count(),4);assert.match(await row('영화 보기').innerText(),/미발견/);
  const items=bag.locator('#bagItems');
  const beforeBrowse=await p.evaluate(()=>localStorage.dotroom);
  await bag.getByRole('button',{name:'가전',exact:true}).tap();assert.match(await items.innerText(),/가전 촬영/);
  assert.ok(await bag.locator('[data-bag=furniture]').isVisible());
  await tap('루틴');assert.ok(await items.isHidden());
  assert.equal(await p.evaluate(()=>localStorage.dotroom),beforeBrowse);await close();
  for(const [category,code,routine] of products){
    const key=await collect(p,category,code);
    const count=()=>p.evaluate(k=>{
      const layout=JSON.parse(localStorage.dotroom);
      return layout.layouts[layout.room].filter(item=>item.k===k).length;
    },key);
    assert.equal(await count(),1);
    await tap('인벤토리');await bag.getByRole('button',{name:'가전',exact:true}).tap();await items.locator('[data-family="'+category+'"]').tap();
    await items.locator('.bag-info').tap();await tap('하나 더 놓기');await tap('여기에 놓기');
    assert.equal(await count(),2);
    await p.locator('#undo').tap();assert.equal(await count(),1);
    await tap('배치 완료');await open();assert.match(await row(routine).innerText(),/체험 가능/);
    await bag.getByRole('button',{name:'가전',exact:true}).tap();await items.locator('[data-family="'+category+'"]').tap();
    assert.match(await items.innerText(),/이 방에 1개 배치/);
    await tap('루틴');
    await press(routine,'미리보기');await btn('재생 종료').waitFor();await tap('재생 종료');await btn('재생 종료').waitFor({state:'hidden'});await close();
  }
  assert.equal((await discoveries()).length,3);
  await collect(p,'공기청정기','AS235DWSA');await tap('배치 완료');
  await p.reload();await open();
  await checkMissingAirConditioner();
  await bag.getByRole('button',{name:'가전',exact:true}).tap();
  assert.equal(await items.locator('li').count(),4);
  for(const family of [...products.map(p=>p[0]),'공기청정기']){
    await items.locator('[data-family="'+family+'"]').tap();
    assert.match(await items.innerText(),/이 방에 1개 배치/);
    await bag.locator('#bagGroupBack').tap();
  }
  await close();
  await p.locator('#myLink').tap();await btn('체험용 기기 사용').waitFor();await p.reload();await open();
  // Neither an air-conditioner model nor a required cooling action is supplied by a purifier.
  await checkMissingAirConditioner();
  for(const [,,name] of products){
    assert.match(await row(name).innerText(),/발견함/);
    await press(name,'다시 미리보기');await btn('인벤토리로 돌아가기').waitFor();
    assert.match(await p.locator('#lifeTitle').innerText(),new RegExp(name));
    if(name==='의류 관리')await p.goBack();else await tap('인벤토리로 돌아가기');
    await row(name).waitFor();
    assert.equal(new URL(p.url()).searchParams.get('space'),'my');
  }
  assert.equal((await state()).myFixtureId,null);assert.deepEqual((await state()).savedRoutines,[]);
  await press('영화 보기','내 방에 맞추기');await tap('체험용 기기 사용');
  await p.getByLabel('재생할 TV').selectOption('my-tv-2');await tap('미리보기');await tap('내 루틴에 저장');await btn('영화 보기').waitFor();
  // Old saved homes without any new discovery marker must show their saved routine immediately.
  await p.evaluate(()=>localStorage.removeItem('lg-miniroom.discovered.movie-night'));await p.reload();await open();
  assert.match(await row('영화 보기').innerText(),/내 루틴에 저장됨/);await press('영화 보기','저장한 연결 보기');
  assert.equal(await p.getByLabel('재생할 TV').inputValue(),'my-tv-2');
  await p.locator('#more').tap();await p.locator('#manageTVs').tap();await tap('침실 TV 등록 해제');await tap('완료');
  await p.locator('#dreamLink').tap();await p.locator('body[data-space=dream]').waitFor();await open();assert.match(await row('영화 보기').innerText(),/재연결 필요/);
  await press('영화 보기','다시 연결');await p.getByLabel('대체 TV').selectOption('my-tv-1');await tap('연결하고 재생');
  assert.match(await p.locator('#lifeDetail').innerText(),/거실 TV/);await tap('재생 종료');
  await tap('배치 편집');const tv=p.locator('#products [data-unit=my-tv-1]');
  assert.match(await tv.innerText(),/거실 TV[\s\S]*배치됨/);assert.ok(await tv.isEnabled());
  const purifier=p.locator('#products [data-key="catalog:purifier:AS206NGHA"]');assert.match(await purifier.innerText(),/놓을 수 있음/);
  await purifier.tap();assert.match(await purifier.innerText(),/배치됨/);
  await p.reload();
  const saved=(await state()).savedRoutines;
  assert.equal(saved.length,1);
  assert.equal(saved[0].bindings['tv-on'],'my-tv-1');
  assert.equal(saved[0].exclusions['curtain-close'],'no_device');
  await tap('영화 보기');assert.match(await p.locator('#lifeDetail').innerText(),/거실 TV/);await tap('재생 종료');
  assert.deepEqual(errors,[]);await p.context().close();
  console.log('PASS',viewport.width+'x'+viewport.height,'three DB-backed discoveries, unavailable cooling template, no-device replay, placement counts, legacy save and reconnection');
}
async function checkSharedDiscovery(browser){
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const btn=name=>page.getByRole('button',{name,exact:true});
  const keys=()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('lg-miniroom.discovered.')));
  await page.goto(base+'/editor?space=example');await page.getByText('소파에 영화 보기 루틴이 있어요.',{exact:true}).waitFor();await page.locator('#view').focus();
  for(let i=0;i<24;i++){
    await page.keyboard.press('ArrowRight');
    if((await page.locator('#keyboardTarget').innerText()).includes('소파'))break;
  }
  await page.keyboard.press('Enter');await btn('미리보기').tap();await btn('재생 종료').waitFor();
  assert.deepEqual(await keys(),['lg-miniroom.discovered.movie-night']);
  await page.goto(base+'/editor?space=dream');await page.locator('#sideInventory').waitFor();
  await collect(page,'TV','55LX1QKNA');await btn('배치 완료').tap();await btn('인벤토리').tap();
  await btn('영화 보기 상세').tap();await btn('다시 미리보기').tap();await btn('재생 종료').waitFor();await page.goBack();
  await btn('인벤토리 닫기').waitFor();
  assert.deepEqual(await keys(),['lg-miniroom.discovered.movie-night']);
  assert.equal(await page.evaluate(()=>localStorage.getItem('lg-miniroom.discovered.movie-night')),'example_room');
  // Two fixture units of one model: the state label belongs to the exact registered unit.
  await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'thinq',devices:[
    {id:'unit-one',name:'거실 TV',category:'TV',modelCode:'55LX1QKNA'},
    {id:'unit-two',name:'침실 TV',category:'TV',modelCode:'55LX1QKNA'}]}}));
  await page.goto(base+'/editor?space=my');await btn('배치 편집').tap();
  await page.locator('#rooms [data-room=B]').tap();await btn('침실 TV').tap();
  await btn('다른 제품 놓기').tap();
  assert.match(await btn('거실 TV').innerText(),/놓을 수 있음/);assert.match(await btn('침실 TV').innerText(),/배치됨/);
  assert.equal(await btn('거실 TV').getAttribute('aria-pressed'),'false');
  await page.reload();await btn('인벤토리').tap();await btn('영화 보기 상세').waitFor();
  assert.equal(await page.locator('#bagRows article').count(),4);
  await btn('가전').tap();
  await page.locator('#bagItems [data-family="TV"]').tap();
  const entries=page.locator('#bagItems li');
  assert.equal(await entries.count(),2);
  assert.equal(await entries.filter({hasText:'거실 TV'}).locator('.bag-unit small').last().innerText(),'미배치');
  assert.equal(await entries.filter({hasText:'침실 TV'}).locator('.bag-unit small').last().innerText(),'B룸에 배치됨');
  await page.context().close();console.log('PASS friend and dream deduplication, Back to inventory, shared discovery and independent same-model device labels');
}
(async()=>{const browser=await chromium.launch({channel:'chrome'});try{
 for(const viewport of [{width:320,height:568},{width:390,height:844},{width:1150,height:750}])await check(browser,viewport);
 await checkSharedDiscovery(browser);
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
