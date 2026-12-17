const assert=require('node:assert/strict');
const fs=require('node:fs');
const {webkit}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

// Safari private browsing refuses to store a File in IndexedDB. A photo taken with the home
// camera must still reach the Dream Room camera. Needs the WebKit test browser:
//   npx playwright install webkit
withServer(async base=>{
  const browser=await webkit.launch();
  try{
    const photo={name:'label.png',mimeType:'image/png',buffer:fs.readFileSync(__dirname+'/../public/onboarding/room-photo.png')};
    // A plain context is ephemeral like private browsing; a persistent one is a normal Safari profile.
    for(const persistent of [false,true]){
      const context=persistent
        ?await webkit.launchPersistentContext(fs.mkdtempSync(require('node:os').tmpdir()+'/webkit-'),{viewport:{width:390,height:844}})
        :await browser.newContext({viewport:{width:390,height:844}});
      const page=context.pages()[0]||await context.newPage();
      page.setDefaultTimeout(10000);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await join(page,base,'webkit-'+(persistent?'normal':'private'));
      await page.goto(base+'/miniroom/home?space=dream');
      const chooser=page.waitForEvent('filechooser');
      await page.locator('#shoot').click();await page.locator('.camera-entry .capture').click();
      await (await chooser).setFiles(photo);
      await page.waitForURL(/\/editor\?space=dream/);
      await page.locator('dialog.camera-frame[open] iframe').waitFor();
      assert.equal(await page.locator('dialog.camera-ask[open]').count(),0,'사진을 잃고 다시 찍으라고 묻지 않음');
      assert.deepEqual(errors,[]);
      console.log('PASS',persistent?'일반 모드':'시크릿 모드','홈 촬영 사진이 드림룸 카메라로 전달됨');
      await context.close();
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
