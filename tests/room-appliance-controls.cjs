const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

const products=[
  ['ac','FQ16ET4HSN','에어컨',2,29],['fridge','B315DS11','냉장고',33,26],
  ['washer','FG19WNR','세탁기',43,4,'washer_fg19wnr'],['dryer','RD20ENEF','건조기',55,5],
  ['hub','HMAK4W','AI 홈 허브',46,45],['switch','TMCS2W4W','조명 스위치',28,0]
];
const client={ds:2,w:390,h:844};

withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[client.w,client.h]]){
      const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:client.ds});
      page.setDefaultTimeout(10000);
      const errors=[];page.on('pageerror',error=>errors.push(error.message));
      await join(page,base,'room-power-'+width);
      const {user}=await (await page.request.get(base+'/api/members/me')).json();
      const cameras=products.map(([,modelCode,category])=>({id:modelCode,modelCode,category,displayName:category}));
      const additional=[
        ['purifier','AS206NGHA','공기청정기',14,40,'air-clean'],
        ['humid','AW141YBW','가습기',30,45,'humidify'],
        ['dehumid','DQ203PCCA','제습기',48,31,'dehumid-auto'],
        ['robot','R560BL1','로봇청소기',18,50,'robot-pause']
      ];
      cameras.push(...additional.map(([,modelCode,category])=>({id:modelCode,modelCode,category,displayName:category})));
      const items=products.map(([family,code,,x,y,key],i)=>({id:i+1,k:key||'catalog:'+family+':'+code,
        deviceId:'camera-unit:'+code,x,y,f:0,e:0,...(family==='switch'?{links:[7,8]}:{})}));
      items.push({id:7,k:'wall_light',x:14,y:0,f:0,e:18},{id:8,k:'wall_light',x:49,y:0,f:0,e:18});
      items.push(...additional.map(([family,code,,x,y],i)=>({id:i+9,k:'catalog:'+family+':'+code,deviceId:'camera-unit:'+code,x,y,f:0,e:0})));
      const state={schemaVersion:1,revision:1,collection:items.slice(0,5).map(o=>o.k),cameraAppliances:cameras,dreamLayout:{},myLayout:{},savedRoutines:[]};
      const db=new DatabaseSync(file);
      try{
        const save=db.prepare('INSERT INTO saves(owner,key,value) VALUES(?,?,?)');
        save.run(user.id,'lg-miniroom.state',JSON.stringify(state));
        for(const key of ['lg-miniroom.dot.my','dotroom']){
          save.run(user.id,key,JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:items}}));
        }
      }finally{db.close()}
      const route=space=>base+'/editor?space='+space+'&app=thinq';
      async function tapItem(id,space='my'){
        await page.locator('#overview').waitFor();
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const points=await page.evaluate(({id,space})=>{
          const layout=JSON.parse(roomStorage.getItem(space==='my'?'lg-miniroom.dot.my':'dotroom'));
          const items=DotScene.sorted('A',layout.layouts.A.filter(o=>DotScene.products[o.k]));
          const item=items.find(o=>o.id===id);
          if(!item)throw Error('Product missing from scene '+id);
          const {x,y,s}=DotScene.place('A',layout.theme,item),cv=document.querySelector('#scene'),b=cv.getBoundingClientRect(),scale=b.width/cv.width;
          const points=[];
          for(let sy=3;sy<s.h-3;sy++)for(let sx=3;sx<s.w-3;sx++){
            if(![[0,0],[-2,0],[2,0],[0,-2],[0,2]].every(([dx,dy])=>DotScene.hits('A',layout.theme,items,x+sx+dx,y+sy+dy)[0]?.id===id))continue;
            const X=b.x+(x+sx+.5)*scale,Y=b.y+(y+sy+.5)*scale;
            if(document.querySelector('#view').contains(document.elementFromPoint(X,Y)))points.push({x:X,y:Y,
              center:Math.hypot((sx-s.w/2)/s.w,(sy-s.h/2)/s.h)});
          }
          return points.sort((a,b)=>a.center-b.center).filter((_,i)=>i%4===0).slice(0,6);
        },{id,space});
        const panel=page.locator('#living[data-panel=product]');
        for(const {x,y} of points){
          await page.touchscreen.tap(x,y);
          if(await panel.isVisible())return;
        }
        throw Error('Product panel did not open for '+id+' at '+width+'px ('+points.length+' tap points)');
      }
      const controls=page.locator('#lifeActions'),detail=page.locator('#lifeDetail');
      const button=name=>controls.getByRole('button',{name,exact:true});
      await page.goto(route('my'));
      await page.locator('body.personal-browse').waitFor();
      await tapItem(1);assert.equal(await detail.innerText(),'꺼짐');
      await button('켜기').tap();assert.equal(await detail.innerText(),'켜짐');
      await page.evaluate(()=>roomStorage.whenSynced());await page.reload();
      await page.locator('body.personal-browse').waitFor();await tapItem(1);
      assert.equal(await detail.innerText(),'켜짐');
      const sceneMode=controls.getByLabel('운전 모드',{exact:true});
      const layout=await controls.evaluate(actions=>{
        const heading=document.querySelector('#lifeTitle'),panel=actions.closest('#living');
        const [power,mode,routine,close]=actions.children;
        const bounds=node=>node.getBoundingClientRect();
        const panelBounds=bounds(panel),powerBounds=bounds(power),modeBounds=bounds(mode),closeBounds=bounds(close);
        return {
          title:Number.parseFloat(getComputedStyle(heading).fontSize),
          nestedScroll:panel.scrollHeight>panel.clientHeight+1,
          fillsWidth:Math.abs(powerBounds.left-bounds(actions).left)<1&&Math.abs(modeBounds.right-bounds(actions).right)<1,
          lastRowFits:closeBounds.bottom<=panelBounds.bottom,
          routineHeight:bounds(routine).height
        };
      });
      assert.ok(layout.title>=17&&layout.routineHeight>=46&&layout.fillsWidth&&layout.lastRowFits&&!layout.nestedScroll,JSON.stringify(layout));
      if(process.env.APPLIANCE_PANEL_SHOTS)await page.screenshot({path:process.env.APPLIANCE_PANEL_SHOTS+'/controls-'+width+'.png'});
      assert.deepEqual(await sceneMode.locator('option').evaluateAll(options=>options.slice(1).map(o=>o.textContent)),['냉방','제습','송풍']);
      await sceneMode.selectOption('air-dry');
      await page.evaluate(()=>roomStorage.whenSynced());await page.reload();await tapItem(1);
      assert.equal(await sceneMode.inputValue(),'air-dry');
      await button('끄기').tap();
      assert.equal(await sceneMode.inputValue(),'');
      assert.equal(await sceneMode.locator('option:checked').textContent(),'운전 모드 선택');
      for(const [id,label] of [[2,'전원 유지'],[3,'원격 시작은 본체에서 준비해 주세요.'],[4,'원격 시작은 본체에서 준비해 주세요.']]){
        await button('닫기').tap();await tapItem(id);
        assert.equal(await detail.innerText(),label,`${id}: ${await page.locator('#lifeTitle').innerText()}`);
        assert.equal(await button('켜기').count()+await button('끄기').count(),0);
        assert.equal(await sceneMode.count(),0);
      }
      for(const [index,device] of additional.slice(0,3).entries()){
        await button('닫기').tap();await tapItem(index+9);
        assert.deepEqual(await sceneMode.locator('option').evaluateAll(list=>list.slice(1).map(o=>o.value)),index===0?['air-clean','air-quiet']:[device[5]]);
        await sceneMode.selectOption(device[5]);
        assert.equal(await detail.innerText(),index===0?'켜짐 · 자동 청정':'켜짐');
        assert.equal(await sceneMode.inputValue(),device[5]);
        if(index===0){
          await sceneMode.selectOption('air-quiet');
          assert.equal(await detail.innerText(),'켜짐 · 취침');
          await button('끄기').tap();
          assert.equal(await detail.innerText(),'꺼짐');
          await button('켜기').tap();
          assert.equal(await sceneMode.inputValue(),'air-clean');
        }
      }
      await button('닫기').tap();await tapItem(12);
      if(await button('자동 청소').isVisible())await button('자동 청소').tap();
      await button('충전대로 복귀').tap();
      await button('자동 청소').waitFor();
      await button('닫기').tap();
      await tapItem(6);
      assert.match(await detail.innerText(),/1번 켜짐 · 2번 꺼짐/);
      await button('연결 조명 모두 켜기').tap();
      assert.match(await detail.innerText(),/1번 켜짐 · 2번 켜짐/);
      await button('닫기').tap();await tapItem(5);
      assert.match(await detail.innerText(),/연결 조명 2개/,await page.locator('#lifeTitle').innerText());
      await button('이 가전으로 루틴 만들기').tap();
      const editor=page.locator('#dexPersonal');
      const device=editor.getByRole('combobox',{name:'가전',exact:true});
      const op=editor.getByRole('combobox',{name:'동작',exact:true});
      assert.equal(await device.first().inputValue(),'camera-unit:HMAK4W');
      assert.deepEqual(await op.first().locator('option').evaluateAll(e=>e.map(o=>o.value)),['hub-lights-on','hub-lights-off']);
      const kinds=await device.first().locator('option').evaluateAll(e=>e.map(o=>o.value));
      assert.ok(!['camera-unit:B315DS11','camera-unit:FG19WNR','camera-unit:RD20ENEF'].some(id=>kinds.includes(id)));
      await op.first().selectOption('hub-lights-off');
      await editor.getByRole('button',{name:'동작 추가'}).tap();
      await device.last().selectOption('camera-unit:TMCS2W4W');
      await op.last().selectOption('switch-on');
      await editor.getByRole('button',{name:'동작 추가'}).tap();
      await device.last().selectOption('camera-unit:FQ16ET4HSN');
      assert.deepEqual(await op.last().locator('option').evaluateAll(options=>options.map(o=>o.value)),
        ['air-on','air-off','air-cool','air-dry','air-fan','air-timer-off']);
      await op.last().selectOption('air-fan');
      await editor.getByRole('button',{name:'동작 추가'}).tap();
      await device.last().selectOption('camera-unit:FQ16ET4HSN');
      await op.last().selectOption('air-timer-off');
      await editor.getByLabel('꺼짐 예약 (시간 후)').fill('2');
      for(const [,code,,,,operation] of additional){
        await editor.getByRole('button',{name:'동작 추가'}).tap();
        await device.last().selectOption('camera-unit:'+code);
        await op.last().selectOption(operation);
      }
      await editor.getByLabel('루틴 이름').fill('조명 동작 확인');
      await editor.getByLabel('시작 방식').selectOption('context');
      await editor.getByRole('button',{name:/정확한 한국 시각/}).tap();
      await editor.getByRole('button',{name:'확인',exact:true}).tap();
      await editor.getByRole('button',{name:'내 루틴에 저장'}).tap();
      await editor.waitFor({state:'hidden'}).catch(async error=>{
        throw Error(await editor.locator('output').innerText()||error.message);
      });
      const {savedRoutines}=await page.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.state')));
      assert.deepEqual(savedRoutines[0].actions.map(a=>a.operation),['hub-lights-off','switch-on','air-fan','air-timer-off',...additional.map(x=>x[5])]);
      assert.equal(savedRoutines[0].actions.find(step=>step.operation==='air-timer-off').value,2);
      await page.evaluate(()=>roomStorage.whenSynced());
      const dispatch=(step,deviceId,operation)=>page.request.post(base+'/api/members/demo-routine-step',{
        headers:{'X-Miniroom':'1'},data:{owner:user.id,templateId:savedRoutines[0].templateId,actionId:step.actionId,deviceId,operation}
      });
      for(const step of savedRoutines[0].actions){
        const result=await dispatch(step,savedRoutines[0].bindings[step.actionId],step.operation);
        assert.equal(result.status(),200);
        const dispatched=await result.json();
        assert.equal(dispatched.status,'confirmed');
        if(step.operation==='air-timer-off')assert.ok(Math.abs(dispatched.offAt-Date.now()-7200000)<5000);
      }
      const forged=await dispatch(savedRoutines[0].actions[0],'camera-unit:FG19WNR','wash-normal');
      assert.equal((await forged.json()).status,'failed');
      await page.goto(route('dream'));
      await page.locator('body.personal-browse').waitFor();
      await tapItem(1,'dream');assert.equal(await detail.innerText(),'꺼짐');
      assert.equal(await sceneMode.count(),0,'드림룸에서는 운전 모드를 선택하지 않음');
      await button('켜기').tap();assert.equal(await detail.innerText(),'켜짐');
      await page.clock.install();
      assert.equal(await sceneMode.count(),0,'켜진 드림룸 가전에도 모드 선택을 표시하지 않음');
      // An already scheduled timer still shows, can be cancelled, and expires after reload.
      const startTimer=async()=>{
        await page.evaluate(async()=>{
          const {setRoomOffAt}=await import('/state.js');
          setRoomOffAt('dream','catalog:ac:FQ16ET4HSN#camera-unit:FQ16ET4HSN',Date.now()+3600000);
          await roomStorage.whenSynced();
        });
        await page.reload();
        await tapItem(1,'dream');
      };
      await startTimer();assert.match(await detail.innerText(),/꺼짐 예약$/);
      await button('예약 해제').tap();assert.equal(await detail.innerText(),'켜짐');
      await startTimer();await page.evaluate(()=>roomStorage.whenSynced());
      await page.reload();await tapItem(1,'dream');assert.match(await detail.innerText(),/꺼짐 예약$/);
      await page.clock.fastForward(3600100);
      await page.waitForFunction(()=>document.querySelector('#lifeDetail').textContent==='꺼짐');
      await button('켜기').tap();assert.equal(await detail.innerText(),'켜짐');
      assert.deepEqual(errors,[]);
      await page.close();
      console.log('PASS '+width+'x'+height+' independent room power, linked hub and switch, and laundry safeguards');
    }
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
