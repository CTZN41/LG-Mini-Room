const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const monitor='catalog:monitor:27U411A';

async function check(browser,base,width,height){
  const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(8500);
  const tap=selector=>page.locator(selector).tap();
  const browse=()=>page.locator('body.personal-browse:not(.room-overview)').waitFor();
  const edit=()=>page.locator('body.room-overview.personal-edit').waitFor();
  const items=(key='dotroom')=>page.evaluate(k=>JSON.parse(roomStorage.getItem(k)).layouts.A,key);
  const monitors=async()=>(await items()).filter(o=>o.k===monitor);
  const monitorRow='#bagItems [data-item="'+monitor+'"]';
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try{
    await join(page,base,'placement-'+width);
    const me=await (await page.request.get(base+'/api/members/me')).json();
    const response=await page.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},data:{
      owner:me.user.id,key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[monitor],dreamLayout:{},myLayout:{},savedRoutines:[]})
    }});
    assert.ok(response.ok());
    await page.goto(base+'/editor?space=dream&app=thinq');
    // A member has one room, A 롱 스튜디오, so there is no room switch to tap.
    assert.equal(await page.locator('#rooms button').count(),0);
    await page.locator('#roomListItems').getByRole('button',{name:'모니터',exact:true}).tap();
    await tap(monitorRow+' .bag-unit');
    await edit();await page.locator('#bagPlaceConfirm').waitFor();
    assert.match(await page.locator('#overviewLocation').innerText(),/A 롱 스튜디오/);
    assert.ok(await page.locator('#drawer').isHidden());
    assert.equal(await page.locator('#placementFooter').count(),0);
    assert.deepEqual(await monitors(),[]);
    // Confirm once and undo to obtain the actual initial grid point for a touch drag.
    await tap('#bagPlaceConfirm');await edit();
    const [initial]=await monitors();assert.ok(initial);
    await tap('#undo');assert.deepEqual(await monitors(),[]);
    const pickMonitor=async()=>{
      await tap('#overviewAdd');
      await tap('#bagItems [data-family="모니터"]');
      await tap(monitorRow+' .bag-unit');
      await page.locator('#bagPlaceConfirm').waitFor();await edit();
    };
    await pickMonitor();await tap('#bagPlaceCancel');assert.deepEqual(await monitors(),[]);
    await pickMonitor();await page.goBack();await browse();assert.deepEqual(await monitors(),[]);
    await page.locator('#roomListItems').getByRole('button',{name:'모니터',exact:true}).tap();await tap(monitorRow+' .bag-unit');await edit();
    const hit=await page.evaluate(o=>{
      const cvs=document.querySelector('#scene'),rect=cvs.getBoundingClientRect(),k=rect.width/cvs.width;
      const tone=JSON.parse(roomStorage.getItem('dotroom')).theme,box=DotScene.place('A',tone,o);
      for(let y=box.y+2;y<box.y+box.s.h-2;y++)for(let x=box.x+2;x<box.x+box.s.w-2;x++){
        const px=rect.x+(x+.5)*k,py=rect.y+(y+.5)*k;
        if(document.elementFromPoint(px,py)?.id==='view'&&DotScene.hits('A',tone,[o],x,y).length)return {px,py,k};
      }
      throw Error('선택된 모니터를 터치할 수 없어요.');
    },initial);
    const touch=await page.context().newCDPSession(page);
    for(const [type,dx] of [['touchStart',0],['touchMove',12],['touchMove',20],['touchEnd',20]]){
      await touch.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:hit.px+dx*hit.k,y:hit.py+dx*hit.k/2,id:1}]});
    }
    assert.deepEqual(await monitors(),[]);
    await tap('#bagPlaceConfirm');await edit();
    const placed=await monitors();assert.equal(placed.length,1);
    assert.notDeepEqual([placed[0].x,placed[0].y],[initial.x,initial.y]);
    assert.ok(await page.locator('#overviewAdd').isHidden());
    const view=await page.locator('#view').boundingBox();
    await page.touchscreen.tap(view.x+24,view.y+view.height*.22);
    await tap('#overviewAdd');await tap('#bagItems [data-family="모니터"]');
    assert.ok(await page.locator(monitorRow+' .bag-unit').isDisabled());
    assert.equal(await page.getByRole('button',{name:'하나 더 놓기',exact:true}).count(),0);
    assert.equal(await page.locator(monitorRow+' .bag-quantity').innerText(),'×1');
    assert.doesNotMatch(await page.locator(monitorRow).innerText(),/보유|놓을 수 있는 수량/);
    await page.locator('#routineBag .close').first().tap();
    await tap('#overviewEdit');await edit();
    assert.equal(await page.locator('#placementSaved').innerText(),'배치를 저장했어요.');
    assert.ok(await page.locator('#overviewAdd').isVisible());
    const savedBadge=page.locator('#placementSaved'), badge=await savedBadge.boundingBox();
    const canvas=await page.locator('#view').boundingBox(), title=await page.locator('#overviewLocation').boundingBox();
    assert.ok(badge.y+badge.height<=canvas.y && badge.x>=title.x+title.width);
    await page.waitForTimeout(1000);assert.ok(await savedBadge.isVisible());
    await savedBadge.waitFor({state:'hidden',timeout:1500});
    assert.deepEqual(await monitors(),placed);
    await tap('#overview');await browse();
    await page.evaluate(()=>roomStorage.whenSynced());await page.reload();await browse();
    assert.deepEqual(await monitors(),placed);
    await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'thinq',devices:['거실 TV','침실 TV'].map((name,i)=>({id:'tv-'+i,name,category:'TV',modelCode:'55LX1QKNA'}))}}));
    await page.goto(base+'/editor?space=my&app=thinq');
    await tap('#overview');await tap('#overviewEdit');await edit();
    await tap('#overviewAdd');await tap('#bagItems [data-family="TV"]');
    assert.deepEqual(await page.locator('#bagItems [data-unit] .bag-quantity').allTextContents(),['×1','×1']);
    await tap('#bagItems [data-unit="tv-1"] .bag-unit');await tap('#bagPlaceConfirm');
    await tap('#overviewEdit');await edit();await tap('#overview');await browse();await page.evaluate(()=>roomStorage.whenSynced());
    await page.reload();await browse();
    assert.deepEqual((await items('lg-miniroom.dot.my.thinq')).filter(o=>o.deviceId).map(o=>o.deviceId),['tv-1']);
    assert.deepEqual(errors,[]);console.log('PASS',width,height,'드림룸 A 모니터 터치 이동·확정·취소·뒤로·되돌리기·복원, 침실 TV 선택');
  }finally{await page.close()}
}
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{for(const [w,h] of [[320,568],[360,780],[390,844]])await check(browser,base,w,h)}
  finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
