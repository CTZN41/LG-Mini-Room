// Wall light, smart switch linking and wall-to-wall dragging.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const headers={'X-Miniroom':'1'};
const sw2='catalog:switch:TMCS2W4W',sw3='catalog:switch:TMCS3W4W';

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const join=await (await context.request.post(base+'/api/members/join',{headers,data:{name:'조',nickname:'조명',username:'wlsw',password:'012345'}})).json();
    const owner=join.id;
    const state={schemaVersion:1,revision:1,collection:[],collectedAt:{},savedRoutines:[],dreamLayout:{},myLayout:{}};
    // The dream room starts with just a sofa; lights are placed through the inventory.
    const layout={layoutVersion:1,room:'A',theme:'pink',layouts:{A:[{id:1,k:'sofa',x:46,y:26,f:1,e:0,turn:1}]}};
    for(const [key,value] of [['lg-miniroom.state',state],['dotroom',layout]])
      assert.equal((await context.request.post(base+'/api/members/save',{headers,data:{owner,key,before:null,value:JSON.stringify(value)}})).status(),200);

    const page=await context.newPage();page.setDefaultTimeout(15000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      const paint=DotScene.paint;window.lit=[];window.links=[];
      DotScene.paint=function(...args){
        const fx=args[5];
        if(fx){window.lit=[...(fx.litLamps||[])];window.links=fx.switchLinks||null}
        return paint(...args);
      };
    }));
    const saved=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A);
    const find=async k=>(await saved()).filter(o=>o.k===k);
    const point=id=>page.evaluate(id=>{
      const s=JSON.parse(roomStorage.getItem('dotroom')),items=s.layouts.A,it=items.find(o=>o.id===id),order=DotScene.sorted('A',items);
      const {x,y,s:sp}=DotScene.place('A',s.theme,it),cv=document.querySelector('#scene'),bd=cv.getBoundingClientRect();
      let best=null,sc=1e9;
      for(let dy=0;dy<sp.h;dy++)for(let dx=0;dx<sp.w;dx++){
        const d=(dx-sp.w/2)**2+(dy-sp.h/2)**2;
        if(d>=sc||DotScene.hits('A',s.theme,order,x+dx,y+dy)[0]?.id!==id)continue;
        sc=d;best=[bd.left+(x+dx+.5)*bd.width/cv.width,bd.top+(y+dy+.5)*bd.height/cv.height];
      }
      return best;
    },id);
    const tap=async id=>{const p=await point(id);assert.ok(p,'item '+id+' can be tapped');await page.touchscreen.tap(p[0],p[1]);await page.waitForTimeout(450)};
    const panel=()=>page.evaluate(()=>[document.querySelector('#lifeTitle').textContent,document.querySelector('#lifeDetail').textContent]);
    const lit=async()=>(await page.evaluate(()=>window.lit)).sort((a,b)=>a-b);

    // ---- the wall light is offered in the inventory, with five starter copies ----
    await page.goto(base+'/editor?space=dream&app=thinq&homeAction=overview');
    await page.locator('body.room-overview').waitFor();await page.waitForTimeout(1200);
    await page.locator('#overviewEdit').tap();
    async function placeFromInventory(selectors){
      await page.locator('#overviewAdd').tap();
      for(const s of selectors)await page.locator(s).tap();
    }
    // Both lights are basic pieces in the dream room: five starter copies each.
    async function placeLight(k='wall_light',name=/벽 조명/){
      await deselect();
      await page.locator('#overviewAdd').tap();
      await page.locator('#bagFilters [data-bag=furniture]').tap();
      const row=page.locator('#bagItems li[data-item="'+k+'"]');
      await row.waitFor();
      assert.match(await row.innerText(),name);assert.match(await row.innerText(),/×5/);
      await row.locator('button.bag-unit').tap();
      await page.locator('#bagPlaceConfirm').tap();
      await page.locator('#bagPlacement').waitFor({state:'hidden'});
    }
    await placeLight();
    let lights=await find('wall_light');
    assert.equal(lights.length,1);assert.equal(lights[0].y,0,'a new wall light hangs on the back wall');assert.equal(lights[0].f,0);

    // ---- drag it across the corner: it lands on the other wall, and back; no 벽 전환 button ----
    const dragWall=async(id,sign)=>{
      const from=await point(id);assert.ok(from);
      await page.mouse.move(from[0],from[1]);await page.mouse.down();
      for(let step=1;step<=60;step++){await page.mouse.move(from[0]+sign*step*6,from[1]+(sign>0?step*3:-step*3)*0,{steps:1})}
      await page.mouse.up();await page.waitForTimeout(500);
    };
    await tap(lights[0].id);   // select (edit mode)
    assert.equal(await page.locator('#flip').isVisible(),false,'wall pieces have no 벽 전환 button');
    await dragWall(lights[0].id,-1);
    lights=await find('wall_light');
    assert.equal(lights[0].f,1,'dragged past the corner: now on the left wall');assert.equal(lights[0].x,0);
    await dragWall(lights[0].id,1);
    lights=await find('wall_light');
    assert.equal(lights[0].f,0,'and back on the back wall');assert.equal(lights[0].y,0);

    // A fresh edit session has nothing selected.
    await page.goto(base+'/editor?space=dream&app=thinq&homeAction=overview');
    await page.locator('body.room-overview').waitFor();await page.waitForTimeout(1200);
    await page.locator('#overviewEdit').tap();

    // ---- a 2-button switch needs two lights ----
    // Tapping bare floor drops the selection, which brings the inventory button back.
    async function deselect(){
      if(await page.locator('#overviewAdd').isVisible())return;
      const bare=await page.evaluate(()=>{const bd=document.querySelector('#scene').getBoundingClientRect();return [bd.left+bd.width*.5,bd.top+bd.height*.78]});
      await page.touchscreen.tap(bare[0],bare[1]);
      await page.locator('#overviewAdd').waitFor({timeout:4000});
    }
    async function openSwitchPlacement(model){
      await deselect();
         // deselect: the inventory button is back
      await page.locator('#overviewAdd').tap();
      await page.locator('#bagFilters [data-bag=appliance]').tap();
      await page.locator('#applianceScope [data-scope=dream]').tap();
      await page.locator('#bagItems .bag-group[data-family="조명 스위치"]').tap();
      await page.locator('#bagItems li[data-item="'+model+'"] button.bag-unit').tap();
    }
    await openSwitchPlacement(sw2);
    await page.locator('#notice').getByText(/2구 스위치는 조명이 2개 있어야/).waitFor();
    assert.equal((await find('catalog:switch:TMCS2W4W')).length,0,'not placed with only one light');
    assert.equal(await page.locator('#bagPlacement').isVisible(),false);
    await page.locator('#bookConfirm').tap().catch(()=>{});
    // The stand lamp counts as a light too, and is offered in the dream room as well.
    await placeLight('floor_lamp',/스탠드 조명/);
    assert.equal((await find('floor_lamp')).length,1);
    lights=[...(await find('wall_light')),...(await find('floor_lamp'))];assert.equal(lights.length,2);
    await openSwitchPlacement(sw2);
    await page.locator('#bagPlacement').waitFor();
    await page.locator('#bagPlaceConfirm').tap();
    await page.locator('#bagPlacement').waitFor({state:'hidden'});
    const switches=await find(sw2);
    assert.equal(switches.length,1);
    // Wall pieces keep their own wall; the new switch is on the back wall.
    assert.equal(switches[0].y,0);

    // ---- linking starts at once; dashed lines exist only in this mode ----
    await page.locator('#notice').getByText(/편집을 마치고 나가면 연결할 조명을 고르게 돼요/).waitFor();
    await page.locator('#overviewEdit').tap(); // 배치 완료, then link in the same full view
    await page.waitForFunction(()=>document.querySelector('#lifeTitle').textContent.includes('조명 연결'));
    assert.match((await panel())[0],/조명 연결 · 2구 스위치/);
    assert.ok((await page.evaluate(()=>window.links)),'the link lines are drawn while linking');
    await tap(lights[0].id);
    assert.match((await panel())[1],/\(1\/2\)/);
    assert.deepEqual(await page.evaluate(()=>window.links.to),[lights[0].id]);
    await tap(lights[1].id);
    await page.waitForFunction(()=>window.links===null);
    const linked=(await find(sw2))[0];
    assert.deepEqual(linked.links,[lights[0].id,lights[1].id],'linked in the order they were picked');
    assert.equal(await page.evaluate(()=>window.links),null,'no dashed lines once linked');

    // ---- pressing: 1 -> 1+2 -> 2 -> off -> 1 ... ----
    const expected=[[lights[0].id],[lights[0].id,lights[1].id],[lights[1].id],[],[lights[0].id]].map(a=>a.sort((x,y)=>x-y));
    for(const want of expected){await tap(linked.id);assert.deepEqual(await lit(),want)}
    assert.match((await panel())[1],/1번 켜짐 · 2번 꺼짐/);
    await page.locator('#overview').tap();
    await tap(linked.id);
    await page.locator('#lifeActions').getByRole('button',{name:'조명 다시 연결'}).waitFor();

    // ---- a removed light breaks the link: the switch must be linked again ----
    await page.goto(base+'/editor?space=dream&app=thinq&homeAction=overview');
    await page.locator('body.room-overview').waitFor();await page.waitForTimeout(1200);
    await page.locator('#overviewEdit').tap();
    await tap(lights[1].id);
    await page.locator('#remove').tap();
    await page.waitForFunction(id=>!JSON.parse(roomStorage.getItem('dotroom')).layouts.A.some(o=>o.id===id),lights[1].id);
    assert.equal((await find(sw2))[0].links,undefined,'the removed light took the link with it');
    await page.goto(base+'/editor?space=dream&app=thinq&homeAction=overview');
    await page.locator('body.room-overview').waitFor();await page.waitForTimeout(1200);
    await tap(linked.id);
    assert.match((await panel())[1],/연결할 조명이 모자라요|연결된 조명이 없어요/);

    // ---- a 3-button switch: 1, 1+2, 1+2+3, 2+3, 3, off ----
    const trio={layoutVersion:1,room:'A',theme:'pink',layouts:{A:[
      {id:2,k:'wall_light',x:8,y:0,f:0,e:0},{id:3,k:'wall_light',x:30,y:0,f:0,e:0},{id:4,k:'wall_light',x:0,y:20,f:1,e:0},
      {id:5,k:sw3,x:50,y:0,f:0,e:0},{id:6,k:sw2,x:0,y:44,f:1,e:0}]}};
    const current=await page.evaluate(()=>roomStorage.getItem('dotroom'));
    assert.equal((await context.request.post(base+'/api/members/save',{headers,data:{owner,key:'dotroom',before:current,value:JSON.stringify(trio)}})).status(),200);
    await page.goto(base+'/editor?space=dream&app=thinq&homeAction=overview');
    await page.locator('body.room-overview').waitFor();await page.waitForTimeout(1200);
    await tap(5);
    assert.match((await panel())[0],/조명 연결 · 3구 스위치/);
    await tap(4);await tap(2);
    assert.deepEqual(await page.evaluate(()=>window.links.to),[4,2]);
    await page.screenshot({path:process.env.WALL_LIGHT_SHOT||require('node:os').tmpdir()+'/wall-light-link.png'});
    await tap(3);
    await page.waitForFunction(()=>window.links===null);
    assert.deepEqual((await find(sw3))[0].links,[4,2,3],'the picking order is the switching order');
    const trioOrder=[[4],[4,2],[4,2,3],[2,3],[3],[]].map(a=>a.sort((x,y)=>x-y));
    for(const want of [...trioOrder,[4]]){await tap(5);assert.deepEqual(await lit(),want)}
    // Each light belongs to one switch: the 2-button switch finds no free lights.
    await tap(6);
    await page.locator('#notice').getByText(/연결할 조명이 모자라요/).waitFor();
    assert.deepEqual(errors,[]);
    await context.close();
    console.log('PASS wall light, drag across the corner, switch placement rule, linking, press order, broken link');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
