const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const joined = await page.request.post(base+'/api/members/join', {
      headers:{'X-Miniroom':'1'},
      data:{name:'방 전환 검사',username:'room-switch',password:'123456',nickname:'두 방',completedIntro:true}
    });
    assert.equal(joined.status(),201);
    const {id:owner}=await joined.json();
    const tv='catalog:tv:55LX1QKNA';
    for(const [key,value] of Object.entries({
      'lg-miniroom.state':{schemaVersion:1,revision:1,collection:[tv],dreamLayout:{},myLayout:{},savedRoutines:[]},
      dotroom:{layoutVersion:1,room:'A',theme:'pink',woodRooms:['A'],layouts:{A:[{id:12,k:tv,x:10,y:12,f:0,e:0}]}}
    })){
      const saved=await page.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},data:{owner,key,before:null,value:JSON.stringify(value)}});
      assert.equal(saved.status(),200);
    }
    // Hold the other room's renderer, then switch, cancel, and switch again before it replies.
    let allowPreview;
    const delayedPreview=new Promise(resolve=>{allowPreview=resolve});
    const previewRoute='**/editor?space=dream&app=thinq&homePreview=1';
    await page.route(previewRoute,async route=>{await delayedPreview;await route.continue()});
    await page.goto(base+'/miniroom/home?space=my');
    await page.locator('#roomImage').waitFor();
    try{
      for(const target of ['dream','my','dream']){
        await page.locator('.switch [data-space="'+target+'"]').tap();
        assert.match(await page.locator('#roomImage').getAttribute('alt'),/^마이룸/);
        assert.equal(await page.locator('#listTitle').innerText(),'등록 가전 상태');
        assert.match(await page.locator('#all').getAttribute('href'),/space=my/);
        assert.equal(new URL(await page.locator('#roomTab').getAttribute('href'),base).searchParams.get('space'),target);
        assert.equal(await page.locator('#enter').getAttribute('aria-busy'),target==='dream'?'true':null);
      }
    }finally{allowPreview()}
    await page.waitForFunction(()=>document.body.dataset.space==='dream'&&!document.getElementById('roomImage').hidden);
    await page.unroute(previewRoute);
    await page.locator('iframe.reader').waitFor({state:'detached'});
    // Check before yielding to a paint or a network response.
    for (const space of ['dream','my','dream']) {
      const result = await page.evaluate(target => {
        document.querySelector('.switch [data-space="'+target+'"]').click();
        const image = document.getElementById('roomImage');
        return {displayed:!image.hidden, room:image.alt, status:document.getElementById('roomStatus').textContent};
      },space);
      assert.ok(result.displayed && result.room.startsWith(space==='my'?'마이룸':'드림룸'));
      assert.equal(result.status,'');
    }
    await page.locator('#roomTab').tap();
    const room = space => page.locator('html:not([data-room-entry]) body.personal-browse[data-space="'+space+'"] #view').waitFor();
    await room('dream');
    // Each space has one room, A 롱 스튜디오, and no room switch.
    assert.equal(await page.locator('#rooms button').count(),0);
    await page.evaluate(()=>roomStorage.whenSynced());
    for (const space of ['my','dream','my']) {
      await page.locator('#'+space+'Link').tap();
      await room(space);
      const title=page.locator('#roomListTitle');
      await title.waitFor();assert.equal(await title.innerText(),space==='my'?'루틴 목록':'수집한 가전 목록');
      assert.equal(await page.locator('#roomEntry').count(),0);
      assert.match(await page.locator('#overviewLocation').textContent(),/^A 롱 스튜디오/);
    }
    let release;
    const hold=new Promise(resolve=>{release=resolve});
    await page.route('**/api/catalog/models*',async route=>{await hold;await route.continue()});
    try {
      await page.locator('#dreamLink').tap();
      await page.locator('#view[aria-busy=true] #entryPoster:visible').waitFor();
      const wallet=await (await page.request.get(base+'/api/members/wallet')).json();
      assert.equal(await page.locator('#roomLevel').innerText(),'LV.'+wallet.level);
      assert.equal(await page.locator('#roomPointsValue').innerText(),String(wallet.points));
      assert.equal(await page.locator('#roomHud .quest').isVisible(),true);
      assert.equal(await page.locator('#roomListTitle').innerText(),'수집한 가전 목록');
      assert.equal(await page.locator('#view').evaluate(el=>el.inert),true);
    } finally { release() }
    await room('dream');
    assert.equal(await page.locator('#roomEntry').isVisible(),false);
    await page.unroute('**/api/catalog/models*');
    let releaseDream;
    const catalogGate=new Promise(resolve=>{releaseDream=resolve});
    await page.route('**/api/catalog/models*',async route=>{
      if(new URL(route.request().frame().url()).searchParams.get('space')==='dream')await catalogGate;
      // The unfinished preview iframe is discarded when the user opens the editor.
      if(!route.request().frame().isDetached())await route.continue();
    });
    try{
      await page.goto(base+'/miniroom/home?space=my');
      await page.locator('#roomImage:visible').waitFor();
      for(const target of ['dream','my','dream'])await page.locator('.switch [data-space="'+target+'"]').tap();
      assert.match(await page.locator('#roomImage').getAttribute('alt'),/^마이룸/);
      await page.locator('#full').tap();
      await page.waitForURL(url=>url.pathname==='/editor'&&url.searchParams.get('space')==='dream'&&url.searchParams.get('homeAction')==='overview');
      await page.locator('#view[aria-busy=true] #entryPoster:visible').waitFor();
      assert.equal(await page.locator('#entryPoster').getAttribute('src'),await page.evaluate(id=>JSON.parse(sessionStorage.getItem('miniroom.poster.'+id+'.dream')).image,owner));
      await page.waitForFunction(()=>typeof DotScene!=='undefined');
      await page.evaluate(()=>{
        const paint=DotScene.paint;
        DotScene.paint=function(ctx,room,tone,items,...args){
          if(ctx.canvas.id==='scene')window.lastDrawnItems=items.map(item=>item.k);
          return paint.call(this,ctx,room,tone,items,...args);
        };
      });
    }finally{releaseDream()}
    await page.locator('html:not([data-room-entry]) body.room-overview[data-space="dream"] #view').waitFor();
    assert.ok((await page.evaluate(()=>window.lastDrawnItems)).includes(tv),'overview actually painted the TV placed only in Dream Room');
    // On a return from Devices, the last scene can appear while the fresh renderer is still loading.
    await page.goto(base+'/?tab=devices');
    const entry=page.locator('.thinq-tabs a').filter({hasText:'마이룸'});
    assert.equal(await entry.getAttribute('href'),'/miniroom/home?space=dream');
    const snapshot=await page.evaluate(id=>JSON.parse(sessionStorage.getItem('miniroom.poster.'+id+'.dream')),owner);
    assert.equal(snapshot.owner,owner);
    let releaseFrame;
    const frameGate=new Promise(resolve=>{releaseFrame=resolve});
    await page.route(previewRoute,async route=>{await frameGate;await route.continue()});
    try{
      await entry.tap();
      await page.locator('#roomPoster:visible').waitFor();
      assert.equal(await page.locator('#roomPoster').getAttribute('src'),snapshot.image);
      assert.equal(await page.locator('#roomImage').isVisible(),false);
    }finally{releaseFrame()}
    await page.locator('#roomImage:visible').waitFor();
    assert.equal(await page.locator('#roomPoster').count(),0);
    await page.unroute(previewRoute);
    assert.deepEqual(errors,[]);
    console.log('PASS home and editor switches including delayed catalog without an entry card');
  } finally { await browser.close() }
}).catch(error=>{console.error(error);process.exitCode=1});
