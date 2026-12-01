(()=>{
  const slot=document.querySelector('[data-bgm-slot]');if(!slot)return;
  slot.insertAdjacentHTML('afterend',`<div id="bgm" class="bgm"><button type="button" class="pick"><b class="music-meter" aria-hidden="true"><i></i><i></i><i></i><i></i></b><span><small>BGM · 미니룸</small><strong>탭해서 곡 고르기</strong></span></button><button class="transport" aria-label="배경음악 재생"><svg width="40" height="16" aria-hidden="true"><use href="/home-icons.svg#transport"></use></svg></button></div>
<dialog id="music" aria-labelledby="musicTitle"><div class="handle"></div><header><h2 id="musicTitle">♫ 미니홈피 BGM</h2><button class="close" aria-label="BGM 닫기">×</button></header>
<p role="status">곡을 눌러 미리 들어 보세요.</p><div class="tracks"></div><button class="apply" disabled>이 곡으로 설정</button></dialog>`);
  slot.remove();
  const music=document.querySelector('#music'),bar=document.querySelector('#bgm');
  const apply=music.querySelector('.apply'),transport=bar.querySelector('.transport'),hint=music.querySelector('p');
  // Short original loops. Pitches are MIDI notes, and zero denotes a rest.
  const tracks=[
    {id:'retro',icon:'▷',name:'레트로 도트 01',style:'레트로',beat:.29,notes:[60,67,72,0,67,64,62,67,60,64,69,72,67,64,62,0]},
    {id:'cafe',icon:'☕',name:'도트 카페',style:'잔잔한',beat:.46,notes:[62,65,69,72,0,69,67,65,60,64,67,71,0,67,64,60]},
    {id:'rain',icon:'🌧',name:'비 오는 방',style:'로파이',beat:.52,notes:[69,0,67,64,62,0,65,62,67,64,60,0,62,65,64,0]},
    {id:'walk',icon:'🕹',name:'8bit 산책',style:'경쾌한',beat:.22,notes:[60,64,67,72,74,72,67,0,65,69,72,77,76,72,67,0]}
  ];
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
      row.querySelector('em').textContent=row.dataset.id===playing?'정지':row.dataset.id===saved?'내 BGM':'듣기';
    }
    apply.disabled=!owner||!chosen||saving;
  }
  function stop(){
    generation++;if(source){source.stop();source.disconnect();source=null}
    playing='';render();
  }
  function buffer(track){
    if(buffers.has(track.id))return buffers.get(track.id);
    const rate=22050,step=Math.round(rate*track.beat);
    const result=audio.createBuffer(1,step*track.notes.length,rate),samples=result.getChannelData(0);
    track.notes.forEach((note,index)=>{
      if(!note)return;
      const freq=440*2**((note-69)/12);
      for(let i=0;i<step;i++){
        const time=i/rate,phase=2*Math.PI*freq*time;
        const env=Math.min(1,time/.012)*Math.exp(-4*i/step)*Math.min(1,(step-i)/150);
        samples[index*step+i]=env*(.13*Math.sin(phase)+.035*Math.sin(phase*3));
      }
    });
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
  function syncSheet(){
    if(location.hash==='#bgm'&&!music.open){stop();chosen=saved;music.showModal();render();void load()}
    else if(location.hash!=='#bgm'&&music.open){stop();music.close()}
  }
  function closeMusic(){
    if(history.state?.music)history.back();
    else{const url=new URL(location.href);url.hash='';history.replaceState(null,'',url);syncSheet()}
  }
  bar.querySelector('.pick').onclick=()=>{
    if(guestRoom){const t=tracks.find(t=>t.id===guestRoom.bgm);if(t)void play(t);return}
    if(document.getElementById('settingsMusic')&&location.hash==='#profile'){
      history.pushState({music:true},'','#bgm');syncSheet();
    }else location.assign('/members#profile');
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
