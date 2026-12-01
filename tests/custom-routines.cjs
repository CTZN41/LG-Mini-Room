const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.argv[2]||'http://127.0.0.1:4173';

(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[390,844],[1150,750]]){
      const page=await browser.newPage({viewport:{width,height},hasTouch:width<500,
        isMobile:width<500,reducedMotion:'reduce'});
      page.setDefaultTimeout(14000);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      const lamp={id:'bedroom-light',name:'침실 조명',k:'floor_lamp'};
      const tv={id:'bedroom-tv',name:'침실 TV',category:'TV',modelCode:'55LX1QKNA'};
      let devices=[lamp];
      await page.route('**/api/my-appliances',route=>route.fulfill({json:{mode:'thinq',devices}}));
      const button=name=>page.getByRole('button',{name,exact:true});
      const click=name=>button(name).click();
      const records=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lg-miniroom.state.thinq')||'{}').savedRoutines||[]);
      const scene=()=>page.locator('#scene').evaluate(c=>c.toDataURL());
      const choose=(device,op)=>page.getByRole('combobox',{name:device,exact:true}).selectOption(op);
      const detail=()=>page.locator('#lifeDetail').innerText();
      await page.goto(base+'/editor?space=my');
      await click('배치 편집');await page.locator('#more').click();await click('이 방 전부 비우기');await click('배치 완료');
      assert.equal(await page.evaluate(()=>{const d=JSON.parse(roomStorage.getItem('lg-miniroom.dot.my.thinq'));return d.layouts[d.room].length}),0);
      await click('＋ 추가');await click('직접 만들기');await page.getByLabel('루틴 이름').fill('빈 방 조명');
      await choose('침실 조명','light-off');await click('미리보기');assert.match(await detail(),/침실 조명.*조명 끄기.*미배치/);
      await click('내 루틴에 저장');await button('빈 방 조명').waitFor();
      await page.reload();await click('빈 방 조명');assert.match(await detail(),/침실 조명.*미배치/);
      await click('재생 종료');const [emptyRoomRecord]=await records();
      await click('배치 편집');await click('가구');await page.locator('#products [data-key="floor_lamp"]').click();await click('배치 완료');
      await click('＋ 추가');await click('직접 만들기');assert.equal(await page.locator('#customDevices select').count(),1);
      await page.getByLabel('루틴 이름').fill('잘 때 불 끄기');assert.ok(await button('미리보기').isDisabled());
      await choose('침실 조명','light-off');
      const original=await scene();await click('미리보기');
      assert.match(await detail(),/침실 조명.*조명 끄기.*실제 가전은 작동하지 않아요/);
      assert.notEqual(await scene(),original);assert.deepEqual(await records(),[emptyRoomRecord]);
      await page.goBack();await page.locator('#composer[open]').waitFor();
      assert.equal(await scene(),original);assert.equal(await page.getByLabel('루틴 이름').inputValue(),'잘 때 불 끄기');
      await click('미리보기');await click('내 루틴에 저장');await button('잘 때 불 끄기').waitFor();
      assert.equal(await scene(),original);
      const [,first]=await records();assert.deepEqual(Object.values(first.bindings),[lamp.id]);
      await page.reload();await click('잘 때 불 끄기');assert.match(await detail(),/조명 끄기/);await click('재생 종료');
      devices=[lamp,tv];await page.reload();await click('＋ 추가');await click('직접 만들기');
      await page.getByLabel('루틴 이름').fill('읽다가 TV 보기');await choose('침실 조명','light-dim');await choose('침실 TV','tv-on');
      await click('미리보기');assert.match(await detail(),/침실 TV.*미배치/);
      await click('내 루틴에 저장');await button('읽다가 TV 보기').waitFor();
      const [emptyRoomAgain,unchanged,second]=await records();assert.deepEqual(unchanged,first);assert.deepEqual(emptyRoomAgain,emptyRoomRecord);
      assert.notEqual(second.templateId,first.templateId);assert.deepEqual(Object.values(second.bindings),[lamp.id,tv.id]);
      devices=[lamp];await page.reload();await click('읽다가 TV 보기');
      assert.match(await detail(),/TV.*연결할 기기가 없어요/);
      await click('취소');assert.deepEqual((await records())[2],second);
      devices=[lamp,{...tv,id:'study-tv',name:'서재 TV'}];await page.reload();await click('읽다가 TV 보기');
      await page.getByLabel('대체 TV').selectOption('study-tv');await click('연결 변경');
      assert.deepEqual((await records())[2],{...second,bindings:{...second.bindings,'step-1':'study-tv'}});
      devices=[lamp];await page.reload();await click('읽다가 TV 보기');await click('동작 수정');
      assert.match(await page.locator('#customStatus').innerText(),/다시 골라/);
      await click('미리보기');await click('내 루틴에 저장');
      await page.reload();await click('읽다가 TV 보기');assert.match(await detail(),/밝기 30%/);
      assert.doesNotMatch(await detail(),/침실 TV/);assert.equal((await records()).length,3);
      await page.goto(base+'/editor?space=dream');await page.locator('#scanDream').waitFor();
      assert.equal(await button('루틴 만들기').count(),0);assert.deepEqual(errors,[]);
      console.log('PASS custom routines',width,height,'single light, preview restoration, multi-device save, replay and repair');
      await page.context().close();
    }
    const demo=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    demo.setDefaultTimeout(14000);
    const click=name=>demo.getByRole('button',{name,exact:true}).click();
    await demo.goto(base+'/editor?space=my');await click('체험용 기기 사용'); await click('＋ 추가');await click('영화 보기 연결');
    await demo.getByLabel('재생할 TV').selectOption('my-tv-2');await click('미리보기');
    await click('내 루틴에 저장');await click('＋ 추가');await click('직접 만들기');
    await demo.getByLabel('루틴 이름').fill('잘 때 불 끄기');
    await demo.getByRole('combobox',{name:'거실 조명'}).selectOption('light-off');
    await click('미리보기');
    const saved=()=>demo.evaluate(()=>JSON.parse(localStorage['lg-miniroom.state']).savedRoutines);
    const before=await saved();
    await demo.evaluate(()=>{
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){
        if(key==='lg-miniroom.state'){Storage.prototype.setItem=set;throw Error('테스트 저장 실패')}
        return set.call(this,key,value);
      };
    });
    await click('내 루틴에 저장');assert.deepEqual(await saved(),before);
    await click('내 루틴에 저장');await demo.getByRole('button',{name:'잘 때 불 끄기'}).waitFor();
    await demo.reload();await click('잘 때 불 끄기');await click('재생 종료');await click('영화 보기');
    assert.match(await demo.locator('#lifeDetail').innerText(),/침실 TV/);
    const after=await saved();assert.equal(after.length,2);assert.deepEqual(after[0],before[0]);
    console.log('PASS sample account, existing movie preserved, custom write failure and retry');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
