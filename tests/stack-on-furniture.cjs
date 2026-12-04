const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const tv='catalog:tv:55LX1QKNA';

// 가구 위에 물건 올리기: 상점의 새 가구(TV장·책상·식탁·서랍장)는 윗면에, 소파·의자·침대는 앉는 면에 소품·모니터·TV가 올라간다.
// 배치 편집에서 화분을 끌어 식탁 위에 올리고, 새로고침 뒤에도 높이가 남는다. 러그·조명 위에는 올라가지 않는다.
// STACK_SHOTS=<folder> 이면 화면을 저장한다.
const shots=process.env.STACK_SHOTS;
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
  try{
    const H={'X-Miniroom':'1'};
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    page.setDefaultTimeout(10000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await join(page,base,'stacker');
    const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
    const post=(path,data)=>page.request.post(base+'/api/members/'+path,{headers:H,data:{owner,...data}});
    const furniture=['art_02a','art_03a','art_07a','art_01a','art_05a','art_03d','art_04a','decor_dresser'];
    for(const sku of [...furniture,'decor_plant'])db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,3)').run(owner,sku);
    await post('save',{key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[tv],dreamLayout:{},myLayout:{},savedRoutines:[]})});
    // Each piece of furniture with something waiting on the floor next to it.
    const items=[
      {id:1,k:'art_02a',x:8,y:2,f:0,e:0},{id:2,k:tv,x:6,y:16,f:0,e:0},
      {id:3,k:'art_03a',x:56,y:2,f:0,e:0},{id:4,k:'decor_plant',x:60,y:24,f:0,e:0},
      {id:5,k:'art_01a',x:96,y:2,f:0,e:0},{id:6,k:'decor_plant',x:100,y:24,f:0,e:0},
      {id:7,k:'art_05a',x:30,y:22,f:0,e:0},{id:8,k:'decor_plant',x:60,y:44,f:0,e:0},
      {id:9,k:'art_07a',x:70,y:38,f:0,e:0},{id:10,k:'decor_plant',x:96,y:44,f:0,e:0}
    ];
    const res=await post('save',{key:'dotroom',before:null,value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:items}})});
    assert.ok(res.ok(),await res.text());

    // Rules: every standing piece holds things; seats and beds at about half their height; rugs do not.
    await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();
    const heights=await page.evaluate(furniture=>Object.fromEntries(furniture.map(k=>{
      const p={id:90,k,x:40,y:20,f:0,e:0},{w,d}=DotScene.dims(p),probe={id:91,k:'decor_plant',x:40+w/2-2,y:20+d/2-2,f:0,e:0};
      const top=DotScene.topElevation('A',p);
      return [k,{on:DotScene.settleOnFurniture('A',probe,[p,probe]),rise:+probe.e.toFixed(1),top:+top.toFixed(1),blocked:!!DotScene.placementBlocker(probe,[p],'A')}];
    })),furniture);
    for(const k of ['art_02a','art_03a','art_07a','decor_dresser'])
      assert.ok(heights[k].on&&!heights[k].blocked&&Math.abs(heights[k].rise-heights[k].top)<.6,k+' 윗면 '+JSON.stringify(heights[k]));
    for(const k of ['art_01a','art_05a','art_03d'])
      assert.ok(heights[k].on&&!heights[k].blocked&&heights[k].rise>1&&heights[k].rise<heights[k].top*.6,k+' 앉는 면 '+JSON.stringify(heights[k]));
    assert.ok(!heights.art_04a.on,'러그 위는 바닥 그대로');

    const layout=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A);
    await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();await page.locator('body.personal-edit').waitFor();
    const touch=await page.context().newCDPSession(page);
    const drag=async(id,to)=>{
      const from=await page.evaluate(id=>{
        const all=JSON.parse(roomStorage.getItem('dotroom')).layouts.A,o=all.find(o=>o.id===id),c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width,b=DotScene.place('A','pink',o);
        for(let y=b.y+2;y<b.y+b.s.h-1;y++)for(let x=b.x+2;x<b.x+b.s.w-2;x++)
          if(DotScene.hits('A','pink',DotScene.sorted('A',all),x,y)[0]?.id===id)return {x:r.x+(x+.5)*k,y:r.y+(y+.5)*k,k};
        throw Error('누를 수 없음 '+id);
      },id);
      const [gx,gy]=to,step=t=>({x:from.x+2*(gx-gy)*from.k*t,y:from.y+(gx+gy)*from.k*t,id:1});
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[step(0)]});
      for(let i=1;i<=10;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[step(i/10)]});
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await page.evaluate(()=>roomStorage.whenSynced?.());
    };
    // Drag each thing onto the middle of its furniture: TV on the TV stand, plants on the desk, sofa, bed and table.
    const pairs=[[2,1],[4,3],[6,5],[8,7],[10,9]],risen={};
    for(const [thing,under] of pairs){
      const move=await page.evaluate(([thing,under])=>{
        const all=JSON.parse(roomStorage.getItem('dotroom')).layouts.A,a=all.find(o=>o.id===thing),b=all.find(o=>o.id===under),da=DotScene.dims(a),db=DotScene.dims(b);
        return [b.x+db.w/2-(a.x+da.w/2),b.y+db.d/2-(a.y+da.d/2)];
      },[thing,under]);
      await drag(thing,move);
      const o=(await layout()).find(o=>o.id===thing);risen[thing]=o.e;
      assert.ok(o.e>1,thing+'번이 '+under+'번 가구 위로 올라감 e='+o.e);
    }
    await page.locator('#overviewEdit').tap();await page.locator('body:not(.personal-edit)').waitFor();
    if(shots){await page.waitForTimeout(300);await page.screenshot({path:shots+'/stack_1.png'})}

    // Reload: everything stays on top.
    await page.reload();await page.locator('body.personal-browse').waitFor();
    const after=Object.fromEntries((await layout()).map(o=>[o.id,o.e]));
    for(const [thing] of pairs)assert.equal(after[thing],risen[thing],'새로고침 뒤에도 '+thing+'번 높이 그대로');
    if(shots){await page.locator('#overview').tap();await page.waitForTimeout(400);await page.screenshot({path:shots+'/stack_2_reload.png'})}
    assert.deepEqual(errors,[]);
    console.log('PASS 가구 위 올리기: TV장·책상·식탁·서랍장 윗면, 소파·침대·의자 앉는 면, 러그 제외, TV·화분을 끌어 TV장·책상·소파·침대·식탁 위로, 새로고침 유지');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
