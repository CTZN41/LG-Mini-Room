'use strict';
const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
let current,visiting,wallet,version=0;
const roomURL=(id,space,layout)=>'/members?'+new URLSearchParams({visit:id,space,...(layout?{layout}:{})});
// Visiting a room opens that member's room in the home layout.
const homeURL=(id,space)=>'/miniroom/home?'+new URLSearchParams({visit:id,space});
function element(tag,text){const node=document.createElement(tag);node.textContent=text;return node}
function link(label,href){const node=element('a',label);node.href=href;return node}
function button(label,fn){const b=element('button',label);b.type='button';b.onclick=()=>Promise.resolve().then(fn).catch(report);return b}
function report(error){$('status').textContent=error.message}
// Settings sit far below the page status line, so their results pop up where the user is looking.
function toast(text){
  showStatusNotice($('toast'),text,2400);
}
async function api(path,data){
  if(data&&['claim','import'].includes(path))await globalThis.miniroomStorage?.whenSynced?.();
  const options=data?{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},body:JSON.stringify({...data,owner:current.id})}:{cache:'no-store'};
  const response=await fetch('/api/members/'+path,options);
  const body=await response.json();
  if(!response.ok)throw Error(body.error||'요청을 마칠 수 없어요.');
  return body;
}
function form(id,handler){
  $(id).onsubmit=async event=>{
    event.preventDefault();const submit=event.submitter;submit.disabled=true;
    try{await handler(new FormData(event.currentTarget))}
    catch(error){if($(id).closest('[data-view="profile"]'))toast(error.message);else report(error)}
    finally{submit.disabled=false}
  };
}
let dailyRefresh;
function showWallet(data){
  wallet=data;
  $('level').textContent='LV.'+data.level;$('coinsValue').textContent=data.points;
  $('coins').setAttribute('aria-label','상점 열기 · 보유 '+data.points+'코인');
  const max=data.level>=99,xp=max?10:data.xp%10;
  $('xp').value=$('levelProgress').value=xp;$('xpText').textContent=max?'MAX':xp+'/10';
  $('levelBig').textContent='LV.'+data.level;$('nextLevel').textContent=max?'최고 레벨이에요.':'다음 레벨까지 '+(10-xp)+' EXP';
  $('balance').textContent='레벨 '+data.level+' · 경험치 '+data.xp+' · '+data.points+' 포인트';
  const tutorial=data.counts.tutorial?'첫 수집·배치 완료':'첫 가전 배치 저장 시 3 EXP · 300 포인트';
  $('quests').textContent=tutorial+' · 수집 보상 '+(data.counts.collection||0)+'종 · 친구 루틴 '+(data.counts.friend||0)+'개';
  const daily=data.daily;
  clearTimeout(dailyRefresh);
  const nextDay=Date.parse(daily.day+'T00:00:00+09:00')+86400000;
  dailyRefresh=setTimeout(()=>api('wallet').then(showWallet).catch(report),Math.max(1000,nextDay-Date.now()+100));
  $('dailyDate').textContent=daily.day+' · 한국 시간 자정에 새로 시작해요.';
  // Each quest row is a checkbox line that opens the screen where the quest is done.
  $('dailyTasks').replaceChildren(...daily.tasks.map(t=>{
    const row=link('',questTargets[t.key]||'#search'),item=element('li','');
    row.append(element('span',t.name),element('b','+'+t.points+' · +'+t.xp+' EXP'));
    row.setAttribute('aria-label',t.name+' +'+t.points+'P +'+t.xp+' EXP · '+(t.paid?'받음':t.done?'완료':'진행 전'));
    if(t.done)row.dataset.done='';
    if(t.key==='stranger')row.onclick=e=>{e.preventDefault();randomVisit(row)};
    item.append(row);return item;
  }));
  const completed=daily.tasks.filter(t=>t.done).length,claimable=daily.tasks.some(t=>t.done&&!t.paid);
  $('questDone').textContent=completed+'/'+daily.tasks.length;$('questProgress').max=daily.tasks.length;$('questProgress').value=completed;
  $('questPointsValue').textContent=data.points;
  $('dailyBonusValue').textContent=daily.bonus+' · +'+daily.bonusXp+' EXP';
  $('dailyBonusPaid').hidden=!daily.bonusPaid;
  $('dailyBonus').hidden=false;
  $('claimDaily').disabled=$('claimDaily').hidden=!claimable;
  $('tutorialClaim').hidden=!!data.counts.tutorial;
  $('dreamHourlyXp').textContent='시간당 '+data.dreamHourlyXp+' EXP';
  const minutes=data.dreamMinutes||0,hours=Math.floor(minutes/60);
  $('dreamMinutes').textContent='누적 장착 시간 '+(hours?hours+'시간 ':'')+minutes%60+'분';
  $('coupons').replaceChildren(...data.coupons.map(c=>{
    const row=element('li','');
    row.append(element('strong',c.family+' · 할인 쿠폰'),element('small',date(c.created)+' 발급'));
    if(c.product){
      const details=document.createElement('details'),caption=element('summary','제품 보기');
      const image=new Image();image.loading='lazy';image.width=80;image.height=80;image.alt=c.product.name;
      image.src='/api/catalog/photo?'+new URLSearchParams({category:c.family,model:c.product.model});
      details.append(caption,image,element('p',c.product.name+' · '+c.product.model));row.append(details);
    }else row.append(element('small','연결할 판매 제품을 준비 중이에요.'));
    return row;
  }));
  if(!data.coupons.length)$('coupons').textContent='발급된 할인 쿠폰이 없어요.';
}
function date(ms){return new Date(ms).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})}
const questTargets={'friend-visit':'#search',note:'#search',stranger:'#search',import:'#search'};
$('claimDaily').onclick=async()=>{
  $('claimDaily').disabled=true;
  try{showWallet(await api('daily-claim',{}));$('status').textContent='오늘 완료한 보상을 받았어요.'}
  catch(error){$('claimDaily').disabled=false;report(error)}
};
$('claim').onclick=async()=>{
  $('claim').disabled=true;try{
    const result=await api('claim',{});showWallet(result);
    $('status').textContent='완료한 보상을 확인했어요.';
    if(result.firstPlacement)$('tutorialReward').showModal();
  }
  catch(e){report(e)}finally{$('claim').disabled=false}
};
// "2026.12.02 12:24" in Korea time, the way an old mini-homepage guestbook stamps each entry.
function stamp(ms){
  const part=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(ms).map(p=>[p.type,p.value]));
  return part.year+'.'+part.month+'.'+part.day+' '+part.hour+':'+part.minute;
}
const roomNames={dream:'드림룸',my:'마이룸'};
// Which room the next guestbook entry goes to. The list below always shows both rooms.
let noteSpace='dream';
function chooseNoteSpace(space){
  noteSpace=space;
  for(const b of document.querySelectorAll('#noteTarget [data-note-space]'))b.setAttribute('aria-pressed',String(b.dataset.noteSpace===space));
  $('guestbook').elements.message.placeholder=roomNames[space]+'에 한마디';
}
for(const b of document.querySelectorAll('#noteTarget [data-note-space]'))b.onclick=()=>chooseNoteSpace(b.dataset.noteSpace);
function trashButton(label,kind,onDelete){
  const control=button('',onDelete);
  control.className='note-trash '+kind;control.setAttribute('aria-label',label);control.title=label;
  control.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><use href="/home-icons.svg#trash"/></svg>';
  return control;
}
// Comments under a guestbook entry. A private comment from someone else's thread arrives as a bare placeholder.
function commentThread(row){
  const box=element('div','');box.className='note-comments';
  for(const c of row.comments){
    const item=element('div','');item.className='note-comment';
    if(c.hidden){item.dataset.hidden='';item.append(element('small','🔒 비공개 댓글이에요'));box.append(item);continue}
    if(c.isNew)item.dataset.fresh='';
    const head=element('header','');
    const meta=element('span','');meta.className='note-meta';head.append(meta);
    meta.append(element('small','↳'),element('strong',c.nickname),element('small','('+stamp(c.created)+')'));
    if(c.private){const lock=element('small','🔒 비공개');lock.className='note-lock';meta.append(lock)}
    if(c.canDelete){
      const remove=trashButton(c.nickname+'의 댓글 삭제','note-delete',async()=>{
        if(!confirm('댓글을 지울까요?'))return;
        const {guestbook}=await api('comment-delete',{source:visiting.owner.id,commentId:c.id});
        showNotes(guestbook);$('status').textContent='댓글을 지웠어요.';
      });
      head.append(remove);
    }
    item.append(head,element('p',c.message));box.append(item);
  }
  if(row.canComment)box.append(replyForm(row));
  return box;
}
// Only the note's writer and the room owner get this form. One checkbox keeps the comment private to those two.
function replyForm(row){
  const details=document.createElement('details');details.className='note-reply';
  const reply=document.createElement('form');
  const input=document.createElement('input');input.name='message';input.required=true;input.maxLength=200;input.placeholder='댓글';input.setAttribute('aria-label','댓글');
  const label=document.createElement('label'),check=document.createElement('input');
  label.className='note-private';check.type='checkbox';check.name='private';label.append(check,' 비공개');
  const send=element('button','등록');send.className='primary';
  reply.append(input,label,send);details.append(element('summary','댓글 달기'),reply);
  reply.onsubmit=async event=>{
    event.preventDefault();send.disabled=true;
    try{
      const {guestbook}=await api('comment',{source:visiting.owner.id,noteId:row.id,message:input.value,private:check.checked});
      showNotes(guestbook);$('status').textContent=check.checked?'비공개 댓글을 남겼어요.':'댓글을 남겼어요.';
    }catch(error){report(error);send.disabled=false}
  };
  return details;
}
function askToDeleteNote(row,card){
  const dialog=$('deleteNote'),room=visiting;
  $('deleteNoteTitle').textContent=row.nickname+' 님이 남긴 방명록 글을 삭제할까요?';
  $('deleteNoteCount').textContent=row.comments.length?'이 글에 달린 댓글 '+row.comments.length+'개도 함께 삭제돼요.':'';
  dialog.returnValue='';
  dialog.onclose=async()=>{
    if(dialog.returnValue!=='delete'||visiting!==room)return;
    const control=card.querySelector('.note-post-delete');
    control.disabled=true;
    try{
      await api('note-delete',{noteId:row.id});
      if(visiting!==room)return;
      card.remove();
      if(!$('notes').childElementCount)showNotes([]);
      toast('방명록 글을 삭제했어요.');
    }catch(error){control.disabled=false;toast(error.message)}
  };
  dialog.showModal();
}
function showNotes(rows){
  $('notes').replaceChildren(...rows.map(row=>{
    const li=element('li','');li.className='note';
    const head=element('header',''),home=link('','/members?'+new URLSearchParams({visit:row.writerId,space:'dream'}));
    home.className='note-home';home.setAttribute('aria-label',row.nickname+'의 드림룸 가기');
    home.innerHTML='<svg width="16" height="16" aria-hidden="true"><use href="/home-icons.svg#home"></use></svg>';
    const room=element('small',roomNames[row.space]||'');room.className='note-room';room.dataset.space=row.space;
    head.className='note-top';
    const metadata=element('span','');metadata.className='note-meta';
    metadata.append(element('small','No.'+row.id),element('strong',row.nickname),home,room,element('small','('+stamp(row.created)+')'));
    if(row.newComments){const fresh=element('small','NEW 댓글');fresh.className='note-new';metadata.append(fresh)}
    head.append(metadata);
    const body=element('div','');body.className='note-body';
    const frame=element('span','');frame.className='note-frame';frame.append(portraitFor({id:row.writerId,avatar:row.avatar,character:row.character,frameLevel:row.frameLevel}));
    body.append(frame,element('p',row.message));
    if(visiting?.owner.id===current.id){
      head.append(trashButton('글 삭제','note-post-delete',()=>askToDeleteNote(row,li)));
    }
    li.append(head,body,commentThread(row));return li;
  }));
  if(!rows.length)$('notes').textContent='첫 방명록을 남겨 주세요.';
}
function matchLink(copy){
  return link(copy.name+' · 내 기기에 맞추기','/editor?'+new URLSearchParams({space:'my',friendImport:copy.id,equipCopy:'1',app:'thinq'}));
}
async function loadCopies(){
  const {imports}=await api('imports');
  $('copies').replaceChildren(...imports.map(matchLink));
  if(!imports.length)$('copies').textContent='아직 가져온 루틴이 없어요.';
}
form('guestbook',async data=>{
  if(!visiting)return;
  const space=noteSpace;
  const {guestbook,quest}=await api('note',{source:visiting.owner.id,space,message:data.get('message')});QuestToast.show(quest);
  showNotes(guestbook);$('guestbook').reset();$('status').textContent=roomNames[space]+' 방명록에 남겼어요.';
});
let spritesReady;
function roomSprites(){
  return spritesReady??=DotScene.load().catch(error=>{spritesReady=null;throw error});
}
const {openBook,myOperations,showDetail}=createVisitorRoutineBook({
  api,myId:()=>current.id,currentRoom:()=>visiting,prepareDevices:roomSprites,onCount:showBookCount,report,
  async onImport(copy,target,wallet){
    await loadCopies();showWallet(wallet);
    if(!Array.from($('shared').querySelectorAll('a')).some(a=>a.href===target.href))$('shared').append(target.cloneNode(true));
    $('status').textContent='내 루틴에 보관했어요.';
  }
});
const tutorialDialog=$('tutorialReward');
tutorialDialog.querySelector('[data-close]').onclick=()=>tutorialDialog.close();
tutorialDialog.addEventListener('click',event=>{
  const r=tutorialDialog.getBoundingClientRect();
  if(event.target===tutorialDialog&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom))tutorialDialog.close();
});
function roomRoutineLabel(space){return space==='my'?'설정한 루틴':'루틴 도감'}
function showVisitCounts({today,total}){
  $('visitCounts').textContent='TODAY '+today+' · TOTAL '+total;
}
function showBookCount(space,count){
  $('openBook').textContent=roomRoutineLabel(space)+' '+count+'개';
}
$('openBook').onclick=()=>openBook().catch(report);
const visitFriendLabels={none:'친구 추가',outgoing:'요청 보냄',incoming:'신청 수락',friends:'✓ 친구'};
function renderVisitFriend(room){
  const control=$('visitFriend'),state=room.relationship;
  control.hidden=!Object.hasOwn(visitFriendLabels,state);
  control.dataset.state=state;
  control.querySelector('span').textContent=visitFriendLabels[state]||'';
  control.disabled=false;
}
$('visitFriend').onclick=async()=>{
  const room=visiting,control=$('visitFriend');
  if(!room||control.disabled||control.hidden)return;
  if(room.relationship==='outgoing')return toast('친구 요청을 보냈어요.');
  if(room.relationship==='friends')return toast('이미 친구예요.');
  const action=room.relationship==='incoming'?'accept':'request';
  control.disabled=true;
  try{
    const result=await api('friend',{friend:room.owner.id,action});
    if(visiting===room)room.relationship=result.state;
  }catch(error){
    if(visiting===room)toast(error.message);
  }finally{
    if(visiting===room)renderVisitFriend(room);
  }
};
async function loadRoom(view,request){
  const id=params.get('visit')||current.id,space=params.get('space')==='my'?'my':'dream';
  const layout=params.get('layout')==='A'?'A':null;
  const room=await api('room?'+new URLSearchParams({id,space,...(layout?{layout}:{})}));
  if(request!==version)return;
  visiting=room;
  // A friend's room plays the friend's playlist. Your own room, and moving between a friend's tabs, are handled by the player.
  dispatchEvent(new CustomEvent('miniroom-visit-music',{detail:id===current.id?null:{owner:room.owner.id,nickname:room.owner.nickname,bgm:room.bgm}}));
  const path=roomURL(id,space,layout)+(params.get('random')==='1'?'&random=1':'');
  const own=id===current.id,from=params.get('from');
  const origin=own && (from==='home'||from==='editor')?'&from='+from:'';
  $('sideNotes').href=$('visitNotes').href=path+origin+(view==='visit'&&!own?'&from=visit':'')+'#guestbook';
  if(!own)$('noteBack').href=path+(from==='visit'?'#visit':'');
  else if(from==='editor'){
    const target=new URLSearchParams({space,app:'thinq'});
    if(layout)target.set('room',layout);
    $('noteBack').href='/editor?'+target;
  }else $('noteBack').href='/miniroom/home?space='+space;
  $('noteOwner').textContent=room.owner.nickname;
  const myOpen=room.owner.myPublic||own,myButton=document.querySelector('#noteTarget [data-note-space=my]');
  myButton.disabled=!myOpen;myButton.textContent=myOpen?'마이룸':'마이룸 · 비공개';
  // Nobody writes on their own guestbook: the owner only reads it and answers with comments.
  $('guestbook').hidden=$('noteTarget').hidden=own;
  chooseNoteSpace(space==='my'&&myOpen?'my':'dream');showNotes(room.guestbook);
  if(!own)void api('visit',{source:id,space}).then(r=>{
    if(request!==version||visiting!==room)return;
    if(view==='visit')showVisitCounts(r.visits);
    QuestToast.show(r.quest);
  }).catch(e=>{if(request===version)report(e)});
  if(view==='guestbook'){
    document.querySelector('[data-view=guestbook]').hidden=false;
    // The list shows both rooms, so the owner has now read the newest note of each.
    if(own)for(const s of ['dream','my']){
      const latest=room.guestbook.find(n=>n.space===s);
      if(latest)await api('read-notes',{space:s,lastNote:latest.id});
    }
    // The NEW 댓글 marks above were computed before this visit; remember what the viewer has now seen.
    if(room.guestbook.some(n=>n.canComment)){
      const seen=Math.max(0,...room.guestbook.flatMap(n=>n.comments.filter(c=>!c.hidden).map(c=>c.id)));
      if(seen)await api('read-comments',{source:id,lastComment:seen});
    }
    return;
  }
  $('visitAvatar').replaceChildren(portraitFor(room.owner));
  showVisitCounts(room.visits);
  $('visitTitle').textContent=room.owner.nickname+'의 '+(space==='my'?'마이룸':'드림룸');
  $('visit').dataset.space=space;
  showBookCount(space,space==='my'?room.recipes.length:room.discoveries.length);
  $('nextRandomRoom').hidden=params.get('random')!=='1';
  $('visitUid').textContent='#'+room.owner.id;
  $('visitLayout').textContent=layout?room.room+' '+DotScene.names[room.room]:'';
  $('visitorStatus').textContent=room.owner.statusMessage;
  renderVisitFriend(room);
  const visibility=$('visibility');
  visibility.textContent=space==='dream'?'드림룸은 항상 공개돼요.':own?'실시간 가전 상태는 비공개예요.':'';
  visibility.parentElement.hidden=!visibility.textContent&&!$('visitLayout').textContent;
  $('roomTabs').replaceChildren();
  for(const [key,label] of [['dream','드림룸'],['my','마이룸']]){
    const tab=key==='my'&&!room.owner.myPublic&&id!==current.id?element('span','마이룸 · 비공개'):link(label,roomURL(id,key)+(params.get('random')==='1'?'&random=1':''));
    if(key===space)tab.setAttribute('aria-current','page');$('roomTabs').append(tab);
  }
  $('shared').replaceChildren(...room.recipes.map(r=>button(r.name+' 보기',async()=>{
    const [latest,units]=await Promise.all([api('room?'+new URLSearchParams({id,space:'my'})),myOperations()]);
    if(visiting!==room)return;
    const recipe=latest.recipes.find(row=>row.share===r.share);
    if(!recipe)throw Error('공개된 루틴을 찾을 수 없어요.');
    showDetail(room,recipe,units);
  })));
  // Permission and the room contents have arrived. Navigation can be used while the artwork loads.
  const canvas=$('preview');
  canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
  canvas.setAttribute('aria-busy','true');
  $('visit').hidden=false;
  const art=[roomSprites()];
  if(room.items.some(item=>item.k?.startsWith('catalog:')))art.push(ProductCatalog.loadModels(),ProductCatalog.loadBodies());
  try{await Promise.all(art)}finally{if(request===version)canvas.removeAttribute('aria-busy')}
  if(request!==version)return;
  const items=room.items.filter(o=>DotScene.products[o.k]||ProductCatalog.hasModel(o.k)&&ProductCatalog.restore(DotScene.products,o.k));
  DotScene.setFinishes(room.room,room.finishes);
  DotScene.setExpansion(room.room,room.floor);
  DotScene.setLoft(room.room,room.loft);
  const bg=DotScene.bg(room.room,room.theme);canvas.width=bg.width;canvas.height=bg.height;
  DotScene.paint(canvas.getContext('2d'),room.room,room.theme,DotScene.sorted(room.room,items),null,null,false,true);
}
function requestedView(){
  if(location.hash)return location.hash.slice(1);
  if(params.has('visit'))return 'visit';
  return params.get('edit')==='profile'?'profile':'quests';
}
async function route(){
  $('homeLocation').open=false;
  if(!current||location.hash==='#bgm')return;
  const request=++version;visiting=null;$('status').textContent='';
  let view=requestedView();
  // Old routine-book links now open the sheet on the visitor's home too.
  if(view==='visit'&&params.has('visit')&&(!location.hash||params.get('book')==='1')){
    const query=new URLSearchParams({visit:params.get('visit'),space:params.get('space')==='my'?'my':'dream'});
    if(params.get('random')==='1')query.set('random','1');
    if(params.get('book')==='1')query.set('book','1');
    location.replace('/miniroom/home?'+query);
    return;
  }
  const allowed=Array.from(document.querySelectorAll('[data-view]'));
  if(!allowed.some(p=>p.dataset.view===view))view='search';
  // Only the room views start music; any other tab ends the visit's music.
  if(!['visit','guestbook'].includes(view))dispatchEvent(new CustomEvent('miniroom-visit-music'));
  allowed.forEach(p=>p.hidden=true);
  for(const tab of document.querySelectorAll('.side a')){
    const active=(view==='profile' && tab.hash==='#profile') || (view==='search' && tab.hash==='#search') || (view==='guestbook' && tab.id==='sideNotes');
    if(active)tab.setAttribute('aria-current','page');
    else tab.removeAttribute('aria-current');
  }
  $('sideNotes').href=roomURL(current.id,'dream')+'#guestbook';
  try{
    if(['visit','guestbook'].includes(view))await loadRoom(view,request);
    if(view==='copies')await loadCopies();
    if(view==='search')await loadFriends();
    if(view==='profile'){
      renderPreferences();
      if(['profile','status'].includes(params.get('edit')))$('accountDetails').open=true;
    }
    if(['quests','balance','coupons'].includes(view))showWallet(await api('wallet'));
    if(request!==version)return;
    allowed.find(p=>p.dataset.view===view).hidden=false;$('sheet').scrollTop=0;
    if(view==='profile'&&params.get('edit')==='profile')$('chooseFrame').scrollIntoView({block:'start'});
    if(view==='coupons')QuestToast.arrive(current.id,location.href);
    if(view==='profile'&&params.get('edit')==='status')$('profileForm').elements.message.focus();
  }catch(e){if(request===version){report(e);$('status').append(' ',link('친구 찾기','/members#search'))}}
}
form('search',async data=>{
  const q=String(data.get('q')).trim();
  const search=++searchVersion,request=version;
  const {members}=await api('find?'+new URLSearchParams({q}));
  if(search!==searchVersion||request!==version)return;
  foundMembers=members;$('resultTitle').hidden=false;renderPeople();
  $('status').textContent=members.length?members.length+'명':'검색 결과가 없어요.';
});
let friends=[],incoming=[],outgoing=[],foundMembers=[],searchVersion=0;
const changingFriends=new Set();
function portraitFor(m){
  const portrait=element('span','');portrait.className='result-avatar';portrait.setAttribute('aria-hidden','true');
  MiniPortrait.draw(portrait,m);
  return portrait;
}
let selectedFriend='';
$('friendDetail').querySelector('button').onclick=()=>$('friendDetail').close();
$('friendDetail').onclose=()=>{selectedFriend=''};
$('allFriends').onclick=()=>{
  const expanded=$('allFriends').getAttribute('aria-expanded')==='true';
  $('allFriends').setAttribute('aria-expanded',String(!expanded));renderPeople();
};
function friendTile(m){
  const row=element('article','');row.dataset.uid=m.id;
  const opener=button('',()=>{
    selectedFriend=m.id;$('friendActions').replaceChildren(memberCard(m,true));$('friendDetail').showModal();
  });
  opener.append(portraitFor(m),element('strong',m.nickname),element('small',m.statusMessage||''));row.append(opener);return row;
}
// Removing a friend asks once, so a stray tap on 친구 삭제 does not drop the friendship.
function confirmRemoveFriend(m){
  const dialog=$('removeFriendDialog');
  $('removeFriendMessage').textContent=m.nickname+'님이 친구 목록에서 사라져요.';
  return new Promise(resolve=>{
    const done=value=>{dialog.onclose=null;if(dialog.open)dialog.close();resolve(value)};
    for(const choice of dialog.querySelectorAll('button'))choice.onclick=()=>done(choice.value==='remove');
    dialog.onclose=()=>done(false);
    dialog.showModal();dialog.querySelector('button[value=cancel]').focus();
  });
}
function memberCard(m,inList){
  const row=element('article',''),portrait=portraitFor(m);
  row.dataset.uid=m.id;
  const who=element('div','');who.append(element('strong',m.nickname));if(m.statusMessage)who.append(element('small',m.statusMessage));
  row.append(portrait,who,link('미니룸 방문',homeURL(m.id,'dream')));
  if(m.id!==current.id){
    const addControl=(label,action)=>{
      const control=button(label,async()=>{
        if(changingFriends.has(m.id))return;
        if(action==='remove'&&!await confirmRemoveFriend(m))return;
        changingFriends.add(m.id);renderPeople();
        try{
          const result=await api('friend',{friend:m.id,action});
          await loadFriends();
          const message=result.state==='incoming'?'이미 받은 신청이 있어요. 수락해 주세요.':
            result.state==='friends'?'서로 친구가 되었어요.':result.state==='outgoing'?'친구 신청을 보냈어요.':
            {cancel:'친구 신청을 취소했어요.',decline:'친구 신청을 거절했어요.',remove:'친구 목록에서 삭제했어요.'}[action];
          $('status').textContent=m.nickname+' · '+message;
        }catch(error){await loadFriends();throw error}
        finally{changingFriends.delete(m.id);renderPeople()}
      });
      control.disabled=!action||changingFriends.has(m.id);row.append(control);
    };
    if(inList)addControl('친구 삭제','remove');
    else if(friends.some(f=>f.id===m.id))addControl('친구','');
    else if(incoming.some(f=>f.id===m.id)){
      addControl('수락','accept');addControl('거절','decline');
    }else if(outgoing.some(f=>f.id===m.id)){
      row.append(element('small','수락 대기 중'));addControl('신청 취소','cancel');
    }else addControl('친구 신청','request');
  }
  return row;
}
function newsTime(timestamp){
  const minutes=Math.max(0,Math.floor((Date.now()-timestamp)/60000));
  if(minutes<1)return '방금';
  if(minutes<60)return minutes+'분 전';
  if(minutes<1440)return Math.floor(minutes/60)+'시간 전';
  return date(timestamp);
}
function renderPeople(){
  $('receivedRequests').hidden=!incoming.length;$('sentRequests').hidden=!outgoing.length;
  $('incomingFriends').replaceChildren(...incoming.map(m=>memberCard(m,false)));
  $('outgoingFriends').replaceChildren(...outgoing.map(m=>memberCard(m,false)));
  $('friendCount').textContent=friends.length+'명';
  $('results').replaceChildren(...foundMembers.map(m=>memberCard(m,false)));
  $('allFriends').hidden=friends.length<=4;
  const visible=$('allFriends').getAttribute('aria-expanded')==='true'?friends:friends.slice(0,4);
  $('friends').replaceChildren(...(friends.length?visible.map(friendTile):[element('p','아직 추가한 친구가 없어요.')]));
}
let friendsRequest=0,lastFriends='',refreshingFriends=false,newestNews=0;
$('clearNews').onclick=async()=>{
  try{await api('news-clear',{before:newestNews});lastFriends='';await loadFriends();toast('친구 소식을 지웠어요.')}
  catch(error){toast(error.message)}
};
async function loadFriends(){
  const request=++friendsRequest;
  const result=await api('friends');if(request!==friendsRequest)return;
  const snapshot=JSON.stringify(result);
  if(snapshot===lastFriends)return;
  const {visits,news}=result;
  $('socialVisits').textContent='TODAY '+visits.today+' · TOTAL '+visits.total;
  $('visitorFaces').replaceChildren(...visits.visitors.map(m=>{const face=portraitFor(m);face.title=m.nickname;face.removeAttribute('aria-hidden');face.setAttribute('aria-label',m.nickname);return face}));
  $('clearNews').hidden=!news.length;newestNews=news[0]?.created??0;
  $('friendNews').replaceChildren(...(news.length?news.map(m=>{
    const row=link('',homeURL(m.id,'dream')),body=element('span','');
    const message=m.kind==='friend'?'친구 루틴을 가져왔어요.':(m.family?'드림룸 가전 수집 · '+m.family:'드림룸 가전을 수집했어요.');
    body.append(element('strong',m.nickname),element('small',message));
    const time=element('time',newsTime(m.created));time.dateTime=new Date(m.created).toISOString();
    row.append(portraitFor(m),body,time);return row;
  }):[element('p','아직 친구의 새 소식이 없어요.')]));
  if(selectedFriend && !result.members.some(m=>m.id===selectedFriend))$('friendDetail').close();
  lastFriends=snapshot;friends=result.members;incoming=result.incoming;outgoing=result.outgoing;renderPeople();
}
async function refreshFriendTab(){
  if(refreshingFriends||document.hidden||!current||document.querySelector('[data-view="search"]').hidden)return;
  refreshingFriends=true;
  try{await loadFriends()}catch(error){report(error)}finally{refreshingFriends=false}
}
setInterval(refreshFriendTab,5000);
document.addEventListener('visibilitychange',refreshFriendTab);
async function randomVisit(button,exclude=''){
  const request=version;button.disabled=true;
  try{
    const {id}=await api('random-room?'+new URLSearchParams({exclude}));if(request!==version)return;
    if(id){
      const next=homeURL(id,'dream')+'&random=1';
      if(exclude)location.replace(next);else location.assign(next);
    }
    else $('status').textContent='지금 구경할 새로운 드림룸이 없어요.';
  }catch(e){if(request===version)report(e)}finally{button.disabled=false}
}
$('randomRoom').onclick=e=>randomVisit(e.currentTarget);
$('nextRandomRoom').onclick=e=>randomVisit(e.currentTarget,visiting.owner.id);
function renderPreferences(){
  const root=document.documentElement;
  for(const button of document.querySelectorAll('[data-pref]')){
    const active=root.dataset[button.dataset.pref]===button.dataset.value;
    button.setAttribute('aria-pressed',String(active));
    if(active)$(button.dataset.pref+'Name').textContent='✓ 적용 중 · '+button.getAttribute('aria-label');
  }
  $('noteAlert').checked=root.dataset.noteAlert!=='off';
}
async function savePreference(key,value){
  const controls=document.querySelectorAll('[data-pref],#noteAlert');
  controls.forEach(control=>control.disabled=true);
  try{
    await api('appearance',{key,value});
    document.documentElement.dataset[key==='note_alert'?'noteAlert':key]=value;
  }catch(error){toast(error.message)}
  finally{renderPreferences();controls.forEach(control=>control.disabled=false)}
}
for(const control of document.querySelectorAll('[data-pref]'))control.onclick=()=>savePreference(control.dataset.pref,control.dataset.value);
$('noteAlert').onchange=e=>savePreference('note_alert',e.target.checked?'on':'off');
function profile(me){
  current=me.user;
  const fields=$('profileForm').elements;
  fields.nickname.value=current.nickname;
  fields.myPublic.checked=current.myPublic;
  fields.message.value=current.statusMessage||'';
  $('setCredentials').hidden=!me.needsCredentials;
}
// A location fix stays in memory until the owner explicitly saves it.
function setupHomeLocation(){
  const panel=$('homeLocation'), status=$('homeLocationStatus');
  const locate=$('locateHome'), save=$('saveHome'), find=$('findHome'), cancel=$('cancelHome'), remove=$('removeHome');
  const form=$('homeAddressForm'), input=$('homeAddressQuery'), results=$('homeAddressResults');
  let home=null, candidate=null, mode='saved', sequence=0, writing=false;
  const sampleWindowMs=15000, targetAccuracy=30;
  let watch=null, deadline=null;
  function stopSampling(){
    if(watch!==null)navigator.geolocation.clearWatch(watch);
    clearTimeout(deadline);
    watch=null;
    deadline=null;
  }
  function controls(){
    locate.hidden=mode!=='saved';
    remove.hidden=!home||mode!=='saved';
    find.hidden=!['saved','gps','locating'].includes(mode);
    $('searchHome').hidden=mode!=='address';
    save.hidden=!candidate;
    save.textContent=mode==='address'?'이 주소로 저장':'우리 집으로 저장';
    cancel.hidden=!['gps','address','locating'].includes(mode);
    form.hidden=mode!=='address';
    for(const button of panel.querySelectorAll('button,input'))button.disabled=writing;
  }
  function reset(next){
    stopSampling();
    sequence++;
    mode=next;
    candidate=null;
    input.value='';
    results.replaceChildren();
    controls();
  }
  function showSaved(){
    reset('saved');
    status.textContent=home?'등록된 우리 집 · '+(home.label||'현재 위치로 등록됨'):'집에서 현재 위치를 확인하거나 주소로 찾아보세요.';
  }
  panel.ontoggle=async()=>{
    reset('loading');
    const turn=sequence;
    if(!panel.open)return;
    status.textContent='등록한 위치를 확인하고 있어요.';
    try{
      const result=await api('home-location');
      if(turn!==sequence||!panel.open)return;
      if(result.owner!==current.id)throw Error('계정이 바뀌었어요. 새로고침해 주세요.');
      home=result.home;
      showSaved();
    }catch(error){if(turn===sequence)status.textContent=error.message+' 집 위치 설정을 다시 열어 주세요.'}
  };
  function openSearch(message='우리 집 도로명이나 지번을 입력해 주세요.'){
    reset('address');
    status.textContent=message;
    input.focus();
  }
  find.onclick=()=>openSearch();
  addEventListener('pagehide',()=>{if(mode==='locating')showSaved()});
  locate.onclick=()=>{
    reset('locating');
    const turn=sequence;
    status.textContent='휴대폰의 현재 위치를 확인하고 있어요.';
    if(!window.isSecureContext||!navigator.geolocation){
      openSearch('현재 위치를 사용할 수 없어요. 주소로 찾아주세요.');
      return;
    }
    let best=null, finished=false;
    const currentAttempt=()=>turn===sequence&&panel.open;
    async function finish(){
      if(finished||!currentAttempt())return;
      finished=true;
      stopSampling();
      if(!best){
        openSearch('현재 위치를 확인하지 못했어요. 주소로 찾아주세요.');
        return;
      }
      const {latitude,longitude,accuracy}=best;
      const range='예상 오차 약 '+Math.ceil(accuracy)+'m';
      status.textContent='현재 위치의 주소를 찾고 있어요.\n'+range;
      let label='';
      try{({label}=await api('home-address',{latitude,longitude}))}catch{/* Offer manual search below. */}
      if(!currentAttempt())return;
      if(!label){
        openSearch('현재 위치의 주소를 확인하지 못했어요. 도로명이나 지번으로 찾아주세요.');
        return;
      }
      mode='gps';
      candidate={latitude,longitude,label};
      status.textContent='이 주소를 우리 집으로 저장할까요?\n'+label+'\n'+range;
      controls();
    }
    function sample({coords}){
      if(finished||!currentAttempt()||!Number.isFinite(coords.accuracy)||coords.accuracy<0||
        !Number.isFinite(coords.latitude)||!Number.isFinite(coords.longitude))return;
      if(best&&best.accuracy<=coords.accuracy)return;
      best=coords;
      if(best.accuracy<=targetAccuracy){void finish();return}
      status.textContent='예상 오차 약 '+Math.ceil(best.accuracy)+'m · 더 정확한 위치를 찾고 있어요.';
    }
    function failed(error){
      if(finished||!currentAttempt())return;
      if(error.code===1){openSearch('위치 권한이 꺼져 있어요. 주소로 찾아주세요.');return}
      if(error.code===3)void finish();
      // A temporarily unavailable sensor may still supply a better fix before the deadline.
    }
    try{
      watch=navigator.geolocation.watchPosition(sample,failed,{
        enableHighAccuracy:true,maximumAge:0,timeout:sampleWindowMs
      });
      deadline=setTimeout(finish,sampleWindowMs);
    }catch{openSearch('현재 위치를 사용할 수 없어요. 주소로 찾아주세요.')}
  };
  input.oninput=()=>{
    mode='address';
    sequence++;
    candidate=null;
    results.replaceChildren();
    status.textContent='도로명이나 지번을 입력한 뒤 검색해 주세요.';
    controls();
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    if(writing)return;
    const turn=++sequence;
    results.replaceChildren();
    candidate=null;
    controls();
    status.textContent='주소를 찾고 있어요.';
    try{
      const {results:matches}=await api('home-address',{query:input.value.trim()});
      if(turn!==sequence||!panel.open)return;
      status.textContent=matches.length?'검색 결과에서 우리 집 주소를 골라주세요.':'검색 결과가 없어요. 도로명과 건물번호 또는 지번을 확인해 주세요.';
      for(const point of matches){
        const button=document.createElement('button');
        button.type='button';
        button.textContent=point.label;
        button.setAttribute('aria-pressed','false');
        button.onclick=()=>{
          for(const option of results.children)option.setAttribute('aria-pressed',String(option===button));
          candidate=point;
          status.textContent='선택한 주소 · '+point.label;
          controls();
        };
        results.append(button);
      }
    }catch(error){if(turn===sequence)status.textContent=error.message}
  };
  async function update(point){
    if(writing)return;
    const turn=sequence;
    writing=true;
    controls();
    try{
      const result=await api('home-location',{home:point});
      if(turn!==sequence||!panel.open)return;
      home=result.home;
      showSaved();
      toast(home?'우리 집 위치를 저장했어요.':'우리 집 위치 등록을 해제했어요.');
    }catch(error){if(turn===sequence)status.textContent=error.message}
    finally{writing=false;controls()}
  }
  cancel.onclick=showSaved;
  save.onclick=()=>{if(candidate)void update(candidate)};
  const dialog=$('removeHomeDialog');
  remove.onclick=()=>{
    if(!home||writing||dialog.open)return;
    dialog.returnValue='cancel';
    dialog.showModal();
  };
  dialog.addEventListener('close',()=>{
    if(dialog.returnValue==='remove'&&panel.open&&mode==='saved'&&home)void update(null);
  });
  window.addEventListener('hashchange',()=>{if(dialog.open)dialog.close('cancel')});
}
setupHomeLocation();
$('useCurrentWeather').onclick=async()=>{
  const button=$('useCurrentWeather'),status=$('currentWeatherStatus');
  button.disabled=true;status.textContent='현재 위치 날씨를 확인하고 있어요.';
  try{
    const {currentWeatherPoint}=await import('./routine-location.mjs');
    const point=await currentWeatherPoint({ask:true});
    if(!point)throw Error();
    const sample=await api('current-weather',{point});
    if(!sample.weather)throw Error();
    status.textContent='미니룸에 현재 위치 날씨를 표시해요.';
  }catch(error){
    status.textContent=error.code===1?'브라우저에서 위치 권한을 허용해 주세요.':'현재 위치 날씨를 확인하지 못했어요. 다시 시도해 주세요.';
  }finally{button.disabled=false}
};
$('chooseFrame').onclick=()=>openProfileFrames(user=>{
  Object.assign(current,user);
  toast('프로필을 적용했어요.');
});
form('setCredentials',async data=>{await api('credentials',Object.fromEntries(data));$('setCredentials').reset();profile(await api('me'));toast('로그인 정보를 저장했어요.')});
form('profileForm',async data=>{
  const {user}=await api('profile',{nickname:data.get('nickname'),myPublic:data.has('myPublic'),message:data.get('message')});
  current=user;
  $('profileForm').elements.nickname.value=user.nickname;
  $('profileForm').elements.message.value=user.statusMessage;
  toast('설정을 저장했어요.');
});
$('logout').onclick=async()=>{try{await api('logout',{});location.replace('/members')}catch(e){report(e)}};
async function refreshElapsedTime(){
  if(!current||document.hidden||requestedView()!=='balance')return;
  const request=version;
  try{
    const latest=await api('wallet');
    if(request===version)showWallet(latest);
  }catch{/* The next visible update can retry without interrupting the reader. */}
}
setInterval(()=>{if(wallet?.dreamHourlyXp)void refreshElapsedTime()},60000);
document.addEventListener('visibilitychange',refreshElapsedTime);
addEventListener('hashchange',()=>void route());
addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
async function init(){
  const me=await api('me');if(!me.user){location.replace('/login');return}
  profile(me);
  const view=requestedView();
  if(['quests','balance','coupons'].includes(view))await route();
  else await Promise.all([route(),api('wallet').then(showWallet)]);
  if(view==='profile'&&params.get('edit')==='frames')await $('chooseFrame').onclick();
  const tick=()=>$('wallClock').textContent=new Date().toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour12:false,hour:'2-digit',minute:'2-digit'});
  tick();setInterval(tick,30000);
}
init().catch(report);
