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
  showStatusNotice(byId('copyStatus'),copied?'UID를 복사했어요':'복사하지 못했어요. 내 프로필에서 확인해 주세요');
  button.classList.toggle('copied',copied);
  clearTimeout(copyUid.timer);
  copyUid.timer=setTimeout(()=>button.classList.remove('copied'),1600);
}
const roomName={my:'마이룸',dream:'드림룸'};
// ?visit=<id>: the same home, showing a friend's room. Nothing here is saved; the friend's data only comes through the server.
const visitId=new URLSearchParams(location.search).get('visit');
let relation='none',meId='',myLocked=false,questReady=Promise.resolve();
const visitedSpaces=new Set();
const spaceFromURL=()=>new URLSearchParams(location.search).get('space')==='my'?'my':'dream';
let statusMessage,space,requestedSpace,loadNumber=0;
const previews=new Map(), readers=new Map();
function editor(target,extras={}){
  return '/editor?'+new URLSearchParams({space:target,app:'thinq',...extras});
}
function inventory(target,extras={}){
  return '/inventory?'+new URLSearchParams({space:target,app:'thinq',...extras});
}
// The full-room view (pinch to zoom, tap appliances). A friend's room opens the same view, read-only.
const overviewHref=target=>editor(target,{homeAction:'overview',...(visitId?{visit:visitId,...(new URLSearchParams(location.search).get('random')==='1'?{random:'1'}:{})}:{})});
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
  if(!visitId)byId('rows').replaceChildren(textRow('목록을 불러오지 못했어요.'));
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
  if(readers.has(target)||(visitId&&target==='my'&&myLocked))return;
  const frame=document.createElement('iframe');
  frame.className='reader';frame.title='방 미리보기 생성';frame.tabIndex=-1;frame.setAttribute('aria-hidden','true');frame.inert=true;
  function finish(){clearTimeout(timer);frame.remove();readers.delete(target)}
  const timer=setTimeout(()=>{
    finish();
    previewFailure(target);
  },20000);
  readers.set(target,{frame,finish});
  frame.src=editor(target,{homePreview:'1',...(visitId?{visit:visitId}:{})});document.body.append(frame);
}
const playButton=byId('homeRoutinePlay');
let homePlayback=null;
// While a routine plays the picture can be zoomed (wheel, pinch) and dragged. A plain tap still opens the full-room view.
const zoom={s:1,x:0,y:0},zoomPointers=new Map();
let zoomGesture=false,zoomPinch=null;
const zoomReset=document.createElement('button');
zoomReset.type='button';zoomReset.className='home-zoom-reset';zoomReset.textContent='원래 크기';zoomReset.hidden=true;
byId('enter').parentElement.append(zoomReset);
const zoomCanvas=()=>homePlayback?.canvas.isConnected?homePlayback.canvas:null;
function applyZoom(){
  const canvas=zoomCanvas();
  zoom.s=Math.min(3,Math.max(1,zoom.s));
  if(canvas){
    const w=canvas.offsetWidth,h=canvas.offsetHeight;
    zoom.x=Math.min(0,Math.max(w*(1-zoom.s),zoom.x));zoom.y=Math.min(0,Math.max(h*(1-zoom.s),zoom.y));
    canvas.style.transformOrigin='0 0';
    canvas.style.transform=zoom.s>1.001?'translate('+zoom.x+'px,'+zoom.y+'px) scale('+zoom.s+')':'';
  }
  zoomReset.hidden=!canvas||zoom.s<=1.001;
}
function resetZoom(){zoom.s=1;zoom.x=zoom.y=0;zoomPointers.clear();zoomPinch=null;applyZoom()}
function zoomAt(clientX,clientY,next){
  const canvas=zoomCanvas();if(!canvas)return;
  const box=byId('enter').getBoundingClientRect();
  const px=clientX-box.left-canvas.offsetLeft,py=clientY-box.top-canvas.offsetTop;
  next=Math.min(3,Math.max(1,next));
  const k=next/zoom.s;
  zoom.x=px-(px-zoom.x)*k;zoom.y=py-(py-zoom.y)*k;zoom.s=next;
  applyZoom();
}
zoomReset.onclick=resetZoom;
{
  const enter=byId('enter');
  const center=()=>{const [a,b]=[...zoomPointers.values()];return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.hypot(a.x-b.x,a.y-b.y)||1}};
  enter.addEventListener('wheel',event=>{
    if(!zoomCanvas()||(event.deltaY>0&&zoom.s<=1.001))return;
    event.preventDefault();
    zoomAt(event.clientX,event.clientY,zoom.s*Math.exp(-event.deltaY*.0025));
  },{passive:false});
  enter.addEventListener('pointerdown',event=>{
    if(!zoomCanvas())return;
    if(!zoomPointers.size)zoomGesture=false;
    zoomPointers.set(event.pointerId,{x:event.clientX,y:event.clientY,sx:event.clientX,sy:event.clientY});
    if(zoomPointers.size===2){zoomGesture=true;zoomPinch=center()}
    try{enter.setPointerCapture(event.pointerId)}catch{}
  });
  enter.addEventListener('pointermove',event=>{
    const point=zoomPointers.get(event.pointerId);
    if(!point||!zoomCanvas())return;
    const dx=event.clientX-point.x,dy=event.clientY-point.y;
    point.x=event.clientX;point.y=event.clientY;
    if(zoomPointers.size>=2){
      const now=center(),before=zoomPinch||now;
      zoom.x+=now.x-before.x;zoom.y+=now.y-before.y;
      zoomAt(now.x,now.y,zoom.s*now.d/before.d);
      zoomPinch=now;
    }else if(zoomGesture||Math.hypot(event.clientX-point.sx,event.clientY-point.sy)>6){
      zoomGesture=true;
      if(zoom.s>1.001){zoom.x+=dx;zoom.y+=dy;applyZoom()}
    }
  });
  const release=event=>{zoomPointers.delete(event.pointerId);zoomPinch=zoomPointers.size>=2?center():null};
  enter.addEventListener('pointerup',release);
  enter.addEventListener('pointercancel',release);
  // A drag or pinch is not a tap: keep it from opening the full-room view.
  enter.addEventListener('click',event=>{if(zoomGesture){event.preventDefault();event.stopPropagation();zoomGesture=false}},true);
}
function stopHomePlayback(){
  if(!homePlayback)return;
  const {frame,canvas,timer,raf}=homePlayback;
  clearTimeout(timer);cancelAnimationFrame(raf);
  byId('enter').parentElement.classList.remove('playing');
  frame.remove();canvas.remove();byId('roomImage').hidden=false;resetZoom();
  byId('enter').querySelector(':scope > .preview-hud')?.remove();
  playButton.setAttribute('aria-pressed','false');
  homePlayback=null;
  byId('homePlayingDevices').hidden=true;
  renderPreviewButton(visitId?visitorPreviewOptions():dreamPreviewOptions(previews.get('dream')?.data));
}
playButton.onclick=()=>{
  if(homePlayback){stopHomePlayback();return}
  if(requestedSpace!=='dream')return;
  const options=visitId?visitorPreviewOptions():dreamPreviewOptions(previews.get('dream')?.data);
  if(!options.length)return;
  if(options.length>1){
    const dialog=byId('previewRoutines'),list=dialog.querySelector('section');
    list.replaceChildren(...options.map(record=>{
      const button=document.createElement('button');button.textContent=record.name;
      button.onclick=()=>{dialog.close();playRoutine(record)};return button;
    }));
    dialog.showModal();
  }else playRoutine(options[0]);
};
function playRoutine(record,target='dream'){
  if(requestedSpace!==target)return;
  stopHomePlayback();
  showFloor('all');
  const frame=document.createElement('iframe'),canvas=document.createElement('canvas');
  frame.className='reader';frame.inert=true;frame.setAttribute('aria-hidden','true');
  frame.src=editor(target,{homePreview:'1',playEquipped:'1',routineId:record.id,anchor:record.anchor,...(visitId?{visit:visitId}:{})});
  canvas.className='home-routine-scene';canvas.setAttribute('aria-hidden','true');
  byId('roomStatus').textContent='';
  const timer=setTimeout(()=>playbackError(),20000);
  homePlayback={frame,canvas,timer,raf:0};
  playButton.hidden=false;
  playButton.textContent='준비 중 · 취소';playButton.setAttribute('aria-label','미리보기 취소');
  playButton.setAttribute('aria-pressed','true');
  document.body.append(frame);
  if(visitId)byId('enter').scrollIntoView({block:'nearest'});
};
function playbackError(){
  stopHomePlayback();byId('roomStatus').textContent='루틴에 연결한 기기와 방 배치를 확인해 주세요.';
}
window.addEventListener('message',event=>{
  const job=homePlayback;
  if(!job||event.origin!==location.origin||event.source!==job.frame.contentWindow)return;
  if(event.data?.type==='miniroom-home-preview'&&event.data.error){playbackError();return}
  if(event.data?.type==='miniroom-home-caption'){
    const caption=byId('homePlayingDevices');
    caption.textContent=String(event.data.text||'');caption.hidden=!caption.textContent;
    return;
  }
  if(event.data?.type!=='miniroom-home-playback')return;
  clearTimeout(job.timer);
  if(!event.data.started){playbackError();return}
  byId('enter').prepend(job.canvas);byId('roomImage').hidden=true;
  byId('enter').parentElement.classList.add('playing');resetZoom();
  playButton.textContent='■ 미리보기 종료';playButton.setAttribute('aria-label','미리보기 종료');
  const devices=byId('homePlayingDevices');
  if(event.data.devices?.length)devices.textContent=event.data.devices.join(' / ');
  devices.hidden=!devices.textContent;
  let last=-Infinity;
  function draw(time){
    if(job!==homePlayback)return;
    if(time-last>=80){
      job.frame.contentWindow.paintHomeRoutine(job.canvas);
      void import('/preview-hud.mjs').then(({renderPreviewHud})=>{if(job===homePlayback)renderPreviewHud(byId('enter'),job.frame.contentWindow.previewHud)});
      last=time;
    }
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)job.raf=requestAnimationFrame(draw);
  }
  draw(performance.now());
});
let homeWeatherPlace;
void startRoomEnvironment(byId('enter'),()=>homeWeatherPlace,true,null,()=>visitId?null:meId);
// 전체 / 1층 / 복층 on the room card when the room has a loft: the picture changes, the room stays as it is.
let floorPictures=null;
function showFloor(view){
  if(!floorPictures?.[view])return;
  stopHomePlayback();
  byId('roomImage').src=floorPictures[view];
  for(const b of byId('floorViews').children)b.setAttribute('aria-pressed',String(b.dataset.view===view));
}
for(const b of byId('floorViews').children)b.addEventListener('click',()=>showFloor(b.dataset.view));
function renderPreview(data){
  if(!visitId)stopHomePlayback();
  byId('roomPoster')?.remove();
  byId('enter').removeAttribute('aria-busy');
  homeWeatherPlace=data.weatherPlace||'';
  const shot=byId('roomImage');shot.src=data.image;shot.alt=roomName[space]+'의 현재 배치';
  shot.hidden=!!homePlayback?.canvas.isConnected;
  floorPictures=data.views||null;byId('floorViews').hidden=!floorPictures;
  if(!homePlayback)showFloor('all');
  byId('roomStatus').textContent='';
  if(visitId){renderVisitorEquipment();return;}
  const my=space==='my';
  byId('badgeLabel').textContent='장착 루틴';
  byId('badgeLabel').parentElement.removeAttribute('aria-label');
  renderPreviewButton(space==='dream'&&requestedSpace===space?dreamPreviewOptions(data):[]);
  if(data.equipped){
    byId('badgeLabel').textContent=data.equippedOptions?.length>1?'장착 '+data.equippedOptions.length+'개':'장착 중';
    byId('badgeLabel').parentElement.setAttribute('aria-label','장착 중 · '+(data.equippedOptions||[data.equipped]).map(r=>r.name).join(', '));
  }
  byId('all').textContent=data.unavailable?'전체 ›':'전체 '+data.count+' ›';
  const rows=data.rows.map(unit=>{
    const a=document.createElement('a');a.className='unit';
    a.href=my?editor(space,{homeAction:'device',deviceId:unit.deviceId}):inventory(space,{product:unit.key});
    const img=document.createElement('img');img.src=unit.image;img.alt='';
    const name=document.createElement('strong');name.textContent=unit.name;
    const tag=document.createElement('small');
    tag.textContent=unit.placed?(my?'배치':'배치됨'):(my?'미배치':'보관');
    a.classList.toggle('placed',unit.placed);
    a.append(img,name,tag);
    if(!my){
      const detail=document.createElement('span');
      detail.className='unit-detail';
      detail.textContent=Number.isFinite(unit.collectedAt)?
        new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeZone:'Asia/Seoul'}).format(unit.collectedAt)+' 수집':unit.detail;
      a.append(detail);
    }
    return a;
  });
  byId('rows').replaceChildren(...(rows.length?rows:[textRow(data.unavailable?'등록 가전을 불러오지 못했어요.':my?'등록된 가전이 없어요.':'아직 수집한 가전이 없어요.')]));
}
function showLastScene(target){
  const owner=byId('sheet').dataset.owner;
  if(!owner)return;
  try{
    const previous=JSON.parse(sessionStorage.getItem('miniroom.poster.'+owner+'.'+target));
    if(previous?.owner!==owner||(previous.character||'cat')!==byId('sheet').dataset.character||!previous.image?.startsWith('data:image/png;base64,'))return;
    const poster=new Image();
    poster.id='roomPoster';poster.alt=roomName[target]+'의 마지막 배치';poster.src=previous.image;
    byId('roomImage').before(poster);
  }catch{/* The live preview also works without session storage. */}
}
async function showRoom(target,failed=false){
  stopHomePlayback();
  const sequence=++loadNumber;
  space=target;const my=space==='my'&&!visitId;
  document.body.dataset.space=space;
  if(!visitId)byId('all').href=my?editor(space,{homeAction:'registered'}):inventory(space);
  if(my||visitId)byId('shoot')?.remove();
  else if(!byId('shoot')){
    const template=byId('dreamCameraLink'),link=template.content.firstElementChild.cloneNode(true);
    link.href=editor('dream',{homeAction:'scan'});template.before(link);
    link.onclick=e=>{
      e.preventDefault();
      chooseApplianceSource(
        ()=>'indexedDB' in window?shootFromHome(link):location.assign(link.href),
        ()=>location.assign(editor('dream',{homeAction:'search'}))
      );
    };
  }
  const title=byId('listTitle');
  if(visitId||my)title.textContent=visitId?'방 안의 가전':'등록 가전 상태';
  else{
    const link=document.createElement('a');link.href=inventory(space);link.textContent='수집한 가전';
    title.replaceChildren(link);
  }
  byId('badgeLabel').textContent='장착 루틴';
  byId('badgeLabel').parentElement.removeAttribute('aria-label');
  const cached=previews.get(space);
  if(cached)renderPreview(cached.data);
  else{
    byId('roomPoster')?.remove();
    byId('roomImage').hidden=true;byId('roomStatus').textContent='';
    if(!failed&&!visitId)showLastScene(target);
    byId('all').textContent='전체 ›';byId('rows').replaceChildren();
  }
  if(!failed&&(!cached||Date.now()-cached.time>15000))loadPreview(space);
  if(visitId){await showVisitor(target,sequence);return}
  byId('notes').replaceChildren();byId('noteTotal').textContent='›';
  for(const id of ['guest','noteTab'])byId(id).removeAttribute('href');
  try{
    const res=await fetch('/api/members/home?space='+space,{cache:'no-store'});
    if(!res.ok)throw Error();
    const {user,wallet,notes,visits,unread}=await res.json();if(sequence!==loadNumber)return;
    meId=user.id;statusMessage=user.statusMessage;
    byId('editMessage').disabled=false;byId('editMessage').textContent=statusMessage||'상태 메시지';
    byId('visits').textContent='TODAY '+visits.today+' · TOTAL '+visits.total;
    const portrait=document.querySelector('.avatar');
    MiniPortrait.draw(portrait,user);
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
    byId('noteTotal').textContent='새 글 '+unread+'개';
  }catch{if(sequence===loadNumber)byId('notes').textContent='계정 정보를 불러오지 못했어요. 새로고침해 주세요.'}
}
function requestRoom(target){
  if(visitId&&target==='my'&&myLocked)target='dream';
  if(visitId){
    byId('visitRoutines').hidden=visitedRoom?.space!==target;
    byId('all').disabled=visitorAppliances?.room.space!==target;
    if(target!==requestedSpace&&byId('visitAppliances').open)byId('visitAppliances').close();
  }
  const changed=target!==requestedSpace;
  if(changed){stopHomePlayback();playButton.hidden=true}
  requestedSpace=target;
  const url=new URL(location.href);url.searchParams.set('space',target);history.replaceState(history.state,'',url);
  const activeTab=document.querySelector('.thinq-tabs [aria-current="page"]');
  if(activeTab)activeTab.href='/miniroom/home?space='+target;
  document.querySelectorAll('.switch button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.space===target)));
  byId('roomTab').href=visitId?overviewHref(target):editor(target);
  byId('enter').setAttribute('aria-label',roomName[target]+' 전체 보기');
  byId('enter').href=byId('full').href=overviewHref(target);
  byId('bookTab').href=inventory(target);
  if(space===target&&previews.has(target)){
    if(changed)renderPreview(previews.get(target).data);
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
for(const id of ['roomTab','enter','full'])byId(id).addEventListener('click',()=>{
  const data=visitId&&requestedSpace==='dream'&&previews.get('dream')?.data;
  const account=byId('sheet').dataset.owner;
  if(!data||data.owner!==visitId||!account)return;
  try{sessionStorage.setItem('miniroom.visit.poster.'+account,JSON.stringify({owner:visitId,at:Date.now(),image:data.image}))}
  catch{/* Opening a friend's room also works without a temporary image. */}
});
for(const button of document.querySelectorAll('.switch button'))button.onclick=()=>requestRoom(button.dataset.space);
for(const button of document.querySelectorAll('[data-equipped]'))button.onclick=()=>{if(!visitId)location.assign(editor(space,{homeAction:'equipped'}))};
for(const button of document.querySelectorAll('[data-pending]'))button.onclick=()=>{
  byId('pendingTitle').textContent=button.dataset.pending;byId('pending').showModal();
};
byId('editMessage').onclick=()=>location.assign('/members?edit=status#profile');
const pending=byId('pending');
pending.querySelector('.close').onclick=()=>pending.close();
pending.onclick=e=>{if(e.target===pending){const r=pending.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)pending.close()}};
addEventListener('pagehide',()=>{stopHomePlayback();for(const job of readers.values())job.finish();previews.clear()});
addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
const clock=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function tick(){byId('clock').textContent=clock.format(new Date())}
tick();setInterval(tick,30000);

// ---- visiting a friend ----
const memberRequest=(path,data)=>fetch('/api/members/'+path,data?{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},body:JSON.stringify({...data,owner:meId})}:{cache:'no-store'})
  .then(async response=>{const body=await response.json().catch(()=>({}));if(!response.ok)throw Error(body.error||'요청을 마칠 수 없어요.');return body});
const ADD_FRIEND='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6.3" cy="5" r="2.6"/><path d="M1.6 13.6c.4-2.7 2.3-4.1 4.7-4.1s4.3 1.4 4.7 4.1"/><path d="M13 4.6v4.4M10.8 6.8h4.4"/></svg>';
const friendLabels={none:'친구 추가',incoming:'친구 신청 수락',outgoing:'친구 신청을 보냈어요'};
// The UID button of the own home becomes the add-friend button; it disappears once the two are friends.
function renderFriendButton(){
  const button=byId('copyUid');
  button.hidden=relation==='friends'||relation==='self';
  button.dataset.state=relation;
  button.classList.toggle('copied',relation==='outgoing');
  button.innerHTML=ADD_FRIEND;
  button.disabled=relation==='outgoing';
  const label=friendLabels[relation]||'';
  button.setAttribute('aria-label',label);button.title=label;
}
async function changeFriend(){
  const button=byId('copyUid');
  if(button.disabled||button.hidden)return;
  button.disabled=true;
  try{
    const result=await memberRequest('friend',{friend:visitId,action:relation==='incoming'?'accept':'request'});
    relation=result.state;
    renderVisitorEquipment();
    showStatusNotice(byId('copyStatus'),relation==='friends'?'서로 친구가 되었어요.':relation==='outgoing'?'친구 신청을 보냈어요.':'');
  }catch(error){showStatusNotice(byId('copyStatus'),error.message)}
  finally{renderFriendButton()}
}
let visitedRoom;
const deviceScripts=new Map();
let visitSprites;
async function prepareVisitDevices(){
  for(const name of ['dot-assets','purifier-profiles','catalog-art','product-catalog','shop-catalog','room-expansion','dot-scene','account-storage']){
    if(!deviceScripts.has(name))deviceScripts.set(name,new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='/'+name+'.js';
      script.onload=resolve;script.onerror=()=>{deviceScripts.delete(name);reject(Error('내 기기를 확인할 수 없어요.'))};
      document.head.append(script);
    }));
    await deviceScripts.get(name);
  }
  await (visitSprites??=DotScene.load().catch(error=>{visitSprites=null;throw error}));
}
function visitorApplianceRows(room){
  const products=new Map();
  for(const {k} of room.items){
    if(!ProductCatalog.hasModel(k))continue;
    const previous=products.get(k);
    if(previous){previous.quantity++;continue}
    const item=ProductCatalog.restore(DotScene.products,k);
    if(item?.c==='가전')products.set(k,{item,quantity:1});
  }
  return [...products.values()];
}
function visitorApplianceRow(product,tone,fullList){
  const {item,quantity}=product;
  const row=document.createElement(fullList?'li':'div');row.className='unit';
  const icon=document.createElement('canvas');
  icon.width=48;icon.height=42;icon.setAttribute('aria-hidden','true');
  DotScene.thumbnail(icon,item.k,tone);
  const name=document.createElement('strong');name.textContent=ProductCatalog.unitTitle({k:item.k},item);
  row.append(icon,name);
  if(fullList&&item.modelCode){
    const model=document.createElement('span');model.className='unit-detail';model.textContent=item.modelCode;
    row.append(model);
  }
  if(quantity>1){const count=document.createElement('span');count.className='unit-count';count.textContent='×'+quantity;row.append(count)}
  return row;
}
let visitorAppliances=null;
async function showVisitorAppliances(room,sequence){
  visitorAppliances=null;
  const show=byId('all');
  show.disabled=true;
  show.textContent='전체 ›';
  byId('rows').replaceChildren();
  try{
    await prepareVisitDevices();
    await ProductCatalog.loadModels();
    if(sequence!==loadNumber)return;
    const rows=visitorApplianceRows(room),count=rows.reduce((sum,row)=>sum+row.quantity,0);
    visitorAppliances={room,rows,count};
    show.textContent='전체 '+count+' ›';
    byId('rows').replaceChildren(...(rows.length?rows.slice(0,2).map(row=>visitorApplianceRow(row,room.theme,false)):
      [textRow('방에 놓인 가전이 없어요.')]));
    show.disabled=false;
  }catch{
    if(sequence===loadNumber)byId('rows').replaceChildren(textRow('목록을 불러오지 못했어요.'));
  }
}
function openVisitorAppliances(){
  if(!visitorAppliances||visitorAppliances.room.space!==requestedSpace)return;
  const {room,rows,count}=visitorAppliances,dialog=byId('visitAppliances');
  const list=byId('visitAppliancesRows');
  const empty=document.createElement('li');empty.className='empty';empty.textContent='방에 놓인 가전이 없어요.';
  byId('visitAppliancesCount').textContent=count+'대';
  list.replaceChildren(...(rows.length?rows.map(row=>visitorApplianceRow(row,room.theme,true)):[empty]));
  if(!dialog.open)dialog.showModal();
  list.scrollTop=0;
}
function dreamPreviewOptions(data){
  return (data?.equippedOptions||[]).filter(r=>r.anchor==='dream-room');
}
function visitorPreviewOptions(){
  if(visitedRoom?.space!=='dream'||requestedSpace!=='dream')return [];
  return visitedRoom.equippedRoutines.map(visitorPreviewRecord);
}
function visitorPreviewRecord(recipe){
  return {id:recipe.share,anchor:'friend-room',name:recipe.name};
}
function renderPreviewButton(options){
  if(homePlayback)return;
  playButton.hidden=!options.length;
  if(playButton.hidden)return;
  playButton.dataset.name=options.length>1?'장착 루틴 선택':options[0].name;
  playButton.textContent='▶ '+playButton.dataset.name;
  playButton.setAttribute('aria-label',playButton.dataset.name+' 미리보기 시작 또는 종료');
  playButton.setAttribute('aria-pressed','false');
}
function renderVisitorEquipment(){
  const room=visitedRoom?.space===requestedSpace?visitedRoom:null;
  const badge=document.querySelector('.badge');
  badge.hidden=!room||relation==='friends';
  if(!room)return;
  const label='장착 '+(room.equippedRoutines?.length||0)+'개';
  byId('badgeLabel').textContent=label;
  badge.setAttribute('aria-label',label+' · '+room.owner.nickname+'의 장착 루틴 보기');
  renderPreviewButton(previews.has('dream')?visitorPreviewOptions():[]);
}
function visitRoutineCount(target,count){
  if(target===requestedSpace)byId('visitRoutines').textContent='장착한 루틴 '+count+'개';
}
async function showVisitor(target,sequence){
  visitedRoom=null;visitorAppliances=null;
  renderVisitorEquipment();
  byId('all').disabled=true;
  byId('all').textContent='전체 ›';
  byId('rows').replaceChildren();
  const routines=byId('visitRoutines');routines.hidden=true;
  for(const id of ['guest','noteTab'])byId(id).removeAttribute('href');
  byId('notes').replaceChildren();byId('noteTotal').textContent='›';
  try{
    const [room,mine]=await Promise.all([memberRequest('room?'+new URLSearchParams({id:visitId,space:target})),memberRequest('home?space=dream')]);
    if(sequence!==loadNumber)return;
    meId=mine.user.id;relation=room.relationship;
    document.title=room.owner.nickname+'의 방 · LG 미니룸';
    byId('editMessage').textContent=room.owner.statusMessage||'상태 메시지';
    byId('visits').textContent='TODAY '+room.visits.today+' · TOTAL '+room.visits.total;
    MiniPortrait.draw(document.querySelector('.avatar'),room.owner);
    byId('nickname').textContent=room.owner.nickname+'의 방';
    renderFriendButton();
    const wallet=mine.wallet;
    byId('level').textContent='LV.'+wallet.level;byId('coins').querySelector('span').textContent=wallet.points;byId('coins').setAttribute('aria-label','상점 열기 · 보유 '+wallet.points+'코인');
    byId('xp').value=wallet.level>=99?10:wallet.xp%10;byId('xpText').textContent=wallet.level>=99?'MAX':wallet.xp%10+'/10';
    const random=new URLSearchParams(location.search).get('random')==='1'?{random:'1'}:{};
    const guest='/members?'+new URLSearchParams({visit:visitId,space:target,...random})+'#guestbook';
    byId('guest').href=byId('noteTab').href=guest;
    const entries=room.equippedRoutines;
    visitedRoom=room;visitRoutineCount(target,entries.length);
    renderVisitorEquipment();
    void showVisitorAppliances(room,sequence);
    routines.hidden=requestedSpace!==target;
    const link=new URL(location.href);
    if(!routines.hidden && link.searchParams.get('book')==='1'){
      link.searchParams.delete('book');history.replaceState(history.state,'',link);
      routines.click();
    }
    const recipe=entries.find(entry=>entry.share===link.searchParams.get('routinePreview'));
    if(recipe){
      link.searchParams.delete('routinePreview');history.replaceState(history.state,'',link);
      playRoutine(visitorPreviewRecord(recipe),target);
    }
    byId('notes').replaceChildren(...room.notes.slice(0,2).map(n=>{
      const p=document.createElement('p'),name=document.createElement('b');name.textContent=n.nickname;p.append(name,n.message);return p;
    }));
    if(!room.notes.length)byId('notes').textContent='아직 남겨진 글이 없어요.';
    // The friend's playlist plays while their room is open.
    dispatchEvent(new CustomEvent('miniroom-visit-music',{detail:{owner:room.owner.id,nickname:room.owner.nickname,bgm:room.bgm}}));
    if(!visitedSpaces.has(target)){
      visitedSpaces.add(target);
      memberRequest('visit',{source:visitId,space:target}).then(result=>{
        // Only the room still on screen shows the numbers; an answer for a room that was left is not shown.
        if(result.visits&&sequence===loadNumber)byId('visits').textContent='TODAY '+result.visits.today+' · TOTAL '+result.visits.total;
        return questReady.then(()=>{if(typeof QuestToast!=='undefined')QuestToast.show(result.quest)});
      }).catch(()=>{});
    }
  }catch(error){if(sequence===loadNumber)byId('notes').textContent=error.message||'방을 불러오지 못했어요.'}
}
async function startVisit(){
  document.body.classList.add('visiting');
  const applianceButton=document.createElement('button');
  applianceButton.id='all';applianceButton.type='button';applianceButton.textContent='전체 ›';applianceButton.disabled=true;
  applianceButton.setAttribute('aria-haspopup','dialog');applianceButton.setAttribute('aria-controls','visitAppliances');
  applianceButton.onclick=openVisitorAppliances;
  byId('all').replaceWith(applianceButton);
  const home=document.querySelector('.side a');
  home.href='/miniroom/home';
  home.removeAttribute('aria-current');
  const back=document.createElement('a');
  back.className='visit-back';back.href='/members#search';
  back.setAttribute('aria-label','친구 목록으로 돌아가기');back.textContent='‹';
  const profile=document.querySelector('.profile');
  const badge=profile.querySelector('.badge');badge.hidden=true;
  const owner=document.createElement('div');
  owner.className='visit-owner';
  profile.prepend(back,owner);
  owner.append(profile.querySelector('.avatar'),profile.querySelector('.who'));
  const routines=createVisitorRoutineBook({
    api:memberRequest,myId:()=>meId,currentRoom:()=>visitedRoom?.space===requestedSpace?visitedRoom:null,prepareDevices:prepareVisitDevices,onCount:visitRoutineCount,
    onPreview(room,recipe){playRoutine(visitorPreviewRecord(recipe),room.space)},
    report:error=>{showStatusNotice(byId('copyStatus'),error.message)},
    async onImport(copy,target,wallet){
      byId('coins').querySelector('span').textContent=wallet.points;
      byId('coins').setAttribute('aria-label','상점 열기 · 보유 '+wallet.points+'코인');
      byId('level').textContent='LV.'+wallet.level;
      byId('xp').value=wallet.level>=99?10:wallet.xp%10;
      byId('xpText').textContent=wallet.level>=99?'MAX':wallet.xp%10+'/10';
      showStatusNotice(byId('copyStatus'),'내 루틴에 보관했어요.');
      await questReady;
    }
  });
  const openRoutines=()=>routines.openBook().catch(error=>{showStatusNotice(byId('copyStatus'),error.message)});
  byId('visitRoutines').onclick=badge.onclick=openRoutines;

  const avatar=document.querySelector('.avatar');
  avatar.disabled=true;avatar.removeAttribute('aria-haspopup');avatar.removeAttribute('title');avatar.setAttribute('aria-label','방 주인 프로필');
  byId('editMessage').tabIndex=-1;
  for(const file of ['/quest-toast.css']){const link=document.createElement('link');link.rel='stylesheet';link.href=file;document.head.append(link)}
  const script=document.createElement('script');script.src='/quest-toast.js';
  questReady=new Promise(resolve=>{script.onload=script.onerror=resolve});document.head.append(script);
  byId('copyUid').onclick=()=>void changeFriend();
  const wanted=spaceFromURL();
  try{
    const me=await fetch('/api/members/me',{cache:'no-store'}).then(r=>r.json());
    // Your own id: this is your home, not a visit.
    if(me.user?.id===visitId){location.replace('/miniroom/home?space='+wanted);return}
    const probe=await fetch('/api/members/room?'+new URLSearchParams({id:visitId,space:'dream'}),{cache:'no-store'});
    const room=await probe.json();
    if(!probe.ok)throw Error(room.error||'방을 열 수 없어요.');
    myLocked=!room.owner.myPublic;
    if(myLocked){const mine=document.querySelector('.switch [data-space=my]');mine.disabled=true;mine.title='마이룸은 비공개예요';mine.setAttribute('aria-label','마이룸 · 비공개')}
    // A random visit keeps going from this page.
    if(new URLSearchParams(location.search).get('random')==='1'){
      const next=document.createElement('button');next.type='button';next.className='next-room';next.textContent='다음 방 ›';
      next.onclick=async()=>{
        next.disabled=true;
        try{
          const {id}=await memberRequest('random-room?'+new URLSearchParams({exclude:visitId}));
          if(id)location.replace('/miniroom/home?'+new URLSearchParams({visit:id,space:'dream',random:'1'}));
          else byId('roomStatus').textContent='지금 구경할 새로운 드림룸이 없어요.';
        }catch(error){byId('roomStatus').textContent=error.message}
        finally{next.disabled=false}
      };
      profile.append(next);
    }
    requestRoom(wanted);
  }catch(error){
    byId('roomStatus').textContent=error.message||'방을 열 수 없어요.';
    byId('rows').replaceChildren(textRow(error.message||'방을 열 수 없어요.'));
  }
}
if(visitId)void startVisit();
else{
  const portrait=document.querySelector('.avatar');
  portrait.onclick=()=>openProfileFrames((user,characterChanged)=>{
    MiniPortrait.draw(portrait,user);
    if(characterChanged){
      byId('sheet').dataset.character=user.sceneCharacter;
      for(const job of readers.values())job.finish();
      previews.clear();loadPreview(requestedSpace);
    }
  });
  requestRoom(spaceFromURL());
}
