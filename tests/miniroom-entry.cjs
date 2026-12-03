const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const context=await browser.newContext({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    const page=await context.newPage();page.setDefaultTimeout(10000);
    const joined=await context.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},
      data:{name:'검수',username:'entry-check',password:'123456',nickname:'구름'}});
    assert.equal(joined.status(),201);
    for(const query of ['space=menu','space=menu&app=thinq']){
      const response=await context.request.get(base+'/editor?'+query,{maxRedirects:0});
      assert.equal(response.status(),302);assert.equal(response.headers().location,'/miniroom/home?space=dream');
    }
    for(const space of ['dream','my']){
      await page.goto(base+'/miniroom/home?space='+space);
      await page.locator('#roomImage').waitFor();
      let release;
      const response=new Promise(resolve=>{release=resolve});
      const match='**/api/catalog/models*';
      await page.route(match,async route=>{await response;await route.continue()});
      try{
        await page.locator('#roomTab').tap();
        await page.waitForURL('**/editor?**');
        const legacy=await page.locator('.top h1, #drawer, .selection').evaluateAll(nodes=>
          nodes.filter(node=>node.checkVisibility()&&node.getClientRects().length).map(node=>node.id||node.className||node.tagName));
        assert.deepEqual(legacy,[],'old controls visible while catalog is loading');
        await page.locator('#view[aria-busy=true] #entryPoster:visible').waitFor();
        assert.equal(await page.locator('#roomListTitle').innerText(),space==='my'?'루틴 목록':'수집한 가전 목록');
      }finally{release()}
      await page.locator('html:not([data-room-entry]) #view').waitFor();
      await page.locator('#roomHud').waitFor();
      await page.screenshot({path:require('node:path').join(require('node:os').tmpdir(),'miniroom-room-'+space+'.png')});
      assert.equal(await page.locator('#roomSide [aria-current=page]').innerText(),'미니룸');
      await page.locator('#sideInventory').tap();await page.locator('#routineBag[open]').waitFor();await page.locator('#sideMiniroom').tap();await page.locator('body.personal-browse #roomList').waitFor();
      // 미니룸에서도 BGM 바를 누르면 그 자리에서 시트가 올라오고, 뒤로 가기는 시트만 닫는다
      const roomUrl=page.url();
      await page.locator('#bgm .pick').tap();await page.locator('#music[open]').waitFor();
      await page.waitForFunction(n=>document.querySelectorAll('#music .track').length===n,require('../data/bgm-tracks.json').length);assert.equal(page.url(),roomUrl);
      await page.goBack();await page.locator('#music').waitFor({state:'hidden'});assert.equal(page.url(),roomUrl);
      await page.locator('#bgm .pick').tap();await page.locator('#music[open]').waitFor();
      await page.getByRole('button',{name:'BGM 닫기'}).tap();await page.locator('#music').waitFor({state:'hidden'});
      await page.locator('body.personal-browse #roomList').waitFor();
      assert.equal(new URL(page.url()).searchParams.get('space'),space);
      // One room per space: no room switch, the editor stays on A 롱 스튜디오.
      assert.equal(await page.locator('#rooms button').count(),0);await page.evaluate(()=>roomStorage.whenSynced());
      await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
      await page.locator('#overviewAdd').tap();
      const bag=page.locator('#routineBag:modal');
      await bag.waitFor();assert.ok(await page.locator('#drawer').isHidden());
      assert.equal(await bag.locator('[data-scope="'+space+'"]').getAttribute('aria-pressed'),'true');
      await bag.locator('#bookConfirm').tap();await page.locator('#overviewEdit').tap();await page.locator('#overview').tap();
      await page.locator('#roomHomeLink').tap();
      await page.waitForURL(base+'/miniroom/home?space='+space);
      await page.unroute(match);
      await page.locator('#roomImage').waitFor();await page.locator('#roomTab').tap();
      await page.waitForFunction(()=>document.querySelector('#overviewLocation')?.textContent.startsWith('A '));
      console.log('PASS slow entry, menu return and one room:',space);
    }
    await page.route('**/api/catalog/models*',route=>route.fulfill({status:503,body:'unavailable'}));
    await page.reload();await page.getByRole('button',{name:'다시 시도'}).waitFor();
    assert.equal(await page.locator('#drawer').isVisible(),false);
    await page.unroute('**/api/catalog/models*');await page.getByRole('button',{name:'다시 시도'}).tap();
    await page.waitForFunction(()=>document.querySelector('#overviewLocation')?.textContent.startsWith('A '));
    console.log('PASS catalog error and retry');
    const {id:owner}=await joined.json();
    await page.evaluate(owner=>sessionStorage.setItem('miniroom.camera.return',JSON.stringify({
      owner,ticket:'qa-return',path:'/editor?space=dream&app=thinq'
    })),owner);
    await page.goto(base+'/editor?camera=resume&ticket=qa-return');
    await page.waitForURL(base+'/editor?space=dream&app=thinq');
    await page.locator('html:not([data-room-entry]) #roomList').waitFor();
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('miniroom.camera.return')),null);
    await page.evaluate(()=>sessionStorage.setItem('miniroom.camera.return',JSON.stringify({
      owner:'different-owner',ticket:'qa-mismatch',path:'/editor?space=dream&app=thinq'
    })));
    await page.goto(base+'/editor?camera=resume&ticket=qa-mismatch');
    await page.locator('#cameraReturn:visible').waitFor();
    assert.match(await page.locator('#cameraReturn').innerText(),/촬영을 시작한 계정/);
    assert.equal(await page.locator('#entryPoster').isVisible(),false);
    console.log('PASS camera return to original room and visible recovery for a different account');
    await page.goto(base+'/editor?space=dream&app=thinq&observe=1');
    await page.locator('html:not([data-room-entry]) body.personal-browse #view').waitFor();
    await page.goto(new URL(await page.locator('#mini').getAttribute('href'),base).href);
    await page.getByRole('button',{name:'드림룸 들어가기'}).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('observe'),'1');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
