const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,reducedMotion] of [[320,'reduce'],[390,'no-preference']]){
      const page=await browser.newPage({viewport:{width,height:780},isMobile:true,hasTouch:true,reducedMotion});
      await join(page,base,'routine-switch-'+width);
      await page.goto(base+'/inventory?space=dream&app=thinq');
      const bag=page.locator('html[data-inventory-entry="ready"] #routineBag[open]');
      await bag.getByRole('button',{name:'루틴',exact:true}).tap();
      const mine=bag.locator('[data-mode=mine]'),book=bag.locator('[data-mode=book]');
      await mine.tap();
      const initial=await mine.boundingBox();
      let release;
      const delay=new Promise(resolve=>{release=resolve});
      await page.route('**/api/members/dream-discoveries',async route=>{
        await delay;
        await route.continue();
      });
      const request=page.waitForRequest(r=>r.url().endsWith('/api/members/dream-discoveries'));
      await book.tap();
      await request;
      const open=bag.locator('#inventoryDexOpen');
      assert.ok(await open.isVisible());
      assert.deepEqual(await mine.boundingBox(),initial);
      assert.doesNotMatch(await bag.innerText(),/루틴을 불러오는 중/);
      await mine.tap();
      await book.tap();
      await mine.tap();
      const responded=page.waitForResponse(r=>r.url().endsWith('/api/members/dream-discoveries'));
      release();
      await responded;
      assert.equal(await mine.getAttribute('aria-pressed'),'true');
      assert.ok(await open.isHidden());
      assert.ok(await bag.locator('#savedRoutineList').isVisible());
      const motion=await book.evaluate(el=>{
        el.click();
        return document.querySelector('#bagRows').getAnimations().map(a=>a.effect.getTiming().duration);
      });
      assert.deepEqual(motion,reducedMotion==='reduce'?[]:[140]);
      await open.tap();
      await page.locator('#dreamDex:modal').waitFor();
      await page.close();
      console.log('PASS routine tab switch, delayed response, dex detail',width,reducedMotion);
    }
  }finally{await browser.close()}
}).catch(err=>{console.error(err);process.exitCode=1});
