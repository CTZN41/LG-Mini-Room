const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

// 디자인 러그 8종: 방 바닥 2:1 격자에 맞춰 다시 그린 그림이 상점에 나오고, 기존 '줄무늬 면 러그'와 비슷한 크기로 깔리며,
// 돌려도(네 방향) 바닥 칸에 맞게 그려진다. RUG_SHOTS=<folder> 이면 화면을 저장한다.
const shots=process.env.RUG_SHOTS;
const rugs=['art_04c','art_04d','art_04e','art_04f','art_04g','art_04h','art_04i','art_04j'];
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
  try{
    const H={'X-Miniroom':'1'};
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    page.setDefaultTimeout(10000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await join(page,base,'rug-lover');
    const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
    const post=(path,data)=>page.request.post(base+'/api/members/'+path,{headers:H,data:{owner,...data}});
    const floor=[];for(let x=0;x<5;x++)for(let y=0;y<4;y++)if(x>1||y>1)floor.push([x,y]);
    db.prepare('INSERT INTO room_cells VALUES(?,?,?)').run(owner,'A',JSON.stringify(floor));
    for(const sku of ['art_04a',...rugs])db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,3)').run(owner,sku);
    await post('save',{key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[]})});
    // The shop's striped rug first, then the eight new ones; the stripe and the flower also turned.
    const items=[{id:1,k:'art_04a',x:8,y:8,f:0,e:0,variant:'mint'}];
    rugs.forEach((k,i)=>items.push({id:2+i,k,x:8+((i+1)%4)*72,y:8+Math.floor((i+1)/4)*38,f:0,e:0}));
    items.push({id:20,k:'art_04f',x:250,y:84,f:1,turn:1,e:0},{id:21,k:'art_04g',x:200,y:96,f:0,turn:2,e:0});
    const res=await post('save',{key:'dotroom',before:null,value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:[...items,{id:99,k:'art_04b',x:35,y:35,f:0,e:0}]}})});
    assert.ok(res.ok(),await res.text());

    await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();
    const roomResponse=await page.request.get(base+'/api/members/room?id='+owner+'&space=dream');
    assert.ok(roomResponse.ok());
    const visibleItems=(await roomResponse.json()).items.map(o=>o.k);
    assert.ok(!visibleItems.includes('art_04b'));
    for(const k of rugs)assert.ok(visibleItems.includes(k),'방 조회에서 '+k);
    // Sizes on the floor: each new rug is within the shop's rug sizes (no bigger than 28 x 23).
    const sizes=await page.evaluate(rugs=>rugs.map(k=>{const d=DotScene.dims({k,f:0});return [k,d.w,d.d]}),rugs);
    for(const [k,w,d] of sizes)assert.ok(w<=28&&d<=23,k+' '+w+'x'+d);
    // Each drawing sits on its footprint: its opaque pixels lie inside the projected floor diamond (1px slack).
    const fit=await page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A.filter(o=>o.k!=='art_04b').map(o=>{
      const {s,x,y}=DotScene.place('A','pink',o),{w,d}=DotScene.dims(o),p=(gx,gy)=>DotScene.project('A',gx,gy,0);
      const c=[p(o.x,o.y),p(o.x+w,o.y),p(o.x+w,o.y+d),p(o.x,o.y+d)];let out=0,all=0;
      const inside=(px,py)=>{let s1=0;for(let i=0;i<4;i++){const [ax,ay]=c[i],[bx,by]=c[(i+1)%4];const cr=(bx-ax)*(py-ay)-(by-ay)*(px-ax);if(cr<-2*Math.hypot(bx-ax,by-ay))return false}return true};
      for(let j=0;j<s.h;j++)for(let i=0;i<s.w;i++){const col=o.f?s.w-1-i:i;if(s.pixels[(j*s.w+col)*4+3]>10){all++;if(!inside(x+i+.5,y+j+.5))out++}}
      return [o.k+(o.turn?'/'+o.turn:''),Math.round(100*out/all)];
    }));
    for(const [k,pct] of fit)assert.ok(pct<=3,k+' 그림이 바닥 칸 밖으로 '+pct+'%');
    if(shots){await page.locator('#overview').tap();await page.waitForTimeout(500);await page.screenshot({path:shots+'/rugs_room.png'})}

    // Check every interior pixel, including the four-way seam and the old staggered layout.
    const seams=await page.evaluate(()=>{
      const M=DotScene,cv=document.createElement('canvas'),bg=M.bg('A','pink');
      cv.width=bg.width;cv.height=bg.height;
      const ctx=cv.getContext('2d',{willReadFrequently:true});
      const pixels=items=>{
        M.paint(ctx,'A','pink',M.sorted('A',items),null,null);
        return new Uint32Array(ctx.getImageData(0,0,cv.width,cv.height).data.buffer);
      };
      const floor=pixels([]),gaps=[];
      for(const k of ['art_04a','art_04d','art_04f','art_04h','art_04i'])for(let turn=0;turn<4;turn++){
        const o={k,turn,f:turn%2,e:0}, {w,d}=M.dims(o);
        const items=[0,1,2,3].map(i=>({...o,id:i+1,x:10+(i%2)*(w+1)+(i>>1)*2,y:10+(i>>1)*d}));
        const frame=pixels(items);
        let missing=0;
        for(let u=5;u<2*w-3;u+=.5)for(let v=3;v<2*d-3;v+=.5){
          const [x,y]=M.project('A',10+u,10+v,0),index=y*cv.width+x;
          if(frame[index]===floor[index])missing++;
        }
        if(missing)gaps.push([k,turn,missing]);
      }
      return gaps;
    });
    assert.deepEqual(seams,[],'이어 붙인 직사각형 러그 사이로 바닥이 보이지 않음');
    // The shop lists them in the 배치 가구 tab.
    await page.goto(base+'/editor?space=dream&app=thinq&homeAction=shop');
    await page.locator('#decorShop[open]').waitFor();
    for(let i=0;i<5&&await page.locator('#shopMore').isVisible();i++)await page.locator('#shopMore').click();
    const listed=await page.evaluate(()=>[...document.querySelectorAll('#shopGallery [data-sku]')].map(e=>e.dataset.sku));
    assert.ok(!listed.includes('art_04b'));
    for(const k of rugs)assert.ok(listed.includes(k),'상점에 '+k);
    await page.goto(base+'/inventory?space=dream&app=thinq');
    await page.locator('#bagFilters [data-bag=furniture]').tap();
    assert.deepEqual(await page.locator('#furnitureScope button').allTextContents(),['가구','벽지','바닥']);
    for(const k of rugs)await page.locator('#bagItems [data-item="'+k+'"]').waitFor({state:'attached'});
    assert.equal(await page.locator('#bagItems [data-item="art_04b"]').count(),0);
    if(shots)await page.goto(base+'/shop?app=thinq');
    if(shots)await page.locator('#decorShop').screenshot({path:shots+'/rugs_shop.png'});
    assert.deepEqual(errors,[]);
    console.log('PASS 디자인 러그 8종: 상점 목록, 기존 러그 크기 이내, 네 방향 모두 바닥 칸에 맞게 그림');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
