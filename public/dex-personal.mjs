import {routineIcons,validRoutineIcon,friendSettings} from './routine-templates.mjs';
import {dexStampIcon,lookupPlan,matchesProduct} from './dream-dex.mjs';
import {validateRule,needsWeather} from './routine-conditions.mjs';
import {accountHome,confirmLocation,locationNames,locationHelp} from './routine-location.mjs';
import {places} from './routine-places.mjs';
import {airOffTimer} from './appliance-controls.mjs';

function supportsFamily(unit,family){
  return matchesProduct(unit,family)||(family==='조명스위치'&&unit.registeredLight);
}
function supportsStep(unit,step){
  if(step.kind==='switch'||step.kind==='hub')return supportsFamily(unit,step.family)&&unit.linkedLighting===true;
  if(step.family==='조명스위치'&&unit.linkedLighting===false)return false;
  return supportsFamily(unit,step.family);
}

export function missingCardFamilies(plan, units){
  return plan.steps.filter(step=>step.required&&!units.some(unit=>supportsStep(unit,step)))
    .map(step=>step.family);
}

export function compileCard(plan, units, {prior, copy, picks={}, values={}, condition, place}={}){
  const templateId=copy?'dex-import-'+copy.id:'dex-'+plan.id;
  const bindings={},exclusions={},actions=[],ambiguous=[];
  for(const step of plan.steps){
    const options=units.filter(unit=>supportsStep(unit,step));
    let selected=picks[step.actionId]??prior?.bindings[step.actionId];
    if(selected===undefined&&!copy&&!prior&&options.length===1&&!['switch','hub'].includes(step.kind))selected=options[0].id;
    if(!options.some(unit=>unit.id===selected))selected='';
    if(selected)bindings[step.actionId]=selected;
    else{
      exclusions[step.actionId]=options.length?'unselected':'no_device';
      if(step.required)ambiguous.push(step.actionId);
    }
    const value=values[step.actionId]??prior?.actions?.find(a=>a.actionId===step.actionId)?.value??step.value;
    if(step.operation==='air-cool'&&(!Number.isInteger(value)||value<18||value>30))throw Error('냉방 온도는 18~30℃로 설정하세요.');
    if(step.operation==='light-dim'&&(!Number.isInteger(value)||value<1||value>100))throw Error('조명 밝기는 1~100%로 설정하세요.');
    actions.push({...step,...(value!=null?{value}:{})});
  }
  const rule=condition===undefined?(prior?prior.condition:copy?null:plan.defaults):condition;
  if(rule&&Object.keys(rule).length)validateRule(rule);
  return {ambiguous,record:{templateId,anchorId:'my-room',templateVersion:1,custom:true,dexId:plan.id,name:plan.name,
    actions,bindings,exclusions,condition:rule&&Object.keys(rule).length?{...rule}:null,place:place??prior?.place??null,
    ...(copy?{importId:copy.id}:{}),guidance:plan.guidance}};
}

export function createPersonalEditor({model,afterSave,notice,member}){
  const dialog=document.getElementById('dexPersonal'),form=dialog.querySelector('form');
  function node(tag,text){const el=document.createElement(tag);el.textContent=text;return el}
  const fields=dialog.querySelector('section'),status=dialog.querySelector('output');
  dialog.querySelector('.close').onclick=()=>dialog.close();
  async function open(id,{copy=null,quick=false,prior=null,seedDevice=null,equip=false}={}){
    const direct=id==null,plan=direct?null:lookupPlan(id);
    if(!direct&&!plan)throw Error('도감 카드를 찾을 수 없어요.');
    if(!direct&&!copy&&!prior){
      let earned;
      if(member){
        const r=await fetch('/api/members/dream-discoveries',{cache:'no-store'});
        if(!r.ok)throw Error('내 도감을 다시 열어 주세요.');
        earned=(await r.json()).dex.earned;
      }else earned=JSON.parse(localStorage.getItem('miniroom.demo.dream-dex.v1')||'{}').earned||[];
      if(!earned.includes(id))throw Error('내 드림룸에서 먼저 발견해 주세요.');
    }
    let key=copy?'dex-import-'+copy.id:direct?prior?.templateId:'dex-'+id;
    prior??=model.state.savedRoutines.find(r=>r.templateId===key||(direct&&copy&&r.templateId==='friend-import-'+copy.id));
    if(direct&&prior)key=prior.templateId;
    const units=model.placedRoutineAppliances(),region=member?'home':prior?.place||model.state.weatherPlace||'';
    const initial=direct?{record:{actions:[],condition:prior?.condition,place:region}}:compileCard(plan,units,{prior,copy,place:region});
    const inheritedIcon=plan&&id.includes('-')?dexStampIcon(id):null;
    let icon=inheritedIcon||validRoutineIcon(prior?.icon)||validRoutineIcon(copy?.icon);
    const save=async record=>{
      if(icon)record.icon=icon;
      if(member&&model.homeSource==='demo'&&record.condition&&!record.condition.event)record.demoSchedule=true;
      model.saveRoutines([record],{replaceCondition:true,equipSpace:equip?'my':undefined});await globalThis.miniroomStorage?.whenSynced?.();
      if(dialog.open)dialog.close();afterSave(record,equip);
    };
    if(quick&&!direct&&prior&&!initial.ambiguous.length){afterSave(prior);return}
    if(quick&&!direct&&!copy&&!initial.ambiguous.length&&!(member&&initial.record.condition&&needsWeather(initial.record.condition))){await save(initial.record);return}
    fields.replaceChildren();status.textContent='';
    dialog.querySelector('h2').textContent=plan?.name||'스마트 루틴 직접 만들기';
    if(plan&&!copy)fields.append(node('p',plan.guidance));

    if(copy)fields.append(friendSettings(copy));
    function field(title,el){el.setAttribute('aria-label',title);const label=node('label',title);label.append(el);fields.append(label);return el}
    function select(title,options,value){const el=document.createElement('select');for(const [key,label] of options)el.add(new Option(label,key));el.value=value??'';return field(title,el)}
    function input(title,type,value,min,max){const el=document.createElement('input');el.type=type;el.value=value??'';if(min!=null){el.min=min;el.max=max}return field(title,el)}
    const previousTitle=prior?.name==='사용자 루틴'&&copy?.name?copy.name:prior?.name;
    const title=direct?input('루틴 이름','text',previousTitle||copy?.name||''):null;
    if(title){title.maxLength=32;title.required=true}
    if(!inheritedIcon){
      const picker=node('fieldset','');picker.className='routine-icon-picker';
      picker.append(node('legend','루틴 아이콘'));
      const choices=node('div','');picker.append(choices);
      icon??=routineIcons[0][0];
      for(const [symbol,name] of routineIcons){
        const label=node('label',''),radio=document.createElement('input'),face=node('span',symbol);
        radio.type='radio';radio.name='routineIcon';radio.value=symbol;radio.checked=icon===symbol;
        radio.setAttribute('aria-label',name);face.setAttribute('aria-hidden','true');label.title=name;
        radio.onchange=()=>{icon=radio.value};
        label.append(radio,face,node('small',name));choices.append(label);
      }
      fields.append(picker);
    }
    const actionHeading=node('h3','무엇을 할까요?');fields.append(actionHeading);
    const drafts=[];
    if(direct){
      const compatible=units.filter(d=>model.customOptions(d).length);
      function addStep(old,bound){
        const options=copy&&old?compatible.filter(d=>model.customOptions(d).some(a=>a.actionId===old.operation)):compatible;
        const box=node('fieldset',''),unit=select('가전',[['',old?.required===false?'이 동작 제외':'기기 선택'],...options.map(d=>[d.id,d.name||(typeof ProductCatalog!=='undefined'&&ProductCatalog.unitTitle(d,globalThis.DotScene?.products?.[d.k]))||d.k])],bound);
        if(copy&&old)box.append(node('legend',old.label+(old.required?' · 필수':' · 선택')));
        const operation=select('동작',[],'');
        const value=input('설정값','number','');
        function setValue(){
          const cool=operation.value==='air-cool',dim=operation.value==='light-dim',timer=operation.value===airOffTimer.actionId;
          value.parentNode.hidden=!cool&&!dim&&!timer;value.disabled=!cool&&!dim&&!timer;
          const label=cool?'냉방 목표 온도 (℃)':timer?'꺼짐 예약 (시간 후)':'조명 밝기 (%)';
          value.parentNode.firstChild.textContent=label;
          value.setAttribute('aria-label',label);value.min=cool?18:timer?airOffTimer.min:1;value.max=cool?30:timer?airOffTimer.max:100;
          value.value=typeof old?.value==='number'&&old.operation===operation.value?old.value:copy?'':cool?24:timer?1:30;
        }
        function refresh(){
          const selected=compatible.find(d=>d.id===unit.value);
          const options=selected?model.customOptions(selected).filter(a=>!copy||!old||a.actionId===old.operation):[];
          operation.replaceChildren(...options.map(a=>new Option(a.label||a.actionId,a.actionId)));
          if(options.some(a=>a.actionId===old?.operation))operation.value=old.operation;
          operation.disabled=!selected;setValue();
        }
        unit.onchange=refresh;operation.onchange=setValue;refresh();
        const remove=node('button','동작 빼기');remove.type='button';remove.disabled=!!(copy&&old&&old.required!==false);remove.onclick=()=>box.remove();
        box.append(unit.parentNode,operation.parentNode,value.parentNode,remove);add.before(box);
        drafts.push({box,unit,operation,value,optional:old?.required===false});
      }
      const add=node('button','동작 추가');add.type='button';fields.append(add);
      add.onclick=()=>addStep();add.disabled=!compatible.length;
      if(prior)for(const step of prior.actions)addStep(step,prior.bindings[step.actionId]);
      else if(copy)for(const step of copy.steps)addStep(step);
      else addStep(null,seedDevice);
      if(!compatible.length){
        fields.append(node('p','동작을 지원하는 가전을 마이룸에 먼저 배치해 주세요.'));
        const link=node('a','등록 가전 열기');link.href='/editor?space=my&homeAction=registered';fields.append(link);
      }
    }
    const picks={},values={};
    for(const step of initial.record.actions){
      const options=units.filter(d=>supportsStep(d,step));
      const label=step.label+(step.required?' · 필수':' · 선택');
      picks[step.actionId]=select(label,[['',options.length?(step.required?'기기 선택':'제외'):'연결할 기기 없음'],...options.map(d=>[d.id,d.name||d.modelCode||d.k])],initial.record.bindings[step.actionId]);
      picks[step.actionId].disabled=!options.length;
      if(step.operation==='air-cool'||step.operation==='light-dim'){
        const ac=step.operation==='air-cool';
        values[step.actionId]=input(ac?'냉방 목표 온도 (℃)':'조명 밝기 (%)','number',copy&&!prior?'':step.value,ac?18:1,ac?30:100);
      }
    }
    const rule=initial.record.condition||{};
    const when=node('h3','언제 할까요?');
    const legacyManual=prior&&!prior.condition;
    const mode=select('시작 방식',[['','선택하세요'],['context','시간·날씨 조건'],...(member?Object.entries(locationNames):[])],rule.event||(copy&&!prior||legacyManual?'':'context'));
    const group=document.createElement('fieldset');fields.append(group);
    const repeat=node('fieldset','');repeat.className='repeat-days';
    const summary=node('span','');summary.setAttribute('aria-live','polite');
    const legend=node('legend','반복');repeat.append(legend,summary);
    const dayRow=node('div','');repeat.append(dayRow);fields.append(repeat);
    const names='일월화수목금토';
    const weekdays=Array.from(names,(name,day)=>{
      const label=node('label',''),check=document.createElement('input');check.type='checkbox';check.value=day;
      check.checked=Array.isArray(rule.days)?rule.days.includes(day):rule.days==='weekday'?day>0&&day<6:rule.days==='weekend'?day===0||day===6:true;
      check.setAttribute('aria-label',name+'요일');check.onchange=updateSummary;
      label.append(check,node('span',name));dayRow.append(label);return check;
    });
    function chosenDays(){return weekdays.filter(c=>c.checked).map(c=>Number(c.value))}
    function updateSummary(){
      const days=chosenDays(),key=days.join('');
      summary.textContent=key==='0123456'?'매일':key==='12345'?'평일마다':key==='06'?'주말마다':
        days.length?days.map(d=>names[d]).join('·')+'요일마다':'요일을 선택하세요';
    }
    updateSummary();
    const timeBox=node('div','');timeBox.className='routine-time';fields.append(timeBox);
    const timeLabel=node('span','정확한 한국 시각'),trigger=node('button',''),panel=node('div','');
    trigger.type='button';trigger.setAttribute('aria-controls','routineTimePanel');
    panel.id='routineTimePanel';panel.hidden=true;timeBox.append(timeLabel,trigger,panel);
    let selectedTime=rule.time||'';
    function pickPart(name,values){
      const select=document.createElement('select');select.setAttribute('aria-label',name);
      for(const [value,text] of values)select.add(new Option(text,value));
      panel.append(select);return select;
    }
    const period=pickPart('오전·오후',[['am','오전'],['pm','오후']]);
    const hours=pickPart('시',Array.from({length:12},(_,i)=>[i+1,(i+1)+'시']));
    const minutes=pickPart('분',Array.from({length:60},(_,i)=>[i,String(i).padStart(2,'0')+'분']));
    function displayTime(){
      const [h,m]=selectedTime.split(':');
      const text=selectedTime?(+h<12?'오전 ':'오후 ')+(+h%12||12)+':'+m:'시간 선택';
      trigger.textContent=text;trigger.setAttribute('aria-label','정확한 한국 시각 · '+text);
      trigger.setAttribute('aria-expanded',String(!panel.hidden));
    }
    function setTime(){
      const hour=Number(hours.value)%12+(period.value==='pm'?12:0);
      selectedTime=[hour,minutes.value].map(v=>String(v).padStart(2,'0')).join(':');displayTime();
    }
    for(const part of [period,hours,minutes])part.onchange=setTime;
    function closeTime(){panel.hidden=true;displayTime();trigger.focus()}
    for(const [text,apply] of [['시간 해제',false],['확인',true]]){
      const button=node('button',text);button.type='button';button.onclick=()=>{if(apply)setTime();else selectedTime='';closeTime()};panel.append(button);
    }
    trigger.onclick=()=>{
      panel.hidden=!panel.hidden;
      const [h,m]=(selectedTime||'09:00').split(':').map(Number);
      period.value=h<12?'am':'pm';hours.value=h%12||12;minutes.value=m;displayTime();
    };displayTime();
    let previousBand=prior?.condition?.band;
    if(previousBand){
      const clear=node('button','기존 '+previousBand+' 조건 해제');clear.type='button';
      clear.onclick=()=>{previousBand=null;clear.remove()};fields.append(clear);
    }
    const range={};
    for(const [key,label,min,max] of [['minTemp','실외 기온 이상 (℃)',-50,60],['maxTemp','실외 기온 이하 (℃)',-50,60],['minHumidity','실외 습도 이상 (%)',0,100],['maxHumidity','실외 습도 이하 (%)',0,100]])
      range[key]=input(label,'number',rule[key],min,max);
    const rain=select('강수',[['','제한 없음'],['rain','비'],['snow','눈·진눈깨비']],rule.rain?'rain':rule.precipitation?'snow':'');
    const place=member?node('span','등록한 우리 집'):select('날씨를 확인할 지역',[['','지역 선택'],...places.map(p=>[p.id,p.label])],region);
    let homeRequest;
    if(member){
      const box=node('div','날씨 기준 · '),link=node('a','집 위치 설정');
      link.href='/members#profile';box.className='routine-weather-home';box.append(place,' ',link);fields.append(box);
    }
    function showWeatherRegion(){
      place.parentNode.hidden=rain.value===''&&Object.values(range).every(control=>control.value==='');
      if(member&&!place.parentNode.hidden&&!homeRequest){
        homeRequest=accountHome(member.user.id).then(home=>{place.textContent=home.label||'등록한 우리 집'}).catch(error=>{place.textContent=error.message;homeRequest=null});
      }
    }
    Object.values(range).forEach(control=>control.addEventListener('input',showWeatherRegion));
    rain.addEventListener('change',showWeatherRegion);showWeatherRegion();
    while(group.nextSibling)group.append(group.nextSibling);
    actionHeading.before(when,mode.parentNode,group);
    const hint=node('p',locationHelp),settings=node('a','집 위치 설정');
    hint.className='routine-location-hint';settings.className='room-primary-action';
    settings.href='/members#profile';hint.append(settings);group.before(hint);
    mode.onchange=()=>{
      group.hidden=mode.value!=='context';group.disabled=group.hidden;
      hint.hidden=!Object.hasOwn(locationNames,mode.value);
    };mode.onchange();
    const submit=form.querySelector('[type=submit]');
    submit.textContent=equip?'저장하고 장착':'내 루틴에 저장';
    const missing=plan?missingCardFamilies(plan,units):[];
    submit.disabled=direct?!units.some(unit=>model.customOptions(unit).length)||!!copy?.steps?.some(s=>s.required&&!units.some(d=>model.customOptions(d).some(a=>a.actionId===s.operation))):missing.length>0;
    if(missing.length)status.textContent=missing.join(' · ')+' 가전을 마이룸에 먼저 배치해 주세요.';
    form.onsubmit=async e=>{
      e.preventDefault();if(submit.disabled)return;submit.disabled=true;
      try{
        if(!mode.value&&!legacyManual)throw Error('내 시작 방식을 선택하세요.');
        const condition={};
        if(Object.hasOwn(locationNames,mode.value)){
          await confirmLocation(member.user.id);
          if(!dialog.open)return;
          condition.event=mode.value;
        }
        if(mode.value==='context'){
          const days=chosenDays();
          if(!days.length)throw Error('반복할 요일을 하나 이상 선택하세요.');
          if(selectedTime)condition.time=selectedTime;
          else if(previousBand)condition.band=previousBand;
          if(selectedTime||days.length!==7)condition.days=days.length===7?'daily':days;
          for(const [k,input] of Object.entries(range))if(input.value!=='')condition[k]=input.valueAsNumber;
          if(rain.value==='rain')condition.rain=true;
          if(rain.value==='snow')condition.precipitation=['snow','mixed'];
          validateRule(condition);
          if(needsWeather(condition)){
            if(member){await accountHome(member.user.id);if(!dialog.open)return}
            else if(!place.value)throw Error('내 날씨 지역을 선택하세요.');
          }
        }
        if(direct){
          const active=drafts.filter(d=>d.box.isConnected);
          const selected=active.filter(d=>!d.optional||d.unit.value);
          const next=model.customRoutine(title.value,selected.map(d=>({deviceId:d.unit.value,operation:d.operation.value})),key);
          next.actions.forEach((step,i)=>{
            if(selected[i].value.disabled)return;
            const n=selected[i].value.valueAsNumber;
            if(!Number.isInteger(n)||n<Number(selected[i].value.min)||n>Number(selected[i].value.max))throw Error('기기 설정값을 확인해 주세요.');
            step.value=n;
          });
          key=next.templateId; // A retry after a failed sync must update the same routine.
          await save({...next,personal:true,condition:Object.keys(condition).length?condition:null,place:needsWeather(condition)?(member?'home':place.value):null,...(copy?{importId:copy.id}:{})});return;
        }
        const numbers={};
        for(const [key,input] of Object.entries(values))if(picks[key].value)numbers[key]=input.valueAsNumber;
        const next=compileCard(plan,model.placedRoutineAppliances(),{prior,copy,condition,place:needsWeather(condition)?(member?'home':place.value):null,
          picks:Object.fromEntries(Object.entries(picks).map(([key,input])=>[key,input.value])),values:numbers});
        if(next.ambiguous.length)throw Error('실행할 '+next.ambiguous.join(', ')+' 기기를 선택하세요.');
        await save(next.record);
      }catch(error){status.textContent=error.message}finally{submit.disabled=false}
    };
    if(!dialog.open)dialog.showModal();
  }
  return (id,options)=>open(id,options).catch(error=>notice(error.message));
}
