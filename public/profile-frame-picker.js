'use strict';
async function openProfileFrames(onApply){
  let dialog=document.getElementById('frameDialog');
  if(!dialog){
    document.body.insertAdjacentHTML('beforeend',`<dialog id="frameDialog" aria-labelledby="frameTitle">
<header><h2 id="frameTitle">프로필 꾸미기 · 테두리</h2><button type="button" id="closeFrames" aria-label="닫기" class="icon-cross">×</button></header>
<div class="frame-summary"><span id="framePreview"></span><div><small id="frameAccountLevel"></small><strong id="frameName"></strong></div></div>
<nav class="portrait-sections" aria-label="꾸미기 항목"><button type="button" data-pane="frameChoices">테두리</button><button type="button" data-pane="avatarChoices">아바타</button></nav>
<nav id="avatarGroups" class="portrait-sections" aria-label="아바타 분류" hidden><button type="button" data-group="people" aria-controls="avatarChoices">사람</button><button type="button" data-group="characters" aria-controls="characterChoices">캐릭터</button></nav>
<div id="avatarChoices" class="portrait-options" aria-label="프로필 아바타 선택" hidden></div>
<div id="characterChoices" class="portrait-options" aria-label="방 캐릭터 선택" hidden></div>
<div id="frameChoices" aria-label="테두리 선택"></div><p id="frameError" role="alert"></p>
<button type="button" id="applyFrame" class="primary">적용</button></dialog>`);
    dialog=document.getElementById('frameDialog');
  }
  if(dialog.open)return;
  const byId=id=>dialog.querySelector('#'+id);
  const apply=byId('applyFrame'),grid=byId('frameChoices'),error=byId('frameError');
  const request=async(path,body)=>{
    const options=body?{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},body:JSON.stringify(body)}:{cache:'no-store'};
    const response=await fetch('/api/members/'+path,options),result=await response.json();
    if(!response.ok)throw Error(result.error||'테두리를 불러올 수 없어요.');
    return result;
  };
  const session=Symbol();dialog.pickerSession=session;
  const characterGrid=byId('characterChoices'),avatarGrid=byId('avatarChoices');
  let activePane,activeGroup,refreshName=()=>{};
  function showGroup(){
    const browsing=activePane==='avatarChoices';
    byId('avatarGroups').hidden=!browsing;
    avatarGrid.hidden=!browsing||activeGroup!=='people';
    characterGrid.hidden=!browsing||activeGroup!=='characters';
    for(const button of byId('avatarGroups').children)button.setAttribute('aria-pressed',String(activeGroup===button.dataset.group));
  }
  for(const button of byId('avatarGroups').children)button.onclick=()=>{activeGroup=button.dataset.group;showGroup()};
  function pane(active){
    activePane=active;grid.hidden=active!=='frameChoices';showGroup();
    for(const button of dialog.querySelectorAll('[data-pane]')){
      const chosen=button.dataset.pane===active;
      button.setAttribute('aria-pressed',String(chosen));
      if(chosen)byId('frameTitle').textContent='프로필 꾸미기 · '+button.textContent;
      button.onclick=()=>pane(button.dataset.pane);
    }
    refreshName();
  }
  pane('frameChoices');characterGrid.replaceChildren();avatarGrid.replaceChildren();
  apply.disabled=true;grid.replaceChildren();error.textContent='';
  byId('framePreview').hidden=true;byId('frameAccountLevel').textContent='';byId('frameName').textContent='테두리 불러오는 중…';
  byId('closeFrames').onclick=()=>dialog.close();
  dialog.showModal();
  try{
    const [{user},data]=await Promise.all([request('me'),request('profile-frames')]);
    if(!dialog.open||dialog.pickerSession!==session)return;
    let selected=data.equipped,character=user.character,avatar=user.avatar;
    const avatarLabels=new Map(data.people.map(({id,name})=>[id,name]));
    activeGroup??=avatar==='cat'?'characters':'people';
    showGroup();
    refreshName=()=>{
      const animal=data.characters.find(c=>c.id===character)?.name;
      byId('frameName').textContent=activePane==='avatarChoices'?(avatar==='cat'?animal:avatarLabels.get(avatar)):data.frames.find(f=>f.level===selected)?.name;
    };
    function option(grid,id,label,src,choose){
      const button=document.createElement('button'),img=new Image();
      button.type='button';button.value=id;img.alt='';img.src=src;
      button.append(img,document.createTextNode(label));button.onclick=choose;grid.append(button);
    }
    function refresh(){
      refreshName();
      MiniPortrait.draw(byId('framePreview'),{...user,frameLevel:selected,character,avatar});
      for(const button of characterGrid.children)button.setAttribute('aria-pressed',String(avatar==='cat'&&button.value===character));
      for(const button of avatarGrid.children)button.setAttribute('aria-pressed',String(button.value===avatar));
    }
    MiniPortrait.animalOptions(characterGrid,data.characters,id=>{avatar='cat';character=id;refresh()});
    for(const [id,label] of avatarLabels){
      option(avatarGrid,id,label,MiniPortrait.image(id,character),()=>{avatar=id;refresh()});
    }
    const preview=frame=>{
      selected=frame.level;
      byId('framePreview').hidden=false;
      refresh();
      for(const option of grid.children)option.setAttribute('aria-pressed',String(Number(option.value)===selected));
    };
    byId('frameAccountLevel').textContent='내 레벨 · Lv.'+data.level;
    for(const frame of data.frames){
      const option=document.createElement('button');
      option.type='button';option.value=frame.level;option.disabled=data.level<frame.level;
      const img=new Image();img.src='/profile-frames/'+frame.level+'.png';img.alt='';
      const name=document.createElement('b');name.textContent=frame.name;
      const level=document.createElement('small');level.textContent='Lv.'+frame.level+(option.disabled?'에 열려요':'');
      option.append(img,name,level);option.onclick=()=>preview(frame);grid.append(option);
    }
    preview(data.frames.find(f=>f.level===data.equipped));
    apply.disabled=false;
    apply.onclick=async()=>{
      apply.disabled=true;
      try{
        const result=await request('profile-frame',{owner:user.id,level:selected,...(avatar===user.avatar?{}:{avatar}),...(avatar==='cat'&&character!==user.character?{character}:{})});
        onApply(result.user,result.user.sceneCharacter!==user.sceneCharacter);
        if(dialog.pickerSession===session)dialog.close();
      }catch(e){error.textContent=e.message}
      finally{if(dialog.pickerSession===session)apply.disabled=false}
    };
  }catch(e){
    if(dialog.pickerSession===session){byId('frameName').textContent='';error.textContent=e.message}
  }
}
