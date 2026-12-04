const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const fridge='catalog:fridge:M876GBC472';

// 복층 넓히기: 40평(2평 칸 4 x 5) 드림룸, 복층 12평 → 14평 → 16평(한도 40%), 18평은 차감 없이 거절.
// 예전 방식으로 지은 12평 복층이 그대로 남고, 다음부터는 복층과 한 변이 닿은 칸(벽 쪽·거실 쪽)에 한 칸씩 붙는지,
// 새 복층 바닥에 침대를 옮길 수 있는지, 1층 보기에서 복층 아래 가구를 고를 수 있는지.
withServer(async (base,file)=>{
  const shots=require('node:path').dirname(file)+require('node:path').sep;
  const browser=await chromium.launch({channel:'chrome'});
  let db;
  try{
    db=new DatabaseSync(file);
    const H={'X-Miniroom':'1'};
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    page.setDefaultTimeout(9000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await join(page,base,'loft-grow');
    const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
    const save=(key,value)=>page.request.post(base+'/api/members/save',{headers:H,data:{owner,key,before:null,value:JSON.stringify(value)}});
    const floor=[];for(let x=0;x<4;x++)for(let y=0;y<5;y++)if(x>1||y>1)floor.push([x,y]);
    db.prepare('INSERT INTO room_cells VALUES(?,?,?)').run(owner,'A',JSON.stringify(floor));
    // 복층 12평: 뒷벽 한 줄 + 왼쪽 벽 두 칸, 계단은 오른쪽 끝 칸 앞
    const loft12=[[0,0],[1,0],[2,0],[3,0],[0,1],[0,2]];
    db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(owner,'A',JSON.stringify(loft12),JSON.stringify({x:200,y:62,dir:'front'}));
    assert.ok((await save('lg-miniroom.state',{schemaVersion:1,revision:1,collection:[fridge],dreamLayout:{},myLayout:{},savedRoutines:[]})).ok());
    const start=[{id:1,k:'bed',x:2,y:2,f:0,e:0,lv:2},{id:2,k:'coffee',x:12,y:70,f:0,e:0},{id:3,k:fridge,x:72,y:78,f:0,e:0},{id:4,k:'sofa',x:120,y:100,f:0,e:0}];
    assert.ok((await save('dotroom',{layoutVersion:1,room:'A',theme:'pink',layouts:{A:start}})).ok());
    const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
    db.prepare("INSERT INTO rewards VALUES(?,'test','top',?,0,?)").run(owner,1000-await wallet(),Date.now());
    const items=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A);
    const loftCells=()=>page.evaluate(()=>DotScene.loftOf('A').list.map(c=>c.join(',')).sort());
    const choices=()=>page.evaluate(()=>(DotScene.loftOf('A').preview?.grow?.choices||[]).map(c=>c.join(',')));

    await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();
    await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
    await page.locator('body.room-overview.personal-edit').waitFor();
    const touch=await page.context().newCDPSession(page);
    // Press an item's visible pixel (among what is drawn now) and slide it by grid cells.
    async function drag(id,gx,gy){
      const hit=await page.evaluate(id=>{
        const all=JSON.parse(roomStorage.getItem('dotroom')).layouts.A,o=all.find(o=>o.id===id),view=DotScene.loftView('A');
        const shown=DotScene.withLoft('A',DotScene.sorted('A',all)).filter(e=>!e.loft&&(view==='all'||(view==='loft')===(e.lv===2)));
        const c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width,box=DotScene.place('A','pink',o);
        for(let y=box.y+4;y<box.y+box.s.h-4;y++)for(let x=box.x+4;x<box.x+box.s.w-4;x++)
          if([[0,0],[-3,0],[3,0],[0,-3],[0,3]].every(([i,j])=>DotScene.hits('A','pink',shown,x+i,y+j)[0]?.id===id)&&document.elementFromPoint(r.x+(x+.5)*k,r.y+(y+.5)*k)?.id==='view')
            return {x:r.x+(x+.5)*k,y:r.y+(y+.5)*k,k};
        throw Error('누를 수 없는 제품 '+id);
      },id);
      const at=t=>({x:hit.x+2*(gx-gy)*hit.k*t,y:hit.y+(gx+gy)*hit.k*t,id:1});
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[at(0)]});
      for(let i=1;i<=8;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[at(i/8)]});
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await page.evaluate(()=>roomStorage.whenSynced?.());
    }

    // 1층 보기: 복층이 걷히고 그 아래 티테이블을 옮길 수 있다.
    await page.locator('#loftViews').waitFor();
    await page.locator('#loftViews [data-view=ground]').tap();
    assert.equal(await page.evaluate(()=>DotScene.loftView('A')),'ground');
    await page.screenshot({path:shots+'loft_ground_view.png'});
    await drag(2,6,0);
    const table=(await items()).find(o=>o.id===2);
    assert.deepEqual([table.x,table.y,table.lv],[18,70,undefined],'복층 아래 티테이블을 1층 보기에서 옮김');
    await page.locator('#loftViews [data-view=all]').tap();

    // 복층 넓히기: 12평 → 14평 → 16평
    await page.locator('#overviewLoft').filter({hasText:'복층 넓히기'}).tap();await page.locator('#loftGrowPanel').waitFor();
    await page.locator('#loftGrowSize').filter({hasText:'복층 12평 / 최대 16평'}).waitFor();
    await page.locator('#loftGrowWallet').filter({hasText:'보유 코인 1000'}).waitFor();
    assert.deepEqual(await choices(),['2,1','1,2','0,3'],'벽을 따라 이어지는 칸과 거실 쪽으로 꺾는 칸 (계단 칸 제외)');
    const tapChoice=async key=>{
      const at=await page.evaluate(key=>{
        const L=DotScene.loftOf('A'),{w,d}=DotScene.blockSize('A'),[cx,cy]=key.split(',').map(Number);
        const [x,y]=DotScene.project('A',(cx+.5)*w,(cy+.5)*d,L.z),c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width;
        return {x:r.x+x*k,y:r.y+y*k};
      },key);
      await page.touchscreen.tap(at.x,at.y);
    };
    assert.match(await page.locator('#loftGrowNote').innerText(),/1층에서 물건을 옮긴 뒤/);
    await tapChoice('1,1');assert.ok(await page.locator('#loftGrowBuy').isDisabled());
    const stale=await page.request.post(base+'/api/members/loft-expand',{headers:H,data:{owner,room:'A',ticket:'saved-layout-change-123',from:loft12,add:[[0,3]],layoutKey:'dotroom',before:'outdated'}});
    assert.equal((await stale.json()).code,'layout-changed');assert.equal(await wallet(),1000);
    await tapChoice('0,3');
    await page.locator('#loftGrowBuy').filter({hasText:'2평 확장 · 150코인'}).waitFor();
    await page.screenshot({path:shots+'loft_grow_preview.png'});
    await page.locator('#loftGrowBuy').evaluate(b=>{b.click();b.click();b.click()});
    await page.locator('#loftGrowSize').filter({hasText:'복층 14평 / 최대 16평'}).waitFor();
    assert.equal(await wallet(),850,'14평: 150코인 한 번');
    assert.deepEqual(await loftCells(),['0,0','0,1','0,2','0,3','1,0','2,0','3,0']);
    assert.deepEqual(await choices(),['2,1','1,2','1,3','0,4'],'다음 +는 바뀐 외곽 기준으로');
    await tapChoice('0,4');await page.locator('#loftGrowBuy').filter({hasText:'2평 확장 · 150코인'}).waitFor();await page.locator('#loftGrowBuy').tap();
    await page.locator('#loftGrowSize').filter({hasText:'복층 16평 / 최대 16평'}).waitFor();
    assert.equal(await wallet(),700,'16평: 150코인 한 번');
    assert.match(await page.locator('#loftGrowNote').innerText(),/1층이 46평 이상/);
    assert.deepEqual(await choices(),[],'한도에 닿으면 더 고를 수 없음');
    // 18평 시도: 서버도 차감 없이 거절
    const over=await page.request.post(base+'/api/members/loft-expand',{headers:H,data:{owner,room:'A',ticket:'ffffffffffffffff-over',add:[[1,1]],from:(await loftCells()).map(k=>k.split(',').map(Number))}});
    assert.equal(over.status(),409);assert.equal((await over.json()).code,'loft-limit');assert.equal(await wallet(),700,'18평은 차감 없음');
    await page.locator('#loftGrowCancel').tap();await page.locator('#loftGrowPanel').waitFor({state:'hidden'});
    // 사용자가 둔 침대·가전·계단 위치는 그대로
    assert.deepEqual((await items()).map(o=>[o.id,o.x,o.y]),[[1,2,2],[2,18,70],[3,72,78],[4,120,100]]);
    assert.deepEqual(await page.evaluate(()=>{const s=DotScene.loftOf('A').stair;return [s.x,s.y,s.dir]}),[200,62,'front']);

    // 복층 보기: 침대를 새 복층 바닥(왼쪽 벽 끝 두 칸)으로 옮긴다.
    await page.locator('#loftViews [data-view=loft]').tap();
    await drag(1,0,195);
    const bed=(await items()).find(o=>o.id===1);
    assert.equal(bed.lv,2);assert.ok(bed.y>=186&&bed.y+41<=310,'새 복층 바닥에 침대: y='+bed.y);
    await page.locator('#loftViews [data-view=all]').tap();
    await page.locator('#overviewEdit').tap();await page.locator('body.room-overview:not(.personal-edit)').waitFor().catch(()=>{});
    await page.screenshot({path:shots+'loft_16_overview.png'});

    // 새로고침과 친구 화면
    await page.reload();await page.locator('body.personal-browse').waitFor();
    assert.equal((await loftCells()).length,8);
    assert.deepEqual((await items()).find(o=>o.id===1),bed);
    const view=await (await page.request.get(base+'/api/members/room?'+new URLSearchParams({id:owner,space:'dream',layout:'A'}))).json();
    assert.equal(view.loft.cells.length,8);assert.equal(view.items.find(o=>o.k==='bed').lv,2);
    const guest=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await join(guest,base,'loft-guest');
    await guest.goto(base+'/editor?space=dream&app=thinq&homeAction=overview&visit='+owner);
    await guest.locator('body.room-overview.visit-room').waitFor();
    assert.equal(await guest.evaluate(()=>DotScene.loftOf('A')?.list.length),8);
    await guest.close();
    assert.deepEqual(errors,[]);
    console.log('PASS 복층 넓히기: 1층 보기 이동·12→14→16평·한도·18평 거절·침대 새 바닥·위치 유지·새로고침·친구 화면');
  }finally{db?.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
