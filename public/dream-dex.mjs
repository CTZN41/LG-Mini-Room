import catalog from './dream-dex.json' with {type:'json'};
import {stockKey,ownedCount} from './dream-stock.mjs';
import {lifeScenes} from './routine-templates.mjs';
export {catalog};
export const legacyCards={'movie-night':'B03','rainy-evening-movie':'B03-01','fresh-morning':'B01-01','hot-humid-comfort':'B01-02'};
const families={tv:'TV',washer:'세탁기',dryer:'독립형건조기',purifier:'공기청정기',ac:'에어컨',monitor:'모니터',hub:'AI홈허브',switch:'조명스위치',humid:'가습기',dehumid:'제습기',fridge:'냉장고',robot:'로봇청소기',stick:'무선청소기'};
const sensors={TMSA2A4W:'공기질센서',TMSMAA4W:'모션·조도센서',TMSTAA4W:'온습도센서'};
const cards=new Map(catalog.flatMap(p=>[[p.id,[p,null]],...p.variants.map(v=>[v.id,[p,v]])]));
export function lookupPlan(id){const card=cards.get(id);return card?cardPlan(...card):null}
export function matchesProduct(unit,family){
  if(unit.kind==='light'&&family==='조명스위치')return true;
  if(unit.kind==='tv'&&family==='TV')return true;
  if(unit.kind==='curtain')return family==='커튼';
  const [,kind,code]=String(stockKey(unit.k)).split(':');
  if(kind==='washer'&&family!=='세탁기'){
    const sub=(typeof ProductCatalog!=='undefined'?ProductCatalog.productType?.(unit.k):undefined)??unit.subtype;
    return family===(sub==='세탁기'?'독립형세탁기':sub);
  }
  return family===(kind==='sensor'?sensors[code]:families[kind]);
}
const manualSteps={
  '모션·조도센서':'동선의 움직임과 밝기 확인','온습도센서':'실내 온도와 습도 읽기','공기질센서':'실내 공기질 읽기',
  AI홈허브:'허브에서 연결 기기 상태 확인',냉장고:'수납 후 냉장고 문 닫힘 확인',모니터:'작업 화면과 입력 확인',
  가습기:'물통과 실내 습도 확인 후 가습 준비',제습기:'배수통 확인 후 제습 준비',무선청소기:'틈새를 직접 청소',
  워시콤보:'세탁·건조 연속 코스 확인',워시타워:'세탁물을 건조통으로 옮기고 코스 확인',
  독립형건조기:'필터와 건조 코스 확인',독립형세탁기:'세탁물과 코스 확인',세탁기:'세탁물과 코스 확인'
};
const devices={
  TV:['tv','tv-on','TV 켜기'],조명스위치:['light','light-on','조명 켜기'],
  에어컨:['air','air-cool','냉방'],공기청정기:['purifier','air-clean','자동 청정'],
  로봇청소기:['robot_vacuum','robot-clean','바닥 청소'],커튼:['curtain','curtain-close','커튼 닫기']
};
function planSteps(parent,detail){
  const id=detail?.id||parent.id;
  let families=[...parent.products,...(detail?.extra||[])];
  if(id==='B03')families.push('조명스위치','커튼');
  return [...new Set(families)].map(family=>{
    const when=detail?.when||[];
    let [kind,operation,label]=devices[family]||['guide','guide',manualSteps[family]||family+' 확인'];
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
    if(family==='로봇청소기'&&id==='B13-02'){operation='guide';label='청소 완료 확인'}
    return {family,kind,operation,actionId:family,label,required:parent.products.includes(family)&&!(parent.id==='B03'&&kind==='light'),
      ...(['air-cool','light-dim'].includes(operation)?{value}:{})};
  });
}
export function dexProducts(items,state,washerType,starterSwitches={}){
  const kinds=new Set();
  const owned=new Set((state?.collection||[]).map(stockKey));
  for(const o of items||[]){
    if(!o||o.exhibit||o.bundleId!=null)continue;
    const key=stockKey(o.k);
    if(!(owned.has(key)&&ownedCount(state,key))&&!Object.hasOwn(starterSwitches,key))continue;
    const [source,kind,code]=key.split(':');
    if(source!=='catalog'||!code)continue;
    const product=kind==='sensor'?sensors[code]:families[kind];
    if(product)kinds.add(product);
    if(kind==='washer'){
      const sub=washerType(key,code,o.k);
      if(sub==='세탁기')kinds.add('독립형세탁기');
      if(sub==='워시콤보'||sub==='워시타워')kinds.add(sub);
    }
  }
  return [...kinds].sort();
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
export function inheritLegacy(earned,ids){
  for(const id of ids){
    const card=legacyCards[id];
    if(card&&!['movie-night','rainy-evening-movie'].includes(id)){earned.add(card.split('-')[0]);earned.add(card)}
  }
}
// Discovery requirements, personal defaults and device operations are separate contracts.
export function cardPlan(parent,detail=null){
  const id=detail?.id||parent.id;
  const mapped=lifeScenes.find(scene=>legacyCards[scene.id]===id);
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
  return {id,name:detail?.name||parent.name,discover:{products:[...parent.products,...(detail?.extra||[])],when:detail?.when||[]},
    defaults:mapped?.defaults||defaults,templateId:mapped?.id||null,steps,
    guidance:[detail?.routine,...steps.filter(s=>s.family!=='커튼').map(describeStep)].filter(Boolean).join(' · ')};
}

export function describeStep(step){
  const setting=step.operation==='air-cool'?' '+step.value+'℃':step.operation==='light-dim'?' '+step.value+'%':'';
  return step.family+' · '+step.label+setting+(step.operation==='guide'?' (직접 확인)':'');
}
