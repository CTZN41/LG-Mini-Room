import {evaluateRule,seoulClock,needsWeather} from './public/routine-conditions.mjs';
import {homeWeatherGrid} from './weather.mjs';
import {operations} from './community.mjs';
import {atomic} from './rewards.mjs';
import {checkDemoStep,applyDemoStep} from './demo-run.mjs';

export function setupSchedules(db){
  db.exec(`CREATE TABLE IF NOT EXISTS demo_scheduled_runs(
    owner TEXT NOT NULL REFERENCES members(id),routine TEXT NOT NULL,slot TEXT NOT NULL,
    results TEXT NOT NULL,PRIMARY KEY(owner,routine,slot))`);
}

export function lastScheduledRun(db,owner,routine){
  const row=db.prepare('SELECT slot,results FROM demo_scheduled_runs WHERE owner=? AND routine=? ORDER BY slot DESC LIMIT 1').get(owner,routine);
  return row?{slot:row.slot,steps:JSON.parse(row.results)}:null;
}

function due(record,now){
  if(record?.dexId||record?.personal)return false;
  if(record?.demoSchedule!==true||typeof record.templateId!=='string'||!record.condition?.time||needsWeather(record.condition))return false;
  try{return evaluateRule(record.condition,{now}).status==='match'}catch{return false}
}

export async function tickDexSchedules(db,now,lookup){
  const homes=db.prepare("SELECT s.owner,s.value,h.latitude,h.longitude FROM saves s LEFT JOIN member_home_locations h ON h.owner=s.owner WHERE s.key='lg-miniroom.state' AND instr(s.value,'demoSchedule')>0").all();
  const contexts=new Map();
  for(const home of homes){
    if(home.latitude==null||!(JSON.parse(home.value).savedRoutines||[]).some(r=>(r.dexId||r.personal)&&r.demoSchedule&&r.condition&&needsWeather(r.condition)))continue;
    contexts.set(home.owner,Promise.resolve().then(()=>lookup(homeWeatherGrid(home))).then(c=>c?.weather).catch(()=>null));
  }
  await Promise.all([...contexts].map(async ([place,result])=>contexts.set(place,await result)));
  tickSchedules(db,now,contexts);
}
export function tickSchedules(db,now,contexts=null){
  const clock=seoulClock(now);
  const homes=db.prepare("SELECT owner,value FROM saves WHERE key='lg-miniroom.state' AND instr(value,'demoSchedule')>0").all();
  const claim=db.prepare(`INSERT OR IGNORE INTO demo_scheduled_runs(owner,routine,slot,results)
    SELECT owner,?,?,'[]' FROM saves WHERE owner=? AND key='lg-miniroom.state' AND value=?`);
  const finish=db.prepare('UPDATE demo_scheduled_runs SET results=? WHERE owner=? AND routine=? AND slot=?');
  for(const {owner,value} of homes){
    const state=JSON.parse(value);
    for(const record of state.savedRoutines){
      if(contexts){
        if(!(record.dexId||record.personal)||!record.demoSchedule||!record.condition)continue;
        try{if(evaluateRule(record.condition,{now:new Date(now).toISOString(),weather:contexts.get(owner)}).status!=='match')continue}catch{continue}
      }else if(!due(record,now))continue;
      // Early morning belongs to the preceding night's continuous interval.
      const night=record.condition.band==='밤'&&clock.time<'06:00';
      const date=night?seoulClock(new Date(now).getTime()-86400000).date:clock.date;
      const slot=contexts?date+' '+(record.condition.time||record.condition.band||'하루'):clock.date+' '+clock.time;
      atomic(db,()=>{
        // Recheck the saved snapshot while claiming this minute, including across two servers.
        if(!claim.run(record.templateId,slot,owner,value).changes)return;
        const actions=Array.isArray(record.actions)?record.actions:
          record.templateId==='movie-night'?['tv-on','light-dim','curtain-close'].map(actionId=>({actionId,required:actionId==='tv-on'})):[];
        const checks=[];
        let missingRequired=false;
        for(const action of actions){
          if(typeof action?.actionId!=='string')continue;
          const actionId=action.actionId,deviceId=record.bindings?.[actionId],operation=action.operation||actionId;
          const check=deviceId?checkDemoStep(state,{templateId:record.templateId,actionId,deviceId,operation}):
            {actionId,operation,status:action.required?'failed':'excluded'};
          if(action.required&&check.status!=='ready')missingRequired=true;
          if(Object.hasOwn(operations,operation))check.label=operations[operation][1];
          checks.push(check);
        }
        const steps=checks.map(check=>missingRequired&&check.status==='ready'?
          {...check,status:'skipped'}:applyDemoStep(db,owner,check));
        finish.run(JSON.stringify(steps),owner,record.templateId,slot);
      });
    }
  }
}
