import {lookupPlan} from './dream-dex.mjs';
import {observing,logObservation,exportObservation,demoModels} from './state.js';

const $=id=>document.getElementById(id);
const canvas=$('scene'),ctx=canvas.getContext('2d'),room='B',tone='pink';
const tvKey='catalog:tv:55LX1QKNA';
const sofa={id:1,k:'sofa',x:34,y:48,turn:1,f:1,e:0};
const items=[sofa];
const products=[
  {id:'fridge',key:demoModels.fridge_bm,name:'냉장고',x:4,y:5,turn:0,info:'상하 도어가 나뉜 오브제컬렉션 냉장고예요.'},
  {id:'washer',key:demoModels.wash_m,name:'세탁기',x:24,y:5,turn:0,info:'세탁기와 건조기가 위아래로 놓인 워시타워예요.'},
  {id:'air',key:demoModels.tower_ac,name:'에어컨',x:51,y:5,turn:0,effect:'air'},
  {id:'purifier',key:demoModels.puri_p,name:'공기청정기',x:72,y:12,turn:0,effect:'purifier'},
  {id:'tv',key:tvKey,name:'포제 TV',x:6,y:48,turn:3},
  {id:'lamp',key:'floor_lamp',name:'스탠드 조명',x:15,y:32,turn:0}
];
const tv=()=>items.find(o=>o.k===tvKey);
const lamp=()=>items.find(o=>o.k==='floor_lamp');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let panel='room',watchStart=null,drag=null,ready=false,animation=0,offerObserver;
let selected=null,previewId=null,completedPreview=false;
const record=(event,template=null,key)=>logObservation(event,'guest','qr',template,key);
const cinemaPlan=lookupPlan('B03'),movie=cinemaPlan.id;
function projectLink(link){
  link.href='/';link.target='_blank';link.rel='noopener';
  link.textContent='미니룸 첫 화면 열기';
  link.onclick=()=>record('project_home_clicked');
}
function action(label,fn,primary=false){
  const b=document.createElement('button');b.textContent=label;b.onclick=fn;
  if(primary)b.className='primary';
  $('controls').append(b);return b;
}
function select(item){
  if(panel==='preview'||panel==='end')return;
  selected=products.find(p=>p.key===item?.k);
  panel=selected?.id||'room';
  if(panel==='tv'&&watchStart===null)watchStart=performance.now();
  render();draw();
}
function add(product,drop){
  const previous=items.find(o=>o.k===product.key);
  if(previous&&!drop){select(previous);return}
  const item=previous?{...previous}:{id:products.indexOf(product)+2,k:product.key,x:product.x,y:product.y,turn:product.turn,f:product.turn%2,e:0};
  DotScene.clamp(room,item);
  if(drop){
    const {w,d}=DotScene.dims(item),data=DotScene.roomData(room);
    let spot,best=Infinity;
    for(const z of new Set([0,...data.zones.map(zone=>zone[4])])){
      const [ox,oy]=DotScene.project(room,0,0,z),dx=(drop.x-ox)/4,dy=(drop.y-oy)/2;
      const o={...item,x:dy+dx-w/2,y:dy-dx-d/2};DotScene.clamp(room,o);
      const [px,py]=DotScene.project(room,o.x+w/2,o.y+d/2,DotScene.zone(room,o));
      const distance=Math.hypot(px-drop.x,py-drop.y);
      if(distance<best){spot=o;best=distance}
    }
    if(best>10||DotScene.placementBlocker(spot,items,room)){
      $('hint').textContent='방 안의 빈 바닥에 놓아 주세요.';return;
    }
    Object.assign(item,spot);
  }
  if(DotScene.placementBlocker(item,items)){
    const {W,D}=DotScene.roomData(room);
    let best=Infinity,spot;
    for(let y=0;y<D;y+=2)for(let x=0;x<W;x+=2){
      const o={...item,x,y};DotScene.clamp(room,o);
      const d=(o.x-item.x)**2+(o.y-item.y)**2;
      if(d<best&&!DotScene.placementBlocker(o,items)){best=d;spot=o}
    }
    if(!spot){$('hint').textContent='가전을 놓을 빈자리가 없어요.';return}
    Object.assign(item,spot);
  }
  if(previous)Object.assign(previous,item);
  else{items.push(item);record('product_placed',null,product.key)}
  select(null);
}
function preview(id){
  previewId=id;
  history.pushState({guestMovie:true},'');panel='preview';
  record('routine_opened',id);record('preview_started',id);render();draw();
}
function closePreview(){if(history.state?.guestMovie)history.back();else restorePreview()}
function restorePreview(){if(panel==='preview'){panel=selected.id;record('preview_ended',previewId);previewId=null;completedPreview=true;render();draw()}}
window.addEventListener('popstate',restorePreview);
function finish(){
  panel='end';watchStart=null;drag=null;items.splice(1);
  record('guest_finished');render();draw();
}
function render(){
  offerObserver?.disconnect();$('controls').replaceChildren();
  const idle=panel==='room',ended=panel==='end';
  $('finish').hidden=ended||panel==='preview';
  $('shelf').hidden=!idle;
  for(const p of products){
    const placed=items.some(o=>o.k===p.key);
    p.button.dataset.placed=String(placed);
    p.button.querySelector('small').textContent=placed?'살펴보기':'방에 놓기';
  }
  const step=ended||completedPreview||panel==='preview'?3:items.length>1?2:1;
  $('step').textContent='STEP '+step+'/3';
  if($('createRoom').hash==='#finish')$('createRoom').hidden=ended||panel==='preview';
  $('roomHint').textContent=ended?'체험 완료':panel==='preview'?'루틴 미리보기':step===1?'가전을 끌어다 놓아 보세요':'방에 놓인 가전을 눌러 보세요';
  let title,hint;
  if(idle){
    title='LG 가전 세트';
    hint=items.length===1?'누르면 빈자리에, 끌면 원하는 곳에 놓을 수 있어요.':'방 안의 제품을 누르거나 카드를 다시 골라 살펴보세요.';
  }else if(panel==='tv'){
    title='포제 TV';hint=lamp()?'이 TV와 조명으로 영화 보기를 체험해 보세요.':'이 TV로 영화 보기를 체험할 수 있어요.';
    offer(cinemaPlan.name,movie);
    action('제품 상세',()=>{record('product_detail_opened',null,tvKey);$('detail').showModal()});
    action('가전 놓기',()=>select(null));
  }else if(panel==='lamp'){
    title='스탠드 조명';hint=tv()?'TV의 영화 보기를 선택하면 조명 밝기가 30%로 바뀌어요.':'TV를 함께 놓으면 영화 보기에서 밝기를 조절해요.';
    action('가전 놓기',()=>select(null),true);
  }else if(panel==='preview'){
    const cinema=previewId===movie;
    title=cinema?'영화 보기':'잘 준비';
    hint=cinema?(lamp()?'TV 켜기 · 조명 밝기 30%':'TV 켜기'):products.filter(p=>p.effect&&items.some(o=>o.k===p.key)).map(p=>p.id==='air'?'에어컨 냉방':'공기청정기 자동 청정').join(' · ');
    action('미리보기 닫기',closePreview,true);
    const link=document.createElement('a');link.className='thinq';projectLink(link);$('controls').append(link);
  }else if(selected&&!ended){
    title=selected.name;hint=selected.info||'놓아 둔 냉방·청정 가전으로 잘 준비를 미리 보세요.';
    if(selected.effect)offer('잘 준비','bedtime');
    action('가전 놓기',()=>select(null));
  }else{
    title='체험을 마쳤어요';hint='미니룸 첫 화면을 열거나 이 거실을 다시 체험할 수 있어요.';
    const link=document.createElement('a');link.className='thinq';projectLink(link);$('controls').append(link);
    action('처음부터 체험',()=>location.replace(location.href));
  }
  $('title').textContent=title;$('hint').textContent=hint;
  $('export').hidden=!observing||!ended;
}
function offer(label,id){
  const button=action(label,()=>preview(id),true);
  if(!observing)return;
  offerObserver=new IntersectionObserver(entries=>{
    if(button.isConnected&&!document.hidden&&entries.some(e=>e.isIntersecting)){record('routine_offered',id);offerObserver.disconnect()}
  });offerObserver.observe(button);
}
function point(x,y,z=0){const [px,py]=DotScene.project(room,x,y,z);return {x:px,y:py,depth:x+y}}
function catFrame(now){
  const home=point(28,43),screen=tv();
  if(!screen||watchStart===null)return {cat:home,depth:home.depth};
  const a=DotScene.dims(screen),b=DotScene.dims(sofa);
  const gap=(start,len,other,otherLen)=>Math.max(0,start-other-otherLen,other-start-len);
  const near=Math.hypot(gap(screen.x,a.w,sofa.x,b.w),gap(screen.y,a.d,sofa.y,b.d))<=27;
  const target=near?point(sofa.x+b.w/2,sofa.y+b.d/2,DotScene.elevation(room,sofa)+6.7):
    point(screen.x+a.w/2+5,screen.y+a.d/2+4,DotScene.zone(room,screen));
  const t=reduced.matches?1:Math.min(1,(now-watchStart)/740),smooth=t*t*(3-2*t);
  const cat={x:home.x+(target.x-home.x)*smooth,y:home.y+(target.y-home.y)*smooth};
  const loc=DotScene.place(room,tone,screen);
  return {cat,depth:home.depth+(target.depth-home.depth)*smooth,seat:t===1&&near?sofa.id:null,walking:t<1,
    facingLeft:(t<1?target.x:loc.x+loc.s.w/2)<cat.x,facingAway:t===1,facingSide:near};
}
function draw(){
  cancelAnimationFrame(animation);if(!ready)return;
  const now=performance.now(),playing=panel==='preview'&&previewId===movie,fx=catFrame(now);
  const appliances={};
  for(const item of items){
    if(playing&&item===lamp())appliances[item.id]='light-dim';
    if(previewId==='bedtime')appliances[item.id]=products.find(p=>p.key===item.k)?.effect;
  }
  ctx.setTransform(1,0,0,1,-12,-8);
  DotScene.paint(ctx,room,tone,DotScene.sorted(room,items),drag?.moved?drag.item:null,
    {...fx,time:reduced.matches?0:now,playing,tv:tv()?.id,dim:playing&&!!lamp(),lampLit:!!lamp(),
    appliances},false,true,true);
  if(!document.hidden&&(fx.walking||panel==='preview'&&!reduced.matches))animation=requestAnimationFrame(draw);
}
function coords(event){
  const r=canvas.getBoundingClientRect(),scale=Math.min(r.width/canvas.width,r.height/canvas.height);
  return {x:12+(event.clientX-r.left-(r.width-canvas.width*scale)/2)/scale,
          y:8+(event.clientY-r.top-(r.height-canvas.height*scale)/2)/scale};
}
canvas.onpointerdown=e=>{
  if(!ready||drag||!e.isPrimary||['preview','end'].includes(panel))return;
  const p=coords(e),ordered=DotScene.sorted(room,items);
  const hit=DotScene.hits(room,tone,ordered,p.x,p.y)[0]||
    DotScene.nearbyTarget(room,tone,ordered,p.x,p.y,5,o=>o!==sofa);
  if(!hit||hit===sofa)return;
  drag={id:e.pointerId,item:hit,p,x:hit.x,y:hit.y,moved:false};canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const p=coords(e),dx=p.x-drag.p.x,dy=p.y-drag.p.y;
  if(!drag.moved&&Math.hypot(dx,dy)<5)return;
  drag.moved=true;
  const o={...drag.item,x:drag.x+dy/2+dx/4,y:drag.y+dy/2-dx/4};DotScene.clamp(room,o);
  if(!DotScene.placementBlocker(o,items)){drag.item.x=o.x;drag.item.y=o.y}draw();
};
canvas.onpointerup=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const {item,moved}=drag;drag=null;
  if(!moved)select(item);else{watchStart=null;select(null)}
};
canvas.onpointercancel=()=>{if(drag){Object.assign(drag.item,{x:drag.x,y:drag.y});drag=null;draw()}};
document.addEventListener('visibilitychange',()=>{if(!document.hidden)draw()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&panel==='preview')closePreview()});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
$('finish').onclick=finish;$('export').onclick=exportObservation;projectLink(document.querySelector('#detail .thinq'));
if($('createRoom').getAttribute('href')==='#finish'){
  $('createRoom').onclick=e=>{e.preventDefault();finish()};
}
function productCard(p){
  const button=document.createElement('button'),pic=document.createElement('canvas');
  const name=document.createElement('span'),status=document.createElement('small');
  button.type='button';button.id=p.id+'Card';p.button=button;
  pic.width=68;pic.height=54;pic.setAttribute('aria-hidden','true');name.textContent=p.name;
  DotScene.thumbnail(pic,p.key,tone);button.append(pic,name,status);
  $(p.id==='tv'||p.id==='lamp'?'cinemaSet':'applianceSet').append(button);
  let gesture=null,ghost=null,moved=false;
  button.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    moved=false;gesture={id:e.pointerId,x:e.clientX,y:e.clientY};button.setPointerCapture(e.pointerId);
  };
  button.onpointermove=e=>{
    if(!gesture||gesture.id!==e.pointerId)return;
    if(!moved&&Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<6)return;
    moved=true;
    if(!ghost){ghost=pic.cloneNode();ghost.className='drag-product';ghost.getContext('2d').drawImage(pic,0,0);document.body.append(ghost)}
    ghost.style.left=e.clientX+'px';ghost.style.top=e.clientY+'px';
  };
  const clear=()=>{ghost?.remove();ghost=null;gesture=null};
  button.onpointerup=e=>{
    if(!gesture||gesture.id!==e.pointerId)return;
    clear();
    if(!moved)add(p);
    else if(document.elementFromPoint(e.clientX,e.clientY)===canvas)add(p,coords(e));
  };
  button.onlostpointercapture=button.onpointercancel=clear;
  button.onclick=e=>{if(e.detail===0)add(p)};
}
async function init(){
  await DotScene.load();
  const tile=ProductCatalog.restore(DotScene.products,tvKey);
  // Pack this reviewed catalog model with the guest page so a store demo can run without the DB.
  ProductCatalog.applyBody(tile,{shape:'tvEasel',upper:'white',lower:'white',detail:'easel',inches:55,description:'패브릭 하단과 긴 다리'});
  for(const p of products){
    const model=ProductCatalog.restore(DotScene.products,p.key);
    if(p.id==='fridge')ProductCatalog.applyBody(model,{shape:'four',upper:'beige',lower:'brown',detail:'window'});
    if(p.id==='washer')ProductCatalog.applyBody(model,{shape:'tower',upper:'white',lower:'white',detail:'towerThin'});
    productCard(p);
  }
  ready=true;record('guest_entered');render();draw();
}
init().catch(e=>{console.error(e);$('title').textContent='방을 불러오지 못했어요';action('다시 열기',()=>location.reload())});
