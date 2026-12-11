const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {DatabaseSync}=require('node:sqlite');
const {setTimeout:delay}=require('node:timers/promises');
const withServer=require('./member-server.cjs');

withServer(async(base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file,{readOnly:true});
  try{
    const ctx=await browser.newContext({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    const joined=await ctx.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},
      data:{name:'예약',nickname:'예약',username:'schedule-test',password:'123456'}});
    assert.equal(joined.status(),201);
    const {id}=await joined.json();
    const page=await ctx.newPage(),tap=name=>page.getByRole('button',{name,exact:true}).tap();
    const deviceId='camera-unit:FQ16ET4HSN';
    const saved={anchorId:'my-room',templateId:'custom-schedule-test',name:'예약 냉방',custom:true,
      actions:[{actionId:'step-0',operation:'air-cool',kind:'air',label:'냉방',required:true}],
      bindings:{'step-0':deviceId},exclusions:{}};
    const home={schemaVersion:1,revision:1,dreamLayout:{},myLayout:{},myFixtureId:'sample-home-v1',collection:[],
      sampleDeviceIds:{tower_ac:deviceId},cameraAppliances:[{id:'ac',modelCode:'FQ16ET4HSN',category:'에어컨',displayName:'거실 에어컨'}],
      savedRoutines:[saved]};
    const placement={id:2,k:'catalog:ac:FQ16ET4HSN',x:10,y:12,deviceId,f:0,e:0};
    for(const [key,value] of Object.entries({'lg-miniroom.dot.my':{layoutVersion:1,room:'A',layouts:{A:[placement]}},'lg-miniroom.state':home})){
      const response=await ctx.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},data:{owner:id,key,value:JSON.stringify(value),before:null}});
      assert.equal(response.status(),200,await response.text());
    }
    await page.goto(base+'/editor?space=my&app=thinq');await page.locator('#roomListAll').tap();await tap('조건 설정');
    await page.getByLabel('시작 방식').selectOption('context');
    await page.getByLabel('요일과 시각').check();
    await page.getByLabel('반복 요일').selectOption('daily');
    const {seoulClock}=await import('../public/routine-conditions.mjs');
    const target=seoulClock(Date.now()+70000);
    await page.getByLabel('한국 시각').fill(target.time);
    await page.getByLabel('앱을 닫아도 예약 시각에 실행').check();await tap('조건 저장');
    await page.locator('#conditionDialog').waitFor({state:'hidden'});
    const state=JSON.parse(db.prepare("SELECT value FROM saves WHERE owner=? AND key='lg-miniroom.state'").get(id).value);
    const record=state.savedRoutines[0];
    assert.equal(record.demoSchedule,true);
    await page.close();
    const scheduled=db.prepare('SELECT slot FROM demo_scheduled_runs WHERE owner=? AND routine=?');
    assert.equal(scheduled.get(id,record.templateId),undefined);
    const until=Date.now()+90000;
    while(!scheduled.get(id,record.templateId)&&Date.now()<until)await delay(500);
    assert.equal(scheduled.get(id,record.templateId)?.slot,target.date+' '+target.time);
    const readings=await (await ctx.request.get(base+'/api/members/device-status')).json();
    assert.equal(readings.readings.find(d=>d.deviceId===deviceId).power,'on');
    const again=await ctx.newPage();await again.goto(base+'/editor?space=my&app=thinq');await again.locator('#roomListAll').tap();
    await again.getByRole('button',{name:'조건 설정',exact:true}).tap();
    await again.locator('#scheduleHistory').getByText(/최근 예약 실행/).waitFor();
    assert.match(await again.locator('#scheduleHistory li').innerText(),/에어컨.*냉방/);
    assert.doesNotMatch(await again.locator('#scheduleHistory').innerText(),/성공|실패|동작 확인/);
    assert.ok(await again.locator('#scheduleEnabled').isChecked());
    await again.getByRole('button',{name:'조건 해제',exact:true}).tap();
    await again.locator('#conditionDialog').waitFor({state:'hidden'});
    const restored=JSON.parse(db.prepare("SELECT value FROM saves WHERE owner=? AND key='lg-miniroom.state'").get(id).value);
    assert.ok(!restored.savedRoutines[0].demoSchedule&&!restored.savedRoutines[0].condition);
    await again.getByRole('button',{name:'동작 수정',exact:true}).tap();
    await again.locator('#customNext').tap();
    await again.locator('#reviewMode').selectOption('scheduled');
    await again.locator('#reviewDays').selectOption('daily');
    const later=seoulClock(Date.now()+3600000);
    await again.locator('#reviewTime').fill(later.time);
    await again.locator('#reviewSave').tap();
    await again.locator('#routineReview').waitFor({state:'hidden'});
    const changed=JSON.parse(db.prepare("SELECT value FROM saves WHERE owner=? AND key='lg-miniroom.state'").get(id).value);
    assert.equal(changed.savedRoutines.length,1);
    assert.equal(changed.savedRoutines[0].demoSchedule,true);
    assert.deepEqual(changed.savedRoutines[0].condition,{days:'daily',time:later.time});
    console.log('PASS real server clock, 360x780 Chrome, saved schedule with no open tab, power result, history and cancellation');
  }finally{db.close();await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
