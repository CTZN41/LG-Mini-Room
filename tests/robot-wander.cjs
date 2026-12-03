const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
// One tap sends the robot cleaner wandering round the open floor; stopping (or leaving the cleaning routine)
// drives it back to the spot where it was placed, and the saved layout never changes.
const robot='catalog:robot:R560BL1';
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await join(page,base,'robot-wander');
    const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id,H={'X-Miniroom':'1'};
    const save=(key,value)=>page.request.post(base+'/api/members/save',{headers:H,data:{owner,key,before:null,value:JSON.stringify(value)}});
    await save('lg-miniroom.state',{schemaVersion:1,revision:1,collection:[robot],dreamLayout:{},myLayout:{},savedRoutines:[]});
    const home={id:1,k:robot,x:100,y:40,f:0,e:0};
    await save('dotroom',{layoutVersion:1,room:'A',theme:'pink',layouts:{A:[home,{id:2,k:'sofa',x:20,y:30,f:0,e:0},{id:3,k:'desk',x:60,y:2,f:0,e:0},{id:4,k:'coffee',x:70,y:40,f:0,e:0}]}});
    await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();await page.waitForTimeout(800);
    await page.evaluate(()=>{const p=DotScene.paint;DotScene.paint=function(...a){window.fx=a[5];return p(...a)}});
    const spot=await page.evaluate(o=>{
      const c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width,b=DotScene.place('A','pink',o);
      return {x:r.x+(b.x+b.s.w/2)*k,y:r.y+(b.y+b.s.h/2)*k};
    },home);
    await page.touchscreen.tap(spot.x,spot.y);
    const where=()=>page.evaluate(()=>{const m=window.fx?.movingUnits?.get(1);return m?[m.x,m.y,m.turn]:null});
    await page.waitForFunction(()=>window.fx?.reaction?.watchingCleaner&&window.fx.movingUnits.has(1));
    const looksAtCleaner=await page.evaluate(()=>{
      const f=window.fx,body=f.movingUnits.get(1),loc=DotScene.place('A','pink',body);
      return f.facingLeft===(loc.x+loc.s.w/2<f.cat.x);
    });
    assert.equal(looksAtCleaner,true,'고양이가 현재 움직이는 청소기 쪽을 바라봄');
    const seen=[];
    for(const t of [1500,2500,4000,5000]){await page.waitForTimeout(t);seen.push(await where())}
    assert.match(await page.locator('#robotCleaningText').innerText(),/청소 중 · 4:\d\d 남음/);
    assert.ok(new Set(seen.map(p=>JSON.stringify(p))).size>=3,'여러 곳을 돌아다님');
    await page.locator('#robotCleaningStop').tap();
    await page.locator('#robotCleaningText').filter({hasText:'충전대로 돌아가는 중'}).waitFor();
    await page.waitForFunction(()=>!window.fx?.movingUnits?.get(1),null,{timeout:60000});
    await page.locator('#robotCleaning').waitFor({state:'hidden'});
    const saved=await page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A.find(o=>o.id===1));
    assert.deepEqual([saved.x,saved.y],[100,40],'저장된 자리는 그대로');
    // 청소 시간 루틴도 같은 방식으로 돌아다니는지 (마이룸)
    const mine={id:1,k:robot,x:100,y:40,f:0,e:0,deviceId:'robot-a'};
    await save('lg-miniroom.dot.my.thinq',{layoutVersion:1,room:'A',theme:'pink',layouts:{A:[mine,{id:2,k:'sofa',x:20,y:30,f:0,e:0},{id:4,k:'coffee',x:70,y:40,f:0,e:0}]}});
    await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'thinq',devices:[{id:'robot-a',name:'robot-a',category:'로봇청소기',modelCode:'R560BL1'}]}}));
    await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{const p=DotScene.paint;DotScene.paint=function(...a){window.fx=a[5];return p(...a)}}));
    await page.goto(base+'/editor?space=my&app=thinq&inventoryConnect=cleaning-time');
    await page.getByLabel('로봇청소기 · 필수').selectOption('robot-a');
    await page.getByRole('button',{name:'미리보기',exact:true}).tap();
    await page.locator('#robotCleaningText').filter({hasText:'청소 중'}).waitFor();
    const routineSeen=[];
    for(const t of [2000,3000,3000]){await page.waitForTimeout(t);routineSeen.push(await where())}
    assert.ok(new Set(routineSeen.map(p=>JSON.stringify(p))).size>=2,'루틴에서도 돌아다님');
    await page.goBack();
    await page.locator('#robotCleaningText').filter({hasText:'충전대로'}).waitFor();
    await page.waitForFunction(()=>!window.fx?.movingUnits?.get(1),null,{timeout:60000});
    await page.locator('#robotCleaning').waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    console.log('PASS robot cleaner wanders on tap and in the cleaning routine, then drives home');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
