const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

// 계단 옮기기: 다 지은 복층의 계단을 다른 가장자리로 코인 없이 옮긴다.
// 줄이기에서 계단 때문에 막힌 칸 → [계단 이동] → 소파가 막는 자리는 후보에서 빠지고 → 빈 자리로 옮긴 뒤
// 다시 줄이기 화면에서 그 칸을 줄일 수 있다. 복층 넓히기 패널에서도 열리고, 새로고침 뒤에도 새 자리가 남는다.
// STAIR_SHOTS=<folder> 이면 화면을 저장한다.
const shots=process.env.STAIR_SHOTS;
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
  try{
    const H={'X-Miniroom':'1'};
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    page.setDefaultTimeout(9000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const shot=async name=>{if(shots)await page.screenshot({path:shots+'/'+name+'.png'})};
    await join(page,base,'stair-mover');
    const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
    const post=async(path,data)=>{const r=await page.request.post(base+'/api/members/'+path,{headers:H,data:{owner,...data}});return {status:r.status(),body:await r.json()}};
    // 24평(2평 칸 3 x 4)에 뒷벽 6평 복층, 계단은 오른쪽 칸 앞(1층 (2,1) 칸)으로 내려온다.
    const floor=[];for(let x=0;x<3;x++)for(let y=0;y<4;y++)if(x>1||y>1)floor.push([x,y]);
    db.prepare('INSERT INTO room_cells VALUES(?,?,?)').run(owner,'A',JSON.stringify(floor));
    db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(owner,'A',JSON.stringify([[0,0],[1,0],[2,0]]),JSON.stringify({x:140,y:62,dir:'front'}));
    await post('save',{key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[]})});
    await post('save',{key:'dotroom',before:null,value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:[{id:1,k:'sofa',x:70,y:66,f:0,e:0}]}})});
    const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
    const coins=await wallet();
    const stair=()=>page.evaluate(()=>{const s=DotScene.loftOf('A').stair;return [s.x,s.y,s.dir]});
    const tapGround=async([gx,gy])=>{
      const at=await page.evaluate(([gx,gy])=>{
        const [x,y]=DotScene.project('A',gx,gy,0),c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width;
        return {x:r.x+x*k,y:r.y+y*k};
      },[gx,gy]);
      await page.touchscreen.tap(at.x,at.y);
    };

    await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();
    await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();await page.locator('body.room-overview.personal-edit').waitFor();

    // 줄이기: the ground block under the stair cannot go yet; the panel offers 계단 옮기기.
    await page.locator('#overviewExpand').tap();await page.locator('#expandPanel').waitFor();
    await page.locator('#sizeModes [data-mode=shrink]').tap();
    await tapGround([2*62+31,62+16]);
    await page.locator('#shrinkDetail').filter({hasText:'계단이 이 칸에 있어요'}).waitFor();
    await shot('stair_0_shrink_blocked');
    await page.locator('#shrinkStairMove').tap();
    await page.locator('#stairPanel').waitFor();
    assert.equal(await page.locator('#stairCancel').innerText(),'닫기');
    assert.match(await page.locator('#stairNote').innerText(),/지금 계단 자리예요/);
    assert.ok(await page.locator('#stairSave').isDisabled());
    await shot('stair_1_panel');

    // Only places that fit are offered: none of them is where the sofa stands.
    const offered=await page.evaluate(()=>DotScene.loftOf('A').preview.stairs.choices);
    assert.ok(offered.every(c=>c.free)&&!offered.some(c=>c.x0<85&&c.x1>70&&c.y0<78&&c.y1>66),'소파 자리는 후보에서 빠짐');
    await shot('stair_2_choices');
    // ◀ ▶ step through the places; a tap on a free one (in front of the corner block) picks it.
    await page.locator('#stairNext').tap();await page.locator('#stairPrev').tap();
    await tapGround([25,77]);
    assert.match(await page.locator('#stairNote').innerText(),/이 자리로 옮길 수 있어요/);
    assert.equal(await page.locator('#stairCancel').innerText(),'취소');
    const picked=await stair();
    assert.ok(picked[2]==='front'&&picked[1]===62&&picked[0]>=12&&picked[0]<=28,'모서리 칸 앞 자리 '+picked);
    await shot('stair_3_free');
    await page.locator('#stairSave').evaluate(b=>{b.click();b.click()});
    // Back in 줄이기: the block that held the stair can go now.
    await page.locator('#stairPanel').waitFor({state:'hidden'});
    await page.locator('#expandPanel').waitFor();
    assert.deepEqual(await stair(),picked);
    assert.equal(await wallet(),coins,'계단 옮기기는 무료');
    assert.deepEqual(JSON.parse(db.prepare('SELECT stair FROM room_lofts WHERE owner=?').get(owner).stair),{x:picked[0],y:62,dir:'front'});
    await tapGround([2*62+31,62+16]);
    await page.locator('#shrinkDetail').filter({hasText:'1층 24평 → 22평'}).waitFor();
    assert.equal(await page.evaluate(()=>DotScene.loftObstacle('A',{k:'sofa',x:140,y:70,f:0})),'','원래 계단 자리에는 가구를 놓을 수 있음');
    await shot('stair_4_shrink_open');
    await page.locator('#expandCancel').tap();await page.locator('#expandCancel').tap();

    // 복층 넓히기 → 계단 옮기기 opens too, and 닫기 goes back to 복층 넓히기.
    await page.locator('#overviewLoft').filter({hasText:'복층 넓히기'}).tap();await page.locator('#loftGrowPanel').waitFor();
    await page.locator('#loftStairMove').tap();await page.locator('#stairPanel').waitFor();
    await page.locator('#stairCancel').tap();await page.locator('#loftGrowPanel').waitFor();
    await page.locator('#loftGrowCancel').tap();

    // Reload keeps the new place; the server refuses a stack under the loft and a move from a stair that is gone.
    await page.reload();await page.locator('body.personal-browse').waitFor();
    assert.deepEqual(await stair(),picked);
    const under=await post('loft-stair',{room:'A',stair:{x:20,y:0,dir:'front'},from:{x:picked[0],y:62,dir:'front'}});
    assert.equal(under.status,400);
    const stale=await post('loft-stair',{room:'A',stair:{x:84,y:62,dir:'front'},from:{x:140,y:62,dir:'front'}});
    assert.deepEqual([stale.status,stale.body.code],[409,'stair-changed']);
    const again=await post('loft-stair',{room:'A',stair:{x:picked[0],y:62,dir:'front'},from:{x:140,y:62,dir:'front'}});
    assert.equal(again.status,200,'같은 옮기기를 다시 보내도 그대로');
    assert.deepEqual(errors,[]);
    console.log('PASS 계단 이동: 줄이기에서 바로 열기·소파 자리 제외·◀▶·탭으로 고르기·무료·다시 줄이기 가능·복층 넓히기에서 열기·새로고침·서버 검사');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
