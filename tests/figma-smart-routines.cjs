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
        await page.goto(base+'/editor?space=my');await tap('체험용 기기 사용');
        await page.getByRole('button',{name:'＋ 추가',exact:true}).waitFor();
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
        await page.locator('#routineBag[open]').waitFor();await tap('인벤토리 닫기');
        assert.equal((await records())[0].condition.time,'23:00');
        await page.reload();await page.locator('#living.routine-shelf').waitFor();await tapItem(page,sofa);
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
        await tap('인벤토리 닫기');await tapItem(page,sofa);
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
        await page.locator('#routineBagButton').tap();
        await page.locator('[data-bag=routine]').tap();await tap('추천 루틴');await page.locator('#shelfAdd[open]').waitFor();assert.ok(await page.locator('#shelfEnvironment').innerText());
        assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
        console.log('PASS',width,height,'침실 TV·조명·커튼 제외, 조건 저장, 소파 재열기, 장면 복원, 초안 뒤로·다시 보기, 추천, 제어 요청 없음');
      }finally{await page.close()}
    }
    const page=await browser.newPage({viewport:{width:360,height:780},hasTouch:true,isMobile:true});
    try{
      await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'demo'}}));
      const tap=n=>page.getByRole('button',{name:n,exact:true}).tap();
      await page.goto(base+'/editor?space=my');await tap('조명 한 대로 체험');
      await tap('내 가전으로 가능한 루틴 1개 보기');await tap('잘 때 조명 끄기 미리보기');await tap('장착할래요');
      assert.match(await page.locator('#reviewDevices').innerText(),/침실 조명.*조명 끄기/);
      await tap('이전');await tap('저장하지 않고 닫기');
      await tap('내 가전으로 가능한 루틴 1개 보기');await tap('잘 때 조명 끄기 미리보기');await tap('장착할래요');await tap('저장하고 장착');
      await page.locator('#routineBag[open]').waitFor();await tap('인벤토리 닫기');await tap('잘 때 조명 끄기');
      assert.match(await page.locator('#lifeDetail').innerText(),/조명 끄기/);await tap('재생 종료');
      console.log('PASS 360 780 추천 확인 취소, 다시 미리보기, 도감 저장과 실행');
    }finally{await page.close()}
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
