'use strict';
const byId=id=>document.getElementById(id);
// Copy text to the clipboard. Plain http pages (a phone on the same Wi-Fi) have no navigator.clipboard, so fall back
// to selecting a hidden field. The button shows a check for a moment and the status line tells screen readers.
async function copyUid(uid){
  let copied=false;
  try{await navigator.clipboard.writeText(uid);copied=true}catch{
    const field=document.createElement('textarea');field.value=uid;field.setAttribute('readonly','');
    field.style.cssText='position:fixed;top:0;left:0;opacity:0';document.body.append(field);field.select();
    try{copied=document.execCommand('copy')}catch{}
    field.remove();
  }
  const button=byId('copyUid');
  byId('copyStatus').textContent=copied?'UID를 복사했어요':'복사하지 못했어요. 내 프로필에서 확인해 주세요';
  button.classList.toggle('copied',copied);
  clearTimeout(copyUid.timer);
  copyUid.timer=setTimeout(()=>{button.classList.remove('copied');byId('copyStatus').textContent=''},1600);
}
const roomName={my:'마이룸',dream:'드림룸'};
const spaceFromURL=()=>new URLSearchParams(location.search).get('space')==='my'?'my':'dream';
let stopPower=()=>{};
let statusMessage,space,requestedSpace,loadNumber=0;
const previews=new Map(), readers=new Map();
function editor(target,extras={}){
  return '/editor?'+new URLSearchParams({space:target,app:'thinq',...extras});
}
// The browser opens the phone camera only during the tap, so the home camera button
// takes the photo here and hands it to the Dream Room through IndexedDB.
// Safari private browsing cannot store a File or Blob in IndexedDB (the add throws), so the
// photo goes in as raw bytes with its type and the Dream Room rebuilds the file.
async function cameraHandoff(file){
  const capturedAt=Date.now();
  const ticket=capturedAt+'-'+crypto.randomUUID();
  const data=await file.arrayBuffer();
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('miniroom-camera',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('photo');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      try{
        const tx=db.transaction('photo','readwrite');
        const photos=tx.objectStore('photo');
        // Timestamp-prefixed keys let us discard abandoned captures without loading their images.
        photos.delete(IDBKeyRange.upperBound(String(capturedAt-600000)+'~'));
        photos.add({data,type:file.type,name:file.name,at:capturedAt},ticket);
        tx.oncomplete=()=>{db.close();resolve(ticket)};
        tx.onabort=()=>{db.close();reject(tx.error)};
      }catch(error){db.close();reject(error)}
    };
  });
}
let homeCamera=null;
function shootFromHome(link){
  if(!homeCamera){
    homeCamera=Object.assign(document.createElement('input'),{type:'file',accept:'image/*',hidden:true});
    homeCamera.setAttribute('capture','environment');
    homeCamera.onchange=async()=>{
      const file=homeCamera.files[0];if(!file)return;
      try{
        const ticket=await cameraHandoff(file);
        sessionStorage.setItem('miniroom.camera.photoTicket',ticket);
        location.assign(editor('dream',{homeAction:'scanPhoto'}));
      }
      catch{location.assign(link.href)} // No storage: fall back to the camera page.
    };
    document.body.append(homeCamera);
  }
  homeCamera.value='';homeCamera.click();
}
function textRow(message){
  const p=document.createElement('p');p.className='empty';p.textContent=message;return p;
}
function previewFailure(target){
  if(target!==requestedSpace||previews.has(target))return;
  if(space!==target)void showRoom(target,true);
  byId('enter').removeAttribute('aria-busy');
  byId('roomPoster')?.remove();
  byId('roomStatus').textContent='방을 불러오지 못했어요. 눌러서 방을 열어 보세요.';
  byId('rows').replaceChildren(textRow('목록을 불러오지 못했어요.'));
}
window.addEventListener('message',event=>{
  const data=event.data;
  if(event.origin!==location.origin||data?.type!=='miniroom-home-preview')return;
  const job=readers.get(data.space);
  if(!job||event.source!==job.frame.contentWindow)return;
  job.finish();
  if(data.error){previewFailure(data.space);return;}
  previews.set(data.space,{data,time:Date.now()});
  if(data.space!==requestedSpace)return;
  if(space!==requestedSpace)void showRoom(requestedSpace);
  else renderPreview(data);
  const other=space==='my'?'dream':'my';
  if(!previews.has(other)&&!navigator.connection?.saveData)loadPreview(other);
});
function loadPreview(target){
  if(readers.has(target))return;
  const frame=document.createElement('iframe');
  frame.className='reader';frame.title='방 미리보기 생성';frame.tabIndex=-1;frame.setAttribute('aria-hidden','true');frame.inert=true;
  function finish(){clearTimeout(timer);frame.remove();readers.delete(target)}
  const timer=setTimeout(()=>{
    finish();
    previewFailure(target);
  },20000);
  readers.set(target,{frame,finish});
  frame.src=editor(target,{homePreview:'1'});document.body.append(frame);
}
let homeWeatherPlace;
void startRoomEnvironment(byId('enter'),()=>homeWeatherPlace,true);
function renderPreview(data){
  byId('roomPoster')?.remove();
  byId('enter').removeAttribute('aria-busy');
  homeWeatherPlace=data.weatherPlace;
  stopPower();
  const shot=byId('roomImage');shot.src=data.image;shot.alt=roomName[space]+' '+data.room+'룸의 현재 배치';shot.hidden=false;
  byId('roomStatus').textContent='';
  const my=space==='my';
  byId('badgeLabel').textContent='장착 루틴';
  byId('badgeLabel').parentElement.removeAttribute('aria-label');
  if(data.equipped){
    byId('badgeLabel').textContent='장착 중';
    byId('badgeLabel').parentElement.setAttribute('aria-label','장착 중 · '+data.equipped.name);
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
}
function showLastScene(target){
  const owner=byId('sheet').dataset.owner;
  if(!owner)return;
  try{
    const previous=JSON.parse(sessionStorage.getItem('miniroom.poster.'+owner+'.'+target));
    if(previous?.owner!==owner||!previous.image?.startsWith('data:image/png;base64,'))return;
    const poster=new Image();
    poster.id='roomPoster';poster.alt=roomName[target]+'의 마지막 배치';poster.src=previous.image;
    byId('roomImage').before(poster);
  }catch{/* The live preview also works without session storage. */}
}
async function showRoom(target,failed=false){
  stopPower();
  const sequence=++loadNumber;
  space=target;const my=space==='my';
  document.body.dataset.space=space;
  byId('all').href=editor(space,{homeAction:my?'registered':'products'});
  if(my)byId('shoot')?.remove();
  else if(!byId('shoot')){
    const template=byId('dreamCameraLink'),link=template.content.firstElementChild.cloneNode(true);
    link.href=editor('dream',{homeAction:'scan'});template.before(link);
    if('indexedDB' in window)link.onclick=e=>{e.preventDefault();shootFromHome(link)};
  }
  byId('listTitle').textContent=my?'등록 가전 상태':'수집한 가전';
  byId('badgeLabel').textContent='장착 루틴';
  byId('badgeLabel').parentElement.removeAttribute('aria-label');
  const cached=previews.get(space);
  if(cached)renderPreview(cached.data);
  else{
    byId('roomPoster')?.remove();
    byId('roomImage').hidden=true;byId('roomStatus').textContent='';
    if(!failed)showLastScene(target);
    byId('all').textContent='ALL ›';byId('rows').replaceChildren();
  }
  if(!failed&&(!cached||Date.now()-cached.time>15000))loadPreview(space);
  byId('notes').replaceChildren();byId('noteTotal').textContent='›';
  for(const id of ['guest','noteTab'])byId(id).removeAttribute('href');
  try{
    const res=await fetch('/api/members/home?space='+space,{cache:'no-store'});
    if(!res.ok)throw Error();
    const {user,wallet,notes,visits,unread}=await res.json();if(sequence!==loadNumber)return;
    statusMessage=user.statusMessage;
    byId('editMessage').disabled=false;byId('editMessage').textContent=statusMessage||'상태 메시지';
    byId('visits').textContent='TODAY '+visits.today+' · TOTAL '+visits.total;
    const portrait=document.querySelector('.avatar');
    if(user.avatar!=='cat')portrait.textContent=({man:'👨',woman:'👩',neutral:'🙂'})[user.avatar]||'🐱';
    else if(!portrait.querySelector('img')){const img=new Image();img.src='/onboarding/door-cat.svg';img.alt='';portrait.replaceChildren(img)}
    byId('nickname').textContent=user.nickname+'의 방';
    // The UID is not printed on the home; one tap copies it.
    byId('copyUid').onclick=()=>void copyUid(user.id);
    byId('level').textContent='LV.'+wallet.level;byId('coins').querySelector('span').textContent=wallet.points;byId('coins').setAttribute('aria-label','상점 열기 · 보유 '+wallet.points+'코인');
    byId('xp').value=wallet.level>=99?10:wallet.xp%10;byId('xpText').textContent=wallet.level>=99?'MAX':wallet.xp%10+'/10';
    const guest='/members?'+new URLSearchParams({visit:user.id,space,from:'home'})+'#guestbook';
    byId('guest').href=byId('noteTab').href=guest;
    byId('notes').replaceChildren(...notes.slice(0,2).map(n=>{
      const p=document.createElement('p'),name=document.createElement('b');name.textContent=n.nickname;p.append(name,n.message);return p;
    }));
    if(!notes.length)byId('notes').textContent='아직 남겨진 글이 없어요.';
    byId('noteTotal').textContent='NEW '+unread;
  }catch{if(sequence===loadNumber)byId('notes').textContent='계정 정보를 불러오지 못했어요. 새로고침해 주세요.'}
}
function requestRoom(target){
  requestedSpace=target;
  const url=new URL(location.href);url.searchParams.set('space',target);history.replaceState(history.state,'',url);
  const activeTab=document.querySelector('.thinq-tabs [aria-current="page"]');
  if(activeTab)activeTab.href='/miniroom/home?space='+target;
  document.querySelectorAll('.switch button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.space===target)));
  byId('roomTab').href=editor(target);
  byId('enter').setAttribute('aria-label',roomName[target]+' 전체 보기');
  byId('enter').href=byId('full').href=editor(target,{homeAction:'overview'});
  byId('bookTab').href='/inventory?'+new URLSearchParams({space:target,app:'thinq'});
  if(space===target&&previews.has(target)){
    byId('enter').removeAttribute('aria-busy');return;
  }
  // Visible products keep their own links while the requested room's picture is prepared.
  if(space&&space!==target&&previews.has(space)&&!previews.has(target)){
    byId('enter').setAttribute('aria-busy','true');
    loadPreview(target);return;
  }
  if(!previews.has(target))byId('enter').setAttribute('aria-busy','true');
  void showRoom(target);
}
for(const button of document.querySelectorAll('.switch button'))button.onclick=()=>requestRoom(button.dataset.space);
for(const button of document.querySelectorAll('[data-equipped]'))button.onclick=()=>location.assign(editor(space,{homeAction:'equipped'}));
for(const button of document.querySelectorAll('[data-pending]'))button.onclick=()=>{
  byId('pendingTitle').textContent=button.dataset.pending;byId('pending').showModal();
};
byId('editMessage').onclick=()=>location.assign('/members?edit=status#profile');
const pending=byId('pending');
pending.querySelector('.close').onclick=()=>pending.close();
pending.onclick=e=>{if(e.target===pending){const r=pending.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)pending.close()}};
addEventListener('pagehide',()=>{for(const job of readers.values())job.finish();previews.clear()});
addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
const clock=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function tick(){byId('clock').textContent=clock.format(new Date())}
tick();setInterval(tick,30000);requestRoom(spaceFromURL());
