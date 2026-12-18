// Signed-in pages share a private snapshot and a per-account queue in this tab.
const roomStorage=globalThis.miniroomStorage=(()=>{
  const node=document.getElementById('account-data');
  if(!node||document.documentElement.classList.contains('camera-return'))return localStorage;
  const {user,entries}=JSON.parse(node.textContent);
  const stamp=document.querySelector('script[src="/session-guard.js"]')?.dataset.page;
  const draftKey='miniroom.account.draft.'+user.id+'.'+stamp;
  const draft=JSON.parse(sessionStorage.getItem(draftKey)||'{}');
  // The home card uses the current editor's renderer; keep preview migrations in memory.
  // A friend's room opened through ?visit= is only looked at, so it also works on a copy.
  if (new URLSearchParams(location.search).get('homePreview')==='1' || new URLSearchParams(location.search).has('visit')) {
    const copy=new Map(Object.entries(entries));
    for(const [key,change] of Object.entries(draft))copy.set(key,change.value);
    return {getItem:key=>copy.get(key)??null,setItem:(key,value)=>copy.set(key,String(value)),removeItem:key=>copy.delete(key),whenSynced:async()=>{}};
  }
  const status=document.getElementById('accountSaveStatus');
  let conflictKey=null;
  function showError(message=''){
    status.hidden=!message;
    status.textContent=message;
  }
  const persist=()=>sessionStorage.setItem(draftKey,JSON.stringify(draft));
  let pending=null;
  function notifyCollection(key,before,value){
    let addedModel=false;
    if(key==='lg-miniroom.state'||key==='lg-miniroom.state.thinq'){
      const previous=new Set(JSON.parse(before)?.collection||[]);
      addedModel=(JSON.parse(value)?.collection||[]).some(k=>!previous.has(k));
    }
    window.dispatchEvent(new CustomEvent('miniroom-collection-saved',{detail:{addedModel}}));
  }
  async function drain(){
    try{
      while(Object.keys(draft).length){
        const key=Object.keys(draft)[0],{before,value}=draft[key];
        conflictKey=null;
        if((entries[key]??null)!==value){
          const res=await fetch('/api/members/save',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},
            body:JSON.stringify({owner:user.id,key,before,value})});
          if(!res.ok){
            const failure=await res.json();
            if(res.status===409&&failure.code==='save_conflict')conflictKey=key;
            throw Error(failure.error);
          }
          const saved=await res.json();
          entries[key]=value;
          if(saved.firstPlacement){
            window.dispatchEvent(new Event('miniroom-wallet-changed'));
            window.dispatchEvent(new Event('miniroom-first-placement'));
          }
          if(saved.collectionState&&JSON.stringify(JSON.parse(before)?.collection)!==JSON.stringify(JSON.parse(value)?.collection))
            notifyCollection(key,before,value);
        }
        if(draft[key].value===value)delete draft[key];
        else draft[key].before=value;
        persist();
      }
      conflictKey=null;
      showError();
    }catch(error){
      if(conflictKey)showError('이 변경을 저장하지 못했어요 · 최신 저장본 보기');
      else showError((error instanceof TypeError?'서버에 연결할 수 없어요.':error.message)+' · 다시 시도');
      return error;
    }
  }
  function flush(){
    if(!pending)pending=Promise.resolve().then(drain).finally(()=>{pending=null});
    return pending;
  }
  function put(key,value){
    const current=Object.hasOwn(draft,key)?draft[key].value:entries[key]??null;
    if(current===value)return;
    const previous=draft[key];
    draft[key]={before:previous?previous.before:entries[key]??null,value};
    try{persist()}catch(error){
      if(previous)draft[key]=previous;
      else delete draft[key];
      throw error;
    }
    void flush();
  }
  window.addEventListener('online',flush);
  status.onclick=()=>{
    if(pending)return;
    if(!conflictKey){void flush();return}
    if(!window.confirm('충돌한 항목에서 이 탭의 미저장 변경을 버리고 최신 저장본을 열까요?'))return;
    delete draft[conflictKey];
    persist();
    location.reload();
  };
  void flush();
  return {
    getItem:key=>Object.hasOwn(draft,key)?draft[key].value:entries[key]??null,
    setItem:(key,value)=>put(key,String(value)),removeItem:key=>put(key,null),
    acceptSnapshot(key,before,value){
      if(Object.hasOwn(draft,key)||(entries[key]??null)!==before)throw Error('다른 변경을 저장 중이에요. 새로고침해 수량을 확인해 주세요.');
      entries[key]=value;
      if((key==='lg-miniroom.state'||key==='lg-miniroom.state.thinq')&&
        JSON.stringify(JSON.parse(before)?.collection)!==JSON.stringify(JSON.parse(value)?.collection))
        notifyCollection(key,before,value);
    },
    async whenSynced(){const error=await flush();if(error)throw error}
  };
})();
