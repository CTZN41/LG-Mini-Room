// A completion is issued once by the server. Carry it through a same-tab navigation only.
const QuestToast=(()=>{
  let questTimer;
  function show(quest){
    if(!quest)return;
    let card=document.getElementById('questToast');
    if(!card){
      card=document.createElement('div');card.id='questToast';card.className='mini-notice';card.setAttribute('role','status');
      card.innerHTML='<b>🎉 미션 성공!</b><span></span><small></small><a href="/members#quests">보상 받기</a><button type="button" aria-label="닫기">×</button>';
      const hide=()=>{card.hidden=true};
      card.querySelector('button').onclick=hide;
      card.querySelector('a').onclick=hide;
      window.addEventListener('pagehide',hide);
      document.body.append(card);
    }
    card.querySelector('span').textContent=quest.name+' · +'+quest.points+'P'+(quest.xp?' · +'+quest.xp+' EXP':'');
    card.querySelector('small').textContent=quest.done>=quest.total?'오늘 퀘스트를 모두 끝냈어요! 보너스도 받을 수 있어요.':'오늘 퀘스트 '+quest.done+'/'+quest.total+' 완료';
    card.hidden=false;card.classList.remove('pop');void card.offsetWidth;card.classList.add('pop');
    clearTimeout(questTimer);questTimer=setTimeout(()=>{card.hidden=true},5000);
  }

  const key='miniroom.quest.arrival';
  function go(url,owner,quest){
    if(quest){
      try{sessionStorage.setItem(key,JSON.stringify({url,owner,quest,time:Date.now()}))}catch{}
    }
    location.assign(url);
  }
  function arrive(owner,url){
    try{
      const receipt=JSON.parse(sessionStorage.getItem(key));
      if(!receipt)return;
      sessionStorage.removeItem(key);
      if(receipt.owner===owner&&receipt.url===url&&Date.now()-receipt.time<120000)show(receipt.quest);
    }catch{}
  }
  return {show,go,arrive};
})();
