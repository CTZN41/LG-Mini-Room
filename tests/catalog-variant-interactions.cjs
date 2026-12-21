const {chromium}=require('playwright');
const {DatabaseSync}=require('node:sqlite');
const assert=require('node:assert/strict');
const withServer=require('./member-server.cjs');

withServer(async origin=>{
  const db=new DatabaseSync(process.env.MINIROOM_CATALOG_DB||'data/lg_appliances.db',{readOnly:true});
  const rows=db.prepare(`SELECT product_id id,model_name model,category,appearance,group_id
    FROM products WHERE product_id BETWEEN 300129 AND 300541 ORDER BY product_id`).all();
  db.close();
  assert.equal(rows.length,413);
  assert.ok(rows.every(r=>r.appearance));
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/__catalog_review',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}));
    // Expose the scene's own rendering functions only inside this test page.
    await page.route('**/dot-scene.js',async route=>{
      const response=await route.fetch();
      const body=(await response.text()).replace('return {interactionPreview,','return {storedSprite,drawEffects,previewCleaningRoute,interactionPreview,');
      await route.fulfill({response,body});
    });
    await page.goto(origin+'/__catalog_review');
    for(const name of ['dot-assets','purifier-profiles','catalog-art','product-catalog','shop-catalog','room-expansion','dot-scene'])
      await page.addScriptTag({url:origin+'/'+name+'.js'});
    const counts=await page.evaluate(async rows=>{
      await Promise.all([ProductCatalog.loadModels(),ProductCatalog.loadBodies(),DotScene.load(['A'])]);
      const {connectedLights}=await import('/appliance-controls.mjs');
      const counts={},canvas=document.createElement('canvas');
      canvas.width=192;canvas.height=192;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      const categories={TV:'tv-on',모니터:'monitor-on',에어컨:'air-cool',공기청정기:'air-clean',가습기:'humidify',제습기:'dehumid-auto',세탁기:'washer',건조기:'washer',로봇청소기:'robot_vacuum'};
      async function test({model,category}){
        const check=(ok,where)=>{if(!ok)throw Error(model+' '+where)};
        const k=ProductCatalog.matchModel(category,model);
        const item=ProductCatalog.restore(DotScene.products,k);
        check(item?.modelCode===model,'restore');
        const o={k,id:1,turn:0,x:0,y:0,e:0,f:0};
        for(const turn of [0,2]){
          const pose={...o,turn};
          for(let i=0;!DotScene.storedSprite(pose)&&i<150;i++)await new Promise(r=>setTimeout(r,40));
          const sprite=DotScene.storedSprite(pose);
          check(sprite&&sprite.pixels.some((v,i)=>i%4===3&&v>128),'empty view '+turn);
          check(DotScene.place('A','pink',pose).s===sprite,'room view '+turn);
        }
        const s=DotScene.storedSprite(o);
        if(category==='조명 스위치'){
          const lamp={id:2,k:'wall_light'};
          check(RoomShop.switchGangs(k)===1&&!RoomShop.switches[k],'single switch stock');
          check(connectedLights({...o,links:[2]},[lamp])[0]===lamp,'link');
          check(!connectedLights({...o,links:[2,3]},[lamp,{...lamp,id:3}]).length,'too many links');
          check(RoomShop.switchGrant([{id:1,k}])===1,'grant');
          check(item.spriteKey==='db_switch_one','button');
        }else{
          function frame(effect,kind,time=610,progress=.24){
            ctx.clearRect(0,0,192,192);ctx.save();ctx.translate(38,42);ctx.drawImage(s.im,0,0);
            DotScene.drawEffects(ctx,o,s,{time,appliances:{1:effect},reaction:kind?{itemId:1,kind,progress,once:progress,settle:1,directTap:true}:null},38,42);
            ctx.restore();
            return new Uint32Array(ctx.getImageData(0,0,192,192).data.buffer);
          }
          const idle=frame();
          const diff=(a,b)=>a.some((v,i)=>v!==b[i]);
          const reaction={냉장고:'fridge',무선청소기:'vacuum'}[category];
          const effect=categories[category],on=frame(effect,reaction);
          check(diff(on,idle),'no effect');
          check(!diff(frame(),idle),'did not stop');
          if(category==='냉장고'){
            check(s.fridgeDoors?.length&&s.reviewed,'door geometry');
            for(const [x,y,b,u,v,d] of s.fridgeDoors)check(x>=0&&u<s.w&&x<u&&y>=0&&b>y&&d>v&&d<s.h,'door bounds');
          }
          if(category==='에어컨'){
            check(diff(on,frame('air-dry'))&&diff(on,frame('air-fan')),'air modes');
            check(!diff(idle,frame('air-off')),'air off');
          }
          if(category==='공기청정기')check(diff(on,frame('air-quiet')),'sleep LED');
          if(category==='TV'||category==='모니터'){
            check(s.glass||s.screen,'screen geometry');
            check(diff(on,frame(effect,null,1760)),'screen motion');
            check(!diff(idle,frame(category==='TV'?'tv-off':'monitor-off')),'screen off');
          }
          if(category==='세탁기'&&model.startsWith('T')){
            check(s.washerInteraction?.washerLid,'lid geometry');
            const open=frame(null,'washer',610,.29);
            check(diff(open,idle)&&diff(open,on),'lid movement');
          }
          if(category==='로봇청소기'){
            const route=DotScene.previewCleaningRoute(0);
            const start=route.pose(0),moving=route.pose(740);
            check(start.x!==moving.x||start.y!==moving.y,'cleaning route');
          }
        }
        counts[category]=(counts[category]||0)+1;
      }
      for(let i=0;i<rows.length;i+=10)await Promise.all(rows.slice(i,i+10).map(test));
      return counts;
    },rows);
    assert.deepEqual(errors,[]);
    assert.equal(Object.values(counts).reduce((a,b)=>a+b,0),413);
    console.log('PASS catalog views and interactions',counts);
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
