import {evaluateRule,seoulClock,needsWeather} from './public/routine-conditions.mjs';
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
  if(record?.demoSchedule!==true||typeof record.templateId!=='string'||!record.condition?.time||needsWeather(record.condition))return false;
  try{return evaluateRule(record.condition,{now}).status==='match'}catch{return false}
}

export function tickSchedules(db,now){
  const clock=seoulClock(now),slot=clock.date+' '+clock.time;
  const homes=db.prepare("SELECT owner,value FROM saves WHERE key='lg-miniroom.state' AND instr(value,'demoSchedule')>0").all();
  const claim=db.prepare(`INSERT OR IGNORE INTO demo_scheduled_runs(owner,routine,slot,results)
    SELECT owner,?,?,'[]' FROM saves WHERE owner=? AND key='lg-miniroom.state' AND value=?`);
  const finish=db.prepare('UPDATE demo_scheduled_runs SET results=? WHERE owner=? AND routine=? AND slot=?');
  for(const {owner,value} of homes){
    const state=JSON.parse(value);
    for(const record of state.savedRoutines){
      if(!due(record,now))continue;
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
