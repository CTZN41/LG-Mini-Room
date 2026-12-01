const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const withServer = require('./member-server.cjs');

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for (const scenario of ['slow','retry','continue','back']) {
      const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
      let release;
      const gate = new Promise(resolve => {release=resolve});
      let requests=0;
      await page.route('**/onboarding/room-photo.png',async route => {
        ++requests;
        if (requests===1 && ['retry','continue'].includes(scenario)) return route.abort();
        if (scenario==='slow' || scenario==='back') await gate;
        await route.continue();
      });
      try {
        await page.goto(base+'/miniroom/start');
        await page.locator('#door .button').tap();
        if (scenario==='slow' || scenario==='back') {
          await page.waitForFunction(()=>document.querySelector('#loadProgress').value===2);
          await page.waitForTimeout(1600);
          assert.ok(await page.locator('#loading').isVisible());
          assert.equal(await page.locator('.load-mascot img').evaluate(el=>getComputedStyle(el).animationName),'none');
          if(scenario==='back'){
            await page.goBack();release();await page.locator('#door:visible').waitFor();
            await page.locator('#door .button').tap();
          }
          if(scenario==='slow')assert.ok(await page.locator('#loadStatus').isVisible());
          release();
        } else {
          await page.locator('#loadRecovery:visible').waitFor();
          await page.locator(scenario==='retry'?'#loadRetry':'#loadContinue').tap();
        }
        if(scenario==='slow'){
          await page.getByRole('heading',{name:'미니룸 준비 완료!',exact:true}).waitFor();
          assert.equal(await page.locator('#loadCount').innerText(),'3 / 3');
          assert.ok(await page.locator('#loadStatus').isHidden());
          assert.equal(await page.locator('#loadTitle').evaluate(el=>getComputedStyle(el).color),'rgb(0, 0, 0)');
        }
        await page.waitForURL('**#place');
        await page.locator('#slides').waitFor({state:'visible'});
        if(scenario==='retry')assert.ok(requests>=2);
        assert.equal(await page.locator('.room-art').evaluate(img=>img.complete && img.naturalWidth>0),scenario!=='continue');
        await page.goto(base+'/miniroom/start#loading');
        await page.waitForURL('**#place');
        console.log('PASS intro loading',scenario);
      } finally {release();await page.context().close()}
    }
  } finally {await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});