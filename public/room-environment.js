'use strict';
async function startRoomEnvironment(view,getPlace,online,label){
  let places=[];
  let result=null,lastPlace='',lastAttempt=0,busy=false;
  function apply(){
    const now=Date.now(),local=new Date(now+9*3600000),hour=local.getUTCHours();
    const period=hour<6||hour>=20?'night':hour<9?'dawn':hour<17?'day':'dusk';
    const placeId=getPlace();
    const place=placeId==null?null:(places.find(p=>p.id===placeId)||places[0]);
    const sample=result?.placeId===place?.id?result?.weather:null;
    const age=now-Date.parse(sample?.observedAt),fresh=age>=0&&age<=90*60000;
    const rain=fresh&&typeof sample.raining==='boolean'?(sample.raining?'rain':'dry'):'unknown';
    const temperature=fresh&&Number.isFinite(sample.temperature)?String(sample.temperature):'';
    const changed=view.dataset.period!==period||view.dataset.weather!==rain||view.dataset.temperature!==temperature;
    view.dataset.period=period;view.dataset.weather=rain;view.dataset.temperature=temperature;
    if(changed)queueMicrotask(()=>view.dispatchEvent(new Event('room-environment')));
    if(!label)return place?.id;
    const time=local.toISOString().slice(11,16);
    if(label.textContent!==time)label.textContent=time;
    label.title=(place?.label||'한국')+' · '+({dawn:'아침',day:'낮',dusk:'저녁',night:'밤'})[period]+
      (rain==='unknown'?' · 날씨 확인 대기':rain==='rain'?' · 비':' · 비 없음');
    label.setAttribute('aria-label',label.title+' · '+time);
    return place?.id;
  }
  async function update(){
    const place=apply();
    if(!online||document.hidden||busy||!place||(lastPlace===place&&Date.now()-lastAttempt<300000))return;
    lastAttempt=Date.now();lastPlace=place;busy=true;
    try{
      const response=await fetch('/api/routine-context?'+new URLSearchParams({place}),{cache:'no-store',signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(data.placeId!==place)throw Error();
      result=data;
    }catch{result=null}
    finally{busy=false;apply()}
  }
  let timer;
  function tick(){
    clearTimeout(timer);
    if(document.hidden)return;
    void update();
    timer=setTimeout(tick,1000-Date.now()%1000);
  }
  tick();
  document.addEventListener('visibilitychange',tick);
  window.addEventListener('pagehide',()=>clearTimeout(timer));
  window.addEventListener('pageshow',tick);
  if(online){
    try{({places}=await import('./routine-places.mjs'))}
    catch{return} // The clock and time-of-day sky still work offline.
    void update();
  }
}
