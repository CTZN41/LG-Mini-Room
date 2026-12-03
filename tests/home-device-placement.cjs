const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[360,780],[390,844]]){
      const ctx=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:true});
      const page=await ctx.newPage(),home=base+'/miniroom/home?space=my';
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      const devices=['거실 TV','침실 TV'].map((name,i)=>({id:'tv/'+i,name,category:'TV',modelCode:'55LX1QKNA'}));
      await ctx.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'thinq',devices}}));
      await join(page,base,'home-tvs-'+width);
      const button=name=>page.getByRole('button',{name,exact:true});
      const detail=page.locator('#registeredDetail[open]'),draft=page.locator('#bagPlacement');
      const placements=()=>page.evaluate(async()=>{
        await roomStorage.whenSynced();
        const state=JSON.parse(roomStorage.getItem('lg-miniroom.dot.my.thinq'));
        return Object.entries(state.layouts).flatMap(([r,items])=>items.filter(o=>o.deviceId).map(o=>[r,o.deviceId]));
      });
      const savedUnits=()=>page.evaluate(async()=>{
        await roomStorage.whenSynced();
        const {layouts}=JSON.parse(roomStorage.getItem('lg-miniroom.dot.my.thinq'));
        return Object.values(layouts).flat().filter(o=>o.deviceId);
      });
      async function openFromHome(name){
        await page.goto(home);
        await page.locator('.unit').filter({has:page.getByText(name,{exact:true})}).tap();
        await detail.waitFor();
        assert.equal(await detail.locator('h2').innerText(),name);
        await page.waitForFunction(()=>{const p=document.getElementById('registeredPhoto');return p && !p.hidden && p.naturalWidth>0 && new URL(p.src).searchParams.get('model')==='55LX1QKNA'});
        assert.equal(await detail.locator('#registeredModel').innerText(),'55LX1QKNA');
      }

      await page.goto(home);
      await page.locator('#all').tap();
      const library=page.locator('#library[open]');
      const living=library.locator('[data-device-id="tv/0"]');
      await living.getByRole('button',{name:'거실 TV 상세'}).tap();await detail.waitFor();
      await button('가전 상세 닫기').tap();await library.waitFor();
      await living.getByRole('button',{name:'방에 놓기'}).tap();
      await draft.waitFor();assert.equal(await page.locator('#bagPlacementName').innerText(),'거실 TV');
      await button('여기에 놓기').tap();await draft.waitFor({state:'hidden'});
      assert.deepEqual(await placements(),[['A','tv/0']]);

      await openFromHome('침실 TV');assert.equal(await detail.locator('#registeredPlacement').innerText(),'미배치');
      await detail.getByLabel('배치할 방').selectOption('B');await button('방에 놓기').tap();
      await draft.waitFor();assert.equal(await page.locator('#bagPlacementName').innerText(),'침실 TV');
      await button('취소').tap();await draft.waitFor({state:'hidden'});
      assert.deepEqual(await placements(),[['A','tv/0']]);
      await openFromHome('침실 TV');await button('방에 놓기').tap();await draft.waitFor();
      await button('여기에 놓기').tap();await draft.waitFor({state:'hidden'});
      const expected=[['A','tv/0'],['B','tv/1']];
      assert.deepEqual(await placements(),expected);
      await page.reload();await page.locator('body.personal-browse').waitFor();
      for(const [r,device] of [['A',devices[0]],['B',devices[1]]]){
        await openFromHome(device.name);
        assert.equal(await detail.locator('#registeredPlacement').innerText(),r+'룸에 배치됨');
        await button('방에서 보기').tap();
        await page.locator('#rooms [data-room='+r+'][aria-pressed=true]').waitFor();
        assert.equal((await page.locator('#name').innerText()).split(' · ')[0],device.name);
        assert.deepEqual(await placements(),expected);
        const view=page.locator('#view'), zoom=await view.getAttribute('data-zoom');
        await page.locator('#overview').tap();
        assert.equal(await page.locator('#overviewRoom [aria-pressed=true]').getAttribute('data-room'),r);
        await page.locator('#in').tap();
        const overviewZoom=await view.getAttribute('data-zoom');
        assert.ok(Number(overviewZoom)>1);
        await page.locator('body.room-overview.personal-edit').waitFor();
        assert.equal(await page.locator('#overviewEdit').innerText(),'배치 완료');
        assert.equal((await page.locator('#name').innerText()).split(' · ')[0],device.name);
        const beforeMove=await savedUnits();
        const unit=list=>list.find(o=>o.deviceId===device.id);
        await view.press('ArrowRight');
        const moved=await savedUnits();
        assert.equal(unit(moved).x,unit(beforeMove).x+1);
        assert.deepEqual(moved.filter(o=>o.deviceId!==device.id),beforeMove.filter(o=>o.deviceId!==device.id));
        await page.locator('#flip').tap();
        const rotated=await savedUnits();
        await page.locator('#remove').tap();
        assert.deepEqual(await placements(),expected.filter(([,id])=>id!==device.id));
        await page.locator('#undo').tap();
        assert.deepEqual(await placements(),expected);
        await page.locator('#overviewEdit').tap();await page.locator('body.room-overview.personal-edit #overviewAdd').waitFor();
        assert.equal(await view.getAttribute('data-zoom'),overviewZoom);
        await page.locator('#overview').tap();
        assert.equal(await view.getAttribute('data-zoom'),zoom);
        await page.reload();await page.locator('body.personal-browse').waitFor();
        assert.deepEqual(await savedUnits(),rotated);
      }
      await page.goto(home);await page.locator('#full').tap();await page.locator('#overviewTools').waitFor();
      await page.locator('#overview').tap();await page.waitForURL(home);
      await page.goto(home);const stale=await page.locator('.unit').filter({hasText:'침실 TV'}).getAttribute('href');
      devices.pop();await page.goto(base+stale);await library.waitFor();
      assert.match(await page.locator('#libraryStatus').innerText(),/찾을 수 없어요/);
      assert.equal(await detail.count(),0);assert.deepEqual(errors,[]);
      await ctx.close();console.log('PASS same-model home and registry placement, cancel, reload, locate and stale device',width,height);
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
