const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[390,844]]){
      const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
      page.setDefaultTimeout(14000);
      const endpoint=base+'/api/members/demo-routine-step';
      const post=(path,data)=>page.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data});
      const joined=await post('join',{name:'실행',nickname:'실행',username:'run-'+width,password:'123456'});
      assert.equal(joined.status(),201);
      const {id:owner}=await joined.json();
      const air='camera-unit:FQ16ET4HSN',purifier='camera-unit:AS206NGHA';
      const record={anchorId:'my-room',templateId:'auto-air',name:'거실 공기 정리',custom:true,personal:true,
        actions:[{actionId:'cool',operation:'air-cool',kind:'air',family:'에어컨',label:'냉방',value:24,required:true},
          {actionId:'clean',operation:'air-clean',kind:'purifier',family:'공기청정기',label:'자동 청정',required:true},
          {actionId:'lamp',operation:'light-on',kind:'light',family:'조명스위치',label:'조명 켜기',required:false}],
        bindings:{cool:air,clean:purifier},exclusions:{lamp:'no_device'}};
      const desk={...record,templateId:'desk-air',name:'책상 공기 정리',actions:[record.actions[1]],bindings:{clean:purifier},exclusions:{}};
      const state={schemaVersion:1,revision:1,dreamLayout:{},myLayout:{},myFixtureId:'sample-home-v1',collection:[],
        sampleDeviceIds:{tower_ac:air,puri_p:purifier},cameraAppliances:[
          {id:'ac',modelCode:'FQ16ET4HSN',category:'에어컨',displayName:'거실 에어컨'},
          {id:'purifier',modelCode:'AS206NGHA',category:'공기청정기',displayName:'거실 공기청정기'}],savedRoutines:[record,desk]};
      const placements=[{id:2,k:'catalog:ac:FQ16ET4HSN',x:10,y:12,deviceId:air,f:0,e:0},
        {id:3,k:'catalog:purifier:AS206NGHA',x:35,y:10,deviceId:purifier,f:0,e:0}];
      for(const [key,value] of Object.entries({'lg-miniroom.dot.my':{layoutVersion:1,room:'A',layouts:{A:placements}},'lg-miniroom.state':state})){
        const response=await post('save',{owner,key,value:JSON.stringify(value),before:null});
        assert.equal(response.status(),200,await response.text());
      }
      const calls=[],errors=[];
      page.on('request',r=>{if(r.url()===endpoint)calls.push(r.postDataJSON())});
      page.on('pageerror',e=>errors.push(e.message));
      const tap=name=>page.getByRole('button',{name,exact:true}).tap();
      const results=page.locator('#runResults:visible');
      const line=(name,value)=>results.locator('li').filter({hasText:name}).getByText(value,{exact:true}).waitFor();
      const blank=async name=>{
        const status=results.locator('li').filter({hasText:name}).locator('strong');
        await status.waitFor({state:'attached'});assert.equal(await status.textContent(),'');
      };
      const readings=async()=>(await (await page.request.get(base+'/api/members/device-status')).json()).readings;
      const before=await readings();
      assert.ok(!before.some(d=>d.deviceId===air));
      await page.goto(base+'/editor?app=thinq&space=my');
      const manage=async()=>{await page.locator('#roomListAll').tap()};
      await manage();
      await page.locator('[data-routine-id="auto-air"]').getByRole('button',{name:'상세'}).tap();
      await tap('내 설정');
      await page.locator('#dexPersonal:modal').waitFor();
      assert.equal(await results.count(),0);
      await tap('설정 닫기');await page.reload();
      assert.equal(calls.length,0);assert.deepEqual(await readings(),before);
      let lightMode='hold',release;
      const gate=new Promise(resolve=>{release=resolve});
      await page.route(endpoint,async route=>{
        const data=route.request().postDataJSON();
        if(data.deviceId!==purifier)return route.fulfill({json:{...data,source:'arduino',status:'confirmed',value:24}});
        if(lightMode==='hold'){await gate;return route.fulfill({json:{...data,source:'arduino',status:'confirmed'}})}
        if(lightMode==='offline')return route.abort('internetdisconnected');
        return route.fulfill({json:{...data,source:'arduino',status:'failed',reason:'시험 기기 응답 실패'}});
      });
      await manage();await tap('거실 공기 정리');
      await line('에어컨','성공');await blank('공기청정기');assert.equal(await results.getByText('조명스위치').count(),0);
      assert.deepEqual(await results.locator('.result-family').allTextContents(),['에어컨','공기청정기']);
      release();await line('공기청정기','성공');
      assert.deepEqual(calls.map(d=>d.deviceId).sort(),[air,purifier].sort());
      assert.deepEqual(await readings(),before);
      await tap('나가기');
      assert.equal(await results.count(),0);
      // The room's routine list uses the same saved record as the manager.
      lightMode='failed';await page.locator('#roomListItems').getByRole('button',{name:'거실 공기 정리'}).tap();
      await tap('실행');
      await line('에어컨','성공');await line('공기청정기','실패');
      assert.equal(calls.length,4);await tap('나가기');
      const offline=page.waitForEvent('requestfailed',req=>req.url()===endpoint);
      lightMode='offline';await manage();await tap('거실 공기 정리');await offline;await blank('공기청정기');
      assert.equal(calls.length,6);assert.ok(calls.every(c=>[purifier,air].includes(c.deviceId)));
      // A late response must not reopen a finished run.
      await tap('나가기');
      let finishOld;
      const oldReply=new Promise(resolve=>{finishOld=resolve});
      await page.route(endpoint,async route=>{
        const data=route.request().postDataJSON();
        if(data.deviceId!==purifier)return route.fallback();
        await oldReply;
        return route.fulfill({json:{...data,source:'arduino',status:'confirmed'}});
      });
      await manage();await tap('거실 공기 정리');await line('에어컨','성공');await blank('공기청정기');
      await tap('나가기');
      const delayed=page.waitForResponse(r=>r.url()===endpoint&&r.request().postDataJSON().deviceId===purifier);
      finishOld();await delayed;
      await page.unroute(endpoint);
      assert.equal(await results.count(),0);
      const mismatch=await post('demo-routine-step',{owner,templateId:'auto-air',actionId:'cool',operation:'air-cool',deviceId:'my-tv-1'});
      assert.equal((await mismatch.json()).status,'failed');
      const simulated=page.waitForResponse(r=>r.url()===endpoint);
      await page.locator('#roomListItems').getByRole('button',{name:'책상 공기 정리'}).tap();
      await tap('실행');
      assert.deepEqual(await results.locator('.result-family').allTextContents(),['공기청정기']);
      const simulatedResult=await (await simulated).json();assert.equal(simulatedResult.source,'simulation');
      await blank('공기청정기');
      assert.doesNotMatch(await results.innerText(),/직접 확인|문 닫힘|연결 기기 상태/);
      await tap('나가기');assert.equal(await results.count(),0);
      assert.deepEqual(errors,[]);await page.context().close();
      console.log('PASS',width,height,'matched hardware acknowledgements only, pending/offline/simulated results blank, exclusions and stale replies');
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
