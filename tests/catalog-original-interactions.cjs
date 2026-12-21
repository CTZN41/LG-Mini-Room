const {chromium}=require('playwright');
const {DatabaseSync}=require('node:sqlite');
const assert=require('node:assert/strict');
const withServer=require('./member-server.cjs');

withServer(async origin=>{
  const db=new DatabaseSync(process.env.MINIROOM_CATALOG_DB||'data/lg_appliances.db',{readOnly:true});
  const variants=process.argv.includes('--variants-166');
  const rows=db.prepare(`SELECT product_id id,model_name model,category
    FROM products WHERE product_id BETWEEN ? AND ? ORDER BY product_id`)
    .all(...(variants?[300542,300707]:[1,300128]));
  db.close();
  assert.equal(rows.length,variants?166:3273);
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/__catalog_review',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}));
    // Expose the scene's own rendering functions only inside this test page.
    await page.route('**/dot-scene.js',async route=>{
      const response=await route.fetch();
      const body=(await response.text()).replace('return {interactionPreview,','return {storedSprite,drawEffects,previewCleaningRoute,fridgeFront,interactionPreview,');
      await route.fulfill({response,body});
    });
    await page.goto(origin+'/__catalog_review');
    for(const name of ['dot-assets','purifier-profiles','catalog-art','product-catalog','shop-catalog','room-expansion','dot-scene'])
      await page.addScriptTag({url:origin+'/'+name+'.js'});

    await page.evaluate(async()=>{await Promise.all([ProductCatalog.loadModels(),ProductCatalog.loadBodies(),DotScene.load(['A'])])});
    for(let i=0;i<rows.length;i+=18){
    const data=await page.evaluate(async rows=>{
     const {controlledLights}=await import('/appliance-controls.mjs');
     const effects={TV:'tv-on',모니터:'monitor-on',에어컨:'air-cool',공기청정기:'air-clean',가습기:'humidify',제습기:'dehumid-auto',세탁기:'washer',건조기:'washer',로봇청소기:'robot_vacuum',조명:'light-on'};
     return Promise.all(rows.map(async({id,model,category})=>{
       const r={id,model,category,issues:[],notes:[]};
       const check=(v,s)=>{if(!v)r.issues.push(s)};
       try {
        const k=ProductCatalog.matchModel(category,model);
        const item=k&&ProductCatalog.restore(DotScene.products,k);
        if(!item){r.issues.push('restore');return r}
        const reviewed=!!ProductCatalog.reviewedArt(k);
        check(item.modelCode===model,'code');
        const o={k,id:1,turn:0,x:0,y:0,e:0,f:0};
        const poses=[0,1,2,3].map(turn=>({...o,turn,f:+(turn===1||turn===3)}));
        if(item.hasDock)for(const robotPart of ['mobile','station'])for(const turn of [0,2])poses.push({...o,turn,robotPart});
        if(!reviewed&&ProductCatalog.hasModel(k)){
         await Promise.all(poses.map(async p=>{
           for(let j=0;!DotScene.storedSprite(p)&&j<100;j++)await new Promise(t=>setTimeout(t,30));
           check(DotScene.storedSprite(p),'png'+p.turn+(p.robotPart||''));
         }));
        }
        const ss=poses.map(p=>DotScene.place('A','pink',p).s);
        check(ss.every(s=>s?.pixels?.some((v,i)=>i%4===3&&v>128)),'empty');
        const s=ss[0];
        if(item.washerStyle==='top')check(s.washerInteraction?.washerTopLoad,'lid anchors');
        if(model==='49UH5C'||model==='43UN74007LB'||model==='SQ09EJ1WAN')
          check(s.im.toDataURL()!==ss[2].im.toDataURL(),'rear');
        if(category==='센서'){r.notes.push('sensor');return r}
        if(category==='조명 스위치'||category==='AI 홈 허브'){
          const sw=category==='조명 스위치'?k:ProductCatalog.matchModel('조명 스위치','TMCS3W4W');
          const n=RoomShop.switchGangs(sw);
          const lamps=Array.from({length:n},(_,i)=>({id:2+i,k:'wall_light'}));
          const unit={id:1,k:sw,links:lamps.map(l=>l.id)};
          check(n===Number(sw.match(/TMCS(\d)/)[1])&&controlledLights({...unit,k},[...lamps,unit]).length===n&&controlledLights({...unit,k},[...lamps.slice(1),unit]).length===0,'link');
          r.gangs=n;return r;
        }
        const canvas=document.createElement('canvas');canvas.width=s.w+80;canvas.height=s.h+84;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        const reaction={냉장고:'fridge',무선청소기:'vacuum'}[category];
        const effect=effects[category];
        function frame(kind,react,time=610,p=.24,level=100){
          ctx.clearRect(0,0,canvas.width,canvas.height);ctx.save();ctx.translate(40,42);ctx.drawImage(s.im,0,0);
          DotScene.drawEffects(ctx,o,s,{time,cat:{x:30,y:132},mist:react==='humidifier'?{itemId:1,phase:p}:null,appliances:{1:kind},moodBrightness:new Map([[o.deviceId,level]]),tv:kind==='monitor-on'?1:null,reaction:react?{itemId:1,kind:react,progress:p,once:p,settle:1,directTap:true}:null},40,42);
          ctx.restore();return new Uint32Array(ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer)
        }
        const diff=(a,b)=>a.some((v,i)=>v!==b[i]);
        const idle=frame(),on=frame(effect,reaction);
        let delta=0,over=0;
        for(let a=0;a<idle.length;a++)if(idle[a]!==on[a]){delta++;if(idle[a]>>>24>80)over++}
        if(model==='49UH5C')check(delta===over,'screen overflow');
        check(delta>0,'on');
        if(['TV','모니터','냉장고'].includes(category))check(over>0,'overlap');
        if(category==='냉장고'){
         if(!s.reviewed)r.geometry=DotScene.fridgeFront(o,s);
         else check(s.fridgeDoors?.length,'doors');
        }
        if(category==='에어컨')check(diff(on,frame('air-dry'))&&diff(on,frame('air-fan')),'mode');
        if(category==='공기청정기'){check(diff(on,frame('air-quiet')),'sleep')}
        if(category==='TV'||category==='모니터')check(s.glass||s.screen||item.screen,'screen');
        if(category==='조명')check(diff(on,frame('light-dim',null,610,.24,20)),'dim');
        if(category==='세탁기'&&s.washerInteraction?.washerLid){const lid=frame(null,'washer',610,.29);check(diff(lid,idle)&&diff(lid,on),'open')}
        if(category==='로봇청소기'){
         const route=DotScene.previewCleaningRoute(0),a=route.pose(0),b=route.pose(740),c=route.pose(4*(12/DotScene.robotSpeed+180)+100);
         check((a.x!==b.x||a.y!==b.y)&&c.x===a.x&&c.y===a.y,'route');
        }
        if(!['냉장고','조명'].includes(category))check([1760,420,100].some((t,j)=>diff(on,frame(effect,reaction,t,[.28,.19,.35][j]))),'motion');
        check(!diff(idle,frame(({에어컨:'air-off',TV:'tv-off',모니터:'monitor-off',조명:'light-off'})[category])),'off');
       }catch(e){r.issues.push(e.message)}
       return r;
     }));
    },rows.slice(i,i+18));
      assert.deepEqual(data.filter(r=>r.issues.length),[]);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS catalog · four views, interaction frames and reset',rows.length);
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
