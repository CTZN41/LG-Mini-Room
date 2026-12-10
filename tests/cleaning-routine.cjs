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
      const join=await p.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},
        data:{username:'clean-'+width,password:'123456',name:'청소',nickname:'검수'}});
      assert.equal(join.status(),201);
      const {id:owner}=await join.json();
      const state=await require('./support/placed-routine-devices.cjs')(base,p.context(),owner,[
        ['robot','로봇청소기','R560BL1'],['purifier','공기청정기','AS206NGHA']
      ]);
      const before=JSON.stringify(state);
      const actions=[{actionId:'step-0',operation:'robot-clean',label:'청소 시작',kind:'robot_vacuum',required:true}];
      const bindings={'step-0':'camera-unit:R560BL1'};
      if(withPurifier){
        actions.push({actionId:'step-1',operation:'air-clean',label:'자동 청정',kind:'purifier',required:true});
        bindings['step-1']='camera-unit:AS206NGHA';
      }
      const record={templateId:'custom-clean',anchorId:'my-room',custom:true,personal:true,name:'청소 시간',
        actions,bindings,condition:{},exclusions:{}};
      state.savedRoutines=[record];
      state.equippedRoutines={my:{templateId:record.templateId,anchorId:record.anchorId}};
      const saved=await p.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},
        data:{owner,key:'lg-miniroom.state',before,value:JSON.stringify(state)}});
      assert.ok(saved.ok(),await saved.text());
      async function scene(frame){
        await frame.waitForFunction(()=>window.cleaningFrame?.appliances[1]==='robot_vacuum');
        assert.deepEqual(await frame.evaluate(()=>cleaningFrame.appliances),withPurifier?{1:'robot_vacuum',2:'air-clean'}:{1:'robot_vacuum'});
        if(reducedMotion==='reduce')assert.equal(await frame.evaluate(()=>cleaningFrame.movingUnits.size),0);
        else await frame.waitForFunction(()=>window.cleaningFrame?.movingUnits.has(1));
      }
      await p.goto(base+'/miniroom/home?space=my');
      assert.ok(await p.locator('#homeRoutinePlay').isHidden());
      assert.deepEqual(commands,[]);
      await p.locator('#roomTab').tap();
      for(let pass=0;pass<2;pass++){
        await p.locator('#roomListItems').getByRole('button',{name:/청소 시간/}).tap();
        await p.locator('#inventoryRoutineDetail').getByRole('button',{name:'실행',exact:true}).tap();
        await scene(p);
        await p.getByRole('button',{name:'나가기',exact:true}).first().tap();
        await p.locator('#roomListItems').getByRole('button',{name:'청소 시간',exact:true}).waitFor();
        assert.ok(await p.locator('#runResults').isHidden());
        if(!pass)await p.reload();
      }
      assert.deepEqual(errors,[]);
      await p.context().close();
      console.log('PASS',width,height,reducedMotion,'my home without playback, saved device IDs, stop and reload');
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
