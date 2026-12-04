const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[360,780],[390,844]]){
      const ctx=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
      try{
        const page=await ctx.newPage(),errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'demo'}}));
        const bag=page.locator('#routineBag'),movie=bag.locator('[data-card-id="movie-night"]');
        const summary=page.locator('#bookCount'),sheet=bag.locator('.book-sheet[open]');
        const key='catalog:tv:55LX1QKNA';
        await page.goto(base+'/editor?space=dream&inventory=1');
        await bag.locator('[data-bag=appliance]').tap();
        await page.waitForFunction(()=>/^수집 \d+\/\d+$/.test(document.querySelector('#bookCount').textContent));
        const [initialCount,total]=(await summary.innerText()).match(/\d+/g).map(Number);
        const collectedCount='수집 '+(initialCount+1)+'/'+total;
        await bag.locator('[data-bag=routine]').tap();await bag.locator('[data-mode=book]').tap();
        await movie.locator('button.routine-card').waitFor();
        assert.equal(await summary.textContent(),'드림룸 도감 0/3820');
        assert.equal(await bag.locator('#bagRows .routine-card').count(),1);
        assert.equal(await movie.locator('.routine-card strong').innerText(),'영화 보기');
        assert.equal(await movie.locator('.undiscovered').count(),0);
        const item={id:key,category:'TV',modelCode:'55LX1QKNA',displayName:'LG 올레드 포제'};
        await page.goto(base+'/editor?space=dream&camera=collect&lgcam=registered&lgcam_item='+encodeURIComponent(JSON.stringify(item)));
        await page.getByRole('button',{name:'인벤토리에 보관',exact:true}).tap();
        await page.locator('#storedBook').tap();
        await bag.locator('[data-item="'+key+'"]').waitFor();
        await bag.getByRole('button',{name:'루틴',exact:true}).tap();await bag.locator('[data-mode=book]').tap();
        await movie.getByRole('button',{name:'영화 보기 상세'}).tap();
        await sheet.getByRole('button',{name:'TV 골라 놓기',exact:true}).tap();
        await bag.locator('[data-item="'+key+'"]').waitFor();
        await page.evaluate(()=>localStorage.setItem('lg-miniroom.discovered.movie-night','example_room'));
        await page.goto(base+'/editor?space=dream&inventory=1');
        await bag.locator('[data-bag=routine]').tap();await bag.locator('[data-mode=book]').tap();
        await movie.locator('button.routine-card').waitFor();
        assert.equal(await summary.textContent(),'드림룸 도감 0/3820');
        assert.equal(await movie.locator('.routine-orb small').innerText(),'미발견');
        await movie.getByRole('button',{name:'영화 보기 상세'}).tap();
        await sheet.waitFor();assert.match(await sheet.innerText(),/TV 켜기/);
        const r=await sheet.boundingBox();
        assert.ok(r.width<=width+1&&r.y>0&&Math.abs(r.y+r.height-height)<3);
        await page.touchscreen.tap(width/2,Math.max(1,r.y/2));
        await sheet.waitFor({state:'detached'});assert.ok(await bag.isVisible());assert.equal(await bag.locator('.bag-details:visible').count(),0);
        await movie.getByRole('button',{name:'영화 보기 상세'}).tap();
        await page.keyboard.press('Escape');await sheet.waitFor({state:'detached'});
        await bag.getByRole('button',{name:'가전',exact:true}).tap();
        await page.locator('#sideMiniroom').tap();await bag.waitFor({state:'hidden'});
        await page.goto(base+'/editor?space=dream&homeAction=shop');
        const shop=page.locator('#decorShop[open]');
        for(const name of ['가구','벽지·바닥','판매']){
          await shop.getByRole('button',{name,exact:true}).tap();
          const count=await page.evaluate(group=>RoomShop.listings.buy.filter(sku=>
            ['벽지','바닥'].includes(RoomShop.goods[sku]?.category)===(group==='벽지·바닥')).length,name);
          assert.equal(await shop.locator('#shopGallery li').count(),name==='판매'?0:count);
          assert.ok(await shop.locator('#shopConfirm').isHidden());
          if(name==='판매')assert.match(await shop.locator('#shopNotice').innerText(),/없어요/);
        }
        await shop.getByRole('button',{name:'상점 닫기'}).tap();
        await page.locator('#sideInventory').tap();await bag.locator('[data-family="TV"]').waitFor();
        assert.equal(await summary.innerText(),collectedCount);
        await bag.locator('[data-family="TV"]').tap();
        await bag.locator('.bag-unit').tap();
        await page.locator('#bagPlaceConfirm').tap();await page.getByRole('button',{name:'배치 완료',exact:true}).tap();
        await page.goto(base+'/inventory?space=dream');
        await page.reload();await bag.getByRole('button',{name:'가전',exact:true}).tap();
        assert.equal(await bag.locator('[data-family="TV"].in-room').count(),1);
        assert.equal(await summary.innerText(),collectedCount);
        assert.deepEqual(errors,[]);
        console.log(width+'×'+height+' PASS book totals, origin, detail, outside/Escape, placement and restored state');
      }finally{await ctx.close()}
    }
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
