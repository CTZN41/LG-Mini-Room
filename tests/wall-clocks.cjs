const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const clocks=['clock_oak','clock_station','clock_sun','clock_chalet'];
withServer(async(base,file)=>{
  const db=new DatabaseSync(file);
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const join=await page.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{
      name:'시계',nickname:'시계',username:'clock-shop',password:'123456',completedIntro:true}});
    const {id}=await join.json();
    db.prepare("INSERT INTO rewards VALUES(?,'tutorial','fixture',1000,0,?)").run(id,Date.now());
    await page.goto(base+'/shop?app=thinq');
    await page.locator('#decorShop[open]:not([aria-busy])').waitFor();
    await page.locator('#shopFilter').tap();
    await page.getByRole('checkbox',{name:'시계',exact:true}).tap();
    await page.locator('#shopFilterApply').tap();
    const gallery=page.locator('#shopGallery [data-sku]');
    assert.deepEqual(await gallery.evaluateAll(rows=>rows.map(r=>r.dataset.sku)),clocks);
    if(process.env.CLOCK_SHOTS)await page.screenshot({path:process.env.CLOCK_SHOTS+'/shop.png'});
    const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
    const start=await wallet();
    for(const k of clocks){
      await page.locator('#shopGallery [data-sku="'+k+'"] button').tap();
      await page.locator('#shopSubmit').tap();
      await page.locator('#shopNotice').filter({hasText:'구매했어요'}).waitFor();
    }
    assert.equal(await wallet(),start-600);
    await page.evaluate(keys=>{
      const M=DotScene;
      for(const k of keys){
        const o={k,f:0,x:10,y:25,e:0};
        M.clamp('A',o);
        if(!M.isWall(o)||M.isWallLight(o)||!M.wallDraggable(o)||o.y!==0)throw Error('wall only '+k);
        const side={...o,...M.wallLightPosition('A',o,-64,-5)};
        M.clamp('A',side);
        if(!side.f||side.x!==0||side.y<=0||side.e===o.e)throw Error('left wall '+k);
        for(const p of [o,side]){
          const light={...p,k:'wall_light',e:M.elevation('A',p)-M.products.wall_light.elev};
          if(M.placementBlocker(p,[light],'A')!==light)throw Error('light collision '+k);
          if(!M.placementBlocker(p,[{...p,k:'clock_station'}],'A'))throw Error('clock collision '+k);
          if(!M.placementBlocker(p,[{...p,k:'wall_ac',e:M.elevation('A',p)-M.products.wall_ac.elev}],'A'))throw Error('AC collision '+k);
        }
      }
    },clocks);
    for(const [i,k] of clocks.entries()){
      const space=i<2?'my':'dream';
      await page.goto(base+'/inventory?app=thinq&space='+space);
      await page.locator('html[data-inventory-entry=ready] #routineBag[open] [data-bag=furniture]').tap();
      await page.locator('#bagItems [data-item="'+k+'"] button').tap();
      await page.locator('#bagPlaceConfirm').tap();
      if(i===2){
        const [x,y]=await page.evaluate(k=>{
          const o=JSON.parse(roomStorage.getItem('dotroom')).layouts.A.find(it=>it.k===k);
          const loc=DotScene.place('A','pink',o),cv=document.querySelector('#scene'),rect=cv.getBoundingClientRect();
          return [rect.left+(loc.x+loc.s.w/2)*rect.width/cv.width,rect.top+(loc.y+loc.s.h/2)*rect.height/cv.height];
        },k);
        await page.mouse.move(x,y);await page.mouse.down();
        await page.mouse.move(55,y-8,{steps:20});await page.mouse.up();
      }
      await page.locator('#overviewEdit').tap();
      await page.locator('body.room-overview:not(.personal-edit) #overviewEdit').waitFor();
      await page.evaluate(()=>roomStorage.whenSynced());
      const room=await (await page.request.get(base+'/api/members/room?id='+id+'&space='+space)).json();
      const item=room.items.find(o=>o.k===k);
      assert.ok(item&&(i===2?item.x===0&&item.f===1:item.y===0),'saved '+space+' '+k+' '+JSON.stringify(item));
    }
    if(process.env.CLOCK_SHOTS){
      const image=await page.evaluate(keys=>{
        const M=DotScene,bg=M.bg('A','pink'),cv=document.createElement('canvas');
        cv.width=bg.width;cv.height=bg.height;
        const items=keys.map((k,i)=>{
          const f=i<2?1:0,pos=i===0||i===3?39:10;
          const o={id:i+1,k,f,x:f?0:pos,y:f?pos:0,e:0};
          M.clamp('A',o);return o;
        });
        M.paint(cv.getContext('2d'),'A','pink',M.sorted('A',items),null,{});
        const zoom=document.createElement('canvas');
        zoom.width=cv.width*3;zoom.height=cv.height*3;
        const pen=zoom.getContext('2d');pen.imageSmoothingEnabled=false;pen.drawImage(cv,0,0,zoom.width,zoom.height);
        return zoom.toDataURL();
      },clocks);
      require('node:fs').writeFileSync(process.env.CLOCK_SHOTS+'/room.png',Buffer.from(image.split(',')[1],'base64'));
    }
    assert.deepEqual(errors,[]);
    console.log('PASS clock shop, stock, wall placement, collision checks, both room saves');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
