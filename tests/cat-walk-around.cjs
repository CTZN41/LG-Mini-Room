// When the cat walks to an appliance it goes around furniture and other appliances, never across them.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const headers={'X-Miniroom':'1'};
const fridge='catalog:fridge:M876GBC472',ac='catalog:ac:FQ16ET4HSN';

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[390,844],[320,568]]){
      const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
      const join=await (await context.request.post(base+'/api/members/join',{headers,data:{name:'길',nickname:'길',username:'walk'+width,password:'012345'}})).json();
      const state={schemaVersion:1,revision:1,collection:[fridge,ac],collectedAt:{},savedRoutines:[],dreamLayout:{},myLayout:{}};
      // The cat starts at the front of the room; the refrigerator stands between it and the air conditioner.
      const layout={layoutVersion:1,room:'A',theme:'pink',layouts:{A:[{id:1,k:fridge,x:24,y:22,f:0,e:0},{id:2,k:ac,x:28,y:6,f:0,e:0}]}};
      for(const [key,value] of [['lg-miniroom.state',state],['dotroom',layout]]){
        const saved=await context.request.post(base+'/api/members/save',{headers,data:{owner:join.id,key,before:null,value:JSON.stringify(value)}});
        assert.equal(saved.status(),200,key);
      }
      const page=await context.newPage();page.setDefaultTimeout(20000);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
        const paint=DotScene.paint;window.steps=[];
        DotScene.paint=function(...args){
          const frame=args[5];
          if(frame?.cat)window.lastCat={...frame.cat,walking:frame.walking};
          if(frame?.cat&&frame.walking)window.steps.push({gx:frame.cat.gx,gy:frame.cat.gy,x:frame.cat.x,y:frame.cat.y,id:frame.reaction?.itemId});
          return paint(...args);
        };
      }));
      await page.goto(base+'/editor?space=dream&app=thinq&homeAction=overview');
      await page.locator('body.room-overview').waitFor();await page.waitForTimeout(1500);
      // Tap the air conditioner.
      const point=await page.evaluate(()=>{
        const state=JSON.parse(roomStorage.getItem('dotroom')),items=state.layouts.A,item=items.find(o=>o.id===2),order=DotScene.sorted('A',items);
        const {x,y,s}=DotScene.place('A',state.theme,item),canvas=document.querySelector('#scene'),bounds=canvas.getBoundingClientRect();
        let best=null,score=Infinity;
        for(let dy=1;dy<s.h-1;dy+=2)for(let dx=1;dx<s.w-1;dx+=2){
          const dist=(dx-s.w/2)**2+(dy-s.h/2)**2;
          if(dist>=score||DotScene.hits('A',state.theme,order,x+dx,y+dy)[0]?.id!==2)continue;
          score=dist;best=[bounds.left+(x+dx+.5)*bounds.width/canvas.width,bounds.top+(y+dy+.5)*bounds.height/canvas.height];
        }
        return best;
      });
      assert.ok(point,'the air conditioner can be tapped');
      await page.evaluate(()=>{window.steps.length=0});
      await page.touchscreen.tap(point[0],point[1]);
      await page.waitForFunction(()=>window.steps.length>3);
      await page.waitForTimeout(1200);
      const steps=await page.evaluate(()=>window.steps);
      assert.ok(steps.length>6,'the walk was drawn: '+steps.length);
      // No frame of the walk is on the refrigerator's floor (with a little margin for the cat's body).
      const onFridge=steps.filter(s=>s.gx>24-1&&s.gx<24+15+1&&s.gy>22-1&&s.gy<22+11+1);
      assert.deepEqual(onFridge,[],'the cat never walks across the refrigerator');
      // It did have to detour: the straight line from the start to the end passes through the refrigerator.
      const first=steps[0],last=steps.at(-1);
      let crosses=false;
      for(let i=0;i<=40;i++){const x=first.gx+(last.gx-first.gx)*i/40,y=first.gy+(last.gy-first.gy)*i/40;if(x>24&&x<39&&y>22&&y<33)crosses=true}
      assert.ok(crosses,'the straight way is blocked, so the detour is a real one');
      // No sudden jumps: consecutive frames stay close together.
      let farthest=0;for(let i=1;i<steps.length;i++)farthest=Math.max(farthest,Math.hypot(steps[i].x-steps[i-1].x,steps[i].y-steps[i-1].y));
      assert.ok(farthest<40,'smooth movement, largest step '+farthest.toFixed(1)+'px');
      // Make a continuous wall across the room between spawn and the same AC.
      const wall=await page.evaluate(()=>{
        const sample={k:'stool',x:0,y:23,f:0,e:0};
        const {W}=DotScene.roomData('A'),{w,d}=DotScene.dims(sample);
        const items=[];
        for(let x=0;x+w<=W;x+=w)items.push({...sample,x,id:10+items.length});
        return {items,d,W,w};
      });
      const sealed={...layout,layouts:{A:[layout.layouts.A[1],...wall.items]}};
      // Close any remainder using a second row at the right edge.
      if(wall.W%wall.w)sealed.layouts.A.push({...wall.items.at(-1),x:wall.W-wall.w,y:23+wall.d,id:200});
      await page.evaluate(async layout=>{
        roomStorage.setItem('dotroom',JSON.stringify(layout));
        await roomStorage.whenSynced();
      },sealed);
      await page.reload();
      await page.locator('body.personal-browse').waitFor();
      await page.locator('#overview').tap();
      await page.locator('body.room-overview').waitFor();
      await require('./support/tap-room-item.cjs')(page,2,'dotroom');
      await page.waitForFunction(()=>window.steps.length>1);
      await page.waitForFunction(()=>window.lastCat&&!window.lastCat.walking);
      const stopped=await page.evaluate(()=>window.lastCat);
      const edge=23+wall.d+2.4;
      assert.ok(stopped.gy>=edge&&stopped.gy<edge+2,'stops on the closest reachable grid row: '+stopped.gy);
      assert.ok(await page.evaluate(edge=>steps.every(p=>p.gy>=edge),edge),'never crosses the barrier');
      await page.waitForTimeout(500);
      assert.deepEqual(await page.evaluate(()=>[lastCat.gx,lastCat.gy]),[stopped.gx,stopped.gy],'stays there after arrival');
      assert.deepEqual(errors,[]);
      await context.close();
      console.log('PASS cat detours around furniture and stops on reachable side of sealed wall',width,height,'frames',steps.length);
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
