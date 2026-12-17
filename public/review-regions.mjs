// Pixel coordinates are stored on the original front, before room scaling or mirroring.
const el=id=>document.getElementById(id);
const types={
  TV:['screen'],모니터:['screen'],냉장고:['doors'],세탁기:['drumCenter','lid'],건조기:['drumCenter'],
  가습기:['mistOutlet'],에어컨:['outlet'],공기청정기:['outlet'],제습기:['outlet'],
};
const labels={screen:'화면',doors:'냉장고 문',lid:'뚜껑과 조작부',drumCenter:'드럼 중심',mistOutlet:'분무구',outlet:'바람 위치'};
const corners=['왼쪽 위','오른쪽 위','오른쪽 아래','왼쪽 아래'];
const parts=['hingeLeft','hingeRight','frontRight','frontLeft','display'];
const clamp=(v,max)=>Math.min(max,Math.max(0,Math.round(v)));

export function editRegions(image,job,defaults,apply){
  const dialog=el('regions'),canvas=el('region-canvas'),ctx=canvas.getContext('2d');
  const mode=el('region-type'),door=el('door'),hinge=el('hinge'),handle=el('handle');
  const x=el('region-x'),y=el('region-y'),submit=el('try-region'),error=el('region-error');
  const w=image.naturalWidth,h=image.naturalHeight;
  const meta=image.regions||defaults||{};
  let groups,active,index,scale,left,top,drag;
  const point=(u,v)=>[clamp(u*(w-1),w-1),clamp(v*(h-1),h-1)];
  const box=()=>[point(.1,.12),point(.86,.12),point(.86,.74),point(.1,.74)];
  const shape=()=>groups[active].points;
  const quad=()=>['screen','doors'].includes(mode.value);
  const option=(label,i)=>new Option(label,i);
  mode.replaceChildren(...types[job.category].map(key=>new Option(labels[key],key)));
  if(meta.washerInteraction?.washerTopLoad||!meta.drumCenter&&/통돌이/.test(job.name))mode.value='lid';
  x.max=w-1;y.max=h-1;
  submit.disabled=false;error.textContent='';
  function setup(source){
    const kind=mode.value;
    if(kind==='doors'&&source.fridgeDoors?.length){
      groups=source.fridgeDoors.map(([a,b,c,d,e,f,side])=>({points:[[a,b],[d,e],[d,f],[a,c]],side}));
    }else{
      let points;
      if(kind==='screen'&&source.glass?.top?.length){
        const {top:t,bottom:b}=source.glass;
        points=[t[0],t.at(-1),b.at(-1),b[0]].map(p=>p.map(Math.round));
      }else if(quad())points=box();
      else if(kind==='lid'){
        const lid=source.washerInteraction?.washerLid;
        points=lid?parts.map(k=>lid[k]):[point(.28,.14),point(.85,.17),point(.70,.34),point(.13,.31),point(.60,.08)];
      }else points=[source[kind]||point(.5,kind==='drumCenter' ? .55 : .12)];
      groups=[{points:structuredClone(points),side:'left'}];
    }
    for(const id of ['door','hinge','more-door','less-door'])el(id).hidden=kind!=='doors';
    const names=quad()?corners:kind==='lid'?['경첩 왼쪽','경첩 오른쪽','앞쪽 오른쪽','앞쪽 왼쪽','조작부']:[labels[kind]];
    handle.replaceChildren(...names.map(option));
    el('region-help').textContent='점을 끌거나 좌표를 입력하세요. '+(quad()?'양쪽 세로선은 수직으로 유지됩니다.':
      kind==='lid'?'5번은 조작부에 맞춰 주세요.':'도트를 눌러 위치를 정할 수 있어요.');
    select(0);
  }
  function select(i){
    active=i;index=0;error.textContent='';
    door.replaceChildren(...groups.map((_,i)=>option('문 '+(i+1),i)));door.value=i;
    hinge.value=groups[i].side;
    el('more-door').disabled=groups.length>=6;
    el('less-door').disabled=groups.length===1;
    draw();
  }
  function draw(){
    const W=canvas.clientWidth,H=canvas.clientHeight;
    if(!W||!H)return;
    const ratio=Math.min(devicePixelRatio||1,3);
    canvas.width=Math.round(W*ratio);canvas.height=Math.round(H*ratio);
    ctx.scale(ratio,ratio);ctx.imageSmoothingEnabled=false;
    scale=Math.min((W-40)/w,(H-40)/h);
    left=(W-w*scale)/2;top=(H-h*scale)/2;
    ctx.drawImage(image,left,top,w*scale,h*scale);
    left+=scale/2;top+=scale/2;
    const project=([a,b])=>[left+a*scale,top+b*scale];
    ctx.lineWidth=2;
    for(const [i,group] of groups.entries()){
      const points=group.points.map(project);
      if(points.length>1){
        ctx.beginPath();ctx.moveTo(...points[0]);
        for(const p of points.slice(1,4))ctx.lineTo(...p);
        ctx.closePath();ctx.strokeStyle=i===active?'#ff7aa9':'#9ad7ff';ctx.stroke();
        ctx.fillStyle=i===active?'#ff76a733':'#86d4ff33';ctx.fill();
        if(mode.value==='doors'){
          const k=group.side==='left'?0:1;
          ctx.beginPath();ctx.moveTo(...points[k]);ctx.lineTo(...points[3-k]);
          ctx.strokeStyle='#ffe074';ctx.stroke();
        }
      }
      if(i!==active)continue;
      for(const [j,[a,b]] of points.entries()){
        ctx.beginPath();ctx.arc(a,b,10,0,Math.PI*2);
        ctx.strokeStyle='#331e40';ctx.fillStyle=j===index?'#ff9dc0':'white';ctx.fill();ctx.stroke();
        ctx.font='bold 12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#25192b';
        ctx.fillText(j+1,a,b);
      }
    }
    handle.value=index;
    [x.value,y.value]=shape()[index];
  }
  function move(a,b){
    const points=shape();
    const pos=[clamp(a,w-1),clamp(b,h-1)];
    points[index]=pos;
    if(quad())points[3-index][0]=pos[0];
    error.textContent='';draw();
  }
  function local(event){
    const r=canvas.getBoundingClientRect();
    return [(event.clientX-r.left-left)/scale,(event.clientY-r.top-top)/scale];
  }
  canvas.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    const [a,b]=local(e);
    const distance=shape().map(([u,v])=>Math.hypot(u-a,v-b)*scale);
    const min=Math.min(...distance);
    if(shape().length>1&&min<24)index=distance.indexOf(min);
    else move(a,b);
    const [u,v]=shape()[index];
    drag={id:e.pointerId,dx:u-a,dy:v-b};
    canvas.setPointerCapture(e.pointerId);draw();
  };
  canvas.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return;
    const [a,b]=local(e);move(a+drag.dx,b+drag.dy);
  };
  canvas.onlostpointercapture=()=>{drag=null};
  handle.onchange=()=>{index=Number(handle.value);draw()};
  x.onchange=y.onchange=()=>move(Number(x.value),Number(y.value));
  door.onchange=()=>select(Number(door.value));
  hinge.onchange=()=>{groups[active].side=hinge.value;draw()};
  el('more-door').onclick=()=>{
    const p=shape(),mid=(a,b)=>a.map((v,i)=>Math.round((v+b[i])/2));
    const t=mid(p[0],p[1]),b=mid(p[3],p[2]);
    groups.push({points:[t,p[1],p[2],b],side:'right'});
    groups[active]={points:[p[0],[...t],[...b],p[3]],side:'left'};
    select(groups.length-1);
  };
  el('less-door').onclick=()=>{groups.splice(active,1);select(0)};
  mode.onchange=()=>setup(meta);
  el('reset-region').onclick=()=>setup(defaults||{});
  submit.onclick=async()=>{
    const input={w,h},points=shape();
    if(mode.value==='screen')input.glass={top:points.slice(0,2),bottom:[points[3],points[2]]};
    else if(mode.value==='doors')input.fridgeDoors=groups.map(({points:[a,b,c,d],side})=>[...a,d[1],...b,c[1],side]);
    else if(mode.value==='lid')input.washerInteraction={washerLid:Object.fromEntries(parts.map((key,i)=>[key,points[i]]))};
    else input[mode.value]=points[0];
    submit.disabled=true;
    try{await apply(input)}catch(e){error.textContent=e.message}finally{submit.disabled=false}
  };
  dialog.showModal();setup(meta);
  const observer=new ResizeObserver(draw);observer.observe(canvas);
  dialog.onclose=()=>{
    observer.disconnect();
    for(const c of dialog.querySelectorAll('input,select,button'))c.onclick=c.onchange=null;
    canvas.onpointerdown=canvas.onpointermove=canvas.onlostpointercapture=null;
    dialog.onclose=null;
  };
}
