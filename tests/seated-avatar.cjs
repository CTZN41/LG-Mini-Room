const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage();
    await join(page,base,'seated-avatar');
    await page.goto(base+'/editor?space=dream&app=thinq');
    await page.locator('body.personal-browse').waitFor();
    const results=await page.evaluate(async()=>{
      const M=DotScene,canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
      canvas.width=680;canvas.height=620;
      const people=['man','woman','neutral','person-buns','person-glasses','person-buzz','person-bowl','person-sleepy','person-sprout'];
      const seats=['art_01a','art_01b','art_01c','art_03d','art_08a','art_08b','sofa','chair','stool','bench','decor_stool'];
      const results=[];
      for(const key of people){
        await M.useCharacter(key);
        if(!M.isHuman())throw new Error(key);
        for(const k of seats)for(let turn=0;turn<4;turn++){
          const item={id:1,k,x:14,y:12,turn,f:turn%2,e:0},point=M.restPoint('A',item);
          const sample=fx=>{
            M.paint(ctx,'A','pink',[item],null,fx);
            return ctx.getImageData(Math.round(point.x)-11,Math.round(point.y)-24,23,31).data;
          };
          const empty=sample({cat:null,rest:null});
          const sitting=sample({cat:point,rest:{kind:'sit',heading:turn,itemId:1,point}});
          // Compare with an empty seat, independent of clothes, upholstery and room colours.
          const changed=(top,end)=>{
            let count=0;
            for(let i=(24+top)*23*4;i<(24+end)*23*4;i+=4){
              if(sitting[i]!==empty[i]||sitting[i+1]!==empty[i+1]||sitting[i+2]!==empty[i+2])count++;
            }
            return count;
          };
          results.push({key,k,turn,head:changed(-23,-9),hips:changed(-3,0),feet:changed(0,6)});
        }
      }
      return results;
    });
    for(const row of results){
      const description=JSON.stringify(row);
      assert.ok(row.head>20,description);
      if(row.turn===0||row.turn===3){
        assert.ok(row.hips>10&&row.feet>12,'Bent legs should extend past the contact point '+description);
      }else{
        assert.equal(row.feet,0,'Rear-facing feet should stay behind the seat edge '+description);
        if(['bench','stool','decor_stool'].includes(row.k))assert.ok(row.hips>10,description);
      }
    }
    console.log('PASS seated avatars across '+results.length+' character, seat and orientation combinations');
  }finally{await browser.close()}
});
