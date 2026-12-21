// Exercise the same stored sprites and effects as the room without the retired gallery controls.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const withServer=require('./member-server.cjs');
const models={
  "무선청소기": [
    "A720WC",
    "A527HC",
    "A720HC",
    "A720TC",
    "A727WC",
    "A520HC",
    "A520WC",
    "A527WC",
    "A730WC",
    "AS720WA",
    "AS520HA",
    "AS527HA",
    "AS527WA",
    "AS520WA",
    "AS9000YR",
    "A916BM",
    "AS920CWD",
    "AS927CWD",
    "AS9000HR",
    "AS9000WR",
    "A912PM",
    "AS9202WD",
    "AS9272WD",
    "AS9201IB",
    "AS9200BA",
    "AS9271IB",
    "AS9201WC",
    "A9370IK",
    "A9370VK",
    "A9470SHK",
    "A9370SK",
    "A9570SK",
    "A9570VK",
    "A978VA",
    "A938RA",
    "A9MASTER2X",
    "A9100S",
    "A9200I",
    "A9300IK",
    "A9300SK",
    "A9400SK",
    "A9470IK",
    "A9500IK",
    "A9500SK",
    "A9570IK",
    "A9570PK",
    "A9571IGKT",
    "A9700BPK",
    "A9700IK",
    "A9700SK",
    "A9700VK",
    "A9400IK",
    "A9470IHK"
  ],
  "세탁기": [
    "WA2323EGZNR",
    "WA2323EGZN",
    "FH25ES",
    "F21VDAPX",
    "FX24GSG",
    "T15DU"
  ],
  "에어컨": [
    "PQ08FDBAN",
    "PQ08FDWAN",
    "PQ08FDWBN"
  ],
  "모니터": [
    "27MN430HW",
    "27UP650K",
    "27UP850K",
    "32UN550",
    "32UP830K"
  ],
  "공기청정기": [
    "AS101DSS0",
    "AS062PRHAT",
    "AS064PCBAR",
    "AS201NGFA",
    "AS351NNFA",
    "AS062PWHYR",
    "AS062PYHRR",
    "AS062PYHRT",
    "AS062PYHWR",
    "AS062PYHWT",
    "AS063PWGCT",
    "AS190DGPA",
    "AS191DNPR",
    "AS191DRPA",
    "AS300DGPA",
    "AS301DNPR",
    "AS301DRPA",
    "AS301DWFR"
  ],
  "가습기": [
    "HW300DBL"
  ],
  "냉장고": [
    "Z330MPSF21",
    "Z330MQQF21",
    "Z339MHHF21",
    "Z339MRRF21",
    "B147S",
    "B471W32",
    "B501S52",
    "B501W32",
    "B600S51",
    "D605MPS52",
    "M300S",
    "Z330MPSF11",
    "Z339MEEF11",
    "Z339MPSF11",
    "Z339MPSF21"
  ],
  "로봇청소기": [
    "M970P",
    "M970S",
    "M970V",
    "R560BL"
  ]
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
    const checked=await page.evaluate(async({models})=>{
      await Promise.all([ProductCatalog.loadModels(),ProductCatalog.loadBodies(),DotScene.load(['A'])]);
      const done=[];
      for(const [family,list] of Object.entries(models))for(const model of list){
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
        function frame(action,flip=0){
          ctx.clearRect(0,0,canvas.width,canvas.height);ctx.save();ctx.translate(40,42);
          ctx.drawImage(flip?s.flipped:s.im,0,0);
          const react=['fridge','vacuum'].includes(action);
          const reaction=react?{itemId:1,kind:action,progress:.24,once:.24,settle:1,directTap:true}:null;
          DotScene.drawEffects(ctx,{...o,f:flip},s,{time:610,appliances:{1:react?null:action},
            tv:action==='monitor-on'?1:null,reaction},40,42);
          ctx.restore();
          return new Uint32Array(ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer);
        }
        const action=({냉장고:'fridge',모니터:'monitor-on',공기청정기:'air-clean',로봇청소기:'robot_vacuum',
          에어컨:'air-cool',가습기:'humidify',세탁기:'washer',무선청소기:'vacuum'})[family];
        const idle=frame(),on=frame(action),changed=(v,i)=>v!==idle[i];
        check(on.some(changed)&&!frame().some(changed),'action/reset');
        if(family==='냉장고'){
          check(s.wideSwing&&s.reviewed&&s.fridgeDoors.every(d=>d[6]==='right'),'right swing');
          const hinge=Math.max(...s.fridgeDoors.map(d=>d[3]));
          check(on.some((v,i)=>changed(v,i)&&i%canvas.width>40+hinge+2),'door lining width');
        }else if(family==='무선청소기'){
          check(s.motorMarks&&rear.motorMarks,'motor outlines');
          const [l,r,y]=s.motorMarks;
          for(const f of [0,1]){
            const off=frame(null,f),running=frame(action,f);
            for(const x of [l-4,r+3]){
              const i=(42+y)*canvas.width+40+(f?s.w-1-x:x);
              check(off[i]!==running[i]&&!(off[i]>>>24),'motor vibration');
            }
          }
        }else if(family==='모니터'){
          check(s.glass&&!on.some((v,i)=>changed(v,i)&&!(idle[i]>>>24)),'screen overflow');
          for(const part of [s,rear]){
            const base=part.pixels.slice(4*part.w*(part.h-15));
            check(new Uint32Array(base.buffer).filter(v=>v>>>24).length>=65,'stand');
          }
        }else if(family==='에어컨'){
          check(s.upperVent&&s.outlet.join(',')==='18,10','upper vent');
          for(const mode of ['air-cool','air-dry','air-fan']){
            check(frame(mode).some((v,i)=>changed(v,i)&&i<canvas.width*46),'air above vent');
          }
        }else if(family==='세탁기'){
          if(model.startsWith('WA')){
            const rgb=y=>rear.pixels.slice(4*(rear.w*y+16),4*(rear.w*y+16)+3);
            check(rgb(86)[0]>rgb(86)[2]&&rgb(32)[1]>rgb(32)[0],'two-tone rear');
          }else{
            const [x,y,r,g,b]=({
              T15DU:[28,9,170,218,226],FX24GSG:[19,23,123,200,214],
              FH25ES:[10,55,93,87,98],F21VDAPX:[12,70,40,37,52]
            })[model];
            check([r,g,b].every((v,i)=>s.pixels[4*(y*s.w+x)+i]===v),'panel or drawer detail');
          }
        }else{
          const colors=new Set(new Uint32Array(rear.pixels.buffer).filter(v=>v>>>24));
          check(colors.size>=7,'rear details');
        }
        done.push(model);
      }
      return done;
    },{models});
    assert.equal(new Set(checked).size,105);
    assert.deepEqual(errors,[]);
    console.log('PASS 105 catalog models · four poses, details, effects and reset');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
