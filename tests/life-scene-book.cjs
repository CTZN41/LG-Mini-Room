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
    const discoveries=async()=>(await (await host.request.get(base+'/api/members/room?id='+user+'&space=dream')).json()).discoveries;
    assert.deepEqual(await discoveries(),[]);
    const products=[['ac','에어컨','FQ16ET4HSN'],['purifier','공기청정기','AS206NGHA']];
    const place=require('./support/placed-routine-devices.cjs');
    const seeded=await place(base,host,owner,products);await place(base,visitor,user,products);
    const makeRecord=(sceneId,condition,shareWeather)=>({
      templateId:'private-'+sceneId,sceneId,anchorId:'private-sofa',custom:true,name:'월수금 7:10 출근',
      actions:[{actionId:'a',operation:'air-on',label:'비밀 침실',required:true},{actionId:'b',operation:'purifier-on',required:false}],
      bindings:{a:'camera-unit:FQ16ET4HSN',b:'camera-unit:AS206NGHA'},condition,shareWeather,location:'서울-비밀',history:['secret-run']
    });
    const wake=makeRecord('fresh-morning',{time:'07:10',days:'weekday',place:'비밀동'},false);
    const humid=makeRecord('hot-humid-comfort',{minTemp:28,minHumidity:70,humidity:91,lat:37.123},true);
    const state={...seeded,savedRoutines:[wake,humid]};
    let before=JSON.stringify(seeded);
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
    assert.deepEqual(morning.steps.map(s=>s.family),weather.steps.map(s=>s.family));
    assert.equal(morning.timeBand,'아침');assert.equal(weather.timeBand,'시간 제한 없음');
    assert.equal(morning.name,'상쾌한 기상');assert.equal(weather.name,'후텁지근한 날');
    assert.equal(weather.weatherHint,'더운 날 · 습한 날');
    assert.deepEqual(Object.keys(weather).sort(),['dexId','name','share','steps','timeBand','weatherHint'].sort());
    const hidden=/07:10|weekday|출근|private-|비밀|secret-run|37\.123|"humidity":91/;
    assert.doesNotMatch(JSON.stringify(room),hidden);
    await page.goto(base+'/miniroom/home?space=my&visit='+owner);
    await page.locator('#visitRoutines').tap();
    await page.locator('#friendBook').getByRole('button',{name:/후텁지근한 날/}).tap();
    const detail=page.locator('#recipeDetail:modal');
    assert.match(await detail.locator('.friend-hint').innerText(),/시간 제한 없음[\s\S]*더운 날 · 습한 날/);
    await detail.getByRole('button',{name:'설정 후 장착'}).tap();
    const sheet=page.locator('#dexPersonal:modal');await page.locator('#couponDialog:modal').or(sheet).first().waitFor();
    if(await page.locator('#couponDialog:modal').count())await page.locator('#couponDialog').getByRole('button',{name:'확인',exact:true}).tap();
    await sheet.getByRole('heading',{name:'주인의 설정'}).waitFor();
    await sheet.locator('.friend-hint').getByText('더운 날 · 습한 날').waitFor();
    assert.equal(await sheet.getByLabel('실외 습도 이상').inputValue(),'');
    assert.equal(await sheet.getByLabel('시작 방식').inputValue(),'manual');
    await sheet.getByRole('button',{name:'설정 닫기'}).tap();
    assert.deepEqual(await discoveries(),[]);
    const copies=await get('imports');assert.doesNotMatch(JSON.stringify(copies),hidden);
    assert.equal(copies.imports[0].dexId,weather.dexId);
    humid.condition.minHumidity=85;humid.shareWeather=false;wake.condition.time='21:40';await save();
    const changed=await get(roomPath);
    assert.equal(changed.recipes[1].weather,undefined);assert.equal(changed.recipes[0].timeBand,'밤');
    assert.deepEqual(changed.recipes.map(r=>r.dexId),room.recipes.map(r=>r.dexId));
    assert.deepEqual(await get('imports'),copies);

    // Prior releases stored private custom titles directly in import snapshots.
    const db=new DatabaseSync(file);
    try{
      db.prepare('UPDATE imports SET recipe=? WHERE id=?').run(JSON.stringify({name:'월수금 7:10 출근',steps:morning.steps,condition:wake.condition}),copies.imports[0].id);
    }finally{db.close()}
    const old=(await get('imports')).imports[0];
    assert.equal(old.name,'사용자 루틴');assert.equal(old.timeBand,'시간대 미공유');assert.doesNotMatch(JSON.stringify(old),/출근|21:40|weekday/);
    assert.deepEqual(await discoveries(),[],'가져온 장면은 드림룸 도감을 해금하지 않는다');
    assert.deepEqual(errors,[]);
    console.log('PASS 390×844 mobile scene book, discovery, visitor card and import; public fields, historical snapshots and private edits');
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
