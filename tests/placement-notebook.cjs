const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {DatabaseSync}=require('node:sqlite');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const monitor='catalog:monitor:27U411A';

async function check(browser,base,file,width,height){
  const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(8500);
  const tap=selector=>page.locator(selector).tap();
  const browse=()=>page.locator('body.personal-browse:not(.room-overview)').waitFor();
  const edit=()=>page.locator('body.room-overview.personal-edit').waitFor();
  const overview=async(space)=>{
    await page.locator('body.room-overview:not(.personal-edit) #shareRoom').waitFor();
    assert.equal(await page.locator('#overviewEdit').innerText(),'배치 편집');
    assert.equal(await page.locator('#overviewSpace').innerText(),space);
    assert.match(await page.locator('#overviewLocation').innerText(),/A 롱 스튜디오/);
    assert.ok(await page.locator('#overviewHint').isHidden()&&await page.locator('#overviewAdd').isHidden());
    assert.ok(await page.locator('#in').isVisible()&&await page.locator('#out').isVisible());
  };
  const bareClose=()=>page.locator('#overview').evaluate(b=>{
    const s=getComputedStyle(b);return s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.borderTopWidth==='0px'&&
      s.boxShadow==='none'&&b.offsetWidth>=44&&b.offsetHeight>=44&&!!b.getAttribute('aria-label');
  });
  const items=(key='dotroom')=>page.evaluate(k=>JSON.parse(roomStorage.getItem(k))?.layouts?.A ?? [],key);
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
    const hitFor=(o,key='dotroom')=>page.evaluate(({o,key})=>{
      const cvs=document.querySelector('#scene'),rect=cvs.getBoundingClientRect(),k=rect.width/cvs.width;
      const tone=JSON.parse(roomStorage.getItem(key)).theme,box=DotScene.place('A',tone,o);
      for(let y=box.y+2;y<box.y+box.s.h-2;y++)for(let x=box.x+2;x<box.x+box.s.w-2;x++){
        const px=rect.x+(x+.5)*k,py=rect.y+(y+.5)*k;
        if(document.elementFromPoint(px,py)?.id==='view'&&DotScene.hits('A',tone,[o],x,y).length)return {px,py,k};
      }
      throw Error('선택된 모니터를 터치할 수 없어요.');
    },{o,key});
    const hit=await hitFor(initial);
    const touch=await page.context().newCDPSession(page);
    for(const [type,dx] of [['touchStart',0],['touchMove',12],['touchMove',20],['touchEnd',20]]){
      await touch.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:hit.px+dx*hit.k,y:hit.py+dx*hit.k/2,id:1}]});
    }
    assert.deepEqual(await monitors(),[]);
    await tap('#bagPlaceConfirm');await edit();
    const placed=await monitors();assert.equal(placed.length,1);
    assert.notDeepEqual([placed[0].x,placed[0].y],[initial.x,initial.y]);
    assert.ok(await page.locator('#overviewAdd').isHidden());
    await tap('#remove');
    const stowed = page.locator('#stowNotice');
    await stowed.waitFor();
    const textLines = await stowed.evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length;
    });
    assert.equal(textLines, 1, '수납 안내가 한 줄에 표시됩니다.');
    const toast = await stowed.boundingBox(), inventory = await page.locator('#overviewAdd').boundingBox();
    assert.ok(toast.y + toast.height < inventory.y && toast.x >= 0 && toast.x + toast.width <= width);
    assert.deepEqual(await monitors(), []);
    if (process.env.STOW_NOTICE_SHOTS) await page.screenshot({path: require('node:path').join(process.env.STOW_NOTICE_SHOTS, 'stow-' + width + '.png')});
    await tap('#overviewAdd');
    await page.locator('#routineBag .close').first().tap();
    await tap('#undo');
    assert.ok(await stowed.isHidden());
    assert.deepEqual(await monitors(), placed);
    const view=await page.locator('#view').boundingBox();
    await page.touchscreen.tap(view.x+24,view.y+view.height*.22);
    await tap('#overviewAdd');await tap('#bagItems [data-family="모니터"]');
    assert.ok(await page.locator(monitorRow+' .bag-unit').isDisabled());
    assert.equal(await page.getByRole('button',{name:'하나 더 놓기',exact:true}).count(),0);
    assert.equal(await page.locator(monitorRow+' .bag-quantity').innerText(),'×1');
    assert.doesNotMatch(await page.locator(monitorRow).innerText(),/보유|놓을 수 있는 수량/);
    await page.locator('#routineBag .close').first().tap();
    await tap('#overviewEdit');await overview('드림룸');
    assert.equal(await page.locator('#placementSaved').innerText(),'배치를 저장했어요.');
    assert.ok(await bareClose());
    const savedBadge=page.locator('#placementSaved'), badge=await savedBadge.boundingBox();
    const canvas=await page.locator('#view').boundingBox(), title=await page.locator('#overviewLocation').boundingBox();
    assert.ok(badge.y+badge.height<=canvas.y && badge.x>=title.x+title.width);
    await page.waitForTimeout(1000);assert.ok(await savedBadge.isVisible());
    await savedBadge.waitFor({state:'hidden',timeout:1500});
    assert.deepEqual(await monitors(),placed);
    const cross=await page.locator('#overview').boundingBox();
    await page.touchscreen.tap(cross.x+3,cross.y+3);await browse();
    await page.evaluate(()=>roomStorage.whenSynced());await page.reload();await browse();
    assert.deepEqual(await monitors(),placed);
    await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'thinq',devices:['거실 TV','침실 TV'].map((name,i)=>({id:'tv-'+i,name,category:'TV',modelCode:'55LX1QKNA'}))}}));
    const db=new DatabaseSync(file);
    try{db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,1)').run(me.user.id,'art_01a')}finally{db.close()}
    await page.goto(base+'/editor?space=my&app=thinq');
    await tap('#overview');await tap('#overviewEdit');await edit();
    await tap('#overviewAdd');await tap('#bagItems [data-family="TV"]');
    assert.deepEqual(await page.locator('#bagItems [data-unit] .bag-quantity').allTextContents(),['×1','×1']);
    await tap('#bagItems [data-unit="tv-1"] .bag-unit');await tap('#bagPlaceConfirm');
    await tap('#overviewEdit');await overview('마이룸');
    await tap('#overviewEdit');await edit();assert.ok(await bareClose());
    await tap('#overviewAdd');await tap('#bagFilters [data-bag=furniture]');
    await tap('#bagItems [data-item="art_01a"] .bag-unit');await tap('#bagPlaceConfirm');
    const myKey='lg-miniroom.dot.my.thinq',sofa=async()=>(await items(myKey)).find(o=>o.k==='art_01a');
    await page.evaluate(()=>roomStorage.whenSynced());
    const seated=await sofa(),spot=await hitFor(seated,myKey);
    await page.route('**/api/members/save',r=>r.fulfill({status:503,json:{error:'test unavailable'}}));
    for(const [type,delta] of [['touchStart',0],['touchMove',7],['touchMove',14],['touchEnd',14]]){
      await touch.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[
        {x:spot.px+delta*spot.k,y:spot.py+delta*spot.k/2,id:1}]});
    }
    const moved=await sofa();assert.notDeepEqual([moved.x,moved.y],[seated.x,seated.y]);
    await tap('#overviewEdit');await page.locator('#notice').filter({hasText:'저장하지 못했어요'}).waitFor();
    await edit();assert.deepEqual(await sofa(),moved);
    await page.unroute('**/api/members/save');
    await tap('#overviewEdit');await overview('마이룸');assert.deepEqual(await sofa(),moved);
    await tap('#overviewEdit');await edit();assert.deepEqual(await sofa(),moved);
    await tap('#overviewEdit');await overview('마이룸');await tap('#overview');await browse();
    await page.reload();await browse();assert.deepEqual(await sofa(),moved);
    await page.reload();await browse();
    assert.deepEqual((await items('lg-miniroom.dot.my.thinq')).filter(o=>o.deviceId).map(o=>o.deviceId),['tv-1']);
    assert.deepEqual(errors,[]);console.log('PASS',width,height,'드림룸 A 모니터 배치·복원, 마이룸 A 소파 이동·저장 실패·재시도·전체 보기·재편집, × 가장자리 닫기');
  }finally{await page.close()}
}
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{for(const [w,h] of [[320,568],[360,780],[390,844]])await check(browser,base,file,w,h)}
  finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
