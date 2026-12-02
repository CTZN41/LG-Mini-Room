(()=>{
  const slot=document.querySelector('[data-bgm-slot]');if(!slot)return;
  slot.insertAdjacentHTML('afterend',`<div id="bgm" class="bgm"><button type="button" class="pick"><b class="music-meter" aria-hidden="true"><i></i><i></i><i></i><i></i></b><span><small>BGM · 미니룸</small><strong>탭해서 곡 고르기</strong></span></button><button class="transport" aria-label="배경음악 재생"><svg width="40" height="16" aria-hidden="true"><use href="/home-icons.svg#transport"></use></svg></button></div>
<dialog id="music" aria-labelledby="musicTitle"><div class="handle"></div><header><h2 id="musicTitle">♫ 미니홈피 BGM</h2><small class="free">FREE DB</small><button class="close" aria-label="BGM 닫기">×</button></header>
<p role="status">무료 음원 DB에 있는 곡 중에서 골라요 · 방문자에게도 들려요</p><div class="tracks"></div><button class="apply" disabled>이 곡으로 설정</button></dialog>`);
  slot.remove();
  const music=document.querySelector('#music'),bar=document.querySelector('#bgm');
  const apply=music.querySelector('.apply'),transport=bar.querySelector('.transport'),hint=music.querySelector('p');
  const {tracks,rate,renderSamples}=MiniMusicLoops;
  let guestRoom=null,owner,saved='',chosen='',playing='',source,audio,generation=0,saving=false,readVersion=0;
  const buffers=new Map();
  function render(){
    const track=tracks.find(t=>t.id===(guestRoom?guestRoom.bgm:saved));
    bar.querySelector('small').textContent=guestRoom?guestRoom.nickname+'의 BGM':'BGM · 미니룸';
    bar.querySelector('strong').textContent=track?.name||(guestRoom?'설정한 곡이 없어요':'탭해서 곡 고르기');
    const settingsTrack=document.querySelector('#settingsMusic b');
    if(settingsTrack)settingsTrack.textContent=track?.name||'배경음악 선택';
    transport.disabled=bar.querySelector('.pick').disabled=!!guestRoom&&!track;
    transport.setAttribute('aria-label',playing?'배경음악 정지':'배경음악 재생');
    transport.setAttribute('aria-pressed',String(!!playing));
    transport.querySelector('svg').style.display=playing?'none':'';
    transport.classList.toggle('running',!!playing);
    for(const row of music.querySelectorAll('.track')){
      row.setAttribute('aria-pressed',String(row.dataset.id===chosen));
      const t=tracks.find(t=>t.id===row.dataset.id),em=row.querySelector('em');
      em.textContent=row.dataset.id===playing?'정지':row.dataset.id===saved?'선택됨':'듣기';
      em.classList.toggle('chosen',row.dataset.id===saved&&row.dataset.id!==playing);
      row.querySelector('small').textContent=t.style+(row.dataset.id===playing?' · 지금 재생 중':' · 반복 재생');
    }
    apply.disabled=!owner||!chosen||saving;
  }
  function stop(){
    generation++;if(source){source.stop();source.disconnect();source=null}
    playing='';render();
  }
  function buffer(track){
    if(buffers.has(track.id))return buffers.get(track.id);
    const samples=renderSamples(track);
    const result=audio.createBuffer(1,samples.length,rate);
    result.copyToChannel(samples,0);
    buffers.set(track.id,result);return result;
  }
  async function play(track){
    const toggle=playing===track.id;stop();if(toggle)return;
    const seq=generation;
    try{
      audio??=new AudioContext();await audio.resume();if(seq!==generation)return;
      source=audio.createBufferSource();source.buffer=buffer(track);
      source.loop=true;source.connect(audio.destination);source.start();playing=track.id;render();
    }catch{hint.textContent='소리를 재생하지 못했어요. 다시 눌러 주세요.'}
  }
  for(const t of tracks){
    const row=document.createElement('button');row.className='track';row.dataset.id=t.id;
    row.innerHTML='<span aria-hidden="true"></span><div><strong></strong><small></small></div><em></em>';
    row.querySelector('span').textContent=t.icon;row.querySelector('strong').textContent=t.name;
    row.querySelector('small').textContent=t.style+' · 반복 재생';
    row.onclick=()=>{chosen=t.id;render();void play(t)};
    music.querySelector('.tracks').append(row);
  }
  async function load(){
    if(!document.body.classList.contains('home-screen')&&!document.querySelector('#account-data'))return;
    const seq=++readVersion;
    try{
      const response=await fetch('/api/members/music',{cache:'no-store'});if(!response.ok)throw Error();
      const prefs=await response.json();if(seq!==readVersion)return;
      owner=prefs.owner;saved=prefs.bgm;if(!music.open||!chosen)chosen=saved;render();
    }catch{if(seq===readVersion){owner=null;hint.textContent='회원 음악 설정을 불러오지 못했어요.';render()}}
  }
  // The sheet slides up over whatever screen is open. A history entry without a hash change lets
  // the back button close it without moving the page underneath; #bgm still opens it directly.
  const sheetWanted=()=>location.hash==='#bgm'||!!history.state?.music;
  function syncSheet(){
    if(sheetWanted()&&!music.open){stop();chosen=saved;music.showModal();render();void load()}
    else if(!sheetWanted()&&music.open){stop();music.close()}
  }
  function closeMusic(){
    if(history.state?.music)history.back();
    else{const url=new URL(location.href);url.hash='';history.replaceState(null,'',url);syncSheet()}
  }
  bar.querySelector('.pick').onclick=()=>{
    if(guestRoom){const t=tracks.find(t=>t.id===guestRoom.bgm);if(t)void play(t);return}
    if(!music.open){history.pushState({...(history.state||{}),music:true},'');syncSheet()}
  };
  transport.onclick=()=>{const t=tracks.find(t=>t.id===(guestRoom?guestRoom.bgm:saved));if(t)void play(t);else bar.querySelector('.pick').click()};
  apply.onclick=async()=>{
    if(apply.disabled)return;
    const id=chosen;saving=true;render();
    try{
      const response=await fetch('/api/members/music',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},body:JSON.stringify({owner,bgm:id})});
      const result=await response.json();if(!response.ok)throw Error(result.error);
      readVersion++;saved=result.bgm;if(music.open)closeMusic();
    }catch(error){hint.textContent=error.message}
    finally{saving=false;render()}
  };
  music.oncancel=e=>{e.preventDefault();closeMusic()};
  music.querySelector('.close').onclick=closeMusic;
  music.onclick=e=>{if(e.target===music){const r=music.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeMusic()}};
  addEventListener('miniroom-visit-music',event=>{stop();guestRoom=event.detail;render()});
  addEventListener('popstate',syncSheet);addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
  addEventListener('pageshow',e=>{if(e.persisted)void load()});
  const snapshot=document.getElementById('account-data');
  if(snapshot){
    const account=JSON.parse(snapshot.textContent);owner=account.user.id;saved=account.bgm||'';
  }else if(document.body.classList.contains('home-screen'))void load();
  render();syncSheet();
})();
