'use strict';
async function startRoomEnvironment(view,getPlace,online,label,getOwner=()=>null){
  const showPrecipitation=roomPrecipitation(view);
  const refreshIntervalMs=60_000;
  let places=[];
  let result=null,lastRequest='',lastAttempt=0,busy=false,foreground=0;
  const currentPlace={id:'current',label:'현재 위치'};
  function savedPlace(){
    const id=getPlace();
    if(id==null)return null;
    return id==='home'?{id,label:'우리 집'}:places.find(place=>place.id===id)||places[0];
  }
  function apply(){
    const now=Date.now(),local=new Date(now+9*3600000),hour=local.getUTCHours();
    const period=hour<6||hour>=20?'night':hour<9?'dawn':hour<17?'day':'dusk';
    const place=result?.placeId==='current'?currentPlace:savedPlace();
    const sample=result?.placeId===place?.id?result?.weather:null;
    const age=now-Date.parse(sample?.observedAt),fresh=age>=0&&age<=90*60000;
    const rain=fresh&&typeof sample.raining==='boolean'?(sample.raining?'rain':'dry'):'unknown';
    const precipitation=fresh?(sample.precipitation??(rain==='rain'?'rain':'none')):'none';
    showPrecipitation(precipitation);view.dataset.precipitation=precipitation;
    const temperature=fresh&&Number.isFinite(sample.temperature)?String(sample.temperature):'';
    const humidity=fresh&&Number.isFinite(sample.humidity)?String(sample.humidity):'';
    const observedAt=fresh?sample.observedAt:'';
    const location=sample&&place?.id||'';
    const changed=view.dataset.humidity!==humidity||view.dataset.observedAt!==observedAt||view.dataset.period!==period||view.dataset.weather!==rain||view.dataset.temperature!==temperature||view.dataset.weatherPlace!==location;
    view.dataset.humidity=humidity;view.dataset.observedAt=observedAt;view.dataset.period=period;view.dataset.weather=rain;view.dataset.temperature=temperature;
    view.dataset.weatherPlace=location;
    if(changed)queueMicrotask(()=>view.dispatchEvent(new Event('room-environment')));
    if(!label)return;
    const time=local.toISOString().slice(11,16);
    if(label.textContent!==time)label.textContent=time;
    label.title=(place?.label||'한국')+' · '+({dawn:'아침',day:'낮',dusk:'저녁',night:'밤'})[period]+
      (rain==='unknown'?' · 날씨 확인 대기':precipitation==='mixed'?' · 비와 눈':precipitation==='snow'?' · 눈':rain==='rain'?' · 비':' · 비 없음');
    label.setAttribute('aria-label',label.title+' · '+time);
  }
  async function localWeather(owner,started){
    if(!owner)return null;
    try{
      const {currentWeatherPoint}=await import('./routine-location.mjs');
      const point=await currentWeatherPoint();
      if(!point||document.hidden||foreground!==started||getOwner()!==owner)return null;
      const response=await fetch('/api/members/current-weather',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},
        body:JSON.stringify({owner,point}),signal:AbortSignal.timeout(10000)});
      if(!response.ok)return null;
      const sample=await response.json(),age=Date.now()-Date.parse(sample.weather?.observedAt);
      return sample.placeId==='current'&&age>=0&&age<=90*60000?sample:null;
    }catch{return null}
  }
  async function update(){
    apply();
    const place=savedPlace()?.id,owner=getOwner(),key=(owner||'')+'|'+(place||'');
    if(!online||document.hidden||busy||(!place&&!owner)||(lastRequest===key&&Date.now()-lastAttempt<refreshIntervalMs))return;
    const started=foreground;
    lastAttempt=Date.now();lastRequest=key;busy=true;
    try{
      const current=await localWeather(owner,started);
      if(document.hidden||foreground!==started||getOwner()!==owner)return;
      if(current){result=current;return}
      if(!place){result=null;return}
      const response=await fetch('/api/routine-context?'+new URLSearchParams({place}),{cache:'no-store',signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(document.hidden||foreground!==started||getOwner()!==owner)return;
      if(data.placeId!==place)throw Error();
      result=data;
    }catch{if(foreground===started)result=null}
    finally{busy=false;apply();if(foreground!==started&&!document.hidden)void update()}
  }
  let timer;
  function tick(){
    clearTimeout(timer);
    if(document.hidden)return;
    void update();
    timer=setTimeout(tick,1000-Date.now()%1000);
  }
  tick();
  function resume(){
    foreground++;
    lastRequest='';
    tick();
  }
  document.addEventListener('visibilitychange',resume);
  window.addEventListener('pagehide',()=>{
    foreground++;
    clearTimeout(timer);
  });
  window.addEventListener('pageshow',event=>{if(event.persisted)resume()});
  if(online){
    try{({places}=await import('./routine-places.mjs'))}
    catch{return} // The clock and time-of-day sky still work offline.
    void update();
  }
}

// Precipitation is a transparent sibling behind the room artwork. Sizes are in CSS pixels.
function roomPrecipitation(view){
  const canvas=document.createElement('canvas');
  canvas.className='room-precipitation';
  canvas.setAttribute('aria-hidden','true');
  const ctx=canvas.getContext('2d');
  if(!ctx)return ()=>{};
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let kind='none',width=0,height=0,particles=[],splashes=[];
  let visible=false,pageActive=true,frame=0,last=null,time=0;
  const wrap=(v,range)=>(v%range+range)%range;

  function resize(){
    width=view.clientWidth;height=view.clientHeight;
    const ratio=Math.min(devicePixelRatio||1,2);
    canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const count=Math.min(400,Math.ceil(width*height/850));
    particles=Array.from({length:count},(_,i)=>{
      const z=Math.random()**1.7;
      return {snow:kind==='snow'||(kind==='mixed'&&i%2===0),z,
        x:Math.random()*(width+48),y:Math.random()*(height+56),
        phase:Math.random()*Math.PI*2,swing:.65+Math.random()*.9,
        aspect:.43+Math.random()*.4,brightness:.76+Math.random()*.36};
    });
    splashes=Array.from({length:Math.ceil(count*.24)},()=>({
      x:Math.random()*width,depth:Math.random(),phase:Math.random(),speed:.5+Math.random()*.5
    }));
  }
  function draw(){
    ctx.clearRect(0,0,width,height);
    ctx.lineCap='round';
    if(kind!=='snow')for(const p of splashes){
      const age=(time*p.speed+p.phase)%1;
      if(age>.4)continue;
      const progress=age/.4,y=height*(.73+.27*p.depth);
      ctx.strokeStyle='rgba(221,236,237,'+((1-progress)*(.12+.24*p.depth))+')';
      ctx.lineWidth=.55;ctx.beginPath();
      ctx.ellipse(p.x,y,.25+progress*(2+4*p.depth),.16+progress*(.5+p.depth),0,0,Math.PI*2);ctx.stroke();
    }
    for(const p of particles){
      const z=p.z,gust=Math.sin(time*.78+p.phase*.23);
      const fall=p.snow?42+66*z:210+490*z;
      const y=wrap(p.y+time*fall,height+56)-28;
      const sway=Math.sin(time*p.swing+p.phase);
      const x=wrap(p.x+(p.snow ? .09 : -.11)*y+(p.snow?(6+12*z)*sway+(2+7*z)*gust:2.4*gust),width+48)-24;
      if(p.snow){
        const radius=.5+1.9*z;
        if(z>.78){
          const glow=ctx.createRadialGradient(x,y,0,x,y,radius*1.8);
          glow.addColorStop(0,'rgba(255,255,252,.65)');glow.addColorStop(.48,'rgba(246,251,255,.36)');glow.addColorStop(1,'rgba(246,251,255,0)');
          ctx.fillStyle=glow;ctx.fillRect(x-radius*1.8,y-radius*1.8,radius*3.6,radius*3.6);
        }
        ctx.fillStyle='rgba(249,252,252,'+((.38+z*.43)*p.brightness)+')';ctx.beginPath();
        ctx.ellipse(x,y,radius*(.75+.25*Math.cos(time*1.6+p.phase)),radius*p.aspect,.5*sway,0,Math.PI*2);ctx.fill();
      }else{
        const length=3+12*z,slant=.13+gust*.055,alpha=(.12+.42*z)*p.brightness;
        ctx.lineWidth=.38+.65*z;ctx.strokeStyle='rgba(224,237,241,'+alpha*.52+')';ctx.beginPath();
        ctx.moveTo(x+length*slant,y-length);ctx.lineTo(x,y);ctx.stroke();
        ctx.strokeStyle='rgba(229,240,243,'+alpha+')';ctx.beginPath();
        ctx.moveTo(x+length*.56*slant,y-length*.56);ctx.lineTo(x,y);ctx.stroke();
      }
    }
  }
  function tick(now){
    if(last===null||now-last>=32){
      if(last!==null)time+=Math.min((now-last)/1000,.1);
      last=now;draw();
    }
    frame=requestAnimationFrame(tick);
  }
  function sync(){
    cancelAnimationFrame(frame);last=null;
    if(kind==='none'||!visible||!pageActive||document.hidden)return;
    if(width!==view.clientWidth||height!==view.clientHeight||!particles.length)resize();
    draw();
    if(!reduce.matches)frame=requestAnimationFrame(tick);
  }
  const size=new ResizeObserver(sync);
  const visibility=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()});
  reduce.addEventListener('change',sync);document.addEventListener('visibilitychange',sync);
  window.addEventListener('pagehide',()=>{pageActive=false;sync()});
  window.addEventListener('pageshow',()=>{pageActive=true;sync()});
  return next=>{
    if(next===kind)return;
    kind=next;particles=[];canvas.dataset.precipitation=next;
    if(kind==='none'){canvas.remove();size.disconnect();visibility.disconnect();visible=false}
    else if(!canvas.parentNode){view.prepend(canvas);size.observe(view);visibility.observe(view)}
    sync();
  };
}
