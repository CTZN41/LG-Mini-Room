const chooseTime=require('./support/routine-time.cjs');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const phone={viewport:{width:390,height:844},hasTouch:true,isMobile:true};
    const host=await browser.newPage(phone),guest=await browser.newPage(phone);
    guest.setDefaultTimeout(12000);
    const api=base+'/api/members/';
    async function entries(page){
      const response=await page.request.get(base+'/editor?space=my');
      const html=await response.text();
      return JSON.parse(html.match(/<script type="application\/json" id="account-data">([^<]+)<\/script>/)[1]).entries;
    }
    const post=(page,route,data)=>page.request.post(api+route,{headers:{'X-Miniroom':'1'},data});
    const read=async(page,path)=>(await page.request.get(api+path)).json();
    await join(host,base,'routine-host');await join(guest,base,'routine-guest');
    const owner=(await read(host,'me')).user.id,visitor=(await read(guest,'me')).user.id;
    const code='55LX1QKNA',unit='camera-unit:'+code;
    const tv={id:1,k:'catalog:tv:'+code,deviceId:unit,x:12,y:12,f:0,e:0};
    const stateKey='lg-miniroom.state',layoutKey='lg-miniroom.dot.my';
    const empty={schemaVersion:1,revision:1,collection:[],savedRoutines:[],dreamLayout:{},myLayout:{}};
    const devices=[{modelCode:code,displayName:'거실 TV',category:'TV'}];
    const layout=items=>({room:'A',theme:'pink',layouts:{A:items}});
    async function save(page,id,key,obj){
      const entry=await entries(page);
      const response=await post(page,'save',{owner:id,key,value:JSON.stringify(obj),before:entry[key]??null});
      assert.ok(response.ok(),await response.text());
    }
    await save(host,owner,layoutKey,layout([tv]));
    await save(host,owner,stateKey,{...empty,cameraAppliances:devices,equippedRoutines:{my:{templateId:'custom-host',anchorId:'my-room'}},savedRoutines:[{
      templateId:'custom-host',custom:true,personal:true,anchorId:'my-room',name:'비공개 이름',icon:'💡',
      actions:[{actionId:'step-0',operation:'tv-on',required:true}],bindings:{'step-0':unit},
      condition:{time:'07:23',minTemp:28},exclusions:{}
    }]});
    assert.ok((await post(host,'profile',{owner,nickname:'루틴주인',myPublic:true})).ok());
    const {publicRecipes}=await import('../community.mjs');
    for(const [time,expected] of [['00:00','밤'],['05:59','밤'],['06:00','아침'],['10:59','아침'],
      ['11:00','점심'],['16:59','점심'],['17:00','저녁'],['20:59','저녁'],['21:00','밤'],['23:59','밤']]){
      const example={templateId:'test-public-time',custom:true,actions:[{actionId:'tv',operation:'tv-on'}],
        bindings:{tv:unit},condition:{time}};
      const [shared]=publicRecipes({[stateKey]:JSON.stringify({savedRoutines:[example]})});
      assert.equal(shared.timeBand,expected,time);assert.ok(!JSON.stringify(shared).includes(time));
    }
    const published=(await read(guest,'room?space=my&id='+owner)).recipes;
    assert.equal(published.length,1);
    assert.equal(published[0].timeBand,'아침');assert.equal(published[0].weatherHint,'더운 날');
    assert.doesNotMatch(JSON.stringify(published),/07:23|28|camera-unit|비공개 이름/);
    const dream=await read(guest,'room?space=dream&id='+owner);
    assert.deepEqual(dream.recipes,[]);
    assert.equal((await post(guest,'import',{owner:visitor,space:'dream',source:owner,share:published[0].share})).status(),404);
    await guest.goto(base+'/miniroom/home?space=my&visit='+owner);
    await guest.locator('#visitRoutines').tap();
    const orb=guest.locator('#recipeGrid button').first();
    await orb.waitFor();
    assert.equal(await guest.locator('#bookLegend').count(),0);
    assert.equal(await orb.locator('.routine-symbol').textContent(),'💡');
    assert.equal(await orb.getAttribute('data-ready'),'false');
    const beforeColor=await orb.locator('.routine-symbol').evaluate(el=>getComputedStyle(el).backgroundColor);
    await orb.tap();
    const detail=guest.locator('#recipeDetail');
    await detail.getByRole('heading',{name:'루틴주인의 설정'}).waitFor();
    await detail.getByText('아침 무렵',{exact:true}).waitFor();
    assert.ok(await detail.getByRole('button',{name:'미리보기',exact:true}).isEnabled());
    await detail.getByRole('button',{name:'내 루틴에 가져오기'}).tap();
    await detail.waitFor({state:'hidden'});
    const copies=(await read(guest,'imports')).imports;assert.equal(copies.length,1);assert.equal(copies[0].icon,'💡');assert.equal(copies[0].sourceNickname,'루틴주인');
    const retry=await post(guest,'import',{owner:visitor,space:'my',source:owner,share:published[0].share});
    assert.equal((await retry.json()).id,copies[0].id);
    const bag=base+'/inventory?space=my&app=thinq&savedRoutine=mine';
    await guest.goto(bag);await guest.reload();
    const pending=guest.locator('#savedRoutineList [data-import-id]');
    await pending.waitFor();assert.ok(await pending.getByRole('button',{name:'마이룸',exact:true}).isDisabled());
    await save(guest,visitor,stateKey,{...empty,cameraAppliances:devices});
    await guest.reload();assert.ok(await pending.getByRole('button',{name:'마이룸',exact:true}).isDisabled());
    await save(guest,visitor,layoutKey,layout([tv]));
    await guest.goto(base+'/miniroom/home?space=my&visit='+owner);
    await guest.locator('#visitRoutines').tap();await orb.waitFor();
    assert.equal(await orb.getAttribute('data-ready'),'true');
    assert.notEqual(await orb.locator('.routine-symbol').evaluate(el=>getComputedStyle(el).backgroundColor),beforeColor);
    await guest.goto(bag);await pending.getByRole('button',{name:'마이룸',exact:true}).tap();
    const form=guest.locator('#dexPersonal:modal');
    await form.getByRole('heading',{name:'루틴주인의 설정'}).waitFor();
    await form.getByText('아침 무렵',{exact:true}).waitFor();
    assert.doesNotMatch(await form.innerText(),/07:23|친구의 힌트/);
    assert.ok(await form.getByRole('radio',{name:'조명',exact:true}).isChecked());
    assert.equal(await form.getByLabel('시작 방식').inputValue(),'manual');
    assert.equal(await form.getByLabel(/정확한 한국 시각/).textContent(),'시간 선택');
    await form.getByLabel('가전',{exact:true}).selectOption(unit);
    await form.getByLabel('시작 방식').selectOption('context');
    await chooseTime(form,18,45);
    await form.getByRole('button',{name:'저장하고 장착'}).tap();
    await form.waitFor({state:'hidden'});await guest.goto(bag);await guest.reload();
    assert.equal(await pending.count(),0);
    const stored=JSON.parse((await entries(guest))[stateKey]);
    assert.equal(stored.savedRoutines.length,1);
    const record=stored.savedRoutines[0];assert.equal(record.condition.time,'18:45');assert.equal(record.icon,'💡');
    assert.equal(stored.equippedRoutines.my.templateId,record.templateId);
    await save(guest,visitor,stateKey,{...stored,equippedRoutines:{}});
    await save(guest,visitor,layoutKey,layout([]));
    const before=(await entries(guest))[stateKey];
    const denied=await post(guest,'save',{owner:visitor,key:stateKey,before,value:JSON.stringify(stored)});
    assert.equal(denied.status(),409);assert.equal((await denied.json()).code,'routine_device_not_placed');
    console.log('PASS friend My Room public summary, Dream read only, import/retry with no TV, inventory reload, registration vs placement, own schedule, equip and server rejection after storage');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
