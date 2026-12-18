const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const fridge='catalog:fridge:M876GBC472',second='catalog:fridge:B315DS11';

// Magnet snap: real touch drags in the dream room editor, then a reload restores the result.
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(8500);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await join(page,base,'magnet');
    const me=await (await page.request.get(base+'/api/members/me')).json(),owner=me.user.id;
    const save=(key,value)=>page.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},data:{owner,key,before:null,value:JSON.stringify(value)}});
    assert.ok((await save('lg-miniroom.state',{schemaVersion:1,revision:1,collection:[fridge,second],dreamLayout:{},myLayout:{},savedRoutines:[]})).ok());
    const db=new (require('node:sqlite').DatabaseSync)(file);
    try{
      for(const sku of ['art_04d','art_03a'])db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,2)').run(owner,sku);
    }finally{db.close()}
    const start=[
      {id:7,k:'art_04d',x:60,y:40,f:0,e:0},{id:8,k:'art_04d',x:96,y:41,f:0,e:0},
      {id:9,k:'art_03a',x:65,y:7,f:0,e:0},{id:10,k:'art_03a',x:99,y:9,f:0,e:0},
      {id:1,k:'desk',x:10,y:0,f:0,e:0},{id:2,k:'desk',x:45,y:0,f:0,e:0},
      {id:3,k:'sofa',x:10,y:40,f:0,e:0},{id:4,k:'nightstand',x:40,y:42,f:0,e:0},
      {id:5,k:fridge,x:2,y:18,f:0,e:0},{id:6,k:'dresser',x:45,y:18,f:0,e:0}
    ];
    assert.ok((await save('dotroom',{layoutVersion:1,room:'A',theme:'pink',woodRooms:[],layouts:{A:start}})).ok());
    await page.goto(base+'/editor?space=dream&app=thinq');
    await page.locator('body.personal-browse').waitFor();
    await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
    await page.locator('body.room-overview.personal-edit').waitFor();
    const items=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A);
    const at=async id=>{const o=(await items()).find(o=>o.id===id);return [o.x,o.y]};
    const touch=await page.context().newCDPSession(page);
    // Press a visible pixel of the item, then slide by whole floor cells.
    async function drag(id,path,during){
      const o=typeof id==='object'?id:(await items()).find(o=>o.id===id);
      const hit=await page.evaluate(o=>{
        const cvs=document.querySelector('#scene'),rect=cvs.getBoundingClientRect(),k=rect.width/cvs.width;
        const box=DotScene.place('A','pink',o);
        for(let y=box.y+box.s.h-4;y>box.y+2;y--)for(let x=box.x+2;x<box.x+box.s.w-2;x++){
          const px=rect.x+(x+.5)*k,py=rect.y+(y+.5)*k;
          // Stay a few pixels inside the outline so a border around the view cannot shift the press off the item.
          const inside=[[0,0],[-4,0],[4,0],[0,-4],[0,4]].every(([i,j])=>DotScene.hits('A','pink',[o],x+i,y+j)[0]?.id===o.id);
          if(inside&&document.elementFromPoint(px,py)?.id==='view')return {px,py,k};
        }
        throw Error('누를 수 없는 제품');
      },o);
      const point=([gx,gy])=>({x:hit.px+2*(gx-gy)*hit.k,y:hit.py+(gx+gy)*hit.k,id:1});
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point([0,0])]});
      let last=[0,0];
      for(const step of path){
        for(let i=1;i<=4;i++){
          const p=[last[0]+(step[0]-last[0])*i/4,last[1]+(step[1]-last[1])*i/4];
          await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(p)]});
        }
        last=step;
        if(during)await during(step);
      }
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await page.evaluate(()=>roomStorage.whenSynced?.());
    }
    const undo=()=>page.locator('#undo').tap();

    // A rug and a shop desk align both the adjoining edge and the almost matching ends.
    await drag(8,[[-7,0]]);
    assert.deepEqual(await at(8),[88,40],'러그의 양쪽 끝을 맞춤');
    await drag(10,[[-9,0]]);
    assert.deepEqual(await at(10),[89,7],'컴퓨터 책상의 양쪽 끝을 맞춤');
    // 1. Two desks: stopping 2 cells short, or pushing 3 cells into the first desk, both close the gap.
    await drag(2,[[-13,0]],()=>page.locator('#placementHint.snap').filter({hasText:/^책상\+노트북에 붙여요$/}).waitFor());
    assert.deepEqual(await at(2),[30,0],'책상 두 개가 빈틈없이 이어짐');
    await undo();assert.deepEqual(await at(2),[45,0]);
    await drag(2,[[-18,0]]);
    assert.deepEqual(await at(2),[30,0],'조금 넘어가도 접근한 쪽에 붙음');
    // 2. Nightstand at the sofa's side keeps its gap closed while sliding front and back.
    await drag(4,[[-14,0],[-14,4],[-14,-5]]);
    assert.deepEqual(await at(4),[25,37],'협탁은 소파 옆에 붙은 채 앞뒤로만 움직임');
    // 3. Dresser beside the refrigerator.
    await drag(6,[[-25,0]]);
    assert.deepEqual(await at(6),[17,18],'냉장고 옆에 서랍장이 붙음');
    // 4. A deliberate gap: far enough away stays free, and pulling back out of a snap lets go.
    await undo();
    await drag(6,[[-20,0]]);
    assert.deepEqual(await at(6),[25,18],'멀리 두면 스냅 없이 그 자리');
    await undo();
    await drag(6,[[-26,0],[-17,0]]);
    assert.deepEqual(await at(6),[28,18],'붙었다가 충분히 떨어뜨리면 간격을 두고 놓임');
    // A drag blocked by another item keeps the last free spot, never the far side.
    await drag(6,[[-30,0]]);
    assert.deepEqual(await at(6),[17,18],'반대편으로 넘어가지 않음');
    // A new product from the inventory snaps the same way before it is confirmed.
    const pick=async()=>{
      const view=await page.locator('#view').boundingBox();
      await page.touchscreen.tap(view.x+24,view.y+view.height*.22);
      await page.locator('#overviewAdd').tap();await page.locator('#bagItems [data-family="냉장고"]').tap();
      await page.locator('#bagItems [data-item="'+second+'"] .bag-unit').tap();await page.locator('#bagPlaceConfirm').waitFor();
    };
    await pick();await page.locator('#bagPlaceConfirm').tap();
    const draft=(await items()).find(o=>o.k===second);await undo();
    assert.equal((await items()).some(o=>o.k===second),false);
    await pick();
    await drag(draft,[[39-draft.x,18-draft.y]]);
    await page.locator('#bagPlaceConfirm').tap();await page.evaluate(()=>roomStorage.whenSynced?.());
    const placed=(await items()).find(o=>o.k===second);
    assert.deepEqual([placed.x,placed.y],[37,18],'새로 놓는 냉장고도 서랍장 옆에 붙음');
    // 5. Saved positions come back after a reload.
    const saved=await items();
    await page.reload();await page.locator('body.personal-browse').waitFor();
    assert.deepEqual(await items(),saved,'저장 후 같은 위치로 복원');
    // A fresh browser has no local copy, so it reads the positions the server saved.
    const other=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const login=await other.request.post(base+'/api/members/login',{headers:{'X-Miniroom':'1'},data:{username:'magnet',password:'123456'}});
    assert.ok(login.ok());
    const fresh=await other.newPage();await fresh.goto(base+'/editor?space=dream&app=thinq');
    await fresh.locator('body.personal-browse').waitFor();
    const where=list=>list.map(o=>[o.id,o.x,o.y]).sort((a,b)=>a[0]-b[0]);
    assert.deepEqual(where(await fresh.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A)),where(saved),'다른 기기에서도 같은 위치');
    await other.close();
    assert.deepEqual(errors,[]);
    console.log('PASS magnet snap: desks, sofa side table, fridge and dresser, deliberate gap, reload');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
