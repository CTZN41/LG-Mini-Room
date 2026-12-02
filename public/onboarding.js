'use strict';
const $=id=>document.getElementById(id);
const steps=[
  ['PLACE','놓아 보기','사기 전에 LG 가전을 내 방에 먼저 놓아 봐요. 밖에서 만난 가전은 카메라로 찍어 모을 수 있어요.','여기에 딱 맞네!',['🧊','냉장고']],
  ['LIVE','살아 보기','가구를 누르면 루틴이 시작돼요. 고양이가 먼저 살아 보니까, 실제 가전은 그대로예요.','🌙 잘 준비 미리보기 중','조명 켜짐 → 꺼짐'],
  ['SHARE','가져와 쓰기','친구 방에서 마음에 드는 루틴을 가져와요. 내 가전에 맞게 바꾸고, 모을수록 레벨이 올라요.']
];
const params=new URLSearchParams(location.search);
const login=new URL('/login?from=miniroom',location.origin);
if(params.has('next'))login.searchParams.set('next',params.get('next'));
let loadVersion=0, deadline, transition;
function stopLoading(){
  ++loadVersion;clearTimeout(deadline);clearTimeout(transition);
}
function roomArt(){
  let image=document.querySelector('#preview .room-art');
  if(!image){
    image=$('roomArtTemplate').content.firstElementChild.cloneNode(true);
    $('preview').prepend(image);
  }
  return image;
}
function enterSlides(){
  sessionStorage.setItem(seenLoading,'1');
  location.replace('#place');
}
function prepareIntro(){
  stopLoading();
  const version=loadVersion,started=performance.now();
  const image=roomArt();
  $('loadRecovery').hidden=true;
  const tasks=new Map([
    ['room',['방 미리보기를 불러오는 중…',image.decode()]],
    ['title',['소개 글꼴을 준비하는 중…',document.fonts.load('20px Jua').catch(()=>[])]],
    ['labels',['화면 글꼴을 준비하는 중…',document.fonts.load('12px Silkscreen').catch(()=>[])]]
  ]);
  const pending=new Set(tasks.keys());
  function progress(){
    const done=tasks.size-pending.size;
    $('loadCount').textContent=done+' / '+tasks.size;
    $('loadProgress').value=done;
    $('loadTitle').textContent=pending.size?'미니룸 준비 중':'미니룸 준비 완료!';
    $('loadStatus').hidden=pending.size===0;
    $('loadStatus').textContent=pending.size?tasks.get(pending.values().next().value)[0]:'';
  }
  function failed(){
    if(version!==loadVersion)return;
    stopLoading();$('loadTitle').textContent='준비가 지연되고 있어요';
    $('loadStatus').textContent='다시 시도하거나 소개로 바로 이동할 수 있어요.';
    $('loadRecovery').hidden=false;
  }
  progress();deadline=setTimeout(failed,12000);
  for(const [key,[,promise]] of tasks){
    promise.then(()=>{
      if(version!==loadVersion)return;
      pending.delete(key);progress();
      if(!pending.size){
        clearTimeout(deadline);
        // Give the completed meter one brief readable beat on first entry.
        transition=setTimeout(enterSlides,Math.max(180,750-(performance.now()-started)));
      }
    },failed);
  }
}
$('loadRetry').onclick=()=>{
  document.querySelector('#preview .room-art')?.remove();
  prepareIntro();
};
$('loadContinue').onclick=enterSlides;
const seenLoading='miniroom.loading.seen.v1',finishedIntro='miniroom.intro.finished.v1';
const owner=$('journey').dataset.owner;
async function finish(destination=login.href){
  if($('skip').disabled)return;
  $('skip').disabled=$('next').disabled=$('prev').disabled=true;
  try{
    if(owner){
      const response=await fetch('/api/members/intro-complete',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},body:JSON.stringify({owner})});
      if(!response.ok)throw Error();
    }else sessionStorage.setItem(finishedIntro,'1');
    localStorage.setItem(finishedIntro,'1');
    location.replace(destination);
  }catch{
    $('introError').hidden=false;$('introError').textContent='소개 완료를 저장하지 못했어요. 다시 눌러 주세요.';
    $('skip').disabled=$('next').disabled=$('prev').disabled=false;
  }
}
function render(){
  stopLoading();
  const screen=location.hash.slice(1),i=['place','live','share'].indexOf(screen);
  if(!owner && (localStorage.getItem(finishedIntro)||sessionStorage.getItem(finishedIntro)) && params.get('replay')!=='1'){
    $('journey').hidden=true;location.replace(login.href);return;
  }
  if(screen==='loading'&&sessionStorage.getItem(seenLoading)){
    location.replace('#place');return;
  }
  $('door').hidden=i>=0||screen==='loading';
  $('loading').hidden=screen!=='loading';$('slides').hidden=i<0;
  if(screen==='loading'){
    $('loadTitle').focus({preventScroll:true});prepareIntro();return;
  }
  if(i<0){$('doorTitle').focus({preventScroll:true});return}
  const [tag,title,detail,...hints]=steps[i];
  $('mode').textContent=tag;$('slideTitle').textContent=title;$('detail').textContent=detail;
  $('progress').textContent=(i+1)+' / 3';
  // A [icon,label] hint is the tilted product card from the design; plain strings are speech bubbles.
  $('sceneHints').replaceChildren(...hints.map(t=>{
    const span=document.createElement('span');
    if(Array.isArray(t)){const icon=document.createElement('i');icon.textContent=t[0];icon.setAttribute('aria-hidden','true');span.className='hint-card';span.append(icon,t[1])}
    else span.textContent=t;
    return span;
  }));
  $('preview').dataset.step=tag;
  if(i<2){
    const image=roomArt();
    image.hidden=image.complete&&!image.naturalWidth;
    image.onerror=()=>{image.hidden=true};
  }else if(document.querySelector('.room-art'))document.querySelector('.room-art').hidden=true;
  document.querySelector('.shared').hidden=i!==2;
  document.querySelectorAll('.dots i').forEach((el,n)=>el.classList.toggle('current',n===i));
  $('next').textContent=i===2?'내 미니룸 만들기':'다음';
  $('next').onclick=i===2?()=>finish():()=>{location.hash=i===0?'live':'share'};
  // The first slide has nothing before it; later slides can step back one page.
  $('prev').hidden=i===0;
  $('prev').onclick=()=>{location.hash=i===2?'live':'place'};
  $('slideTitle').focus({preventScroll:true});
}
$('skip').onclick=()=>finish();
document.querySelector('.later').onclick=event=>{
  event.preventDefault();
  void finish(event.currentTarget.href);
};
function clock(){const time=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());document.querySelectorAll('.intro-status time').forEach(el=>el.textContent=time)}
clock();
setInterval(clock,30000);
render();
addEventListener('hashchange',render);
addEventListener('pagehide',stopLoading);
addEventListener('pageshow',e=>{if(e.persisted)render()});
