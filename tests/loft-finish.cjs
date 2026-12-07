const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const fridge='catalog:fridge:M876GBC472';

// 복층 꾸미기와 계단 이동 (드림룸 A, 모바일):
// 미드나잇 블루 적용(전체 세트, 부위별) → 배치 편집에서 계단을 눌러 왼쪽에서 오른쪽으로 이동 → 복층 위 냉장고를 누르면
// 고양이가 새 계단으로 올라감 → 복층 2평 확장(새 칸도 같은 마감) → 새로고침·친구 화면에서도 색과 계단 위치 유지.
// LOFT_SHOTS=<folder> 이면 화면을 저장한다.
const shots=process.env.LOFT_SHOTS;
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
  try{
    const H={'X-Miniroom':'1'};
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    page.setDefaultTimeout(10000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const shot=async name=>{if(shots)await page.screenshot({path:shots+'/'+name+'.png'})};
    await join(page,base,'loft-finish');
    const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
    const post=async(path,data)=>{const r=await page.request.post(base+'/api/members/'+path,{headers:H,data:{owner,...data}});return {status:r.status(),body:await r.json()}};
    // 40평 바닥, 뒷벽 6평 복층(계단은 왼쪽 칸 앞), 복층 오른쪽 칸에 냉장고.
    const floor=[];for(let x=0;x<5;x++)for(let y=0;y<4;y++)if(x>1||y>1)floor.push([x,y]);
    db.prepare('INSERT INTO room_cells VALUES(?,?,?)').run(owner,'A',JSON.stringify(floor));
    db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(owner,'A',JSON.stringify([[0,0],[1,0],[2,0]]),JSON.stringify({x:20,y:62,dir:'front'}));
    await post('save',{key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[fridge],dreamLayout:{},myLayout:{},savedRoutines:[]})});
    await post('save',{key:'dotroom',before:null,value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:[{id:1,k:fridge,x:150,y:4,f:0,e:0,lv:2}]}})});
    const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
    db.prepare("INSERT INTO rewards VALUES(?,'test','top',?,0,?)").run(owner,1000-await wallet(),Date.now());
    await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{const p=DotScene.paint;DotScene.paint=function(...a){if(a[5])window.fx=a[5];return p.apply(this,a)}}));
    const saved=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')));
    const stair=()=>page.evaluate(()=>{const s=DotScene.loftOf('A').stair;return [s.x,s.y,s.dir]});
    const screen=([gx,gy,gz=0])=>page.evaluate(([gx,gy,gz])=>{
      const [x,y]=DotScene.project('A',gx,gy,gz),c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width;return {x:r.x+x*k,y:r.y+y*k};
    },[gx,gy,gz]);
    const tap=async point=>{const at=await screen(point);await page.touchscreen.tap(at.x,at.y)};

    await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();
    await page.locator('#overview').tap();await page.locator('#loftViews').waitFor();await page.locator('#overviewEdit').tap();await page.locator('body.room-overview.personal-edit').waitFor();

    await page.locator('#overviewAdd').tap();
    await page.locator('#bagFilters [data-bag=furniture]').tap();
    assert.deepEqual(await page.locator('#furnitureScope button').allTextContents(),['가구','벽지','바닥']);
    await page.locator('#bookConfirm').tap();
    await page.locator('#overviewLoft').tap();
    const design=async(part)=>{
      await page.locator('#loftDesign').tap();
      await page.locator('#loftPart').selectOption(part);
    };
    await design('all');
    await page.locator('#finishPicker[open]').waitFor();
    for(const viewport of [{width:320,height:568},{width:390,height:844}]){
      await page.setViewportSize(viewport);
      for(const id of ['.close','#loftPart','#finishVariant','#finishReset','#finishApply']){
        const box=await page.locator('#finishPicker '+id).boundingBox();
        assert.ok(box&&box.width>=44&&box.height>=44&&box.x>=0&&box.y>=0&&box.x+box.width<=viewport.width&&box.y+box.height<=viewport.height,id+' '+JSON.stringify(box));
      }
    }
    await page.locator('#finishPicker .close').tap();
    await page.locator('#finishPicker').waitFor({state:'hidden'});
    await design('all');
    assert.deepEqual(await page.locator('#finishVariant option').allInnerTexts(),['원목','아이보리 테라조','미드나잇 블루','테라코타']);
    await page.locator('#finishVariant').selectOption('midnight');
    if(shots)await page.locator('#finishPicker').screenshot({path:shots+'/loft_0_picker.png'});
    await page.locator('#finishApply').tap();
    await page.locator('#finishPicker').waitFor({state:'hidden'});
    assert.deepEqual((await saved()).finishes.A.loft,{floor:'midnight',stair:'midnight',rail:'midnight'});
    await design('rail');
    await page.locator('#finishVariant').selectOption('terracotta');await page.locator('#finishApply').tap();
    assert.deepEqual((await saved()).finishes.A.loft,{floor:'midnight',stair:'midnight',rail:'terracotta'},'난간만 따로');
    await design('rail');
    assert.equal(await page.locator('#finishVariant').inputValue(),'terracotta');
    await page.locator('#loftPart').selectOption('all');
    await page.locator('#finishVariant').selectOption('midnight');await page.locator('#finishApply').tap();
    assert.deepEqual(await page.evaluate(()=>DotScene.loftFinish('A')),{floor:'midnight',stair:'midnight',rail:'midnight'});
    await page.locator('#loftGrowCancel').tap();
    await page.waitForTimeout(300);await shot('loft_1_midnight');

    // 2. 배치 편집: a tap on the stair opens 계단 이동; only places that fit show; move it from the left to the right.
    await tap([25,77,10]);
    await page.locator('#stairPanel').waitFor();
    assert.equal(await page.locator('#stairPanel strong').innerText().then(t=>t.split(' ')[0]+' '+t.split(' ')[1]),'계단 이동');
    const shown=await page.evaluate(()=>DotScene.loftOf('A').preview.stairs.choices);
    assert.ok(shown.length>3&&shown.every(c=>c.free),'후보는 놓을 수 있는 자리만');
    await tap([2*62+30,77]);
    const picked=await stair();
    assert.ok(picked[0]>=124&&picked[1]===62,'오른쪽 칸 앞 자리 '+picked);
    await shot('loft_2_stair_preview');
    await page.locator('#stairSave').tap();await page.locator('#stairPanel').waitFor({state:'hidden'});
    assert.deepEqual(JSON.parse(db.prepare('SELECT stair FROM room_lofts WHERE owner=?').get(owner).stair),{x:picked[0],y:62,dir:'front'});
    // The railing opening follows the stair: the old one is closed, the new one open.
    await page.locator('#overviewEdit').tap();await page.locator('body.room-overview:not(.personal-edit)').waitFor();await page.waitForTimeout(400);

    // 3. The cat climbs the new stair to the fridge on the loft.
    const fridgeAt=await page.evaluate(()=>{
      const o=window.fx&&JSON.parse(roomStorage.getItem('dotroom')).layouts.A.find(o=>o.id===1),c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width,b=DotScene.place('A','pink',o);
      return {x:r.x+(b.x+b.s.w/2)*k,y:r.y+(b.y+b.s.h*.4)*k};
    });
    await page.touchscreen.tap(fridgeAt.x,fridgeAt.y);
    const s=await page.evaluate(()=>DotScene.loftOf('A').stair),z=await page.evaluate(()=>DotScene.loftOf('A').z);
    const climb=[];let pictured=false;
    for(let i=0;i<60;i++){
      const c=await page.evaluate(()=>window.fx?.cat&&{gx:fx.cat.gx,gy:fx.cat.gy,gz:fx.cat.gz||0});
      if(c)climb.push(c);
      if(!pictured&&c&&c.gz>z*.3&&c.gz<z*.8){pictured=true;await shot('loft_3_climbing')}
      await page.waitForTimeout(40);
    }
    assert.ok(climb.some(c=>c.gz>0&&c.gz<z&&c.gx>=s.x0-1&&c.gx<=s.x1+1),'새 계단 위를 지나감');
    assert.ok(!climb.some(c=>c.gz>0&&c.gx<60),'옛 계단(왼쪽)으로는 가지 않음');
    await page.waitForFunction(z=>window.fx?.cat?.gz===z&&!window.fx.walking,z);
    await shot('loft_4_on_loft');

    // 4. 복층 2평 확장: the new block wears the same finish.
    if(!(await page.locator('body.room-overview').count()))await page.locator('#overview').tap();
    await page.locator('#overviewEdit').tap();await page.locator('body.personal-edit').waitFor();
    await page.locator('#overviewLoft').filter({hasText:'복층 넓히기'}).tap();await page.locator('#loftGrowPanel').waitFor();
    await tap([3*62+31,16,z]);
    await page.locator('#loftGrowBuy').filter({hasText:'150코인'}).waitFor();await page.locator('#loftGrowBuy').tap();
    await page.locator('#loftGrowSize').filter({hasText:'복층 8평'}).waitFor();
    await page.locator('#loftGrowCancel').tap();
    assert.deepEqual(await page.evaluate(()=>DotScene.loftFinish('A')),{floor:'midnight',stair:'midnight',rail:'midnight'});
    await page.waitForTimeout(300);await shot('loft_5_grown');

    // Reload and a friend's view keep the colours and the stair.
    await page.reload();
    // The shell applies personal-browse before the saved room and its finishes are restored.
    await page.waitForFunction(()=>window.fx&&DotScene.loftOf('A')?.list.length===4);
    assert.deepEqual(await page.evaluate(()=>DotScene.loftFinish('A')),{floor:'midnight',stair:'midnight',rail:'midnight'});
    assert.deepEqual(await stair(),picked);
    assert.equal(await page.evaluate(()=>DotScene.loftOf('A').list.length),4);
    const view=await (await page.request.get(base+'/api/members/room?'+new URLSearchParams({id:owner,space:'dream'}))).json();
    assert.deepEqual(view.finishes.loft,{floor:'midnight',stair:'midnight',rail:'midnight'});
    assert.deepEqual(view.loft.stair,{x:picked[0],y:62,dir:'front'});
    await page.locator('#overview').tap();await page.waitForTimeout(400);await shot('loft_6_reload');
    // A cabinet immediately beyond the last tread blocks the approach from the ground floor.
    const cabinet=await page.evaluate(()=>{
      const s=DotScene.loftOf('A').stair;
      const o={id:12,k:'art_02a',x:0,y:s.y1+1,e:0,f:0};
      o.x=Math.round((s.x0+s.x1-DotScene.dims(o).w)/2);
      return o;
    });
    db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,1)').run(owner,cabinet.k);
    const previous=await saved();
    previous.layouts.A.push(cabinet);
    await page.evaluate(async layout=>{
      roomStorage.setItem('dotroom',JSON.stringify(layout));await roomStorage.whenSynced();
    },previous);
    await page.reload();await page.locator('body.personal-browse').waitFor();
    await page.locator('#overview').tap();
    await require('./support/tap-room-item.cjs')(page,1,'dotroom');
    await page.waitForFunction(()=>window.fx?.walking);
    await page.waitForFunction(()=>window.fx?.cat&&!fx.walking);
    assert.equal(await page.evaluate(()=>fx.cat.gz||0),0,'a blocked stair entrance must keep the character downstairs');
    assert.deepEqual(errors,[]);
    console.log('PASS 복층 꾸미기·계단 이동: 미드나잇 블루(전체·부위별), 계단 탭으로 이동, 새 계단으로 오르기, 2평 확장 마감 유지, 새로고침·친구 화면');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
