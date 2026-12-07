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
      const light='my-light-1',tv='my-tv-2';
      const record={anchorId:'sofa',templateId:'movie-night',bindings:{'tv-on':tv,'light-dim':light},exclusions:{'curtain-close':'no_device'}};
      const desk={exclusions:{},templateId:'desk-air',name:'책상 공기 정리',custom:true,personal:true,
        actions:[{actionId:'screen',operation:'guide',family:'모니터',label:'작업 화면과 입력 확인',required:true},
          {actionId:'door',operation:'guide',family:'냉장고',label:'수납 후 냉장고 문 닫힘 확인',required:true},
          {actionId:'hub',operation:'guide',family:'AI홈허브',label:'허브에서 연결 기기 상태 확인',required:true},
          {actionId:'clean',operation:'air-clean',family:'공기청정기',label:'자동 청정',required:true}],
        bindings:{screen:'camera-unit:27U411A',door:'camera-unit:B315DS11',hub:'camera-unit:HMAK4W',clean:'camera-unit:AS065CWHA'},omitted:[]};
      const cameraAppliances=[{id:'monitor',modelCode:'27U411A',category:'모니터',displayName:'LG 모니터'},
        {id:'fridge',modelCode:'B315DS11',category:'냉장고',displayName:'LG 일반냉장고'},
        {id:'hub',modelCode:'HMAK4W',category:'AI 홈 허브',displayName:'LG ThinQ ON'},
        {id:'purifier',modelCode:'AS065CWHA',category:'공기청정기',displayName:'LG 공기청정기'}];
      const state={schemaVersion:1,revision:1,dreamLayout:{},myLayout:{'light-slot':light},myFixtureId:'sample-home-v1',
        registeredTvIds:['my-tv-1',tv],collection:[],cameraAppliances,savedRoutines:[record,desk]};
      const placements=[
        {id:2,k:'catalog:tv:27LX6TPGA',x:10,y:12,deviceId:tv,f:0,e:0},
        {id:3,k:'floor_lamp',x:35,y:10,deviceId:light,f:0,e:0}];
      for(const [key,value] of Object.entries({'lg-miniroom.state':state,'lg-miniroom.dot.my':{layoutVersion:1,room:'A',theme:'pink',woodRooms:['A','B','C'],layouts:{A:placements}}}))
        assert.equal((await post('save',{owner,key,value:JSON.stringify(value),before:null})).status(),200);
      const calls=[],errors=[];
      page.on('request',r=>{if(r.url()===endpoint)calls.push(r.postDataJSON())});
      page.on('pageerror',e=>errors.push(e.message));
      const tap=name=>page.getByRole('button',{name,exact:true}).tap();
      const results=page.locator('#runResults:visible');
      const line=(name,value)=>results.locator('li').filter({hasText:name}).getByText(value,{exact:true}).waitFor();
      const readings=async()=>(await (await page.request.get(base+'/api/members/device-status')).json()).readings;
      const before=await readings();
      assert.equal(before.find(d=>d.deviceId===tv).power,'off');
      await page.goto(base+'/editor?app=thinq&space=my');
      const manage=async()=>{await page.locator('#roomListAll').tap()};
      await manage();await tap('연결 기기 변경');await tap('미리보기');
      await page.locator('#previewChanges:visible').waitFor();
      assert.equal(await results.count(),0);
      await tap('재생 종료');await page.reload();
      assert.equal(calls.length,0);assert.deepEqual(await readings(),before);
      let lightMode='hold',release;
      const gate=new Promise(resolve=>{release=resolve});
      await page.route(endpoint,async route=>{
        const data=route.request().postDataJSON();
        if(data.deviceId!==light)return route.continue();
        if(lightMode==='hold'){await gate;return route.continue()}
        if(lightMode==='offline')return route.abort('internetdisconnected');
        return route.fulfill({json:{...data,status:'failed',reason:'시험 기기 응답 실패'}});
      });
      await manage();await tap('영화 보기');
      await line('TV','동작 확인');await line('조명','응답 대기');await line('커튼','제외');
      assert.deepEqual(await results.locator('.result-family').allTextContents(),['TV','조명','커튼']);
      release();await line('조명','동작 확인');
      assert.deepEqual(calls.map(d=>d.deviceId).sort(),[tv,light].sort());
      assert.equal((await readings()).find(d=>d.deviceId===tv).power,'on');
      await tap('나가기');
      assert.equal(await results.count(),0);
      // The room's routine list uses the same saved record as the manager.
      lightMode='failed';await page.locator('#roomListItems').getByRole('button',{name:'영화 보기'}).tap();
      await line('TV','동작 확인');await line('조명','실패 · 시험 기기 응답 실패');
      assert.equal(calls.length,4);await tap('나가기');
      lightMode='offline';await manage();await tap('영화 보기');await line('조명','응답 확인 불가');
      assert.equal(calls.length,6);assert.ok(calls.every(c=>[light,tv].includes(c.deviceId)));
      // A late response must not reopen a finished run.
      await tap('나가기');
      let finishOld;
      const oldReply=new Promise(resolve=>{finishOld=resolve});
      await page.route(endpoint,async route=>{
        const data=route.request().postDataJSON();
        if(data.deviceId!==light)return route.fallback();
        await oldReply;
        return route.fulfill({json:{...data,status:'confirmed'}});
      });
      await manage();await tap('영화 보기');await line('TV','동작 확인');await line('조명','응답 대기');
      await tap('나가기');
      const delayed=page.waitForResponse(r=>r.url()===endpoint&&r.request().postDataJSON().deviceId===light);
      finishOld();await delayed;
      await page.unroute(endpoint);
      assert.equal(await results.count(),0);
      const mismatch=await post('demo-routine-step',{owner,templateId:'movie-night',actionId:'tv-on',operation:'tv-on',deviceId:'my-tv-1'});
      assert.equal((await mismatch.json()).status,'failed');
      await page.locator('#roomListItems').getByRole('button',{name:'책상 공기 정리'}).tap();
      assert.deepEqual(await results.locator('.result-family').allTextContents(),['모니터','냉장고','AI 홈 허브','공기청정기']);
      assert.equal(await results.locator('li').first().innerText(),'모니터 - 작업 화면과 입력 확인');await line('공기청정기','실패 · 이 기기의 동작을 확인할 수 없어요');
      assert.equal(await results.locator('li').nth(1).innerText(),'냉장고 - 수납 후 문 닫힘 확인');
      assert.equal(await results.locator('li').nth(2).innerText(),'AI 홈 허브 - 연결 기기 상태 확인');
      assert.doesNotMatch(await results.innerText(),/직접 확인|미배치/);
      await tap('나가기');assert.equal(await results.count(),0);
      assert.deepEqual(errors,[]);await page.context().close();
      console.log('PASS',width,height,'preview sends zero, selected TV, partial/delayed/failed/unknown responses, exclusions, room list/manager and monitor/purifier families, demo state readback');
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
