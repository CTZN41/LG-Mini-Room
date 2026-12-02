const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const fridge='catalog:fridge:M876GBC472';

// Room A expansion with quest coins: preview and cancel, short balance, repeated taps,
// furniture on the new floor, and a fresh login that restores coins, room size and positions.
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  let db;
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(9000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await join(page,base,'expander');
    const me=await (await page.request.get(base+'/api/members/me')).json(),owner=me.user.id;
    const H={'X-Miniroom':'1'};
    const save=(key,value)=>page.request.post(base+'/api/members/save',{headers:H,data:{owner,key,before:null,value:JSON.stringify(value)}});
    db=new DatabaseSync(file);
    const coins=(points,event)=>db.prepare("INSERT INTO rewards VALUES(?,'test',?,?,0,?)").run(owner,event,points,Date.now());
    const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
    assert.ok((await save('lg-miniroom.state',{schemaVersion:1,revision:1,collection:[fridge],dreamLayout:{},myLayout:{},savedRoutines:[]})).ok());
    const start=[{id:1,k:'desk',x:10,y:40,f:0,e:0},{id:2,k:'sofa',x:60,y:20,f:0,e:0},{id:3,k:fridge,x:2,y:0,f:0,e:0}];
    assert.ok((await save('dotroom',{layoutVersion:1,room:'A',theme:'pink',layouts:{A:start}})).ok());
    const items=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A);
    const depth=p=>p.evaluate(()=>DotScene.roomData('A').D);
    const openEditor=async()=>{
      await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();
      await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
      await page.locator('body.room-overview.personal-edit').waitFor();
    };
    await openEditor();
    // Collected products also pay a coin, so set the balance to exactly 100 after the room loads.
    coins(100-await wallet(),'top-up');
    const expand=page.locator('#overviewExpand'),panel=page.locator('#expandPanel'),buy=page.locator('#expandBuy');

    // 1. Preview, then cancel: coins, room size and layout stay as they were.
    await expand.tap();await panel.waitFor();
    assert.equal(await page.locator('#expandArea').innerText(),'8평 → 12평');
    await page.locator('#expandWallet').filter({hasText:'보유 코인 100'}).waitFor();
    assert.equal(await buy.innerText(),'300코인으로 확장');
    assert.ok(await page.evaluate(()=>!!DotScene.roomData('A').plan),'보라색 미리보기 표시');
    await page.locator('#scene').screenshot({path:'C:/Users/aicam/Desktop/expand_preview.png'}).catch(()=>{});
    await page.locator('#expandCancel').tap();await panel.waitFor({state:'hidden'});
    assert.equal(await depth(page),64);assert.equal(await wallet(),100);assert.deepEqual(await items(),start);
    assert.ok(await expand.isVisible(),'취소 후 편집 화면으로 돌아옴');

    // 2. Not enough coins: the gap is shown and the server refuses without charging.
    await expand.tap();
    await page.locator('#expandWallet.short').filter({hasText:'200코인이 더 필요해요'}).waitFor();
    assert.ok(await buy.isDisabled());
    const short=await page.request.post(base+'/api/members/room-expand',{headers:H,data:{owner,room:'A',ticket:'aaaaaaaaaaaaaaaa-short'}});
    assert.equal(short.status(),409);assert.deepEqual((await short.json()).need,200);
    assert.equal(await wallet(),100);
    await page.locator('#expandCancel').tap();

    // 3. Enough coins and repeated taps (plus a duplicate request): charged exactly once.
    coins(350,'quests');assert.equal(await wallet(),450);
    await expand.tap();await page.locator('#expandWallet').filter({hasText:'보유 코인 450'}).waitFor();
    await buy.evaluate(b=>{b.click();b.click();b.click()});
    await panel.waitFor({state:'hidden'});
    assert.equal(await depth(page),96);assert.equal(await wallet(),150,'300코인 한 번만 차감');
    const again=await page.request.post(base+'/api/members/room-expand',{headers:H,data:{owner,room:'A',ticket:'bbbbbbbbbbbbbbbb-again'}});
    assert.equal(again.status(),409);assert.equal((await again.json()).code,'already-expanded');
    assert.equal(await wallet(),150);
    assert.ok(await expand.isHidden(),'확장한 방은 다시 살 수 없음');
    assert.ok(await page.locator('body.room-overview.personal-edit').isVisible(),'배치 편집이 이어짐');
    assert.deepEqual(await items(),start,'기존 가구 좌표 유지');
    const rect=await page.evaluate(()=>{const c=document.querySelector('#scene');return {w:c.width,h:c.height}});
    assert.deepEqual(rect,{w:488,h:393},'넓어진 바닥까지 그리는 캔버스');

    // 4. Drag the desk to the far front of the new floor; the edge stops at the new depth.
    const touch=await page.context().newCDPSession(page);
    async function drag(id,[gx,gy]){
      const o=(await items()).find(o=>o.id===id);
      const hit=await page.evaluate(o=>{
        const cvs=document.querySelector('#scene'),rect=cvs.getBoundingClientRect(),k=rect.width/cvs.width,box=DotScene.place('A','pink',o);
        for(let y=box.y+box.s.h-4;y>box.y+2;y--)for(let x=box.x+2;x<box.x+box.s.w-2;x++){
          const inside=[[0,0],[-4,0],[4,0],[0,-4],[0,4]].every(([i,j])=>DotScene.hits('A','pink',[o],x+i,y+j)[0]?.id===o.id);
          if(inside&&document.elementFromPoint(rect.x+(x+.5)*k,rect.y+(y+.5)*k)?.id==='view')return {px:rect.x+(x+.5)*k,py:rect.y+(y+.5)*k,k};
        }
        throw Error('누를 수 없는 제품');
      },o);
      const point=(t)=>({x:hit.px+2*(gx-gy)*hit.k*t,y:hit.py+(gx+gy)*hit.k*t,id:1});
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(0)]});
      for(let i=1;i<=8;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(i/8)]});
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await page.evaluate(()=>roomStorage.whenSynced?.());
    }
    await drag(1,[0,60]);
    const desk=(await items()).find(o=>o.id===1);
    assert.deepEqual([desk.x,desk.y],[10,85],'새 바닥 끝(깊이 96 - 책상 11)에 놓임');
    await drag(3,[0,80]);
    const cold=(await items()).find(o=>o.id===3);
    assert.ok(cold.y>64,'냉장고도 새 바닥으로 이동: y='+cold.y);
    await page.screenshot({path:'C:/Users/aicam/Desktop/expand_built.png'});
    const saved=await items();

    // 5. A fresh login on another browser: coins, room size, furniture and no second offer.
    const other=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    assert.ok((await other.request.post(base+'/api/members/login',{headers:H,data:{username:'expander',password:'123456'}})).ok());
    const fresh=await other.newPage();
    await fresh.goto(base+'/editor?space=dream&app=thinq');await fresh.locator('body.personal-browse').waitFor();
    assert.equal(await depth(fresh),96);
    assert.equal((await (await other.request.get(base+'/api/members/wallet')).json()).points,150);
    const where=list=>list.map(o=>[o.id,o.x,o.y]).sort((a,b)=>a[0]-b[0]);
    assert.deepEqual(where(await fresh.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A)),where(saved));
    await fresh.locator('#overview').tap();await fresh.locator('#overviewEdit').tap();
    await fresh.locator('body.room-overview.personal-edit').waitFor();
    assert.ok(await fresh.locator('#overviewExpand').isHidden());
    // The cat walks onto the new floor when the refrigerator there is tapped.
    await fresh.locator('#overviewEdit').tap();await fresh.locator('body.personal-browse:not(.personal-edit)').waitFor();
    await fresh.evaluate(()=>{const paint=DotScene.paint;DotScene.paint=function(...a){window.pose=a[5];return paint(...a)}});
    const spot=await fresh.evaluate(({o,all})=>{
      const cvs=document.querySelector('#scene'),rect=cvs.getBoundingClientRect(),k=rect.width/cvs.width,box=DotScene.place('A','pink',o);
      const order=DotScene.sorted('A',all);
      for(let y=box.y+4;y<box.y+box.s.h-4;y++)for(let x=box.x+4;x<box.x+box.s.w-4;x++){
        const inside=[[0,0],[-4,0],[4,0],[0,-4],[0,4]].every(([i,j])=>DotScene.hits('A','pink',order,x+i,y+j)[0]?.id===o.id);
        if(inside&&document.elementFromPoint(rect.x+(x+.5)*k,rect.y+(y+.5)*k)?.id==='view')return {x:rect.x+(x+.5)*k,y:rect.y+(y+.5)*k};
      }
      return null;
    },{o:saved.find(o=>o.id===3),all:saved});
    assert.ok(spot,'새 바닥의 냉장고를 누를 수 있음');
    await fresh.touchscreen.tap(spot.x,spot.y);
    await fresh.waitForFunction(()=>window.pose?.reaction?.kind==='fridge',null,{timeout:6000});
    const cat=await fresh.evaluate(()=>window.pose.cat);
    await fresh.screenshot({path:'C:/Users/aicam/Desktop/expand_relogin.png'});
    console.log('고양이 위치(화면 좌표)',JSON.stringify(cat));
    // Visitors receive the larger room with the owner's layout.
    const visit=await (await other.request.get(base+'/api/members/room?'+new URLSearchParams({id:owner,space:'dream',layout:'A'}))).json();
    assert.equal(visit.expanded,true);
    // Members have one room; the old B and C layouts are not served any more.
    assert.equal((await other.request.get(base+'/api/members/room?'+new URLSearchParams({id:owner,space:'dream',layout:'B'}))).status(),400);
    await other.close();
    assert.deepEqual(errors,[]);
    console.log('PASS room expansion: preview cancel, short balance, single charge, new floor placement, fresh login');
  }finally{db?.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
