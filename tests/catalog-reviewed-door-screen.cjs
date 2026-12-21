// Verify the reviewed poses using the room renderer and a disposable member database.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const withServer=require('./member-server.cjs');
const targets=require('../scripts/catalog-door-screen-targets.json');
const models=Object.entries(targets).flatMap(([task,list])=>
  list.map(model=>({model,task,family:task==='display'?'TV':'냉장고'})));
assert.deepEqual(Object.values(targets).map(list=>list.length),[60,7,1]);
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
        const panel=task==='display',paired=task==='paired';
        check(item.body.shape===(panel?'tvFlat':paired?'side':'drawerThree'),'body');
        for(const [turn,s] of views.entries()){
          const flip=turn===1||turn===3,back=turn===1||turn===2;
          const canvas=document.createElement('canvas');
          canvas.width=s.w+80;canvas.height=s.h+84;
          const ctx=canvas.getContext('2d',{willReadFrequently:true});
          const at=(x,y)=>(42+y)*canvas.width+40+(flip?s.w-1-x:x);
          function frame(on,time=610){
            ctx.clearRect(0,0,canvas.width,canvas.height);
            ctx.save();ctx.translate(40,42);ctx.drawImage(flip?s.flipped:s.im,0,0);
            const reaction=on&&!panel?{itemId:1,kind:'fridge',progress:.24,once:.24,settle:1,directTap:true}:null;
            DotScene.drawEffects(ctx,{...o,turn,f:+flip},s,{time,appliances:{1:on&&panel?'tv-on':null},reaction},40,42);
            ctx.restore();
            return new Uint32Array(ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer);
          }
          const idle=frame(false),on=frame(true),changed=(v,i)=>v!==idle[i];
          check(idle.some(v=>v>>>24),'empty pose '+turn);
          check(on.some(changed)!==back&&!frame(false).some(changed),'direction / reset '+turn);
          if(back)continue;
          if(panel){
            const [x,y,w,h]=s.screen;
            check(item.body.detail==='stretch'&&Math.abs(w/h-58/9)<.1,'display ratio');
            check(frame(true,1150).some((v,i)=>v!==on[i]),'movie animation');
            let lit=0;
            for(let i=0;i<on.length;i++)if(changed(on[i],i)){
              const sx=i%canvas.width-40,dx=(flip?s.w-1-sx:sx)-x;
              const dy=Math.floor(i/canvas.width)-42-y-dx/2;
              check((idle[i]>>>24)&&dx>=0&&dx<w&&dy>=-1&&dy<=h,'bezel spill');
              lit++;
            }
            check(lit>=w*h*.9,'display coverage');
          }else{
            check(s.wideSwing&&s.reviewed&&s.fridgeDoors.length===(paired?2:1),'door count');
            for(const x of [10,25]){
              const dy=Math.floor((x-3)/2);
              const differs=y=>on[at(x,y+dy)]!==idle[at(x,y+dy)];
              check(differs(32),'upper cavity');
              check(differs(65)===paired&&differs(80)===paired,'lower compartment');
            }
            if(!paired){
              for(let x=16;x<=20;x++){
                const dy=Math.floor((x-3)/2);
                check(idle[at(x,38+dy)]===idle[at(10,41)],'upper seam');
              }
              check(s.fridgeDoors[0][6]==='right','hinge');
            }
          }
        }
        done.push(model);
      }
      return done;
    },{models});
    assert.equal(new Set(checked).size,68);
    assert.deepEqual(errors,[]);
    console.log('PASS 68 models · four poses, openings, drawer boundaries, playback and reset');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
