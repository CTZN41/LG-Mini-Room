'use strict';
async function openProfileFrames(onApply){
  let dialog=document.getElementById('frameDialog');
  if(!dialog){
    document.body.insertAdjacentHTML('beforeend',`<dialog id="frameDialog" aria-labelledby="frameTitle">
<header><h2 id="frameTitle">프로필 꾸미기 · 테두리</h2><button type="button" id="closeFrames" aria-label="닫기">×</button></header>
<div class="frame-summary"><span id="framePreview"></span><div><small id="frameAccountLevel"></small><strong id="frameName"></strong></div></div>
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
  apply.disabled=true;grid.replaceChildren();error.textContent='';
  byId('framePreview').hidden=true;byId('frameAccountLevel').textContent='';byId('frameName').textContent='테두리 불러오는 중…';
  byId('closeFrames').onclick=()=>dialog.close();
  dialog.showModal();
  try{
    const [{user},data]=await Promise.all([request('me'),request('profile-frames')]);
    if(!dialog.open||dialog.pickerSession!==session)return;
    let selected=data.equipped;
    const preview=frame=>{
      selected=frame.level;
      byId('framePreview').hidden=false;
      MiniPortrait.draw(byId('framePreview'),{...user,frameLevel:selected});
      byId('frameName').textContent=frame.name;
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
        const result=await request('profile-frame',{owner:user.id,level:selected});
        onApply({...user,frameLevel:result.equipped});
        if(dialog.pickerSession===session)dialog.close();
      }catch(e){error.textContent=e.message}
      finally{if(dialog.pickerSession===session)apply.disabled=false}
    };
  }catch(e){
    if(dialog.pickerSession===session){byId('frameName').textContent='';error.textContent=e.message}
  }
}
