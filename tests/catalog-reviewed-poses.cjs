// Exercise the same stored sprites and effects as the room without the retired gallery controls.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const withServer=require('./member-server.cjs');
const paired=['S834S20','S656P003','J816MEE172','J814MEE12','J814MHH12','J814MEE35','S834BP20',
  'S695SI34B','S715SI24B','S834PB35','S834MC35','J816MEE062','S834SS20'];
const models={
  냉장고:[...paired,'J826GBB142','J826MEE142','J826GBB442'],
  TV:['48LX1TKNB','65ART90EKPA'],센서:['TMSA2A4W','TMSTAA4W'],
  공기청정기:['AS062PRHYR','AS062PRHYT'],로봇청소기:['R958RA','R958DA','R958SA','R961IA','R969IA','RO971WA']
};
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
    const checked=await page.evaluate(async({paired,models})=>{
      await Promise.all([ProductCatalog.loadModels(),ProductCatalog.loadBodies(),DotScene.load(['A'])]);
      const done=[];
      for(const [family,list] of Object.entries(models))for(const model of list){
        const check=(ok,label)=>{if(!ok)throw Error(model+' '+label)};
        const k=ProductCatalog.matchModel(family,model);
        const item=ProductCatalog.restore(DotScene.products,k);
        check(item.modelCode===model,'model');
        const o={k,id:1,x:0,y:0,e:0,f:0,turn:0};
        for(const turn of [0,1,2,3]){
          const pose={...o,turn,f:+(turn===1||turn===3)};
          for(let j=0;j<120&&!DotScene.storedSprite(pose);j++)await new Promise(r=>setTimeout(r,30));
          const sprite=DotScene.storedSprite(pose);
          check(sprite&&DotScene.place('A','pink',pose).s===sprite,'pose '+turn);
        }
        const s=DotScene.storedSprite(o),rear=DotScene.storedSprite({...o,turn:2});
        const alpha=(sprite,x,y)=>sprite.pixels[4*(y*sprite.w+x)+3];
        if(family==='센서'){
          check(alpha(s,11,7)&&!alpha(s,4,7)&&alpha(s,4,11)&&alpha(s,18,11),'round rim');
        }else{
          const canvas=document.createElement('canvas');
          canvas.width=s.w+80;canvas.height=s.h+84;
          const ctx=canvas.getContext('2d',{willReadFrequently:true});
          function frame(action){
            ctx.clearRect(0,0,canvas.width,canvas.height);ctx.save();ctx.translate(40,42);ctx.drawImage(s.im,0,0);
            const reaction=action==='fridge'?{itemId:1,kind:action,progress:.24,once:.24,settle:1,directTap:true}:null;
            DotScene.drawEffects(ctx,o,s,{time:610,appliances:{1:action},reaction},40,42);
            ctx.restore();
            return new Uint32Array(ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer);
          }
          const idle=frame(),on=frame(({냉장고:'fridge',TV:'tv-on',공기청정기:'air-clean',로봇청소기:'robot_vacuum'})[family]);
          const changed=(v,i)=>v!==idle[i];
          check(on.some(changed)&&!frame().some(changed),'action/reset');
          if(family==='냉장고'){
            const full=paired.includes(model);
            check(s.reviewed&&s.fridgeDoors.length===2,'hinges');
            check(s.fridgeDoors.every(([x,t,b,u,v,d])=>x<u&&d<s.h&&((b-t>60)===full)&&((d-v>60)===full)),'door heights');
            const bottom=(42+78)*canvas.width+40+10;
            check((idle[bottom]!==on[bottom])===full,'lower compartment');
            if(!full){
              const window=model==='J826GBB442';
              check((item.body.detail==='windowWater')===window,'profile');
              check((s.pixels[4*(42*s.w+25)]<125)===window,'right panel');
            }
          }else if(family==='TV'){
            check(on.every((v,i)=>!changed(v,i)||(idle[i]>>>24)>80),'playback bounds');
            if(model==='65ART90EKPA')check(item.body.detail==='frame'&&!alpha(s,25,42)&&alpha(s,25,30),'fabric and open base');
            else check(item.body.detail==='lowStand'&&!alpha(s,17,55),'short stand');
          }else if(family==='공기청정기'){
            for(const a of [s,rear])check(alpha(a,5,7)&&!alpha(a,5,24)&&alpha(a,16,25),'table outline');
            check(frame('air-quiet').some((v,i)=>v!==on[i]),'sleep LED');
          }else{
            const colors=new Set(new Uint32Array(rear.pixels.buffer).filter(v=>v>>>24));
            check(colors.size>=7&&alpha(rear,4,7),'rear brush and body');
          }
        }
        done.push(model);
      }
      return done;
    },{paired,models});
    assert.equal(new Set(checked).size,28);
    assert.deepEqual(errors,[]);
    console.log('PASS 28 reviewed appliances · four poses, visible effects and reset');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
