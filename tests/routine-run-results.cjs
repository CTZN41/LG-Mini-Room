const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const tapItem=require('./support/tap-room-item.cjs');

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
      const state={schemaVersion:1,revision:1,dreamLayout:{},myLayout:{'light-slot':light},myFixtureId:'sample-home-v1',
        registeredTvIds:['my-tv-1',tv],collection:[],savedRoutines:[record]};
      const placements=[
        {id:1,k:'sofa',x:46,y:26,routineIds:['movie-night'],turn:1,f:1,e:0},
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
      const manage=async()=>{await page.locator('#more').tap();await page.locator('#myRoomRoutines').tap()};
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
      await line('침실 TV','동작 확인');await line('거실 조명','응답 대기');await line('커튼','제외');
      release();await line('거실 조명','동작 확인');
      assert.deepEqual(calls.map(d=>d.deviceId).sort(),[tv,light].sort());
      assert.equal((await readings()).find(d=>d.deviceId===tv).power,'on');
      await tap('재생 종료');
      assert.equal(await results.count(),0);
      // The sofa uses the same saved record and can show a failure alongside a success.
      await tapItem(page,1,'lg-miniroom.dot.my');await page.locator('#sofaRoutines[open]').waitFor();
      lightMode='failed';await tap('영화 보기');
      await line('침실 TV','동작 확인');await line('거실 조명','실패 · 시험 기기 응답 실패');
      assert.equal(calls.length,4);await tap('재생 종료');await tap('닫기');
      lightMode='offline';await manage();await tap('영화 보기');await line('거실 조명','응답 확인 불가');
      assert.equal(calls.length,6);assert.ok(calls.every(c=>[light,tv].includes(c.deviceId)));
      // A late response must not reopen a finished run.
      await tap('재생 종료');
      let finishOld;
      const oldReply=new Promise(resolve=>{finishOld=resolve});
      await page.route(endpoint,async route=>{
        const data=route.request().postDataJSON();
        if(data.deviceId!==light)return route.fallback();
        await oldReply;
        return route.fulfill({json:{...data,status:'confirmed'}});
      });
      await manage();await tap('영화 보기');await line('침실 TV','동작 확인');await line('거실 조명','응답 대기');
      await tap('재생 종료');
      const delayed=page.waitForResponse(r=>r.url()===endpoint&&r.request().postDataJSON().deviceId===light);
      finishOld();await delayed;
      await page.unroute(endpoint);
      assert.equal(await results.count(),0);
      const mismatch=await post('demo-routine-step',{owner,templateId:'movie-night',actionId:'tv-on',operation:'tv-on',deviceId:'my-tv-1'});
      assert.equal((await mismatch.json()).status,'failed');
      assert.deepEqual(errors,[]);await page.context().close();
      console.log('PASS',width,height,'preview sends zero, selected TV, partial/delayed/failed/unknown responses, exclusions, shelf/sofa, demo state readback');
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
