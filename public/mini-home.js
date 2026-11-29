'use strict';
const byId=id=>document.getElementById(id);
const roomName={my:'마이룸',dream:'드림룸'};
const spaceFromURL=()=>new URLSearchParams(location.search).get('space')==='my'?'my':'dream';
let stopPower=()=>{};
let memberId,statusMessage,space,reader,loadNumber=0,timeout;
function editor(target,extras={}){
  return '/editor?'+new URLSearchParams({space:target,app:'thinq',...extras});
}
function textRow(message){
  const p=document.createElement('p');p.className='empty';p.textContent=message;return p;
}
function previewFailure(){
  byId('roomStatus').textContent='방을 불러오지 못했어요. 눌러서 방을 열어 보세요.';
  byId('rows').replaceChildren(textRow('목록을 불러오지 못했어요.'));
}
window.addEventListener('message',event=>{
  const data=event.data;
  if(!reader||event.source!==reader.contentWindow||event.origin!==location.origin||data?.type!=='miniroom-home-preview'||data.space!==space)return;
  clearTimeout(timeout);reader.remove();reader=null;
  if(data.error){previewFailure();return;}
  const shot=byId('roomImage');shot.src=data.image;shot.alt=roomName[space]+' '+data.room+'룸의 현재 배치';shot.hidden=false;
  byId('roomStatus').textContent='';
  const my=space==='my';
  if(data.equipped){
    byId('badgeLabel').textContent='장착 중';
    byId('roomRoutine').querySelector('span').textContent=data.equipped.name;
  }
  byId('all').textContent=data.unavailable?'ALL ›':'ALL '+data.count+' ›';
  const powerLabels=new Map();
  const rows=data.rows.map(unit=>{
    const a=document.createElement('a');a.className='unit';a.href=my?editor(space,{homeAction:'device',deviceId:unit.deviceId}):editor(space,{homeAction:'products',product:unit.key});
    const img=document.createElement('img');img.src=unit.image;img.alt='';
    const name=document.createElement('strong');name.textContent=unit.name;
    const tag=document.createElement('small');
    if(my)powerLabels.set(unit.deviceId,tag);
    else tag.textContent=unit.placed?'배치됨':'보관';
    const detail=document.createElement('span');detail.className='unit-detail';detail.textContent=unit.detail;
    if(!my&&Number.isFinite(unit.collectedAt))detail.textContent=new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeZone:'Asia/Seoul'}).format(unit.collectedAt)+' 수집';
    a.classList.toggle('placed',!my&&unit.placed);a.append(img,name,detail,tag);return a;
  });
  if(my)stopPower=watchDevicePower(powerLabels,data.homeSource,data.owner);
  byId('rows').replaceChildren(...(rows.length?rows:[textRow(data.unavailable?'등록 가전을 불러오지 못했어요.':my?'등록된 가전이 없어요.':'아직 수집한 가전이 없어요.')]));
});
async function showRoom(){
  stopPower();
  const sequence=++loadNumber;
  space=spaceFromURL();const my=space==='my';
  document.body.dataset.space=space;
  const activeTab=document.querySelector('.thinq-tabs [aria-current="page"]');
  if(activeTab)activeTab.href='/miniroom/home?space='+space;
  document.querySelectorAll('.switch button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.space===space)));
  byId('enter').href=byId('roomTab').href=editor(space);
  byId('enter').setAttribute('aria-label',roomName[space]+' 들어가기');
  byId('full').href=editor(space,{homeAction:'overview'});
  byId('all').href=editor(space,{homeAction:my?'registered':'products'});
  byId('bookTab').href=editor(space,{inventory:'1'});
  byId('shoot').href=editor('dream',{homeAction:'scan'});
  byId('listTitle').textContent=my?'등록 가전 상태':'수집한 가전';
  byId('badgeLabel').textContent='장착 루틴';
  byId('roomRoutine').querySelector('span').textContent='루틴 고르기';
  byId('roomImage').hidden=true;byId('roomStatus').textContent='방을 불러오는 중…';
  byId('all').textContent='ALL ›';byId('rows').replaceChildren(textRow('가전을 불러오는 중…'));
  byId('notes').textContent='불러오는 중…';byId('noteTotal').textContent='›';
  for(const id of ['guest','noteTab'])byId(id).removeAttribute('href');
  clearTimeout(timeout);reader?.remove();
  reader=document.createElement('iframe');reader.className='reader';reader.title='방 미리보기 생성';reader.tabIndex=-1;reader.setAttribute('aria-hidden','true');reader.inert=true;
  reader.src=editor(space,{homePreview:'1'});document.body.append(reader);
  timeout=setTimeout(()=>{if(sequence===loadNumber&&reader)previewFailure()},20000);
  try{
    const res=await fetch('/api/members/home?space='+space,{cache:'no-store'});
    if(!res.ok)throw Error();
    const {user,wallet,notes,visits,unread}=await res.json();if(sequence!==loadNumber)return;
    memberId=user.id;statusMessage=user.statusMessage;
    byId('editMessage').disabled=false;byId('editMessage').textContent=statusMessage||'상태 메시지';
    byId('visits').textContent='TODAY '+visits.today+' · TOTAL '+visits.total;
    const portrait=document.querySelector('.avatar');
    if(user.avatar!=='cat')portrait.textContent=({man:'👨',woman:'👩',neutral:'🙂'})[user.avatar]||'🐱';
    else if(!portrait.querySelector('img')){const img=new Image();img.src='/onboarding/door-cat.svg';img.alt='';portrait.replaceChildren(img)}
    byId('nickname').textContent=user.nickname+'의 방';
    byId('level').textContent='LV.'+wallet.level;byId('coins').querySelector('span').textContent=wallet.points;byId('coins').setAttribute('aria-label',wallet.points+' 포인트');
    byId('xp').value=wallet.level>=99?10:wallet.xp%10;byId('xpText').textContent=wallet.level>=99?'MAX':wallet.xp%10+'/10';
    const guest='/members?'+new URLSearchParams({visit:user.id,space})+'#guestbook';
    byId('guest').href=byId('noteTab').href=guest;
    byId('notes').replaceChildren(...notes.slice(0,2).map(n=>{
      const p=document.createElement('p'),name=document.createElement('b');name.textContent=n.nickname;p.append(name,n.message);return p;
    }));
    if(!notes.length)byId('notes').textContent='아직 남겨진 글이 없어요.';
    byId('noteTotal').textContent='NEW '+unread;
  }catch{if(sequence===loadNumber)byId('notes').textContent='계정 정보를 불러오지 못했어요. 새로고침해 주세요.'}
}
for(const button of document.querySelectorAll('.switch button'))button.onclick=()=>{
  if(button.dataset.space===space)return;
  const url=new URL(location.href);url.searchParams.set('space',button.dataset.space);
  history.replaceState(null,'',url);void showRoom();
};
for(const button of document.querySelectorAll('[data-equipped]'))button.onclick=()=>location.assign(editor(space,{homeAction:'equipped'}));
for(const button of document.querySelectorAll('[data-pending]'))button.onclick=()=>{
  byId('pendingTitle').textContent=button.dataset.pending;byId('pending').showModal();
};
const messageDialog=byId('statusDialog'),messageForm=byId('messageForm');
byId('editMessage').onclick=()=>{
  messageForm.elements.message.value=statusMessage||'';
  messageForm.querySelector('[role=status]').textContent='';messageDialog.showModal();
};
byId('cancelMessage').onclick=()=>messageDialog.close();
messageForm.onsubmit=async event=>{
  event.preventDefault();const save=messageForm.querySelector('.primary');if(save.disabled)return;
  save.disabled=true;
  try{
    const response=await fetch('/api/members/status',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},body:JSON.stringify({owner:memberId,message:messageForm.elements.message.value})});
    const result=await response.json();if(!response.ok)throw Error(result.error);
    statusMessage=result.message;byId('editMessage').textContent=statusMessage||'상태 메시지';messageDialog.close();
  }catch(error){messageForm.querySelector('[role=status]').textContent=error.message}
  finally{save.disabled=false}
};
const pending=byId('pending');
pending.querySelector('.close').onclick=()=>pending.close();
pending.onclick=e=>{if(e.target===pending){const r=pending.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)pending.close()}};
addEventListener('pageshow',e=>{if(e.persisted)void showRoom()});
const clock=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function tick(){byId('clock').textContent=clock.format(new Date())}
tick();setInterval(tick,30000);void showRoom();
