// Exercise the same stored sprites and effects as the room without the retired gallery controls.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const withServer=require('./member-server.cjs');
const targets=require('../scripts/catalog-effects-targets.json');
const models=Object.entries(targets).flatMap(([task,groups])=>
  Object.entries(groups).flatMap(([family,list])=>list.map(model=>({family,model,task}))));
assert.deepEqual(Object.keys(targets).map(task=>models.filter(m=>m.task===task).length).sort((a,b)=>a-b),[18,59,81]);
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
      for(const {family,model,task} of models){
        const check=(ok,label)=>{if(!ok)throw Error(model+' '+label)};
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
        const [s,,rear]=views;
        const canvas=document.createElement('canvas');
        canvas.width=s.w+80;canvas.height=s.h+84;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        function frame(action,flip=0,time=610){
          ctx.clearRect(0,0,canvas.width,canvas.height);ctx.save();ctx.translate(40,42);
          ctx.drawImage(flip?s.flipped:s.im,0,0);
          const react=['fridge','vacuum'].includes(action);
          const reaction=react?{itemId:1,kind:action,progress:.24,once:.24,settle:1,directTap:true}:null;
          DotScene.drawEffects(ctx,{...o,f:flip},s,{time,appliances:{1:react?null:action},
            tv:action==='monitor-on'?1:null,reaction},40,42);
          ctx.restore();
          return new Uint32Array(ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer);
        }
        const action=({냉장고:'fridge',TV:'tv-on',공기청정기:'air-clean',건조기:'washer',
          에어컨:'air-cool',제습기:'dehumid-auto',세탁기:'washer',무선청소기:'vacuum'})[family];
        const idle=frame(),on=frame(action),changed=(v,i)=>v!==idle[i];
        check(on.some(changed)&&!frame().some(changed),'action/reset');
        if(task==='rear'){
          const colors=new Set(new Uint32Array(rear.pixels.buffer).filter(v=>v>>>24));
          check(colors.size>=6,'rear shading');
        }else if(family==='냉장고'){
          check(s.wideSwing&&s.reviewed&&s.fridgeDoors.every(d=>d[6]==='right'),'right swing');
          const hinge=Math.max(...s.fridgeDoors.map(d=>d[3]));
          check(on.some((v,i)=>changed(v,i)&&i%canvas.width>40+hinge+2),'door lining width');
        }else if(task==='motors'){
          check(s.motorMarks&&rear.motorMarks,'motor outlines');
          const [l,r,y]=s.motorMarks;
          for(const f of [0,1]){
            const off=frame(null,f),running=frame(action,f);
            for(const x of [l-4,r+3]){
              const i=(42+y)*canvas.width+40+(f?s.w-1-x:x);
              check(off[i]!==running[i]&&!(off[i]>>>24),'motor vibration');
            }
          }
        }else if(family==='세탁기'||family==='건조기'){
          check(s.cycleLight,'cycle indicator');
          for(let t=0;t<960;t+=160){
            const lit=frame(action,0,t);
            check(lit.some(changed)&&!lit.some((v,i)=>changed(v,i)&&!(idle[i]>>>24)),'detached cycle marks');
          }
        }else if(family==='공기청정기'){
          const [x,y]=s.statusLight;
          check(model==='FS064PGJA'?x===19&&y===60:x===34&&y===15,'control position');
          for(const f of [0,1]){
            const i=(42+y)*canvas.width+40+(f?s.w-1-x:x);
            check(frame(null,f)[i]>>>24,'control inside body');
            const rgb=mode=>Array.from(new Uint8Array(frame(mode,f).buffer,4*i,3)).join(',');
            check(rgb('air-clean')==='0,234,131'&&rgb('air-quiet')==='37,131,255','green/blue LED');
          }
        }else{
          check(s.ventStream&&s.outlet.join(',')==='21,14','vent');
          for(let x=18;x<=24;x+=3){
            const i=(42+14)*canvas.width+40+x;
            check(idle[i]>>>24&&changed(on[i],i),'stream connected');
          }
        }
        done.push(model);
      }
      return done;
    },{models});
    assert.equal(new Set(checked).size,158);
    assert.deepEqual(errors,[]);
    console.log('PASS 158 catalog models · four poses, details, effects and reset');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
