const chooseTime=require('./support/routine-time.cjs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
withServer(async (base,file)=>{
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
    const home={latitude:35.176,longitude:129.080,label:'부산 연제구 테스트 주소'};
    assert.ok((await post(owner,'home-location',{owner:id,home})).ok());
    const errors=[];for(const page of [p,v])page.on('pageerror',e=>errors.push(e.message));
    const button=(p,name)=>p.getByRole('button',{name,exact:true});
    await p.locator('#roomListAll').tap();await button(p,'＋ 추가').tap();await button(p,'직접 만들기').tap();
    const form=p.locator('#dexPersonal:modal');
    const start=form.getByLabel('시작 방식');
    assert.deepEqual(await start.locator('option').allTextContents(),['사용자 조작','시간 날씨','귀가','외출']);
    assert.equal(await start.inputValue(),'manual');
    assert.ok(await form.getByLabel(/정확한 한국 시각/).isHidden());
    assert.equal(await form.getByRole('radio').count(),6);
    await form.getByLabel('루틴 이름').fill('우리 집 평일 냉방');
    await form.getByLabel('시작 방식').selectOption('context');
    for(const day of '일화목금토')await form.getByLabel(day+'요일',{exact:true}).uncheck();
    await form.getByText('월·수요일마다').waitFor();
    await chooseTime(form,7,13);await form.getByLabel('실외 습도 이상').fill('67');await form.getByText(home.label,{exact:true}).waitFor();
    const contextUrl=base+'/api/routine-context?place=home';
    const otherHome=await (await visitor.request.get(contextUrl)).json();
    assert.equal(otherHome.weather,null);assert.equal(otherHome.placeId,null);
    const ownWeather=await (await owner.request.get(contextUrl)).json();
    assert.equal(ownWeather.placeId,'home');assert.equal(ownWeather.latitude,undefined);
    await form.getByLabel('가전',{exact:true}).selectOption(ac);
    await form.getByLabel('동작',{exact:true}).selectOption('air-cool');await form.getByLabel('냉방 목표 온도').fill('23');
    await button(form,'동작 추가').tap();await form.getByLabel('가전',{exact:true}).last().selectOption(tv);
    await button(form,'내 루틴에 저장').tap();await form.waitFor({state:'hidden'});await p.evaluate(()=>roomStorage.whenSynced());
    const saved=()=>p.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.state')).savedRoutines);
    let [r]=await saved();assert(r.personal);assert.equal(r.place,'home');assert.equal(r.actions[0].value,23);
    assert.deepEqual(r.condition,{time:'07:13',days:[1,3],minHumidity:67});
    await p.reload();await p.locator('#roomListAll').tap();
    const shelfRow=p.locator('.shelf-row[data-routine-id]').first();
    const labels=await p.locator('#routineTools button,.shelf-row button:not(.routine-card)').evaluateAll(buttons=>buttons.map(button=>{
      const style=getComputedStyle(button);
      return [style.fontFamily,style.fontSize,style.fontWeight,style.lineHeight].join(' ');
    }));
    assert.equal(labels.length,4);assert.equal(new Set(labels).size,1);
    await button(shelfRow,'장착').tap();await button(shelfRow,'장착 해제').waitFor();
    assert.ok(await form.isHidden());await p.evaluate(()=>roomStorage.whenSynced());
    await p.reload();await p.locator('#roomListAll').tap();
    await button(shelfRow,'장착 해제').waitFor();assert.deepEqual((await saved())[0],r);
    await button(p,'상세').tap();await button(p,'수정').tap();
    assert.equal(await form.getByLabel('냉방 목표 온도').inputValue(),'23');await button(form,'설정 닫기').tap();
    await form.waitFor({state:'hidden'});
    await button(p,'우리 집 평일 냉방').tap();await p.getByText('기기별 실행 결과',{exact:true}).waitFor();await button(p,'나가기').tap();
    await p.evaluate(async()=>{
      const model=await import('/state.js');
      model.equipRoutine('my',model.state.savedRoutines[0],true);
      await roomStorage.whenSynced();
    });
    await post(owner,'profile',{owner:id,nickname:'direct-owner',myPublic:true});
    const room=await (await visitor.request.get(base+'/api/members/room?space=my&id='+id)).json();
    const recipe=room.recipes[0];assert.equal(recipe.timeBand,'아침');assert.equal(recipe.weatherHint,'습한 날');
    assert.doesNotMatch(JSON.stringify(recipe),/07:13|sample-tower|my-tv-2|종로|우리 집 평일 냉방|minHumidity/);
    const result=await post(visitor,'import',{owner:visitorId,source:id,share:recipe.share});assert(result.ok(),await result.text());
    const copy=await result.json();await v.goto(base+'/editor?space=my&friendImport='+copy.id);
    const vf=v.locator('#dexPersonal:modal');await vf.waitFor();assert.equal(await vf.getByLabel('시작 방식').inputValue(),'manual');
    assert.equal(await vf.getByLabel(/정확한 한국 시각/).textContent(),'시간 선택');
    for(const select of await vf.getByLabel('가전',{exact:true}).all())assert.equal(await select.inputValue(),'');
    await vf.getByLabel('시작 방식').selectOption('context');await chooseTime(vf,8,0);await vf.getByLabel('가전',{exact:true}).first().selectOption(ac);
    await vf.getByLabel('냉방 목표 온도').fill('25');await vf.getByLabel('가전',{exact:true}).last().selectOption(tv);
    await button(vf,'내 루틴에 저장').tap();await vf.waitFor({state:'hidden'});await v.evaluate(()=>roomStorage.whenSynced());
    const mine=await v.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.state')).savedRoutines[0]);
    assert.equal(mine.actions[0].value,25);assert.deepEqual(Object.values(mine.bindings),[ac,tv]);assert.deepEqual(mine.condition,{time:'08:00',days:'daily'});
    assert.deepEqual((await (await visitor.request.get(base+'/api/members/dream-discoveries')).json()).dex.earned,[]);
    // The room tile and both inventory views must edit the same equipped record.
    const detail=p.locator('#inventoryRoutineDetail:modal');
    async function verifyTools(){
      await detail.waitFor();
      assert.deepEqual(await detail.locator('footer button').allTextContents(),['실행','수정','삭제']);
      assert.ok(await detail.locator('footer').evaluate(el=>el.scrollWidth<=el.clientWidth&&
        [...el.children].every(b=>b.offsetHeight>=44&&b.scrollWidth<=b.clientWidth)));
    }
    await p.setViewportSize({width:320,height:568});
    await p.goto(base+'/editor?space=my&app=thinq');
    await p.locator('#roomListItems button').first().tap();
    await verifyTools();await button(detail,'수정').tap();
    assert.equal(await form.getByLabel('루틴 이름').inputValue(),r.name);
    await form.getByLabel('루틴 이름').fill('변경한 평일 냉방');
    await form.getByLabel('냉방 목표 온도').fill('24');
    await button(form,'수정 저장').tap();await form.waitFor({state:'hidden'});
    await p.evaluate(()=>roomStorage.whenSynced());
    await p.reload();await p.locator('#roomListAll').tap();
    await button(shelfRow,'장착 해제').waitFor();
    const updated=await saved();assert.equal(updated.length,1);
    assert.equal(updated[0].templateId,r.templateId);assert.equal(updated[0].name,'변경한 평일 냉방');
    assert.equal(updated[0].actions[0].value,24);
    assert.deepEqual(updated[0].bindings,r.bindings);assert.deepEqual(updated[0].condition,r.condition);
    for(const space of ['my','dream']){
      await p.goto(base+'/inventory?space='+space+'&app=thinq');
      await p.locator('#bagFilters [data-bag=routine]').tap();
      const row=p.locator('#savedRoutineList [data-routine-id]').filter({hasText:'변경한 평일 냉방'});
      await button(row,'상세').tap();await verifyTools();
      await button(detail,'수정').tap();
      await form.waitFor();assert.equal(await form.getByLabel('냉방 목표 온도').inputValue(),'24');
      await button(form,'설정 닫기').tap();await form.waitFor({state:'hidden'});
      assert.equal(new URL(p.url()).searchParams.get('space'),'my');
    }
    await p.locator('#roomListItems button').first().tap();
    await button(detail,'삭제').tap();await p.locator('#removeRoutine:modal [value=cancel]').tap();
    await button(detail,'실행').tap();await p.getByText('기기별 실행 결과',{exact:true}).waitFor();
    await button(p,'나가기').tap();
    await p.setViewportSize({width:390,height:844});
    // Seed the isolated member with two routines, then enough routines to scroll.
    for(const count of [2,7]){
      const key='lg-miniroom.state',before=JSON.parse((await (await owner.request.get(base+'/editor?space=my')).text()).match(/<script type="application\/json" id="account-data">([^<]+)<\/script>/)[1]).entries[key];
      const state=JSON.parse(before);
      state.savedRoutines=Array.from({length:count},(_,i)=>({...r,templateId:'custom-layout-'+i,name:'루틴 '+(i+1)}));
      const response=await post(owner,'save',{owner:id,key,before,value:JSON.stringify(state)});assert.ok(response.ok(),await response.text());
      await p.goto(base+'/editor?space=my');
      const row=p.locator('#roomListItems'),buttons=row.getByRole('button');
      await buttons.filter({hasText:'루틴 1'}).waitFor();
      for(const [width,height] of [[320,568],[390,844]]){
        await p.setViewportSize({width,height});
        const strip=await row.boundingBox(),head=await p.locator('#roomList header').boundingBox();
        assert.ok(Math.abs(strip.x-head.x)<2&&Math.abs(strip.width-head.width)<2);
        const first=await buttons.first().boundingBox(),last=buttons.last();
        if(count===2){
          const end=await last.boundingBox();
          assert.ok(Math.abs(end.x+end.width-strip.x-strip.width)<2);
          assert.ok(Math.abs(first.width-end.width)<2);
        }else{
          await last.scrollIntoViewIfNeeded();assert.ok(await row.evaluate(el=>el.scrollLeft>0));
        }
      }
    }
    // A shared subcard from an older account has an unrelated saved icon.
    const {DatabaseSync}=require('node:sqlite');
    const db=new DatabaseSync(file);
    try{
      const insert=db.prepare('INSERT INTO imports(owner,source,share,recipe) VALUES(?,?,?,?)');
      for(const dexId of ['B03-14','B04-07'])insert.run(id,visitorId,dexId,JSON.stringify({dexId,icon:'❄️'}));
    }finally{db.close()}
    await p.goto(base+'/editor?space=my');
    for(const [full,short,icon] of [
      ['쌀쌀한 날 평일 아침 · 우리 집 한 편 극장','쌀쌀한 날…','📺'],
      ['비 오는 날 · 우리 집 자동 청정','비 오는 날…','🌀']
    ]){
      const chip=p.locator('#roomListItems').getByRole('button',{name:full,exact:true});
      assert.equal(await chip.locator('.room-list-icon').textContent(),icon);
      assert.equal(await chip.locator('span').last().textContent(),short);
      await chip.tap();
      const detail=p.locator('#inventoryRoutineDetail:modal');
      await detail.getByRole('heading',{name:full,exact:true}).waitFor();
      assert.ok(await detail.locator('li').count()>0);
      await detail.getByRole('button',{name:'상세 닫기'}).tap();
    }
    assert.deepEqual(errors,[]);console.log('PASS 390x844 direct creation, AC mode and temperature, two devices, weekdays, reload and private friend import');
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
