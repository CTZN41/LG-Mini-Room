// Verify the reviewed poses using the room renderer and a disposable member database.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const withServer=require('./member-server.cjs');
const targets=require('../scripts/catalog-finish-targets.json');
const models=Object.values(targets).flatMap(groups=>Object.entries(groups).flatMap(([task,byFamily])=>
  Object.entries(byFamily).flatMap(([family,list])=>list.map(model=>({model,task,family})))));
assert.equal(models.length,334);
withServer(async origin=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/__pose_audit',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}));
    await page.route('**/dot-scene.js',async route=>{
      const response=await route.fetch();
      const body=(await response.text()).replace('return {interactionPreview,','return {storedSprite,drawEffects,interactionPreview,');
      await route.fulfill({response,body});
    });
    await page.goto(origin+'/__pose_audit');
    for(const name of ['dot-assets','purifier-profiles','catalog-art','product-catalog','shop-catalog','room-expansion','dot-scene'])
      await page.addScriptTag({url:origin+'/'+name+'.js'});
    const checked=await page.evaluate(async({models})=>{
      await Promise.all([ProductCatalog.loadModels(),ProductCatalog.loadBodies(),DotScene.load(['A'])]);
      const done=[];
      const issues=[];
      for(let i=0;i<models.length;i+=8)await Promise.all(models.slice(i,i+8).map(async({family,model,task})=>{
        const check=(ok,label)=>{if(!ok)issues.push(model+' '+label)};
        const k=ProductCatalog.matchModel(family,model);
        const item=ProductCatalog.restore(DotScene.products,k);
        check(item.modelCode===model,'model');
        const o={k,id:1,x:0,y:0,e:0,f:0,turn:0};
        const reviewed=ProductCatalog.reviewedArt(k);
        const views=await Promise.all([0,1,2,3].map(async turn=>{
          const pose={...o,turn,f:+(turn===1||turn===3)};
          for(let j=0;!reviewed&&j<120&&!DotScene.storedSprite(pose);j++)await new Promise(r=>setTimeout(r,30));
          const sprite=DotScene.place('A','pink',pose).s;
          check(sprite&&(reviewed?sprite.reviewed:DotScene.storedSprite(pose)===sprite),'pose '+turn);
          return sprite;
        }));
        const s=views[0];
        const action={냉장고:'fridge',TV:'tv-on',모니터:'monitor-on',세탁기:'washer',건조기:'washer',
          에어컨:'air-cool',공기청정기:'air-clean',제습기:'dehumid-auto',가습기:'humidify',로봇청소기:'robot_vacuum'}[family];
        if(!action){
          check(family==='센서'||RoomShop.switchGangs(k)===2,'control');
          done.push(model);return;
        }
        const canvas=document.createElement('canvas');
        canvas.width=s.w+80;canvas.height=s.h+84;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        for(const flip of [0,1]){
          function frame(mode,time=610){
            ctx.clearRect(0,0,canvas.width,canvas.height);ctx.save();ctx.translate(40,42);
            ctx.drawImage(flip?s.flipped:s.im,0,0);
            const reaction=mode==='fridge'?{itemId:1,kind:'fridge',progress:.24,once:.24,settle:1,directTap:true}:null;
            DotScene.drawEffects(ctx,{...o,turn:flip?3:0,f:flip},s,{time,tv:mode==='monitor-on'?1:null,
              appliances:{1:reaction?null:mode},reaction},40,42);
            ctx.restore();
            return new Uint32Array(ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer);
          }
          const idle=frame(),on=frame(action),changed=(v,i)=>idle[i]!==v;
          const at=(x,y)=>(42+y)*canvas.width+40+(flip?s.w-1-x:x);
          check(on.some(changed)&&!frame().some(changed),'action/reset');
          if(action==='washer'||action==='monitor-on'||action==='tv-on'){
            if(action==='washer')check(s.cycleLight,'cycle light');
            for(const t of [0,160,320,480,640,800]){
              const pixels=frame(action,t);
              check(!pixels.some((v,j)=>changed(v,j)&&!(idle[j]>>>24)),'spill '+t);
            }
            check(frame(action,0).some((v,j)=>v!==on[j]),'motion');
          }
          if(task==='손잡이와 회전축'||task==='손잡이 위치'){
            const rightGrip=task==='손잡이 위치'||['X322GB8SK','Y322GB3SK','Y322GP3SK','Y322GY3SK'].includes(model);
            check(s.fridgeDoors[0][6]===(rightGrip?'left':'right'),'hinge');
            check(idle[at(15,82)]!==on[at(15,82)],'full opening');
          }
          if(model==='Y321MW3S'){
            check(s.fridgeDoors[0][6]==='left'&&s.doorEdge[0]===28,'left hinge');
            check(idle[at(8,34)]===idle[at(16,34)]&&idle[at(28,60)]!==idle[at(16,60)],'right grip');
            check((idle[at(16,60)]&255)>240&&on[at(28,60)]!==idle[at(28,60)],'white door opens');
          }
          if(model==='FX25ENRF'){
            check(s.drumCenter.join() === '15,40','raised drum');
            check(idle[at(14,57)]!==idle[at(14,59)]&&idle[at(14,62)]!==idle[at(14,60)],'drawer and pull');
            for(let x=4;x<=24;x++)for(let y=52;y<=61;y++){
              const j=at(x,y+((x-4)>>1));
              check(idle[j]===on[j],'stationary pedestal');
            }
          }
          if(task==='칸 높이'){
            const cut=s.doorEdge[1];
            check(cut<65&&on[at(12,cut+10)]===idle[at(12,cut+10)],'divider');
          }
          if(task.startsWith('천장형')){
            check(s.ceilingVent===(task.endsWith('원형')?'round':'square'),'vent style');
            const [x,y]=s.outlet;
            check(on[at(x,y)]===idle[at(x,y)],'intake');
            for(const a of [-1,1])for(const b of [-1,1]){
              check(on.some((v,j)=>changed(v,j)&&(j%canvas.width-at(x,y)%canvas.width)*a>1&&
                (Math.floor(j/canvas.width)-42-y)*b>0),'four sides');
            }
          }
          if(action==='air-clean'&&task!=='본체 타공'){
            const [x,y]=s.statusLight,idx=at(x,y);
            check(idle[idx]>>>24,'control surface');
            const rgb=arr=>Array.from(new Uint8Array(arr.buffer,idx*4,3)).join(',');
            check(rgb(on)==='0,234,131'&&rgb(frame('air-quiet'))==='37,131,255','mode LED');
          }
        }
        done.push(model);
      }));
      return {done,issues:[...new Set(issues)]};
    },{models});
    assert.deepEqual(checked.issues,[]);
    assert.equal(new Set(checked.done).size,334);
    assert.deepEqual(errors,[]);
    console.log('PASS P2/P3 + follow-up · 334 models, 4 directions, mirrored effects and reset');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
