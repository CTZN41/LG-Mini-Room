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
        const bag=page.locator('#routineBag'),sheet=page.locator('#dreamDex:modal'),summary=page.locator('#bookCount');
        page.setDefaultTimeout(9000);
        const key='catalog:tv:55LX1QKNA';
        await page.goto(base+'/editor?space=dream&inventory=1');
        await bag.locator('[data-bag=appliance]').tap();
        await page.waitForFunction(()=>/^수집 \d+\/\d+$/.test(document.querySelector('#bookCount').textContent));
        const [initialCount,total]=(await summary.innerText()).match(/\d+/g).map(Number);
        const collectedCount='수집 '+(initialCount+1)+'/'+total;
        await bag.locator('[data-bag=routine]').tap();await bag.locator('[data-mode=book]').tap();
        const openDex=bag.getByRole('button',{name:'드림룸 도감 열기'});
        assert.ok((await openDex.boundingBox()).width>(await bag.boundingBox()).width*0.75);
        assert.equal(await openDex.evaluate(b=>getComputedStyle(b).backgroundColor),'rgb(255, 137, 181)');
        await openDex.tap();
        assert.ok(await sheet.locator('[data-dex-id]').evaluateAll(rows=>rows.every(row=>
          row.scrollWidth<=row.clientWidth+1 && row.getBoundingClientRect().height>=44 && parseFloat(getComputedStyle(row).borderRadius)>=18)));
        await sheet.locator('[data-dex-id=B03]').tap();
        assert.match(await sheet.innerText(),/함께 배치할 제품/);
        assert.equal(await sheet.locator('[data-register-card]').count(),0);
        await sheet.locator('.close').tap();
        const item={id:key,category:'TV',modelCode:'55LX1QKNA',displayName:'LG 올레드 포제'};
        await page.goto(base+'/editor?space=dream&camera=collect&lgcam=registered&lgcam_item='+encodeURIComponent(JSON.stringify(item)));
        await page.getByRole('button',{name:'인벤토리에 보관',exact:true}).tap();
        await page.locator('#storedBook').tap();
        await bag.locator('[data-item="'+key+'"]').waitFor();
        await bag.getByRole('button',{name:'루틴',exact:true}).tap();await bag.locator('[data-mode=book]').tap();
        await page.evaluate(()=>localStorage.setItem('lg-miniroom.discovered.movie-night','example_room'));
        await page.goto(base+'/inventory?space=dream&book=1');
        await bag.getByRole('button',{name:'드림룸 도감 열기'}).tap();
        await sheet.locator('section > [data-dex-id]:first-child').waitFor();
        const r=await sheet.boundingBox();assert.ok(r.width<=width&&r.height<=height);
        await sheet.locator('[data-dex-id=B03]').tap();assert.equal(await sheet.locator('[data-register-card]').count(),0);
        await page.keyboard.press('Escape');await sheet.waitFor({state:'hidden'});
        await page.goto(base+'/editor?space=dream&homeAction=shop');
        const shop=page.locator('#decorShop[open]');
        for(const name of ['가구','벽지·바닥','판매']){
          await shop.getByRole('button',{name,exact:true}).tap();
          const count=await page.evaluate(group=>RoomShop.listings.buy.filter(sku=>
            ['벽지','바닥'].includes(RoomShop.goods[sku]?.category)===(group==='벽지·바닥')).length,name);
          const more=shop.locator('#shopMore');
          while(await more.isVisible())await more.tap();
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
        console.log(width+'×'+height+' PASS book totals, origin, detail, locked card/Escape, placement and restored state');
      }finally{await ctx.close()}
    }
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
