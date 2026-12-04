const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

// 같은 4평 복층(뒷벽 두 칸)에서 다른 +를 골라 6평 일자(벽을 따라 옆으로)와 6평 ㄱ자(거실 쪽으로 꺾어서)를 만든다.
// 붙은 칸 사이에는 난간이 없고, 새 칸에 가구를 옮겨 놓은 뒤 새로고침해도 방 모양과 가구 위치가 남는다.
// LOFT_SHOTS=<folder> 이면 화면을 저장한다.
const shots=process.env.LOFT_SHOTS;
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
  try{
    const H={'X-Miniroom':'1'};
    async function grow(name,pick,want,move){
      const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
      page.setDefaultTimeout(9000);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await join(page,base,name);
      const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
      const save=(key,value)=>page.request.post(base+'/api/members/save',{headers:H,data:{owner,key,before:null,value:JSON.stringify(value)}});
      // 40평 바닥(2평 칸 5 x 4)에 4평 복층, 계단은 오른쪽 칸 앞으로 내려온다.
      const floor=[];for(let x=0;x<5;x++)for(let y=0;y<4;y++)if(x>1||y>1)floor.push([x,y]);
      db.prepare('INSERT INTO room_cells VALUES(?,?,?)').run(owner,'A',JSON.stringify(floor));
      db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(owner,'A',JSON.stringify([[0,0],[1,0]]),JSON.stringify({x:70,y:62,dir:'front'}));
      await save('lg-miniroom.state',{schemaVersion:1,revision:1,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[]});
      await save('dotroom',{layoutVersion:1,room:'A',theme:'pink',layouts:{A:[{id:1,k:'desk',x:20,y:4,f:0,e:0,lv:2},{id:2,k:'sofa',x:140,y:100,f:0,e:0}]}});
      const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
      db.prepare("INSERT INTO rewards VALUES(?,'test','top',?,0,?)").run(owner,500-await wallet(),Date.now());
      const items=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A);
      const loftCells=()=>page.evaluate(()=>DotScene.loftOf('A').list.map(c=>c.join(',')).sort());
      const choices=()=>page.evaluate(()=>(DotScene.loftOf('A').preview?.grow?.choices||[]).map(c=>c.join(',')));

      await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();
      await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
      await page.locator('body.room-overview.personal-edit').waitFor();
      await page.locator('#overviewLoft').filter({hasText:'복층 넓히기'}).tap();await page.locator('#loftGrowPanel').waitFor();
      await page.locator('#loftGrowSize').filter({hasText:'복층 4평 / 최대 16평'}).waitFor();
      await page.locator('#loftGrowWallet').filter({hasText:'보유 코인 500'}).waitFor();
      // Along the back wall (2,0) and turning toward the room under the left block (0,1); the stair block (1,1) is out.
      assert.deepEqual(await choices(),['2,0','0,1']);
      const at=await page.evaluate(key=>{
        const L=DotScene.loftOf('A'),{w,d}=DotScene.blockSize('A'),[cx,cy]=key.split(',').map(Number);
        const [x,y]=DotScene.project('A',(cx+.5)*w,(cy+.5)*d,L.z),c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width;
        return {x:r.x+x*k,y:r.y+y*k};
      },pick);
      await page.touchscreen.tap(at.x,at.y);
      await page.locator('#loftGrowBuy').filter({hasText:'2평 확장 · 150코인'}).waitFor();
      if(shots)await page.screenshot({path:shots+'/'+name+'_1_pick.png'});
      await page.locator('#loftGrowBuy').evaluate(b=>{b.click();b.click();b.click()});
      await page.locator('#loftGrowSize').filter({hasText:'복층 6평 / 최대 16평'}).waitFor();
      assert.equal(await wallet(),350,'연속 탭에도 150코인 한 번');
      assert.deepEqual(await loftCells(),want);
      assert.equal(db.prepare("SELECT count(*) n FROM shop_receipts WHERE owner=? AND kind='loft'").get(owner).n,1);
      // The next + set comes from the new outline.
      const next=await choices();assert.ok(!next.includes(pick)&&next.length>0,'바뀐 외곽 기준 다음 + '+next);
      await page.locator('#loftGrowCancel').tap();await page.locator('#loftGrowPanel').waitFor({state:'hidden'});

      // Move the desk onto the new block in the loft view.
      await page.locator('#loftViews [data-view=loft]').tap();
      const touch=await page.context().newCDPSession(page);
      const hit=await page.evaluate(()=>{
        const all=JSON.parse(roomStorage.getItem('dotroom')).layouts.A,o=all.find(o=>o.id===1);
        const shown=DotScene.withLoft('A',DotScene.sorted('A',all)).filter(e=>!e.loft&&e.lv===2);
        const c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width,box=DotScene.place('A','pink',o);
        for(let y=box.y+3;y<box.y+box.s.h-3;y++)for(let x=box.x+3;x<box.x+box.s.w-3;x++)
          if(DotScene.hits('A','pink',shown,x,y)[0]?.id===1&&document.elementFromPoint(r.x+(x+.5)*k,r.y+(y+.5)*k)?.id==='view')return {x:r.x+(x+.5)*k,y:r.y+(y+.5)*k,k};
        throw Error('책상을 누를 수 없음');
      });
      const [gx,gy]=move,step=t=>({x:hit.x+2*(gx-gy)*hit.k*t,y:hit.y+(gx+gy)*hit.k*t,id:1});
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[step(0)]});
      for(let i=1;i<=10;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[step(i/10)]});
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await page.evaluate(()=>roomStorage.whenSynced?.());
      const desk=(await items()).find(o=>o.id===1);
      const [nx,ny]=pick.split(',').map(Number);
      assert.equal(desk.lv,2);
      assert.ok(desk.x>=nx*62&&desk.y>=ny*62&&desk.x<(nx+1)*62&&desk.y<(ny+1)*62,'새 칸 위 책상 '+JSON.stringify(desk));
      await page.locator('#loftViews [data-view=all]').tap();
      await page.locator('#overviewEdit').tap();
      if(shots)await page.screenshot({path:shots+'/'+name+'_2_built.png'});

      // Reload: the shape and the desk stay.
      await page.reload();await page.locator('body.personal-browse').waitFor();
      assert.deepEqual(await loftCells(),want);
      assert.deepEqual((await items()).find(o=>o.id===1),desk);
      assert.deepEqual(await page.evaluate(()=>{const s=DotScene.loftOf('A').stair;return [s.x,s.y,s.dir]}),[70,62,'front'],'계단은 그대로');
      if(shots){
        await page.locator('#overview').tap();await page.waitForTimeout(400);
        await page.screenshot({path:shots+'/'+name+'_3_reload.png'});
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
    await grow('loft-straight','2,0',['0,0','1,0','2,0'],[112,0]);
    await grow('loft-corner','0,1',['0,0','0,1','1,0'],[0,64]);
    console.log('PASS 복층 4평 → 6평 일자와 6평 ㄱ자, 한 번 차감, 다음 + 다시 계산, 새 칸 가구, 새로고침 유지');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
