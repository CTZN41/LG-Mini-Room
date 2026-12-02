const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const tapItem=require('./support/tap-room-item.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[360,780],[390,844]]){
      const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
      page.setDefaultTimeout(12000);
      const errors=[],writes=[];
      await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
        if(typeof DotScene==='undefined')return;
        const paint=DotScene.paint;
        DotScene.paint=(...args)=>{window.previewFrame=args[5];return paint(...args)};
      }));
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(r.url())});
      await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'demo'}}));
      const tap=name=>page.getByRole('button',{name,exact:true}).tap();
      const records=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.state')).savedRoutines);
      const scene=()=>page.locator('#scene').evaluate(c=>c.toDataURL());
      try{
        await page.goto(base+'/editor?space=my');await page.locator('#more').tap();
        await page.locator('#libraryButton').tap();await tap('체험용 기기 사용');await page.locator('#library .close').tap();
        // This scenario uses a previously placed floor lamp as its optional lighting device.
        await page.evaluate(()=>{
          const key='lg-miniroom.dot.my',layout=JSON.parse(roomStorage.getItem(key));
          layout.layouts[layout.room].push({id:9001,k:'floor_lamp',x:35,y:10,f:0,e:0,deviceId:'my-light-1'});
          roomStorage.setItem(key,JSON.stringify(layout));
        });
        await page.reload();await page.locator('body.personal-browse').waitFor();
        const sofa=await page.evaluate(()=>{const d=JSON.parse(roomStorage.getItem('lg-miniroom.dot.my'));return d.layouts[d.room].find(o=>o.k==='sofa').id});
        await tapItem(page,sofa);
        const sheet=page.locator('#sofaRoutines:modal');
        await sheet.waitFor();
        const bounds=await sheet.boundingBox();
        assert.ok(Math.abs(bounds.y+bounds.height-height)<2&&Math.abs(bounds.width-width)<2);
        await page.touchscreen.tap(width/2,Math.max(1,bounds.y/2));
        await sheet.waitFor({state:'hidden'});
        await tapItem(page,sofa);await page.keyboard.press('Escape');
        await sheet.waitFor({state:'hidden'});
        await tapItem(page,sofa);await tap('영화 보기 설정');
        await page.getByLabel('재생할 TV').selectOption('my-tv-2');
        await tap('＋ 조명 30%');
        await tap('미리보기');await tap('실행 설정');
        assert.match(await page.locator('#reviewDevices').innerText(),/침실 TV/);
        assert.match(await page.locator('#reviewDevices').innerText(),/제외.*커튼/);
        await page.locator('#reviewMode').selectOption('time');
        await page.locator('#reviewTime').fill('23:00');await tap('내 루틴에 저장');
        await page.locator('#routineBag[open]').waitFor();await page.locator('#sideMiniroom').tap();await page.waitForURL(base+'/editor?space=my');await page.locator('body.personal-browse').waitFor();
        assert.equal((await records())[0].condition.time,'23:00');
        await page.reload();await page.locator('body.personal-browse').waitFor();await tapItem(page,sofa);
        const before=await scene();await tap('영화 보기');assert.notEqual(await scene(),before);
        assert.match(await page.locator('#lifeDetail').innerText(),/침실 TV.*조명 30%.*커튼 제외/);
        await tap('재생 종료');await page.locator('[data-panel=furniture]').waitFor();assert.equal(await scene(),before);
        await tap('이 가구에 루틴 만들기');await page.getByLabel('루틴 이름').fill('침실에서 쉬기');
        await page.locator('#customDevices select').filter({has:page.locator('option[value="light-off"]')}).first().selectOption('light-off');
        await page.getByRole('combobox',{name:'침실 TV',exact:true}).selectOption('tv-on');
        await tap('다음');await tap('이전');assert.equal(await page.locator('#customName').inputValue(),'침실에서 쉬기');
        await tap('미리보기');
        const changes=page.locator('#previewChanges:visible');
        assert.equal(await changes.locator('li').count(),2);
        assert.match(await changes.innerText(),/침실 TV/);
        assert.match(await changes.innerText(),/0%/);
        const chosen=await page.evaluate(()=>{const d=JSON.parse(roomStorage.getItem('lg-miniroom.dot.my'));return d.layouts[d.room].find(o=>o.deviceId==='my-tv-2').id});
        assert.equal(await page.evaluate(()=>window.previewFrame.tv),chosen);
        await tap('다시 보기');assert.equal(await page.evaluate(()=>window.previewFrame.tv),chosen);
        await tap('실행 설정');await tap('내 루틴에 저장');
        await page.locator('#routineBag[open]').waitFor();assert.equal((await records()).length,2);
        await page.locator('#sideMiniroom').tap();await page.waitForURL(base+'/editor?space=my');await page.locator('body.personal-browse').waitFor();await tapItem(page,sofa);
        assert.equal(await sheet.locator('.furniture-play').count(),2);
        await page.locator('#sofaSelection:visible').waitFor();
        await tap('루틴 연결 설정');
        const links=page.locator('#furnitureLinks:modal');
        assert.equal(await links.getByRole('checkbox',{checked:true}).count(),2);
        await tap('연결 저장');
        assert.ok(await sheet.isVisible());
        assert.match(await sheet.getByRole('button',{name:'영화 보기',exact:true}).innerText(),/침실 TV/);
        if(process.env.SOFA_SCREENSHOT&&width===360){
          await page.locator('#notice:empty').waitFor({state:'attached'});
          await page.screenshot({path:process.env.SOFA_SCREENSHOT});
        }
        await tap('닫기');await page.locator('#sofaSelection').waitFor({state:'hidden'});
        await page.locator('#sideInventory').tap();
        await page.locator('[data-bag=routine]').tap();assert.equal(await page.getByRole('button',{name:/추천/}).count(),0);
        assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
        console.log('PASS',width,height,'침실 TV·조명·커튼 제외, 조건 저장, 소파 재열기, 장면 복원, 초안 뒤로·다시 보기, 제어 요청 없음');
      }finally{await page.close()}
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
