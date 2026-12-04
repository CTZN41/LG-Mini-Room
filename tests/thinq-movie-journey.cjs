const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const join=require('./support/join.cjs');
const withServer=require('./member-server.cjs');
const tvKey = 'catalog:tv:55LX1QKNA';

async function check(base,browser,width,height) {
  const reducedMotion=width===320?'reduce':'no-preference';
  const page = await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion});
  page.setDefaultTimeout(9000);
  const button = name => page.getByRole('button',{name,exact:true});
  const tab = name => page.getByRole('navigation',{name:'ThinQ 하단 메뉴'}).getByRole('link',{name,exact:true});
  const tap = name => button(name).tap();
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  // Observe the frame actually drawn. All room and routine changes go through the UI.
  await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
    if(typeof DotScene==='undefined')return;
    const paint=DotScene.paint;
    DotScene.paint=function(...args){const result=paint(...args);window.lastRoomFrame=args[5];if(args[5]?.walking)window.sawWalk=true;return result;};
  }));
  const read = key => page.evaluate(key=>JSON.parse(roomStorage.getItem(key)),key);
  async function myPixels() {
    return page.evaluate(()=>{
      const s=JSON.parse(roomStorage.getItem('lg-miniroom.dot.my'));
      const ctx=document.querySelector('#scene').getContext('2d');
      const result={};
      for(const obj of s.layouts[s.room].filter(o=>['my-tv-1','my-tv-2','my-light-1'].includes(o.deviceId))){
        const q=DotScene.place(s.room,s.theme,obj);
        const [x,y,w,h]=obj.k==='floor_lamp'?[4,3,12,3]:q.s.screen;
        const bytes=[];
        for(let column=2;column<w-2;column++){
          const dx=obj.f?q.s.w-1-x-column:x+column;
          const dy=y+(obj.k==='floor_lamp'?0:Math.round(column/2)+2);
          bytes.push(...ctx.getImageData(q.x+dx,q.y+dy,1,Math.max(1,h-4)).data);
        }
        result[obj.deviceId]=bytes.join(',');
      }
      return result;
    });
  }
  try {
    await join(page,base,'movie-'+width);await page.goto(base+'/editor?space=dream');
    await page.addLocatorHandler(page.locator('.fx-level .fx-close'),async b=>b.tap());
    await require('./support/capture-appliance.cjs')(page,{id:tvKey,modelCode:'55LX1QKNA',category:'TV',displayName:'LG 올레드 포제'});
    await tap('인벤토리에 보관');await page.locator('#storedBook').tap();
    await page.locator('[data-item="'+tvKey+'"] .bag-unit').tap();await page.locator('#bagPlaceConfirm').tap();
    await tap('배치 완료');
    await page.locator('#overviewEdit').filter({hasText:'배치 편집'}).waitFor();
    await page.locator('#overview').tap();await page.locator('#roomListAll').waitFor();
    const dream=await read('dotroom'),state=await read('lg-miniroom.state');
    assert.ok(state.collection.includes(tvKey));
    assert.equal(state.myFixtureId??null,null);
    const screen=dream.layouts[dream.room].find(o=>o.k===tvKey);
    assert.ok(screen&&!screen.exhibit&&!screen.deviceId);
    const tapPoint=await page.evaluate(id=>{
      const s=JSON.parse(roomStorage.getItem('dotroom')),items=DotScene.sorted(s.room,s.layouts[s.room]);
      const item=items.find(o=>o.id===id),q=DotScene.place(s.room,s.theme,item);
      const cv=document.querySelector('#scene'),r=cv.getBoundingClientRect(),scale=r.width/cv.width;
      for(let y=3;y<q.s.h-3;y++)for(let x=3;x<q.s.w-3;x++){
        if([[0,0],[-2,0],[2,0],[0,-2],[0,2]].every(([dx,dy])=>
          DotScene.hits(s.room,s.theme,items,q.x+x+dx,q.y+y+dy)[0]===item)){
          return [r.left+(q.x+x+.5)*scale,r.top+(q.y+y+.5)*scale];
        }
      }
      throw Error('배치한 TV에 터치할 수 있는 지점이 없습니다.');
    },screen.id);
    const beforeCat=await page.evaluate(()=>lastRoomFrame.cat);
    // Locator input waits for any earned-level announcement covering the canvas.
    const rect=await page.locator('#view').boundingBox();
    await page.locator('#view').tap({position:{x:tapPoint[0]-rect.x,y:tapPoint[1]-rect.y}});
    await button('이 제품의 루틴 조합').waitFor();
    await page.waitForFunction(id=>lastRoomFrame.focusedProduct===id&&lastRoomFrame.tv===id,screen.id);
    await page.waitForFunction(()=>!lastRoomFrame.walking);
    if(reducedMotion==='no-preference')assert.ok(await page.evaluate(()=>window.sawWalk));
    const cat=await page.evaluate(()=>lastRoomFrame.cat);
    assert.ok(Math.hypot(cat.x-beforeCat.x,cat.y-beforeCat.y)>1);
    assert.ok(!await page.evaluate(()=>lastRoomFrame.curtain||lastRoomFrame.dim));
    assert.equal(await button('재생 종료').count(),0);
    await tap('이 제품의 루틴 조합');await page.locator('[data-dex-id=B03]').tap();
    assert.match(await page.locator('#dreamDex:modal').innerText(),/함께 배치할 제품 · 조명스위치/);
    await require('./support/place-movie-lighting.cjs')(page,base);
    const arranged=await read('dotroom');
    await page.goto(base+'/inventory?space=dream&book=1');await tap('드림룸 도감 열기');
    await page.locator('[data-dex-id=B03]').tap();await page.locator('[data-register-card=B03]').tap();
    const row=page.locator('[data-routine-id=dex-B03].shelf-row');
    await row.waitFor();
    assert.equal((await read('lg-miniroom.state')).savedRoutines.length,1);
    await page.goto(base+'/editor?space=my&homeAction=registered');
    await page.locator('#libraryDemo').tap();await page.locator('#library .close').tap();
    await page.goto(base+'/editor?space=my&homeAction=device&deviceId=my-light-1');
    await page.locator('#registeredPlace').tap();await page.locator('#bagPlaceConfirm').tap();await tap('배치 완료');
    await page.locator('#overviewEdit').filter({hasText:'배치 편집'}).waitFor();
    await page.locator('#overview').tap();await page.locator('#roomListAll').tap();
    await row.getByRole('button',{name:'내 설정'}).tap();
    const form=page.locator('#dexPersonal:modal');
    await form.getByLabel('TV 켜기 · 필수').selectOption('my-tv-2');
    await form.getByLabel('조명 밝기 조절 · 선택').selectOption('my-light-1');
    await form.getByRole('button',{name:'내 루틴에 저장'}).tap();await form.waitFor({state:'hidden'});
    const before=await myPixels();
    assert.equal(Object.keys(before).length,3);
    await tap('영화 보기');await button('재생 종료').waitFor();
    const preview=await myPixels();
    assert.equal(preview['my-tv-1'],before['my-tv-1']);
    for(const id of ['my-tv-2','my-light-1'])assert.notEqual(preview[id],before[id]);
    await tap('재생 종료');await page.locator('#roomListAll').waitFor();
    assert.deepEqual(await myPixels(),before);
    const stored=await read('lg-miniroom.state'),movie=stored.savedRoutines.find(r=>r.dexId==='B03');
    assert.deepEqual(movie.bindings,{TV:'my-tv-2','조명스위치':'my-light-1'});
    assert.equal(movie.exclusions['커튼'],'no_device');
    assert.deepEqual(stored.collection,state.collection);
    assert.deepEqual(await read('dotroom'),arranged);
    await page.evaluate(()=>roomStorage.whenSynced());await page.reload();
    await page.locator('#roomListAll').tap();await tap('영화 보기');await button('재생 종료').waitFor();
    assert.match(await page.locator('#lifeDetail').innerText(),/침실 TV/);
    await tap('재생 종료');await page.locator('#roomListAll').waitFor();
    assert.deepEqual(await myPixels(),before);
    assert.deepEqual(errors,[]);
    console.log(width+'×'+height+' PASS home → collect and place TV → cat → movie → choose bedroom TV and light → save → reload and replay. TV and lamp pixels restored.');
  } finally {await page.context().close();}
}
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{for(const [width,height] of [[320,568],[390,844]])await check(base,browser,width,height);}
  finally{await browser.close();}
}).catch(error=>{console.error(error);process.exitCode=1;});
