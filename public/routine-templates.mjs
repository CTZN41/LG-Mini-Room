export const routineIcons = [
  ['❄️','냉방'], ['🧺','세탁'],
  ['🧹','청소'], ['💡','조명'], ['🌙','취침'], ['🌀','공기 청정']
];
export function validRoutineIcon(value){
  return value==='✨'||value==='📺'||routineIcons.some(([symbol])=>symbol===value) ? value : undefined;
}

export const actions = [
  {actionId:'tv-on',kind:'tv',capability:'power.set',value:true,required:true},
  {actionId:'light-dim',kind:'light',capability:'brightness.set',value:30,required:false},
  {actionId:'curtain-close',kind:'curtain',capability:'position.set',value:'closed',required:false}
];
export const movieTemplate={id:'movie-night',name:'영화 보기',anchor:'sofa',actions};
const purifyAir={actionId:'air-clean',kind:'purifier',capability:'mode.set',value:'auto',label:'자동 청정',required:false};
export const applianceTemplates=[
  {id:'room-comfort',name:'쾌적한 방',anchor:'air',actions:[
    {actionId:'air-cool',kind:'air',capability:'mode.set',value:'cool',label:'냉방',required:true},
    purifyAir
  ]},
  {id:'clothes-care',name:'의류 관리',anchor:'washer',actions:[
    {actionId:'wash-normal',kind:'washer',capability:'cycle.set',value:'normal',label:'표준 세탁',required:true},
    {actionId:'style-refresh',kind:'styler',capability:'cycle.set',value:'refresh',label:'리프레시',required:false}
  ]},
  {id:'cleaning-time',name:'청소 시간',anchor:'robot_vacuum',actions:[
    {actionId:'robot-clean',kind:'robot_vacuum',capability:'operation.set',value:'start',label:'바닥 청소',required:true},
    purifyAir
  ]}
];

// Scene identity describes the purpose, independently of a member's triggers and device IDs.
const airPowerSteps=[
  {operation:'air-on',kind:'air',label:'에어컨 켜기',required:true},
  {operation:'purifier-on',kind:'purifier',label:'공기청정기 켜기',required:false}
];
export const lifeScenes=[
  {id:'fresh-morning',kinds:['ac','purifier'],unlock:{band:'아침'},defaults:{days:'weekday',time:'07:00'},name:'상쾌한 기상',description:'아침에 방을 시원하게 하고 공기를 정리해요.',
    unlockHint:'수집한 에어컨과 공기청정기를 드림룸에 함께 놓고 아침 6~9시를 맞으세요.',
    question:'보통 몇 시에 일어나세요?',trigger:'기상 요일과 시각',steps:airPowerSteps},
  {id:'hot-humid-comfort',kinds:['ac','purifier'],unlock:{minTemp:28,minHumidity:70},defaults:{band:'하루',minTemp:28,minHumidity:70},name:'후텁지근한 날',description:'밖이 덥고 습할 때 방을 시원하고 쾌적하게 해요.',
    unlockHint:'수집한 에어컨과 공기청정기를 드림룸에 함께 놓으세요. 바깥 기온 28℃ 이상, 습도 70% 이상이면 열려요.',
    question:'바깥 기온과 습도가 어느 정도일 때 켤까요?',trigger:'바깥 기온과 습도',
    exampleWeather:{minTemp:28,minHumidity:70},steps:airPowerSteps},
  {id:'movie-night',name:'영화 보기',kinds:['tv','switch'],unlock:{},defaults:{},trigger:'직접 시작',question:'언제 영화를 볼까요?',
    unlockHint:'TV와 조명 스위치를 내 드림룸에 함께 놓으세요.',description:'원하는 순간에 영화를 시작해요.',
    steps:[{operation:'tv-on',kind:'tv',label:'TV 켜기',required:true},{operation:'light-dim',kind:'light',label:'조명 밝기 조절',required:false}]},
  {id:'rainy-evening-movie',name:'비 오는 저녁 영화',kinds:['tv','switch'],unlock:{band:'저녁',rain:true},defaults:{band:'저녁',rain:true},
    trigger:'저녁 · 비',question:'비 오는 어느 시간에 영화를 볼까요?',unlockHint:'TV와 조명 스위치를 내 드림룸에 함께 놓고 비 오는 저녁을 맞으세요.',
    description:'밖에 비가 오는 저녁에 영화를 시작해요.',steps:[{operation:'tv-on',kind:'tv',label:'TV 켜기',required:true}]}

];

export function hasPlacedBindings(record, placedIds, steps=record.actions){
  const bindings=record.bindings||{};
  const selected=Object.values(bindings);
  return Array.isArray(steps)&&steps.length>0&&selected.length>0&&
    selected.every(id=>placedIds.has(id))&&
    steps.every(step=>!step.required||placedIds.has(bindings[step.actionId]));
}

// Render only the coarse, public recipe snapshot in a friend's room and the import editor.
export function friendSettings(recipe,nickname=recipe.sourceNickname){
  const kinds={air:'에어컨',purifier:'공기청정기',tv:'TV',light:'조명',washer:'세탁기',dryer:'건조기',
    robot_vacuum:'로봇청소기',styler:'스타일러',curtain:'커튼'};
  const box=document.createElement('dl');box.className='friend-hint';
  function row(name,value){
    const term=document.createElement('dt'),description=document.createElement('dd');
    term.textContent=name;description.textContent=value;box.append(term,description);
  }
  const period=recipe.timeBand;
  row('시간',['아침','점심','저녁','밤'].includes(period)?period+' 무렵':period||'시간 지정 없음');
  for(const step of recipe.steps||[]){
    const family=step.family||kinds[step.kind]||'가전';
    const mode=step.operation==='air-cool'?'냉방':step.operation==='light-dim'?'밝기 조절':step.label;
    row('제품 · 모드',family+' · '+mode);
  }
  if(recipe.weatherHint)row('날씨',recipe.weatherHint);
  const heading=document.createElement('h3');
  heading.textContent=nickname?nickname+'의 설정':'가져온 설정';
  const section=document.createElement('section');section.append(heading,box);
  return section;
}
