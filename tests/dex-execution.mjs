import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {catalog,lookupPlan,reconcileSavedCards,migrateFurnitureLinks} from '../public/dream-dex.mjs';
import {compileCard} from '../public/dex-personal.mjs';
import {validateRule} from '../public/routine-conditions.mjs';
import {operations,publicRecipes} from '../community.mjs';
import {checkDemoStep,runDemoStep} from '../demo-run.mjs';
import {setupSchedules,tickDexSchedules,lastScheduledRun} from '../demo-schedules.mjs';

const ids=catalog.flatMap(p=>[p.id,...p.variants.map(v=>v.id)]);
assert.equal(catalog.length,35);
const {validRoutineIcon,routineIcons}=await import('../public/routine-templates.mjs');
for(const legacy of ['📺','✨']){
  assert.equal(validRoutineIcon(legacy),legacy);assert.ok(!routineIcons.some(([icon])=>icon===legacy));
}
assert.equal(new Set(ids).size,840);
for(const id of ids){
  const plan=lookupPlan(id);
  const {record}=compileCard(plan,[]);
  assert(!plan.discover.products.some(family=>['냉장고','모니터','무선청소기','청소기'].includes(family)),id);
  assert(!plan.steps.some(step=>['washer','dryer','styler'].includes(step.kind)),id);
  assert.ok(plan.name&&plan.guidance&&record.actions.some(step=>step.required),id);
  for(const step of record.actions)assert.ok(step.operation!=='guide'&&Object.hasOwn(operations,step.operation),id);
  if(record.condition)validateRule(record.condition);
}
const setting=(id,family)=>lookupPlan(id).steps.find(s=>s.family===family);
assert.equal(setting('B01-01','에어컨').value,26);assert.equal(setting('B01-01','공기청정기').operation,'air-quiet');
assert.equal(setting('B01-02','에어컨').value,24);assert.equal(setting('B01-02','공기청정기').operation,'air-clean');
assert.equal(setting('B03-01','조명스위치').value,20);assert.equal(setting('B03-02','조명스위치').value,65);
for(const id of ['B01-71','B03-71','B15-71']){
  const plan=lookupPlan(id);assert.equal(plan.discover.products.length,4);assert.equal(plan.steps.length,4);
  assert(plan.steps.every(s=>s.operation!=='guide'));assert(!plan.discover.products.includes('가습기'));
}
const converted={B02:['light-on'],B04:['air-clean'],B05:['air-cool'],B07:['light-on'],B08:['air-cool'],B09:['air-clean'],B13:['robot-clean'],B19:['tv-on','light-on']};
const added={B55:['tv-off','light-off','robot-clean'],B56:['air-off','air-quiet','light-off'],B57:['robot-clean','air-cool'],B58:['tv-off','light-dim','air-quiet']};
for(const [id,want] of Object.entries({...converted,...added}))
  assert.deepEqual(lookupPlan(id).steps.filter(s=>!['switch','hub'].includes(s.kind)).map(s=>s.operation),want,id);
const connected=[{id:'room-switch',k:'catalog:switch:TMCS2W4W',linkedLighting:true},{id:'room-hub',k:'catalog:hub:HMAK4W',linkedLighting:true}];
const lightingPlan=lookupPlan('B02'),picks={'조명스위치':'room-switch',AI홈허브:'room-hub'};
assert.deepEqual(compileCard(lightingPlan,connected,{picks}).record.bindings,picks);
assert.deepEqual(compileCard(lightingPlan,connected.map(u=>({...u,linkedLighting:false})),{picks}).record.bindings,{});
for(const retired of ['B25','B13-02','B03-20'])assert.equal(lookupPlan(retired),null);
const cooling=compileCard(lookupPlan('B05'),[]).record;
cooling.bindings={'에어컨':'my-air',AI홈허브:'hub'};
cooling.actions[0].value=22;
cooling.actions.push({actionId:'AI홈허브',operation:'guide'});
const old={savedRoutines:[cooling,{dexId:'B25',templateId:'dex-B25',anchorId:'my-room'}],equippedRoutines:{my:{templateId:'dex-B25',anchorId:'my-room'}}};
assert(reconcileSavedCards(old));
assert.equal(old.savedRoutines.length,1);
assert.deepEqual(cooling.bindings,{'에어컨':'my-air'});
assert.equal(cooling.actions.length,1);assert.equal(cooling.actions[0].value,22);
assert.deepEqual(old.equippedRoutines,{});
assert.equal(reconcileSavedCards(old),false);
const presets={
  savedRoutines:[
    {templateId:'movie-night',anchorId:'sofa',bindings:{'tv-on':'bedroom-tv','light-dim':'lamp'},actions:[{actionId:'light-dim',value:47}],condition:{time:'20:30'}},
    {templateId:'room-comfort',anchorId:'air',bindings:{'air-clean':'filter','air-cool':'ac'}},
    {templateId:'cleaning-time',anchorId:'robot',bindings:{'robot-clean':'robot'}},
    {templateId:'clothes-care',anchorId:'washer'},
    {templateId:'custom-user',personal:true,name:'의류 관리'}
  ],
  equippedRoutines:{my:{templateId:'movie-night',anchorId:'sofa'},dream:{templateId:'clothes-care',anchorId:'washer'}}
};
assert(reconcileSavedCards(presets));
const [movie,comfort,cleaning,personal]=presets.savedRoutines;
assert.equal(movie.bindings.TV,'bedroom-tv');
assert.equal(movie.actions.find(s=>s.operation==='light-dim').value,47);
assert.equal(movie.condition.time,'20:30');
assert.deepEqual(comfort.bindings,{'공기청정기':'filter','에어컨':'ac'});
assert.equal(cleaning.exclusions['공기청정기'],'no_device');
assert.equal(personal.name,'의류 관리');
assert.deepEqual(presets.equippedRoutines,{my:{templateId:'dex-B03',anchorId:'my-room'}});
assert.equal(reconcileSavedCards(presets),false);
presets.savedRoutines.unshift({templateId:'movie-night',anchorId:'sofa',bindings:{}});
assert(reconcileSavedCards(presets));
assert.equal(presets.savedRoutines.length,4);assert.equal(presets.savedRoutines[0],movie);
const links={layouts:{A:[{routineIds:['movie-night','dex-B03','clothes-care','custom-user']}]}};
assert(migrateFurnitureLinks(links));assert.deepEqual(links.layouts.A[0].routineIds,['dex-B03','custom-user']);
assert.equal(migrateFurnitureLinks(links),false);
const appliances=[
  {id:'my-tv-1',kind:'tv'}, {id:'my-light-1',kind:'light'},
  {id:'sample-puri_p',k:'catalog:purifier:AS235DWSA'}, {id:'sample-robot_vacuum',k:'catalog:robot:R560BL1'}
];
const {record:eveningMovie}=compileCard(lookupPlan('B03-71'),appliances);
const demoHome={myFixtureId:'sample-home-v1',myLayout:{'light-slot':'my-light-1'},savedRoutines:[eveningMovie]};
for(const action of eveningMovie.actions){
  const deviceId=eveningMovie.bindings[action.actionId];
  assert.ok(deviceId,action.family);
  assert.equal(checkDemoStep(demoHome,{templateId:eveningMovie.templateId,actionId:action.actionId,deviceId,operation:action.operation}).status,'ready',action.operation);
}
const tv=id=>({id,k:'catalog:tv:55LX1QKNA',kind:'tv'});
const film=lookupPlan('B03'),units=[tv('my-tv-1'),tv('my-tv-2')];
assert.deepEqual(compileCard(film,units).ambiguous,['TV']);
assert.equal(compileCard(film,units.slice(1)).record.bindings.TV,'my-tv-2');
assert.deepEqual(compileCard(film,units.slice(1),{copy:{id:42}}).record.bindings,{});
assert.equal(Object.hasOwn(compileCard(film,units,{picks:{TV:'my-tv-1'}}).record.exclusions,'커튼'),false);
const oldSteps={templateId:'custom-legacy',anchorId:'my-room',custom:true,condition:{time:'22:00'},
  bindings:{tv:'my-tv-1'},exclusions:{'curtain-close':'no_device'},omitted:['커튼 닫기'],
  actions:[{actionId:'tv',operation:'tv-on',kind:'tv',label:'TV 켜기'},
    {actionId:'curtain-close',operation:'curtain-close',kind:'curtain',label:'커튼 닫기'}]};
const legacyState={savedRoutines:[structuredClone(oldSteps)]};
assert.ok(reconcileSavedCards(legacyState));
assert.deepEqual(legacyState.savedRoutines[0].actions,[oldSteps.actions[0]]);
assert.deepEqual(legacyState.savedRoutines[0].condition,oldSteps.condition);
assert.deepEqual(legacyState.savedRoutines[0].exclusions,{});
assert.deepEqual(legacyState.savedRoutines[0].omitted,[]);
assert.equal(publicRecipes({'lg-miniroom.state':JSON.stringify({savedRoutines:[oldSteps]})})[0].steps.length,1);

const db=new DatabaseSync(':memory:');
try{
  db.exec(`CREATE TABLE members(id TEXT PRIMARY KEY);
    INSERT INTO members VALUES('member');
    CREATE TABLE saves(owner TEXT,key TEXT,value TEXT);
    CREATE TABLE demo_power(owner TEXT,device_id TEXT,power TEXT,PRIMARY KEY(owner,device_id));`);
  db.exec("CREATE TABLE member_home_locations(owner TEXT PRIMARY KEY,latitude REAL,longitude REAL);INSERT INTO member_home_locations VALUES('member',37.573,126.979)");
  setupSchedules(db);
  const units=[...appliances,{id:'sample-tower_ac',k:'catalog:ac:FQ16ET4HSN'}];
  for(const id of Object.keys(added)){
    const {record,ambiguous}=compileCard(lookupPlan(id),units);
    assert.deepEqual(ambiguous,[]);
    db.prepare("INSERT INTO saves VALUES('demo','lg-miniroom.state',?)").run(JSON.stringify({...demoHome,savedRoutines:[record]}));
    for(const action of record.actions){
      if(!action.required&&!record.bindings[action.actionId])continue;
      const reply=runDemoStep(db,'demo',{templateId:record.templateId,actionId:action.actionId,deviceId:record.bindings[action.actionId],operation:action.operation});
      assert.equal(reply.status,'confirmed',id+' '+action.label);
      if(action.operation==='light-dim')assert.equal(reply.value,45);
    }
    db.exec("DELETE FROM saves WHERE owner='demo'");
  }
  const record={templateId:'test-cooling',personal:true,demoSchedule:true,place:'seoul-jongno',
    condition:{time:'07:13',days:[1,3],minHumidity:67,maxTemp:29},
    actions:[{actionId:'cool',operation:'air-cool',required:true,value:23}],bindings:{cool:'sample-tower_ac'}};
  db.prepare("INSERT INTO saves VALUES('member','lg-miniroom.state',?)").run(JSON.stringify({
    myFixtureId:'sample-home-v1',savedRoutines:[record]}));
  const at=Date.parse('2026-12-07T07:13:00+09:00');
  const tick=(t,w)=>tickDexSchedules(db,new Date(t),async place=>{assert.deepEqual([place.nx,place.ny],[60,127]);return {weather:w}});
  const last=()=>lastScheduledRun(db,'member',record.templateId);
  const w={observedAt:new Date(at).toISOString(),humidity:67,temperature:29};
  await tick(at+60000,w); await tick(at,null); await tick(at,{...w,temperature:30});
  await tick(at,{...w,observedAt:new Date(at-91*60000).toISOString()});
  assert.equal(last(),null);
  await Promise.all([tick(at,w),tick(at,w)]);
  assert.equal(last().slot,'2026-12-07 07:13');
  assert.equal(last().steps[0].status,'confirmed');assert.equal(last().steps[0].value,23);
  assert.equal(db.prepare('SELECT count(*) n FROM demo_scheduled_runs').get().n,1);
  console.log('PASS 840 automated card plans, private selections, missing and duplicate models, stale weather, bounds, weekday and exactly-once simulated cooling at 23°C');
}finally{db.close()}
