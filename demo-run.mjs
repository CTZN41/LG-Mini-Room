import {operations} from './community.mjs';
import {demoModels} from './public/demo-models.mjs';

function home(db,owner){
  const row=db.prepare("SELECT value FROM saves WHERE owner=? AND key='lg-miniroom.state'").get(owner);
  return row?JSON.parse(row.value):{};
}
function devices(state){
  const units=new Map();
  if(state.myFixtureId==='sample-home-v1'){
    const tvs=Array.isArray(state.registeredTvIds)?state.registeredTvIds:['my-tv-1'];
    for(const id of ['my-tv-1','my-tv-2'])if(tvs.includes(id))units.set(id,'tv');
    const kinds={tower_ac:'air',wall_ac:'air',puri_p:'purifier',wash_m:'washer',robot_vacuum:'robot_vacuum'};
    for(const [base,kind] of Object.entries(kinds)){
      const key=demoModels[base];
      if(key)units.set(state.sampleDeviceIds?.[key]||state.sampleDeviceIds?.[base]||'sample-'+base,kind);
    }
  }
  if(state.myFixtureId==='sample-light-v1'||(state.myFixtureId==='sample-home-v1'&&state.myLayout?.['light-slot']==='my-light-1'))
    units.set('my-light-1','light');
  return units;
}
export function demoReadings(db,owner){
  const powers=new Map(db.prepare('SELECT device_id,power FROM demo_power WHERE owner=?').all(owner).map(r=>[r.device_id,r.power]));
  const readings=[];
  for(const [deviceId,kind] of devices(home(db,owner))){
    const power=powers.get(deviceId)??(['tv','light'].includes(kind)?(deviceId==='my-tv-2'?'off':'on'):null);
    if(power)readings.push({deviceId,power});
  }
  return readings;
}
export function checkDemoStep(state,{templateId,actionId,deviceId,operation}){
  const routine=state.savedRoutines?.find(r=>r?.templateId===templateId);
  const action=Array.isArray(routine?.actions)&&routine.actions.find(a=>a?.actionId===actionId);
  const storedOperation=action?.operation||action?.actionId||(!routine?.custom&&!routine?.actions? actionId:null);
  const result={deviceId,actionId,operation,source:'simulation',status:'failed'};
  if(!routine||!Object.hasOwn(routine.bindings||{},actionId)||routine.bindings[actionId]!==deviceId||storedOperation!==operation)
    return {...result,reason:'저장된 연결이 변경됐어요'};
  if(!Object.hasOwn(operations,operation)||devices(state).get(deviceId)!==operations[operation][0])
    return {...result,reason:'이 기기의 동작을 확인할 수 없어요'};
  if((routine.personal||routine.dexId)&&['air-cool','light-dim'].includes(operation)){
    const cool=operation==='air-cool',value=action.value;
    if(!Number.isInteger(value)||value<(cool?18:1)||value>(cool?30:100))return {...result,reason:'기기 설정값을 확인해 주세요'};
    return {...result,status:'ready',value};
  }
  return {...result,status:'ready'};
}
export function applyDemoStep(db,owner,result){
  if(result.status!=='ready')return result;
  const {deviceId,operation}=result;
  db.prepare('INSERT INTO demo_power VALUES(?,?,?) ON CONFLICT(owner,device_id) DO UPDATE SET power=excluded.power')
    .run(owner,deviceId,['light-off','air-off','tv-off','robot-pause'].includes(operation)?'off':'on');
  return {...result,status:'confirmed'};
}
export function runDemoStep(db,owner,request){
  return applyDemoStep(db,owner,checkDemoStep(home(db,owner),request));
}
