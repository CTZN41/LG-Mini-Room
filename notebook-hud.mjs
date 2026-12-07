// Notebook pages have independent scripts, but their first paint uses the same account totals.
const clock=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});

export function phoneStatus(cssClass, timeAttr) {
  return `<div class="${cssClass} phone-status"><time ${timeAttr}>${clock.format(new Date())}</time><img width="62" height="12" src="/onboarding/signals.svg" alt=""></div>`;
}

export function notebookHud(file,summary,owner=''){
  const room=file==='dot-room.html';
  const timeAttr=room?'data-entry-clock':file==='members.html'?'id="wallClock"':'id="clock"';
  const progress=summary?(summary.level>=99?10:summary.xp%10):0;
  const progressText=summary?(summary.level>=99?'MAX':progress+'/10'):'—';
  const coinLabel=summary?'상점 열기 · 보유 '+summary.points+'코인':'상점 열기';
  const icon=name=>`<svg width="16" height="16" aria-hidden="true"><use href="/home-icons.svg#${name}"></use></svg>`;
  return `<header ${room?'id="roomHud"':'class="sky-top"'} aria-label="미니룸 현황"${owner?' data-owner="'+owner+'"':''}>
    ${phoneStatus(room?'room-status':'status',timeAttr)}
    <div class="${room?'room-wallet':'hud'}">
      <a id="${room?'roomLevel':'level'}" href="/members#balance">LV.${summary?.level??' —'}</a>
      <progress id="${room?'roomXp':'xp'}" max="10" value="${progress}" aria-label="다음 레벨까지의 경험치"></progress>
      <small id="${room?'roomXpText':'xpText'}">${progressText}</small>
      <a id="${room?'roomPoints':'coins'}" href="/shop?app=thinq" aria-label="${coinLabel}">${icon('coin')}<span id="${room?'roomPointsValue':'coinsValue'}">${summary?.points??'—'}</span></a>
      <a class="quest" href="/members#quests" aria-label="퀘스트와 보상">${icon('quest')}</a>
    </div></header>`;
}
