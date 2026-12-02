const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const fridge='catalog:fridge:M876GBC472';
const shots='C:/Users/aicam/Desktop/';

// Dream room A grows by 2평 blocks on either half of its front edge, chosen on the floor with a +.
// ① left twice: 12평 L, a refrigerator fits on the new floor but not in the empty corner.
// ② both halves at once: 12평 rectangle.  ③ beyond 12평 on the second account.
// Also: cancel, short balance, repeated taps, reload and a friend's view.
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  let db;
  try{
    db=new DatabaseSync(file);
    const H={'X-Miniroom':'1'};
    async function member(name){
      const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
      page.setDefaultTimeout(9000);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await join(page,base,name);
      const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
      const save=(key,value)=>page.request.post(base+'/api/members/save',{headers:H,data:{owner,key,before:null,value:JSON.stringify(value)}});
      assert.ok((await save('lg-miniroom.state',{schemaVersion:1,revision:1,collection:[fridge],dreamLayout:{},myLayout:{},savedRoutines:[]})).ok());
      assert.ok((await save('dotroom',{layoutVersion:1,room:'A',theme:'pink',layouts:{A:[{id:1,k:'sofa',x:90,y:20,f:0,e:0},{id:2,k:fridge,x:20,y:20,f:0,e:0}]}})).ok());
      const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
      const setCoins=async n=>db.prepare("INSERT INTO rewards VALUES(?,'test',?,?,0,?)").run(owner,'top-'+Math.random(),n-await wallet(),Date.now());
      const items=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A);
      const blocks=()=>page.evaluate(()=>DotScene.blocksOf('A'));
      const openEditor=async()=>{
        await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();
        await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
        await page.locator('body.room-overview.personal-edit').waitFor();
      };
      // Tap the middle of the offered block on one half.
      const choose=async side=>{
        const at=await page.evaluate(side=>{
          const R=DotScene.roomData('A'),half=R.W/2,seg=R.floor[side==='left'?0:1];
          const [x,y]=DotScene.project('A',side==='left'?half/2:half*1.5,seg.depth+R.step/2,0);
          const c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width;
          return {x:r.x+x*k,y:r.y+y*k};
        },side);
        await page.touchscreen.tap(at.x,at.y);
      };
      return {page,errors,owner,wallet,setCoins,items,blocks,openEditor,choose};
    }
    const buy=p=>p.page.locator('#expandBuy'),line=p=>p.page.locator('#expandWallet');

    // Account one: cancel, short balance, then the left half twice.
    const one=await member('blocks-left');
    await one.openEditor();await one.setCoins(100);
    await one.page.locator('#overviewExpand').tap();await one.page.locator('#expandPanel').waitFor();
    assert.equal(await buy(one).innerText(),'+를 눌러 넓힐 곳을 고르세요');
    await one.choose('left');
    await one.page.locator('#expandBuy').filter({hasText:'2평 확장 · 150코인'}).waitFor();
    await line(one).filter({hasText:'50코인이 더 필요해요'}).waitFor();assert.ok(await buy(one).isDisabled());
    await one.choose('left');await buy(one).filter({hasText:'+를 눌러'}).waitFor();
    await one.choose('left');await one.page.locator('#expandCancel').tap();
    await one.page.locator('#expandPanel').waitFor({state:'hidden'});
    assert.deepEqual(await one.blocks(),{left:0,right:0});assert.equal(await one.wallet(),100);
    await one.setCoins(1000);
    await one.page.locator('#overviewExpand').tap();await line(one).filter({hasText:'보유 코인 1000'}).waitFor();
    await one.choose('left');await buy(one).evaluate(b=>{b.click();b.click();b.click()});
    await one.page.locator('#expandArea').filter({hasText:'지금 10평'}).waitFor();
    assert.equal(await one.wallet(),850,'연속 탭에도 150코인 한 번');
    await one.choose('left');await buy(one).filter({hasText:'2평 확장 · 150코인'}).waitFor();await buy(one).tap();
    await one.page.locator('#expandArea').filter({hasText:'지금 12평'}).waitFor();
    assert.deepEqual(await one.blocks(),{left:2,right:0});assert.equal(await one.wallet(),700);
    await one.page.locator('#scene').screenshot({path:shots+'blocks_plan_L2.png'});
    await one.page.locator('#expandCancel').tap();await one.page.locator('#expandPanel').waitFor({state:'hidden'});
    assert.deepEqual(await one.page.evaluate(()=>[DotScene.depthAt('A',10),DotScene.depthAt('A',100)]),[128,64],'① 12평 L');
    // The refrigerator goes onto the new left floor, but not into the empty corner on the right.
    const place=(id,x,y)=>one.page.evaluate(({id,x,y})=>{
      const o={...JSON.parse(roomStorage.getItem('dotroom')).layouts.A.find(o=>o.id===id),x,y};
      DotScene.clamp('A',o);return [o.x,o.y,!DotScene.placementBlocker(o,[],'A')];
    },{id,x,y});
    assert.deepEqual(await place(2,20,110),[20,110,true],'새 바닥에 냉장고');
    const corner=await place(2,80,110);assert.ok(corner[1]+11<=64,'L자 빈 곳에는 못 놓음: y='+corner[1]);
    assert.deepEqual(await place(2,50,110),[50,53,true],'반쯤 빈 곳에 걸치면 바닥 안으로 물러남');
    // Drag it there for real and keep it after a reload.
    const touch=await one.page.context().newCDPSession(one.page);
    const hit=await one.page.evaluate(()=>{
      const all=JSON.parse(roomStorage.getItem('dotroom')).layouts.A,o=all.find(o=>o.id===2),order=DotScene.sorted('A',all);
      const c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width,box=DotScene.place('A','pink',o);
      for(let y=box.y+6;y<box.y+box.s.h-6;y++)for(let x=box.x+6;x<box.x+box.s.w-6;x++){
        if([[0,0],[-4,0],[4,0],[0,-4],[0,4]].every(([i,j])=>DotScene.hits('A','pink',order,x+i,y+j)[0]?.id===2)&&document.elementFromPoint(r.x+(x+.5)*k,r.y+(y+.5)*k)?.id==='view')
          return {x:r.x+(x+.5)*k,y:r.y+(y+.5)*k,k};
      }
      throw Error('냉장고를 누를 수 없어요');
    });
    const to=(t,gx,gy)=>({x:hit.x+2*(gx-gy)*hit.k*t,y:hit.y+(gx+gy)*hit.k*t,id:1});
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[to(0,0,90)]});
    for(let i=1;i<=8;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[to(i/8,0,90)]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await one.page.evaluate(()=>roomStorage.whenSynced?.());
    const moved=(await one.items()).find(o=>o.id===2);
    assert.ok(moved.y>64&&moved.x===20,'끌어서 새 바닥에 놓음: '+moved.x+','+moved.y);
    await one.page.screenshot({path:shots+'blocks_L2_fridge.png'});
    await one.page.reload();await one.page.locator('body.personal-browse').waitFor();
    assert.deepEqual(await one.blocks(),{left:2,right:0});
    assert.deepEqual((await one.items()).find(o=>o.id===2),moved);
    assert.equal((await one.items()).find(o=>o.id===1).x,90,'기존 가구 위치 유지');

    // Account two: both halves at once (12평 rectangle), then past 12평.
    const two=await member('blocks-both');
    await two.openEditor();await two.setCoins(1000);
    await two.page.locator('#overviewExpand').tap();await line(two).filter({hasText:'보유 코인 1000'}).waitFor();
    await two.choose('left');await two.choose('right');
    await buy(two).filter({hasText:'4평 확장 · 300코인'}).waitFor();await buy(two).tap();
    await two.page.locator('#expandArea').filter({hasText:'지금 12평'}).waitFor();
    assert.deepEqual(await two.blocks(),{left:1,right:1});assert.equal(await two.wallet(),700);
    assert.deepEqual(await two.page.evaluate(()=>[DotScene.depthAt('A',10),DotScene.depthAt('A',100)]),[96,96],'② 12평 직사각형');
    await two.page.locator('#expandCancel').tap();await two.page.locator('#expandPanel').waitFor({state:'hidden'});
    await two.page.locator('#scene').screenshot({path:shots+'blocks_rect.png'});
    await two.page.locator('#overviewExpand').tap();await line(two).filter({hasText:'보유 코인 700'}).waitFor();
    await two.choose('right');await buy(two).tap();await two.page.locator('#expandArea').filter({hasText:'지금 14평'}).waitFor();
    await two.choose('right');await two.choose('left');await buy(two).filter({hasText:'4평 확장 · 300코인'}).waitFor();await buy(two).tap();
    await two.page.locator('#expandArea').filter({hasText:'지금 18평'}).waitFor();
    assert.deepEqual(await two.blocks(),{left:2,right:3});assert.equal(await two.wallet(),250,'③ 12평 넘겨 18평');
    await two.page.locator('#expandCancel').tap();await two.page.locator('#expandPanel').waitFor({state:'hidden'});
    await two.page.screenshot({path:shots+'blocks_18.png'});
    // A friend's view and a fresh login show the same floors.
    const view=await (await one.page.request.get(base+'/api/members/room?'+new URLSearchParams({id:two.owner,space:'dream',layout:'A'}))).json();
    assert.deepEqual(view.floor,{left:2,right:3});
    await two.page.reload();await two.page.locator('body.personal-browse').waitFor();
    assert.deepEqual(await two.blocks(),{left:2,right:3});
    // A stale request (the floor changed in another tab) charges nothing.
    const stale=await two.page.request.post(base+'/api/members/room-expand',{headers:H,data:{owner:two.owner,room:'A',ticket:'cccccccccccccccc-stale',left:1,right:0,from:{left:1,right:1}}});
    assert.equal(stale.status(),409);assert.equal((await stale.json()).code,'floor-changed');assert.equal(await two.wallet(),250);
    // A room enlarged by the earlier one-step purchase (8→12평) opens as one block on each half.
    const old=await member('blocks-legacy');
    db.prepare('INSERT INTO room_expansions VALUES(?,?,?)').run(old.owner,'A',Date.now());
    await old.page.goto(base+'/editor?space=dream&app=thinq');await old.page.locator('body.personal-browse').waitFor();
    assert.deepEqual(await old.blocks(),{left:1,right:1});
    assert.deepEqual((await old.items()).map(o=>[o.id,o.x,o.y]),[[1,90,20],[2,20,20]],'예전 방 가구 그대로');
    assert.deepEqual([...one.errors,...two.errors,...old.errors],[]);
    console.log('PASS floor blocks: cancel, short balance, single charge, 12평 L + fridge, 12평 rectangle, 18평, reload, friend view');
  }finally{db?.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
