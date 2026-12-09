const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const home={latitude:37.5,longitude:127};
    const away={latitude:37.52,longitude:127};
    const {zone}=await import('../public/routine-location.mjs');
    assert.equal(zone(home,{...home,accuracy:10}),'inside');
    assert.equal(zone(home,{...away,accuracy:10}),'outside');
    assert.equal(zone(home,{...home,accuracy:550}),null);
    const ctx=await browser.newContext({isMobile:true,hasTouch:true,viewport:{width:360,height:780},permissions:['geolocation'],geolocation:{...away,accuracy:5}});
    const p=await ctx.newPage();p.setDefaultTimeout(10000);
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>{
      window.locationSamples=[];
      window.locationCalls={query:0,watch:0,location:0};
      const permissions=navigator.permissions,query=permissions.query.bind(permissions);
      permissions.query=descriptor=>{
        if(descriptor.name!=='geolocation')return query(descriptor);
        window.locationCalls.query++;
        const mode=sessionStorage.getItem('test-location-permission');
        return mode==='unsupported'?Promise.reject(new Error('not supported')):mode?Promise.resolve({state:mode}):query(descriptor);
      };
      const geo=navigator.geolocation,watch=geo.watchPosition.bind(geo),locate=geo.getCurrentPosition.bind(geo);
      geo.getCurrentPosition=(...args)=>{window.locationCalls.location++;return locate(...args)};
      geo.watchPosition=(success,error,options)=>{
        window.locationCalls.watch++;
        return watch(position=>{
          window.locationSamples.push(position.coords.latitude);success(position);
        },error,options);
      };
    });
    await join(p,base,'location-test');
    const api=base+'/api/members/';
    const owner=(await (await p.request.get(api+'me')).json()).user.id;
    async function post(path,data){
      const res=await p.request.post(api+path,{headers:{'X-Miniroom':'1'},data:{owner,...data}});
      assert.ok(res.ok(),await res.text());
    }
    const code='55LX1QKNA',deviceId='camera-unit:'+code;
    const key='lg-miniroom.state';
    await post('save',{key,before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[],savedRoutines:[],dreamLayout:{},myLayout:{},cameraAppliances:[{modelCode:code,displayName:'거실 TV',category:'TV'}]})});
    await post('save',{key:'lg-miniroom.dot.my',before:null,value:JSON.stringify({room:'A',theme:'pink',layouts:{A:[{id:1,k:'catalog:tv:'+code,deviceId,x:12,y:12,f:0,e:0}]}})});
    const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
    await p.goto(base+'/editor?space=my');
    await p.locator('#roomListAll').tap();
    for(const [event,name] of [['arrival','귀가 TV'],['departure','외출 TV']]){
      await button(p,'＋ 추가').tap();await button(p,'직접 만들기').tap();
      const form=p.locator('#dexPersonal');
      await form.getByLabel('루틴 이름').fill(name);
      await form.getByLabel('시작 방식').selectOption(event);
      const settings=form.getByRole('link',{name:'집 위치 설정'});
      assert.equal(await settings.getAttribute('href'),'/members#profile');
      assert.ok((await settings.boundingBox()).height>=44);
      assert.equal(await settings.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 137, 181)');
      await form.getByLabel('가전',{exact:true}).selectOption(deviceId);
      if(event==='arrival'){
        await button(form,'내 루틴에 저장').tap();
        await form.getByText('설정에서 집 위치를 먼저 저장해 주세요.').waitFor();
        await post('home-location',{home});
      }
      await button(form,'내 루틴에 저장').tap();
      await form.waitFor({state:'hidden'});
    }
    await p.reload();
    await p.locator('#roomListAll').tap();
    await p.getByText('귀가 · 집 반경 500m',{exact:true}).waitFor();
    await p.getByText('외출 · 집 반경 500m',{exact:true}).waitFor();
    if(process.env.MINIROOM_SHELF_SCREENSHOT)await p.screenshot({path:process.env.MINIROOM_SHELF_SCREENSHOT});
    const stored=await p.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.state')).savedRoutines);
    assert.deepEqual(stored.map(r=>r.condition.event),['arrival','departure']);
    assert(stored.every(r=>!r.demoSchedule));
    const results=p.locator('#runResults');
    await p.waitForFunction(lat=>window.locationSamples.includes(lat),away.latitude);
    assert(await results.isHidden());
    for(const [point,event] of [[home,'귀가'],[away,'외출']]){
      await ctx.setGeolocation({...point,accuracy:5});
      await results.waitFor();
      await results.getByText(/TV/).first().waitFor();
      await button(p,'나가기').tap();await results.waitFor({state:'hidden'});
      await ctx.setGeolocation({...point,accuracy:6});
      await p.waitForTimeout(350);
      assert(await results.isHidden(),event+' 위치 반복으로 중복 실행');
    }
    for(const permission of ['prompt','denied','unsupported','prompt']){
      await p.evaluate(state=>sessionStorage.setItem('test-location-permission',state),permission);
      await p.reload();
      await p.waitForFunction(()=>window.locationCalls.query>0);
      await p.locator('#roomListAll').tap();
      assert.deepEqual(await p.evaluate(({locationCalls:{watch,location}}=window)=>({watch,location})),{watch:0,location:0});
    }
    assert.deepEqual(errors,[]);
    console.log('PASS 360×780 집 미등록, 귀가·외출 저장/복원, 첫 위치 대기, 양방향 경계 통과, 중복 방지, 미허용 브라우저의 입장 팝업 없음');
  } finally {await browser.close();}
}).catch(e=>{console.error(e);process.exitCode=1});
