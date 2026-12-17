export {validRoutineIcon,routineDisplayIcon} from './routine-templates.mjs';
import {isPrototypeRecipe,reconcileSavedCards,equippedRefs,sameRoutine,dreamCategory,writeEquipment,lookupPlan} from './dream-dex.mjs';
import {cameraUnitId,uniqueDevices} from './registered-units.mjs';
import {hasPlacedBindings} from './routine-templates.mjs';
import {applianceKind,controlledLights,powerOperations,commonModes,airOffTimer} from './appliance-controls.mjs';
export {applianceKind,connectedLights,controlledLights,powerOperations,powerToggleKinds,laundryKinds,powerEffect,commonModes,commonModesFor,airOffTimer} from './appliance-controls.mjs';
export {ownedCount,placedCounts,stockKey} from './dream-stock.mjs';
export function reloadCollection(){readState()}
import {demoModels} from './demo-models.mjs';
const roomStorage=typeof globalThis.miniroomStorage==='undefined'?localStorage:globalThis.miniroomStorage;
let key = 'lg-miniroom.state';
export const model = 'demo-tv-01';
export function isCollectibleProduct(k){
  return typeof ProductCatalog!=='undefined'&&ProductCatalog.hasModel(k);
}
// Adapter boundary: a selected File in, an ordered list of catalog product keys out.
// The examples are independent of the file contents. No image leaves the browser.
export const photoProvider='example';

const photoExamples={
  single:['catalog:tv:55LX1QKNA'],
  multiple:['catalog:fridge:M876GBC472','catalog:fridge:B315DS11','catalog:fridge:S836MDS002'],
  none:[]
};

export async function recognizePhoto(file,{example,signal}){
  if(!(file instanceof File))throw new TypeError('제품 사진을 선택해 주세요.');
  signal.throwIfAborted();
  await new Promise((resolve,reject)=>{
    function cancel(){clearTimeout(timer);reject(signal.reason)}
    const timer=setTimeout(()=>{
      signal.removeEventListener('abort',cancel);
      resolve();
    },450);
    signal.addEventListener('abort',cancel,{once:true});
  });
  if(!Object.hasOwn(photoExamples,example))throw Error('후보 조회 실패');
  return photoExamples[example];
}

export const devices = [
  {id:'my-tv-1',kind:'tv',name:'거실 TV',capability:'power.set'},
  {id:'my-tv-2',kind:'tv',name:'침실 TV',capability:'power.set'},
  {id:'my-light-1',kind:'light',name:'거실 조명',capability:'brightness.set'}
];
export const applianceGroups={
  air:{label:'에어컨',keys:['tower_ac','wall_ac']},
  purifier:{label:'공기청정기',keys:['puri_p','puri_m','puri_b']},
  washer:{label:'세탁기',keys:['wash_m','wash_b','wash_s',...(typeof DOT_ASSETS==='undefined'?[]:DOT_ASSETS.items.filter(p=>p.washerStyle&&p.washerStyle!=='drawer').map(p=>p.k))]},
  styler:{label:'스타일러',keys:['styler']},
  robot_vacuum:{label:'로봇청소기',keys:['robot_vacuum']}
};
const empty = {schemaVersion:1,revision:0,collection:[],dreamLayout:{},myFixtureId:null,myLayout:{},savedRoutines:[]};
export let state=structuredClone(empty);
let previous, blocked=false;
export let storageMessage='';
function readState(){
  blocked=false;storageMessage='';state=structuredClone(empty);
  try {
    previous=roomStorage.getItem(key);
    if(previous!==null){
      const s=JSON.parse(previous);
      if(s?.schemaVersion!==1 || !Number.isInteger(s.revision) || !Array.isArray(s.collection) ||
        !s.dreamLayout || !s.myLayout || !Array.isArray(s.savedRoutines) ||
        s.savedRoutines.some(r=>!r || !r.bindings || !r.exclusions)) throw Error();
      reconcileSavedCards(s);
      state=s;
    }
  } catch {blocked=true; storageMessage='저장 데이터를 열 수 없어요. 예시 방을 둘러볼 수 있어요.';}
}
const guestVisit = location.pathname === '/experience';
if (!guestVisit) readState();
export let homeSource='demo';
let accountDevices=[];
const cameraDeviceCache=new WeakMap();
const normalizeCode=code=>String(code||'').normalize('NFKC').trim().toUpperCase();
async function fetchHome(signal){
  const response=await fetch('/api/my-appliances',{cache:'no-store',signal});
  if(!response.ok)throw Error();
  const result=await response.json();
  if(result.mode!=='demo'&&(result.mode!=='thinq'||!Array.isArray(result.devices)))throw Error();
  return result;
}
export async function loadHome(){
  try{
    const result=await fetchHome();
    if(result.mode==='demo')return;
    accountDevices=matchedAccountDevices(result.devices);
    homeSource='thinq';
    key='lg-miniroom.state.thinq';readState();
  }catch{homeSource='unavailable';accountDevices=[]}
}
export function update(change){
  if(blocked) throw Error(storageMessage);
  if(roomStorage.getItem(key)!==previous) throw Error('저장본이 바뀌었어요. 새로고침해 주세요.');
  const next=structuredClone(state);
  change(next);next.revision++;
  const raw=JSON.stringify(next);
  roomStorage.setItem(key,raw);
  previous=raw;state=next;
}
export function registeredTVs(){
  return registeredAppliances().filter(d=>d.kind==='tv').map(d=>d.id);
}
export {demoModels};
function matchedAccountDevices(devices){
  return devices.flatMap(d=>{
    if(d.category==='조명'||d.k==='floor_lamp'){
      return [{...d,k:ProductCatalog.matchModel('조명',d.modelCode)||'floor_lamp',registeredLight:true,kind:'light',capability:d.capability||'brightness.set'}];
    }
    // A unit whose ThinQ model code is not in the catalog is placed with its kind's dot, like an unmatched camera label.
    const k=ProductCatalog.matchModel(d.category,d.modelCode)||(d.category&&d.modelCode?
      ProductCatalog.cameraProduct(DotScene.products,{modelCode:d.modelCode,category:d.category,displayName:d.name||d.category}).k:null);
    if(!k)return [];
    return [{...d,k,...(d.category==='TV'?{kind:'tv',capability:d.capability||'power.set'}:{})}];
  });
}
export function pruneRetiredCollection(){
  if(blocked)return;
  const retired=k=>!isCollectibleProduct(k);
  if(!state.collection.some(retired)&&!['collectionSources','photoSelections','collectedAt'].some(field=>
    Object.keys(state[field]||{}).some(retired)))return;
  update(s=>{
    for(const key of s.collection){
      const old=ProductCatalog.retiredSale(key);
      if(!old)continue;
      for(const unit of old.keys){
        if(!s.collection.includes(unit))s.collection.push(unit);
        if(s.collectedAt?.[key]!=null)s.collectedAt[unit]??=s.collectedAt[key];
        if(s.collectionSources?.[key]!=null)s.collectionSources[unit]??=s.collectionSources[key];
      }
      if(s.photoSelections?.[key]!=null)s.photoSelections[old.primary]??=s.photoSelections[key];
    }
    s.collection=s.collection.filter(isCollectibleProduct);
    for(const field of ['collectionSources','photoSelections','collectedAt']){
      for(const k of Object.keys(s[field]||{}))if(retired(k))delete s[field][k];
    }
  });
}
export function registeredAppliances(){
  if(homeSource==='unavailable')return [];
  const base=homeSource==='thinq'?accountDevices:[];
  return uniqueDevices(base.concat(cameraDevices(state)));
}
export function placedRoutineAppliances(){
  return routineUnits(registeredAppliances(),myRoomItems());
}
function routineUnits(registered,items){
  return registered.flatMap(unit=>{
    const item=items.find(item=>item&&item.bundleId==null&&!item.exhibit&&item.deviceId===unit.id&&
      (item.k===unit.k||(item.k==='floor_lamp'&&unit.registeredLight)));
    if(!item)return [];
    const kind=applianceKind(unit);
    return ['switch','hub'].includes(kind)?[{...unit,linkedLighting:controlledLights(item,items).length>0}]:[unit];
  });
}
function myRoomItems(){
  const suffix=homeSource==='thinq'?'.thinq':'';
  return JSON.parse(roomStorage.getItem('lg-miniroom.dot.my'+suffix)||'null')?.layouts?.A||[];
}
export function roomPower(space,id){
  const offAt=roomOffAt(space,id);
  if(offAt!=null&&offAt<=Date.now())return false;
  return state.appliancePower?.[space]?.[id];
}
export function roomOffAt(space,id){
  return state.applianceOffTimers?.[space]?.[id];
}
export function setRoomOffAt(space,id,offAt){
  if(roomOffAt(space,id)===offAt)return;
  const previous=roomOffAt(space,id);
  update(draft=>{
    const timers=((draft.applianceOffTimers??={})[space]??={});
    if(previous!=null&&previous<=Date.now())((draft.appliancePower??={})[space]??={})[id]=false;
    if(offAt==null)delete timers[id];else timers[id]=offAt;
  });
}
export function roomMode(space,id){
  return state.applianceModes?.[space]?.[id];
}
export function setRoomPower(space,changes,mode){
  if(changes.every(([id,on])=>roomPower(space,id)===on&&(on||roomOffAt(space,id)==null)&&(!mode||roomMode(space,id)===mode)))return;
  update(draft=>{
    const map=((draft.appliancePower??={})[space]??={});
    const selections=mode?((draft.applianceModes??={})[space]??={}):null;
    const timers=draft.applianceOffTimers?.[space];
    for(const [id,on] of changes){
      map[id]=on;
      if(selections)selections[id]=mode;
      if(timers&&(!on||timers[id]<=Date.now()))delete timers[id];
    }
  });
}
export function inventoryAppliances(units=registeredAppliances()){
  return units.filter(d=>d.k!=='floor_lamp'||d.registeredLight);
}
function cameraDevices(home){
  const rows=home?.cameraAppliances;
  if(!Array.isArray(rows)||!rows.length)return [];
  if(cameraDeviceCache.has(rows))return cameraDeviceCache.get(rows);
  const result=rows.map(record=>{
    const item=ProductCatalog.cameraProduct(DotScene.products,record);
    return {id:cameraUnitId(record.modelCode),k:item.k,name:record.displayName,modelCode:record.modelCode,
      category:item.catalogFamily||record.category,camera:true,
      ...(item.catalogFamily==='TV'||['tvset','standbyme'].includes(item.behaviorKey)?{kind:'tv',capability:'power.set'}:{})};
  });
  cameraDeviceCache.set(rows,result);return result;
}
export function readCameraResult(params){
  if(params.get('lgcam')==='cancelled')return null;
  let payload=Object.fromEntries(params);
  const invalid=()=>new Error('제품 정보를 확인할 수 없어요. 라벨을 다시 촬영해 주세요.');
  if(params.has('lgcam')){
    const raw=params.get('lgcam_item');
    if(params.get('lgcam')!=='registered'||!raw||raw.length>16000)throw invalid();
    try{payload=JSON.parse(raw)}catch{throw invalid()}
  }
  const record={};
  for(const field of ['id','modelCode','displayName','category']){
    const rawValue=field==='modelCode'&&!payload?.modelCode?payload?.fullCode:payload?.[field];
    const value=typeof rawValue==='string'?rawValue.trim():'';
    if(field==='category'&&!value){record.category='기타';continue}
    if(!value||value.length>200||/[\x00-\x1f\x7f]/.test(value))throw invalid();
    record[field]=value;
  }
  record.modelCode=normalizeCode(record.modelCode);
  if(payload.fullCode!=null){
    if(typeof payload.fullCode!=='string'||payload.fullCode.length>200||/[\x00-\x1f\x7f]/.test(payload.fullCode))throw invalid();
    record.fullCode=normalizeCode(payload.fullCode);
  }
  // Only keep the product thumbnail, never a data URL or an uploaded image.
  record.imageUrl='';
  try{
    const url=new URL(payload.imageUrl);
    if(url.protocol==='https:'&&!url.username&&!url.password&&url.href.length<=2048)record.imageUrl=url.href;
  }catch{}
  return record;
}
export function registerFromCamera(record){
  if(homeSource==='unavailable')throw Error('등록 목록을 다시 불러온 뒤 새로고침해 주세요.');
  const exists=registeredAppliances().some(d=>normalizeCode(d.modelCode||DotScene.products[d.k]?.modelCode)===record.modelCode);
  if(exists)return false;
  update(draft=>{(draft.cameraAppliances??=[]).push(record)});
  ProductCatalog.cameraProduct(DotScene.products,record);
  return true;
}
export async function inventoryHome(){
  const read=key=>JSON.parse(roomStorage.getItem(key)||'null');
  const demo=read('lg-miniroom.state'),thinq=read('lg-miniroom.state.thinq');
  const home=await fetchHome(AbortSignal.timeout(8000));
  const suffix=home.mode==='demo'?'':'.thinq';
  const stored=home.mode==='demo'?demo:thinq;
  const layout=read('lg-miniroom.dot.my'+suffix);
  const registered=uniqueDevices((home.mode==='thinq'?matchedAccountDevices(home.devices):[]).concat(cameraDevices(stored)));
  const placed=layout?(layout.layouts?.A||[]).filter(o=>o&&o.bundleId==null&&!o.exhibit&&registered.some(d=>
    d.id===o.deviceId&&(d.k===o.k||o.k==='floor_lamp'&&d.registeredLight))):null;
  const locations={};
  for(const [room,items] of Object.entries(layout?.layouts||{})){
    if(Array.isArray(items))for(const item of items)if(item.deviceId&&item.bundleId==null)locations[item.deviceId]=room;
  }
  reconcileSavedCards(stored);
  const routineDevices=routineUnits(registered,layout?.layouts?.A||[]);
  return {mode:home.mode,routineDevices,preferences:stored?.scenePreferences||{},place:stored?.weatherPlace,records:stored?.savedRoutines||[],placed,registered,locations};
}
function catalogKey(k){
  return k===model?'tvset':k;
}
let cachedCollection, ownedKeys;
export function collected(k,collection=state.collection){
  const product=catalogKey(k);
  if(!isCollectibleProduct(product))return false;
  if(collection!==state.collection)return collection.some(entry=>catalogKey(entry)===product);
  if(cachedCollection!==collection){
    cachedCollection=collection;ownedKeys=new Set(collection.map(catalogKey));
  }
  return ownedKeys.has(product);
}
// Also used by the older editor when collection and placement share one transaction.
export function addToCollection(draft,k,source){
  const product=catalogKey(k);
  if(!isCollectibleProduct(product))throw Error('수집 카탈로그에 없는 제품이에요. 목록에서 제품을 골라 주세요.');
  if(collected(product,draft.collection))return;
  if(ProductCatalog.heldSale(product))throw Error('판매 패키지는 수집할 수 없어요. 본체 단품 모델을 골라 주세요.');
  draft.collection.push(product);
  (draft.collectedAt??={})[product]=Date.now();
  draft.collectionSources??={};draft.collectionSources[product]=source;
}
export function collect(k,source,photoSelection){
  if(collected(k))return;
  update(s=>{
    addToCollection(s,k,source);
    if(source==='photo'&&photoSelection){
      s.photoSelections??={};
      s.photoSelections[catalogKey(k)]=photoSelection;
    }
  });
  logCollection(k);
}
export function equippedRecords(space,records=state.savedRoutines){
  return equippedRefs(state,space).flatMap(ref=>{
    if(ref.anchorId==='dream-room'){
      const plan=lookupPlan(ref.templateId.slice(4));
      return plan?[{...ref,name:plan.name}]:[];
    }
    const record=records.find(r=>sameRoutine(ref,r));
    return record?[record]:[];
  });
}
export function isEquipped(space,record){
  return equippedRefs(state,space).some(ref=>sameRoutine(ref,record));
}
function setEquipment(draft,space,record,enabled=true){
  if(!['my','dream'].includes(space)||!record?.templateId||!record.anchorId)throw Error('장착할 방과 루틴을 확인해 주세요.');
  const refs=equippedRefs(draft,space);
  if(enabled){
    if(refs.some(ref=>sameRoutine(ref,record)))return;
    const category=space==='dream'&&dreamCategory(record);
    const others=category?refs.filter(ref=>dreamCategory(ref)!==category):refs;
    writeEquipment(draft,space,[...others,{templateId:record.templateId,anchorId:record.anchorId}]);
  }else writeEquipment(draft,space,refs.filter(ref=>!sameRoutine(ref,record)));
}
export function equipRoutine(space,record,enabled=true){
  update(draft=>setEquipment(draft,space,record,enabled));
}
export function saveRoutines(records,{replaceCondition=false,equipSpace}={}){
  const placedIds=new Set(placedRoutineAppliances().map(device=>device.id));
  if(records.some(record=>!hasPlacedBindings(record,placedIds)))throw Error('루틴에 사용할 가전을 마이룸에 먼저 배치해 주세요.');
  if(records.some(isPrototypeRecipe))throw Error('루틴 도감에서 사용할 루틴을 선택해 주세요.');
  update(s=>{
    for(const record of records){
      const previous=s.savedRoutines.find(r=>r.templateId===record.templateId&&r.anchorId===record.anchorId);
      s.savedRoutines=s.savedRoutines.filter(r=>r.templateId!==record.templateId||r.anchorId!==record.anchorId);
      const next={...record};
      if(previous?.icon&&!next.icon)next.icon=previous.icon;
      if(!replaceCondition&&previous?.condition)next.condition=previous.condition;
      if(!replaceCondition&&previous?.demoSchedule)next.demoSchedule=true;
      if(!next.condition||!next.demoSchedule||(!next.dexId&&!next.personal&&(!next.condition.time||next.condition.rain||next.condition.minTemp!=null)))delete next.demoSchedule;
      if(next.condition===null)delete next.condition;
      s.savedRoutines.push(next);
      if(equipSpace)setEquipment(s,equipSpace,next);
    }
  });
}
function routine(bindings,template,deviceOptions){
  const applied={},exclusions={};
  for(const action of template.actions){
    const id=action.actionId, compatible=deviceOptions(action);
    if(compatible.some(d=>d.id===bindings[id])) applied[id]=bindings[id];
    else if(action.required) throw Error((action.label||'TV 켜기')+'에 연결할 기기를 선택해 주세요.');
    else exclusions[id]=compatible.length?'unselected':'no_device';
  }
  return {templateId:template.id,templateVersion:1,anchorId:template.anchor,actions:structuredClone(template.actions),bindings:applied,exclusions};
}

// These actions simulate the room sprites. The inventory supplies the individual unit IDs.
const customActions=[
  ...Object.values(powerOperations),
  {actionId:'light-dim',kind:'light',capability:'brightness.set',value:30,label:'조명 밝기 조절'},
  ...Object.values(commonModes),airOffTimer
];
export function customOptions(device){
  const kind=applianceKind(device);
  if(kind==='switch'||kind==='hub'){
    if(!(device.linkedLighting??placedRoutineAppliances().find(unit=>unit.id===device.id)?.linkedLighting))return [];
  }
  return customActions.filter(a=>a.kind===kind&&(!a.capability||!device.capability||device.capability===a.capability));
}
export function customRoutine(name,steps,recordId){
  name=name.trim();
  if(!name||name.length>32)throw Error('루틴 이름을 1~32자로 입력해 주세요.');
  if(!steps.length)throw Error('기기 동작을 하나 이상 골라 주세요.');
  const devices=registeredAppliances(),bindings={},selected=[],used=new Set();
  for(const {deviceId,operation} of steps){
    const device=devices.find(d=>d.id===deviceId);
    const action=device&&customOptions(device).find(a=>a.actionId===operation);
    const selection=operation===airOffTimer.actionId?'timer:'+deviceId:deviceId;
    if(!action||used.has(selection))throw Error('등록 기기와 동작을 다시 선택해 주세요.');
    used.add(selection);
    const actionId='step-'+selected.length;
    selected.push({...action,operation,actionId,required:true});
    bindings[actionId]=deviceId;
  }
  const template={id:recordId||'custom-'+Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join(''),anchor:'my-room',actions:selected};
  return {...routine(bindings,template,a=>devices.filter(d=>customOptions(d).some(o=>o.actionId===a.operation))),name,custom:true};
}

// Observation is opt-in and scoped to the current browser tab.
export const observing = new URLSearchParams(location.search).get('observe') === '1';
const observationKey = guestVisit ? 'lg-miniroom.guest.events' : 'lg-miniroom.events';
let guestSessionId;
function observationRows(){
  const rows=JSON.parse(sessionStorage.getItem(observationKey)||'[]');
  if(!Array.isArray(rows))throw Error('관찰 기록을 열 수 없어요.');
  return rows;
}
export function logCollection(k){
  logObservation('collection_added','dream','collection',null,catalogKey(k));
}
export function logObservation(event,room,source,templateId,productKey){
  if(!observing)return;
  try{
    const rows=observationRows();
    let sessionId=guestVisit ? guestSessionId : sessionStorage.getItem('lg-miniroom.session');
    if(!sessionId){
      sessionId=Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('');
      if(guestVisit)guestSessionId=sessionId;
      else sessionStorage.setItem('lg-miniroom.session',sessionId);
    }
    const row={event,sessionId,time:new Date().toISOString(),room,source};
    if(templateId)row.templateId=templateId;
    if(productKey)row.productKey=productKey;
    rows.push(row);
    sessionStorage.setItem(observationKey,JSON.stringify(rows));
  }catch{/* Observation storage is independent of room and routine storage. */}
}
export function exportObservation(){
  if(!observing)return;
  const rows=observationRows();
  const selected=guestVisit ? rows.filter(row=>row.sessionId===guestSessionId) : rows;
  const events=selected.map(({event,sessionId,time,room,source,templateId,productKey})=>({event,sessionId,time,room,source,templateId,productKey}));
  const file=new Blob([JSON.stringify({version:1,events},null,2)],{type:'application/json'});
  const link=document.createElement('a'),url=URL.createObjectURL(file);
  link.href=url;link.download='miniroom-observation-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
  link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
