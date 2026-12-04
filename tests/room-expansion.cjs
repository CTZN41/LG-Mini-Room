const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const fridge='catalog:fridge:M876GBC472';
const shots=require('node:os').tmpdir()+'/';

// Dream room A grows by 2평 blocks on a grid: in front (+y) or to the right (+x) of the floor, chosen with a +.
// The base room is the 2 x 2 blocks 0,0 .. 1,1.
// 계정 1: 취소, 잔액 부족, 연속 탭, 앞쪽 왼쪽 두 칸 = 12평 L자, 냉장고는 새 바닥에만, 새로고침.
// 계정 2: 앞쪽 두 칸 한 번에 = 12평 직사각형, 오른쪽 두 칸 = 16평(뒷벽 연장), 오른쪽 새 바닥에 냉장고,
//         친구 화면, 다른 탭에서 바뀐 모양. 예전 방식으로 넓힌 계정도 그대로 열림.
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  let db;
  try{
    db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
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
      const cells=()=>page.evaluate(()=>DotScene.blocksOf('A').map(c=>c.join(',')).sort());
      const openEditor=async()=>{
        await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();
        await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
        await page.locator('body.room-overview.personal-edit').waitFor();
      };
      // Tap the middle of an offered block.
      const choose=async key=>{
        const at=await page.evaluate(key=>{
          const c=DotScene.expansionChoices('A').find(c=>c.key===key);
          if(!c)throw Error('고를 수 없는 칸 '+key);
          const [x,y]=DotScene.project('A',(c.x0+c.x1)/2,(c.y0+c.y1)/2,0);
          const cv=document.querySelector('#scene'),r=cv.getBoundingClientRect(),k=r.width/cv.width;
          return {x:r.x+x*k,y:r.y+y*k};
        },key);
        await page.touchscreen.tap(at.x,at.y);
      };
      const offered=()=>page.evaluate(()=>DotScene.expansionChoices('A').map(c=>c.key+':'+c.side).sort());
      // Where does a piece end up when put at (x, y)? Returns [x, y, free of collisions].
      const place=(id,x,y)=>page.evaluate(({id,x,y})=>{
        const o={...JSON.parse(roomStorage.getItem('dotroom')).layouts.A.find(o=>o.id===id),x,y};
        DotScene.clamp('A',o);return [o.x,o.y,!DotScene.placementBlocker(o,[],'A')];
      },{id,x,y});
      return {page,errors,owner,wallet,setCoins,items,cells,openEditor,choose,offered,place};
    }
    const buy=p=>p.page.locator('#expandBuy'),line=p=>p.page.locator('#expandWallet');

    // 계정 1
    const one=await member('grid-left');
    await one.openEditor();await one.setCoins(100);
    await one.page.locator('#overviewExpand').tap();await one.page.locator('#expandPanel').waitFor();
    assert.deepEqual(await one.offered(),['0,2:front','1,2:front','2,0:right','2,1:right'],'앞쪽 두 칸과 오른쪽 두 칸에 +');
    assert.equal(await buy(one).innerText(),'+를 눌러 넓힐 곳을 고르세요');
    await one.choose('0,2');
    await buy(one).filter({hasText:'2평 확장 · 150코인'}).waitFor();
    await line(one).filter({hasText:'50코인이 더 필요해요'}).waitFor();assert.ok(await buy(one).isDisabled());
    await one.choose('0,2');await buy(one).filter({hasText:'+를 눌러'}).waitFor();
    await one.choose('0,2');await one.page.locator('#expandCancel').tap();
    await one.page.locator('#expandPanel').waitFor({state:'hidden'});
    assert.deepEqual(await one.cells(),[]);assert.equal(await one.wallet(),100);
    await one.setCoins(1000);
    await one.page.locator('#overviewExpand').tap();await line(one).filter({hasText:'보유 코인 1000'}).waitFor();
    await one.choose('0,2');await buy(one).evaluate(b=>{b.click();b.click();b.click()});
    await one.page.locator('#expandArea').filter({hasText:'지금 10평'}).waitFor();
    assert.equal(await one.wallet(),850,'연속 탭에도 150코인 한 번');
    assert.ok((await one.offered()).includes('0,3:front'),'확정한 뒤에도 다음 + 표시');
    await one.choose('0,3');await buy(one).tap();
    await one.page.locator('#expandArea').filter({hasText:'지금 12평'}).waitFor();
    assert.deepEqual(await one.cells(),['0,2','0,3']);assert.equal(await one.wallet(),700);
    await one.page.locator('#expandCancel').tap();await one.page.locator('#expandPanel').waitFor({state:'hidden'});
    assert.deepEqual(await one.page.evaluate(()=>[DotScene.onFloor('A',30,220),DotScene.onFloor('A',90,145)]),[true,false],'① 12평 L자');
    assert.deepEqual(await one.place(2,20,200),[20,200,true],'새 바닥에 냉장고');
    const corner=await one.place(2,80,200);assert.ok(corner[1]+11<=124||corner[0]+15<=62,'L자 빈 곳에는 안 놓임: '+corner);
    await one.page.screenshot({path:shots+'grid_L.png'});
    await one.page.reload();await one.page.locator('body.personal-browse').waitFor();
    assert.deepEqual(await one.cells(),['0,2','0,3']);
    assert.equal((await one.items()).find(o=>o.id===1).x,90,'기존 가구 위치 유지');

    await one.page.goto(base+'/editor?space=my&app=thinq');
    await one.page.locator('body.personal-browse').waitFor();
    assert.deepEqual(await one.cells(),[]);
    assert.deepEqual(await one.page.evaluate(()=>{const r=DotScene.roomData('A');return [r.W,r.D]}),[124,124]);
    await one.page.locator('#overview').tap();await one.page.locator('#overviewEdit').tap();
    await one.page.locator('#overviewExpand').tap();await one.choose('2,0');await buy(one).tap();
    await one.page.locator('#expandArea').filter({hasText:'지금 10평'}).waitFor();
    await one.page.reload();await one.page.locator('body.personal-browse').waitFor();
    assert.deepEqual(await one.cells(),['2,0']);assert.equal(await one.wallet(),550);
    await one.openEditor();assert.deepEqual(await one.cells(),['0,2','0,3']);
    // 계정 2
    const two=await member('grid-both');
    await two.openEditor();await two.setCoins(1000);
    await two.page.locator('#overviewExpand').tap();await line(two).filter({hasText:'보유 코인 1000'}).waitFor();
    await two.choose('0,2');await two.choose('1,2');
    await buy(two).filter({hasText:'4평 확장 · 300코인'}).waitFor();await buy(two).tap();
    await two.page.locator('#expandArea').filter({hasText:'지금 12평'}).waitFor();
    assert.deepEqual(await two.cells(),['0,2','1,2'],'② 12평 직사각형');
    await two.choose('2,0');await two.choose('2,1');await buy(two).filter({hasText:'4평 확장 · 300코인'}).waitFor();
    await two.page.locator('#scene').screenshot({path:shots+'grid_choose_right.png'});
    await buy(two).tap();await two.page.locator('#expandArea').filter({hasText:'지금 16평'}).waitFor();
    assert.equal(await two.wallet(),400);
    assert.deepEqual(await two.page.evaluate(()=>DotScene.roomData('A').walls),{left:186,back:186},'오른쪽으로 넓히면 뒷벽도 이어짐');
    await two.page.locator('#expandCancel').tap();await two.page.locator('#expandPanel').waitFor({state:'hidden'});
    assert.deepEqual(await two.place(2,150,10),[150,10,true],'오른쪽 새 바닥에 냉장고');
    assert.ok((await two.place(2,150,145))[1]+11<=124,'오른쪽 앞 빈 곳에는 안 놓임');
    await two.page.screenshot({path:shots+'grid_16.png'});
    const view=await (await one.page.request.get(base+'/api/members/room?'+new URLSearchParams({id:two.owner,space:'dream',layout:'A'}))).json();
    assert.deepEqual(view.floor.cells.map(c=>c.join(',')).sort(),['0,2','1,2','2,0','2,1'],'친구 화면도 같은 모양');
    await two.page.reload();await two.page.locator('body.personal-browse').waitFor();
    assert.deepEqual(await two.cells(),['0,2','1,2','2,0','2,1']);
    const stale=await two.page.request.post(base+'/api/members/room-expand',{headers:H,data:{owner:two.owner,room:'A',ticket:'cccccccccccccccc-stale',add:[[3,0]],from:[[0,2],[1,2]]}});
    assert.equal(stale.status(),409);assert.equal((await stale.json()).code,'floor-changed');assert.equal(await two.wallet(),400);
    const loose=await two.page.request.post(base+'/api/members/room-expand',{headers:H,data:{owner:two.owner,room:'A',ticket:'dddddddddddddddd-loose',add:[[6,6]],from:[[0,2],[1,2],[2,0],[2,1]]}});
    assert.equal(loose.status(),400,'바닥에 안 붙은 칸은 못 삼');assert.equal(await two.wallet(),400);

    // 예전 방식으로 넓힌 계정: 8→12평(#67)은 앞쪽 두 칸, 좌우 블록(#72)은 앞쪽 칸으로 읽음.
    const old=await member('grid-legacy');
    db.prepare('INSERT INTO room_expansions VALUES(?,?,?)').run(old.owner,'A',Date.now());
    await old.page.goto(base+'/editor?space=dream&app=thinq');await old.page.locator('body.personal-browse').waitFor();
    assert.deepEqual(await old.cells(),['0,2','1,2']);
    db.prepare('INSERT INTO room_floors VALUES(?,?,?,?)').run(old.owner,'A',2,1);
    await old.page.reload();await old.page.locator('body.personal-browse').waitFor();
    assert.deepEqual(await old.cells(),['0,2','0,3','1,2']);
    assert.deepEqual((await old.items()).map(o=>[o.id,o.x,o.y]),[[1,90,20],[2,20,20]],'예전 방 가구 그대로');
    db.prepare('UPDATE room_floors SET left_blocks=40,right_blocks=0 WHERE owner=? AND room=?').run(old.owner,'A');
    await old.setCoins(4000);
    const readFloor=async()=>(await (await old.page.request.get(base+'/api/members/room?id='+old.owner+'&space=dream')).json()).floor.cells;
    const previous=await readFloor();
    assert.deepEqual(previous,Array.from({length:40},(_,i)=>[0,i+2]));
    const purchase=(ticket,add,from)=>old.page.request.post(base+'/api/members/room-expand',{headers:H,data:{owner:old.owner,room:'A',ticket,add,from}});
    const denied=await purchase('legacy-grid-out-of-range',[[0,42]],previous);
    assert.equal(denied.status(),400);assert.equal(await old.wallet(),4000);
    const staleFloor=await purchase('legacy-grid-stale-from',[[2,0]],previous.slice(0,-1));
    assert.equal(staleFloor.status(),409);assert.equal(await old.wallet(),4000);
    await old.openEditor();
    await old.page.locator('#overviewExpand').tap();
    const choices=await old.offered();
    assert.ok(choices.includes('2,0:right'));
    assert.ok(!choices.some(k=>k.startsWith('0,42:')));
    await old.choose('2,0');
    const [paid]=await Promise.all([
      old.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/members/room-expand'),
      buy(old).filter({hasText:'2평 확장 · 150코인'}).tap()
    ]);
    assert.equal(paid.status(),200);assert.equal((await paid.json()).charged,150);
    const retry=await purchase(paid.request().postDataJSON().ticket,[[2,0]],previous);
    assert.equal(retry.status(),200);assert.equal((await retry.json()).charged,0);
    assert.equal(await old.wallet(),3850);
    assert.deepEqual(await readFloor(),[...previous,[2,0]]);
    // Simulate a pre-square save and run startup twice against the disposable DB.
    const previousLayout={layouts:{A:[{id:91,k:fridge,x:25,y:69},{id:92,k:fridge,x:138,y:32}]}};
    db.prepare("UPDATE saves SET value=? WHERE owner=? AND key='dotroom'").run(JSON.stringify(previousLayout),old.owner);
    db.prepare('DELETE FROM room_geometry_versions').run();
    const {migrateSquareFloors}=await import('../rewards.mjs');
    for(let startup=0;startup<2;startup++){
      db.exec('BEGIN IMMEDIATE');migrateSquareFloors(db);db.exec('COMMIT');
      const restored=JSON.parse(db.prepare("SELECT value FROM saves WHERE owner=? AND key='dotroom'").get(old.owner).value);
      assert.deepEqual(restored.layouts.A.map(o=>[o.id,o.y]),[[91,69],[92,32]]);
      assert.deepEqual(await readFloor(),[...previous,[2,0]]);
      assert.equal(await old.wallet(),3850);
      assert.ok(db.prepare("SELECT 1 FROM studio_floors WHERE owner=? AND room='A'").get(old.owner));
    }
    assert.deepEqual([...one.errors,...two.errors,...old.errors],[]);
    console.log('PASS 바닥 칸 확장: 취소·잔액 부족·한 번 차감·12평 L자·12평 직사각형·오른쪽 16평·친구 화면·예전 계정');
  }finally{db?.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
