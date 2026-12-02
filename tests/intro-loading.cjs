const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const withServer = require('./member-server.cjs');

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for(const failure of [false,true]){
      const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
      let release;
      const hold=new Promise(resolve=>{release=resolve});
      await page.route('**/onboarding/room-photo.png',async route=>{
        if(failure)return route.abort();
        await hold;await route.continue();
      });
      try{
        await page.goto(base+'/miniroom/start');
        await page.locator('#door .button').tap();
        await page.getByRole('heading',{name:'놓아 보기'}).waitFor();
        assert.equal(await page.locator('#loading').count(),0);
        await page.locator('#next').tap();
        await page.getByRole('heading',{name:'살아 보기'}).waitFor();
        release();
        await page.goBack();await page.waitForURL('**#place');
        await page.goBack();await page.locator('#door:visible').waitFor();
        await page.goto(base+'/miniroom/start#loading');await page.waitForURL('**#place');
        await page.getByRole('heading',{name:'놓아 보기'}).waitFor();
        console.log('PASS direct introduction, back and old link with '+(failure?'missing':'delayed')+' image');
      }finally{release();await page.context().close()}
    }
  } finally {await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});