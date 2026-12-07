const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height,reducedMotion,withPurifier] of [[390,844,'no-preference',true],[320,568,'reduce',false]]){
      const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,reducedMotion});
      p.setDefaultTimeout(15000);
      const errors=[],commands=[];
      p.on('pageerror',e=>errors.push(e.message));
      p.on('request',r=>{if(r.url().includes('/demo-routine-step'))commands.push(r.url())});
      await p.addInitScript(()=>{
        document.addEventListener('DOMContentLoaded',()=>{
          if(typeof DotScene==='undefined')return;
          const paint=DotScene.paint;
          DotScene.paint=function(ctx,room,tone,items,selected,frame){
            window.cleaningFrame=frame;
            return paint.apply(this,arguments);
          };
        });
      });
      const items=[
        {id:1,k:'catalog:robot:R560BL1',x:45,y:8,deviceId:'robot-a'},
        {id:2,k:'catalog:robot:R560BL1',x:16,y:19,deviceId:'robot-b'},
        {id:3,k:'catalog:purifier:AS206NGHA',x:5,y:40,deviceId:'purifier'}
      ];
      await p.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'thinq',devices:items.map(o=>({
        id:o.deviceId,name:o.deviceId,category:o.id===3?'공기청정기':'로봇청소기',modelCode:o.k.split(':')[2]
      }))}}));
      const api=(path,data)=>p.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data});
      const join=await api('join',{username:'clean-'+width,password:'123456',name:'청소',nickname:'검수'});
      assert.equal(join.status(),201);
      const {id:owner}=await join.json();
      const record={templateId:'cleaning-time',anchorId:'robot_vacuum',
        bindings:{'robot-clean':'robot-b',...(withPurifier?{'air-clean':'purifier'}:{})},exclusions:withPurifier?{}:{'air-clean':true}};
      const layout={layoutVersion:1,room:'A',woodRooms:['A'],theme:'pink',layouts:{A:items.map(o=>({...o,e:0,f:0}))}};
      for(const [key,value] of Object.entries({
        'lg-miniroom.state.thinq':{schemaVersion:1,revision:1,collection:[],dreamLayout:{},myLayout:{},
          savedRoutines:[record],equippedRoutines:{my:{templateId:record.templateId,anchorId:record.anchorId}}},
        'lg-miniroom.dot.my.thinq':layout
      }))assert.equal((await api('save',{owner,key,before:null,value:JSON.stringify(value)})).status(),200);
      async function scene(frame){
        await frame.waitForFunction(()=>window.cleaningFrame?.appliances[2]==='robot_vacuum');
        assert.deepEqual(await frame.evaluate(()=>cleaningFrame.appliances),withPurifier?{2:'robot_vacuum',3:'purifier'}:{2:'robot_vacuum'});
        if(reducedMotion==='reduce')assert.equal(await frame.evaluate(()=>cleaningFrame.movingUnits.size),0);
        else await frame.waitForFunction(()=>window.cleaningFrame?.movingUnits.has(2));
      }
      await p.goto(base+'/miniroom/home?space=my');
      const play=p.locator('#homeRoutinePlay'),canvas=p.locator('.home-routine-scene');
      await play.tap();await canvas.waitFor();
      const frame=p.frames().find(f=>f.url().includes('playEquipped=1'));
      await scene(frame);
      assert.ok(await canvas.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v>0)));
      await play.tap();assert.equal(await canvas.count(),0);
      await p.locator('#roomImage').waitFor();
      await play.tap();await p.locator('[data-space=dream][aria-pressed]').tap();
      assert.ok(await play.isHidden());assert.equal(await canvas.count(),0);
      assert.deepEqual(commands,[]);
      await p.locator('[data-space=my][aria-pressed]').tap();
      await p.locator('#roomTab').tap();
      for(let pass=0;pass<2;pass++){
        await p.locator('#roomListItems').getByRole('button',{name:/청소 시간/}).tap();
        await scene(p);
        await p.getByRole('button',{name:'재생 종료',exact:true}).first().tap();
        await p.waitForFunction(()=>window.cleaningFrame&&!Object.keys(cleaningFrame.appliances).length);
        if(!pass)await p.reload();
      }
      assert.deepEqual(errors,[]);
      await p.context().close();
      console.log('PASS',width,height,reducedMotion,'home playback, cancel, room switch, saved device IDs, stop and reload');
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
