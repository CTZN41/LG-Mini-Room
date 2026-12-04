const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const fridge='catalog:fridge:M876GBC472';

// 쉬기와 복층 위 길 찾기 (드림룸, 모바일):
// 복층 의자를 누르면 계단으로 올라가 앉고, 그 상태에서 1층 냉장고를 누르면 복층 침대를 뚫지 않고 돌아서 내려간다.
// 복층 침대를 누르면 가서 자고 다시 누르면 일어난다. 1층 식탁 의자를 누르면 가서 앉는다.
// REST_SHOTS=<folder> 이면 화면을 저장한다.
const shots=process.env.REST_SHOTS;
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
  try{
    const H={'X-Miniroom':'1'};
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    page.setDefaultTimeout(12000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const shot=async name=>{if(shots)await page.screenshot({path:shots+'/'+name+'.png'})};
    await join(page,base,'rester');
    const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
    const post=(path,data)=>page.request.post(base+'/api/members/'+path,{headers:H,data:{owner,...data}});
    const floor=[];for(let x=0;x<5;x++)for(let y=0;y<4;y++)if(x>1||y>1)floor.push([x,y]);
    db.prepare('INSERT INTO room_cells VALUES(?,?,?)').run(owner,'A',JSON.stringify(floor));
    db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(owner,'A',JSON.stringify([[0,0],[1,0],[2,0]]),JSON.stringify({x:20,y:32,dir:'front'}));
    for(const sku of ['art_05a','art_03d','art_08a','art_07a'])db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,2)').run(owner,sku);
    await post('save',{key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[fridge],dreamLayout:{},myLayout:{},savedRoutines:[]})});
    // Loft: bed across the middle block, office chair on the right block. Ground: fridge, dining table and chair.
    const items=[{id:1,k:'art_05a',x:68,y:3,f:1,turn:3,e:0,lv:2},{id:2,k:'art_03d',x:150,y:10,f:0,e:0,lv:2},
      {id:3,k:fridge,x:230,y:80,f:0,e:0},{id:4,k:'art_07a',x:120,y:80,f:0,e:0},{id:5,k:'art_08a',x:100,y:84,f:0,e:0}];
    const res=await post('save',{key:'dotroom',before:null,value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:items}})});
    assert.ok(res.ok(),await res.text());
    await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{const p=DotScene.paint;DotScene.paint=function(...a){if(a[5])window.fx=a[5];return p.apply(this,a)}}));
    await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();
    const waitForScene=()=>page.waitForFunction(()=>window.fx?.cat && !document.querySelector('#view').inert && DotScene.loftOf('A')?.z>0);
    await waitForScene();
    const tapItem=async id=>{
      const at=await page.evaluate(id=>{
        const all=JSON.parse(roomStorage.getItem('dotroom')).layouts.A,o=all.find(o=>o.id===id),c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width,b=DotScene.place('A','pink',o);
        const shown=DotScene.withLoft('A',DotScene.sorted('A',all)).filter(e=>!e.loft);
        for(let y=b.y+Math.round(b.s.h*.3);y<b.y+b.s.h-2;y++)for(let x=b.x+2;x<b.x+b.s.w-2;x++)
          if(DotScene.hits('A','pink',shown,x,y)[0]?.id===id)return {x:r.x+(x+.5)*k,y:r.y+(y+.5)*k};
        throw Error('누를 수 없음 '+id);
      },id);
      await page.touchscreen.tap(at.x,at.y);
    };
    const settle=()=>page.waitForFunction(()=>window.fx&&!window.fx.walking,null,{timeout:15000});
    const z=await page.evaluate(()=>DotScene.loftOf('A').z);

    // Sit on the loft chair (up the stair).
    await tapItem(2);
    await page.waitForFunction(()=>window.fx?.rest?.itemId===2,null,{timeout:15000});
    assert.equal(await page.evaluate(()=>window.fx.rest.kind),'sit');
    await page.waitForTimeout(300);await shot('rest_1_loft_chair');

    // From there to the fridge downstairs: the walk on the deck goes around the bed.
    const bed=await page.evaluate(()=>{const o=JSON.parse(roomStorage.getItem('dotroom')).layouts.A.find(o=>o.id===1),{w,d}=DotScene.dims(o);return {x0:o.x,x1:o.x+w,y0:o.y,y1:o.y+d}});
    await tapItem(3);
    const trail=[];
    for(let i=0;i<80;i++){
      const c=await page.evaluate(()=>window.fx?.cat&&{gx:fx.cat.gx,gy:fx.cat.gy,gz:fx.cat.gz||0,walking:fx.walking});
      if(c)trail.push(c);if(c&&!c.walking&&i>5)break;
      await page.waitForTimeout(40);
    }
    const onDeck=trail.filter(c=>c.gz>=z-.01);
    assert.ok(onDeck.length>2,'복층 위를 걸음');
    assert.ok(!onDeck.some(c=>c.gx>bed.x0+.5&&c.gx<bed.x1-.5&&c.gy>bed.y0+.5&&c.gy<bed.y1-.5),'침대를 뚫고 지나가지 않음');
    assert.ok(trail.some(c=>c.gz>0&&c.gz<z),'계단으로 내려감');
    await settle();
    assert.ok((await page.evaluate(()=>window.fx.cat.gz||0))===0,'1층 냉장고 앞');

    // Sleep on the loft bed, then get up.
    await tapItem(1);
    await page.waitForFunction(()=>window.fx?.rest?.itemId===1,null,{timeout:15000});
    assert.equal(await page.evaluate(()=>window.fx.rest.kind),'sleep');
    await page.waitForTimeout(500);await shot('rest_2_sleep');
    await tapItem(1);
    await page.waitForFunction(()=>window.fx&&!window.fx.rest);

    // Sit on the dining chair downstairs.
    await tapItem(5);
    await page.waitForFunction(()=>window.fx?.rest?.itemId===5,null,{timeout:15000});
    await page.waitForTimeout(300);await shot('rest_3_dining_chair');
    // Close the full width of the deck. A chair beyond the barrier must not start the sitting pose.
    const before=db.prepare("SELECT value FROM saves WHERE owner=? AND key='dotroom'").get(owner).value;
    const blocked=JSON.parse(before);
    const deckItems=blocked.layouts.A;
    deckItems.find(o=>o.id===1).y=0;
    deckItems.push({id:6,k:'art_03d',x:108,y:20,f:0,e:0,lv:2});
    // Span the actual depth of a square loft tile, including the far edge.
    const tileDepth=await page.evaluate(()=>DotScene.blockSize('A').d),bedDepth=bed.y1-bed.y0;
    const beds=Math.ceil(tileDepth/bedDepth);
    db.prepare('UPDATE decor_owned SET quantity=? WHERE owner=? AND sku=?').run(beds,owner,'art_05a');
    for(let i=1;i<beds;i++)deckItems.push({...deckItems.find(o=>o.id===1),id:6+i,y:Math.min(i*bedDepth,tileDepth-bedDepth)});
    const changed=await post('save',{key:'dotroom',before,value:JSON.stringify(blocked)});
    assert.ok(changed.ok(),await changed.text());
    await page.reload();await waitForScene();
    await page.waitForFunction(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A.some(o=>o.id===6));
    await tapItem(2);
    await page.waitForFunction(()=>window.fx?.walking);
    await settle();
    const stopped=await page.evaluate(()=>({x:fx.cat.gx,z:fx.cat.gz,rest:fx.rest}));
    assert.ok(stopped.z===z && stopped.x<108 && !stopped.rest,'가로막힌 복층에서 의자로 순간이동하지 않고 막힌 쪽에서 멈춤 '+JSON.stringify(stopped));
    assert.deepEqual(errors,[]);
    console.log('PASS 쉬기: 복층 의자에 앉기, 복층 침대를 피해 계단으로 내려가기, 침대에서 자고 일어나기, 식탁 의자에 앉기');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
