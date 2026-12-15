import {operations} from './community.mjs';
import {demoModels} from './public/demo-models.mjs';
import {cameraUnitId} from './public/registered-units.mjs';
import {airOffTimer,applianceKind,controlledLights,localPreparationOperation,powerOperations,validTimerHours} from './public/appliance-controls.mjs';
import {stockKey} from './public/dream-stock.mjs';

function home(db,owner,suffix=''){
  const row=db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(owner,'lg-miniroom.state'+suffix);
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
export function demoRoomItems(db,owner,suffix=''){
  const row=db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(owner,'lg-miniroom.dot.my'+suffix);
  return JSON.parse(row?.value||'null')?.layouts?.A||[];
}
function registeredPlacement(state,items,deviceId,registered){
  const unit=registered.find(r=>r.id===deviceId)||(state.cameraAppliances||[]).find(r=>cameraUnitId(r.modelCode)===deviceId);
  const item=unit&&items.find(o=>{
    if(o?.deviceId!==deviceId||o.bundleId!=null||o.exhibit)return false;
    const code=stockKey(o.k)?.split(':').at(-1);
    return code===encodeURIComponent(unit.modelCode)||o.k==='floor_lamp'&&unit.category==='조명';
  });
  return item&&applianceKind(item)===applianceKind(unit)?item:null;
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
export function checkDemoStep(state,{templateId,actionId,deviceId,operation},items=[],registered=[]){
  const routine=state.savedRoutines?.find(r=>r?.templateId===templateId);
  const action=Array.isArray(routine?.actions)&&routine.actions.find(a=>a?.actionId===actionId);
  const storedOperation=action?.operation||action?.actionId||(!routine?.custom&&!routine?.actions? actionId:null);
  const result={deviceId,actionId,operation,source:'simulation',status:'failed'};
  if(!routine||!Object.hasOwn(routine.bindings||{},actionId)||routine.bindings[actionId]!==deviceId||storedOperation!==operation)
    return {...result,reason:'저장된 연결이 변경됐어요'};
  const item=registeredPlacement(state,items,deviceId,registered);
  const kind=item?applianceKind(item):devices(state).get(deviceId);
  const switchLights=item&&['switch','hub'].includes(kind)?controlledLights(item,items):null;
  const linkedSwitch=kind==='switch'&&action?.family==='조명스위치'&&['light-on','light-off','light-dim'].includes(operation);
  if(localPreparationOperation(operation)||!Object.hasOwn(operations,operation)||(kind!==operations[operation][0]&&!linkedSwitch)||
      switchLights&&!switchLights.length)
    return {...result,reason:'이 기기의 동작을 확인할 수 없어요'};
  if(operation===airOffTimer.actionId){
    if(!validTimerHours(action?.value))return {...result,reason:'꺼짐 예약 시간을 확인해 주세요'};
    return {...result,status:'ready',value:action.value};
  }
  if((routine.personal||routine.dexId)&&['air-cool','light-dim'].includes(operation)){
    const cool=operation==='air-cool',value=action.value;
    if(!Number.isInteger(value)||value<(cool?18:0)||value>(cool?30:100))return {...result,reason:'기기 설정값을 확인해 주세요'};
    return {...result,status:'ready',value,...(switchLights?{lights:switchLights.map(l=>l.deviceId||'room-light:'+l.id)}:{})};
  }
  return {...result,status:'ready',...(switchLights?{lights:switchLights.map(l=>l.deviceId||'room-light:'+l.id)}:{})};
}
export function applyDemoStep(db,owner,result){
  if(result.status!=='ready')return result;
  const {deviceId,operation,lights}=result;
  if(operation===airOffTimer.actionId)return {...result,status:'confirmed',offAt:Date.now()+result.value*3600000};
  const put=db.prepare('INSERT INTO demo_power VALUES(?,?,?) ON CONFLICT(owner,device_id) DO UPDATE SET power=excluded.power');
  for(const id of lights||[deviceId])put.run(owner,id,powerOperations[operation]?.value===false||(operation==='light-dim'&&result.value===0)?'off':'on');
  return {...result,status:'confirmed'};
}
export function runDemoStep(db,owner,request){
  const suffix=request.home==='thinq'?'.thinq':'';
  const grant=suffix&&db.prepare('SELECT devices FROM thinq_light_grants WHERE owner=?').get(owner);
  const registered=JSON.parse(grant?.devices||'[]');
  return applyDemoStep(db,owner,checkDemoStep(home(db,owner,suffix),request,demoRoomItems(db,owner,suffix),registered));
}
