// Signed-in pages only. A request is still authenticated by its HttpOnly cookie on the server.
(()=>{
  const stamp=document.currentScript.dataset.page,send=window.fetch.bind(window);
  // A stale tab must not write with a newer login's shared browser cookie.
  window.fetch=(resource,options)=>{
    const req=resource instanceof Request?resource:null;
    const url=new URL(req?.url??resource,location.href);
    const method=(options?.method??req?.method??'GET').toUpperCase();
    if(url.origin===location.origin&&url.pathname.startsWith('/api/')&&
       (method==='POST'||url.pathname.startsWith('/api/miniature/'))){
      const headers=new Headers(options?.headers??req?.headers);
      headers.set('X-Miniroom-Page',stamp);
      options={...options,headers};
    }
    return send(resource,options);
  };
  // The parent handles the home preview iframe.
  if(window.top!==window.self&&new URLSearchParams(location.search).has('homePreview'))return;
  let pending=false,leaving=false;
  async function check(){
    if(document.hidden||pending||leaving)return;
    pending=true;
    try{
      const response=await send('/api/members/session',{cache:'no-store',signal:AbortSignal.timeout(3500)});
      if(!response.ok&&response.status!==401)return;
      const state=await response.json();
      if(response.ok&&state.stamp===stamp)return;
      leaving=true;
      if(response.ok)location.reload(); // Another tab signed in again.
      else location.replace(state.code==='session_replaced'?'/login?notice=replaced':'/login');
    }catch{
      // A network error does not revoke a login.
    }finally{pending=false}
  }
  addEventListener('pageshow',e=>{leaving=false;if(e.persisted)void check()});
  addEventListener('online',check);
  document.addEventListener('visibilitychange',check);
  setInterval(check,4000);
})();
