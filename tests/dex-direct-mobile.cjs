const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const ctx=()=>browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const owner=await ctx(),visitor=await ctx(),headers={'X-Miniroom':'1'};
    const post=(context,path,data)=>context.request.post(base+'/api/members/'+path,{headers,data});
    async function prepare(context,name){
      const res=await post(context,'join',{username:name,name,password:'012345',nickname:name});
      assert.equal(res.status(),201);const {id}=await res.json();
      const p=await context.newPage();p.setDefaultTimeout(9000);
      await p.goto(base+'/editor?space=my&homeAction=registered');await p.locator('#libraryDemo').tap();await p.locator('#library .close').tap();
      await p.evaluate(()=>roomStorage.whenSynced());return {p,id};
    }
    const {p,id}=await prepare(owner,'direct-owner'),{p:v,id:visitorId}=await prepare(visitor,'direct-guest');
    const errors=[];for(const page of [p,v])page.on('pageerror',e=>errors.push(e.message));
    const button=(p,name)=>p.getByRole('button',{name,exact:true});
    await p.locator('#roomListAll').tap();await button(p,'＋ 추가').tap();await button(p,'직접 만들기').tap();
    const form=p.locator('#dexPersonal:modal');
    await form.getByLabel('루틴 이름').fill('우리 집 평일 냉방');
    await form.getByLabel('시작 방식').selectOption('context');
    await form.getByLabel('반복 요일').selectOption('pick');await form.getByLabel('월요일').check();await form.getByLabel('수요일').check();
    await form.getByLabel('정확한 한국 시각').fill('07:13');await form.getByLabel('실외 습도 이상').fill('67');
    await form.getByLabel('가전',{exact:true}).selectOption('sample-tower_ac');
    await form.getByLabel('동작',{exact:true}).selectOption('air-cool');await form.getByLabel('냉방 목표 온도').fill('23');
    await button(form,'동작 추가').tap();await form.getByLabel('가전',{exact:true}).last().selectOption('my-tv-2');
    await button(form,'내 루틴에 저장').tap();await form.waitFor({state:'hidden'});await p.evaluate(()=>roomStorage.whenSynced());
    const saved=()=>p.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.state')).savedRoutines);
    let [r]=await saved();assert(r.personal&&r.demoSchedule);assert.equal(r.actions[0].value,23);
    assert.deepEqual(r.condition,{time:'07:13',days:[1,3],minHumidity:67});
    await p.reload();await p.locator('#roomListAll').tap();await button(p,'내 설정').tap();
    assert.equal(await form.getByLabel('냉방 목표 온도').inputValue(),'23');await button(form,'설정 닫기').tap();
    await button(p,'우리 집 평일 냉방').tap();await p.getByText('동작 확인 · 23℃',{exact:true}).waitFor();await button(p,'재생 종료').tap();
    await post(owner,'profile',{owner:id,nickname:'direct-owner',myPublic:true});
    const room=await (await visitor.request.get(base+'/api/members/room?space=my&id='+id)).json();
    const recipe=room.recipes[0];assert.equal(recipe.timeBand,'아침');assert.equal(recipe.weatherHint,'습한 날');
    assert.doesNotMatch(JSON.stringify(recipe),/07:13|sample-tower|my-tv-2|종로|우리 집 평일 냉방|minHumidity/);
    const result=await post(visitor,'import',{owner:visitorId,source:id,share:recipe.share});assert(result.ok(),await result.text());
    const copy=await result.json();await v.goto(base+'/editor?space=my&friendImport='+copy.id);
    const vf=v.locator('#dexPersonal:modal');await vf.waitFor();assert.equal(await vf.getByLabel('시작 방식').inputValue(),'');
    assert.equal(await vf.getByLabel('정확한 한국 시각').inputValue(),'');
    for(const select of await vf.getByLabel('가전',{exact:true}).all())assert.equal(await select.inputValue(),'');
    await vf.getByLabel('시작 방식').selectOption('manual');await vf.getByLabel('가전',{exact:true}).first().selectOption('sample-tower_ac');
    await vf.getByLabel('냉방 목표 온도').fill('25');await vf.getByLabel('가전',{exact:true}).last().selectOption('my-tv-1');
    await button(vf,'내 루틴에 저장').tap();await vf.waitFor({state:'hidden'});await v.evaluate(()=>roomStorage.whenSynced());
    const mine=await v.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.state')).savedRoutines[0]);
    assert.equal(mine.actions[0].value,25);assert.deepEqual(Object.values(mine.bindings),['sample-tower_ac','my-tv-1']);assert.ok(!mine.condition);
    assert.deepEqual((await (await visitor.request.get(base+'/api/members/dream-discoveries')).json()).dex.earned,[]);
    assert.deepEqual(errors,[]);console.log('PASS 390x844 direct creation, AC mode and temperature, two devices, weekdays, reload, simulation and private friend import');
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
