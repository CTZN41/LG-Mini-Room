const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');

withServer(async (base, file) => {
  const browser = await chromium.launch({channel:'chrome'});
  const mobile = {viewport:{width:390,height:844},hasTouch:true,isMobile:true};
  const host = await browser.newContext(mobile), visitor = await browser.newContext(mobile);
  const headers = {'X-Miniroom':'1'};
  const post = (user, path, data) => user.request.post(base+'/api/members/'+path,{headers,data});
  const get = async path => {
    const res = await visitor.request.get(base+'/api/members/'+path);
    assert.equal(res.status(),200);return res.json();
  };
  async function join(ctx,username){
    const res=await post(ctx,'join',{username,name:username,nickname:username,password:'012345'});
    assert.equal(res.status(),201);return (await res.json()).id;
  }
  try {
    const owner=await join(host,'scene-owner'), user=await join(visitor,'scene-reader');
    const page=await visitor.newPage();
    page.setDefaultTimeout(10000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/inventory?space=my&app=thinq');
    await page.locator('[data-bag=routine]').tap();
    await page.locator('[data-mode=book]').tap();
    const buttons=page.locator('#bagRows [data-scene-id]');
    await buttons.first().waitFor();
    assert.deepEqual(await buttons.evaluateAll(nodes=>nodes.map(n=>n.dataset.sceneId)),['fresh-morning','hot-humid-comfort']);
    const sheet=page.locator('.book-sheet:modal');
    for(const id of ['fresh-morning','hot-humid-comfort']){
      const card=page.locator('[data-scene-id="'+id+'"]');
      assert.equal(await card.getAttribute('data-unlocked'),'false');await card.tap();
      await sheet.getByText(/수집한 에어컨과 공기청정기/).waitFor();
      await sheet.getByRole('button',{name:'닫기'}).tap();
    }
    assert.equal(await page.locator('#bookCount').innerText(),'루틴 수집 0/6');
    const discoveries=async()=>(await (await host.request.get(base+'/api/members/room?id='+user+'&space=dream')).json()).discoveries;
    assert.deepEqual(await discoveries(),[]);
    const makeRecord=(sceneId,condition,shareWeather)=>({
      templateId:'private-'+sceneId,sceneId,anchorId:'private-sofa',custom:true,name:'월수금 7:10 출근',
      actions:[{actionId:'a',operation:'air-on',label:'비밀 침실',required:true},{actionId:'b',operation:'purifier-on',required:false}],
      bindings:{a:'private-device-A',b:'private-device-B'},condition,shareWeather,location:'서울-비밀',history:['secret-run']
    });
    const wake=makeRecord('fresh-morning',{time:'07:10',days:'weekday',place:'비밀동'},false);
    const humid=makeRecord('hot-humid-comfort',{minTemp:28,minHumidity:70,humidity:91,lat:37.123},true);
    const state={schemaVersion:1,collection:[],revision:0,dreamLayout:{},myLayout:{},savedRoutines:[wake,humid]};
    let before=null;
    async function save(){
      const value=JSON.stringify(state);
      const res=await post(host,'save',{owner,key:'lg-miniroom.state',value,before});
      assert.ok(res.ok(),await res.text());before=value;
    }
    await save();
    const roomPath='room?space=my&id='+owner;
    await post(host,'profile',{owner,nickname:'주인',myPublic:true});
    const room=await get(roomPath);
    const [morning,weather]=room.recipes;
    assert.deepEqual(morning.steps,weather.steps);
    assert.equal(morning.timeBand,'아침');assert.equal(weather.timeBand,'시간 제한 없음');
    assert.equal(morning.name,'상쾌한 기상');assert.equal(weather.name,'덥고 습한 날의 쾌적 모드');
    assert.deepEqual(weather.weather,{minTemp:28,minHumidity:70});
    assert.deepEqual(Object.keys(morning).sort(),['name','sceneId','share','steps','timeBand'].sort());
    assert.deepEqual(Object.keys(weather).sort(),[...Object.keys(morning),'weather'].sort());
    const hidden=/07:10|weekday|출근|private-|비밀|secret-run|37\.123|"humidity":91/;
    assert.doesNotMatch(JSON.stringify(room),hidden);
    await page.goto(base+'/miniroom/home?space=my&visit='+owner);
    await page.locator('#visitRoutines').tap();
    await page.locator('#friendBook').getByRole('button',{name:/덥고 습한 날/}).tap();
    const detail=page.locator('#recipeDetail:modal');
    assert.match(await detail.innerText(),/시간 제한 없음 · 바깥 기온 28℃ 이상 · 바깥 습도 70% 이상/);
    await detail.getByRole('button',{name:'내 도감에서 보기'}).tap();
    await page.locator('#couponDialog:modal').or(sheet).first().waitFor();
    if(await page.locator('#couponDialog:modal').count())await page.locator('#couponDialog').getByRole('button',{name:'확인',exact:true}).tap();
    await sheet.getByText(/친구가 공유한 기준.*70%/).waitFor();
    assert.deepEqual(await discoveries(),[]);
    const copies=await get('imports');assert.doesNotMatch(JSON.stringify(copies),hidden);
    assert.equal(copies.imports[0].sceneId,weather.sceneId);
    humid.condition.minHumidity=85;humid.shareWeather=false;wake.condition.time='21:40';await save();
    const changed=await get(roomPath);
    assert.equal(changed.recipes[1].weather,undefined);assert.equal(changed.recipes[0].timeBand,'밤');
    assert.deepEqual(changed.recipes.map(r=>r.sceneId),room.recipes.map(r=>r.sceneId));
    assert.deepEqual(await get('imports'),copies);

    // Prior releases stored private custom titles directly in import snapshots.
    const db=new DatabaseSync(file);
    try{
      db.prepare('UPDATE imports SET recipe=? WHERE id=?').run(JSON.stringify({name:'월수금 7:10 출근',steps:morning.steps,condition:wake.condition}),copies.imports[0].id);
    }finally{db.close()}
    const old=(await get('imports')).imports[0];
    assert.equal(old.name,'사용자 루틴');assert.equal(old.timeBand,'시간대 미공유');assert.doesNotMatch(JSON.stringify(old),/출근|21:40|weekday/);
    // A member earns these on the server from the saved layout. Use the real camera handoff and placement controls.
    for(const [category,modelCode,id] of [['에어컨','FQ16ET4HSN','catalog:ac:FQ16ET4HSN'],['공기청정기','AS235DWSA','catalog:purifier:AS235DWSA']]){
      const query=new URLSearchParams({space:'dream',camera:'collect',lgcam:'registered',lgcam_item:JSON.stringify({id,category,modelCode,displayName:modelCode})});
      await page.goto(base+'/editor?'+query);await page.getByRole('button',{name:'인벤토리에 보관',exact:true}).tap();
      await page.locator('#storedBook').tap();await page.locator('[data-item="'+id+'"] .bag-unit').tap();
      await page.locator('#bagPlaceConfirm').tap();await page.getByRole('button',{name:'배치 완료',exact:true}).tap();
    }
    await page.waitForFunction(()=>roomStorage.getItem('lg-miniroom.discovered.hot-humid-comfort')==='dream_context');
    assert.deepEqual((await discoveries()).filter(r=>r.sceneId).map(r=>r.sceneId),['fresh-morning','hot-humid-comfort']);
    await page.goto(base+'/inventory?space=my&book=1');
    await page.locator('[data-scene-id="fresh-morning"][data-unlocked=true]').tap();
    await page.locator('.book-sheet:modal').getByText('보통 몇 시에 일어나세요?').waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS 390×844 mobile scene book, discovery, visitor card and import; public fields, historical snapshots and private edits');
  }finally{await browser.close()}
},{nodeArgs:['--import','data:text/javascript,'+encodeURIComponent(`
  process.env.MINIROOM_WEATHER_PROVIDER='open-meteo';
  const instant=Date.parse('2026-12-04T07:00:00+09:00'),realFetch=fetch;
  Date.now=()=>instant;
  globalThis.fetch=(url,...args)=>new URL(url).hostname==='api.open-meteo.com'?
    Promise.resolve(Response.json({current:{time:instant/1000,temperature_2m:28,relative_humidity_2m:70,weather_code:0}})):
    realFetch(url,...args);
`)]}).catch(error=>{console.error(error);process.exitCode=1});
