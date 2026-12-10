import {dexStampIcon} from './dream-dex.mjs';
export function routineDisplayIcon(record){
  return dexStampIcon(record.dexId,validRoutineIcon(record.icon));
}

export const routineIcons = [
  ['❄️','냉방'], ['🧺','세탁'],
  ['🧹','청소'], ['💡','조명'], ['🌙','취침'], ['🌀','공기 청정']
];
export function validRoutineIcon(value){
  return value==='✨'||value==='📺'||routineIcons.some(([symbol])=>symbol===value) ? value : undefined;
}

export function hasPlacedBindings(record, placedIds, steps=record.actions){
  const bindings=record.bindings||{};
  const selected=Object.values(bindings);
  return Array.isArray(steps)&&steps.length>0&&selected.length>0&&
    selected.every(id=>placedIds.has(id))&&
    steps.every(step=>!step.required||placedIds.has(bindings[step.actionId]));
}

// Render only the coarse, public recipe snapshot in a friend's room and the import editor.
const productKinds={air:'에어컨',purifier:'공기청정기',tv:'TV',light:'조명',washer:'세탁기',dryer:'건조기',
  robot_vacuum:'로봇청소기',styler:'스타일러',hub:'AI 홈 허브',switch:'조명 스위치',humidifier:'가습기',dehumidifier:'제습기'};
export function routineProduct(step){
  const family=step.family||productKinds[step.kind]||'가전';
  return ({AI홈허브:'AI 홈 허브',조명스위치:'조명 스위치'})[family]||family;
}

export function friendSettings(recipe,nickname=recipe.sourceNickname){
  const box=document.createElement('dl');box.className='friend-hint';
  function row(name,value){
    const term=document.createElement('dt'),description=document.createElement('dd');
    term.textContent=name;description.textContent=value;box.append(term,description);
  }
  const period=recipe.timeBand;
  row('시간',['아침','점심','저녁','밤'].includes(period)?period+' 무렵':period||'시간 지정 없음');
  for(const step of recipe.steps||[]){
    const family=routineProduct(step);
    const mode=step.operation==='air-cool'?'냉방':step.operation==='light-dim'?'밝기 조절':step.label;
    row('제품 · 모드',family+' · '+mode);
  }
  if(recipe.weatherHint)row('날씨',recipe.weatherHint);
  const heading=document.createElement('h3');
  heading.textContent=nickname?nickname+'의 설정':'가져온 설정';
  const section=document.createElement('section');section.append(heading,box);
  return section;
}
