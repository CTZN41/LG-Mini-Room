const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

// 방 크기 → 줄이기 (드림룸 A).
// ① 조명이 걸친 1층 칸: 1층 16평 → 14평, 조명은 보관함으로, 그 칸의 실제 결제액 150코인 환급(연속 탭에도 한 번).
// ② 복층 6평에서 원하는 끝 칸을 빼 4평: 계단이 올라오는 칸은 이유와 함께 막히고, 끝 칸 위 침대는 설정째 보관함으로.
// ③ 마지막 복층 2평: '복층과 계단을 함께 철거합니다' 확인 후 복층·계단 모두 제거.
// 새로고침 뒤 방 모양·보관함·코인 잔액, 그리고 서버 규칙(기본 8평, 복층 아래, 40% 안내, 결제 기록 없는 칸, 예전 8→12평 영수증).
// SHRINK_SHOTS=<folder> 이면 화면을 저장한다.
const shots=process.env.SHRINK_SHOTS;
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
  try{
    const H={'X-Miniroom':'1'};
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    page.setDefaultTimeout(9000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const shot=async name=>{if(shots)await page.screenshot({path:shots+'/'+name+'.png'})};
    await join(page,base,'shrinker');
    const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
    const api=async(path,data)=>{const r=await page.request.post(base+'/api/members/'+path,{headers:H,data:{owner,...data}});return {status:r.status(),body:await r.json()}};
    const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
    await api('save',{key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[]})});
    db.prepare("INSERT INTO rewards VALUES(?,'test','top',?,0,?)").run(owner,3000-await wallet(),Date.now());
    // Real purchases, so every block has a receipt: 1층 8 → 24평, then a 2평 loft with its stair grown to 6평.
    const t=n=>'shrink-test-ticket-'+n;
    let floor=[];
    for(const add of [[[2,0],[2,1]],[[0,2],[1,2]],[[3,0],[3,1]],[[2,2],[3,2]]]){
      const r=await api('room-expand',{room:'A',ticket:t(floor.length),add,from:floor});assert.equal(r.status,200,JSON.stringify(r.body));floor=r.body.floor.cells;
    }
    let r=await api('loft-build',{room:'A',ticket:t('loft'),cells:[[0,0]],stair:{x:20,y:62,dir:'front'}});assert.equal(r.status,200,JSON.stringify(r.body));
    r=await api('loft-expand',{room:'A',ticket:t('l1'),add:[[1,0]],from:[[0,0]]});assert.equal(r.status,200);
    r=await api('loft-expand',{room:'A',ticket:t('l2'),add:[[2,0]],from:[[0,0],[1,0]]});assert.equal(r.status,200);
    // This saved room predates retirement of the bedding SKU.
    db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,1)').run(owner,'bedding_star');
    const purchase=await api('trade',{kind:'buy',item:'art_05a',ticket:t('bed')});
    assert.equal(purchase.status,200,JSON.stringify(purchase.body));
    const spent=await wallet();assert.equal(spent,3000-8*150-3*150-180);
    const items=[{id:1,k:'floor_lamp',x:230,y:118,f:0,e:0},{id:2,k:'sofa',x:90,y:80,f:0,e:0},
      {id:3,k:'art_05a',x:128,y:4,f:1,turn:3,e:0,lv:2,bedding:'bedding_star',routineIds:['night']},{id:4,k:'desk',x:4,y:4,f:0,e:0,lv:2}];
    await api('save',{key:'dotroom',before:null,value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:items}})});

    await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{const p=DotScene.paint;DotScene.paint=function(...a){window.painted=a[3];return p.apply(this,a)}}));
    const layout=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')));
    const open=async(screen=page)=>{
      await screen.goto(base+'/editor?space=dream&app=thinq');await screen.locator('body.personal-browse').waitFor();
      await screen.locator('#overview').tap();await screen.locator('#overviewEdit').tap();await screen.locator('body.room-overview.personal-edit').waitFor();
      await screen.locator('#overviewExpand').filter({hasText:'방 크기'}).tap();await screen.locator('#expandPanel').waitFor();
      await screen.locator('#sizeModes [data-mode=shrink]').tap();
    };
    const tapCell=async(key,layer,screen=page)=>{
      const at=await screen.evaluate(([key,layer])=>{
        const {w,d}=DotScene.blockSize('A'),[cx,cy]=key.split(',').map(Number),z=layer==='loft'?DotScene.loftOf('A').z:0;
        const [x,y]=DotScene.project('A',(cx+.5)*w,(cy+.5)*d,z),c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width;
        return {x:r.x+x*k,y:r.y+y*k};
      },[key,layer]);
      await screen.touchscreen.tap(at.x,at.y);
    };
    const detail=()=>page.locator('#shrinkDetail').innerText();
    await open();
    assert.equal(await page.locator('#expandTitle').innerText(),'방 줄이기');
    assert.equal(await page.locator('#expandArea').innerText(),'1층 24평');

    const dimensions=await page.evaluate(()=>{
      const bg=DotScene.bg('A','pink'),canvas=document.querySelector('#scene');
      return {cell:DotScene.blockSize('A'),canvas:[canvas.width,canvas.height],floor:[bg.width,bg.height]};
    });
    assert.equal(dimensions.cell.w,62);
    assert.equal(dimensions.cell.d,62);
    assert.deepEqual(dimensions.canvas,dimensions.floor,'줄이기에서 캔버스와 정사각형 바닥의 실제 크기가 같음');
    await page.getByRole('button',{name:'줄일 수 있는 끝 칸 선택'}).tap();
    await page.locator('#shrinkDetail').filter({hasText:'돌려받을 코인: 150'}).waitFor();
    assert.equal(await wallet(),spent,'미리보기에는 환급하지 않음');
    await page.locator('#expandCancel').tap();
    // Blocks that cannot go yet say why: under the loft, and the stair's block.
    await tapCell('2,0','ground');
    assert.match(await detail(),/이 칸 위에 복층이 있어요/);assert.ok(await page.locator('#expandBuy').isDisabled());
    await tapCell('0,2','ground');
    assert.match(await detail(),/1층 24평 → 22평/,'계단 칸이 아닌 앞쪽 칸은 줄일 수 있음');
    await page.locator('#expandCancel').tap();

    // ① The lamp reaches over block (3,1): it goes to the inventory, and that block's own 150 comes back once.
    await tapCell('3,1','ground');
    await page.locator('#shrinkDetail').filter({hasText:'돌려받을 코인: 150'}).waitFor();
    assert.match(await detail(),/1층 24평 → 22평/);assert.match(await detail(),/보관함으로 이동할 가구: 스탠드 조명/);
    await shot('shrink_1_lamp_preview');
    await page.locator('#expandBuy').evaluate(b=>{b.click();b.click();b.click()});
    await page.locator('#expandArea').filter({hasText:'1층 22평'}).waitFor();
    assert.equal(await wallet(),spent+150,'환급은 한 번');
    assert.equal(db.prepare("SELECT count(*) n FROM shop_receipts WHERE owner=? AND kind='shrink'").get(owner).n,1);
    let saved=await layout();
    assert.deepEqual(saved.layouts.A.map(o=>o.id).sort(),[2,3,4]);assert.deepEqual(saved.stash.map(o=>o.k),['floor_lamp']);
    assert.equal(await page.evaluate(()=>DotScene.onFloor('A',3*62+30,62+16)),false,'뺀 칸에는 가구를 놓을 수 없음');
    await shot('shrink_1_lamp_done');

    // ② Loft 6평: the block the stair climbs onto cannot go first; the end block (2,0) can, and the bed on it
    //    goes to the inventory with its bedding and routines.
    await page.locator('#shrinkLayers [data-layer=loft]').tap();
    assert.equal(await page.locator('#expandArea').innerText(),'복층 6평');
    await tapCell('0,0','loft');
    assert.match(await detail(),/계단이 이 칸으로 올라와요/);
    await tapCell('2,0','loft');
    await page.locator('#shrinkDetail').filter({hasText:'돌려받을 코인: 150'}).waitFor();
    assert.match(await detail(),/복층 6평 → 4평/);assert.match(await detail(),/보관함으로 이동할 가구: 살대 원목 침대/);
    await shot('shrink_2_loft_preview');
    await page.locator('#expandBuy').tap();
    await page.locator('#expandArea').filter({hasText:'복층 4평'}).waitFor();
    assert.equal(await wallet(),spent+300);
    saved=await layout();
    assert.deepEqual(saved.stash.find(o=>o.k==='art_05a'),items[2],'침대는 이불·루틴 설정째 보관');
    assert.deepEqual(await page.evaluate(()=>DotScene.loftOf('A').list),[[0,0],[1,0]]);
    await shot('shrink_2_loft_done');

    // ③ Down to the last 2평, then the loft goes with its stair.
    await tapCell('1,0','loft');await page.locator('#shrinkDetail').filter({hasText:'돌려받을 코인: 150'}).waitFor();
    await page.locator('#expandBuy').tap();await page.locator('#expandArea').filter({hasText:'복층 2평'}).waitFor();
    await tapCell('0,0','loft');
    await page.locator('#shrinkDetail').filter({hasText:'복층과 계단을 함께 철거합니다'}).waitFor();
    assert.match(await detail(),/복층 2평 → 없음/);assert.match(await detail(),/보관함으로 이동할 가구: 책상/);
    assert.equal(await page.locator('#expandBuy').innerText(),'복층·계단 철거하고 줄이기');
    await page.locator('#shrinkDetail').filter({hasText:'돌려받을 코인: 150'}).waitFor();
    await shot('shrink_3_demolish_preview');
    await page.locator('#expandBuy').tap();
    await page.locator('#shrinkLayers').waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>DotScene.loftOf('A')),null,'복층과 계단 모두 제거');
    assert.equal(await wallet(),spent+600);
    await shot('shrink_3_demolish_done');

    // Reload: shape, inventory and coins.
    await page.reload();await page.locator('body.personal-browse').waitFor();
    assert.equal(await page.evaluate(()=>DotScene.loftOf('A')),null);
    assert.equal((await (await page.request.get(base+'/api/members/room?'+new URLSearchParams({id:owner,space:'dream'}))).json()).floor.cells.length,floor.length-1);
    saved=await layout();
    assert.deepEqual(saved.layouts.A.map(o=>o.id),[2]);assert.deepEqual(saved.stash.map(o=>o.k).sort(),['art_05a','desk','floor_lamp']);
    assert.ok(saved.ownedFurniture.includes('art_05a')&&saved.ownedFurniture.includes('desk')&&saved.ownedFurniture.includes('floor_lamp'),'보관함 가구 목록');
    assert.equal(await wallet(),spent+600);
    assert.equal(db.prepare('SELECT count(*) n FROM room_refunds WHERE owner=?').get(owner).n,4);
    assert.deepEqual(errors,[]);

    await page.goto(base+'/editor?space=dream&app=thinq&homeAction=overview');
    await page.locator('body.room-overview').waitFor();
    await page.locator('#overviewEdit').tap();await page.locator('#overviewAdd').tap();
    await page.locator('#bagFilters [data-bag=furniture]').tap();
    await page.locator('#bagItems [data-item=art_05a] .bag-unit').tap();
    await page.locator('#bagPlaceConfirm').tap();
    await page.waitForFunction(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A.some(o=>o.k==='art_05a'));
    saved=await layout();
    const restoredBed=saved.layouts.A.find(o=>o.k==='art_05a');
    assert.deepEqual([restoredBed.bedding,restoredBed.routineIds],['bedding_star',['night']]);
    assert.ok(!saved.stash.some(o=>o.k==='art_05a'));
    await page.keyboard.press('Control+z');
    await page.waitForFunction(()=>JSON.parse(roomStorage.getItem('dotroom')).stash?.some(o=>o.k==='art_05a'));
    const undone=await layout();
    assert.ok(!undone.layouts.A.some(o=>o.k==='art_05a'));
    assert.equal(undone.stash.find(o=>o.k==='art_05a').bedding,'bedding_star');
    assert.deepEqual(errors,[]);

    // Server rules on a second account: base 8평, the 40% guide, a block with no receipt, the old 8→12평 receipt.
    const ctx=await browser.newContext();const other=await ctx.newPage();
    await join(other,base,'shrink-rules');
    const id2=(await (await other.request.get(base+'/api/members/me')).json()).user.id;
    const quote=async data=>{const r=await other.request.post(base+'/api/members/room-shrink',{headers:H,data:{owner:id2,room:'A',quote:true,...data}});return {status:r.status(),body:await r.json()}};
    const cells=[];for(let x=0;x<5;x++)for(let y=0;y<4;y++)if(x>1||y>1)cells.push([x,y]);
    db.prepare('INSERT INTO room_cells VALUES(?,?,?)').run(id2,'A',JSON.stringify(cells));
    const loft16=[[0,0],[1,0],[2,0],[3,0],[4,0],[0,1],[0,2],[0,3]];
    db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(id2,'A',JSON.stringify(loft16),JSON.stringify({x:200,y:62,dir:'front'}));
    assert.equal((await quote({layer:'ground',cell:[1,1],from:cells,loftFrom:loft16})).body.code,'base');
    const limited=await quote({layer:'ground',cell:[4,3],from:cells,loftFrom:loft16});
    assert.equal(limited.status,409);assert.equal(limited.body.error,'복층을 14평까지 줄이면 1층을 줄일 수 있어요.');
    await other.goto(base+'/editor?space=dream&app=thinq&homeAction=overview');
    await other.locator('#overviewEdit').click();await other.locator('#overviewExpand').click();
    await other.locator('#sizeModes [data-mode=shrink]').click();
    const primary=other.locator('#expandBuy');
    assert.equal(await primary.innerText(),'복층 끝 칸 먼저 선택');
    await primary.click();
    await other.locator('#shrinkDetail [data-refund="0"]').waitFor();
    assert.equal(await other.locator('#expandArea').innerText(),'복층 16평');
    await other.locator('#sizeModes [data-mode=shrink]').click();
    assert.equal(await primary.innerText(),'2평 줄이기','같은 탭을 다시 눌러도 선택 유지');
    await primary.click();
    await other.locator('#expandArea').filter({hasText:'1층 40평'}).waitFor();
    assert.equal(await primary.innerText(),'줄일 수 있는 끝 칸 선택','복층 확인 후 1층으로 복귀');
    assert.equal(JSON.parse(db.prepare('SELECT cells FROM room_lofts WHERE owner=?').get(id2).cells).length,7);
    // A second session changes the floor after the panel opened.
    const smaller=cells.filter(([x,y])=>x!==4||y!==3);
    db.prepare('UPDATE room_cells SET cells=? WHERE owner=? AND room=?').run(JSON.stringify(smaller),id2,'A');
    await primary.click();
    await other.locator('#expandArea').filter({hasText:'1층 38평'}).waitFor();
    await primary.click();
    await other.locator('#shrinkDetail [data-refund="0"]').waitFor();
    assert.match(await other.locator('#shrinkDetail').innerText(),/1층 38평 → 36평/);
    db.prepare('DELETE FROM room_lofts WHERE owner=?').run(id2);
    const unknown=await quote({layer:'ground',cell:[4,2],from:smaller,loftFrom:[]});
    assert.deepEqual([unknown.status,unknown.body.refund,unknown.body.verified],[200,0,false],'결제 기록 없는 칸은 환급 없음');
    // The old 8→12평 purchase (item 'A', 300 for two blocks) is read back as 150 per block.
    db.prepare('DELETE FROM room_cells WHERE owner=?').run(id2);
    db.prepare('INSERT INTO room_expansions VALUES(?,?,?)').run(id2,'A',Date.now());
    db.prepare("INSERT INTO rewards VALUES(?,'expand','old-ticket-0000001',-300,0,?)").run(id2,Date.now());
    db.prepare("INSERT INTO shop_receipts(owner,ticket,kind,item,points) VALUES(?,'old-ticket-0000001','expand','A',-300)").run(id2);
    const old=await quote({layer:'ground',cell:[1,2],from:[[0,2],[1,2]],loftFrom:[]});
    assert.deepEqual([old.status,old.body.refund,old.body.verified],[200,150,true]);
    await ctx.close();
    // Two floor plans from the reported mobile cases, using isolated members and real purchase receipts.
    for(const scenario of [
      {width:390,height:844,floor:[[0,2],[1,2],[2,2],[2,1],[2,0]],loft:[[0,0],[1,0]],stair:{x:124,y:48,dir:'right'},count:'4/5개'},
      {width:320,height:568,floor:[[0,2],[1,2],[1,3],[0,3]],loft:[[0,0],[1,0],[1,1]],stair:{x:0,y:62,dir:'front'},count:'0/4개'}
    ]){
      const {width,height,floor,loft,stair,count}=scenario;
      const phone=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
      phone.setDefaultTimeout(10000);
      try{
        await join(phone,base,'shrink-'+width);
        const member=(await (await phone.request.get(base+'/api/members/me')).json()).user.id;
        db.prepare("INSERT INTO rewards VALUES(?,'test','mobile',3000,0,?)").run(member,Date.now());
        const expanded=await phone.request.post(base+'/api/members/room-expand',{headers:H,data:{owner:member,room:'A',ticket:t('screen-'+width),add:floor,from:[]}});
        assert.equal(expanded.status(),200,await expanded.text());
        db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(member,'A',JSON.stringify(loft),JSON.stringify(stair));
        const balance=async()=>(await (await phone.request.get(base+'/api/members/wallet')).json()).points;
        const before=await balance(),summary=phone.locator('#shrinkDetail'),action=phone.locator('#expandBuy');
        await open(phone);await summary.filter({hasText:count}).waitFor();
        if(count==='0/4개'){
          await summary.filter({hasText:'복층을 4평까지'}).waitFor();
          await action.tap();await summary.filter({hasText:'복층 6평 → 4평'}).waitFor();
          await phone.locator('#shrinkDetail [data-refund="0"]').waitFor();await action.tap();
          await phone.locator('#expandArea').filter({hasText:'1층 16평'}).waitFor();
        }else{
          await tapCell('2,0','ground',phone);await summary.filter({hasText:'계단이 이 칸에 있어요'}).waitFor();
          assert.ok(await action.isDisabled());
        }
        await tapCell('0,2','ground',phone);
        await summary.locator('[data-refund="150"]').waitFor();assert.equal(await balance(),before);
        await action.tap();
        const expected=(floor.length+3)*2+'평';
        await phone.locator('#expandArea').filter({hasText:'1층 '+expected}).waitFor();
        await phone.reload();await phone.locator('body.personal-browse').waitFor();
        const room=(await (await phone.request.get(base+'/api/members/room?id='+member+'&space=dream')).json());
        assert.deepEqual(room.floor.cells.map(String).sort(),floor.map(String).filter(k=>k!=='0,2').sort());
        assert.equal(room.loft.cells.length,2);assert.equal(await balance(),before+150);
        console.log('PASS '+width+'×'+height+' 끝 칸 '+count+' · 터치 저장 · 환급 · 새로고침');
      }finally{await phone.context().close()}
    }
    console.log('PASS 줄이기: 조명 걸친 1층 칸·복층 6→4평·마지막 복층과 계단 철거·한 번만 환급·보관함·새로고침·서버 규칙·예전 영수증');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
