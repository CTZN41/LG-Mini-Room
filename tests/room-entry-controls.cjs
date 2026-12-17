const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(12000);
    await page.addLocatorHandler(page.locator('.fx-level'), () => page.locator('.fx-level .fx-close').tap());
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const res=await page.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},
      data:{name:'검수',nickname:'방 검수',username:'room-controls',password:'123456'}});
    assert.equal(res.status(),201);
    await require('./support/placed-routine-devices.cjs')(base,page.context(),(await res.json()).id,[['tv','TV','55LX1QKNA']]);
    await page.goto(base+'/miniroom/home?space=my');
    await page.locator('#editMessage:not([disabled])').waitFor();
    assert.equal(await page.locator('#shoot').count(),0);
    await page.locator('#roomTab').tap();
    await page.locator('body.personal-browse[data-space=my]').waitFor();
    assert.ok(await page.locator('#roomContext').isHidden());
    assert.ok(await page.locator('#roomShortcuts').isHidden());
    assert.ok(await page.locator('#living').isHidden());
    assert.equal(await page.locator('.camera, #scanDream').count(),0);
    assert.equal(await page.locator('#lifeActions button:visible').count(),0);
    assert.equal(await page.locator('.thinq-tabs a:visible').count(),5);
    const strip=page.locator('#roomList');
    await strip.getByRole('button',{name:'추가',exact:true}).waitFor();
    assert.equal(await strip.locator('#roomListItems').innerText(),'추가');
    await strip.getByRole('button',{name:'추가',exact:true}).tap();
    await page.locator('#shelfAdd:modal').waitFor();await page.keyboard.press('Escape');
    await page.goto(base+'/editor?space=my&homeAction=registered&app=thinq');await page.locator('#libraryDemo').waitFor();
    assert.equal(await page.getByRole('button',{name:/촬영|추가하기/}).count(),0);
    await page.locator('#libraryDemo').tap();
    await page.locator('#library .close').tap();
    assert.ok(await page.locator('#living').isHidden());
    await strip.getByRole('button',{name:'전체 보기'}).tap();assert.ok(await strip.isHidden());
    await page.locator('#routineTools').getByRole('button',{name:'＋ 추가'}).tap();
    await page.locator('#shelfAdd:modal').waitFor();await page.keyboard.press('Escape');
    await page.locator('#routineTools').getByRole('button',{name:'닫기'}).tap();
    await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
    await page.locator('body.personal-edit').waitFor();await page.locator('#overviewEdit').tap();await page.locator('#overview').tap();await page.locator('body.personal-browse:not(.room-overview)').waitFor();
    await page.locator('body.personal-browse').waitFor();
    assert.ok(await page.locator('#roomShortcuts').isHidden());
    await page.goto(base+'/editor?space=my&app=thinq&homeAction=shop&shopTab=sale');
    await page.locator('#decorShop[open]').waitFor();assert.ok(await page.locator('[data-shop=sale]').isHidden());
    await page.goto(base+'/editor?space=my&app=thinq&homeAction=scan');
    await page.locator('body.personal-browse').waitFor();assert.ok(page.url().startsWith(base+'/editor'));
    await page.goto(base+'/editor?space=dream&app=thinq');
    await page.locator('body.personal-browse[data-space=dream]').waitFor();
    await strip.getByText('수집한 가전 목록').waitFor();
    // New dream rooms already own the two starter switches.
    await strip.getByRole('button',{name:'조명 스위치',exact:true}).tap();
    await page.locator('#routineBag[open] [data-scope=dream][aria-pressed=true]').waitFor();
    await page.locator('#sideMiniroom').tap();await strip.waitFor();
    assert.ok(await page.locator('#living').isHidden());
    assert.equal(await page.locator('.room-stage #routineBagButton, .room-stage #editMode').count(),0);
    await page.locator('#sideInventory').tap();await page.locator('html[data-inventory-entry=ready] #routineBag[open]').waitFor();
    await page.locator('#sideMiniroom').tap();
    await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
    await page.locator('body.room-overview.personal-edit').waitFor();
    await page.locator('#overviewEdit').tap();await page.locator('#overview').tap();await page.locator('body.personal-browse:not(.room-overview)').waitFor();
    const camera=page.locator('#scanDream');
    // White button with a pink icon and a soft shadow, not the old dark offset shadow.
    assert.deepEqual(await camera.evaluate(b=>{const s=getComputedStyle(b);return [s.backgroundColor,s.color,s.boxShadow]}),
      ['rgb(255, 255, 255)','rgb(255, 95, 156)','rgba(38, 36, 54, 0.16) 0px 3px 10px 0px']);
    const chooser=page.waitForEvent('filechooser');await camera.tap();await page.locator('.camera-entry .capture').tap();
    assert.equal(await (await chooser).element().getAttribute('capture'),'environment');
    const capture=require('./support/capture-appliance.cjs');
    const layout=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts);
    const original=await layout();
    for(const modelCode of ['D646GBB071','B315DS11']){
      await capture(page,{id:modelCode,modelCode,category:'냉장고',displayName:'냉장고'});
      await page.locator('#keepScanned').tap();await page.locator('#scanStored .close').tap();
    }
    assert.ok(await strip.getByRole('button',{name:'전체 보기'}).isHidden());
    const fridge=strip.getByRole('button',{name:'냉장고',exact:true});
    assert.equal(await fridge.count(),1);await fridge.tap();
    await page.locator('#bagGroupTitle').getByText('냉장고',{exact:true}).waitFor();
    assert.equal(await page.locator('#bagItems [data-item]').count(),2);
    await page.locator('#sideMiniroom').tap();await fridge.waitFor();assert.deepEqual(await layout(),original);

    for(const [modelCode,category] of [['FQ16ET4HSN','에어컨'],['AS206NGHA','공기청정기'],['R560BL1','로봇청소기'],['27U411A','모니터']]){
      await capture(page,{id:modelCode,modelCode,category,displayName:category});
      await page.locator('#keepScanned').tap();await page.locator('#scanStored .close').tap();
    }
    await page.setViewportSize({width:320,height:568});
    const row=page.locator('#roomListItems');
    assert.equal(await row.getByRole('button').count(),6);
    const before=await camera.boundingBox();
    await row.getByRole('button').last().scrollIntoViewIfNeeded();
    assert.ok(await row.evaluate(el=>el.scrollLeft>0));
    assert.deepEqual(await camera.boundingBox(),before);
    const lastFamily=await row.getByRole('button').last().innerText();
    await row.getByRole('button').last().tap();
    await page.locator('#bagGroupTitle').getByText(lastFamily,{exact:true}).waitFor();
    await page.locator('#sideMiniroom').tap();
    await fridge.waitFor();
    const picker=page.waitForEvent('filechooser');
    await camera.tap();await page.locator('.camera-entry .capture').tap();await (await picker).setFiles([]);


    await page.locator('#myLink').tap();await strip.getByRole('button',{name:'추가',exact:true}).tap();
    await page.getByRole('button',{name:'영화 보기 연결'}).tap();
    await page.getByLabel('재생할 TV').selectOption('my-tv-2');
    await page.getByRole('button',{name:'미리보기',exact:true}).tap();
    await page.getByRole('button',{name:'실행 설정',exact:true}).tap();
    await page.locator('#routineReview:modal #reviewSave').tap();
    await page.locator('#routineBag[open]').waitFor();await page.locator('#sideMiniroom').tap();
    const movie=strip.getByRole('button',{name:'영화 보기',exact:true});
    await movie.waitFor();await page.reload();await movie.tap();
    await page.locator('#inventoryRoutineDetail').getByRole('button',{name:'실행',exact:true}).tap();
    await page.locator('#runResults:not([hidden])').getByText(/침실 TV/).waitFor();
    assert.ok(await strip.isHidden());
    await page.locator('#lifeActions .playing').tap();await movie.waitFor();

    for(const [width,height] of [[320,568],[360,780],[390,844]]){
      await page.setViewportSize({width,height});
      for(const space of ['dream','my']){
        await page.locator('#'+space+'Link').tap();await (space==='my'?movie:fridge).waitFor();
        const boxes=await Promise.all(['#view','#roomListTitle','#roomListItems button',
          space==='my'?'#bgm':'#scanDream'].map(sel=>page.locator(sel).first().boundingBox()));
        const [view,heading,first,after]=boxes;
        assert.ok(view.height>110&&view.y+view.height<=heading.y+1,JSON.stringify(boxes));
        assert.ok(heading.y+heading.height<=first.y+1,JSON.stringify(boxes));
        assert.ok(first.y+first.height<=after.y+1||first.x+first.width<=after.x,JSON.stringify(boxes));
        assert.ok(after.y+after.height<=height && first.x>=0 && first.x+first.width<=width);
        if(process.env.ROOM_LIST_SHOTS)await page.screenshot({path:require('path').join(process.env.ROOM_LIST_SHOTS,'miniroom-strip-'+space+'-'+width+'.png')});
        await page.locator('#overview').tap();assert.ok(await strip.isHidden());
        await page.locator('#overview').tap();await (space==='my'?movie:fridge).waitFor();
      }
    }
    await page.goto(base+'/miniroom/home?space=my');await page.locator('#all').tap();await page.locator('#library #manageTVs').tap();
    await page.getByRole('button',{name:'침실 TV 등록 해제'}).tap();
    await page.getByRole('button',{name:'완료',exact:true}).tap();await movie.tap();
    await page.locator('#inventoryRoutineDetail').getByRole('button',{name:'가전 연결',exact:true}).tap();
    await page.getByLabel('대체 TV').waitFor();assert.ok(await strip.isHidden());
    await page.goto(base+'/editor?space=dream&observe=1');await page.locator('#more').tap();
    await page.locator('#menu:modal').waitFor();await page.keyboard.press('Escape');
    assert.deepEqual(errors,[]);
    console.log('PASS room lists at 320×568, 360×780 and 390×844: saved TV playback and repair, grouped collections, horizontal scrolling, native capture input, overview, shop guards and ThinQ tabs');
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
