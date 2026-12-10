import catalog from './dream-dex.json' with {type:'json'};
import {stockKey,ownedCount} from './dream-stock.mjs';
export {catalog};
export const legacyCards={'movie-night':'B03','rainy-evening-movie':'B03-01','fresh-morning':'B01-01','hot-humid-comfort':'B01-02'};
const families={tv:'TV',washer:'세탁기',dryer:'독립형건조기',purifier:'공기청정기',ac:'에어컨',monitor:'모니터',hub:'AI홈허브',switch:'조명스위치',humid:'가습기',dehumid:'제습기',fridge:'냉장고',robot:'로봇청소기',stick:'무선청소기',light:'조명'};
const sensors={TMSA2A4W:'공기질센서',TMSMAA4W:'모션·조도센서',TMSTAA4W:'온습도센서'};
const cards=new Map(catalog.flatMap(p=>[[p.id,[p,null]],...p.variants.map(v=>[v.id,[p,v]])]));
const symbols={TV:'📺',에어컨:'❄️',공기청정기:'🌀',조명:'💡',조명스위치:'💡',로봇청소기:'🧹',가습기:'💧',제습기:'💧',독립형건조기:'🧺',세탁기:'🧺'};
export function dexStampIcon(id,selectedIcon){
  const [category,variant]=cards.get(id)||[];
  if(!variant&&selectedIcon)return selectedIcon;
  if(category)return category.products.map(f=>symbols[f]).find(Boolean)||'✨';
}
export const activeCard=id=>cards.has(id);
export const dexTotal=cards.size;
export const localDexKey='miniroom.demo.dream-dex.v1';
export const localDexAwards=cache=>new Set((cache?.earned||[]).filter(activeCard));
export function lookupPlan(id){const card=cards.get(id);return card?cardPlan(...card):null}
// These four identifiers belonged to the original preset editor.
const prototypeCards=new Map([
  ...Object.entries(legacyCards),['room-comfort','B01'],['cleaning-time','B15'],['clothes-care',null]
]);
export function isPrototypeRecipe(record){
  return record&&!record.dexId&&!record.personal&&!record.importId&&prototypeCards.has(record.sceneId||record.templateId);
}
export function migrateFurnitureLinks(layout){
  let changed=false;
  for(const items of Object.values(layout?.layouts||{})){
    for(const item of Array.isArray(items)?items:[]){
      if(!item?.routineIds?.some(id=>prototypeCards.has(id)))continue;
      item.routineIds=[...new Set(item.routineIds.filter(id=>prototypeCards.get(id)!==null).map(id=>prototypeCards.has(id)?'dex-'+prototypeCards.get(id):id))];
      changed=true;
    }
  }
  return changed;
}
export function equippedRefs(state,space){
  const value=state?.equippedRoutines?.[space];
  return Array.isArray(value)?value:value?[value]:[];
}
export function dreamCategory(ref){
  if(ref?.anchorId!=='dream-room'||typeof ref.templateId!=='string'||!ref.templateId.startsWith('dex-'))return null;
  return cards.get(ref.templateId.slice(4))?.[0]||null;
}
export function dreamEquipWeight(state){
  const categories=new Set(equippedRefs(state,'dream').map(dreamCategory).filter(Boolean));
  // One weight unit earns half an EXP per hour. The first equipped category counts twice.
  return categories.size?categories.size+1:0;
}
export function sameRoutine(a,b){
  return !!a&&!!b&&a.templateId===b.templateId&&a.anchorId===b.anchorId;
}
export function writeEquipment(state,space,refs){
  state.equippedRoutines??={};
  if(!refs.length)delete state.equippedRoutines[space];
  else state.equippedRoutines[space]=refs.length===1?refs[0]:refs;
}
function migrateEquipment(state,record,replacement){
  for(const space of Object.keys(state.equippedRoutines||{})){
    const refs=equippedRefs(state,space);
    if(!refs.some(ref=>sameRoutine(ref,record)))continue;
    const rest=refs.filter(ref=>!sameRoutine(ref,record));
    if(replacement&&!rest.some(ref=>sameRoutine(ref,replacement)))rest.push(replacement);
    writeEquipment(state,space,rest);
  }
}
function replacePresets(state){
  if(!state.savedRoutines.some(isPrototypeRecipe))return false;
  const existing=new Set(state.savedRoutines.filter(r=>r?.dexId).map(r=>r.templateId));
  state.savedRoutines=state.savedRoutines.flatMap(record=>{
    if(!isPrototypeRecipe(record))return [record];
    const id=prototypeCards.get(record.sceneId||record.templateId);
    const templateId='dex-'+id;
    migrateEquipment(state,record,id?{templateId,anchorId:'my-room'}:null);
    if(!id)return [];
    if(existing.has(templateId))return [];
    existing.add(templateId);
    const plan=lookupPlan(id),bindings={},exclusions={};
    const actions=plan.steps.map(step=>{
      const prior=record.actions?.find(a=>(a.operation||a.actionId)===step.operation);
      const key=prior?.actionId||step.operation;
      if(record.bindings?.[key])bindings[step.actionId]=record.bindings[key];
      else exclusions[step.actionId]=record.exclusions?.[key]||'no_device';
      return Number.isFinite(step.value)&&Number.isFinite(prior?.value)?{...step,value:prior.value}:step;
    });
    return [{...record,templateId,anchorId:'my-room',templateVersion:1,custom:true,dexId:id,
      name:plan.name,icon:record.icon||({B03:'📺',B01:'❄️',B15:'🧹'})[id],guidance:plan.guidance,actions,bindings,exclusions}];
  });
  return true;
}
export const unsupportedRoutineStep=step=>step?.operation==='guide'||
  step?.operation==='curtain-close'||step?.actionId==='curtain-close'||step?.kind==='curtain'||step?.family==='커튼';
const obsoleteCurtainId=id=>id==='curtain-close'||id==='커튼';
const obsoleteCurtainLabel=label=>label==='커튼'||label==='커튼 닫기';
// Reconcile catalog recipes without touching personal device choices, schedules or rewards.
export function reconcileSavedCards(state){
  if(!Array.isArray(state?.savedRoutines))return false;
  let changed=replacePresets(state);
  const refs=equippedRefs(state,'dream'),seen=new Set();
  const latest=refs.slice().reverse().filter(ref=>{
    const category=dreamCategory(ref);
    if(!category)return true;
    if(seen.has(category.id))return false;
    seen.add(category.id);return true;
  }).reverse();
  if(latest.length!==refs.length){writeEquipment(state,'dream',latest);changed=true}
  state.savedRoutines=state.savedRoutines.filter(record=>{
    const hasManual=record?.actions?.some(step=>step?.operation==='guide');
    const hasObsoleteStep=record?.actions?.some(unsupportedRoutineStep);
    const hasObsoleteFields=[record?.bindings,record?.exclusions].some(map=>Object.keys(map||{}).some(obsoleteCurtainId))||
      record?.omitted?.some(obsoleteCurtainLabel);
    if(!record?.dexId&&!hasObsoleteStep&&!hasObsoleteFields)return true;
    const plan=lookupPlan(record.dexId);
    const steps=record.dexId?plan?.steps:record.actions?.filter(step=>!unsupportedRoutineStep(step));
    if(!steps?.length){
      migrateEquipment(state,record,null);
      changed=true;
      return false;
    }
    const before=JSON.stringify(record);
    if(plan){
      record.name=plan.name;
      record.guidance=plan.guidance;
    }else if(hasManual){
      delete record.guidance;
      delete record.omitted;
    }
    if(record.omitted?.some(obsoleteCurtainLabel))record.omitted=record.omitted.filter(label=>!obsoleteCurtainLabel(label));
    const ids=new Set(steps.map(s=>s.actionId));
    for(const map of [record.bindings,record.exclusions]){
      for(const id of Object.keys(map||{}))if(!ids.has(id))delete map[id];
    }
    record.actions=steps.map(step=>{
      const saved=record.actions?.find(a=>a.actionId===step.actionId&&a.operation===step.operation);
      return Number.isFinite(step.value)&&Number.isFinite(saved?.value)?{...step,value:saved.value}:step;
    });
    if(before!==JSON.stringify(record))changed=true;
    return true;
  });
  return changed;
}
export function matchesProduct(unit,family){
  if(unit.kind==='light'&&!String(unit.k).startsWith('catalog:')&&family==='조명스위치')return true;
  if(unit.kind==='tv'&&family==='TV')return true;
  const [,kind,code]=String(stockKey(unit.k)).split(':');
  if(kind==='washer'&&family!=='세탁기'){
    // A drum washer that the catalog has no sub-type for is still a plain washer, as the discovery rules count it.
    const catalogType=typeof ProductCatalog!=='undefined'?ProductCatalog.productType?.(unit.k)||(ProductCatalog.hasModel?.(unit.k)?'세탁기':undefined):undefined;
    const sub=catalogType??unit.subtype;
    return family===(sub==='세탁기'?'독립형세탁기':sub);
  }
  return family===(kind==='sensor'?sensors[code]:families[kind]);
}
const devices={
  조명:['light','light-on','조명 켜기'],TV:['tv','tv-on','TV 켜기'],조명스위치:['light','light-on','조명 켜기'],
  에어컨:['air','air-cool','냉방'],공기청정기:['purifier','air-clean','자동 청정'],
  로봇청소기:['robot_vacuum','robot-clean','바닥 청소']
};
function planSteps(parent,detail){
  const id=detail?.id||parent.id;
  let families=[...(parent.actionProducts??parent.products),...(detail?.extra||[])];
  if(id==='B03')families.push('조명스위치');
  const steps=[...new Set(families)].map(family=>{
    const when=detail?.when||[];
    let [kind,operation,label]=devices[family];
    let value;
    if(kind==='air')value=when.includes('night')?27:when.includes('hot')?24:when.includes('morning')?26:25;
    if(kind==='air'&&when.includes('cold')){operation='air-off';label='냉방 끄기'}
    if(kind==='purifier'&&(when.includes('night')||['B01-01','B01-71','B03-71'].includes(id))){operation='air-quiet';label='저소음 청정'}
    if(kind==='light'&&detail&&parent.id!=='B03'&&(when.includes('night')||when.includes('evening'))){
      operation='light-dim';label='조명 밝기 조절';value=when.includes('night')?20:55;
    }
    if(family==='TV'&&id==='B19-01'){operation='tv-off';label='TV 끄기'}
    if(family==='에어컨'&&id==='B05-03'){operation='air-off';label='냉방 종료'}
    if(family==='조명스위치'&&id==='B19-01'){operation='light-off';label='조명 끄기'}
    if(family==='조명스위치'&&parent.id==='B03'){operation='light-dim';label='조명 밝기 조절';value=when.includes('night')?15:when.includes('evening')?20:when.includes('morning')?65:30}
    if(family==='로봇청소기'&&(['B35','B37'].includes(parent.id)||['B01-71','B03-71'].includes(id))){operation='robot-pause';label='청소 일시 정지'}
    const override=parent.commands?.[family];
    if(override){
      operation=override;
      label={'tv-off':'TV 끄기','light-off':'조명 끄기','air-off':'냉방 종료','air-quiet':'저소음 청정','light-dim':'조명 밝기 조절'}[operation];
      if(operation==='light-dim')value=45;
    }
    return {family,kind,operation,actionId:family,label,required:parent.products.includes(family)&&!(parent.id==='B03'&&kind==='light'),
      ...(['air-cool','light-dim'].includes(operation)?{value}:{})};
  });
  const context=[...parent.products,...(detail?.extra||[])];
  if(context.includes('AI홈허브')&&context.includes('조명스위치')){
    const off=steps.some(step=>step.operation==='light-off');
    if(!steps.some(step=>step.family==='조명스위치'))steps.push({family:'조명스위치',kind:'switch',actionId:'조명스위치',
      operation:off?'switch-off':'switch-on',label:'스위치 연결 조명 모두 '+(off?'끄기':'켜기'),required:false});
    steps.push({family:'AI홈허브',kind:'hub',actionId:'AI홈허브',operation:off?'hub-lights-off':'hub-lights-on',
      label:'허브로 연결 조명 '+(off?'끄기':'켜기'),required:false});
  }
  return steps;
}
export function dexProductGroups(items,state,washerType,starterSwitches={}){
  const groups=new Map();
  function add(family,item){
    if(!family)return;
    if(!groups.has(family))groups.set(family,[]);
    groups.get(family).push(item);
  }
  const owned=new Set((state?.collection||[]).map(stockKey));
  for(const o of items||[]){
    if(!o||o.exhibit||o.bundleId!=null)continue;
    const key=stockKey(o.k);
    if(!(owned.has(key)&&ownedCount(state,key))&&!Object.hasOwn(starterSwitches,key))continue;
    const [source,kind,code]=key.split(':');
    if(source!=='catalog'||!code)continue;
    const product=kind==='sensor'?sensors[code]:families[kind];
    add(product,o);
    if(kind==='washer'){
      const sub=washerType(key,code,o.k);
      if(sub==='세탁기')add('독립형세탁기',o);
      if(sub==='워시콤보'||sub==='워시타워')add(sub,o);
    }
  }
  return groups;
}
export function dexProducts(items,state,washerType,starterSwitches){
  return [...dexProductGroups(items,state,washerType,starterSwitches).keys()].sort();
}
const weatherRules={
  hot:w=>Number.isFinite(w.temperature)&&w.temperature>=28,
  cold:w=>Number.isFinite(w.temperature)&&w.temperature<=10,
  humid:w=>Number.isFinite(w.humidity)&&w.humidity>=70,
  dry:w=>Number.isFinite(w.humidity)&&w.humidity<=40,
  rain:w=>w.precipitation!=null?w.precipitation==='rain':w.raining===true,
  snowOrMixed:w=>['snow','mixed'].includes(w.precipitation)
};
function timeTags(at){
  const d=new Date(at+9*3600000),hour=d.getUTCHours();
  return new Set([hour<6||hour>=20?'night':hour<9?'morning':hour<17?'day':'evening',[0,6].includes(d.getUTCDay())?'weekend':'weekday']);
}
// One saved arrangement at one location, with inclusive endpoints.
export function evaluateSpan(products,start,end,observations,earned){
  if(end<start||new Set(products).size<2)return;
  const kinds=new Set(products),bands=[timeTags(start)];
  for(let at=(Math.floor(start/3600000)+1)*3600000;at<=Math.min(end,start+7*86400000);at+=3600000)bands.push(timeTags(at));
  const samples=observations.filter(w=>{const at=Date.parse(w.observedAt);return at>=start&&at<=end})
    .map(w=>({w,tags:timeTags(Date.parse(w.observedAt))}));
  for(const parent of catalog){
    if(parent.products.length<2||!parent.products.every(k=>kinds.has(k)))continue;
    earned.add(parent.id);
    for(const v of parent.variants){
      if(earned.has(v.id)||!v.extra.every(k=>kinds.has(k)))continue;
      const match=v.when.some(k=>weatherRules[k])
        ?samples.some(({w,tags})=>v.when.every(k=>weatherRules[k]?weatherRules[k](w):tags.has(k)))
        :bands.some(tags=>v.when.every(k=>tags.has(k)));
      if(match)earned.add(v.id);
    }
  }
}
// Discovery requirements, personal defaults and device operations are separate contracts.
export function cardPlan(parent,detail=null){
  const id=detail?.id||parent.id;
  const defaults={};
  const bands={morning:'아침',day:'활동 시간',evening:'저녁',night:'밤'};
  for(const term of detail?.when||[]){
    if(bands[term])defaults.band=bands[term];
    if(term==='weekday'||term==='weekend')defaults.days=term;
    if(term==='rain')defaults.rain=true;
    if(term==='hot')defaults.minTemp=28;
    if(term==='humid')defaults.minHumidity=70;
    if(term==='cold')defaults.maxTemp=10;
    if(term==='dry')defaults.maxHumidity=40;
    if(term==='snowOrMixed')defaults.precipitation=['snow','mixed'];
  }
  const steps=planSteps(parent,detail);
  return {id,name:detail?.name||parent.name,previewFamily:detail?.previewFamily||parent.previewFamily,discover:{products:[...parent.products,...(detail?.extra||[])],when:detail?.when||[]},
    defaults,steps,
    guidance:steps.map(describeStep).join(' · ')};
}

export function describeStep(step){
  const setting=step.operation==='air-cool'?' '+step.value+'℃':step.operation==='light-dim'?' '+step.value+'%':'';
  return step.family+' - '+step.label+setting;
}
