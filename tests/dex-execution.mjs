import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {catalog,lookupPlan} from '../public/dream-dex.mjs';
import {compileCard} from '../public/dex-personal.mjs';
import {validateRule} from '../public/routine-conditions.mjs';
import {operations} from '../community.mjs';
import {checkDemoStep} from '../demo-run.mjs';
import {setupSchedules,tickDexSchedules,lastScheduledRun} from '../demo-schedules.mjs';

const ids=catalog.flatMap(p=>[p.id,...p.variants.map(v=>v.id)]);
assert.equal(catalog.length,54);
assert.equal(new Set(ids).size,3823);
for(const id of ids){
  const plan=lookupPlan(id);
  const {record}=compileCard(plan,[]);
  assert.ok(plan.name&&plan.guidance&&record.actions.some(step=>step.required),id);
  for(const step of record.actions)assert.ok(step.operation==='guide'||Object.hasOwn(operations,step.operation),id);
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
assert.equal(compileCard(film,units,{picks:{TV:'my-tv-1'}}).record.exclusions['커튼'],'no_device');

const db=new DatabaseSync(':memory:');
try{
  db.exec(`CREATE TABLE members(id TEXT PRIMARY KEY);
    INSERT INTO members VALUES('member');
    CREATE TABLE saves(owner TEXT,key TEXT,value TEXT);
    CREATE TABLE demo_power(owner TEXT,device_id TEXT,power TEXT,PRIMARY KEY(owner,device_id));`);
  setupSchedules(db);
  const record={templateId:'test-cooling',personal:true,demoSchedule:true,place:'seoul-jongno',
    condition:{time:'07:13',days:[1,3],minHumidity:67,maxTemp:29},
    actions:[{actionId:'cool',operation:'air-cool',required:true,value:23}],bindings:{cool:'sample-tower_ac'}};
  db.prepare("INSERT INTO saves VALUES('member','lg-miniroom.state',?)").run(JSON.stringify({
    myFixtureId:'sample-home-v1',savedRoutines:[record]}));
  const at=Date.parse('2026-12-07T07:13:00+09:00');
  const tick=(t,w)=>tickDexSchedules(db,new Date(t),async()=>({weather:w}));
  const last=()=>lastScheduledRun(db,'member',record.templateId);
  const w={observedAt:new Date(at).toISOString(),humidity:67,temperature:29};
  await tick(at+60000,w); await tick(at,null); await tick(at,{...w,temperature:30});
  await tick(at,{...w,observedAt:new Date(at-91*60000).toISOString()});
  assert.equal(last(),null);
  await Promise.all([tick(at,w),tick(at,w)]);
  assert.equal(last().slot,'2026-12-07 07:13');
  assert.equal(last().steps[0].status,'confirmed');assert.equal(last().steps[0].value,23);
  assert.equal(db.prepare('SELECT count(*) n FROM demo_scheduled_runs').get().n,1);
  console.log('PASS 3,823 card plans, private selections, missing and duplicate models, stale weather, bounds, weekday and exactly-once simulated cooling at 23°C');
}finally{db.close()}
