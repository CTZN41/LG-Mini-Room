(()=>{
  const slot=document.querySelector('[data-bgm-slot]');if(!slot)return;
  // Same size and weight as the skip icon, so the bar reads as one control group.
  const PLAY='<svg width="18" height="16" viewBox="0 0 18 16" aria-hidden="true"><path d="M4 1.5l11 6.5-11 6.5z" fill="currentColor"/></svg>';
  const PAUSE='<svg width="18" height="16" viewBox="0 0 18 16" aria-hidden="true"><rect x="3.5" y="1.5" width="4" height="13" rx="1.2" fill="currentColor"/><rect x="10.5" y="1.5" width="4" height="13" rx="1.2" fill="currentColor"/></svg>';
  slot.insertAdjacentHTML('afterend',`<div id="bgm" class="bgm"><button type="button" class="pick"><b class="music-meter" aria-hidden="true"><i></i><i></i><i></i><i></i></b><span><small>BGM · 미니룸</small><strong>탭해서 곡 고르기</strong></span></button><button type="button" class="skip" aria-label="다음 곡" hidden><svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d="M1 1l8 6-8 6zM10 1l7 6-7 6z" fill="currentColor"/></svg></button><button class="transport" aria-label="배경음악 재생">${PLAY}</button></div>
<dialog id="music" aria-labelledby="musicTitle"><div class="handle"></div><header><h2 id="musicTitle">♫ 내 BGM 플레이리스트</h2><small class="free count">0곡</small><button class="close" aria-label="BGM 닫기">×</button></header>
<p role="status"></p>
<div class="modes"><button type="button" role="switch" aria-checked="true" data-mode="repeat">반복 재생</button><button type="button" role="switch" aria-checked="false" data-mode="shuffle">랜덤 재생</button></div>
<div class="cats" role="group" aria-label="분류"></div><div class="tracks"></div><div class="queue"></div><div class="actions"><button type="button" class="queue-toggle" aria-expanded="false"></button><button class="apply" disabled>저장</button></div></dialog>`);
  slot.remove();
  const RESUME='miniroom.bgm.resume.v1';
  const CATEGORIES=['밝고 경쾌','잔잔·휴식','감성·쓸쓸','비트·그루브'];
  const music=document.querySelector('#music'),bar=document.querySelector('#bgm');
  const apply=music.querySelector('.apply'),transport=bar.querySelector('.transport'),skip=bar.querySelector('.skip');
  const hint=music.querySelector('p'),countLabel=music.querySelector('.count'),queueToggle=music.querySelector('.queue-toggle'),queueView=music.querySelector('.queue');
  const isHome=document.body.classList.contains('home-screen');
  const audio=new Audio();audio.preload='auto';
  let known=new Map(),libraryRequest=null;       // track id -> track, from /api/bgm/tracks
  let owner='',mine={playlist:[],repeat:true,shuffle:false},guestRoom=null;
  let session=null;                               // what is loaded: {sig,src,queue,pos,preview,loaded}
  let playing=false,blocked=false,wantPlay=false,userPaused=false,resumeOnShow=false,failedAll=false;
  let gen=0,failures=0,saving=false,readVersion=0,restartAfterClose=false;
  let chosen=[],modes={repeat:true,shuffle:false},category='',showQueue=false;

  const source=()=>guestRoom?guestRoom.bgm:mine;
  const signature=(who,src)=>who+'|'+src.playlist.join(',')+'|'+src.repeat+'|'+src.shuffle;
  const mmss=s=>Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
  function tracks(){
    libraryRequest??=fetch('/api/bgm/tracks').then(r=>r.ok?r.json():Promise.reject(Error())).then(data=>{
      known=new Map(data.tracks.map(t=>[t.id,t]));return known;
    }).catch(()=>{libraryRequest=null;return known});
    return libraryRequest;
  }
  function order(ids,shuffle,avoid){
    const list=[...ids];
    if(shuffle&&list.length>1){
      for(let i=list.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[list[i],list[j]]=[list[j],list[i]]}
      // Do not open a new round with the track that just ended.
      if(avoid&&list[0]===avoid)[list[0],list[1]]=[list[1],list[0]];
    }
    return list;
  }
  const changed=()=>chosen.join()!==mine.playlist.join()||modes.repeat!==mine.repeat||modes.shuffle!==mine.shuffle;

  function render(){
    const src=source(),now=session&&!session.preview?known.get(session.queue[session.pos]):null;
    const first=known.get(src.playlist[0]),shown=now||first;
    const length=session&&!session.preview?session.queue.length:src.playlist.length;
    const position=session&&!session.preview&&length>1?' · '+(session.pos+1)+'/'+length:'';
    bar.querySelector('small').textContent=(guestRoom?guestRoom.nickname+'의 BGM':'BGM · 미니룸')+position+(blocked?' · 탭하면 재생':'');
    bar.querySelector('strong').textContent=failedAll?'음원을 불러오지 못했어요':shown?.title||(src.playlist.length?src.playlist.length+'곡 플레이리스트':guestRoom?'설정한 곡이 없어요':'탭해서 곡 고르기');
    const settingsTrack=document.querySelector('#settingsMusic b');
    if(settingsTrack)settingsTrack.textContent=mine.playlist.length?(first?.title||'')+(mine.playlist.length>1?' 외 '+(mine.playlist.length-1)+'곡':''):'배경음악 선택';
    transport.disabled=bar.querySelector('.pick').disabled=!!guestRoom&&!src.playlist.length;
    skip.hidden=length<2;
    transport.setAttribute('aria-label',playing?'배경음악 정지':'배경음악 재생');
    transport.setAttribute('aria-pressed',String(playing));
    transport.innerHTML=playing?PAUSE:PLAY;
    countLabel.textContent=chosen.length+'곡';
    music.classList.toggle('viewing-queue',showQueue);
    queueToggle.setAttribute('aria-expanded',String(showQueue));
    queueToggle.textContent=showQueue?'곡 고르기':'플레이리스트 '+chosen.length+'곡';
    if(showQueue)renderQueue();
    for(const button of music.querySelectorAll('.modes button'))button.setAttribute('aria-checked',String(modes[button.dataset.mode]));
    for(const chip of music.querySelectorAll('.cats button'))chip.setAttribute('aria-pressed',String((chip.dataset.category||'')===category));
    for(const row of music.querySelectorAll('.track-row')){
      const index=chosen.indexOf(row.dataset.id),em=row.querySelector('em'),test=session?.preview&&session.queue[0]===row.dataset.id&&playing;
      row.hidden=!!category&&row.dataset.category!==category;
      row.querySelector('.track').setAttribute('aria-pressed',String(index>=0));
      em.textContent=index>=0?String(index+1):'';em.classList.toggle('chosen',index>=0);
      const preview=row.querySelector('.preview');preview.textContent=test?'■':'▶';
      preview.setAttribute('aria-label',(test?'미리 듣기 정지 · ':'미리 듣기 · ')+known.get(row.dataset.id).title);
    }
    apply.disabled=!owner||!changed()||saving;
  }
  function halt(){
    gen++;audio.pause();audio.removeAttribute('src');audio.load();
    session=null;playing=blocked=wantPlay=failedAll=false;
  }
  // Read once: the position saved when the previous page closed is only good for the page that follows it.
  function readResume(){
    try{const saved=JSON.parse(sessionStorage.getItem(RESUME));sessionStorage.removeItem(RESUME);return saved}
    catch{return null}
  }
  function saveResume(){
    try{
      if(session&&!session.preview&&session.loaded&&(playing||resumeOnShow))
        sessionStorage.setItem(RESUME,JSON.stringify({sig:session.sig,queue:session.queue,pos:session.pos,time:audio.currentTime,ts:Date.now()}));
      else sessionStorage.removeItem(RESUME);
    }catch{}
  }
  let armed=false;
  // Browsers refuse sound before the page has seen a tap. Wait for the first one anywhere on the page.
  function armGesture(){
    if(armed)return;armed=true;
    const go=event=>{
      if(event.target.closest?.('#bgm,#music'))return;   // the bar's own buttons handle their tap
      armed=false;for(const type of ['pointerup','keydown'])removeEventListener(type,go,true);
      if(blocked&&wantPlay&&!userPaused)void attempt();
    };
    for(const type of ['pointerup','keydown'])addEventListener(type,go,true);
  }
  async function attempt(){
    const token=gen;
    try{await audio.play();if(token!==gen)return;playing=true;blocked=false;failedAll=false;failures=0}
    catch(error){
      if(token!==gen)return;
      playing=false;
      if(error.name==='NotAllowedError'){blocked=true;armGesture()}
    }
    render();
  }
  function load(time=0){
    const track=known.get(session.queue[session.pos]);
    session.loaded=true;
    audio.src='/bgm/'+encodeURIComponent(track.file);
    if(time)audio.addEventListener('loadedmetadata',()=>{audio.currentTime=Math.min(time,Math.max(0,(audio.duration||time)-1))},{once:true});
    wantPlay=true;return attempt();
  }
  async function start(src,{resume=true}={}){
    const token=++gen;
    await tracks();if(token!==gen)return;
    const ids=src.playlist.filter(id=>known.has(id));
    halt();
    if(!ids.length){render();return}
    const sig=signature(guestRoom?guestRoom.owner:owner,src),saved=resume?readResume():null;
    let queue=order(ids,src.shuffle),pos=0,time=0;
    if(saved&&saved.sig===sig&&Date.now()-saved.ts<120000&&saved.queue.length===ids.length&&saved.queue.every(id=>known.has(id))){
      queue=saved.queue;pos=Math.min(saved.pos,queue.length-1);time=saved.time||0;
    }
    session={sig,src,queue,pos,preview:false,loaded:false};failures=0;userPaused=false;
    await load(time);
  }
  function step(auto){
    const s=session;if(!s||s.preview)return;
    if(s.pos+1<s.queue.length){s.pos++;void load();return}
    if(auto&&!s.src.repeat&&!s.src.shuffle){playing=wantPlay=false;s.pos=0;s.loaded=false;audio.removeAttribute('src');render();return}
    // End of the round: a repeating playlist starts over, reshuffled when random play is on.
    if(s.src.shuffle)s.queue=order(s.queue,true,s.queue[s.queue.length-1]);
    s.pos=0;void load();
  }
  audio.onended=()=>{
    if(session?.preview){halt();render();return}
    step(true);
  };
  audio.onerror=()=>{
    if(!audio.getAttribute('src')||!session)return;
    if(session.preview||++failures>=session.queue.length){
      // Every file of this playlist is missing (for example a PC that never received data/bgm/).
      halt();failedAll=true;render();return;
    }
    step(true);
  };
  async function preview(id){
    if(session?.preview&&session.queue[0]===id&&playing){halt();render();return}
    await tracks();halt();
    session={sig:'preview',src:{playlist:[id],repeat:false,shuffle:false},queue:[id],pos:0,preview:true,loaded:false};
    await load();
  }
  function pause(){userPaused=true;wantPlay=false;audio.pause();playing=false;blocked=false;render()}
  function toggle(){
    if(playing)return pause();
    userPaused=false;
    if(session&&session.loaded&&!session.preview){wantPlay=true;return void attempt()}
    if(!source().playlist.length){if(!guestRoom)bar.querySelector('.pick').click();return}
    void start(source(),{resume:false});
  }
  transport.onclick=toggle;
  skip.onclick=()=>{
    if(!session||session.preview){void start(source(),{resume:false});return}
    userPaused=false;step(false);
  };

  // ---- choosing the playlist ----
  function buildRows(){
    if(music.querySelector('.track-row')||!known.size)return;
    const present=[...new Set([...known.values()].map(t=>t.category))];
    const names=[...CATEGORIES.filter(c=>present.includes(c)),...present.filter(c=>!CATEGORIES.includes(c))];
    for(const name of ['',...names]){
      const chip=document.createElement('button');chip.type='button';chip.textContent=name||'전체';chip.dataset.category=name;
      chip.onclick=()=>{category=name;render()};music.querySelector('.cats').append(chip);
    }
    for(const t of known.values()){
      const row=document.createElement('div');row.className='track-row';row.dataset.id=t.id;row.dataset.category=t.category;
      const pick=document.createElement('button');pick.type='button';pick.className='track';
      pick.innerHTML='<span aria-hidden="true">♪</span><div><strong></strong><small></small></div><em></em>';
      pick.querySelector('strong').textContent=t.title;
      pick.querySelector('small').textContent=t.artist+' · '+mmss(t.durationSec);
      pick.onclick=()=>{
        const index=chosen.indexOf(t.id);
        if(index>=0)chosen.splice(index,1);
        else chosen.push(t.id);
        hint.textContent='';render();
      };
      const play=document.createElement('button');play.type='button';play.className='preview';play.onclick=()=>void preview(t.id);
      row.append(pick,play);music.querySelector('.tracks').append(row);
    }
  }
  // Repeat and random play are alternatives: turning one on turns the other off, and both off plays the list once.
for(const button of music.querySelectorAll('.modes button'))button.onclick=()=>{
    const mode=button.dataset.mode,other=mode==='repeat'?'shuffle':'repeat';
    modes[mode]=!modes[mode];if(modes[mode])modes[other]=false;render();
  };

  // The playlist view: every chosen track at once, in play order. Drag a row by its grip to reorder it (the arrow
  // keys do the same on a focused grip); the cross removes a track.
  let focusAfter='';
  const moveTrack=(from,to)=>{chosen.splice(to,0,chosen.splice(from,1)[0])};
  function dragTrack(event,from){
    if(event.button>0)return;
    event.preventDefault();
    const grip=event.currentTarget,items=[...queueView.querySelectorAll('.queue-row')],row=items[from];
    // Positions are measured inside the scrolling list, so scrolling while dragging needs no extra bookkeeping.
    const tops=items.map(r=>r.offsetTop),heights=items.map(r=>r.offsetHeight);
    const gap=items.length>1?tops[1]-tops[0]-heights[0]:0;
    const startY=event.clientY,startScroll=queueView.scrollTop,abort=new AbortController();
    let pointer=startY,target=from,frame=0;
    grip.setPointerCapture(event.pointerId);row.classList.add('dragging');
    const place=()=>{
      const dy=pointer-startY+queueView.scrollTop-startScroll,center=tops[from]+heights[from]/2+dy;
      // The new position is the number of other rows whose middle is above the dragged row's middle.
      target=items.reduce((n,_,i)=>i!==from&&tops[i]+heights[i]/2<center?n+1:n,0);
      row.style.transform='translateY('+dy+'px)';
      const shift=heights[from]+gap;
      items.forEach((r,i)=>{
        if(i===from)return;
        r.style.transform=from<target&&i>from&&i<=target?'translateY('+(-shift)+'px)':from>target&&i<from&&i>=target?'translateY('+shift+'px)':'';
      });
    };
    // Near the top or bottom edge of the list, keep it scrolling so a long playlist can be reordered end to end.
    const autoscroll=()=>{
      const box=queueView.getBoundingClientRect(),speed=pointer<box.top+48?-10:pointer>box.bottom-48?10:0;
      if(speed){queueView.scrollTop+=speed;place()}
      frame=requestAnimationFrame(autoscroll);
    };
    frame=requestAnimationFrame(autoscroll);
    const finish=drop=>{
      abort.abort();cancelAnimationFrame(frame);
      if(drop&&target!==from)moveTrack(from,target);
      focusAfter=chosen[drop?target:from];render();
    };
    grip.addEventListener('pointermove',e=>{pointer=e.clientY;place()},{signal:abort.signal});
    grip.addEventListener('pointerup',()=>finish(true),{signal:abort.signal});
    grip.addEventListener('pointercancel',()=>finish(false),{signal:abort.signal});
  }
  function renderQueue(){
    const rows=chosen.map((id,index)=>{
      const t=known.get(id),row=document.createElement('div');row.className='queue-row';row.dataset.id=id;
      row.innerHTML='<button type="button" class="grip"><svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true"><g fill="currentColor"><circle cx="4" cy="3" r="1.6"/><circle cx="10" cy="3" r="1.6"/><circle cx="4" cy="9" r="1.6"/><circle cx="10" cy="9" r="1.6"/><circle cx="4" cy="15" r="1.6"/><circle cx="10" cy="15" r="1.6"/></g></svg></button><b></b><div><strong></strong><small></small></div><button type="button" class="remove">✕</button>';
      row.querySelector('b').textContent=String(index+1);
      row.querySelector('strong').textContent=t.title;
      row.querySelector('small').textContent=t.artist+' · '+mmss(t.durationSec);
      const grip=row.querySelector('.grip'),remove=row.querySelector('.remove');
      grip.setAttribute('aria-label','순서 바꾸기 · '+t.title);
      grip.onpointerdown=event=>dragTrack(event,index);
      grip.onkeydown=event=>{
        const by=event.key==='ArrowUp'?-1:event.key==='ArrowDown'?1:0;
        if(!by)return;
        event.preventDefault();
        if(index+by<0||index+by>=chosen.length)return;
        moveTrack(index,index+by);focusAfter=id;render();
      };
      remove.setAttribute('aria-label','빼기 · '+t.title);
      remove.onclick=()=>{chosen.splice(index,1);render()};
      return row;
    });
    if(!rows.length){const empty=document.createElement('p');empty.className='queue-empty';empty.textContent='아직 담은 곡이 없어요. 곡 고르기에서 담아 보세요.';rows.push(empty)}
    queueView.replaceChildren(...rows);
    if(focusAfter){queueView.querySelector('[data-id="'+focusAfter+'"] .grip')?.focus();focusAfter=''}
  }
  queueToggle.onclick=()=>{showQueue=!showQueue;render()};
  async function load_prefs(){
    if(!isHome&&!document.querySelector('#account-data'))return;
    const seq=++readVersion;
    try{
      const response=await fetch('/api/members/music',{cache:'no-store'});if(!response.ok)throw Error();
      const prefs=await response.json();if(seq!==readVersion)return;
      owner=prefs.owner;mine=prefs.bgm;await tracks();render();
    }catch{if(seq===readVersion){owner='';hint.textContent='회원 음악 설정을 불러오지 못했어요.';render()}}
  }
  // The sheet slides up over whatever screen is open. A history entry without a hash change lets
  // the back button close it without moving the page underneath; #bgm still opens it directly.
  const sheetWanted=()=>location.hash==='#bgm'||!!history.state?.music;
  async function syncSheet(){
    if(sheetWanted()&&!music.open){
      restartAfterClose=playing||blocked;halt();
      chosen=[...mine.playlist];modes={repeat:mine.repeat,shuffle:mine.shuffle};category='';showQueue=false;hint.textContent='';
      music.showModal();await tracks();buildRows();render();void load_prefs();
    }else if(!sheetWanted()&&music.open){
      halt();music.close();render();
      if(restartAfterClose){restartAfterClose=false;void start(source(),{resume:false})}
    }
  }
  function closeMusic(){
    if(history.state?.music)history.back();
    else{const url=new URL(location.href);url.hash='';history.replaceState(null,'',url);void syncSheet()}
  }
  bar.querySelector('.pick').onclick=()=>{
    if(guestRoom){toggle();return}
    if(!music.open){history.pushState({...(history.state||{}),music:true},'');void syncSheet()}
  };
  apply.onclick=async()=>{
    if(apply.disabled)return;
    saving=true;render();
    try{
      const response=await fetch('/api/members/music',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},
        body:JSON.stringify({owner,playlist:chosen,repeat:modes.repeat,shuffle:modes.shuffle})});
      const result=await response.json();if(!response.ok)throw Error(result.error);
      readVersion++;mine=result.bgm;restartAfterClose=true;if(music.open)closeMusic();
    }catch(error){hint.textContent=error.message}
    finally{saving=false;render()}
  };
  music.oncancel=e=>{e.preventDefault();closeMusic()};
  music.querySelector('.close').onclick=closeMusic;
  music.onclick=e=>{if(e.target===music){const r=music.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeMusic()}};

  // A visited room plays its owner's playlist by itself. Moving between that room's tabs keeps it playing.
  addEventListener('miniroom-visit-music',event=>{
    const room=event.detail||null;
    if(!room){guestRoom=null;halt();render();return}
    const sig=signature(room.owner,room.bgm),same=session&&session.sig===sig&&(playing||blocked);
    guestRoom=room;
    if(same){render();return}
    userPaused=false;halt();render();
    if(room.bgm.playlist.length)void start(room.bgm);
  });
  addEventListener('popstate',()=>void syncSheet());
  addEventListener('pagehide',()=>{saveResume();audio.pause()});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){if(playing){resumeOnShow=true;audio.pause();playing=false;render()}}
    else if(resumeOnShow){resumeOnShow=false;if(!userPaused&&session)void attempt()}
  });
  addEventListener('pageshow',e=>{if(e.persisted)void load_prefs().then(()=>{if(isHome&&mine.playlist.length&&!guestRoom)void start(mine)})});
  const snapshot=document.getElementById('account-data');
  if(snapshot){
    const account=JSON.parse(snapshot.textContent);owner=account.user.id;mine=account.bgm||mine;
    void tracks().then(render);
  }else if(isHome)void load_prefs().then(()=>{if(mine.playlist.length&&!guestRoom)void start(mine)});
  render();void syncSheet();
})();
