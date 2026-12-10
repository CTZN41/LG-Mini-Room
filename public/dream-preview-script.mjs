// What a dream-room routine preview shows besides the appliances themselves: the order its steps play in,
// the starting state of "turn off" routines, what triggers it, the values shown in the room's corner and the
// atmosphere of the condition it was discovered under. Values are staged for the preview, not measured.

const OFF_TO_ON={'tv-off':'tv-on','light-off':'light-on','switch-off':'switch-on','hub-lights-off':'hub-lights-on','air-off':'air-cool'};
export const offOperations=new Set(Object.keys(OFF_TO_ON));
export const onOperationFor=operation=>OFF_TO_ON[operation]||null;
export const isOffRoutine=steps=>steps.some(step=>offOperations.has(step.operation));

const group={조명:'light',조명스위치:'light',AI홈허브:'light',에어컨:'air',공기청정기:'air2',제습기:'air2',가습기:'air2',
  세탁기:'laundry',독립형세탁기:'laundry',워시타워:'laundry',워시콤보:'laundry',독립형건조기:'laundry',
  로봇청소기:'robot',TV:'screen',모니터:'screen'};
const onOrder=['light','air','air2','laundry','robot','screen'];
const offOrder=['screen','air','air2','robot','laundry','light'];
// Lights first and the screen last when something starts; the screen first and the lights last when winding down.
export function stageOrder(steps){
  const order=isOffRoutine(steps)?offOrder:onOrder;
  const rank=step=>{const index=order.indexOf(group[step.family]);return index<0?order.length:index};
  return steps.map((step,index)=>({step,index})).sort((a,b)=>rank(a.step)-rank(b.step)||a.index-b.index).map(entry=>entry.step);
}

export const sensorText={'모션·조도센서':'움직임과 밝기를 감지했어요','온습도센서':'온도와 습도를 확인했어요','공기질센서':'공기질을 확인했어요'};
// Products that are part of a routine's situation without being something it switches.
const contextText={세탁기:'세탁 중이에요',독립형세탁기:'세탁 중이에요',워시타워:'세탁 중이에요',워시콤보:'세탁 중이에요',
  독립형건조기:'건조 중이에요',제습기:'제습 중이에요',가습기:'가습 중이에요'};
export const contextEffect={세탁기:'washer',독립형세탁기:'washer',워시타워:'washer',워시콤보:'washer',독립형건조기:'washer',
  제습기:'dehumid-auto',가습기:'humidify'};
export function triggerLines(products,stepFamilies){
  const lines=[];
  for(const family of products){
    if(sensorText[family])lines.push({family,text:family+'가 '+sensorText[family]});
    else if(contextText[family]&&!stepFamilies.has(family))lines.push({family,text:family+'가 '+contextText[family],context:true});
  }
  return lines;
}

const bands={morning:['아침','07:30'],day:['낮','13:00'],evening:['저녁','18:30'],night:['밤','23:00']};
const weatherLabels=[['rain','비 오는 날'],['snowOrMixed','눈·진눈깨비'],['hot','더운 날'],['cold','쌀쌀한 날'],['humid','습한 날'],['dry','건조한 날']];
export function ambientFor(when=[]){
  const tags=new Set(when);
  const band=Object.keys(bands).find(key=>tags.has(key))||null;
  const weather=tags.has('snowOrMixed')?'snow':tags.has('rain')?'rain':null;
  const temperature=tags.has('hot')?'hot':tags.has('cold')?'cold':null;
  const humid=tags.has('humid');
  return {band,weather,temperature,humid,any:!!(band&&band!=='day')||!!weather||!!temperature||humid};
}
export function clockLabel(when=[],date=new Date()){
  const tags=new Set(when);
  const band=Object.keys(bands).find(key=>tags.has(key));
  const day=tags.has('weekday')?'평일 ':tags.has('weekend')?'주말 ':'';
  if(band)return day+bands[band][0]+' '+bands[band][1];
  const kst=new Date(date.getTime()+9*3600000).toISOString().slice(11,16);
  return day+kst;
}
export function weatherLabel(when=[]){
  const tags=new Set(when);
  return weatherLabels.filter(([key])=>tags.has(key)).map(([,label])=>label).join(' · ');
}

// Rows under the clock. `family` names the step whose moment starts the change; `start` rows move from the beginning.
export function hudRows(plan){
  const when=new Set(plan.discover.when||[]),steps=plan.steps,products=plan.discover.products;
  const rows=[];
  const cool=steps.find(step=>step.operation==='air-cool'&&step.value!=null);
  if(cool)rows.push({id:'temp',label:'실내 온도',from:cool.value+(when.has('hot')?5:3),to:cool.value,unit:'℃',family:cool.family});
  const purify=steps.find(step=>step.kind==='purifier');
  if(purify||products.includes('공기질센서'))rows.push({id:'dust',label:'미세먼지',words:purify?.operation==='air-quiet'?['보통','좋음']:['나쁨','좋음'],
    ...(purify?{family:purify.family}:{start:true})});
  if(products.includes('제습기'))rows.push({id:'humidity',label:'습도',from:75,to:50,unit:'%',start:true});
  else if(products.includes('가습기'))rows.push({id:'humidity',label:'습도',from:35,to:50,unit:'%',start:true});
  const light=steps.find(step=>['light-dim','light-on','light-off','switch-on','switch-off','hub-lights-on','hub-lights-off'].includes(step.operation));
  if(light){
    if(light.operation==='light-dim')rows.push({id:'light',label:'조명 밝기',from:100,to:light.value??50,unit:'%',family:light.family});
    else{
      const off=offOperations.has(light.operation);
      rows.push({id:'light',label:'조명',words:off?['켜짐','꺼짐']:['꺼짐','켜짐'],family:light.family});
    }
  }
  return rows.slice(0,3);
}
