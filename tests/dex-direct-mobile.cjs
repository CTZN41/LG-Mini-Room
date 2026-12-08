const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const ctx=()=>browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const owner=await ctx(),visitor=await ctx(),headers={'X-Miniroom':'1'};
    const post=(context,path,data)=>context.request.post(base+'/api/members/'+path,{headers,data});
    const ac='camera-unit:FQ16ET4HSN',tv='camera-unit:55LX1QKNA';
    async function prepare(context,name){
      const res=await post(context,'join',{username:name,name,password:'012345',nickname:name});
      assert.equal(res.status(),201);const {id}=await res.json();
      const p=await context.newPage();p.setDefaultTimeout(9000);
      await require('./support/placed-routine-devices.cjs')(base,context,id,[['ac','에어컨','FQ16ET4HSN'],['tv','TV','55LX1QKNA']]);
      await p.goto(base+'/editor?space=my');
      await p.evaluate(()=>roomStorage.whenSynced());return {p,id};
    }
    const {p,id}=await prepare(owner,'direct-owner'),{p:v,id:visitorId}=await prepare(visitor,'direct-guest');
    const errors=[];for(const page of [p,v])page.on('pageerror',e=>errors.push(e.message));
    const button=(p,name)=>p.getByRole('button',{name,exact:true});
    await p.locator('#roomListAll').tap();await button(p,'＋ 추가').tap();await button(p,'직접 만들기').tap();
    const form=p.locator('#dexPersonal:modal');
    await form.getByLabel('루틴 이름').fill('우리 집 평일 냉방');
    await form.getByLabel('시작 방식').selectOption('context');
    for(const day of '일화목금토')await form.getByLabel(day+'요일',{exact:true}).uncheck();
    await form.getByText('월·수요일마다').waitFor();
    await form.getByLabel('정확한 한국 시각').fill('07:13');await form.getByLabel('실외 습도 이상').fill('67');await form.getByLabel('날씨를 확인할 지역').selectOption('seoul-jongno');
    await form.getByLabel('가전',{exact:true}).selectOption(ac);
    await form.getByLabel('동작',{exact:true}).selectOption('air-cool');await form.getByLabel('냉방 목표 온도').fill('23');
    await button(form,'동작 추가').tap();await form.getByLabel('가전',{exact:true}).last().selectOption(tv);
    await button(form,'내 루틴에 저장').tap();await form.waitFor({state:'hidden'});await p.evaluate(()=>roomStorage.whenSynced());
    const saved=()=>p.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.state')).savedRoutines);
    let [r]=await saved();assert(r.personal);assert.equal(r.actions[0].value,23);
    assert.deepEqual(r.condition,{time:'07:13',days:[1,3],minHumidity:67});
    await p.reload();await p.locator('#roomListAll').tap();await button(p,'내 설정').tap();
    assert.equal(await form.getByLabel('냉방 목표 온도').inputValue(),'23');await button(form,'설정 닫기').tap();
    await form.waitFor({state:'hidden'});
    await button(p,'우리 집 평일 냉방').tap();await p.getByText('기기별 실행 결과',{exact:true}).waitFor();await button(p,'나가기').tap();
    await post(owner,'profile',{owner:id,nickname:'direct-owner',myPublic:true});
    const room=await (await visitor.request.get(base+'/api/members/room?space=my&id='+id)).json();
    const recipe=room.recipes[0];assert.equal(recipe.timeBand,'아침');assert.equal(recipe.weatherHint,'습한 날');
    assert.doesNotMatch(JSON.stringify(recipe),/07:13|sample-tower|my-tv-2|종로|우리 집 평일 냉방|minHumidity/);
    const result=await post(visitor,'import',{owner:visitorId,source:id,share:recipe.share});assert(result.ok(),await result.text());
    const copy=await result.json();await v.goto(base+'/editor?space=my&friendImport='+copy.id);
    const vf=v.locator('#dexPersonal:modal');await vf.waitFor();assert.equal(await vf.getByLabel('시작 방식').inputValue(),'');
    assert.equal(await vf.getByLabel('정확한 한국 시각').inputValue(),'');
    for(const select of await vf.getByLabel('가전',{exact:true}).all())assert.equal(await select.inputValue(),'');
    await vf.getByLabel('시작 방식').selectOption('context');await vf.getByLabel('정확한 한국 시각').fill('08:00');await vf.getByLabel('가전',{exact:true}).first().selectOption(ac);
    await vf.getByLabel('냉방 목표 온도').fill('25');await vf.getByLabel('가전',{exact:true}).last().selectOption(tv);
    await button(vf,'내 루틴에 저장').tap();await vf.waitFor({state:'hidden'});await v.evaluate(()=>roomStorage.whenSynced());
    const mine=await v.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.state')).savedRoutines[0]);
    assert.equal(mine.actions[0].value,25);assert.deepEqual(Object.values(mine.bindings),[ac,tv]);assert.deepEqual(mine.condition,{time:'08:00',days:'daily'});
    assert.deepEqual((await (await visitor.request.get(base+'/api/members/dream-discoveries')).json()).dex.earned,[]);
    assert.deepEqual(errors,[]);console.log('PASS 390x844 direct creation, AC mode and temperature, two devices, weekdays, reload and private friend import');
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
