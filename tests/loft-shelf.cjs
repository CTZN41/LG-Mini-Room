const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const tv='catalog:tv:55LX1QKNA';

// 복층 위 TV장에 TV를 올리면 TV장 윗면에 앉는다 (복층 높이를 두 번 더해 벽 쪽 허공에 뜨던 문제).
// 1층 물건은 바로 위 복층 가구를 받침으로 잡지 않는다. 새로고침 뒤에도 그대로.
// SHELF_SHOTS=<folder> 이면 화면을 저장한다.
const shots=process.env.SHELF_SHOTS;
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
  try{
    const H={'X-Miniroom':'1'};
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    page.setDefaultTimeout(10000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await join(page,base,'loft-shelf');
    const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
    const post=(path,data)=>page.request.post(base+'/api/members/'+path,{headers:H,data:{owner,...data}});
    const floor=[];for(let x=0;x<5;x++)for(let y=0;y<4;y++)if(x>1||y>1)floor.push([x,y]);
    db.prepare('INSERT INTO room_cells VALUES(?,?,?)').run(owner,'A',JSON.stringify(floor));
    db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(owner,'A',JSON.stringify([[0,0],[1,0],[2,0]]),JSON.stringify({x:20,y:62,dir:'front'}));
    db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,2)').run(owner,'art_02a');
    await post('save',{key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[tv],dreamLayout:{},myLayout:{},savedRoutines:[]})});
    const res=await post('save',{key:'dotroom',before:null,value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',
      layouts:{A:[{id:1,k:'art_02a',x:70,y:4,f:0,e:0,lv:2},{id:2,k:tv,x:140,y:8,f:0,e:0,lv:2}]}})});
    assert.ok(res.ok(),await res.text());
    // The cached scene can appear before the account layout and catalog sprites finish loading.
    const waitForRoom=()=>page.waitForFunction(key=>typeof DotScene!=='undefined' && DotScene.products[key] &&
      DotScene.products.art_02a && DotScene.loftOf('A')?.z>0,tv);

    await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();await waitForRoom();
    // A thing on the ground floor right under the loft shelf stays on the floor.
    assert.equal(await page.evaluate(([tv])=>{
      const stand={id:1,k:'art_02a',x:70,y:4,f:0,e:0,lv:2},{w,d}=DotScene.dims(stand),below={id:3,k:tv,x:70+w/2-4,y:4+d/2-2,f:0,e:0};
      return DotScene.settleOnFurniture('A',below,[stand,below]);
    },[tv]),false,'1층 물건은 복층 가구를 받침으로 잡지 않음');

    await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();await page.locator('body.personal-edit').waitFor();
    await page.locator('#loftViews [data-view=loft]').tap();
    const touch=await page.context().newCDPSession(page);
    const from=await page.evaluate(()=>{
      const all=JSON.parse(roomStorage.getItem('dotroom')).layouts.A,o=all.find(o=>o.id===2),c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width,b=DotScene.place('A','pink',o);
      const shown=DotScene.withLoft('A',DotScene.sorted('A',all)).filter(e=>!e.loft);
      for(let y=b.y+2;y<b.y+b.s.h-1;y++)for(let x=b.x+2;x<b.x+b.s.w-2;x++)
        if(DotScene.hits('A','pink',shown,x,y)[0]?.id===2)return {x:r.x+(x+.5)*k,y:r.y+(y+.5)*k,k};
      throw Error('TV를 누를 수 없음');
    });
    const move=await page.evaluate(()=>{
      const all=JSON.parse(roomStorage.getItem('dotroom')).layouts.A,a=all.find(o=>o.id===2),b=all.find(o=>o.id===1),da=DotScene.dims(a),db=DotScene.dims(b);
      return [b.x+db.w/2-(a.x+da.w/2),b.y+db.d/2-(a.y+da.d/2)];
    });
    const step=t=>({x:from.x+2*(move[0]-move[1])*from.k*t,y:from.y+(move[0]+move[1])*from.k*t,id:1});
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[step(0)]});
    for(let i=1;i<=10;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[step(i/10)]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await page.evaluate(()=>roomStorage.whenSynced?.());
    const check=async()=>page.evaluate(()=>{
      const all=JSON.parse(roomStorage.getItem('dotroom')).layouts.A,stand=all.find(o=>o.id===1),set=all.find(o=>o.id===2);
      const top=DotScene.topElevation('A',stand),deck=DotScene.loftOf('A').z;
      return {lv:set.lv,e:set.e,tvBottom:DotScene.elevation('A',set),standTop:top,deck,standHeight:top-DotScene.elevation('A',stand)};
    });
    const on=await check();
    assert.equal(on.lv,2);
    assert.ok(Math.abs(on.tvBottom-on.standTop)<.6,'TV 밑면이 TV장 윗면에 닿음 '+JSON.stringify(on));
    assert.ok(Math.abs(on.e-on.standHeight)<.6,'e는 복층 바닥에서 잰 TV장 높이만큼 '+JSON.stringify(on));
    await page.locator('#loftViews [data-view=all]').tap();
    await page.locator('#overviewEdit').tap();await page.locator('body:not(.personal-edit)').waitFor();
    if(shots){await page.waitForTimeout(300);await page.screenshot({path:shots+'/shelf_1.png'})}

    await page.reload();await page.locator('body.personal-browse').waitFor();await waitForRoom();
    // The stand is drawn before the TV on it (the loft's own ordering used to flip them, so the stand covered the TV).
    const order=await page.evaluate(()=>{const all=JSON.parse(roomStorage.getItem('dotroom')).layouts.A;return DotScene.withLoft('A',DotScene.sorted('A',all)).filter(e=>!e.loft).map(o=>o.id)});
    assert.ok(order.indexOf(1)<order.indexOf(2),'TV장 다음에 TV를 그림 '+order);
    const again=await check();
    assert.ok(Math.abs(again.tvBottom-again.standTop)<.6,'새로고침 뒤에도 TV장 위 '+JSON.stringify(again));
    if(shots){await page.locator('#overview').tap();await page.waitForTimeout(400);await page.screenshot({path:shots+'/shelf_2_reload.png'})}
    assert.deepEqual(errors,[]);
    console.log('PASS 복층 TV장 위 TV: 윗면에 앉음(복층 높이 한 번만), TV장 다음에 그림, 1층 물건은 복층 가구에 안 붙음, 새로고침 유지');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
