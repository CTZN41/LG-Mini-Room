(() => {
  'use strict';
  async function resumeCamera(params){
    const message=document.querySelector('#cameraReturn p');
    try{
      const pending=JSON.parse(sessionStorage.getItem('miniroom.camera.return'));
      if(!pending?.owner||!pending.ticket||pending.ticket!==params.get('ticket'))throw Error();
      const destination=new URL(pending.path,location.origin);
      if(destination.origin!==location.origin||!['/editor','/dot-room.html'].includes(destination.pathname))throw Error();
      // A same-origin request receives the Strict cookie after returning from the scanner.
      const response=await fetch('/api/members/me',{cache:'no-store'});
      if(!response.ok||(await response.json()).user?.id!==pending.owner)throw Error();
      for(const field of ['lgcam','lgcam_item','id','modelCode','fullCode','displayName','category','imageUrl']){
        if(params.has(field))destination.searchParams.set(field,params.get(field));
      }
      sessionStorage.removeItem('miniroom.camera.return');
      location.replace(destination.href);
    }catch{
      message.textContent='촬영을 시작한 계정과 탭을 확인하고 카메라를 다시 열어 주세요.';
      document.getElementById('cameraReturn').hidden=false;
      document.getElementById('view').removeAttribute('aria-busy');
    }
  }
  if(document.documentElement.classList.contains('camera-return')){
    void resumeCamera(new URLSearchParams(location.search));return;
  }
  const M=DotScene, $=id=>document.getElementById(id);
  const cv=$('scene'), view=$('view'), drawer=$('drawer'), ctx=cv.getContext('2d');
  // Keep layout in phone CSS pixels even when Chrome scales down the entire preview.
  let previewScale=1;
  function fitPhone(){
    previewScale=Math.min(1,innerWidth/document.body.offsetWidth,innerHeight/document.body.offsetHeight);
    document.documentElement.style.setProperty('--preview-scale',String(previewScale));
  }
  fitPhone();window.addEventListener('resize',fitPhone);
  new ResizeObserver(fitPhone).observe(document.body);
  const myDrawerOrder=new Map(['catalog:fridge:M876GBC472','catalog:robot:R560BL1','catalog:stick:A727TA','catalog:fridge:B315DS11','catalog:fridge:S836MDS002'].map((key,i)=>[key,i]));
  const hist={A:[],B:[],C:[]};
  let room='B', tone='pink', layouts={}, next=1, cat='가전', selected=null, overlap=[];
  let woodRooms=new Set(),finishes={};
  function applyFinish(sku,variant){
    const group=RoomShop.goods[sku].category,previous=finishes[room]||{};
    const next={...previous};
    if(variant)next[group]={sku,variant};else delete next[group];
    finishes[room]=next;
    if(!save({retryable:true})){finishes[room]=previous;notice('마감을 저장하지 못했어요.');return false}
    M.setFinishes(room,next);redraw();return true;
  }
  // 복층 꾸미기: the loft finish per part {floor,stair,rail} ('wood' is the default and not stored), saved per room with
  // the layout like the wallpaper and floor. Growing the loft or moving its stair keeps it.
  function applyLoftFinish(parts){
    const previous=finishes[room]||{},loft={...(previous.loft||{}),...parts};
    for(const k of Object.keys(loft))if(!M.loftSets[loft[k]]||loft[k]==='wood')delete loft[k];
    const next={...previous};if(Object.keys(loft).length)next.loft=loft;else delete next.loft;
    finishes[room]=next;
    if(!save({retryable:true})){finishes[room]=previous;notice('마감을 저장하지 못했어요.');return false}
    M.setLoftFinish(room,next.loft);redraw();return true;
  }
  let life=null,bagDraft=null,afterBagPlacement=null;
  const online=location.protocol!=="file:";
  const requestedSpace=new URLSearchParams(location.search).get('space');
  const supportedSpaces=location.pathname==='/inventory'?['my']:['menu','example','my'];
  // A friend's room (?visit=<id>) opens read-only. It runs with the logic of a dream room (no registered devices of
  // its own), while the page shows whichever room the friend shared.
  const visitId=online&&location.pathname!=='/inventory'?new URLSearchParams(location.search).get('visit'):null;
  const visitSpace=visitId&&['my','dream'].includes(requestedSpace)?requestedSpace:null;
  const space=visitSpace?'dream':online&&supportedSpaces.includes(requestedSpace)?requestedSpace:'dream';
  const drawerCategories=space==='my'||space==='dream'?['가전']:['가전','가구','소품','바닥','벽','구조'];
  const readOnly=space==='menu'||space==='example'||!!visitSpace;
  const compareWashers=space==='example'&&new URLSearchParams(location.search).get('compare')==='washers';
  const params=new URLSearchParams(location.search);
  const homePreview=parent!==window && params.get('homePreview')==='1' && $('account-data');
  const scanControl=$('dreamScanControl');
  if(online&&space==='dream'&&!readOnly&&!homePreview)scanControl.replaceWith(scanControl.content);
  function entryError(message){
    if(document.documentElement.dataset.shopEntry||$('decorShop').open){
      $('decorShop').removeAttribute('aria-busy');$('shopNotice').textContent=message;$('shopRetry').hidden=false;return;
    }
    if(homePreview)parent.postMessage({type:'miniroom-home-preview',space:visitSpace||space,error:true},location.origin);
    if(document.documentElement.dataset.visitEntry){
      const status=$('roomEntryError');$('roomEntryMessage').textContent=message;
      view.after(status);status.hidden=false;
      $('entryPoster').hidden=true;view.removeAttribute('aria-busy');return;
    }
    if(document.documentElement.dataset.inventoryEntry==='loading'){
      $('routineBag').removeAttribute('aria-busy');
      const status=$('inventoryLoading');
      status.querySelector('span').textContent=message;status.hidden=false;return;
    }
    if(personalRoom){
      document.documentElement.dataset.roomEntry=space;
      $('roomEntryMessage').textContent=message;$('roomEntryError').hidden=false;
      view.removeAttribute('aria-busy');
    }else $('name').textContent=message;
  }
  const personalRoom=online&&(space==='dream'||space==='my');
  view.classList.toggle('personal-landscape',personalRoom);
  // Each member space uses one expandable layout.
  // Items saved in the old B and C rooms are no longer placed, so they return to the inventory.
  const activeRooms=personalRoom?['A']:Object.keys(M.names);
  let cDisplayVersion=0;
  const washerShelf=new URLSearchParams(location.search).get('shelf')==='2'?2:1;
  let storeKey=online&&space==="my"?"lg-miniroom.dot.my":"dotroom";
  const layoutVersion=1;
  const acquiredFurniture=new Set();
  // Things 줄이기 took back to the inventory, with their own settings (bedding, routines…) for when they come back.
  let stash=[];
  function rememberFurniture(items){
    for(const o of items)if(!o.exhibit&&M.products[o.k]?.c==='가구')acquiredFurniture.add(o.k);
  }
  const backupKey=()=>storeKey+'.before-wood';
  let ordered=[],displayed=[], storageOK=!homePreview, ready=false;
  const list=()=>layouts[room], id=()=>next++;
  const minZoom=1, maxZoom=6;
  const camera={zoom:1,k:1,x:0,y:0,left:0,top:0};
  const bounds={A:[12,8,410,346],B:[12,8,404,313],C:[12,8,400,327]};
  // A larger (or previewed) room moves the art right and adds depth at the bottom-left.
  // A larger (or previewed) room adds canvas on the left (deeper floor), the right (wider floor) and below.
  const roomBounds=r=>{const [l,t,right,b]=bounds[r],{x,y}=M.expansionOf(r);return [l,t,right+2*x+2*y,b+x+y]};
  function notice(text){
    showStatusNotice($('notice'),text);
  }
  function valid(raw){
    if(!raw||!raw.layouts||typeof raw.layouts!=='object'||Array.isArray(raw.layouts))return false;
    for(const r of activeRooms){
      if(!Array.isArray(raw.layouts[r]))continue;
      raw.layouts[r]=raw.layouts[r].filter(o=>!RoomShop.retiredRugs.includes(o?.k));
      raw.layouts[r].forEach(ProductCatalog.migratePlacement);
    }
    if(raw.room!=null&&!Object.hasOwn(M.names,raw.room))return false;
    if(raw.theme!=null&&!['pink','lime'].includes(raw.theme))return false;
    if(raw.woodRooms!=null&&(!Array.isArray(raw.woodRooms)||!raw.woodRooms.every(r=>Object.hasOwn(M.names,r))))return false;
    return activeRooms.every(r=>raw.layouts[r]==null||
      (Array.isArray(raw.layouts[r])&&raw.layouts[r].every(o=>o&&Number.isSafeInteger(o.id)&&
      !!ProductCatalog.restore(M.products,o.k)&&Number.isFinite(o.x)&&Number.isFinite(o.y)&&
      (o.routineIds==null||(Array.isArray(o.routineIds)&&o.routineIds.every(key=>typeof key==='string')))&&
      [0,1,false,true].includes(o.f)&&(o.turn==null||([0,1,2,3].includes(o.turn)&&o.turn%2===Number(o.f)))&&(o.e==null||Number.isFinite(o.e)))));
  }
  function restore(raw){
    cDisplayVersion=raw?.cDisplayVersion||0;
    if(homePreview){
      const requested=params.get('room');
      room=activeRooms.includes(requested)?requested:'A';
    }else{
      const wanted=raw?.room||(personalRoom||compareWashers?'A':'B');
      room=activeRooms.includes(wanted)?wanted:activeRooms[0];
    }
    tone=raw?.theme||'pink';
    stash=Array.isArray(raw?.stash)?raw.stash.filter(o=>o&&typeof o.k==='string'&&!RoomShop.retiredRugs.includes(o.k)):[];
    const saved=raw?.layouts||{};
    layouts=Object.fromEntries(activeRooms.filter(r=>saved[r]).map(r=>[r,saved[r]]));
    woodRooms=new Set(raw?.woodRooms||[]);
    finishes=raw?.finishes||{};
    for(const r of activeRooms){M.setFinishes(r,finishes[r]);M.setLoftFinish(r,finishes[r]?.loft)}
    next=1;
    for(const r of activeRooms)for(const o of layouts[r]||[]){next=Math.max(next,o.id+1);o.e??=0}
    for(const r of activeRooms)layouts[r]??=defaultLayout(r);
    // Bedding shows only once bought: a preview that slipped into a save goes back to the plain blanket.
    const account=!readOnly&&$('account-data');
    if(account){
      const bought=new Set(life?life.ownedBedding():JSON.parse(account.textContent).decor||[]);
      for(const items of Object.values(layouts))for(const o of Array.isArray(items)?items:[])if(o.bedding&&!bought.has(o.bedding))delete o.bedding;
    }
    // Older starter arrangements only had a mirror bit. Preserve custom placements.
    for(const [r,items] of Object.entries(layouts)){
      if(!Array.isArray(items))continue;
      const my=space==='my',sy=my?55:56,ty=my?49:56;
      if(!my&&r!=='B')continue;
      const couch=items.find(o=>o.k==='sofa'&&o.x===34&&o.y===sy&&o.f===1&&o.e===0&&o.turn==null);
      const tv=items.some(o=>o.k==='tvset'&&o.x===(my?1:0)&&o.y===ty&&o.f===1);
      if(couch&&tv)couch.turn=1;
    }
  }
  function placedRoom(deviceId){
    if(!deviceId)return;
    return activeRooms.find(r=>layouts[r]?.some(o=>o.deviceId===deviceId&&o.bundleId==null));
  }
  function reconcileMyUnits(){
    if(space!=='my')return;
    const seen=new Set();
    // Prefer the last open room when an older save placed one unit in multiple rooms.
    for(const r of [room,...activeRooms.filter(r=>r!==room)]){
      layouts[r]=layouts[r].filter(o=>{
        if(!o.deviceId||o.bundleId!=null)return true;
        if(seen.has(o.deviceId))return false;
        seen.add(o.deviceId);return true;
      });
    }
  }
  function cleanLayouts(){
    if(!online)return;
    for(const r of activeRooms){
      layouts[r]=layouts[r].filter(o=>{
        if(M.products[o.k]?.c!=='가전'||ProductCatalog.hasModel(o.k))return true;
        const replacement=life?.registeredReplacement(o);
        if(!replacement)return false;
        o.k=replacement;return true;
      });
    }
  }
  function defaultLayout(r){
    woodRooms.add(r);
    if(compareWashers&&r==='A'){
      const start=(washerShelf-1)*5;
      return DOT_ASSETS.items.filter(p=>p.washerStyle&&ProductCatalog.hasModel(p.k)).slice(start,start+5)
        .map((p,i)=>({id:id(),k:p.k,x:12+22*i,y:7,f:0,e:0}));
    }
    return [];
  }
  const record=(savedRoom=room)=>JSON.stringify({layoutVersion,ownedFurniture:[...acquiredFurniture],...(cDisplayVersion?{cDisplayVersion}:{}),room:savedRoom,theme:tone,layouts,...(Object.keys(finishes).length?{finishes}:{}),...(woodRooms.size?{woodRooms:[...woodRooms]}:{}),...(stash.length?{stash}:{})});
  // A switch whose light was removed loses its links and has to be linked again.
  function pruneLinks(){
    for(const r of activeRooms){
      const items=layouts[r]||[],lights=new Set(items.filter(o=>o.k==='floor_lamp'||o.k==='wall_light'||M.products[o.k]?.catalogFamily==='조명').map(o=>o.id));
      for(const o of items)if(o.links&&!o.links.every(id=>lights.has(id)))delete o.links;
    }
  }
  function save({retryable=false,placed=false}={}){
    if(readOnly||!storageOK)return false;
    pruneLinks();
    try{rememberFurniture(list());roomStorage.setItem(storeKey,record(room));life?.checkDiscoveries(placed);return true}
    catch{
      if(!retryable){storageOK=false;notice('자동 저장을 사용할 수 없어요. 방 메뉴에서 배치 파일을 저장해 주세요.')}
      return false;
    }
  }
  function checkpoint(before=JSON.stringify(list()),returnedItem=null){
    const stack=hist[room];stack.push({before,wood:woodRooms.has(room),returnedItem});if(stack.length>80)stack.shift();
  }
  function select(o=null,stack=[]){selected=o;overlap=stack}
  function clearBrowseSelection(){
    if(!ready||!life||life.editing())return;
    select();$('keyboardTarget').hidden=true;paintFrame();
  }
  view.addEventListener('blur',clearBrowseSelection);
  view.addEventListener('keydown',e=>{
    if(!ready||!life||life.editing()||$('editMode').disabled||document.body.classList.contains('room-overview'))return;
    const items=ordered.filter(life.interactive);
    if(!items.length)return;
    if(['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();
      const i=items.indexOf(selected),forward=e.key==='ArrowRight';
      select(items[i<0?(forward?0:items.length-1):(i+(forward?1:-1)+items.length)%items.length]);
      $('keyboardTarget').textContent=M.products[selected.k].n+' · Enter로 열기';
      $('keyboardTarget').hidden=false;reveal();paintFrame();
    }else if(e.key==='Enter'&&selected){
      e.preventDefault();life.tap(selected);
      $('lifeActions').querySelector('button,select')?.focus({preventScroll:true});
    }
  });
  function visibleItems(){
    return life?list().filter(life.visible):list().filter(o=>M.products[o.k]?.c!=='가전');
  }
  function redraw(){
    const items=visibleItems();if(bagDraft)items.push(bagDraft);
    ordered=M.sorted(room,items);paintFrame();
  }
  let renderHud=null,hudLoading=false;
  function paintFrame(){
    const frame=life?.frame();
    // The home card reads this and shows the panel itself; in the editor it sits over the room's viewport.
    window.previewHud=frame?.hud||null;
    if(!homePreview){
      if(frame?.hud&&!renderHud&&!hudLoading){hudLoading=true;import('./preview-hud.mjs').then(m=>{renderHud=m.renderPreviewHud})}
      renderHud?.(view,frame?.hud||null);
    }
    if(gesture?.move){
      const {positions,issue}=gesture.move;
      displayed=M.sorted(room,ordered.map(item=>positions.get(item)??item));
      M.paint(ctx,room,tone,displayed,positions.get(gesture.o),frame,!!issue,woodRooms.has(room),true);
      return;
    }
    const moving=frame?.movingRobot;
    const movingUnits=frame?.movingUnits;
    displayed=movingUnits?.size?M.sorted(room,ordered.flatMap(o=>{
      const body=movingUnits.get(o.id);
      if(!body)return [o];
      return body.robotPart==='mobile'?[{...o,robotPart:'station'},body]:[body];
    })):ordered;
    const focus=selected||(frame?.focusedProduct!=null?displayed.find(o=>o.id===frame.focusedProduct):null);
    M.paint(ctx,room,tone,displayed,moving&&focus?.id===moving.id?moving:focus,frame,false,woodRooms.has(room),true);
  }
  function placementStatus(k,unitId){
    if(unitId){
      const r=placedRoom(unitId);
      return r?(r===room?'배치됨':M.names[r]+'에서 보기'):'놓을 수 있음';
    }
    const count=list().filter(o=>o.k===k).length;
    return count?'이 방에 '+count+'개 배치':'미배치';
  }
  function updateTools(){
    M.setStairMarks(!!life?.editing());
    $('overviewExpand').hidden=!life?.editing()||!!bagDraft||!expansionOffer();
    if(expansionPlan&&(!life?.editing()||expansionPlan.room!==room))cancelExpansion();
    $('overviewLoft').hidden=!life?.editing()||!!bagDraft||!loftOffer();
    $('overviewLoft').textContent=roomLofts[room]?'복층 넓히기':'복층 만들기';
    $('loftViews').hidden=!roomLofts[room]||!M.loftOf(room)||!document.body.classList.contains('room-overview')||!!(loftPlan||loftGrow||expansionPlan||stairMove);
    $('moveItemFloor').hidden=$('loftViews').hidden||!life?.editing()||readOnly||!!bagDraft||!selected||M.isWall(selected);
    if(!$('moveItemFloor').hidden)$('moveItemFloor').textContent=selected.lv===2?'1층으로 옮기기':'복층으로 옮기기';
    if(stairMove&&(!life?.editing()||stairMove.room!==room))closeStairMove(true);
    if(loftGrow&&(!life?.editing()||loftGrow.room!==room))closeLoftGrow();
    if(loftPlan&&(!life?.editing()||loftPlan.room!==room))closeLoft();
    const myEditor=space==='my'&&life?.editing()&&!bagDraft;
    document.body.classList.toggle('my-placement-editor',!!myEditor);
    const showTools=!!(myEditor&&selected);
    const hadTools=document.body.classList.contains('my-item-selected');
    document.body.classList.toggle('my-item-selected',showTools);
    $('pickAnother').hidden=!showTools;
    if(showTools&&drawer.classList.contains('expanded'))drawerOpen(false);
    if(hadTools&&!showTools)$('products').scrollTo(0,0);
    $('sample').hidden=!selected;$('actions').hidden=!selected;
    const selectedName=selected?.deviceId?ProductCatalog.unitTitle(life?.owned(selected.k).find(d=>d.id===selected.deviceId),M.products[selected.k]):selected&&ProductCatalog.listTitle(selected.k,M.products[selected.k].n);
    $('name').textContent=selected?selectedName:browseHint();
    if(selected)M.thumbnail($('sample'),selected.k,tone,selected);
    const item=selected&&M.products[selected.k];
    const source=item?.modelCode&&(item.photoUrl||DOT_ASSETS.modelPhotos[item.spriteKey]);
    $('editPhoto').hidden=!source;
    if(source){
      $('sample').hidden=true;$('editPhoto').alt=item.modelCode;
      $('editPhoto').onerror=()=>{$('editPhoto').hidden=true;$('sample').hidden=false};
      $('editPhoto').src=source;
    }
    $('unknownEditModel').hidden=!selected||!life?.isAppliance(selected.k)||!!item?.modelCode;
    const wall=M.isWall(selected);
    // Wall pieces change walls by dragging them across the corner; only floor items turn.
    $('flip').hidden=!!wall;
    $('flip').textContent='↻ 90°';
    $('flip').setAttribute('aria-label','오른쪽 90도 회전');
    $('ccw').hidden=!!wall;
    $('bedding').hidden=selected?.k!=='bed'||readOnly||!life;
    $('aim').hidden=selected?.k!=='sofa'||M.facingScreen(selected,ordered)==null;
    const options=selected&&RoomShop.goods[selected.k]?.variants;
    const picker=$('selectedVariant');
    $('selectedColor').hidden=!options||!!bagDraft||readOnly;
    if(options){
      if(picker.dataset.sku!==selected.k){
        picker.replaceChildren(...Object.entries(options).map(([k,v])=>new Option(v.name,k)));
        picker.dataset.sku=selected.k;
      }
      picker.value=selected.variant||'base';
    }
    $('overlap').hidden=overlap.length<2;
    $('undo').disabled=!hist[room].length;
    $('remove').textContent=life&&!selected?.exhibit?'수납':'삭제';
    for(const [id,o] of [['mountBulb',selected],['bagMountBulb',bagDraft]]){
      const button=$(id);
      button.hidden=readOnly||!life?.editing()||(id==='mountBulb'&&!!bagDraft)||!M.isBulb(o);
      if(!button.hidden)button.textContent=M.isWall(o)?'바닥에 놓기':'벽에 놓기';
    }
    const adjustable=M.isWall(selected)||M.adjustableHeight(item);
    $('up').hidden=$('down').hidden=!adjustable;
    if(adjustable){
      $('down').disabled=(selected.e??0)<=(RoomShop.goods[selected.k]?.category==='시계'?2:0)-item.elev;
      $('up').title=$('down').title='현재 높이 '+M.elevation(room,selected);
    }
    updateDrawerCards();
    // Keep the scene and touch targets in place before the next tap after a panel swap.
    if(hadTools!==showTools)fit();
  }
  function updateDrawerHeading(){
    const units=space==='my'&&cat==='가전'&&life;
    $('drawerTitle').textContent=units&&!drawer.classList.contains('expanded')?
      '가전 · '+life.unitSummary(undefined,true):'제품 서랍';
    if(units)$('count').textContent=life.unitSummary();
  }
  function updateDrawerCards(){
    updateDrawerHeading();
    const host=$('products'),cards=Array.from(host.querySelectorAll('[data-key]'));
    cards.forEach(b=>{
      b.setAttribute('aria-pressed',String(b.dataset.key===selected?.k&&(!b.dataset.unit||b.dataset.unit===selected?.deviceId)));
      b.disabled=!!life&&!placedRoom(b.dataset.unit)&&!life.canAdd(b.dataset.key,b.dataset.unit);
      const status=b.querySelector('.placement-status');
      if(status)status.textContent=placementStatus(b.dataset.key,b.dataset.unit);
    });
    if(space==='my'&&cat==='가전'){
      const sorted=cards.slice().sort((a,b)=>Number(!!placedRoom(a.dataset.unit))-Number(!!placedRoom(b.dataset.unit))||Number(a.dataset.order)-Number(b.dataset.order));
      if(sorted.some((card,i)=>card!==cards[i]))host.append(...sorted);
    }
  }
  function refresh(){$('comboHint').textContent='';redraw();updateTools()}
  function browseHint(){return camera.zoom>1?'빈 곳을 끌어 둘러보기':'제품을 눌러 선택'}
  function sync(){
    for(const [attr,value] of [['room',room],['cat',cat]])
      document.querySelectorAll('[data-'+attr+']').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset[attr]===value)));
  }
  const drawerPages=new Map();
  function setDrawerCategory(category){
    cat=drawerCategories.includes(category)?category:drawerCategories[0];
  }
  function inventory(){
    const products=personalRoom&&cat==='가구'?
      (life?.grantedFurniture??[]).map(k=>M.products[k]):Object.values(M.products);
    const items=products.filter(i=>
      i.c===cat&&
      !ProductCatalog.componentOnly(i.k)&&(life?life.allowed(i.k):i.c!=='가전'));
    if(space==='my'&&cat==='가전'){
      items.sort((a,b)=>(myDrawerOrder.get(a.k)??myDrawerOrder.size)-(myDrawerOrder.get(b.k)??myDrawerOrder.size));
    }
    const cards=items.flatMap(item=>life&&space==='my'&&life.isAppliance(item.k)?
      life.owned(item.k).map(unit=>({item,unit})):[{item}]);
    const hints=space==='dream'?ProductCatalog.differences(items.map(item=>item.k)):null;
    drawer.classList.toggle('unit-counts',space==='my'&&cat==='가전');
    $('count').textContent=space==='my'&&cat==='가전'&&life?life.unitSummary():items.length+'종';
    const page=inventoryPage(cards,drawerPages,cat);
    $('products').replaceChildren(...page.items.map(({item,unit},index)=>{
      const b=document.createElement('button'),pic=document.createElement('canvas'),name=document.createElement('span');
      b.className='card';b.dataset.key=item.k;b.setAttribute('aria-pressed',String(selected?.k===item.k&&(!unit||unit.id===selected?.deviceId)));
      if(unit)b.dataset.unit=unit.id;
      b.dataset.order=index;
      pic.width=64;pic.height=54;pic.setAttribute('aria-hidden','true');M.thumbnail(pic,item.k,tone);
      name.className='drawer-label';
      if(unit){name.classList.add('list-title');name.textContent=ProductCatalog.unitTitle(unit,item)}
      else ProductCatalog.labelItem(name,item,null,hints);
      b.append(pic,name);
      if(item.catalogFamily==='세탁기'||item.washerStyle||item.catalogFamily==='건조기'){
        const type=document.createElement('small');
        type.textContent=ProductCatalog.productType(item.k)||item.catalogFamily||'세탁기';b.append(type);
      }
      if(life&&(life.isAppliance(item.k)||cat==='가구')){
        const status=document.createElement('small');status.id='placement-'+index;status.className='placement-status';
        b.setAttribute('aria-label',Array.from(name.childNodes,n=>n.textContent).join(' · '));b.setAttribute('aria-describedby',status.id);
        status.textContent=placementStatus(item.k,unit?.id);
        b.append(status);
      }
      b.onclick=()=>{
        const destination=placedRoom(unit?.id);
        if(destination)focusPlacement(destination,o=>o.deviceId===unit.id);
        else add(item.k,unit?.id);
      };
      return b;
    }));
    if(page.count>1)$('products').append(pageNavigation(page,n=>{drawerPages.set(cat,n);inventory()}));
    if(!items.length)$('products').textContent=!online?'제품 DB를 사용하려면 로컬 서버에서 방을 열어 주세요.':space==='my'?'ThinQ 등록 가전이 없어요.':'가전 촬영으로 제품을 모아 보세요.';
    updateDrawerCards();$('products').scrollTo(0,0);
  }
  function drawerOpen(open){
    drawer.classList.toggle('expanded',open);$('expand').setAttribute('aria-expanded',String(open));
    $('expand').textContent=open?'접기 ⌄':'펼치기 ⌃';updateDrawerHeading();
  }
  // Camera centre is stored in original PNG pixels. Pointer and pinch use the inverse transform.
  function fit(){
    if(!ready)return;
    const [l,t,r,b]=roomBounds(room), w=view.clientWidth,h=view.clientHeight;
    if(!w||!h)return;
    const k=Math.min((w-6)/(r-l),(h-6)/(b-t))*camera.zoom;
    const limit=(v,a,z)=>a>z?(a+z)/2:Math.min(z,Math.max(a,v));
    camera.x=limit(camera.x,l+w/(2*k)-5,r-w/(2*k)+5);
    camera.y=limit(camera.y,t+h/(2*k)-5,b-h/(2*k)+5);
    camera.k=k;camera.left=Math.round(w/2-camera.x*k);camera.top=Math.round(h/2-camera.y*k);
    Object.assign(cv.style,{left:camera.left+'px',top:camera.top+'px',width:cv.width*k+'px',height:cv.height*k+'px'});
    view.dataset.zoom=String(camera.zoom);
    life?.positionScanMarker();
    if(!selected)$('name').textContent=browseHint();
    $('out').disabled=camera.zoom<=minZoom;$('in').disabled=camera.zoom>=maxZoom;
  }
  function home(){
    const [l,t,r,b]=roomBounds(room);
    camera.zoom=document.body.matches('.room-overview,.personal-browse,.personal-edit')?1:1.12;camera.x=(l+r)/2;camera.y=(t+b)/2;fit();
  }
  function local(x,y){const rect=view.getBoundingClientRect();return {x:(x-rect.left)/previewScale,y:(y-rect.top)/previewScale}}
  function native(p){return {x:(p.x-camera.left)/camera.k,y:(p.y-camera.top)/camera.k}}
  function zoomAt(z,p={x:view.clientWidth/2,y:view.clientHeight/2},anchor=native(p)){
    camera.zoom=Math.max(minZoom,Math.min(maxZoom,z));
    fit();camera.x=anchor.x+(view.clientWidth/2-p.x)/camera.k;
    camera.y=anchor.y+(view.clientHeight/2-p.y)/camera.k;fit();
  }
  function reveal(){
    if(!selected||camera.zoom===1)return;
    const {x,y,s}=M.place(room,tone,selected),k=camera.k;
    if(x*k+camera.left<4||(x+s.w)*k+camera.left>view.clientWidth-4||
      y*k+camera.top<4||(y+s.h)*k+camera.top>view.clientHeight-4){
      camera.x=x+s.w/2;camera.y=y+s.h/2;fit();
    }
  }
  function changeRoom(destination){
    if(destination===room||!activeRooms.includes(destination))return;
    room=destination;renderRoom();save();
  }
  function focusPlacement(destination,match){
    changeRoom(destination);
    const item=list().find(o=>match(o)&&(!life||life.visible(o)));
    if(!item){notice('배치된 항목을 찾지 못했어요.');return}
    select(item);drawerOpen(false);refresh();
    const {x,y,s}=M.place(room,tone,item);
    camera.zoom=Math.max(camera.zoom,1.5);camera.x=x+s.w/2;camera.y=y+s.h/2;fit();
    view.focus({preventScroll:true});return item;
  }
  function sizeSceneCanvas(){
    const bg=M.bg(room,tone);cv.width=bg.width;cv.height=bg.height;
  }
  function renderRoom(){
    $('keyboardTarget').hidden=true;
    life?.identifyDevices(list());life?.reset();
    sizeSceneCanvas();
    select();drawerOpen(false);sync();inventory();refresh();home();
  }
  function newPlacement(k){
    const it=M.products[k],{W,D}=M.roomData(room);
    const o={id:id(),k,f:0,e:0,x:Math.round((W-it.w)/2),y:it.wall?0:Math.round((D-it.d)/2)};
    // In the 복층 view new things go on the loft deck, starting from its first block.
    const loft=M.loftOf(room);
    if(floorView==='loft'&&loft&&!it.wall){const {w:bw,d:bd}=M.blockSize(room),[cx,cy]=loft.list[0];o.lv=2;o.x=cx*bw+2;o.y=cy*bd+2}
    if(it.previousFootprint)o.artVersion=1;
    if(space==='my'&&k==='sofa')o.routineIds=[];
    if(!findSpace(o))return;
    return o;
  }
  function add(k,unitId){
    if(ProductCatalog.componentOnly(k)||(life&&!life.canAdd(k,unitId)))return;
    const blocked=life?.switchBlocked(k);
    if(blocked){notice(blocked);return}
    if(life&&RoomShop.goods[k]?.variants&&!RoomShop.isLight(k))return startBagPlacement({k,id:unitId},()=>drawerOpen(false));
    const o=newPlacement(k);if(!o)return;
    checkpoint();life?.bindUnit(o,unitId);list().push(o);select(o);drawerOpen(false);
    const persisted=save({placed:true});refresh();fit();reveal();if(persisted)return o
  }
  function startBagPlacement(unit,enterEditor,onFinish=null){
    if(!storageOK){notice('저장할 수 없어 배치를 시작하지 못했어요.');return}
    if(bagDraft||!life.canAdd(unit.k,unit.id))return;
    const blocked=life.switchBlocked(unit.k);
    if(blocked){notice(blocked);return}
    const item=newPlacement(unit.k);
    if(!item){notice('이 방에 놓을 자리가 없어요. 다른 가구를 옮기거나 수납해 주세요.');return}
    life.bindUnit(item,unit.id);
    enterEditor();
    if(!life.editing())return;
    bagDraft=item;afterBagPlacement=onFinish;select(item);
    setDrawerCategory(life.isAppliance(item.k)?'가전':M.products[item.k].c);drawerOpen(false);
    document.body.classList.add('placing-from-bag');$('bagPlacement').hidden=false;
    $('bagPlacementName').textContent=ProductCatalog.unitTitle(unit,M.products[item.k]);
    const variants=RoomShop.goods[item.k]?.variants;
    $('placementColor').hidden=!variants;
    if(variants){
      const select=$('placementVariant');
      select.replaceChildren(...Object.entries(variants).map(([id,v])=>new Option(v.name,id)));
      item.variant=select.value='base';
      select.onchange=()=>{if(bagDraft===item){item.variant=select.value;refresh()}};
    }
    sync();inventory();refresh();fit();reveal();view.focus({preventScroll:true});
    return true;
  }
  function finishBagPlacement(commit){
    if(!bagDraft||gesture)return;
    const item=bagDraft;
    if(commit){
      if(!life.canAdd(item.k,item.deviceId)){notice('현재 방에 놓을 수 없는 제품이에요.');return}
      const issue=placementIssue(item,visibleItems());if(issue){notice(issue);return}
      const before=JSON.stringify(list());
      // The same product taken back by 줄이기 comes back with its own settings.
      const kept=stash.findLastIndex(s=>s.k===item.k&&(item.deviceId==null||s.deviceId==null||s.deviceId===item.deviceId));
      const back=kept>=0?stash.splice(kept,1)[0]:null;
      if(back){const {id,x,y,f,turn,e,lv,deviceId,variant,mount,...own}=back;Object.assign(item,own)}
      list().push(item);
      if(!save({retryable:true,placed:true})){list().pop();if(back)stash.splice(kept,0,back);notice('배치를 저장하지 못했어요. 다시 시도해 주세요.');return}
      checkpoint(before,back);
    }
    bagDraft=null;select(commit?item:null);
    document.body.classList.remove('placing-from-bag');$('bagPlacement').hidden=true;

    inventory();refresh();view.focus({preventScroll:true});
    const done=afterBagPlacement;afterBagPlacement=null;
    if(done)done(commit,item);
    // A new smart switch is linked to its lights as soon as the room is out of 배치 편집.
    if(commit&&life.isSwitch(item))life.queueSwitchLink(item);
  }
  // A touch drag can suppress Chrome's synthesized click on the next control.
  function bindTapButton(button,action){
    let start=null;
    button.ontouchstart=e=>{start=e.touches.length===1?e.changedTouches[0]:null};
    button.ontouchcancel=()=>{start=null};
    button.addEventListener('touchend',e=>{
      const end=e.changedTouches[0];
      if(start&&start.identifier===end.identifier&&Math.hypot(end.clientX-start.clientX,end.clientY-start.clientY)<8){
        e.preventDefault();
        if(!button.disabled&&button.contains(document.elementFromPoint(end.clientX,end.clientY)))action();
      }
      start=null;
    },{passive:false});
    button.onclick=action;
  }
  bindTapButton($('bagPlaceConfirm'),()=>finishBagPlacement(true));
  bindTapButton($('bagPlaceCancel'),()=>finishBagPlacement(false));
  function placeCollected(k){
    setDrawerCategory(M.products[k].c);sync();inventory();const placed=add(k);
    view.focus({preventScroll:true});
    return placed;
  }
  // Room expansion (room-expansion.js): the floor is a grid of 2평 blocks. In 방 넓히기 mode every open
  // block next to the floor (in front or to the right) shows a +. Tapping a block chooses it (tap again to
  // drop it); several can be bought together. The server charges and records the larger floor together;
  // layouts keep their coordinates.
  const accountData=$('account-data')?JSON.parse($('account-data').textContent):null;
  const personalFloor=accountData?.floors?.[space==='my'?'my-A':'A'];
  const floorBlocks=personalFloor&&!visitSpace?{A:personalFloor}:{};
  let expansionPlan=null,expansionTicket=null,expansionBusy=false,expansionPoints=null;
  const expansionFor=r=>typeof RoomExpansion==='undefined'?null:RoomExpansion[r];
  const ownedBlocks=r=>floorBlocks[r]||{cells:[]};
  const ownedCount=r=>(ownedBlocks(r).cells||[]).length;
  function expansionOffer(){
    const plan=expansionFor(room);
    return !!(plan&&personalRoom&&!visitSpace&&accountData&&!homePreview&&storageOK);
  }
  const chosenBlocks=()=>expansionPlan?expansionPlan.chosen.size:0;
  function showExpansionWallet(){
    const plan=expansionFor(expansionPlan.room),line=$('expandWallet'),buy=$('expandBuy'),blocks=chosenBlocks(),cost=blocks*plan.price;
    if(shrinkPlan){showShrink();return}
    $('expandArea').textContent='지금 '+(plan.basePyeong+plan.blockPyeong*ownedCount(expansionPlan.room))+'평';
    buy.textContent=blocks?blocks*plan.blockPyeong+'평 확장 · '+cost+'코인':'+를 눌러 넓힐 곳을 고르세요';
    $('expandCancel').textContent=blocks?'취소':'닫기';
    if(expansionPoints==null){line.textContent='보유 코인 확인 중…';line.classList.remove('short');buy.disabled=true;return}
    const need=cost-expansionPoints;
    line.textContent='보유 코인 '+expansionPoints+(need>0?' · '+need+'코인이 더 필요해요':'');
    line.classList.toggle('short',need>0);buy.disabled=expansionBusy||!blocks||need>0;
  }
  async function loadExpansionWallet(){
    try{
      const response=await fetch('/api/members/wallet',{cache:'no-store'});
      if(!response.ok)throw Error();
      expansionPoints=(await response.json()).points;
    }catch{expansionPoints=null;$('expandWallet').textContent='보유 코인을 불러오지 못했어요. 다시 열어 주세요.';return}
    if(expansionPlan&&!shrinkPlan)showExpansionWallet();
  }
  // Rebuild the room for the bought floor (and the choices while planning); refit only when the size changes.
  function showFloor(refit){
    const plan=expansionPlan&&expansionPlan.room===room&&!shrinkPlan?[...expansionPlan.chosen]:null; // no + while shrinking
    M.setExpansion(room,ownedBlocks(room),plan);
    if(refit){sizeSceneCanvas();select();home();refresh()}else paintFrame();
  }
  function openExpansion(){
    if(!expansionOffer()||expansionPlan||bagDraft)return;
    expansionPlan={room,chosen:new Set()};expansionPoints=null;expansionTicket=null;
    showFloor(true);
    document.body.classList.add('expanding-room');$('expandPanel').hidden=false;
    $('sizeModes').hidden=space==='my';
    showExpansionWallet();void loadExpansionWallet();
  }
  function chooseBlock(key){
    if(!expansionPlan||expansionBusy||!key)return;
    const chosen=expansionPlan.chosen;if(chosen.has(key))chosen.delete(key);else chosen.add(key);
    expansionTicket=null;showFloor(false);showExpansionWallet();
  }
  function closeExpansionPanel(){
    expansionPlan=null;document.body.classList.remove('expanding-room');$('expandPanel').hidden=true;
    if(shrinkPlan){M.setShrink(shrinkPlan.room,null);shrinkPlan=null}
    setSizeMode('grow',true);
  }
  // ---- 방 크기 → 줄이기: pick one outer 2평 block of the ground floor or the loft. The panel shows the new size, the
  // furniture that goes back to the inventory and the coins that come back before anything changes; 줄이기 sends it
  // all as one request (one ticket), so retries and double taps take things back and refund only once.
  const shrinkRules=typeof RoomExpansion==='undefined'?null:RoomExpansion.shrink;
  let shrinkPlan=null,shrinkTicket=null,shrinkBusy=false;
  const groundSet=r=>new Set([...shrinkRules.base,...(ownedBlocks(r).cells||[]).map(([x,y])=>x+','+y)]);
  function setSizeMode(mode,quiet=false){
    if(!quiet){
      if(!expansionPlan||expansionBusy||shrinkBusy)return;
      const currentMode=shrinkPlan?'shrink':'grow';
      if(mode===currentMode)return;
    }
    for(const b of $('sizeModes').children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
    $('expandTitle').textContent=mode==='shrink'?'방 줄이기':'방 넓히기';
    $('shrinkDetail').hidden=$('shrinkLayers').hidden=mode!=='shrink';
    if(quiet)return;
    if(mode==='shrink'){
      expansionPlan.chosen.clear();expansionTicket=null;
      shrinkPlan={room,layer:'ground',chosen:null};shrinkTicket=null;
      showFloor(true);showShrink();
    }else{
      M.setShrink(room,null);shrinkPlan=null;showFloor(true);showExpansionWallet();
    }
  }
  for(const b of $('sizeModes').children)bindTapButton(b,()=>setSizeMode(b.dataset.mode));
  for(const b of $('shrinkLayers').children)bindTapButton(b,()=>{
    if(!shrinkPlan||shrinkBusy||b.dataset.layer===shrinkPlan.layer)return;
    shrinkPlan={room,layer:b.dataset.layer,chosen:null};shrinkTicket=null;showShrink();
  });
  // What leaves the room with block key: things on that ground block (also when they only reach over it) and wall
  // pieces whose wall gets shorter; on the loft, things on that deck block, or everything up there with the last one.
  function shrinkDoomed(layer,key){
    const [cx,cy]=key.split(',').map(Number),{w:bw,d:bd}=M.blockSize(room),loft=roomLofts[room];
    const cell={x0:cx*bw,x1:(cx+1)*bw,y0:cy*bd,y1:(cy+1)*bd},demolish=layer==='loft'&&loft?.cells.length===1;
    const rest=groundSet(room);rest.delete(key);
    let rows=0,cols=0;while(rest.has('0,'+rows))rows++;while(rest.has(cols+',0'))cols++;
    return list().filter(o=>{
      const p=M.products[o.k];if(!p)return false;
      const {w,d}=M.dims(o),meets=o.x<cell.x1&&o.x+w>cell.x0&&o.y<cell.y1&&o.y+d>cell.y0;
      if(layer==='loft')return o.lv===2&&(demolish||meets);
      if(o.lv===2)return false;
      if(M.isWall(o))return o.f?o.y+d>rows*bd:o.x+w>cols*bw;
      return meets;
    });
  }
  function showShrink(){
    const P=shrinkPlan,plan=expansionFor(P.room),loft=roomLofts[P.room]||null,floor=groundSet(P.room);
    if(P.layer==='loft'&&!loft)P.layer='ground';
    $('shrinkLayers').hidden=!loft;
    for(const b of $('shrinkLayers').children)b.setAttribute('aria-pressed',String(b.dataset.layer===P.layer));
    const choices=shrinkRules.choices(P.layer,floor,loft);
    const blockedCells=new Map();
    for(const cell of choices){
      const key=cell.join(',');
      const reason=P.layer==='loft'?shrinkRules.loftIssue(plan,loft,key):shrinkRules.groundIssue(plan,floor,loft,key);
      if(reason)blockedCells.set(key,reason);
    }
    const issue=blockedCells.get(P.chosen);
    const doomed=P.chosen&&!issue?shrinkDoomed(P.layer,P.chosen):[];
    P.issue=issue;P.doomed=doomed.map(o=>o.id);
    M.setShrink(P.room,{layer:P.layer,choices,chosen:issue?null:P.chosen,blockedCells,blockers:issue?.blockers||null,doomed:new Set(P.doomed)});
    paintFrame();
    const groundPyeong=floor.size*plan.blockPyeong,loftPyeong=(loft?.cells.length||0)*plan.blockPyeong;
    $('expandArea').textContent=P.layer==='loft'?'복층 '+loftPyeong+'평':'1층 '+groundPyeong+'평';
    const detail=$('shrinkDetail'),line=text=>{const li=document.createElement('li');li.textContent=text;detail.append(li);return li};
    detail.replaceChildren();
    const buy=$('expandBuy');$('expandCancel').textContent=P.chosen?'취소':'닫기';
    $('expandWallet').textContent='';$('expandWallet').classList.remove('short');
    P.nextPick=null;
    function offerPick(layer,key,label){
      P.nextPick={layer,key};buy.textContent=label;buy.disabled=false;
    }
    function offerLoftFirst(){
      const cell=shrinkRules.choices('loft',floor,loft).find(c=>!shrinkRules.loftIssue(plan,loft,c.join(',')));
      if(cell)offerPick('loft',cell.join(','),'복층 끝 칸 먼저 선택');
    }
    if(!P.chosen){
      buy.textContent='줄일 칸이 없어요';buy.disabled=true;
      const available=choices.find(cell=>!blockedCells.has(cell.join(',')));
      if(choices.length)line('줄일 수 있는 끝 칸 '+(choices.length-blockedCells.size)+'/'+choices.length+'개');
      if(available){
        offerPick(P.layer,available.join(','),'줄일 수 있는 끝 칸 선택');
        line(blockedCells.size?'−를 누르면 환급액, ×를 누르면 막힌 이유를 볼 수 있어요.':'−를 눌러 환급액을 확인하세요.');
      }else if(blockedCells.size){
        const reasons=[...blockedCells.values()];
        const reason=reasons.find(item=>item.code==='loft-limit')||reasons[0];
        line(reason.message);
        if(reason.code==='loft-limit')offerLoftFirst();
      }else{
        line(P.layer==='loft'?'줄일 복층이 없어요.':'기본 '+plan.basePyeong+'평은 줄일 수 없어요.');
      }
      return;
    }
    if(issue){
      line(issue.message).className='bad';buy.textContent='지금은 줄일 수 없어요';buy.disabled=true;
      if(issue.code==='loft-limit')offerLoftFirst();
      if(['stair','stair-entry','stair-top'].includes(issue.code)&&loft?.stair){
        const go=document.createElement('button');go.type='button';go.id='shrinkStairMove';go.textContent='계단 이동';
        const layer=P.layer;bindTapButton(go,()=>{closeExpansionPanel();openStairMove({mode:'shrink',layer})});line('').append(go);
      }
      return;
    }
    const demolish=P.layer==='loft'&&loft.cells.length===1;
    line(P.layer==='loft'?'복층 '+loftPyeong+'평 → '+(demolish?'없음':loftPyeong-plan.blockPyeong+'평'):'1층 '+groundPyeong+'평 → '+(groundPyeong-plan.blockPyeong)+'평');
    if(demolish)line('복층과 계단을 함께 철거합니다.').className='bad';
    const names=doomed.map(o=>M.products[o.k]?.n||'가구');
    line('보관함으로 이동할 가구: '+(names.length?names.join(' · '):'없음'));
    const coin=line(P.quote==null?'돌려받을 코인: 확인 중…':P.quote.verified?'돌려받을 코인: '+P.quote.refund:'결제 기록을 찾지 못해 돌려받을 코인이 없어요.');
    coin.dataset.refund=P.quote?String(P.quote.refund):'';
    buy.textContent=demolish?'복층·계단 철거하고 줄이기':'2평 줄이기';buy.disabled=shrinkBusy||P.quote==null;
  }
  async function quoteShrink(){
    const P=shrinkPlan,key=P.chosen,layer=P.layer;
    try{
      const response=await fetch('/api/members/room-shrink',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},
        body:JSON.stringify({owner:accountData.user.id,room:P.room,layer,cell:key.split(',').map(Number),from:ownedBlocks(P.room).cells||[],loftFrom:roomLofts[P.room]?.cells||[],quote:true})});
      const body=await response.json().catch(()=>({}));
      if(shrinkPlan!==P||P.chosen!==key)return;
      if(response.ok)P.quote=body;
      else{
        P.chosen=null;
        if(body.code==='floor-changed'&&body.floor){
          floorBlocks[P.room]=body.floor;
          if(body.loft)roomLofts[P.room]=body.loft;else delete roomLofts[P.room];
          M.setLoft(P.room,body.loft||null);showFloor(true);
        }
        notice(body.error||'줄일 수 있는지 확인하지 못했어요.');
      }
    }catch{if(shrinkPlan===P&&P.chosen===key){P.chosen=null;notice('연결을 확인하고 다시 골라 주세요.')}}
    if(shrinkPlan===P)showShrink();
  }
  function chooseShrink(key){
    const P=shrinkPlan;if(!P||shrinkBusy||!key)return;
    P.chosen=P.chosen===key?null:key;P.quote=null;shrinkTicket=null;showShrink();
    if(P.chosen&&!P.issue)void quoteShrink();
  }
  async function confirmShrink(){
    const P=shrinkPlan;if(!P||shrinkBusy)return;
    if(P.nextPick){
      const {layer,key}=P.nextPick;
      if(layer!==P.layer)shrinkPlan={room:P.room,layer,chosen:null,returnLayer:P.layer};
      chooseShrink(key);return;
    }
    if(!P.chosen||P.issue||P.quote==null)return;
    const target=P.room;
    shrinkBusy=true;$('expandBuy').disabled=true;$('expandCancel').disabled=true;
    shrinkTicket??=crypto.randomUUID();
    let result=null,error='',before=null;
    try{
      await roomStorage.whenSynced();
      before=roomStorage.getItem(storeKey);
      // The new layout is the saved one minus what leaves the room; it keeps their settings in the stash.
      const raw=JSON.parse(before||record(target)),gone=new Set(P.doomed);
      const taken=(raw.layouts[target]||[]).filter(o=>gone.has(o.id));
      raw.layouts[target]=(raw.layouts[target]||[]).filter(o=>!gone.has(o.id));
      if(taken.length)raw.stash=[...(raw.stash||[]),...taken];
      raw.ownedFurniture=[...new Set([...(raw.ownedFurniture||[]),...taken.filter(o=>M.products[o.k]?.c==='가구').map(o=>o.k)])];
      const response=await fetch('/api/members/room-shrink',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},
        body:JSON.stringify({owner:accountData.user.id,ticket:shrinkTicket,room:target,layer:P.layer,cell:P.chosen.split(',').map(Number),
          from:ownedBlocks(target).cells||[],loftFrom:roomLofts[target]?.cells||[],before,layout:JSON.stringify(raw)}),signal:AbortSignal.timeout(10000)});
      const body=await response.json().catch(()=>({}));
      if(response.ok)result=body;
      else{
        shrinkTicket=null;error=body.error||'방을 줄이지 못했어요. 다시 시도해 주세요.';
        if(body.code==='floor-changed'){floorBlocks[target]=body.floor;if(body.loft)roomLofts[target]=body.loft;else delete roomLofts[target];M.setLoft(target,body.loft||null);P.chosen=null}
      }
    }catch(e){error=e?.name==='TimeoutError'||e instanceof TypeError?'줄이기 결과를 확인하지 못했어요. 다시 누르면 한 번만 처리돼요.':(e?.message||'방을 줄이지 못했어요.')}
    shrinkBusy=false;$('expandCancel').disabled=false;
    if(!result){if(shrinkPlan){showFloor(true);showShrink()}notice(error);return}
    try{roomStorage.acceptSnapshot(storeKey,before,result.layout)}catch{}
    const raw=JSON.parse(result.layout);
    layouts[target]=raw.layouts[target]||[];stash=Array.isArray(raw.stash)?raw.stash:[];
    for(const k of raw.ownedFurniture||[])if(M.products[k]?.c==='가구')acquiredFurniture.add(k);
    hist[target].length=0;
    floorBlocks[target]=result.floor;
    if(result.loft)roomLofts[target]=result.loft;else delete roomLofts[target];
    M.setLoft(target,result.loft||null);
    shrinkTicket=null;life?.reset?.();
    shrinkPlan={room:target,layer:result.loft?(P.returnLayer||P.layer):'ground',chosen:null};
    showFloor(true);showShrink();inventory();
    window.dispatchEvent(new Event('miniroom-wallet-changed'));
    const plan=expansionFor(target),gone=P.doomed.length;
    notice((P.layer==='loft'?(result.demolish?'복층과 계단을 철거했어요':'복층을 '+result.loft.cells.length*plan.blockPyeong+'평으로 줄였어요'):'1층을 '+groundSet(target).size*plan.blockPyeong+'평으로 줄였어요')+
      (gone?' · 가구 '+gone+'개는 보관함으로':'')+(result.refund?' · '+result.refund+'코인을 돌려받았어요.':'.'));
  }
  function cancelExpansion(){
    if(!expansionPlan||expansionBusy||shrinkBusy)return;
    // 취소 while a block is picked to shrink: back to the room as it is; 닫기 closes the panel.
    if(shrinkPlan?.chosen){shrinkPlan.chosen=null;shrinkTicket=null;showShrink();return}
    const target=expansionPlan.room;closeExpansionPanel();
    if(target===room)showFloor(true);else M.setExpansion(target,ownedBlocks(target));
  }
  async function buyExpansion(){
    if(!expansionPlan||expansionBusy||!chosenBlocks())return;
    const target=expansionPlan.room,from=ownedBlocks(target);
    const add=[...expansionPlan.chosen].map(k=>k.split(',').map(Number));
    expansionBusy=true;$('expandBuy').disabled=true;$('expandCancel').disabled=true;
    // The same ticket is resent after a failure, so a retry can never charge twice.
    expansionTicket??=crypto.randomUUID();
    let result=null,error='';
    try{
      const response=await fetch('/api/members/room-expand',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},
        body:JSON.stringify({owner:accountData.user.id,room:target,space,ticket:expansionTicket,add,from:from.cells||[]}),signal:AbortSignal.timeout(10000)});
      const body=await response.json().catch(()=>({}));
      if(response.ok)result=body;
      else if(body.code==='not-enough'){expansionTicket=null;expansionPoints=chosenBlocks()*expansionFor(target).price-body.need;error=body.error}
      else if(body.code==='floor-changed'){expansionTicket=null;floorBlocks[target]=body.floor;error=body.error}
      else{expansionTicket=null;error=body.error||'방을 넓히지 못했어요. 다시 시도해 주세요.'}
    }catch{error='구매를 확인하지 못했어요. 연결을 확인하고 다시 눌러 주세요.'}
    expansionBusy=false;$('expandCancel').disabled=false;
    if(!result){
      if(expansionPlan){if(floorBlocks[target]!==from){expansionPlan.chosen.clear();showFloor(true)}showExpansionWallet();notice(error)}
      return;
    }
    floorBlocks[target]=result.floor;expansionTicket=null;expansionPoints=result.points;
    // Stay in 방 넓히기 with every next block offered; 닫기 returns to 배치 편집.
    expansionPlan={room:target,chosen:new Set()};
    if(target===room)showFloor(true);else M.setExpansion(target,result.floor);
    showExpansionWallet();
    window.dispatchEvent(new Event('miniroom-wallet-changed'));
    const plan=expansionFor(target);
    notice('방이 '+(plan.basePyeong+plan.blockPyeong*result.floor.cells.length)+'평으로 넓어졌어요. 새 바닥에 가구와 가전을 놓아 보세요.');
  }
  // Loft (복층): the first purchase is one 2평 block along a wall with its stair. Every block along the walls that can
  // take a stair shows a pink +; the chosen one shows as a deck with its stair, and the stair moves with ◀ ▶.
  const roomLofts=space==='dream'&&accountData&&!visitSpace?{...(accountData.lofts||{})}:{};
  let loftPlan=null,loftTicket=null,loftBusy=false,loftPoints=null;
  function loftOffer(){
    const plan=expansionFor(room);
    return !!(plan?.loft&&plan.loft.enabled!==false&&plan.space===space&&personalRoom&&accountData&&!homePreview&&storageOK);
  }
  const loftItems=()=>list().filter(o=>!life||life.visible(o));
  function showLoftPlan(){
    const plan=expansionFor(loftPlan.room),start=loftPlan.starts[loftPlan.start],spot=start.spots[loftPlan.spot],cells=[start.cell];
    const issue=spot?M.stairIssue(room,cells,spot,loftItems()):'계단을 놓을 자리가 없어요.';
    loftPlan.valid=!issue;
    const others=loftPlan.starts.filter((_,i)=>i!==loftPlan.start).map(s=>s.cell);
    M.setLoft(room,{cells,stair:spot||null},{valid:!issue,grow:{choices:others,chosen:new Set()}});paintFrame();
    $('loftSize').textContent=plan.blockPyeong+'평';
    const note=$('loftNote');
    note.textContent=issue||(others.length?'분홍 +를 누르면 다른 자리로 옮겨요. 계단은 ◀ ▶로 옮겨요.':'계단 입구가 비어 있어요. 이대로 만들 수 있어요.');
    note.classList.toggle('bad',!!issue);
    $('loftPrev').disabled=$('loftNext').disabled=start.spots.length<2;
    const cost=plan.loft.price,buy=$('loftBuy'),line=$('loftWallet');
    buy.textContent='복층 '+plan.blockPyeong+'평 · '+cost+'코인';
    if(loftPoints==null){line.textContent='보유 코인 확인 중…';line.classList.remove('short');buy.disabled=true;return}
    const need=cost-loftPoints;
    line.textContent='보유 코인 '+loftPoints+(need>0?' · '+need+'코인이 더 필요해요':'');line.classList.toggle('short',need>0);
    buy.disabled=loftBusy||!!issue||need>0;
  }
  function openLoft(){
    if(!loftOffer()||roomLofts[room]||loftPlan||expansionPlan||bagDraft)return;
    const plan=expansionFor(room);
    if(M.loftLimit(room)<1){notice('복층은 1층 면적의 40%까지예요. 2평 복층을 만들려면 1층이 '+Math.ceil(1/.4)*plan.blockPyeong+'평 이상이어야 해요.');return}
    const starts=M.loftStarts(room,loftItems());
    if(!starts.length){notice('벽 쪽에 계단을 내릴 빈 바닥이 없어요. 가구를 옮기거나 방을 넓혀 주세요.');return}
    loftPlan={room,starts,start:0,spot:0,valid:false};loftPoints=null;loftTicket=null;
    select();
    document.body.classList.add('building-loft');$('loftPanel').hidden=false;
    showLoftPlan();
    fetch('/api/members/wallet',{cache:'no-store'}).then(r=>r.ok?r.json():Promise.reject()).then(w=>{loftPoints=w.points;if(loftPlan)showLoftPlan()})
      .catch(()=>{$('loftWallet').textContent='보유 코인을 불러오지 못했어요. 다시 열어 주세요.'});
  }
  function chooseLoftStart(key){
    if(!loftPlan||loftBusy||!key)return;
    const i=loftPlan.starts.findIndex(s=>s.cell.join(',')===key);
    if(i<0||i===loftPlan.start)return;
    loftPlan.start=i;loftPlan.spot=0;loftTicket=null;showLoftPlan();
  }
  function moveStair(step){
    const spots=loftPlan?.starts[loftPlan.start].spots;
    if(!loftPlan||loftBusy||!spots.length)return;
    loftPlan.spot=(loftPlan.spot+step+spots.length)%spots.length;loftTicket=null;showLoftPlan();
  }
  function closeLoft(){
    if(!loftPlan||loftBusy)return;
    const target=loftPlan.room;loftPlan=null;document.body.classList.remove('building-loft');$('loftPanel').hidden=true;
    M.setLoft(target,roomLofts[target]||null);if(target===room){paintFrame();refresh()}
  }
  async function buyLoft(){
    if(!loftPlan||loftBusy||!loftPlan.valid)return;
    const target=loftPlan.room,start=loftPlan.starts[loftPlan.start],stair=start.spots[loftPlan.spot],cells=[start.cell];
    loftBusy=true;$('loftBuy').disabled=true;$('loftCancel').disabled=true;
    loftTicket??=crypto.randomUUID();
    let result=null,error='';
    try{
      const response=await fetch('/api/members/loft-build',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},
        body:JSON.stringify({owner:accountData.user.id,room:target,ticket:loftTicket,cells,stair}),signal:AbortSignal.timeout(10000)});
      const body=await response.json().catch(()=>({}));
      if(response.ok)result=body;
      else{loftTicket=null;error=body.error||'복층을 만들지 못했어요. 다시 시도해 주세요.';if(body.code==='not-enough')loftPoints=expansionFor(target).loft.price-body.need}
    }catch{error='구매를 확인하지 못했어요. 연결을 확인하고 다시 눌러 주세요.'}
    loftBusy=false;$('loftCancel').disabled=false;
    if(!result){if(loftPlan){showLoftPlan();notice(error)}return}
    roomLofts[target]=result.loft;loftTicket=null;loftPlan=null;
    document.body.classList.remove('building-loft');$('loftPanel').hidden=true;
    M.setLoft(target,result.loft);paintFrame();refresh();
    window.dispatchEvent(new Event('miniroom-wallet-changed'));
    notice('복층 '+expansionFor(target).blockPyeong+'평을 만들었어요. 복층 넓히기로 2평씩 이어 붙일 수 있어요.');
  }
  // Floor views: 1층 lifts the loft away so what stands under it can be picked; 복층 furnishes the deck.
  let floorView='all';
  function setFloorView(view,keep=null){
    floorView=roomLofts[room]?view:'all';M.setLoftView(room,floorView);select(keep);
    for(const b of $('loftViews').children)b.setAttribute('aria-pressed',String(b.dataset.view===floorView));
    paintFrame();refresh();
  }
  bindTapButton($('moveItemFloor'),moveSelectedToOtherFloor);
  $('roomStatusTools').onpointerdown=e=>e.stopPropagation();
  for(const b of $('loftViews').children)bindTapButton(b,()=>setFloorView(b.dataset.view));
  // 복층 넓히기: every open block sharing a side with the loft shows a pink +. One block per purchase; the + set is
  // worked out again from the new outline after each one. The loft may reach 40% of the floor.
  let loftGrow=null,growTicket=null,growBusy=false,growPoints=null;
  function showLoftGrow(){
    const plan=expansionFor(loftGrow.room),owned=roomLofts[loftGrow.room],chosen=[...loftGrow.chosen].map(k=>k.split(',').map(Number));
    const cells=[...owned.cells,...chosen],limit=M.loftLimit(room),room2=plan.blockPyeong;
    const open=owned.cells.length<limit?M.loftGrowth(room,owned.cells,loftItems()):[];
    M.setLoft(room,{cells,stair:owned.stair},{valid:true,grow:{choices:open,chosen:loftGrow.chosen}});paintFrame();
    $('loftGrowSize').textContent='복층 '+owned.cells.length*room2+'평'+(chosen.length?' → '+cells.length*room2+'평':'')+' / 최대 '+limit*room2+'평';
    const note=$('loftGrowNote');
    if(owned.cells.length>limit)note.textContent='예전 기준으로 지은 복층이라 지금 한도보다 넓어요. 그대로 둘게요.';
    else if(owned.cells.length>=limit)note.textContent='최대 넓이예요. 2평 더 넓히려면 1층이 '+Math.ceil((owned.cells.length+1)/.4)*room2+'평 이상이어야 해요.';
    else note.textContent=chosen.length?'이 칸을 이어 붙여요. 다른 +를 누르면 바꿀 수 있어요.':open.length?'분홍 +를 눌러 이어 붙일 한 칸을 고르세요.':'더 넓힐 수 있는 바닥이 없어요.';
    if(!chosen.length&&owned.cells.length<limit&&open.length<M.loftGrowth(room,owned.cells).length){
      note.textContent=(open.length?'분홍 + 칸을 고르세요. ':'')+'높은 가전이나 가구가 있는 칸은 1층에서 물건을 옮긴 뒤 넓힐 수 있어요.';
    }
    note.classList.toggle('bad',owned.cells.length>=limit||!open.length);
    const n=chosen.length,cost=n*plan.loft.price,buy=$('loftGrowBuy'),line=$('loftGrowWallet');
    buy.textContent=n?n*room2+'평 확장 · '+cost+'코인':'+를 눌러 넓힐 곳을 고르세요';$('loftGrowCancel').textContent=n?'취소':'닫기';
    if(growPoints==null){line.textContent='보유 코인 확인 중…';buy.disabled=true;return}
    const need=cost-growPoints;
    line.textContent='보유 코인 '+growPoints+(need>0?' · '+need+'코인이 더 필요해요':'');line.classList.toggle('short',need>0);
    buy.disabled=growBusy||!n||need>0;
  }
  function openLoftGrow(){
    if(!roomLofts[room]||loftGrow||loftPlan||expansionPlan||bagDraft)return;
    setFloorView('all');
    loftGrow={room,chosen:new Set()};growTicket=null;growPoints=null;
    document.body.classList.add('growing-loft');$('loftGrowPanel').hidden=false;showLoftGrow();
    fetch('/api/members/wallet',{cache:'no-store'}).then(r=>r.ok?r.json():Promise.reject()).then(w=>{growPoints=w.points;if(loftGrow)showLoftGrow()})
      .catch(()=>{$('loftGrowWallet').textContent='보유 코인을 불러오지 못했어요. 다시 열어 주세요.'});
  }
  function chooseLoftBlock(key){
    if(!loftGrow||growBusy||!key)return;
    loftGrow.chosen=loftGrow.chosen.has(key)?new Set():new Set([key]);
    growTicket=null;showLoftGrow();
  }
  function closeLoftGrow(){
    if(!loftGrow||growBusy)return;
    const target=loftGrow.room;loftGrow=null;document.body.classList.remove('growing-loft');$('loftGrowPanel').hidden=true;
    M.setLoft(target,roomLofts[target]);if(target===room){paintFrame();refresh()}
  }
  async function buyLoftGrow(){
    if(!loftGrow||growBusy||!loftGrow.chosen.size)return;
    const target=loftGrow.room,owned=roomLofts[target],add=[...loftGrow.chosen].map(k=>k.split(',').map(Number));
    growBusy=true;$('loftGrowBuy').disabled=true;$('loftGrowCancel').disabled=true;
    growTicket??=crypto.randomUUID();
    let result=null,error='';
    try{
      await roomStorage.whenSynced();
      const valid=M.loftGrowth(target,owned.cells,loftItems());
      if(!valid.some(([x,y])=>x===add[0][0]&&y===add[0][1])){loftGrow.chosen.clear();throw Error('배치가 바뀌었어요. 넓힐 칸을 다시 선택하세요.')}
      const response=await fetch('/api/members/loft-expand',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},
        body:JSON.stringify({owner:accountData.user.id,room:target,ticket:growTicket,add,from:owned.cells,layoutKey:storeKey,before:roomStorage.getItem(storeKey)}),signal:AbortSignal.timeout(10000)});
      const body=await response.json().catch(()=>({}));
      if(response.ok)result=body;
      else{growTicket=null;error=body.error||'복층을 넓히지 못했어요. 다시 시도해 주세요.';if(body.code==='not-enough')growPoints=add.length*expansionFor(target).loft.price-body.need}
    }catch(e){error=e?.name==='Error'?e.message:'구매를 확인하지 못했어요. 연결을 확인하고 다시 눌러 주세요.'}
    growBusy=false;$('loftGrowCancel').disabled=false;
    if(!result){if(loftGrow){showLoftGrow();notice(error)}return}
    roomLofts[target]=result.loft;growTicket=null;growPoints=result.points;loftGrow.chosen.clear();
    showLoftGrow();window.dispatchEvent(new Event('miniroom-wallet-changed'));
    notice('복층이 '+result.loft.cells.length*expansionFor(target).blockPyeong+'평으로 넓어졌어요. 새 바닥은 비어 있어요.');
  }
  bindTapButton($('loftGrowCancel'),closeLoftGrow);
  // ---- 계단 옮기기 (from 복층 넓히기, or from 줄이기 when the stair is in the way): every open edge of the loft where a
  // stair can come down is outlined on the floor; ◀ ▶ or a tap picks one, the panel says what blocks a place, and the
  // move is free. 닫기 goes back to where it was opened from.
  let stairMove=null,stairBusy=false;
  const sameStair=(a,b)=>!!a&&!!b&&a.x===b.x&&a.y===b.y&&a.dir===b.dir;
  function openStairMove(back=null){
    const owned=roomLofts[room];
    if(!owned?.stair||stairMove||loftPlan||bagDraft)return;
    if(loftGrow)closeLoftGrow();
    setFloorView('all');
    const items=loftItems(),spot=s=>({...s,...M.stairBox(room,s),issue:M.stairIssue(room,owned.cells,s,items)});
    // Places along each edge a little more than a stair's width apart, so every outline reads on its own.
    const {w:bw,d:bd}=M.blockSize(room);
    const spots=M.stairSpots(room,owned.cells).filter(s=>sameStair(s,owned.stair)||(s.dir==='front'?(s.x%bw)%12===0:(s.y%bd)%8===0)).map(spot)
      .filter(s=>sameStair(s,owned.stair)||!s.issue); // only places where the whole stair fits the floor, clear of furniture, with room to step on
    let home=spots.findIndex(s=>sameStair(s,owned.stair));
    if(home<0){spots.unshift({...spot(owned.stair),issue:''});home=0}
    stairMove={room,spots,at:home,home,back};
    select();document.body.classList.add('moving-stair');$('stairPanel').hidden=false;showStairMove();
  }
  function showStairMove(){
    const S=stairMove,owned=roomLofts[S.room],spot=S.spots[S.at],moved=S.at!==S.home;
    M.setLoft(S.room,{cells:owned.cells,stair:spot},{valid:!spot.issue,
      stairs:{choices:S.spots.map(s=>({x0:s.x0,x1:s.x1,y0:s.y0,y1:s.y1,free:!s.issue})),home:moved?S.spots[S.home]:null}});
    paintFrame();
    $('stairPlace').textContent=(S.at+1)+' / '+S.spots.length;
    const note=$('stairNote');
    note.textContent=spot.issue||(moved?'이 자리로 옮길 수 있어요. 코인은 들지 않아요.':S.spots.length>1?'지금 계단 자리예요. ◀ ▶나 분홍 자리를 눌러 옮길 곳을 고르세요.':'지금은 계단을 옮길 수 있는 다른 자리가 없어요.');
    note.classList.toggle('bad',!!spot.issue);
    $('stairPrev').disabled=$('stairNext').disabled=stairBusy||S.spots.length<2;
    $('stairSave').disabled=stairBusy||!moved||!!spot.issue;
    $('stairCancel').textContent=moved?'취소':'닫기';
  }
  function pickStairSpot(i){if(!stairMove||stairBusy||i<0)return;stairMove.at=i;showStairMove()}
  function stepStair(step){const S=stairMove;if(!S||stairBusy)return;S.at=(S.at+step+S.spots.length)%S.spots.length;showStairMove()}
  function closeStairMove(quiet=false){
    const S=stairMove;if(!S||stairBusy)return;
    stairMove=null;document.body.classList.remove('moving-stair');$('stairPanel').hidden=true;
    M.setLoft(S.room,roomLofts[S.room]||null);if(S.room===room){paintFrame();refresh()}
    if(quiet||S.room!==room)return;
    if(S.back==='grow')openLoftGrow();
    else if(S.back?.mode==='shrink'){
      openExpansion();setSizeMode('shrink');
      if(shrinkPlan&&S.back.layer==='loft'&&roomLofts[room]){shrinkPlan={room,layer:'loft',chosen:null};showShrink()}
    }
  }
  async function saveStair(){
    const S=stairMove;if(!S||stairBusy)return;
    const spot=S.spots[S.at],owned=roomLofts[S.room];
    if(S.at===S.home||spot.issue)return;
    stairBusy=true;$('stairCancel').disabled=true;showStairMove();
    let result=null,error='',changed=null;
    try{
      const response=await fetch('/api/members/loft-stair',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},
        body:JSON.stringify({owner:accountData.user.id,room:S.room,stair:{x:spot.x,y:spot.y,dir:spot.dir},from:{x:owned.stair.x,y:owned.stair.y,dir:owned.stair.dir}}),
        signal:AbortSignal.timeout(10000)});
      const body=await response.json().catch(()=>({}));
      if(response.ok)result=body;else{error=body.error||'계단을 옮기지 못했어요. 다시 시도해 주세요.';if(body.code==='stair-changed'&&body.loft)changed=body.loft}
    }catch{error='옮겼는지 확인하지 못했어요. 다시 눌러도 한 번만 옮겨져요.'}
    stairBusy=false;$('stairCancel').disabled=false;
    if(changed){roomLofts[S.room]=changed;const back=S.back;closeStairMove(true);openStairMove(back);notice(error);return}
    if(!result){if(stairMove)showStairMove();notice(error);return}
    roomLofts[S.room]=result.loft;
    S.home=S.at;closeStairMove();
    notice('계단을 옮겼어요. 원래 계단 자리에는 이제 가구를 놓을 수 있어요.');
  }
  bindTapButton($('loftDesign'),()=>{
    if(!loftGrow||growBusy)return;
    const dialog=$('finishPicker'),part=$('loftPart'),color=$('finishVariant'),current=M.loftFinish(room);
    $('finishTitle').textContent='복층 디자인';
    $('loftPartField').hidden=false;part.value='all';
    color.replaceChildren(...Object.entries(M.loftSets).map(([id,set])=>new Option(set.name,id)));
    const finish=id=>part.value==='all'?{floor:id,stair:id,rail:id}:{[part.value]:id};
    color.onchange=()=>M.loftSwatch($('finishSample'),{...current,...finish(color.value)},part.value==='all'?null:part.value);
    part.onchange=()=>{
      color.value=current[part.value==='all'?'floor':part.value];
      color.onchange();
    };
    part.onchange();
    const apply=id=>{
      if(applyLoftFinish(finish(id))){dialog.close();showLoftGrow();notice('복층 마감을 적용했어요.')}
    };
    $('finishApply').onclick=()=>apply(color.value);
    $('finishReset').onclick=()=>apply('wood');
    dialog.showModal();
  });
  bindTapButton($('loftStairMove'),()=>openStairMove('grow'));
  bindTapButton($('stairPrev'),()=>stepStair(-1));
  bindTapButton($('stairNext'),()=>stepStair(1));
  bindTapButton($('stairCancel'),()=>{const S=stairMove;if(!S||stairBusy)return;if(S.at!==S.home){S.at=S.home;showStairMove()}else closeStairMove()});
  bindTapButton($('stairSave'),()=>void saveStair());
  bindTapButton($('loftGrowBuy'),()=>void buyLoftGrow());
  bindTapButton($('overviewLoft'),()=>roomLofts[room]?openLoftGrow():openLoft());
  bindTapButton($('loftPrev'),()=>moveStair(-1));
  bindTapButton($('loftNext'),()=>moveStair(1));
  bindTapButton($('loftCancel'),closeLoft);
  bindTapButton($('loftBuy'),()=>void buyLoft());
  bindTapButton($('overviewExpand'),openExpansion);
  bindTapButton($('expandCancel'),cancelExpansion);
  bindTapButton($('expandBuy'),()=>void (shrinkPlan?confirmShrink():buyExpansion()));
  function placementIssue(o,items){
    if(M.wallDraggable(o)&&(!M.fitsFloor(room,o)||o.lv===2&&!M.fitsLoft(room,o)))return M.isWallLight(o)?'이 자리에는 벽 조명을 놓을 수 없어요.':'이 자리에는 시계를 걸 수 없어요.';
    if((M.products[o.k].behaviorKey||o.k)==='robot_vacuum'&&M.robotCrossesStep(room,o))return '청소기나 앞쪽 이동 경로가 단차에 걸려요.';
    if(M.loftObstacle(room,o))return '계단 자리에는 놓을 수 없어요';
    if(M.hitsLoftDeck(room,o))return '복층 아래에는 키 큰 가구를 놓을 수 없어요';
    const blocker=M.placementBlocker(o,items,room);
    return blocker?M.products[blocker.k].n+' · 겹쳐서 놓을 수 없어요':'';
  }
  function findSpace(o,report=true,tryOtherWall=true){
    M.clamp(room,o);
    const items=visibleItems();
    // A low open drawer can fit on the floor while its entire lid is hidden by a tower.
    const drawer=M.products[o.k].washerStyle==='drawer';
    const smallSensor=M.products[o.k].catalogFamily==='센서';
    const checkView=drawer||smallSensor;
    function visibleAt(candidate){
      const order=M.sorted(room,[...items,candidate]),loc=M.place(room,tone,candidate);
      if(smallSensor){
        let solid=0,visible=0;
        for(let y=1;y<loc.s.h;y+=2)for(let x=1;x<loc.s.w;x+=2){
          const px=candidate.f?loc.s.w-1-x:x;
          if(loc.s.pixels[(y*loc.s.w+px)*4+3]<=10)continue;
          solid++;
          if(M.hits(room,tone,order,loc.x+x,loc.y+y)[0]===candidate)visible++;
        }
        return solid>0&&visible>=solid*.8;
      }
      return [0.38,0.5,0.62].every(fraction=>
        M.hits(room,tone,order,loc.x+loc.s.w*fraction,loc.y+loc.s.h*.42)[0]===candidate);
    }
    M.settleOnFurniture(room,o,items);
    if(!placementIssue(o,items)&&(!checkView||visibleAt(o)))return true;
    const {W,D}=M.roomData(room),{w,d}=M.dims(o),wall=M.isWall(o);
    const probe={...o},viewSpots=[];let best=null,distance=Infinity;
    for(let y=0;y<=(wall&&!o.f?0:D-d);y++)for(let x=0;x<=(wall&&o.f?0:W-w);x++){
      const score=(x-o.x)**2+(y-o.y)**2;
      if(!checkView&&score>=distance)continue;
      probe.x=x;probe.y=y;M.clamp(room,probe);
      if(probe.x!==x||probe.y!==y)continue;
      M.settleOnFurniture(room,probe,items);
      if(placementIssue(probe,items))continue;
      if(checkView)viewSpots.push({x,y,score});
      if(score<distance){best={x,y};distance=score}
    }
    if(!best&&tryOtherWall&&RoomShop.goods[o.k]?.category==='시계'){
      const other={...o,f:o.f?0:1,turn:o.f?0:3,x:o.y,y:o.x};
      if(findSpace(other,false,false)){Object.assign(o,other);return true}
    }
    if(!best){if(report)notice('자리가 부족해요. 다른 제품을 옮겨 공간을 만들어 주세요.');return false}
    if(checkView){
      viewSpots.sort((a,b)=>a.score-b.score);
      for(const spot of viewSpots){
        probe.x=spot.x;probe.y=spot.y;M.settleOnFurniture(room,probe,items);
        if(visibleAt(probe)){best={x:spot.x,y:spot.y};break}
      }
    }
    Object.assign(o,best);M.settleOnFurniture(room,o,items);return true;
  }
  // Objects stay on the furniture under them, or drop to the floor when it is gone.
  function resettle(){
    const items=list();
    for(const o of items)if(M.restsOnFurniture(M.products[o.k]))M.settleOnFurniture(room,o,items);
  }
  // Build the entire destination before changing any saved item.
  function planMove(item,dx,dy,pose=null){
    const next={...item,x:item.x+dx,y:item.y+dy,...pose};
    M.clamp(room,next);
    M.settleOnFurniture(room,next,ordered);
    const positions=new Map([[item,next]]);
    const riders=bagDraft?[]:M.restingOn(room,item,ordered);
    let issue='';
    for(const rider of riders){
      const x=rider.x+(next.x-item.x),y=rider.y+(next.y-item.y);
      const moved={...rider,x,y};
      if(pose?.lv)moved.lv=pose.lv;
      M.clamp(room,moved);
      if(moved.x!==x||moved.y!==y)issue='위에 올린 물건이 방 밖으로 나가요.';
      M.settleOnFurniture(room,moved,[next]);
      positions.set(rider,moved);
    }
    const destination=ordered.map(o=>positions.get(o)??o);
    for(const moved of positions.values()){
      issue=issue||placementIssue(moved,destination);
    }
    return {positions,issue};
  }
  function moveSelectedToOtherFloor(){
    if($('moveItemFloor').hidden||!selected||!list().includes(selected))return;
    const item=selected,lv=item.lv===2?1:2,label=lv===2?'복층':'1층';
    const fits=lv===2?M.fitsLoft:M.fitsFloor,{W,D}=M.roomData(room),{w,d}=M.dims(item);
    // Search outwards from the item's floor coordinates. Keep every candidate on the
    // actual deck, including items carried on a table, before trying collision checks.
    const group=[item,...M.restingOn(room,item,ordered)];
    function trySpot(x,y){
      const dx=x-item.x,dy=y-item.y;
      for(const member of group){
        const atX=member.x+dx,atY=member.y+dy,size=M.dims(member);
        if(atX<0||atY<0||atX+size.w>W||atY+size.d>D||!fits(room,member,atX,atY))return false;
      }
      const move=planMove(item,dx,dy,{lv});
      if(move.issue||move.positions.get(item).x!==x||move.positions.get(item).y!==y)return false;
      if(commitMove(move)){
        hist[room].at(-1).floorMoveId=item.id;
        setFloorView(lv===2?'loft':'ground',item);reveal();
        showStatusNotice($('stowNotice'),label+'으로 옮겼어요.');
      }
      return true;
    }
    for(let radius=0;radius<=Math.max(W,D);radius++){
      const left=Math.max(0,item.x-radius),right=Math.min(W-w,item.x+radius);
      const top=Math.max(0,item.y-radius),bottom=Math.min(D-d,item.y+radius);
      for(let y=top;y<=bottom;y++){
        if(Math.abs(y-item.y)===radius){
          for(let x=left;x<=right;x++)if(trySpot(x,y))return;
        }else{
          if(left===item.x-radius&&trySpot(left,y))return;
          if(right===item.x+radius&&trySpot(right,y))return;
        }
      }
    }
    showStatusNotice($('stowNotice'),label+'에 놓을 자리가 없어요.');
  }
  // Magnet snap, shared by new and placed items. The user picks the item and the side it
  // approaches; the snap only closes the last gap along that one axis. Units are floor grid
  // cells (one cell is about 2 screen pixels at the normal zoom). Tune sensitivity here:
  //   reach   - a gap this small or smaller pulls the item flush
  //   release - once snapped, the item stays put until the gap grows past this
  //   overlap - how far (share of the moving item's size, at most maxOverlap cells) a finger
  //             may push into the other item and still land on the side it came from
  const SNAP={reach:3,release:6,overlap:.5,maxOverlap:6};
  // Items that would block this one if they overlapped: same floor layer and height range.
  // Match the ends too when joining pieces in a row. Other furniture can still slide along an edge.
  function joinGroup(o){
    if(RoomShop.goods[o.k]?.category==='러그')return 'rug';
    if(['art_03a','art_03b','art_03c','desk'].includes(o.k))return 'desk';
    if(['art_05a','art_05b','bed'].includes(o.k))return 'bed';
    if(o.k==='art_01b'||o.k==='art_07b')return o.k;
  }
  function snapTargets(item){
    const product=M.products[item.k];
    if(!product.layer){
      if(joinGroup(item)!=='rug')return [];
      return ordered.filter(p=>p!==item&&(item.id==null||item.id!==p.id)&&joinGroup(p)==='rug'
        &&(p.lv===2)===(item.lv===2)&&M.elevation(room,item)===M.elevation(room,p));
    }
    if(M.isWall(item))return [];
    const riders=new Set(bagDraft?[]:M.restingOn(room,item,ordered));
    return ordered.filter(p=>{
      if(p===item||(item.id!=null&&p.id===item.id)||riders.has(p))return false;
      if(M.isWall(p)||ProductCatalog.componentOnly(p.k))return false;
      // Centre the mover on the other item: if they would clash there, the other item is a neighbour to close on.
      const a=M.dims(item),b=M.dims(p),probe={...item,x:p.x+Math.floor((b.w-a.w)/2),y:p.y+Math.floor((b.d-a.d)/2)};
      M.settleOnFurniture(room,probe,ordered);
      return M.placementBlocker(probe,[p],room)===p;
    });
  }
  // Every side of a nearby item the mover can close on, from its dragged spot `at`.
  // Sides are the bodies the art really covers (M.body), so transparent margins leave no gap.
  // `from` is where the mover last stood clear of the others: a finger that has
  // crossed into an item still lands on the side it came from, never the far side.
  function snapSides(at,from,targets,sticky){
    const a=M.body(at),f=M.body(from),found=[];
    for(const p of targets){
      const b=M.body(p);
      const besideY=Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)>.5;
      const besideX=Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)>.5;
      for(const [side,axis,contact,cameFrom,beside,size,toward] of [
        ['left','x',at.x+b.x0-a.x1,f.x1<=b.x0+.5,besideY,a.x1-a.x0,1],
        ['right','x',at.x+b.x1-a.x0,f.x0>=b.x1-.5,besideY,a.x1-a.x0,-1],
        ['back','y',at.y+b.y0-a.y1,f.y1<=b.y0+.5,besideX,a.y1-a.y0,1],
        ['front','y',at.y+b.y1-a.y0,f.y0>=b.y1-.5,besideX,a.y1-a.y0,-1]]){
        if(!beside)continue;
        // Grid cells are whole; a half cell left over leans into the neighbour rather than leaving a gap.
        const to=toward*Math.round(toward*contact);
        const gap=(contact-at[axis])*toward,held=sticky&&sticky.target===p&&sticky.side===side;
        const into=Math.min(SNAP.maxOverlap,size*SNAP.overlap);
        if(gap>=0?gap<=(held?SNAP.release:SNAP.reach):cameFrom&&-gap<=into)
          found.push({target:p,side,axis,to,cost:Math.abs(gap)-(held?.5:0)});
      }
    }
    return found.sort((a,b)=>a.cost-b.cost);
  }
  function snapMove(g,dx,dy,wall=null){
    const item=g.o,free=planMove(item,Math.round(dx),Math.round(dy),wall);
    const onTop=M.tabletopDrop(room,item,ordered,dx,dy);
    const destination=free.positions.get(item);
    if(onTop){
      // The lamp's grab point is often near the edge of the small tabletop.
      // Centre it on first drop, then let the user fine-tune it on the shelf.
      if(RoomShop.goods[onTop.support.k]?.bedside&&M.products[item.k].modelCode==='GKW-MD082'&&
          !M.restingOn(room,onTop.support,ordered).includes(item)){
        const table=M.dims(onTop.support),lamp=M.dims(item);
        const x=onTop.support.x+Math.round((table.w-lamp.w)/2),y=onTop.support.y+Math.round((table.d-lamp.d)/2);
        const centered=planMove(item,x-item.x,y-item.y);
        if(!centered.issue){g.snap=null;return centered}
      }
      const move=M.surfaceUnder(room,destination,ordered)?.item===onTop.support&&!free.issue
        ? free : planMove(item,onTop.x-item.x,onTop.y-item.y);
      if(M.surfaceUnder(room,move.positions.get(item),ordered)?.item===onTop.support){
        g.snap=null;return move;
      }
    }
    if(!free.issue&&M.surfaceUnder(room,destination,ordered)){
      g.snap=null;return free;
    }
    const at={...item,x:item.x+dx,y:item.y+dy};M.clamp(room,at);
    const targets=g.snapTargets??=snapTargets(item);
    const from=g.lastValid?.positions.get(item)||item;
    for(const s of snapSides(at,from,targets,g.snap)){
      const x=s.axis==='x'?s.to:at.x,y=s.axis==='y'?s.to:at.y;
      const group=joinGroup(item);
      if(group&&group===joinGroup(s.target)){
        const along=s.axis==='x'?'y':'x',span=along==='y'?'d':'w';
        const start=s.target[along],end=start+M.dims(s.target)[span]-M.dims(item)[span];
        const aligned=Math.abs(at[along]-start)<=Math.abs(at[along]-end)?start:end;
        // Allow deliberate offsets along a joined edge. A smaller release margin keeps
        // the alignment steady under a fingertip while still letting a row slide.
        const held=g.snap?.target===s.target&&g.snap.side===s.side&&g.snap.aligned===aligned;
        if(Math.abs(at[along]-aligned)<=(held?3:2)){
          const pos={x,y,[along]:aligned},move=planMove(item,pos.x-item.x,pos.y-item.y);
          const result=move.positions.get(item);
          if(!move.issue&&result.x===pos.x&&result.y===pos.y){g.snap={...s,aligned};return move}
        }
      }
      const move=planMove(item,x-item.x,y-item.y),end=move.positions.get(item);
      if(move.issue||end.x!==x||end.y!==y)continue;
      g.snap=s;return move;
    }
    g.snap=null;return free;
  }
  function commitMove(move){
    const before=bagDraft?null:JSON.stringify(list());
    const originals=new Map();
    for(const [item,next] of move.positions){
      originals.set(item,{...item});
      Object.assign(item,next);delete item.rotationOrigin;
    }
    if(bagDraft)return;
    if(save({retryable:true})){checkpoint(before);return true}
    for(const [item,original] of originals){
      if(!('e' in original))delete item.e;
      if(!('lv' in original))delete item.lv;
      if(!('mount' in original))delete item.mount;
      Object.assign(item,original);
    }
    notice('저장하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  function edit(change){
    if(!selected)return;
    const candidate={...selected};change(candidate);M.clamp(room,candidate);
    M.settleOnFurniture(room,candidate,ordered);
    const issue=placementIssue(candidate,ordered);
    if(issue){notice(issue);return}
    if(JSON.stringify(selected)===JSON.stringify(candidate))return;
    if(!bagDraft)checkpoint();delete selected.rotationOrigin;Object.assign(selected,candidate);resettle();
    overlap=[];if(!bagDraft)save();refresh();reveal();
  }
  const rotate=step=>edit(o=>M.turnTo(room,o,M.isWall(o)?(o.f?0:3):M.heading(o)+step));
  function toggleBulbMount(){
    const bulb=bagDraft||selected;
    if(readOnly||!life?.editing()||gesture||!M.isBulb(bulb))return;
    const next={...bulb};
    if(M.isWall(bulb)){
      next.mount=undefined;next.e=0;
      if(bulb.f)next.x=4;else next.y=4;
      if(!findSpace(next))return;
    }else{
      next.mount='wall';next.e=24;
      next.f=Number(bulb.x<bulb.y);next.turn=next.f?3:0;
      if(!findSpace(next,false)){
        next.f=1-next.f;next.turn=next.f?3:0;next.x=bulb.x;next.y=bulb.y;next.e=24;
        if(!findSpace(next))return;
      }
    }
    commitMove({positions:new Map([[bulb,next]])});
    refresh();reveal();
  }
  bindTapButton($('mountBulb'),toggleBulbMount);
  bindTapButton($('bagMountBulb'),toggleBulbMount);
  $('selectedVariant').onchange=event=>{
    const color=event.target.value;
    if(readOnly||!life?.editing()||!selected||bagDraft||!Object.hasOwn(RoomShop.goods[selected.k]?.variants||{},color))return;
    if((selected.variant||'base')===color)return;
    const before=JSON.stringify(list()),previous=selected.variant;
    selected.variant=color;
    if(save({retryable:true}))checkpoint(before);
    else{
      if(previous===undefined)delete selected.variant;else selected.variant=previous;
      notice('색상을 저장하지 못했어요.');
    }
    refresh();
  };
  const flip=()=>rotate(1);
  bindTapButton($('ccw'),()=>rotate(-1));
  // Edit mode → bed → 침구: put any bought bedding on this bed for free (undo works like a turn).
  $('bedding').onclick=()=>{
    if(selected?.k!=='bed'||!life)return;
    const dialog=$('beddingPicker'),host=$('beddingChoices'),bed=selected;
    host.replaceChildren();
    for(const key of [null,...life.ownedBedding().filter(k=>Object.hasOwn(RoomShop.bedding,k))]){
      const li=document.createElement('li'),button=document.createElement('button'),pic=document.createElement('canvas');
      pic.width=72;pic.height=58;pic.setAttribute('aria-hidden','true');M.thumbnail(pic,'bed',tone,key?{f:0,bedding:key}:{f:0});
      const on=(bed.bedding||null)===key;
      button.append(pic,document.createTextNode(key?RoomShop.bedding[key].name:'기본 이불'));
      button.setAttribute('aria-pressed',String(on));button.dataset.bedding=key||'';
      button.onclick=()=>{dialog.close();if(!on)edit(o=>{o.bedding=key||undefined})}; // undefined, not delete: edit() merges with Object.assign
      li.append(button);host.append(li);
    }
    dialog.showModal();
  };
  $('aim').onclick=()=>edit(o=>{const next=M.facingScreen(o,ordered);if(next!=null)M.turnTo(room,o,next)});
  function height(n){
    if(M.isWall(selected)||M.adjustableHeight(selected&&M.products[selected.k]))edit(o=>o.e=Math.max(-M.products[o.k].elev,(o.e??0)+n));
  }
  function remove(){
    if(!selected||bagDraft||readOnly)return;
    const previous=list();
    if(!previous.includes(selected))return;
    const heights=new Map(previous.map(o=>[o,o.e])),before=JSON.stringify(previous);
    layouts[room]=previous.filter(o=>o!==selected);resettle();
    if(!save({retryable:true})){
      for(const [o,e] of heights)o.e=e;
      layouts[room]=previous;notice('저장하지 못했어요. 잠시 후 다시 시도해 주세요.');return;
    }
    checkpoint(before);
    if(life&&!selected.exhibit)showStatusNotice($('stowNotice'),'수납했어요. 되돌리기로 복원할 수 있어요.');
    select();refresh();
  }
  function undo(){
    const previous=hist[room].at(-1);if(!previous)return;
    const restored=JSON.parse(previous.before);
    if(space==='my'&&restored.some(o=>{const r=placedRoom(o.deviceId);return r&&r!==room})){
      notice('다른 방에 놓인 기기를 먼저 수납해 주세요.');return;
    }
    if((space==='my'||space==='dream')&&life&&!life.canRestore({...layouts,[room]:restored})){
      notice('다른 방에 놓인 물건을 먼저 수납해 주세요.');return;
    }
    const current=list(),wasWood=woodRooms.has(room);
    layouts[room]=restored;
    if(previous.returnedItem)stash.push(previous.returnedItem);
    if(previous.wood)woodRooms.add(room);else woodRooms.delete(room);
    if(!save({retryable:true})){
      layouts[room]=current;
      if(previous.returnedItem)stash.pop();
      if(wasWood)woodRooms.add(room);else woodRooms.delete(room);
      notice('되돌리기를 저장하지 못했어요. 다시 시도해 주세요.');return;
    }
    showStatusNotice($('stowNotice'),'');
    hist[room].pop();
    const moved=previous.floorMoveId!=null&&restored.find(o=>o.id===previous.floorMoveId);
    if(moved&&roomLofts[room]){
      setFloorView(moved.lv===2?'loft':'ground',moved);reveal();
    }else{select();refresh()}
  }
  const pointers=new Map();let gesture=null;
  function pinchData(){
    const [a,b]=[...pointers.values()];
    return {mid:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},dist:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
  }
  view.onpointerdown=e=>{
    if(!ready||e.button!==0)return;
    if(!$('keyboardTarget').hidden)clearBrowseSelection();
    const p=local(e.clientX,e.clientY);
    view.setPointerCapture(e.pointerId);pointers.set(e.pointerId,p);view.classList.add('busy');
    if(pointers.size===2){
      const {mid,dist}=pinchData();
      gesture={type:'pinch',dist,anchor:native(mid),zoom:camera.zoom};
      $('placementHint').textContent='';paintFrame();return;
    }
    if(pointers.size!==1)return;
    const editTouch=personalRoom&&life?.editing()&&e.pointerType==='touch'&&!expansionPlan&&!loftPlan&&!loftGrow&&!stairMove;
    const bounds=e.pointerType==='touch'?cv.getBoundingClientRect():null;
    const scale=bounds?bounds.width/cv.width:camera.k;
    const n=bounds?{x:(e.clientX-bounds.left)/scale,y:(e.clientY-bounds.top)/scale}:native(p);
    // Only what the floor view shows can be picked (things on a hidden or switched-off loft cannot).
    const pickable=o=>(o.lv!==2||M.loftOf(room))&&(floorView==='all'||(floorView==='loft')===(o.lv===2));
    const stack=M.hits(room,tone,displayed,n.x,n.y).filter(pickable);
    // 배치 편집: a tap on the stair (with nothing standing in front of it) opens 계단 이동.
    if(life?.editing()&&!bagDraft&&!stack.length&&!expansionPlan&&!loftPlan&&!loftGrow&&!stairMove&&roomLofts[room]?.stair&&M.stairAt(room,n.x,n.y)){
      gesture={type:'pan',p,x:camera.x,y:camera.y,k:camera.k,stair:true};return;
    }
    if(editTouch&&!stack.length){
      const grabMarginCssPx=8;
      const near=M.nearbyTarget(room,tone,displayed,n.x,n.y,grabMarginCssPx/scale,null,true);
      if(near&&pickable(near))stack.push(near);
    }
    const visiting=life&&!life.editing(),finger=visiting&&e.pointerType==='touch';
    if(expansionPlan||loftPlan||loftGrow||stairMove){gesture={type:'pan',p,x:camera.x,y:camera.y,k:camera.k};return}
    if(document.body.classList.contains('room-overview')&&!life?.editing()){
      // A short tap on an appliance in the full view still sends the cat to it; dragging pans.
      if(finger&&!life.isLamp(stack[0])&&!life.isSwitch(stack[0])&&(!stack.length||!M.products[stack[0].k].layer)){
        const near=M.nearbyTarget(room,tone,displayed,n.x,n.y,10/camera.k,life.interactive);
        if(near)stack.unshift(near);
      }
      const hit=stack[0]&&(displayed===ordered?stack[0]:ordered.find(o=>o.id===stack[0].id));
      const o=hit;
      gesture={type:'overview',p,o,started:performance.now(),slop:finger?10:4,x:camera.x,y:camera.y,k:camera.k};return;
    }
    if(finger&&(!stack.length||!M.products[stack[0].k].layer)){
      const near=M.nearbyTarget(room,tone,displayed,n.x,n.y,10/camera.k,life.interactive);
      if(near)stack.unshift(near);
    }
    if(displayed!==ordered)for(let i=0;i<stack.length;i++)stack[i]=ordered.find(o=>o.id===stack[i].id);
    // Touch editing grabs the visible foreground. Other inputs keep explicit overlap selection.
    let o=stack[0];
    if(!editTouch&&overlap.length>1&&stack.includes(selected))o=selected;
    if(bagDraft)o=(editTouch?o===bagDraft:stack.includes(bagDraft))?bagDraft:null;
    gesture=visiting?{type:'visit',p,o,started:performance.now(),slop:finger?10:4,x:camera.x,y:camera.y,k:camera.k}:o?{type:'move',o,stack,p,k:camera.k}:
      {type:'pan',p,x:camera.x,y:camera.y,k:camera.k};
  };
  view.onpointermove=e=>{
    if(!pointers.has(e.pointerId)||!gesture)return;
    const p=local(e.clientX,e.clientY);pointers.set(e.pointerId,p);
    if(gesture.type==='pinch'){
      if(pointers.size<2)return;
      const {mid,dist}=pinchData();zoomAt(gesture.zoom*dist/gesture.dist,mid,gesture.anchor);return;
    }
    const g=gesture,dx=p.x-g.p.x,dy=p.y-g.p.y;
    if(!g.moved&&Math.hypot(dx,dy)<(g.slop??4))return;
    g.moved=true;
    if(g.type==='pan'||g.type==='visit'||g.type==='overview'){camera.x=g.x-dx/g.k;camera.y=g.y-dy/g.k;fit();return}
    previewMove(g,dx,dy);
  };
  function previewMove(g,dx,dy){
    const mx=dx/g.k,my=dy/g.k;
    const movingOnWall=M.wallDraggable(g.o);
    let wx=(mx/2+my)/2,wy=(my-mx/2)/2,wall=null;
    if(movingOnWall){
      wall=M.wallLightPosition(room,g.o,mx,my);
    }else if(M.isWall(g.o)){
      // A wall piece follows the finger along its wall. Where the finger passes the corner it lands on the other
      // wall: screen x runs right along the back wall (f 0) and left along the side wall (f 1).
      const o=g.o,here=M.dims(o),length=M.products[o.k].w;
      const side=(o.f?-2*(o.y+here.d/2):2*(o.x+here.w/2))+mx<0?1:0;
      if(side===(o.f?1:0)){
        if(o.f){wy=(-2*mx+my)/5;wx=0}else{wx=(2*mx+my)/5;wy=0}
      }else{
        const across=(o.f?-2*(o.y+here.d/2):2*(o.x+here.w/2))+mx;
        if(side){wx=-o.x;wy=-across/2-length/2-o.y}else{wx=across/2-length/2-o.x;wy=-o.y}
        wall={f:side,turn:side?3:0};
      }
    }
    g.move=movingOnWall?planMove(g.o,0,0,wall):snapMove(g,wx,wy,wall);
    const near=g.snap&&M.products[g.snap.target.k];
    const message=g.move.issue||(near?(near.catalogFamily||near.n)+'에 붙여요':'');
    if(!g.move.issue)g.lastValid=g.move;
    const hint=$('placementHint');
    if(hint.textContent!==message)hint.textContent=message;
    hint.classList.toggle('snap',!g.move.issue&&!!g.snap);
    select(g.o);paintFrame();
  }
  function finish(e,cancelled){
    if(!pointers.has(e.pointerId))return;
    pointers.delete(e.pointerId);
    if(gesture?.type==='pinch'){if(pointers.size>=2)return;gesture=null}
    const g=gesture;
    if(g?.type==='move'&&g.moved&&!cancelled){
      const p=local(e.clientX,e.clientY);previewMove(g,p.x-g.p.x,p.y-g.p.y);
    }
    gesture=null;$('placementHint').textContent='';
    if(g?.type==='overview'&&!cancelled&&!g.moved&&performance.now()-g.started<=450&&life&&!life.editing()){
      const end=local(e.clientX,e.clientY);
      if(Math.hypot(end.x-g.p.x,end.y-g.p.y)<g.slop){
        if(g.o)life.tap(g.o);
        else if(!life.idle())life.tap(null);
      }
    }
    if(g?.type==='visit'&&!cancelled&&!g.moved){
      const end=local(e.clientX,e.clientY);
      if(Math.hypot(end.x-g.p.x,end.y-g.p.y)<g.slop){
        const at=native(end);
        const outside=()=>at.x<0||at.y<0||at.x>=cv.width||at.y>=cv.height||
          ctx.getImageData(Math.floor(at.x),Math.floor(at.y),1,1).data[3]===0;
        if(personalRoom&&!readOnly&&!g.o&&!selected&&life.idle()&&performance.now()-g.started<=450&&outside())openOverview();
        else life.tap(g.o);
      }
    }
    else if(g?.type==='move'){
      if(!cancelled&&g.moved){
        const end=g.lastValid?.positions.get(g.o);
        if(end&&(end.x!==g.o.x||end.y!==g.o.y||end.f!==g.o.f||end.e!==g.o.e))commitMove(g.lastValid);
        if(g.move.issue)notice('마지막으로 놓을 수 있던 자리에 두었어요.');
        select(g.o);
      }else if(!cancelled&&!bagDraft)select(g.stack[0],g.stack);
    }else if(g?.type==='pan'&&g.stair&&!g.moved&&!cancelled){
      select();openStairMove('edit');
    }else if(g?.type==='pan'&&!g.moved&&!cancelled&&stairMove){
      const n=native(local(e.clientX,e.clientY));pickStairSpot(M.stairChoiceAt(room,n.x,n.y));
    }else if(g?.type==='pan'&&!g.moved&&!cancelled&&loftGrow){
      const n=native(local(e.clientX,e.clientY));chooseLoftBlock(M.loftGrowthAt(room,n.x,n.y));
    }else if(g?.type==='pan'&&!g.moved&&!cancelled&&loftPlan){
      const n=native(local(e.clientX,e.clientY));chooseLoftStart(M.loftGrowthAt(room,n.x,n.y));
    }else if(g?.type==='pan'&&!g.moved&&!cancelled&&shrinkPlan){
      const n=native(local(e.clientX,e.clientY));chooseShrink(M.shrinkChoiceAt(room,n.x,n.y));
    }else if(g?.type==='pan'&&!g.moved&&!cancelled&&expansionPlan){
      const n=native(local(e.clientX,e.clientY));chooseBlock(M.expansionChoiceAt(room,n.x,n.y));
    }else if(g?.type==='pan'&&!g.moved&&!cancelled&&!bagDraft)select();
    if(!pointers.size)view.classList.remove('busy');
    refresh();
  }
  view.onpointerup=e=>finish(e,false);view.onpointercancel=e=>finish(e,true);
  view.onlostpointercapture=e=>{if(pointers.has(e.pointerId))finish(e,true)};
  view.addEventListener('wheel',e=>{
    e.preventDefault();
    if(e.shiftKey&&camera.zoom>1){camera.x+=e.deltaY/camera.k;fit()}
    else zoomAt(camera.zoom*Math.exp(-e.deltaY*.002),local(e.clientX,e.clientY));
  },{passive:false});
  $('in').onclick=()=>zoomAt(camera.zoom*1.45);$('out').onclick=()=>zoomAt(camera.zoom/1.45);
  let overviewCamera=null;
  let overviewFromHome=false;
  const visitHomeHref=()=>'/miniroom/home?'+new URLSearchParams({visit:visitId,space:visitSpace,
    ...(params.get('random')==='1'?{random:'1'}:{})});
  function overview(open){
    if(!ready||(open&&(bagDraft||gesture||$('overview').disabled)))return;
    if(open){
      overviewCamera={room,x:camera.x,y:camera.y,zoom:camera.zoom};
    }
    document.body.classList.toggle('room-overview',open);
    fitPhone();
    const button=$('overview');
    button.setAttribute('aria-pressed',String(open));
    button.title=open?(overviewFromHome?'미니홈피로 돌아가기':'전체 보기 닫기'):'전체 보기';
    button.setAttribute('aria-label',button.title);
    $('overviewTools').hidden=!open||!personalRoom;
    document.querySelector('.map-zoom').hidden=!open;
    if(!open&&overviewCamera?.room===room){
      const {x,y,zoom}=overviewCamera;Object.assign(camera,{x,y,zoom});fit();
    }else home();
    updateTools();
    if(!open){overviewCamera=null;overviewFromHome=false}
    button.focus({preventScroll:true});
  }
  function enterEditOverview(){
    window.restoreInventoryRoom();
    if(personalRoom&&!document.body.classList.contains('room-overview'))openOverview();
    return !personalRoom||document.body.classList.contains('room-overview');
  }
  function leaveEditOverview(){
    if(!document.body.classList.contains('room-overview'))return;
    const fromHome=overviewFromHome;
    overview(false);
    if(fromHome&&history.length===1)location.replace(fromHome);
    else if(history.state?.dotOverview||fromHome)history.back();
  }
  async function finishOverview(){
    for(const pointerId of pointers.keys())finish({pointerId},true);
    if($('routineBag').open)$('routineBag').close();
    if(bagDraft)finishBagPlacement(false);
    if(life?.editing()&&!await life.saveEditing()){
      if(!history.state?.dotOverview)history.pushState({...history.state,dotOverview:true},'');
      return;
    }
    drawerOpen(false);overview(false);
  }
  async function closeOverview(){
    if(gesture)return;
    if(visitSpace&&!history.state?.homeOverview){
      location.replace(visitHomeHref());return;
    }
    if(bagDraft){finishBagPlacement(false);return}
    if(life?.editing()&&!await life.saveEditing())return;
    if(overviewFromHome&&history.length===1){location.replace(overviewFromHome);return}
    if(history.state?.dotOverview||overviewFromHome){history.back();return}
    finishOverview();
  }
  function openOverview(){
    if(!ready||gesture||bagDraft||$('overview').disabled)return;
    if(personalRoom)history.pushState({...history.state,dotOverview:true},'');
    overview(true);
  }
  bindTapButton($('overview'),()=>document.body.classList.contains('room-overview')?closeOverview():openOverview());
  window.addEventListener('popstate',()=>{
    if(history.state?.dotOverview){if(!document.body.classList.contains('room-overview'))overview(true)}
    else if(document.body.classList.contains('room-overview'))finishOverview();
  });
  $('shareRoom').onclick=async()=>{
    const dialog=$('shareDialog'),input=$('shareLink'),copy=$('copyRoomLink'),native=$('nativeRoomShare'),settings=$('shareSettings');
    const status=$('shareStatus'),account=$('account-data'),layout=room;
    input.value='';input.hidden=copy.hidden=native.hidden=settings.hidden=true;
    status.textContent='방 공개 설정을 확인하고 있어요.';dialog.showModal();
    const request=++shareRequest;
    try{
      if(!account)throw Error('로그인한 내 방에서 방문 링크를 만들 수 있어요.');
      await roomStorage.whenSynced?.();
      const response=await fetch('/api/members/me',{cache:'no-store'});
      if(!response.ok)throw Error('공개 설정을 확인하지 못했어요. 다시 열어 주세요.');
      const {user}=await response.json();
      if(!dialog.open||request!==shareRequest)return;
      if(!user||user.id!==JSON.parse(account.textContent).user.id)throw Error('로그인한 계정을 다시 확인해 주세요.');
      if(space==='my'&&!user.myPublic){
        settings.hidden=false;status.textContent='내 마이룸이 비공개예요. 공유하려면 공개 설정에서 변경해 주세요.';return;
      }
      const url=new URL('/members',location.origin);
      url.search=new URLSearchParams({visit:user.id,space,layout});
      const title=user.nickname+'의 '+(space==='my'?'마이룸':'드림룸');
      input.value=url.href;input.hidden=copy.hidden=false;
      native.hidden=typeof navigator.share!=='function';status.textContent=title;
      copy.onclick=async()=>{
        try{await navigator.clipboard.writeText(url.href);status.textContent='방 방문 링크를 복사했어요.'}
        catch{input.focus();input.select();status.textContent='선택한 링크를 길게 눌러 복사해 주세요.'}
      };
      native.onclick=async()=>{
        try{await navigator.share({title,url:url.href})}
        catch(e){if(e.name!=='AbortError')status.textContent='링크를 복사해서 공유해 주세요.'}
      };
    }catch(e){if(dialog.open&&request===shareRequest)status.textContent=e.message}
  };
  let shareRequest=0;
  bindTapButton($('overviewAdd'),()=>life.openPlacementInventory());
  bindTapButton($('overviewEdit'),()=>{
    if(!gesture&&!bagDraft&&!$('editMode').disabled){
      if(life.editing())life.saveEditing();
      else $('editMode').click();
      view.focus({preventScroll:true});
    }
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&document.body.classList.contains('room-overview')&&!document.querySelector('dialog[open]')){
      e.preventDefault();e.stopImmediatePropagation();
      closeOverview();
    }
  },true);
  $('expand').onclick=()=>drawerOpen(!drawer.classList.contains('expanded'));
  let handleY;
  const handle=document.querySelector('.drawerHead');
  handle.addEventListener('touchstart',e=>handleY=e.touches[0].clientY,{passive:true});
  handle.addEventListener('touchend',e=>{const dy=(e.changedTouches[0].clientY-handleY)/previewScale;if(Math.abs(dy)>22)drawerOpen(dy<0)},{passive:true});
  bindTapButton($('flip'),flip);$('up').onclick=()=>height(1);$('down').onclick=()=>height(-1);
  $('pickAnother').onclick=()=>{
    select();refresh();
    $('expand').focus({preventScroll:true});
  };
  bindTapButton($('remove'),remove);bindTapButton($('undo'),undo);
  $('overlap').onclick=()=>{select(overlap[(overlap.indexOf(selected)+1)%overlap.length],overlap);refresh()};
  $('more').onclick=()=>$('menu').showModal();
  document.querySelectorAll('dialog .close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
  $('clear').onclick=()=>{checkpoint();layouts[room]=[];select();save();refresh();$('menu').close()};
  $('reset').onclick=()=>{checkpoint();layouts[room]=defaultLayout(room);$('menu').close();renderRoom();save()};
  $('shot').onclick=()=>{
    const c=document.createElement('canvas');c.width=cv.width*4;c.height=cv.height*4;
    const x=c.getContext('2d');x.scale(4,4);M.paint(x,room,tone,ordered,null,null,false,woodRooms.has(room));
    const url=c.toDataURL('image/png');$('exportImage').src=url;
    $('download').href=url;$('download').download='MY DOT ROOM '+room+' '+tone+'.png';
    $('menu').close();$('picture').showModal();
  };
  function downloadLayout(text,filename){
    const a=document.createElement('a'),url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
    a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  $('saveFile').onclick=()=>downloadLayout(record(),'dotroom.json');
  $('previousLayout').onclick=()=>{
    const backup=roomStorage.getItem(backupKey());
    if(backup)downloadLayout(backup,'dotroom-before-wood.json');
  };
  $('openFile').onclick=()=>$('layoutFile').click();
  $('layoutFile').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file)return;
    try{
      const raw=JSON.parse(await file.text());
      if(!valid(raw))throw Error();
      if(!confirm('이 파일의 방과 배치로 바꿀까요? 현재 배치는 방 메뉴에서 파일로 저장할 수 있어요.'))return;
      restore(raw);cleanLayouts();reconcileMyUnits();Object.values(hist).forEach(h=>h.length=0);storageOK=true;save();$('menu').close();renderRoom();
    }catch{notice('MY DOT ROOM 배치 JSON 파일을 확인해 주세요.')}
  };
  addEventListener('keydown',e=>{
    if((document.body.classList.contains('room-overview')&&!life?.editing())||(life&&!life.editing())||!ready||gesture||document.querySelector('dialog[open]')||e.target.tagName==='INPUT')return;
    if(bagDraft){
      if(e.key==='Escape'){e.preventDefault();finishBagPlacement(false);return}
      if(e.target!==view)return;
      if(e.key==='Enter'){e.preventDefault();finishBagPlacement(true);return}
      if(!e.key.startsWith('Arrow'))return;
    }
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo();return}
    if(!selected)return;
    const mv={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(mv){
      e.preventDefault();
      let [dx,dy]=mv;
      if(M.isWall(selected)){
        const step=dx+dy;dx=selected.f?0:step;dy=selected.f?step:0;
      }
      const move=planMove(selected,dx,dy),end=move.positions.get(selected);
      if(move.issue){notice(move.issue);return}
      if(end.x!==selected.x||end.y!==selected.y){commitMove(move);overlap=[];refresh();reveal()}
      return;
    }
    switch(e.key.toLowerCase()){
      case 'r':rotate(e.shiftKey?-1:1);break;case ']':height(1);break;case '[':height(-1);break;
      case 'delete':case 'backspace':e.preventDefault();remove();break;case 'escape':select();refresh();break;
    }
  });
  function logo(){
    const glyphs={M:['10001','11011','10101','10001','10001'],Y:['10001','01010','00100','00100','00100'],
    D:['11110','10001','10001','10001','11110'],O:['01110','10001','10001','10001','01110'],
    T:['11111','00100','00100','00100','00100'],R:['11110','10001','11110','10100','10010']};
    const c=$('logo');c.width=76;c.height=10;const x=c.getContext('2d');
    x.fillStyle='#ffc99e';[[5,0,2,1],[3,1,6,1],[2,2,8,1],[1,3,10,1],[2,4,8,5]].forEach(a=>x.fillRect(...a));
    x.clearRect(5,6,2,3);x.fillStyle='#fff1de';
    let left=15;for(const ch of 'MY DOT ROOM'){if(ch===' '){left+=3;continue}
      glyphs[ch].forEach((row,y)=>[...row].forEach((dot,i)=>{if(dot==='1')x.fillRect(left+i,2+y,1,1)}));left+=6}
    c.style.aspectRatio='76 / 10';
  }
  function roomSnapshot(){
    const [left,top,right,bottom]=roomBounds(room), shot=document.createElement('canvas');
    shot.width=right-left;shot.height=bottom-top;
    shot.getContext('2d').drawImage(cv,-left,-top);
    return shot.toDataURL();
  }
  // The home card's floor buttons (전체 / 1층 / 복층): with a loft, one picture for each view, like the full view.
  function floorShots(image){
    if(!M.loftOf(room))return null;
    const shots={all:image};
    for(const view of ['ground','loft']){M.setLoftView(room,view);paintFrame();shots[view]=roomSnapshot()}
    M.setLoftView(room,'all');paintFrame();
    return shots;
  }
  function rememberScene(image){
    const account=$('account-data');
    if(!account||!personalRoom||visitSpace)return;
    try{
      const owner=JSON.parse(account.textContent).user.id;
      sessionStorage.setItem('miniroom.poster.'+owner+'.'+space,JSON.stringify({owner,image,character:accountData?.user.sceneCharacter||'cat'}));
    }catch{/* The room still works when optional preview storage is full. */}
  }
  let getWeatherPlace;
  async function init(){
    logo();let raw=null;
    let catalogFailed=false,visited=null,visitFailure='';
    const loadVisit=visitSpace&&fetch('/api/members/room?'+new URLSearchParams({id:visitId,space:visitSpace}),{cache:'no-store'})
      .then(async response=>{
        const body=await response.json();
        if(!response.ok)throw Error(body.error||'방을 불러오지 못했어요.');
        visited=body;
      }).catch(error=>{visitFailure=error.message||'방을 불러오지 못했어요.'});
    try{
      const models=online&&ProductCatalog.loadModels().then(()=>ProductCatalog.loadRetiredSales()).catch(()=>{
        catalogFailed=true;storageOK=false;throw Error('catalog unavailable');
      });
      await Promise.all([models,M.load(activeRooms),loadVisit,visitSpace?null:M.useCharacter(accountData?.user.sceneCharacter),online&&ProductCatalog.loadBodies().catch(error=>{
        if(homePreview)throw error;
        notice('제품별 외형 정보를 불러오지 못해 기본 도트로 표시해요.');
      })]);
    }catch{
      entryError(catalogFailed?'제품 목록을 불러오지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.':'제품 이미지를 불러오지 못했어요. 다시 열어 주세요.');return;
    }
    if(online&&!homePreview){
      let checking=false;
      const refreshArt=async()=>{
        if(checking||document.hidden)return;checking=true;
        try{
          const r=await fetch('/api/catalog/ai-version',{signal:AbortSignal.timeout(8000)});
          if(r.ok&&(await r.json()).rev!==ProductCatalog.artVersion()){await ProductCatalog.loadModels();render()}
        }catch{/* Retry on the next visible interval. */}finally{checking=false}
      };
      setInterval(refreshArt,60000);document.addEventListener('visibilitychange',refreshArt);
    }
    if(visitSpace){
      if(!visited){entryError(visitFailure);return}
      try{await M.useCharacter(visited.owner.sceneCharacter)}
      catch{entryError('방 주인의 캐릭터를 불러오지 못했어요.');return}
      if(visited.floor)floorBlocks.A=visited.floor;
      if(visited.loft)roomLofts.A=visited.loft;
      document.body.classList.add('visit-room');
    }
    for(const [r,blocks] of Object.entries(floorBlocks))M.setExpansion(r,blocks);
    for(const [r,loft] of Object.entries(roomLofts))M.setLoft(r,loft);
    if(online){
      if(compareWashers){
        const link=$('washerShelf'),nextShelf=washerShelf===1?2:1,url=new URL(location.href);
        url.searchParams.set('shelf',String(nextShelf));
        link.href=url.href;link.textContent='비교 '+nextShelf+'관 보기';link.hidden=false;
      }
      if(!compareWashers){
        for(const item of Object.values(M.products)){
          if(item.washerStyle)item.photoUrl='/api/catalog/photo?'+new URLSearchParams({category:'세탁기',model:item.modelCode,v:'2'});
        }
      }
      const model=await import('./state.js');
      if(!homePreview){
        for(const k of [...model.state.collection,...Object.keys(RoomShop.switches)])ProductCatalog.restore(M.products,k);
      }
      if(space==='my'){
        await model.loadHome();
        if(model.homeSource!=='demo')storeKey+='.'+model.homeSource;
        if(model.homeSource==='unavailable')storageOK=false;
      }
      getWeatherPlace=()=>model.state.weatherPlace||'';
      if(!readOnly&&!homePreview)try{model.pruneRetiredCollection()}catch(e){storageOK=false;entryError(e.message);return}
      for(const k of [...Object.values(model.demoModels),...model.registeredAppliances().map(d=>d.k)]){
        if(ProductCatalog.hasModel(k))ProductCatalog.restore(M.products,k);
      }
      const conditions=space==='my'?await import('./routine-condition-editor.mjs'):null;
      life=createLivingRoom({roomBounds,model,applyFinish,currentFinish:group=>finishes[room]?.[group],getLayouts:()=>layouts,enterEditOverview,leaveEditOverview,conditions,showApplianceDrawer:()=>{cat='가전';sync();inventory()},space,compareWashers,M,$,list,placedRoom,activeRooms,id,room:()=>room,tone:()=>tone,notice,
        draw:paintFrame,refresh,inventory,changeRoom,focusPlacement,placeCollected,startBagPlacement,save,checkpoint,home,findSpace,select,drawerOpen,gestureActive:()=>!!gesture});
    }
    try{
      // A visited room is rebuilt from what the server shares; items the catalog no longer knows are left out.
      const visitedRaw=visited&&{room:'A',theme:visited.theme,finishes:{A:visited.finishes},layouts:{A:visited.items.filter(o=>ProductCatalog.restore(M.products,o.k)).map(o=>{
        const item={id:o.id,k:o.k,x:o.x,y:o.y,e:o.e||0,f:o.f?1:0,...(Array.isArray(o.links)?{links:o.links}:{})};
        if(o.variant)item.variant=o.variant;
        if(o.mount==='wall')item.mount=o.mount;
        if(o.lv===2)item.lv=2;
        if(o.turn!=null&&o.turn%2===item.f)item.turn=o.turn;
        return item;
      })}};
      const old=visitedRaw?JSON.stringify(visitedRaw):space==='example'?null:roomStorage.getItem(storeKey);
      if(old!==null){
        raw=JSON.parse(old);
        if(!valid(raw)||(raw.layoutVersion!=null&&raw.layoutVersion!==layoutVersion))throw Error();
        for(const k of raw.ownedFurniture||[])if(M.products[k]?.c==='가구')acquiredFurniture.add(k);
        for(const items of Object.values(raw.layouts))if(Array.isArray(items))rememberFurniture(items);
        if(raw.layoutVersion==null&&storageOK){
          // Write the original first. A failed backup must never overwrite the active layout.
          if(!readOnly&&roomStorage.getItem(backupKey())===null)roomStorage.setItem(backupKey(),old);
          if(!personalRoom)raw={room:'B',theme:raw.theme,layouts:{}};
        }
      }
      $('previousLayout').hidden=readOnly||roomStorage.getItem(backupKey())===null;
    }catch{
      if(!valid(raw))raw=null;
      storageOK=false;notice('기존 배치를 보존하기 위해 자동 저장을 멈췄어요.');
    }
    restore(raw);
    cleanLayouts();
    if(space==='my'&&raw){
      const before=record();
      reconcileMyUnits();
      if(storageOK&&before!==record()){
        try{
          const key=storeKey+'.before-unit-limit';
          if(roomStorage.getItem(key)===null)roomStorage.setItem(key,roomStorage.getItem(storeKey));
        }catch{storageOK=false;notice('기존 배치를 보관할 수 없어 자동 저장을 멈췄어요.')}
      }
    }
    if(homePreview){
      // The home card needs one still frame. Building the editor's drawer and controls
      // here also decodes thumbnails for products the visitor never sees.
      life.identifyDevices(list());
      sizeSceneCanvas();
      redraw();
      const model=await import('./state.js');
      const playEquipped=params.get('playEquipped')==='1';
      if(visited&&!playEquipped){
        const image=roomSnapshot();
        parent.postMessage({type:'miniroom-home-preview',space:visitSpace,image,views:floorShots(image),owner:visitId},location.origin);
        return;
      }
      let records=model.state.savedRoutines;
      const stored=model.state.equippedRoutines?.[space];
      if(!visited&&space==='dream'&&stored&&[stored].flat().some(ref=>ref.anchorId!=='dream-room')){
        records=await model.inventoryHome().then(home=>home.records,()=>records);
      }
      const equippedList=visited?visited.equippedRoutines.map(r=>({...r,templateId:r.share,anchorId:'friend-room'}))
        :model.equippedRecords(space,records);
      const options=equippedList.map(r=>({id:r.templateId,anchor:r.anchorId,name:r.name||r.templateId}));
      const equipped=options.at(-1);
      const equippedRecord=params.has('routineId')?equippedList.find(r=>r.templateId===params.get('routineId')&&r.anchorId===params.get('anchor')):equippedList.at(-1);
      if(playEquipped){
        const started=visited&&visitSpace==='my'?life.previewFriendMyRoom(equippedRecord)
          :space==='dream'&&await life.previewEquipped(visited&&equippedRecord
            ?{templateId:'dex-'+equippedRecord.dexId,anchorId:'dream-room'}:equippedRecord);
        if(started){
          const [left,top,right,bottom]=roomBounds(room);
          window.paintHomeRoutine=canvas=>{
            paintFrame();
            if(canvas.width!==right-left||canvas.height!==bottom-top){
              canvas.width=right-left;canvas.height=bottom-top;
            }
            const context=canvas.getContext('2d');
            context.clearRect(0,0,canvas.width,canvas.height);
            context.drawImage(cv,-left,-top);
          };
        }
        let devices=[];
        if(started&&visited&&visitSpace==='my'){
          const {routineProduct}=await import('./routine-templates.mjs');
          devices=equippedRecord.previewActions.filter(action=>list().some(item=>item.id===action.itemId))
            .map(action=>{
              const family=routineProduct(action);
              const mode=action.label.startsWith(family+' ')?action.label.slice(family.length+1):action.label;
              return family+' · '+mode;
            });
        }
        parent.postMessage({type:'miniroom-home-playback',started:!!started,devices},location.origin);
        return;
      }
      const units=space==='my'?model.inventoryAppliances():[...new Set(model.state.collection)]
        .filter(model.isCollectibleProduct)
        .reverse() // Later additions win when collection timestamps are equal or missing.
        .sort((a,b)=>(model.state.collectedAt?.[b]||0)-(model.state.collectedAt?.[a]||0))
        .map(k=>({k}));
      const placed=new Set(Object.values(layouts).flat().filter(o=>!o.exhibit && o.bundleId==null).map(o=>o.k));
      // Keep registration order within each group. Only the home preview is reordered.
      const preview=space==='my'?units.map(unit=>({unit,placed:!!placedRoom(unit.id)}))
        .sort((a,b)=>Number(b.placed)-Number(a.placed)).slice(0,2):
        units.slice(0,2).map(unit=>({unit,placed:placed.has(unit.k)}));
      const rows=preview.map(({unit,placed:isPlaced})=>{
        const item=ProductCatalog.restore(M.products,unit.k), pic=document.createElement('canvas');
        pic.width=48;pic.height=42;M.thumbnail(pic,unit.k,tone);
        const name=ProductCatalog.unitTitle(unit,item);
        const detail=space==='my'?'':isPlaced?'드림룸에 놓임':'인벤토리에 보관';
        return {key:unit.k,deviceId:unit.id,name,detail,collectedAt:model.state.collectedAt?.[unit.k],image:pic.toDataURL(),placed:isPlaced};
      });
      const image=roomSnapshot();
      rememberScene(image);
      parent.postMessage({type:'miniroom-home-preview',space,room,equipped,equippedOptions:options,weatherPlace:model.state.weatherPlace||'',image,views:floorShots(image),count:units.length,rows,unavailable:space==='my'&&model.homeSource==='unavailable'},location.origin);
      return;
    }
    if(personalRoom&&(params.has('room')||params.get('display')==='retro')){
      const requested=params.get('room')||(params.get('display')==='retro'?'C':null);
      if(activeRooms.includes(requested))room=requested;
      const url=new URL(location.href);url.searchParams.delete('room');url.searchParams.delete('display');
      history.replaceState(history.state,'',url);
    }
    if(online)fetch('/experience/qr',{method:'HEAD'}).then(r=>{$('visitorQR').hidden=!r.ok}).catch(()=>{});
    $('rooms').hidden=$('overviewRoom').hidden=activeRooms.length<2;
    for(const r of activeRooms.length>1?activeRooms:[]){
      const name=M.names[r];
      const option=document.createElement('button');option.dataset.room=r;option.textContent=name;
      bindTapButton(option,()=>{
        if(gesture||bagDraft||option.disabled||room===r)return;
        overviewCamera=null;changeRoom(r);
      });
      $('overviewRoom').append(option);
      const b=document.createElement('button');b.dataset.room=r;b.textContent=name;
      bindTapButton(b,()=>{
        if(!bagDraft&&!gesture)changeRoom(r);
      });$('rooms').append(b);
    }
    if(personalRoom&&life?.grantedFurniture.length)drawerCategories.push('가구');
    for(const c of drawerCategories){const b=document.createElement('button');b.dataset.cat=c;b.textContent=c;
      b.onclick=()=>{cat=c;sync();inventory()};$('categories').append(b)}
    if(location.protocol==='file:')$('mini').hidden=true;
    ready=true;renderRoom();
    home();await life?.enter();life?.checkDiscoveries();
    if(personalRoom&&location.pathname!=='/inventory'){
      rememberScene(roomSnapshot());
      addEventListener('pagehide',()=>{if(!bagDraft&&!gesture)rememberScene(roomSnapshot())});
    }

    if(visitSpace||!document.body.classList.contains('room-overview')&&(params.get('homeAction')==='overview'||history.state?.homeOverview)){
      const ref=document.referrer&&new URL(document.referrer);
      if((ref?.origin===location.origin&&ref.pathname==='/miniroom/home')||history.state?.homeOverview){
        overviewFromHome=visitSpace?visitHomeHref():'/miniroom/home?'+new URLSearchParams({space});
        history.replaceState({...history.state,homeOverview:true},'');
      }
      overview(true);
    }else if(personalRoom&&history.state?.dotOverview&&!document.body.classList.contains('room-overview'))overview(true);
    if(!['/inventory','/shop'].includes(location.pathname))save();
    view.inert=false;$('entryPoster').hidden=true;
    delete document.documentElement.dataset.roomEntry;
    delete document.documentElement.dataset.visitEntry;view.removeAttribute('aria-busy');
    new ResizeObserver(fit).observe(view);
  }
  if(!homePreview)void startRoomEnvironment(view,()=>getWeatherPlace?.(),online,$('environmentLabel'),
    ()=>personalRoom&&!visitSpace?accountData?.user.id:null);
  init().catch(e=>{console.error(e);entryError('방을 불러오지 못했어요. 다시 시도해 주세요.')});
})();

// Keep thumbnail canvases bounded on accounts with the entire catalog.
function inventoryPage(items,pages,key,focusIndex=-1){
  const size=36,count=Math.max(1,Math.ceil(items.length/size));
  const index=Math.min(count-1,focusIndex>=0?Math.floor(focusIndex/size):(pages.get(key)||0));
  pages.set(key,index);
  return {index,count,items:items.slice(index*size,(index+1)*size)};
}
function pageNavigation(page,select){
  const nav=document.createElement('nav');nav.className='inventory-pages';nav.setAttribute('aria-label','제품 목록 페이지');
  const status=document.createElement('span');status.textContent=(page.index+1)+' / '+page.count;
  function button(label,n){
    const b=document.createElement('button');b.type='button';b.textContent=label;
    b.disabled=n<0||n>=page.count;b.onclick=()=>select(n);return b;
  }
  nav.append(button('이전',page.index-1),status,button('다음',page.index+1));return nav;
}
function createLivingRoom({roomBounds,model,applyFinish,currentFinish,getLayouts,enterEditOverview,leaveEditOverview,conditions,showApplianceDrawer,space,compareWashers,M,$,list,placedRoom,activeRooms,id,room,tone,notice,draw,refresh,inventory,changeRoom,focusPlacement,placeCollected,startBagPlacement,save,checkpoint,home,findSpace,select,drawerOpen,gestureActive}){
  const my=space==='my',params=new URLSearchParams(location.search);
  const inventoryLanding=location.pathname==='/inventory';
  let inventoryRedirect=params.get('homeAction')==='products'||params.get('inventory')==='1'||params.has('inventoryImport');
  const accountSnapshot=$('account-data')?JSON.parse($('account-data').textContent):null;
  const ownedDecor=accountSnapshot?.decor??[];
  // 대표 방: the room the mini home shows for each space, chosen here on the room page.
  const purchasedDecor=new Set(ownedDecor.filter(k=>Object.hasOwn(RoomShop.goods,k)));
  const friend=space==='example',menu=space==='menu',readOnly=friend||menu||params.has('visit');
  const visitSpace=params.has('visit')&&['my','dream'].includes(params.get('space'))?params.get('space'):null;
  const dream=(visitSpace||space)==='dream';
  // Visitors can play the same local animations without editing the owner's room.
  const directInteractions=!readOnly||!!visitSpace;
  const source=friend||params.get('source')==='example_room'?'example_room':'collection';
  const baseKey=k=>M.products[k]?.behaviorKey||k;
  const isTV=o=>o && ['tvset','standbyme'].includes(baseKey(o.k));
  let editMode=false, panel='idle',target=null,start=null,started=0,walking=false;
  let furniture=null,composerFurniture=null;
  let playback=null,previousPanel='idle',raf=0,lastFrame=-100;
  const litLamps=new Set();
  let linking=null;const switchStep=new Map();
  let poweredScreen=null,sceneBeforeMovie=null;
  const listOwnedBedding=()=>ownedDecor.filter(k=>Object.hasOwn(RoomShop.bedding,k));
  let reaction=null,perchDescent=null;
  let productTapTime=-Infinity;
  let cleaningRuns=[];
  const approachMs=740,reactionCycleMs=2100;
  // Robot cleaner rounds: one tap cleans for ROBOT_CLEAN_MS, wandering the open floor and turning where it is
  // blocked, then drives back to where it was placed. The cat watches only the first ROBOT_WATCH_MS.
  const ROBOT_CLEAN_MS=120_000,ROBOT_WATCH_MS=10000,ROBOT_SPEED=M.robotSpeed;
  const wanders=new Map();
  let lastCat=null,robotWait=null;
  function obstacleItems(){
    return list().flatMap(item=>{
      const moving=wanders.get(item.id)?.body;
      if(!moving)return [item];
      return M.products[item.k].hasDock?[{...item,robotPart:'station'},moving]:[moving];
    });
  }
  const sample=model.homeSource==='demo';
  const hasHome=()=>model.homeSource==='thinq'||model.registeredAppliances().length>0;
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  const still=()=>reducedMotion.matches;
  const log=(event,origin=source)=>model.logObservation(event,space,origin);
  const isAppliance=k=>model.isCollectibleProduct(k)||M.products[k]?.cameraArt;
  // Lights: the stand lamp and the wall light. A smart switch (2 or 3 buttons) is linked to that many of them.
  const isClock=o=>RoomShop.goods[o?.k]?.category==='시계';
  const isLamp=o=>!!o&&(o.k==='floor_lamp'||o.k==='wall_light'||M.products[o.k]?.catalogFamily==='조명');
  const isSwitch=o=>M.products[o?.k]?.catalogFamily==='조명 스위치';
  const productKind=o=>model.applianceKind({k:o.k,category:M.products[o.k]?.catalogFamily||(M.products[o.k]?.washerStyle?'세탁기':undefined)});
  const powerKey=o=>o.k+'#'+(o.deviceId||o.id);
  const dreamScreen=o=>dream&&o&&(isTV(o)||productKind(o)==='monitor');
  const usesPowerEffect=o=>!isLamp(o)&&!(dream&&productKind(o)==='air');
  const savedPower=o=>readOnly||dreamScreen(o)?undefined:model.roomPower(space,powerKey(o));
  const savedMode=o=>readOnly?undefined:model.roomMode(space,powerKey(o));
  const savedOffAt=o=>readOnly?undefined:model.roomOffAt(space,powerKey(o));
  // Arduino miniature state (demo accounts only), read by changePower below.
  let miniature=null,miniatureTimer=0,miniatureQuiet=false;
  const moodBrightness=new Map();
  function changePower(changes,mode,brightness){
    const before=miniatureQuiet?null:miniatureSnapshot();
    // Even if a second demo lamp is placed, the board has only one bedside channel.
    const moodChanges=changes.filter(([item])=>miniatureLightOf(item)==='mood');
    if(moodChanges.length){
      const on=moodChanges.some(([,lit])=>lit);
      changes=changes.filter(([item])=>miniatureLightOf(item)!=='mood')
        .concat(lightGroup('mood').map(item=>[item,on]));
    }
    if(!mode&&changes.length===1&&changes[0][1]&&miniatureChannel(changes[0][0])==='air')
      mode='air-cool';
    // A plain power-on always starts green, even after the previous sleep cycle.
    if(!mode&&changes.length===1&&changes[0][1]&&productKind(changes[0][0])==='purifier'&&savedMode(changes[0][0])==='air-quiet')
      mode='air-clean';
    if(!readOnly)model.setRoomPower(space,changes.map(([item,on])=>[powerKey(item),on]),mode);
    for(const [item,on] of changes)if(isLamp(item)){
      if(on&&brightness!=null&&miniatureLightOf(item)==='mood')moodBrightness.set(item.deviceId,brightness);
      if(on)litLamps.add(item.id);else litLamps.delete(item.id);
    }
    // A switch, hub, routine or light tap in My Room moves the miniature too.
    if(before)sendMiniatureChanges(before);
  }
  const lampOn=o=>litLamps.has(o.id)||savedPower(o)===true;
  const deviceOn=o=>isLamp(o)?lampOn(o):savedPower(o)??(poweredScreen===o);
  function robotStatus(item){
    const run=wanders.get(item.id);
    if(!run)return '대기';
    return run.until>performance.now()?'청소 중':'복귀 중';
  }
  const gangsOf=o=>M.products[o.k].spriteKey==='db_switch_three'?3:2;
  const range=(from,to)=>Array.from({length:Math.max(0,to-from+1)},(_,i)=>from+i);
  // Each press: lights come on one more at a time, then go off from the first, then everything is off.
  // 2 buttons: 1, 1+2, 2, none. 3 buttons: 1, 1+2, 1+2+3, 2+3, 3, none.
  const switchPattern=(gangs,step)=>step<gangs?range(0,step):step<2*gangs-1?range(step-gangs+1,gangs-1):[];
  const owned=k=>model.registeredAppliances().filter(d=>d.k===k);
  const dreamOwned=(state,k)=>model.ownedCount(state,k)+(RoomShop.switches[k]?1:0);
  function allowed(k){
    if(RoomShop.isLight(k))return true;
    if(Object.hasOwn(RoomShop.goods,k))return friend||!!visitSpace||purchasedDecor.has(k);
    if(M.products[k]?.c==='가전'&&!ProductCatalog.hasModel(k)&&!M.products[k].cameraArt)return false;
    if(friend||visitSpace||!isAppliance(k))return true;   // a friend's room shows what is in it, not what I own
    return my?owned(k).length>0:(!!RoomShop.switches[k]||model.collected(k));
  }
  function visible(o){
    if(o.bundleId!=null)return false;
    if(M.products[o.k]?.c==='가전'&&!ProductCatalog.hasModel(o.k)&&!M.products[o.k].cameraArt)return false;
    if((space==='dream'||menu)&&room()==='C'&&o.exhibit)return true;
    const boundLight=o.k==='floor_lamp'&&o.deviceId;
    if(!my||(!isAppliance(o.k)&&!boundLight))return allowed(o.k);
    const units=boundLight?model.registeredAppliances().filter(d=>d.kind==='light'):owned(o.k);
    return units.some(d=>d.id===o.deviceId)&&
      list().find(other=>other.k===o.k&&other.deviceId===o.deviceId)===o;
  }
  function freeUnit(k,unitId){
    return owned(k).find(d=>(!unitId||d.id===unitId)&&!placedRoom(d.id));
  }
  function unitSummary(units=model.inventoryAppliances(),compact=false){
    const placed=units.filter(d=>placedRoom(d.id)).length;
    const remaining='배치 가능 '+(units.length-placed)+'대';
    return compact?remaining:'등록 '+units.length+'대 · 배치 '+placed+'대 · '+remaining;
  }
  function furnitureInUse(k,layouts=getLayouts()){
    const here=my?'lg-miniroom.dot.my'+(sample?'':'.'+model.homeSource):'dotroom';
    let count=RoomShop.placedFurniture(layouts)[k]||0;
    for(const key of ['dotroom','lg-miniroom.dot.my','lg-miniroom.dot.my.thinq']){
      if(key!==here)count+=RoomShop.placedFurniture(stored(key)?.layouts)[k]||0;
    }
    return count;
  }
  function lightUse(k,current=getLayouts()){
    const here=my?'lg-miniroom.dot.my'+(sample?'':'.'+model.homeSource):'dotroom';
    const rooms=Object.fromEntries(['dotroom','lg-miniroom.dot.my','lg-miniroom.dot.my.thinq'].map(key=>[key,key===here?current:stored(key)?.layouts]));
    const ids=my&&model.homeSource==='thinq'?model.registeredAppliances().filter(d=>d.kind==='light').map(d=>d.id):accountSnapshot?.registeredLightIds||[];
    return RoomShop.lightUse(k,rooms,{'lg-miniroom.dot.my.thinq':ids,'lg-miniroom.dot.my':RoomShop.demoLightIds(stored('lg-miniroom.state'))});
  }
  function furnitureQuantity(k){
    const paid=accountSnapshot?.decorQuantities?.[k]??(purchasedDecor.has(k)?1:0);
    if(!RoomShop.isLight(k))return paid;
    const grants=my&&model.homeSource==='thinq'?RoomShop.switchGrant(model.registeredAppliances()):accountSnapshot?.switchGrant||0;
    const used=lightUse(k);
    return RoomShop.lightCapacity(my,paid,grants,my?used.dream:used.my);
  }
  function canAdd(k,unitId){
    if(my&&k==='floor_lamp'&&unitId)return !!freeUnit(k,unitId);
    if(!allowed(k))return false;
    if(RoomShop.isLight(k))return lightUse(k)[space]<furnitureQuantity(k);
    if(RoomShop.goods[k]?.w)return furnitureInUse(k)<furnitureQuantity(k);
    if(!isAppliance(k))return true;
    if(my)return !!freeUnit(k,unitId);
    if(space!=='dream')return true;
    return dreamOwned(model.state,k)>(model.placedCounts(getLayouts()).get(model.stockKey(k))||0);
  }
  function canRestore(next){
    for(const [k,n] of Object.entries(RoomShop.placedFurniture(next))){
      if(RoomShop.isLight(k)){
        const count=lightUse(k,next)[space];
        if(count>lightUse(k)[space]&&count>furnitureQuantity(k))return false;
        continue;
      }
      if(furnitureInUse(k,next)>furnitureQuantity(k)&&n>(RoomShop.placedFurniture(getLayouts())[k]||0))return false;
    }
    if(my)return true;
    const before=model.placedCounts(getLayouts());
    for(const [key,count] of model.placedCounts(next)){
      if(isAppliance(key)&&count>(before.get(key)||0)&&count>dreamOwned(model.state,key))return false;
    }
    return true;
  }
  function bindUnit(o,unitId){
    if(!my)return;
    if(o.k==='floor_lamp'){
      // A furniture lamp can stand on its own. Use the requested light for routine placement.
      const light=unitId&&freeUnit(o.k,unitId);
      if(light)o.deviceId=light.id;
      return;
    }
    if(!isAppliance(o.k))return;
    const d=freeUnit(o.k,unitId);
    if(!d)throw Error('이 방에 놓을 수 있는 등록 기기가 없어요.');
    o.deviceId=d.id;
  }
  const lightsInRoom=()=>list().filter(o=>isLamp(o)&&visible(o));
  // A switch of N buttons needs N lights in the room before it can be placed.
  function switchBlocked(k){
    const product=M.products[k];
    if(product?.catalogFamily!=='조명 스위치')return '';
    const need=product.spriteKey==='db_switch_three'?3:2,have=lightsInRoom().length;
    return have<need?need+'구 스위치는 조명이 '+need+'개 있어야 놓을 수 있어요 · 지금 '+have+'개예요. 조명을 더 놓아 주세요.':'';
  }
  const groups=model.applianceGroups;
  const groupFor=k=>Object.keys(groups).find(kind=>groups[kind].keys.includes(baseKey(k)));
  function tapKind(key){
    const k=baseKey(key);
    if(k==='dryer')return 'washer';
    if(k?.startsWith('fridge_'))return 'fridge';
    if(['vacuum','robot_vacuum','humidifier','dehumidifier','monitor'].includes(k))return k;
    return groupFor(key);
  }
  const tapDescriptions={
    air:'에어컨 앞에서 시원한 바람을 맞아요.',
    purifier:'캐릭터가 공기청정기 앞에서 코를 들고 바람 냄새를 맡아요.',
    dehumidifier:'캐릭터가 제습기 옆에 앉아 표시등을 바라봐요.',
    humidifier:'캐릭터가 가습기 옆에 앉아 가습기를 바라봐요.',
    washer:'캐릭터가 세탁조 안에서 도는 양말을 눈으로 따라가요.',
    styler:'캐릭터가 김이 오르는 스타일러 앞에 몸을 말고 잠들어요.',
    fridge:'캐릭터가 냉장고를 열고 가득 찬 음식을 보며 행복해해요.',
    vacuum:'청소기가 떨리면 캐릭터가 한 발 물러났다가 다시 들여다봐요.',
    robot_vacuum:'캐릭터가 움직이는 로봇청소기를 눈으로 따라가요.',
    monitor:'캐릭터가 모니터 앞에 앉아 게임을 해요.'
  };
  let recipeEffects={};
  // Dream-room preview choreography: cleaners finish their round and dock first, then the character walks to
  // the lead appliance and every other appliance switches on as it arrives.
  let dreamStage=null,dreamSignals=null,dreamPreview=null,dreamTrail=[],previewScript=null;
  const PREVIEW_ROUND_MS=4000,PREVIEW_STAGE_LIMIT_MS=16000,PREVIEW_SENSE_MS=2400,PREVIEW_LINK_MS=2600,PREVIEW_STEP_MS=1100,PREVIEW_HUD_MS=3000,PREVIEW_TRAIL_MS=5000;
  async function earnRoutineExperience(action,templateId,{details,product}={}){
    if(space!=='dream'||!accountSnapshot||readOnly||params.has('homePreview'))return false;
    try{
      await roomStorage.whenSynced();
      const res=await fetch('/api/members/routine-experience',{method:'POST',
        headers:{'Content-Type':'application/json','X-Miniroom':'1'},
        body:JSON.stringify({owner:accountSnapshot.user.id,action,templateId,space,product})});
      if(!res.ok)throw Error();
      const {xp}=await res.json();
      if(!xp)return true;
      window.dispatchEvent(new Event('miniroom-wallet-changed'));
      const message=(action==='read'?'도감 첫 열람':'오늘 첫 루틴 실행')+' +'+xp+' EXP';
      if(details?.isConnected){
        const line=document.createElement('p');line.setAttribute('role','status');line.textContent=message;details.append(line);
      }else if(!details)notice(message);
      return true;
    }catch{notice('경험치 적립을 확인하지 못했어요. 연결 후 다시 시도해 주세요.');return false}
  }
  const humanUse={
    tv:'리모컨을 들어 TV를 보고 자리에 머물러요.',fridge:'냉장고 문을 열고 물을 꺼내요.',
    vacuum:'청소기를 앞뒤로 밀며 바닥을 청소해요.',robot_vacuum:'손에 든 화면으로 청소를 시작하고 로봇의 이동을 지켜봐요.',
    washer:'세탁물을 넣고 세탁기를 살펴봐요.',dryer:'건조기에서 마른 빨래를 꺼내요.',
    styler:'옷걸이에 건 옷을 정리해요.',air:'리모컨으로 바람을 조절해요.',
    purifier:'공기청정기 앞에서 조작부를 살펴봐요.',humidifier:'가습기 앞에서 분무를 확인해요.',
    dehumidifier:'제습기 물통을 꺼내 살펴봐요.',monitor:'모니터 앞에서 키보드를 두드려요.'
  };
  function productUse(k){
    const family=M.products[k]?.catalogFamily;
    const tap=tapKind(k);
    if(directInteractions&&M.isHuman()){
      const kind=family==='건조기'?'dryer':isTV({k})?'tv':tap;
      if(humanUse[kind])return humanUse[kind];
    }
    if(tapDescriptions[tap])return tapDescriptions[tap];
    if(isTV({k}))return 'TV 화면을 켜서 함께 볼 수 있어요.';
    if(isLamp({k}))return '조명을 켜거나 끌 수 있어요.';
    return '';
  }
  function registeredReplacement(o){
    if(!my)return;
    const units=model.registeredAppliances();
    return (units.find(d=>d.id===o.deviceId)||
      (sample&&!o.deviceId&&units.find(d=>d.k===model.demoModels[o.k])))?.k;
  }
  function identifyDevices(items){
    if(!my||!sample||!hasHome())return;
    for(const o of items){
      if(!isAppliance(o.k)||o.deviceId)continue;
      const unit=freeUnit(o.k);
      if(unit)o.deviceId=unit.id;
    }
  }
  // gz lifts the point above the floor: the loft deck, or a step of the stair on the way up.
  function floorPoint(gx,gy,gz=0){
    const {zones}=M.roomData(room());
    const level=zones.find(([x1,y1,x2,y2])=>gx>=x1&&gx<x2&&gy>=y1&&gy<y2)?.[4]||0;
    const [x,y]=M.project(room(),gx,gy,level+gz);
    return {x,y,depth:gx+gy,gx,gy,gz};
  }
  // Where the cat stands to use something on the loft: an open spot on the deck in front of it.
  function loftStandingPoint(item,screenSpot,watchCleaner){
    const L=M.loftOf(room()),{w:bw,d:bd}=M.blockSize(room()),{w,d}=M.dims(item);
    const [nx,ny]=M.frontStep((M.heading(item)+(watchCleaner?1:0))%4),gap=watchCleaner?12:5;
    const fx=item.x+w/2+nx*(w/2+gap),fy=item.y+d/2+ny*(d/2+gap);
    const clear=watchCleaner?cleanerClearance([item]):null;
    const others=obstacleItems().filter(o=>o.lv===2&&visible(o)&&M.products[o.k].layer&&!M.isWall(o)).map(o=>({x:o.x,y:o.y,...M.dims(o)}));
    let best=null,score=Infinity;
    for(const [cx,cy] of L.list)for(let x=cx*bw+3;x<=(cx+1)*bw-3;x+=2)for(let y=cy*bd+3;y<=(cy+1)*bd-3;y+=2){
      if(others.some(o=>x>o.x-2&&x<o.x+o.w+2&&y>o.y-2&&y<o.y+o.d+2))continue;
      const point=screenSpot||clear?floorPoint(x,y,L.z):null;
      if(clear&&!clear(point))continue;
      const distance=screenSpot?screenSpot(x,y,point):(x-fx)**2+(y-fy)**2;
      if(distance<score){score=distance;best=[x,y]}
    }
    if(!best&&(screenSpot||watchCleaner))return null;
    return floorPoint(...(best||[L.list[0][0]*bw+bw/2,L.list[0][1]*bd+bd/2]),L.z);
  }
  function spawn(){
    const home=floorPoint(28,43),robots=list().filter(o=>baseKey(o.k)==='robot_vacuum'&&visible(o));
    if(!robots.length||cleanerClearance(robots)(home))return home;
    // A newly placed cleaner can cover the default idle spot before anything is tapped.
    const clear=cleanerClearance();
    let closest=home,best=Infinity;
    for(const [x,y] of standingTiles()){
      const distance=(x-28)**2+(y-43)**2;
      if(distance>=best)continue;
      const point=floorPoint(x,y);
      if(clear(point)){closest=point;best=distance}
    }
    return closest;
  }
  let standing=null;
  const perchDuration=850;
  function perchPosition(floor,perch,elapsed){
    const {step,seat:top}=perch;
    const ground={gx:floor.gx,gy:floor.gy};
    if(still()||elapsed>=perchDuration)return {...ground,...top,perchPose:'seated'};
    if(elapsed>=330&&elapsed<470)return {...ground,...step,perchPose:'step'};
    const first=elapsed<330;
    const from=first?floor:step,to=first?step:top;
    const t=Math.max(0,first?elapsed/330:(elapsed-470)/380);
    return {...ground,x:from.x+(to.x-from.x)*t,
      y:from.y+(to.y-from.y)*t-4*t*(1-t)*(first?10:13),
      depth:to.depth,perchPose:'jump'};
  }
  // The cat walks around furniture and appliances instead of crossing them. The route is planned on the floor grid
  // (the same 2-unit tiles the cat stands on), pulled straight wherever nothing is in the way, and followed in floor
  // coordinates so the drawing order stays right. Points without floor coordinates (a perch) walk straight.
  const catMargin=2.4;
  // A route's points with the running distance; the offsets carry the cat from where it really stood (a seat is above
  // the floor) to where it ends up.
  function routeShape(from,points,to,stop=null){
    const cum=[0];
    for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i];cum.push(cum[i-1]+Math.hypot(b.gx-a.gx,b.gy-a.gy,((b.gz||0)-(a.gz||0))*.6))}
    const destination=stop||to,origin=floorPoint(from.gx,from.gy,from.gz||0),base=floorPoint(destination.gx,destination.gy,destination.gz||0);
    return {points,cum,total:cum.at(-1),from:{x:from.x-origin.x,y:from.y-origin.y},to:{x:destination.x-base.x,y:destination.y-base.y},stop};
  }
  // Up and down the loft: a walk between the floors goes through the stair. On the ground it is planned as usual to the
  // square in front of the first step; then the cat climbs the stair to the loft edge and walks on the deck.
  function stairLeg(L){
    const s=L.stair,z=L.z,at=(gx,gy,gz)=>floorPoint(gx,gy,gz);
    if(s.dir==='front'){const x=(s.x0+s.x1)/2;return {front:at(x,s.y1+4,0),foot:at(x,s.y1-1,0),top:at(x,s.y0,z),deck:at(x,s.y0-5,z)}}
    const y=(s.y0+s.y1)/2;return {front:at(s.x1+4,y,0),foot:at(s.x1-1,y,0),top:at(s.x0,y,z),deck:at(s.x0-5,y,z)};
  }
  // On the loft deck the cat walks around what stands there as well (a bed, a chair…), on a 2-unit grid of the deck.
  function deckRoute(a,b,avoidRobots){
    const L=M.loftOf(room()),z=L.z,{w:bw,d:bd}=M.blockSize(room());
    const blocks=list().filter(o=>o.lv===2&&visible(o)&&M.products[o.k].layer&&!M.isWall(o)).map(o=>{
      const {w,d}=M.dims(o);return [o.x-catMargin,o.y-catMargin,o.x+w+catMargin,o.y+d+catMargin];
    }).filter(block=>!insideBlock(block,a.gx,a.gy)&&!insideBlock(block,b.gx,b.gy));
    const avoid=avoidRobots?activeCleanerClearance(z,a):()=>true;
    const free=(x,y)=>L.cells.has(Math.floor(x/bw)+','+Math.floor(y/bd))&&
      !blocks.some(block=>insideBlock(block,x,y))&&avoid(x,y);
    const clear=(p,q)=>{const n=Math.max(1,Math.ceil(Math.hypot(q.gx-p.gx,q.gy-p.gy)));
      for(let i=0;i<=n;i++)if(!free(p.gx+(q.gx-p.gx)*i/n,p.gy+(q.gy-p.gy)*i/n))return false;return true};
    if(clear(a,b))return [a,b];
    const node=(i,j)=>({gx:i*2,gy:j*2}),key=(i,j)=>i+','+j;
    const nearest=p=>{let best=null,gap=Infinity;
      for(let i=Math.floor(p.gx/2)-4;i<=Math.ceil(p.gx/2)+4;i++)for(let j=Math.floor(p.gy/2)-4;j<=Math.ceil(p.gy/2)+4;j++){
        const n=node(i,j),d=Math.hypot(n.gx-p.gx,n.gy-p.gy);if(d<gap&&free(n.gx,n.gy)&&clear(p,n)){gap=d;best=[i,j]}}
      return best};
    const s=nearest(a),t=nearest(b);if(!s)return [a,a];
    const came=new Map([[key(...s),null]]),queue=[s];
    let closest=s;
    const distance=([i,j])=>Math.hypot(i*2-b.gx,j*2-b.gy);
    for(let index=0;index<queue.length;index++){
      const current=queue[index],[i,j]=current;
      if(distance(current)<distance(closest))closest=current;
      if(t&&i===t[0]&&j===t[1])break;
      for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){
        const ni=i+di,nj=j+dj,k=key(ni,nj);
        if(came.has(k)||!free(ni*2,nj*2)||!clear(node(i,j),node(ni,nj)))continue;
        came.set(k,[i,j]);queue.push([ni,nj]);
      }
    }
    const found=t&&came.has(key(...t));
    if(!found&&distance(closest)>=Math.hypot(a.gx-b.gx,a.gy-b.gy))return [a,a];
    const grid=[];for(let c=found?t:closest;c;c=came.get(key(...c)))grid.unshift(node(...c));
    const raw=[a,...grid];
    if(found)raw.push(b);
    const points=[a];
    for(let i=0;i<raw.length-1;){let j=raw.length-1;while(j>i+1&&!clear(raw[i],raw[j]))j--;points.push(raw[j]);i=j}
    return points.map((p,i)=>i===0||p===b?p:floorPoint(p.gx,p.gy,z));
  }
  function planRoute(from,to,avoidRobots=true){
    if(!from||from.gx==null||to.gx==null)return null;
    const up=p=>(p.gz||0)>0;
    if(!up(from)&&!up(to))return groundRoute(from,to,avoidRobots);
    if(up(from)&&up(to)){
      const points=deckRoute(from,to,avoidRobots);
      return routeShape(from,points,to,points.at(-1)===to?null:points.at(-1));
    }
    const L=M.loftOf(room());if(!L?.stair)return null;
    const leg=stairLeg(L);
    const deck=up(to)?deckRoute(leg.deck,to,avoidRobots):deckRoute(from,leg.deck,avoidRobots);
    if(up(from)&&(deck.at(-1)!==leg.deck||groundFurnitureBlocks().some(block=>insideBlock(block,leg.front.gx,leg.front.gy)))){
      return routeShape(from,deck,to,deck.at(-1));
    }
    const ground=up(to)?groundRoute(from,leg.front,avoidRobots):groundRoute(leg.front,to,avoidRobots);
    if(up(to)&&ground?.stop)return ground;
    const walk=ground?.points||(up(to)?[from,leg.front]:[leg.front,to]);
    const points=up(to)?[...walk,leg.foot,leg.top,...deck]:[...deck,leg.top,leg.foot,...walk];
    return {...routeShape(from,points,to,up(to)&&deck.at(-1)!==to?deck.at(-1):ground?.stop),climb:true};
  }
  function insideBlock([x1,y1,x2,y2],x,y){return x>x1&&x<x2&&y>y1&&y<y2}
  function groundFurnitureBlocks(){
    return list().filter(o=>o.lv!==2&&visible(o)&&M.products[o.k].layer&&!M.isWall(o)).map(o=>{
      const {w,d}=M.dims(o);return [o.x-catMargin,o.y-catMargin,o.x+w+catMargin,o.y+d+catMargin];
    });
  }
  function groundRoute(from,to,avoidRobots){
    if(!from||from.gx==null||to.gx==null)return null;
    const {W,D}=M.roomData(room());
    const blocks=groundFurnitureBlocks();
    const stair=M.loftOf(room())?.stair;
    if(stair)blocks.push([stair.x0-catMargin,stair.y0-catMargin,stair.x1+catMargin,stair.y1+catMargin]);
    // A seat or a newly placed item may contain the starting point. Only the
    // first straight segment may leave it; the remainder cannot enter it again.
    const exitBlocks=blocks.filter(block=>!insideBlock(block,from.gx,from.gy));
    const avoid=avoidRobots?activeCleanerClearance(0,from):()=>true;
    const free=(x,y,obstacles=blocks)=>M.onFloor(room(),x,y)&&
      !obstacles.some(block=>insideBlock(block,x,y))&&avoid(x,y);
    const clear=(a,b)=>{
      if(!free(b.gx,b.gy))return false;
      const obstacles=a===from?exitBlocks:blocks;
      const steps=Math.max(1,Math.ceil(Math.hypot(b.gx-a.gx,b.gy-a.gy)));
      for(let i=0;i<=steps;i++)if(!free(a.gx+(b.gx-a.gx)*i/steps,a.gy+(b.gy-a.gy)*i/steps,obstacles))return false;
      return true;
    };
    const finish=(points,stop=null)=>{
      const cum=[0];for(let i=1;i<points.length;i++)cum.push(cum[i-1]+Math.hypot(points[i].gx-points[i-1].gx,points[i].gy-points[i-1].gy));
      const destination=stop||to;
      const origin=floorPoint(from.gx,from.gy),base=floorPoint(destination.gx,destination.gy);
      return {points,cum,total:cum.at(-1),from:{x:from.x-origin.x,y:from.y-origin.y},
        to:{x:destination.x-base.x,y:destination.y-base.y},stop};
    };
    const target={gx:to.gx,gy:to.gy};
    if(clear(from,target))return null;   // nothing in the way: the straight walk is fine
    const cols=Math.floor(W/2),rows=Math.floor(D/2),node=(i,j)=>({gx:i*2,gy:j*2});
    const open=(i,j)=>i>=1&&j>=1&&i<=cols-1&&j<=rows-1&&free(i*2,j*2);
    const nearest=p=>{
      let best=null,gap=Infinity;
      const radius=12;
      for(let i=Math.max(1,Math.ceil((p.gx-radius)/2));i<=Math.min(cols-1,Math.floor((p.gx+radius)/2));i++)
        for(let j=Math.max(1,Math.ceil((p.gy-radius)/2));j<=Math.min(rows-1,Math.floor((p.gy+radius)/2));j++){
        const d=Math.hypot(i*2-p.gx,j*2-p.gy);
        if(d<gap&&d<=radius&&open(i,j)&&clear(p,node(i,j))){gap=d;best=[i,j]}
      }
      return best;
    };
    const a=nearest(from),b=nearest(target);
    if(!a)return finish([from,from],from);
    // A* over the 8-neighbour grid.
    const key=(i,j)=>i*(rows+1)+j,cost=new Map([[key(...a),0]]),came=new Map(),closed=new Set();
    const distance=(i,j)=>Math.hypot(i*2-to.gx,j*2-to.gy);
    let bestKey=key(...a),bestDistance=distance(...a);
    const heap=[[bestDistance/2,...a]];
    let found=false;
    while(heap.length){
      heap.sort((p,q)=>q[0]-p[0]);
      const [,i,j]=heap.pop(),k=key(i,j);
      if(closed.has(k))continue;
      closed.add(k);
      const gap=distance(i,j);
      if(gap<bestDistance){bestDistance=gap;bestKey=k}
      if((b&&i===b[0]&&j===b[1])||(gap<=3&&clear(node(i,j),target))){bestKey=k;found=true;break}
      for(const [di,dj] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){
        const ni=i+di,nj=j+dj,nk=key(ni,nj);
        if(closed.has(nk)||!open(ni,nj))continue;
        // A diagonal step must not squeeze between two blocked tiles.
        if(di&&dj&&(!open(i+di,j)||!open(i,j+dj)))continue;
        if(!clear(node(i,j),node(ni,nj)))continue;
        const next=cost.get(k)+Math.hypot(di,dj);
        if(next<(cost.get(nk)??Infinity)){cost.set(nk,next);came.set(nk,k);heap.push([next+distance(ni,nj)/2,ni,nj])}
      }
    }
    if(!found&&bestDistance>=Math.hypot(to.gx-from.gx,to.gy-from.gy))return finish([from,from],from);
    const grid=[];
    for(let k=bestKey;k!==undefined;k=came.get(k))grid.unshift(node(Math.floor(k/(rows+1)),k%(rows+1)));
    const raw=[from,...grid];
    if(found)raw.push(target);
    // Pull the route tight: skip every point the cat can reach in a straight line.
    const points=[raw[0]];
    for(let i=0;i<raw.length-1;){
      let j=raw.length-1;
      while(j>i+1&&!clear(raw[i],raw[j]))j--;
      points.push(raw[j]);i=j;
    }
    const last=points.at(-1);
    return finish(points,found?null:floorPoint(last.gx,last.gy));
  }
  let routeMemo=null;
  function routeFor(end){
    if(routeMemo&&routeMemo.from===start&&routeMemo.goal===end)return routeMemo.route;
    const route=planRoute(start,end);
    routeMemo={from:start,goal:end,route};
    return route;
  }
  function waitForCleaner(point,now){
    start=point;walking=true;routeMemo=null;
    robotWait={from:point,until:now+350};
    if(reaction)reaction.arrives=now+approachMs;
    return point;
  }
  function position(now){
    const end=standing??=spawn();
    if(walking&&robotWait?.from===start){
      if(now<robotWait.until)return start;
      routeMemo=null;
      if(wanders.size&&routeFor(end)?.stop&&!planRoute(start,end,false)?.stop)return waitForCleaner(start,now);
      robotWait=null;
      started=now;
    }
    const route=start?routeFor(end):null;
    // Climbing to or from the loft takes longer than a walk across the floor.
    const t=Math.max(0,Math.min(1,(now-started)/(route?.climb?approachMs*3:approachMs)));
    if(!walking||t>=1){
      walking=false;
      if(route?.stop){
        if(wanders.size&&!planRoute(route.stop,end,false)?.stop)return waitForCleaner(route.stop,now);
        standing=route.stop;start=null;resting=null;
        if(reaction){reaction.perch=null;if(reaction.directTap)reaction=null}
        return standing;
      }
      return reaction?.perch&&now>=reaction.arrives?perchPosition(end,reaction.perch,now-reaction.arrives):end;
    }
    const eased=t*t*(3-2*t);
    if(route){
      const at=eased*route.total;
      let i=1;while(i<route.points.length-1&&route.cum[i]<at)i++;
      const a=route.points[i-1],b=route.points[i],span=route.cum[i]-route.cum[i-1]||1,u=Math.min(1,Math.max(0,(at-route.cum[i-1])/span));
      const gx=a.gx+(b.gx-a.gx)*u,gy=a.gy+(b.gy-a.gy)*u,gz=(a.gz||0)+((b.gz||0)-(a.gz||0))*u;
      const here=floorPoint(gx,gy,gz),pa=floorPoint(a.gx,a.gy,a.gz||0),pb=floorPoint(b.gx,b.gy,b.gz||0);
      // The offsets carry the cat from where it really stood (a seat is above the floor) to where it ends up.
      return {x:here.x+route.from.x*(1-eased)+route.to.x*eased,y:here.y+route.from.y*(1-eased)+route.to.y*eased,depth:gx+gy,gx,gy,gz,
        heading:{x:pb.x-pa.x,y:pb.y-pa.y}};
    }
    const point={x:start.x+(end.x-start.x)*eased,y:start.y+(end.y-start.y)*eased,depth:start.depth+(end.depth-start.depth)*eased};
    if(start.gx!=null&&end.gx!=null){point.gx=start.gx+(end.gx-start.gx)*eased;point.gy=start.gy+(end.gy-start.gy)*eased}
    return point;
  }
  function animate(){
    if(params.get('homePreview')==='1'&&params.get('playEquipped')==='1')return;
    if(!raf)raf=requestAnimationFrame(function tick(now){
      raf=0;
      if(now-lastFrame>=60){
        lastFrame=now;draw();
        if(panel==='product'&&target&&productKind(target)==='robot_vacuum'&&
          $('lifeDetail').textContent!==robotStatus(target))render();
      }
      if(walking||perchDescent||((playback||(reaction&&reaction.kind!=='clock')||poweredScreen||persistentPowerOn()||wanders.size||resting)&&!still()))animate();
    });
  }
  function spriteNearCharacter(point,{s,x,y},flip,pad){
    const px=Math.round(point.x),py=Math.round(point.y);
    const left=Math.max(0,px-pad-x),right=Math.min(s.w-1,px+pad-x);
    const top=Math.max(0,py-25-y),bottom=Math.min(s.h-1,py+3-y);
    if(left>right||top>bottom)return false;
    for(let row=top;row<=bottom;row++)for(let col=left;col<=right;col++){
      if(s.pixels[(row*s.w+(flip?s.w-1-col:col))*4+3]>10)return true;
    }
    return false;
  }
  // Use the current sprites only. Future cleaning lanes are open to the character.
  function cleanerClearance(items=obstacleItems()){
    const sprites=items.filter(item=>visible(item)&&M.products[item.k].layer)
      .map(item=>({item,location:M.place(room(),tone(),item)}));
    return (point,ignore=null)=>{
      return !sprites.some(({item,location})=>item!==ignore&&spriteNearCharacter(point,location,item.f,18));
    };
  }
  function robotOverlapsCharacter(body,point){
    if(!point)return false;
    const height=body.lv===2?M.loftOf(room())?.z||0:0;
    return Math.abs((point.gz||0)-height)<=8&&spriteNearCharacter(point,M.place(room(),tone(),body),body.f,12);
  }
  function activeCleanerClearance(height,from){
    const robots=[...wanders.values()].filter(w=>w.leftDock&&Math.abs(height-(w.body.lv===2?M.loftOf(room())?.z||0:0))<=8)
      .map(({body})=>({view:M.place(room(),tone(),body),flip:body.f}));
    if(!robots.length)return ()=>true;
    return (x,y)=>{
      if(x===from.gx&&y===from.gy)return true;
      const point=floorPoint(x,y,height);
      return !robots.some(({view,flip})=>spriteNearCharacter(point,view,flip,12));
    };
  }
  function* standingTiles(){
    const {W,D}=M.roomData(room());
    for(let x=2;x<=W-2;x+=2)for(let y=2;y<=D-2;y+=2){
      if(room()==='B'&&x+2>52&&y+2>48)continue;
      if(!M.onFloor(room(),x,y))continue; // an enlarged room can have notches with no floor
      yield [x,y];
    }
  }
  function clearApproach(from,to,clear,ignore=null){
    if(still()||!from)return true;
    const dx=to.x-from.x,dy=to.y-from.y,steps=Math.ceil(Math.hypot(dx,dy)/3);
    let outside=clear(from,ignore);
    for(let i=1;i<steps;i++){
      const t=i/steps,eased=t*t*(3-2*t);
      const point={x:from.x+dx*eased,y:from.y+dy*eased-3*Math.sin(Math.PI*t)};
      if(clear(point,ignore))outside=true;
      else if(outside)return false;
    }
    return true;
  }
  // The viewport projects both the screen height and depth onto Y. Only the
  // floor normal tells us which side of a rotated display the viewer can use.
  function screenViewingSpot(item){
    const {w,d}=M.dims(item),cx=item.x+w/2,cy=item.y+d/2;
    const [nx,ny]=M.frontStep(M.heading(item)),loc=M.place(room(),tone(),item);
    const sign=Math.sign(nx-ny),edge=loc.x+(sign>0?loc.s.w:0);
    return (x,y,foot)=>{
      const forward=(x-cx)*nx+(y-cy)*ny-(nx?w:d)/2;
      if(forward<catMargin||forward>42)return Infinity;
      const separation=sign*(foot.x-edge);
      if(separation<4&&foot.y<loc.y+loc.s.h+8)return Infinity;
      const lateral=(x-cx)*ny-(y-cy)*nx;
      if(Math.abs(lateral)>(nx?d:w)/2+12)return Infinity;
      return (forward-9)**2+lateral**2+(separation-13)**2;
    };
  }
  function standingPoint(item,kind,from=start){
    const screenSpot=(kind==='monitor'||kind==='tv')?screenViewingSpot(item):null;
    const side=kind==='robot_vacuum'||kind==='cleaning';
    if(item.lv===2&&M.loftOf(room()))return loftStandingPoint(item,screenSpot,side);
    const {w,d}=M.dims(item),{W,D}=M.roomData(room());
    // Let the cat observe the cleaner from beside its forward lane.
    const [nx,ny]=M.frontStep((M.heading(item)+(side?1:0))%4);
    const cx=item.x+w/2,cy=item.y+d/2;
    const close=directInteractions&&M.isHuman()&&['fridge','washer','vacuum','styler','switch','monitor'].includes(kind);
    const gap=kind==='rest'?catMargin+1:close?4:kind==='washer'?4:kind==='cleaning'||kind==='tv'?15:8;
    const frontX=cx+nx*(w/2+gap),frontY=cy+ny*(d/2+gap);
    const level=M.zone(room(),item);
    const watchFromSide=side||kind==='humidifier'||kind==='dehumidifier';
    const appliance=watchFromSide&&M.place(room(),tone(),item);
    const nearEdge=appliance?.x,farEdge=appliance&&appliance.x+appliance.s.w;
    const watchY=appliance&&appliance.y+appliance.s.h+3;
    const items=obstacleItems();
    const robots=items.filter(o=>baseKey(o.k)==='robot_vacuum'&&o.lv!==2&&visible(o));
    const clearForCat=robots.length?cleanerClearance(robots):null;
    const obstacles=items.filter(o=>o.lv!==2&&visible(o)&&M.products[o.k].layer&&!M.isWall(o))
      .map(o=>({x:o.x,y:o.y,...M.dims(o),loc:kind&&M.place(room(),tone(),o),flipped:o.f}));
    const clearWatchingSpot=side?cleanerClearance(items.filter(o=>o.lv!==2&&!M.isWall(o))):null;
    const margin=catMargin;
    const chooseReachable=kind==='rest'||kind==='clock';
    const approaches=[];
    let best=Infinity,point=null;
    for(const [x,y] of standingTiles()){
      if(x>=item.x-1&&x<=item.x+w+1&&y>=item.y-1&&y<=item.y+d+1)continue;
      const floor=floorPoint(x,y);
      let score;
      if(screenSpot){
        score=screenSpot(x,y,floor);
      }else if(watchFromSide){
        // Pick a position beside the appliance without reserving its future travel.
        const left=(floor.x-(nearEdge-19))**2,right=(floor.x-(farEdge+19))**2+24;
        score=Math.min(left,right)+2*(floor.y-watchY)**2;
        score+=12*Math.max(0,8-Math.min(x,y,W-x,D-y))**2;
        if(floor.y!==M.project(room(),x,y,level)[1])score+=2400;
      }else if(kind==='washer'){
        const across=(x-frontX)*ny-(y-frontY)*nx,along=(x-frontX)*nx+(y-frontY)*ny;
        score=(Math.abs(across)-6)**2+along**2;
      }else score=(x-frontX)**2+(y-frontY)**2;
      if(!chooseReachable&&score>=best)continue;
      if(obstacles.some(o=>x>o.x-margin&&x<o.x+o.w+margin&&y>o.y-margin&&y<o.y+o.d+margin))continue;
      if(!watchFromSide&&(x-cx)*nx+(y-cy)*ny<0)score+=100;
      if(!chooseReachable&&score>=best)continue;
      if(clearWatchingSpot&&(!clearWatchingSpot(floor)||!clearApproach(from,floor,clearWatchingSpot)))continue;
      if(clearForCat&&(!clearForCat(floor)||!clearApproach(from,floor,clearForCat)))continue;
      // Check the cat's silhouette as well as its floor tile in a crowded room.
      if(kind&&obstacles.some(o=>{
        if(o.x+o.y<=floor.depth)return false;
        const {s}=o.loc;
        return [-10,0,10].some(dx=>[-21,-13,-4].some(dy=>{
          const px=floor.x+dx-o.loc.x,py=floor.y+dy-o.loc.y;
          return px>=0&&px<s.w&&py>=0&&py<s.h&&s.pixels[(py*s.w+(o.flipped?s.w-1-px:px))*4+3]>10;
        }));
      }))score+=1600;
      if(chooseReachable){
        const edgeDistance=Math.hypot(Math.max(item.x-x,0,x-item.x-w),Math.max(item.y-y,0,y-item.y-d));
        const reach=kind==='clock'?gap+5:margin+3;
        if(edgeDistance<=reach)approaches.push({floor,score});
      }else if(score<best){best=score;point=floor}
    }
    if(chooseReachable){
      approaches.sort((a,b)=>a.score-b.score);
      return approaches.find(p=>!planRoute(from,p.floor)?.stop)?.floor||null;
    }
    return point||(screenSpot?null:spawn());
  }
  function screenSeat(screen,from){
    const center=o=>{const {w,d}=M.dims(o);return [o.x+w/2,o.y+d/2]};
    const [x,y]=center(screen),[nx,ny]=M.frontStep(M.heading(screen));
    const candidates=[];
    for(const seat of list()){
      if(!visible(seat)||M.restKind(seat)!=='sit'||(seat.lv===2)!==(screen.lv===2)||M.zone(room(),seat)!==M.zone(room(),screen))continue;
      const [sx,sy]=center(seat),dx=sx-x,dy=sy-y;
      const forward=dx*nx+dy*ny,across=dx*ny-dy*nx;
      const [fx,fy]=M.frontStep(M.heading(seat));
      const toward=-dx*fx-dy*fy,sideways=dx*fy-dy*fx;
      const distance=dx*dx+dy*dy;
      // A seat must be in front of the screen and itself face it. Both distances are on the room floor.
      if(distance>52**2||forward<4||Math.abs(across)>forward+6||toward<4||Math.abs(sideways)>toward+6)continue;
      if(M.restingOn(room(),seat,list()).length)continue;
      candidates.push({seat,distance});
    }
    candidates.sort((a,b)=>a.distance-b.distance);
    for(const {seat} of candidates){
      const point=standingPoint(seat,'rest',from);
      if(!point||((from.gz||0)!==(point.gz||0)&&!M.loftOf(room())?.stair)||planRoute(from,point)?.stop)continue;
      return {item:seat,kind:'sit',point};
    }
    return null;
  }
  function seatedPosition(current){
    return resting&&!walking?{...current,...M.restPoint(room(),resting.item)}:current;
  }
  function approachAppliance(item,kind,directTap=false,focus=item){
    if(kind==='robot_vacuum')startCleaning(item);
    if(M.isHuman()&&!directTap){
      target=item;
      return;
    }
    const now=performance.now();
    const current=position(now);
    const watching=(kind==='tv'||kind==='monitor')&&screenSeat(focus,current);
    start=watching&&watching.item===resting?.item&&!walking?current:seatedPosition(current);
    target=item;
    resting=watching?{item:watching.item,kind:watching.kind,screen:true}:null;
    standing=watching?.point||standingPoint(focus,kind);
    if(!standing){standing=current;start=null;walking=false;reaction=null;return}
    started=Math.max(now,perchDescent?.until||0);
    walking=!still()&&Math.hypot(standing.x-start.x,standing.y-start.y)>1;
    reaction={itemId:item.id,kind,directTap,focus,wall:baseKey(item.k)==='wall_ac',arrives:started+(walking?approachMs:0)};
    if(kind==='purifier' && M.canClimbCatTower()){
      const {x,y,s}=M.place(room(),tone(),item);
      if(s.perch){
        const anchor=([px,py])=>({x:x+(item.f?s.w-1-px:px),y:y+py,depth:item.x+item.y});
        reaction.perch={step:anchor(s.perch.step),seat:anchor(s.perch.seat)};
      }
    }
    if(!still())animate();
  }
  // Can the cleaner body stand at (x, y) facing turn? Floor that exists, no furniture, no stair, no step.
  function robotFree(item,x,y,turn,obstacles=obstacleItems()){
    const probe={...item,x,y,turn,f:turn%2};
    const r=room(),{W,D}=M.roomData(r),{w,d}=M.dims(probe);
    if(x<0||y<0||x+w>W||y+d>D||(r==='B'&&x+w>52&&y+d>48))return false;
    if(probe.lv===2){
      if(!M.fitsLoft(r,probe))return false;
    }else if(!M.fitsFloor(r,probe)||M.loftObstacle(r,probe)||M.robotCrossesStep(r,probe,0)||M.zone(r,probe)!==M.zone(r,item))return false;
    return !obstacles.some(o=>{
      if(o.id===item.id||!visible(o)||!M.products[o.k].layer||M.isWall(o)||(o.lv===2)!==(item.lv===2))return false;
      const s=M.dims(o);return x<o.x+s.w&&x+w>o.x&&y<o.y+s.d&&y+d>o.y;
    });
  }
  function robotBody(home,x,y,turn){
    return {...home,x,y,turn,f:turn%2,...(M.products[home.k].hasDock?{robotPart:'mobile'}:{})};
  }
  const loftLane=o=>o.lv!==2||M.fitsLoft(room(),o,o.x,o.y,3);
  // Replan from the current pose. Keep a small buffer from loft edges once the cleaner leaves the dock.
  function wanderLeg(w,now,cat){
    const from=w.body,heading=M.heading(from);
    if(!loftLane(from)){
      const exit=cleanerPath(w,now,cat,loftLane);
      if(exit&&exit.goal)w.dockGate=exit.goal;
      return exit;
    }
    const side=Math.random()<.5?1:3;
    const turns=[heading,(heading+side)%4,(heading+4-side)%4,(heading+2)%4],obstacles=obstacleItems();
    for(const turn of turns){
      const [dx,dy]=M.frontStep(turn);
      let run=0;
      while(run<24){
        const x=from.x+dx*(run+1),y=from.y+dy*(run+1),candidate=robotBody(w.home,x,y,turn);
        if(!robotFree(w.home,x,y,turn,obstacles)||!loftLane(candidate)||robotOverlapsCharacter(candidate,cat))break;
        run++;
      }
      if(!run)continue;
      const length=Math.min(run,4+Math.floor(Math.random()*17));
      return {x0:from.x,y0:from.y,x1:from.x+dx*length,y1:from.y+dy*length,turn,t0:now,t1:now+length/ROBOT_SPEED};
    }
    return null;
  }
  // The dock can be flush with two edges. Search for its short exit across both axes
  // and reserve the inset for normal cleaning and the return trip.
  function cleanerPath(w,now,cat,reached,allowed=()=>true,trace=false){
    const from=w.body,{home}=w,key=(x,y)=>x+','+y;
    const seen=new Map([[key(from.x,from.y),null]]),queue=[from],obstacles=obstacleItems();
    let goal=null;
    for(let index=0;index<queue.length&&seen.size<20000&&!goal;index++){
      const {x,y}=queue[index];
      for(let turn=0;turn<4;turn++){
        const [dx,dy]=M.frontStep(turn),nx=x+dx,ny=y+dy,k=key(nx,ny);
        if(seen.has(k)||!robotFree(home,nx,ny,turn,obstacles))continue;
        const probe=robotBody(home,nx,ny,turn);
        if(!allowed(probe)||robotOverlapsCharacter(probe,cat))continue;
        seen.set(k,[x,y,turn]);queue.push(probe);
        if(reached(probe)){goal=probe;break}
      }
    }
    if(!goal)return null;
    const steps=[],path=trace?[goal]:null;
    for(let k=key(goal.x,goal.y);seen.get(k);){
      const [x,y,turn]=seen.get(k);steps.push(turn);
      if(path)path.push(robotBody(home,x,y,turn));
      k=key(x,y);
    }
    const turn=steps.at(-1),[dx,dy]=M.frontStep(turn);
    let length=1;
    while(steps.at(-1-length)===turn)length++;
    return {x0:from.x,y0:from.y,x1:from.x+dx*length,y1:from.y+dy*length,turn,t0:now,t1:now+length/ROBOT_SPEED,goal,path};
  }
  function homeLeg(w,now,cat,trace=false){
    const at=(a,b)=>a.x===b.x&&a.y===b.y;
    const gate=w.dockGate;
    if(!gate||at(w.body,gate)||!loftLane(w.body))w.docking=true;
    const goal=w.docking?w.home:gate;
    return cleanerPath(w,now,cat,body=>at(body,goal),w.docking?undefined:loftLane,trace);
  }
  function makeRoomForCleaner(w,now,cat){
    if((walking&&!robotWait)||perchDescent||cat.gx==null||cat.perchPose)return;
    const r=room(),loft=w.home.lv===2?M.loftOf(r):null,z=loft?.z||0;
    if(Math.abs((cat.gz||0)-z)>8)return;
    // Only move the character if the return is possible with the character out of the way.
    const route=homeLeg(w,now,null,true);
    if(!route)return;
    const returnSprites=[w.body,w.home,...route.path].map(body=>({location:M.place(r,tone(),body),flip:body.f}));
    const furniture=obstacleItems().filter(o=>visible(o)&&M.products[o.k].layer&&!M.isWall(o)&&(o.lv===2)===!!loft)
      .map(o=>{const {w,d}=M.dims(o);return [o.x-catMargin,o.y-catMargin,o.x+w+catMargin,o.y+d+catMargin]});
    const {w:bw,d:bd}=M.blockSize(r);
    const onFloor=loft?(x,y)=>loft.cells.has(Math.floor(x/bw)+','+Math.floor(y/bd)):(x,y)=>M.onFloor(r,x,y);
    const from=seatedPosition(cat),spots=[];
    for(let dx=-20;dx<=20;dx+=2)for(let dy=-20;dy<=20;dy+=2){
      const distance=dx*dx+dy*dy;
      if(!distance||distance>400)continue;
      const x=cat.gx+dx,y=cat.gy+dy;
      if(!onFloor(x-catMargin,y)||!onFloor(x+catMargin,y)||!onFloor(x,y-catMargin)||!onFloor(x,y+catMargin)||
        furniture.some(block=>insideBlock(block,x,y)))continue;
      const point=floorPoint(x,y,z);
      if(!returnSprites.some(({location,flip})=>spriteNearCharacter(point,location,flip,14)))spots.push({point,distance});
    }
    spots.sort((a,b)=>a.distance-b.distance);
    const next=spots.find(({point})=>!planRoute(from,point)?.stop)?.point;
    if(!next)return;
    start=from;standing=next;started=now;walking=true;resting=null;robotWait=routeMemo=null;
    if(reaction?.itemId===w.home.id&&reaction.kind==='robot_vacuum')reaction=null;
    // The cleaner waits for the short sidestep before trying the same passage again.
    w.next=now+approachMs;
  }
  function startCleaning(item,ms=ROBOT_CLEAN_MS){
    if(still()||wanders.has(item.id))return;
    const now=performance.now(),home={...item};
    wanders.set(item.id,{home,body:home,until:now+ms,next:now,leg:null});
    animate();
  }
  function stopCleaning(itemId){
    const w=wanders.get(itemId);
    if(w)w.until=Math.min(w.until,performance.now());
  }
  function wanderBody(w,now,cat){
    if(!w.returning&&now>=w.until){w.returning=true;w.leg=null;w.next=now}
    if(w.returning&&w.body.x===w.home.x&&w.body.y===w.home.y)return null;
    if(!w.leg&&now>=w.next){
      w.leg=w.returning?homeLeg(w,now,cat):wanderLeg(w,now,cat);
      if(!w.leg){
        w.next=now+350;
        if(w.returning)makeRoomForCleaner(w,now,cat);
      }
    }
    const leg=w.leg;
    if(leg){
      const {x,y,arrived}=M.robotLegPosition(leg,now);
      const next=robotBody(w.home,x,y,leg.turn);
      if(!robotFree(w.home,x,y,leg.turn)||robotOverlapsCharacter(next,cat)){
        w.leg=null;w.next=now+350;
      }else{
        w.body=next;w.leftDock=true;
        if(arrived){w.leg=null;w.next=now+170}
      }
    }
    return w.body;
  }
  function stopReaction(){
    if(!reaction)return;
    const now=performance.now(),current=position(now);
    if(current.perchPose&&!still()&&!perchDescent){
      // Reverse only the part of the climb that the cat has actually completed.
      const elapsed=Math.min(perchDuration,Math.max(0,now-reaction.arrives));
      perchDescent={until:now+elapsed,itemId:reaction.itemId,perch:reaction.perch,floor:standing};
      animate();
    }
    if(!current.perchPose)standing=current;
    walking=false;start=null;reaction=null;
  }
  function frame(){
    if(editMode)return;
    const now=performance.now();
    if(perchDescent&&(still()||now>=perchDescent.until))perchDescent=null;
    const remaining=perchDescent?perchDescent.until-now:0;
    const wasWalking=walking;
    let cat=perchDescent?perchPosition(perchDescent.floor,perchDescent.perch,remaining):position(now);
    if(lastCat&&wasWalking&&[...wanders.values()].some(w=>w.leftDock&&robotOverlapsCharacter(w.body,cat))){
      // Replan around the current body instead of crossing it or blocking the whole room.
      cat=waitForCleaner(lastCat,now);
    }
    const waiting=walking&&robotWait?.from===start;
    lastCat=cat;
    stepDreamStage(now);
    let pose=null;
    if(dream&&!playback&&!walking&&reaction?.kind==='air'){
      reaction.windStartedAt??=now;
      if(now-reaction.windStartedAt>=reactionCycleMs)stopReaction();
    }
    const active=cleaningRuns[0]||reaction;
    if(perchDescent){
      pose={kind:'purifier',itemId:perchDescent.itemId,perchPose:cat.perchPose};
    }else if(active&&!walking&&(!M.isHuman()||active.directTap)){
      const elapsed=Math.max(0,now-active.arrives);
      const progress=still() ? 0.7 : (elapsed%reactionCycleMs)/reactionCycleMs;
      const settle=still()?1:Math.min(1,elapsed/450);
      pose={kind:active.kind,itemId:active.itemId,wall:active.wall,progress,settle,perchPose:cat.perchPose};
      if(active.directTap){
        pose.directTap=true;
        pose.human=M.isHuman();
        pose.once=still() ? .65 : Math.min(1,elapsed/2400);
        pose.dryer=M.products[target?.k]?.catalogFamily==='건조기';
      }
    }
    const customTV=playback?.custom&&target&&recipeEffects[target.id]==='tv-on';
    const screen=customTV?target:poweredScreen;
    const movingUnits=new Map();
    for(const [itemId,w] of wanders){
      const body=wanderBody(w,now,cat);
      if(!body){wanders.delete(itemId);continue}
      if(w.leftDock)movingUnits.set(itemId,body);
    }
    if(playback?.dreamPreview){
      // The cleaner's path stays on the floor as a pale trail.
      for(const body of movingUnits.values()){
        const {w,d}=M.dims(body),point=[body.x+w/2,body.y+d/2],last=dreamTrail.at(-1);
        if(!last||Math.hypot(point[0]-last[0],point[1]-last[1])>=2)dreamTrail.push([...point,now]);
      }
    }
    // The trail fades away a few seconds after the cleaner has passed.
    while(dreamTrail.length&&now-dreamTrail[0][2]>PREVIEW_TRAIL_MS)dreamTrail.shift();
    if(reaction?.kind==='robot_vacuum'&&now>reaction.arrives+ROBOT_WATCH_MS){stopReaction();pose=null}
    const movingRobot=movingUnits.get(target?.id)||null;
    const tvLoc=target&&M.place(room(),tone(),movingRobot||reaction?.focus||target);
    const destination=walking&&standing;
    // While walking around furniture the cat faces the way it is going, not the way of the goal.
    const heading=walking&&cat.heading&&(cat.heading.x||cat.heading.y)?cat.heading:null;
    const dx=heading?heading.x:destination?destination.x-start.x:tvLoc?tvLoc.x+tvLoc.s.w/2-cat.x:0;
    const dy=heading?heading.y:destination?destination.y-start.y:tvLoc?tvLoc.y+tvLoc.s.h/3-cat.y:0;
    let facingLeft=dx<0;
    if(perchDescent){
      const next=remaining>470?perchDescent.perch.step:perchDescent.floor;
      facingLeft=next.x<cat.x;
    }
    const watched=pose?.kind==='robot_vacuum'?wanders.get(pose.itemId):null;
    if(watched){
      const body=movingUnits.get(pose.itemId)||watched.home,loc=M.place(room(),tone(),body);
      const offsetX=loc.x+loc.s.w/2-cat.x,offsetY=loc.y+loc.s.h/2-cat.y;
      facingLeft=offsetX<0;pose.watchingCleaner=true;
      pose.gazeX=Math.min(2,Math.abs(offsetX)/8);pose.gazeY=Math.max(-1,Math.min(1,-offsetY/12));
    }
    const mist=reaction?.kind==='humidifier'&&target&&savedPower(target)!==false?{itemId:reaction.itemId,
      phase:still() ? .42 : ((now-started)%2800)/2800}:null;
    const rest=resting&&!walking&&list().includes(resting.item)?{
      itemId:resting.item.id,kind:resting.kind,point:M.restPoint(room(),resting.item),heading:M.heading(resting.item)
    }:null;
    const screenGaze=(pose?.kind==='monitor'||pose?.kind==='tv')&&target?M.frontStep(M.heading(target)):null;
    const appliances={};
    for(const item of list()){
      const on=savedPower(item),kind=productKind(item);
      if((!dream||kind!=='air')&&on!==undefined&&model.powerToggleKinds.has(kind)){
        const mode=model.commonModes[savedMode(item)];
        appliances[item.id]=on&&mode?.kind===kind?mode.actionId:model.powerEffect(kind,on);
      }
    }
    return {cat,rest,actorTap:!!reaction?.directTap||!!resting||(walking&&!target),reaction:pose,mist,movingRobot,movingUnits,
      focusedProduct:panel==='scanPlaced'?placedFromScan?.id:panel==='product'?target?.id:null,
      tapGlow:still()?0:Math.max(0,1-(now-productTapTime)/200),depth:cat.depth,
      time:still()?0:now,walking:!perchDescent&&walking&&!waiting,
      facingAway:screenGaze?screenGaze[0]+screenGaze[1]>0:dy<0,facingLeft,
      facingSide:walking?Math.abs(dx)>Math.abs(dy)*.65:Math.abs(dx)>12,tv:screen?.id,
      appliances:{...appliances,...recipeEffects},playing:!!customTV||!!poweredScreen,
      signals:dreamSignals?{sources:dreamSignals.sources,links:dreamSignals.links,time:still()?0:now}:null,
      trail:playback?.dreamPreview&&dreamTrail.length?dreamTrail.map(([x,y,at])=>[x,y,1-(now-at)/PREVIEW_TRAIL_MS]):null,
      ambient:dreamPreview?.ambient.any?{...dreamPreview.ambient,box:roomBounds(room()),time:still()?0:now}:null,
      hud:dreamPreview?{box:roomBounds(room()),clock:dreamPreview.clock,weather:dreamPreview.weather,
        rows:dreamPreview.rows.map(row=>{
          const at=dreamPreview.rowStart[row.id];
          return {...row,progress:at==null?0:still()?1:(now-at)/PREVIEW_HUD_MS};
        })}:null,
      dim:!!playback?.bindings['light-dim']||(playback?.custom&&Object.values(recipeEffects).some(op=>op==='light-off'||op==='light-dim')),
      litLamps,moodBrightness,dimmedLight:my?playback?.bindings['light-dim']:null,
      switchLinks:linking?{from:linking.sw.id,to:[...linking.chosen],
        candidates:lightsInRoom().filter(l=>!linking.taken.has(l.id)&&!linking.chosen.includes(l.id)).map(l=>l.id)}:null,
      lampLit:!my&&!!playback?.bindings['light-dim']};
  }
  function clearScene(){
    perchDescent=null;
    furniture=composerFurniture=null;
    cleaningRuns=[];wanders.clear();lastCat=null;robotWait=null;dreamStage=null;dreamSignals=null;dreamPreview=null;dreamTrail=[];
    if(raf)cancelAnimationFrame(raf);raf=0;walking=false;standing=start=target=playback=reaction=resting=null;
    poweredScreen=null;
    sceneBeforeMovie=null;
  }
  function reset(){
    clearScene();recipeEffects={};litLamps.clear();switchStep.clear();linking=null;panel='idle';render();
  }
  function action(text,fn,primary=false,container=$('lifeActions')){
    const b=document.createElement('button');b.type='button';b.textContent=text;
    if(primary)b.className='primary';
    b.onclick=()=>{try{fn()}catch(e){notice(e.message)}};
    container.append(b);return b;
  }
  function show(title,detail=''){$('lifeTitle').textContent=title;$('lifeDetail').textContent=detail}
  const persistentPowerOn=()=>list().some(o=>usesPowerEffect(o)&&savedPower(o)===true);
  let offAlarm;
  function syncOffAlarm(){
    clearTimeout(offAlarm);
    const now=Date.now(),deadlines=list().map(savedOffAt).filter(at=>Number.isFinite(at)&&at>now);
    if(!deadlines.length)return;
    offAlarm=setTimeout(()=>{
      if(panel==='product'&&target&&savedOffAt(target)<=Date.now())stopReaction();
      render();draw();
    },Math.min(...deadlines)-now);
  }
  function powerButton(item,kind){
    const mood=miniatureLightOf(item)==='mood';
    const on=mood?lightGroup('mood').some(lampOn):deviceOn(item);
    const offAt=savedOffAt(item),pending=offAt>Date.now();
    const clockTime=pending?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'numeric',minute:'2-digit',hourCycle:'h23'}).format(offAt):'';
    $('lifeDetail').textContent=(on?'켜짐':'꺼짐')+(pending?' · '+clockTime+' 꺼짐 예약':'');
    if(kind==='purifier'&&on)$('lifeDetail').textContent+=savedMode(item)==='air-quiet'?' · 취침':' · 자동 청정';
    const label=kind==='tv'?'TV ':kind==='light'?'조명 ':'';
    action(label+(on?'끄기':'켜기'),()=>{
      if(mood){toggleMood(item);return}
      const channel=miniatureChannel(item);
      if(channel){powerMiniature(item,channel);return}
      if(!dreamScreen(item))changePower([[item,!on]]);
      if(isTV(item)||dreamScreen(item))poweredScreen=on?null:item;
      if(on){stopReaction();if(resting?.screen)resting=null}
      else if(!isLamp(item))approachAppliance(item,isTV(item)?'tv':tapKind(item.k)||'inspect',true);
      setPanel('product');
    },true);
    if(mood){
      if(miniature.moodDimming){
        const label=document.createElement('label'),range=document.createElement('input'),value=document.createElement('output');
        label.className='mood-level';range.type='range';range.min='0';range.max='100';
        range.setAttribute('aria-label','무드등 밝기');
        range.value=String(moodLevel(item));value.textContent=range.value+'%';
        range.oninput=()=>{value.textContent=range.value+'%'};
        range.onchange=()=>{const level=range.valueAsNumber;changePower([[item,level>0]],undefined,level);setPanel('product')};
        label.append('밝기',range,value);$('lifeActions').append(label);
      }
    }
    const modes=model.commonModesFor(kind);
    if(!modes.length)return;
    if(my){
      const select=document.createElement('select');
      select.className='appliance-mode';
      select.setAttribute('aria-label','운전 모드');
      select.add(new Option('운전 모드 선택',''));
      select.options[0].disabled=true;
      for(const mode of modes)select.add(new Option(mode.label,mode.actionId));
      const saved=kind==='air'&&!on?'':savedMode(item);
      select.value=modes.some(mode=>mode.actionId===saved)?saved:'';
      select.onchange=()=>{
        try{
          changePower([[item,true]],select.value);
          if(!on)approachAppliance(item,tapKind(item.k)||'inspect',true);
          setPanel('product');
          $('lifeActions').querySelector('.appliance-mode')?.focus({preventScroll:true});
        }catch(error){notice(error.message)}
      };
      $('lifeActions').append(select);
    }
    if(pending)action('예약 해제',()=>{
      model.setRoomOffAt(space,powerKey(item),null);
      setPanel('product');
    });
  }
  // ---- Arduino miniature (demo accounts only) ----
  // In My Room a tap powers a registered TV, air conditioner or purifier and the miniature on the
  // presenter's desk follows through the server. A change made on the miniature comes back the same way.
  const sentCommands=new Map(),reported=new Set();
  const airModes={'air-cool':'cool','air-dry':'dry','air-fan':'fan'};
  let airQueue=Promise.resolve(),airPosts=0;
  let ceilingQueue=Promise.resolve(),ceilingPosts=0;
  let moodQueue=Promise.resolve(),moodPosts=0;
  const moodLevel=item=>item&&lampOn(item)?moodBrightness.get(item.deviceId)??100:0;
  function toggleMood(item){
    const lamps=lightGroup('mood');
    const on=!lamps.some(lampOn);
    stopReaction();target=item;
    changePower(lamps.map(light=>[light,on]));
    if(on)approachAppliance(item,'lamp',true);
    syncLightSwitch(lightGroup('mood'));
    setPanel('product');
  }
  const miniatureChannel=item=>my&&!readOnly&&item?.deviceId&&!item.exhibit&&item.bundleId==null?
    Object.keys(miniature?.bindings||{}).find(channel=>miniature.bindings[channel]===item.deviceId):undefined;
  const miniatureItem=device=>list().find(item=>miniatureChannel(item)===device);
  // Light groups: every wall light is one of the three ceiling lights, one mood channel drives both bed lights together.
  const miniatureLights={ceiling:'벽 조명',mood:'무드등'};
  const miniatureLightOf=item=>!my||readOnly||!miniature?.lights||!item||item.exhibit||item.bundleId!=null?null:
    item.k==='wall_light'?'ceiling':M.products[item.k]?.modelCode==='GKW-MD082'?'mood':null;
  const lightGroup=device=>{
    const lights=list().filter(item=>miniatureLightOf(item)===device);
    // Keep the order of a switch linked to exactly these lights, so light 1·2·3 on the board are buttons 1·2·3.
    const sw=list().find(o=>isSwitch(o)&&linkedLights(o).length===lights.length&&linkedLights(o).every(l=>lights.includes(l)));
    return sw?linkedLights(sw):lights.sort((a,b)=>a.id-b.id);
  };
  // What the room shows for each miniature device: on or off, plus which ceiling lights are lit.
  function miniatureSnapshot(){
    if(!miniature)return null;
    const shown={};
    for(const device of Object.keys(miniature.devices)){
      if(Object.hasOwn(miniatureLights,device)){
        const lights=lightGroup(device);
        if(device==='mood'&&lights.length&&miniature.moodDimming)shown.mood=Math.max(...lights.map(moodLevel));
        else if(lights.length)shown[device]=ceilingPattern(device,lights)??lights.some(lampOn);
      }else{
        const item=miniatureItem(device);
        if(item&&device==='air')shown.air=deviceOn(item)?airModes[savedMode(item)]||'cool':false;
        else if(item)shown[device]=device==='purifier'&&deviceOn(item)&&savedMode(item)==='air-quiet'?'sleep':deviceOn(item);
      }
    }
    return shown;
  }
  function sendMiniatureChanges(before){
    const after=miniatureSnapshot();
    for(const [device,value] of Object.entries(after||{})){
      if(before[device]===undefined||before[device]===value)continue;
      if(device==='air'){
        // Preserve mode order even when the user changes it during a routine's save.
        airPosts++;
        airQueue=airQueue.then(()=>sendMiniature('air',value?'on':'off',undefined,undefined,undefined,value||undefined))
          .finally(()=>{airPosts--});
        continue;
      }
      if(device==='purifier'){
        sendMiniature(device,value?'on':'off',undefined,undefined,undefined,value==='sleep'?'sleep':undefined);
        continue;
      }
      if(device==='mood'&&typeof value==='number'){
        moodPosts++;
        moodQueue=moodQueue.then(()=>sendMiniature('mood',value?'on':'off',undefined,undefined,value))
          .finally(()=>{moodPosts--});
        continue;
      }
      // A 100 → 110 transition still needs its own command even though power stays on.
      const pattern=typeof value==='string'?value:undefined;
      const on=pattern!=null?pattern.includes('1'):value;
      if(pattern!=null){
        // Keep rapid switch presses in order, including while the room save is in flight.
        ceilingPosts++;
        ceilingQueue=ceilingQueue.then(()=>sendMiniature(device,on?'on':'off',undefined,pattern))
          .finally(()=>{ceilingPosts--});
      }else sendMiniature(device,on?'on':'off');
    }
  }
  // Bit order follows the linked switch. Other groups keep the on/off protocol.
  function ceilingPattern(device,lights=lightGroup(device)){
    return device==='ceiling'&&lights.length===3?lights.map(light=>lampOn(light)?'1':'0').join(''):undefined;
  }
  function deviceError(message){
    showStatusNotice(document.body.classList.contains('room-overview')?$('placementSaved'):$('notice'),message,3600);
  }
  // The miniature's state is kept in the same saved power as the room's own power buttons.
  function quietly(change){
    miniatureQuiet=true;
    try{change()}finally{miniatureQuiet=false}
  }
  function setMiniaturePower(item,on,mode){
    quietly(()=>changePower([[item,on]],mode));
    if(isTV(item)&&on)poweredScreen=item;
    if(!on&&poweredScreen?.id===item.id)poweredScreen=null;
  }
  // The board's ceiling button lights 1, 1·2, 1·2·3, 2·3, 3 like a three-button switch, so a linked switch
  // continues from the same step.
  function setLightGroup(device,power,pattern){
    const lights=lightGroup(device);
    if(!lights.length)return false;
    const lit=lights.map((light,i)=>pattern&&lights.length===pattern.length?pattern[i]==='1':power==='on');
    quietly(()=>changePower(lights.map((light,i)=>[light,lit[i]])));
    syncLightSwitch(lights);
    return true;
  }
  function syncLightSwitch(lights){
    if(!lights.length)return;
    const sw=list().find(o=>isSwitch(o)&&linkedLights(o).every((l,i)=>l===lights[i])&&linkedLights(o).length===lights.length);
    if(sw){
      const n=lights.length,steps=range(0,2*n-1),on=range(0,n-1).filter(i=>lampOn(lights[i]));
      const step=steps.find(step=>JSON.stringify(switchPattern(n,step))===JSON.stringify(on));
      if(step===undefined)switchStep.delete(sw.id);else switchStep.set(sw.id,step);
    }
  }
  function applyMiniature(state){
    const previous=miniature,before=miniature?.devices,beforePatterns=miniature?.patterns;
    miniature=state;
    let moved=false;
    for(const [device,power] of Object.entries(state.devices)){
      if(Object.hasOwn(miniatureLights,device)){
        if(device==='mood'&&state.moodLevel!=null){
          const mine=state.commands.find(c=>c.id===sentCommands.get(device));
          if(moodPosts||mine?.status==='pending'||mine?.status==='sent')continue;
          const level=state.moodLevel,lights=lightGroup(device);
          const changed=previous?.moodDimming!==state.moodDimming||level!==previous?.moodLevel;
          const failed=mine&&!reported.has(mine.id)&&['failed','timeout'].includes(mine.status);
          if(!changed&&!failed)continue;
          if(lights.length)quietly(()=>changePower(lights.map(item=>[item,level>0]),undefined,level));
          syncLightSwitch(lights);moved=true;
          continue;
        }
        const pattern=state.patterns?.[device];
        if(before?.[device]===power&&beforePatterns?.[device]===pattern)continue;
        const mine=state.commands.find(c=>c.id===sentCommands.get(device));
        // An acknowledgement for the preceding step must not rewind the switch.
        if(device==='ceiling'&&(ceilingPosts||mine?.status==='pending'||mine?.status==='sent'))continue;
        const shown=lightGroup(device).some(lampOn);
        // Already matching (for example the answer to this room's own switch press): keep which lights the room shows.
        // On opening the page the lights are always drawn from the miniature.
        if(before&&shown===(power==='on')&&(device!=='ceiling'||!pattern||pattern===ceilingPattern(device)))continue;
        if(setLightGroup(device,power,pattern))moved=true;
        continue;
      }
      const air=device==='air',purifier=device==='purifier';
      const mine=state.commands.find(c=>c.id===sentCommands.get(device));
      const failed=(air||purifier)&&mine&&!reported.has(mine.id)&&['failed','timeout'].includes(mine.status);
      const modeChanged=air?state.airMode!==previous?.airMode:purifier&&state.purifierMode!==previous?.purifierMode;
      if(before?.[device]===power&&!modeChanged&&!failed)continue;
      if(air&&airPosts)continue;
      if((air||purifier)&&(mine?.status==='pending'||mine?.status==='sent'))continue;
      const item=miniatureItem(device);
      const mode=air&&power==='on'?'air-'+(state.airMode||'cool'):
        purifier&&state.purifierMode==='sleep'?'air-quiet':undefined;
      // An acknowledgement of the current AC setting must not replace an open selector.
      if(air&&item&&savedPower(item)===(power==='on')&&(power==='off'||savedMode(item)===mode))continue;
      if(item){setMiniaturePower(item,power==='on',mode);moved=true}
    }
    for(const id of sentCommands.values()){
      const command=state.commands.find(c=>c.id===id);
      if(!command||reported.has(id)||command.status==='pending'||command.status==='sent')continue;
      reported.add(id);
      if(command.status==='timeout')deviceError('기기가 응답하지 않았어요. 연결을 확인해 주세요.');
      else if(command.status==='failed')deviceError('기기를 제어하지 못했어요. 다시 시도해 주세요.');
    }
    if(moved){
      if(panel==='product'&&target&&(miniatureLightOf(target)||isSwitch(target)||miniatureChannel(target)))render();
      draw();if(persistentPowerOn()&&!still())animate();
    }
  }
  async function readMiniature(){
    clearTimeout(miniatureTimer);miniatureTimer=0;
    try{
      const response=await fetch('/api/miniature/status',{cache:'no-store'});
      if(response.status===404){miniature=null;return}
      if(response.ok)applyMiniature(await response.json());
    }catch{}
    if(!document.hidden)miniatureTimer=setTimeout(readMiniature,1000);
  }
  function watchMiniature(){
    readMiniature();
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&miniature&&!miniatureTimer)readMiniature()});
  }
  function powerMiniature(item,device){
    const power=deviceOn(item)?'off':'on';
    // After leaving a routine the previous selection may be empty or another device.
    stopReaction();target=item;
    // Direct AC taps use the same mode-aware dispatch as the selector and routines.
    if(device==='air')changePower([[item,power==='on']]);
    else{
      setMiniaturePower(item,power==='on');
      void sendMiniature(device,power,item.deviceId);
    }
    if(power==='on')approachAppliance(item,device,directInteractions);
    else if(resting?.screen)resting=null;
    setPanel('product');
  }
  async function sendMiniature(device,power,deviceId,pattern,level,mode){
    if(!miniature.connected)return;
    if(mode==='sleep'&&!miniature.purifierControl){
      deviceError('취침 모드는 마이룸에만 적용됐어요.');return;
    }
    try{
      await roomStorage.whenSynced();
      const response=await fetch('/api/miniature/command',{method:'POST',headers:{'X-Miniroom':'1','Content-Type':'application/json'},
        body:JSON.stringify({device,deviceId:deviceId??miniatureItem(device)?.deviceId,power,pattern,level,mode})});
      if(!response.ok)throw Error();
      const data=await response.json();
      sentCommands.set(device,data.command.id);applyMiniature(data);
    }catch{deviceError('기기를 제어하지 못했어요. 다시 시도해 주세요.')}
    setTimeout(readMiniature,300);
  }
  // ---- smart switch ----
  function linkedLights(sw){
    return model.connectedLights(sw,list().filter(o=>visible(o)));
  }
  function productRoutineActions(item){
    if(!dexView?.canSuggest(item))return;
    action('이 제품의 루틴 조합',()=>dexView.openFor(item),true);
  }
  function pressSwitch(sw){
    target=sw;poweredScreen=null;
    const n=gangsOf(sw),lights=linkedLights(sw);
    if(lights.length!==n){if(readOnly)setPanel('product');else beginLink(sw);return}
    // A routine can turn the whole group on outside the manual switch cycle.
    const step=!switchStep.has(sw.id)&&lights.every(lampOn)?2*n-1:((switchStep.get(sw.id)??-1)+1)%(2*n);
    switchStep.set(sw.id,step);
    const on=switchPattern(n,step);
    try{changePower(lights.map((light,i)=>[light,on.includes(i)]))}catch(error){notice(error.message)}
    setPanel('product');
  }
  function switchStatus(sw){
    const n=gangsOf(sw),lights=linkedLights(sw);
    if(lights.length!==n)return '연결된 조명이 없어요. 조명을 연결해야 작동해요.';
    return lights.map((l,i)=>(i+1)+'번 '+(lampOn(l)?'켜짐':'꺼짐')).join(' · ');
  }
  function beginLink(sw){
    const taken=new Set(list().filter(o=>o!==sw&&isSwitch(o)).flatMap(o=>linkedLights(o).map(l=>l.id)));
    const free=lightsInRoom().filter(l=>!taken.has(l.id));
    target=sw;
    linking={sw,chosen:[],taken,gangs:gangsOf(sw)};
    if(free.length<linking.gangs){
      linking=null;setPanel('product');
      notice(gangsOf(sw)+'구 스위치에 연결할 조명이 모자라요 · 연결할 수 있는 조명 '+free.length+'개. 조명을 더 놓아 주세요.');
      return;
    }
    setPanel('switchLink');
  }
  function chooseLight(o){
    if(!isLamp(o)||!visible(o)){notice('조명을 눌러 주세요.');return}
    if(linking.taken.has(o.id)){notice('이미 다른 스위치에 연결된 조명이에요.');return}
    const at=linking.chosen.indexOf(o.id);
    if(at>=0)linking.chosen.splice(at,1);else linking.chosen.push(o.id);
    if(linking.chosen.length<linking.gangs){render();draw();return}
    const {sw,chosen}=linking,before=JSON.stringify(list()),previous=sw.links;
    sw.links=[...chosen];
    if(!save({retryable:true})){
      if(previous)sw.links=previous;else delete sw.links;
      notice('저장하지 못했어요. 잠시 후 다시 시도해 주세요.');render();draw();return;
    }
    checkpoint(before);
    switchStep.delete(sw.id);
    for(const l of chosen)litLamps.delete(l);
    linking=null;
    notice('스위치에 조명 '+chosen.length+'개를 연결했어요.');
    target=sw;setPanel('product');startQueuedLinks();
  }
  // Switches placed during 배치 편집 are linked one after another once editing is done.
  const linkQueue=[];
  function queueLink(sw){
    linkQueue.push(sw.id);
    if(!editMode)startQueuedLinks();
    else notice('스위치를 놓았어요 · 편집을 마치고 나가면 연결할 조명을 고르게 돼요.');
  }
  function startQueuedLinks(){
    if(editMode)return;
    while(linkQueue.length){
      const next=linkQueue.shift(),sw=list().find(o=>o.id===next);
      if(sw&&isSwitch(sw)&&linkedLights(sw).length!==gangsOf(sw)){beginLink(sw);return}
    }
  }
  function cancelLink(){linking=null;setPanel('idle');startQueuedLinks()}
  function setPanel(next,keepReaction=false){
    if(next!=='switchLink')linking=null;
    if(next!=='product'&&!keepReaction)stopReaction();
    panel=next;render();draw();
    if((poweredScreen||persistentPowerOn())&&!still())animate();
  }
  let pendingEditSave=null;
  function saveEditing(){
    if(pendingEditSave)return pendingEditSave;
    if(!editMode||gestureActive())return Promise.resolve(false);
    pendingEditSave=commitEditing().finally(()=>{pendingEditSave=null});
    return pendingEditSave;
  }
  async function commitEditing(){
    const studio=$('view').closest('.studio');
    studio.inert=true;
    try{
      if(!save({retryable:true}))throw Error();
      await roomStorage.whenSynced?.();
    }catch{
      notice('배치를 저장하지 못했어요. 다시 배치 완료를 눌러 주세요.');return false;
    }finally{
      studio.inert=false;
    }
    toggleEdit({keepOverview:true});
    const savedNotice=document.body.classList.contains('room-overview')?$('placementSaved'):$('notice');
    showStatusNotice(savedNotice,'배치를 저장했어요.',2000);
    return true;
  }
  function toggleEdit({keepOverview=false}={}){
    if(readOnly||gestureActive())return;
    if(!editMode&&!enterEditOverview())return;
    showStatusNotice($('stowNotice'),'');
    clearScene();panel='idle';linking=null;editMode=!editMode;select();drawerOpen(false);
    if(my&&editMode)showApplianceDrawer();
    render();refresh();
    if(!editMode&&!keepOverview)leaveEditOverview();
    if(!document.body.classList.contains('room-overview'))home();
    if(editMode)$('firstRoutineHint').hidden=true;
    else queueMicrotask(showFirstRoutine);
    // Leaving the full view settles on its own a moment later; the linking prompt comes after it.
    if(!editMode)setTimeout(startQueuedLinks,400);
  }
  function leaveMovie(destination=previousPanel){
    const draft=destination==='composer'&&playback?.custom?playback:null;
    for(const run of cleaningRuns)stopCleaning(run.itemId);
    if(playback?.dreamPreview){stopReaction();dreamStage=null;dreamSignals=null;dreamPreview=null;dreamTrail=[];for(const id of wanders.keys())stopCleaning(id)}
    playback=null;recipeEffects={};cleaningRuns=[];reaction=null;
    restorePreviewPosition(destination===previousPanel&&!returnToBag);
    const backToBag=returnToBag&&destination===previousPanel;
    returnToBag=false;
    panel=backToBag||draft||destination==='routineBook'?'idle':destination;render();draw();
    if((poweredScreen||reaction)&&!still())animate();
    if(backToBag||destination==='routineBook'){routineMode='mine';openBag()}
    if(draft)openComposer(draft,composerFurniture);
  }
  function restorePreviewPosition(restoreReaction){
    if(sceneBeforeMovie){
      ({target,standing,start,walking}=sceneBeforeMovie);
      resting=sceneBeforeMovie.resting??null;
      if(sceneBeforeMovie.reaction&&restoreReaction){
        reaction={...sceneBeforeMovie.reaction,arrives:performance.now()+sceneBeforeMovie.arrivalOffset};
      }
      started=performance.now()-sceneBeforeMovie.elapsed;sceneBeforeMovie=null;
      if(still())walking=false;
      if(walking)animate();
    }
  }
  let afterBack=null;
  function closeMovie(destination=previousPanel){
    if(history.state?.dotMovie){afterBack=destination;history.back()}
    else leaveMovie(destination);
  }
  window.addEventListener('popstate',()=>{
    if(playback){leaveMovie(afterBack||previousPanel);afterBack=null}
  });
  let revealSavedRoutine=null;
  function persistRoutine(record,options){
    model.saveRoutines([record],options);
    revealSavedRoutine=record.templateId;
  }
  let pendingFurnitureLink=null;
  function saveLabel(item){
    if(!item||!list().includes(item))return '내 루틴에 저장';
    const name=item.k==='bed'?'침대':item.k==='sofa'?'소파':'가구';
    return '저장하고 이 '+name+'에 연결';
  }
  function finishRoutineSave(record,item,toBook=false){
    pendingFurnitureLink=null;
    if(item&&list().includes(item)){
      furniture=item;
      if(!linkSavedRoutine(item,record)){
        pendingFurnitureLink={item,recordId:record.templateId};
        closeMovie('linkRetry');return;
      }
      closeMovie(toBook?'routineBook':'furniture');
    }else closeMovie(toBook?'routineBook':'idle');
    notice(routineName(record)+' 루틴을 저장했어요.');
  }
  function renderLinkRetry(){
    const pending=pendingFurnitureLink;
    const record=model.state.savedRoutines.find(r=>r.templateId===pending?.recordId);
    show('내 루틴에 저장됨',record?routineName(record)+' 루틴을 저장했어요. 가구 연결을 다시 시도할 수 있어요.':'내 루틴에서 저장 상태를 확인해 주세요.');
    if(record&&list().includes(pending.item))action('가구 연결 재시도',()=>{
      if(!list().includes(pending.item)||!linkSavedRoutine(pending.item,record))return;
      furniture=pending.item;pendingFurnitureLink=null;setPanel('furniture');
      notice('저장된 루틴을 가구에 연결했어요.');
    },true);
    action('내 루틴으로',()=>{pendingFurnitureLink=null;setPanel('manageRoutines')});
  }
  function tap(o){
    if(playback||menu)return;
    if(panel==='switchLink'&&linking){if(o)chooseLight(o);return}
    if(isClock(o)){
      if(dream)poweredScreen=null;
      stopReaction();
      approachAppliance(o,'clock',true);
      setPanel('idle',true);
      return;
    }
    if(o&&!menu&&M.restKind(o)){
      if(dream)poweredScreen=null;
      productTapTime=performance.now();stopReaction();takeRest(o);setPanel('idle');return;
    }
    const directTap=directInteractions;
    if(o&&!isAppliance(o.k)&&!isSwitch(o)&&!(directTap&&isLamp(o)))return;
    productTapTime=performance.now();
    const channel=miniatureChannel(o);
    if(channel){powerMiniature(o,channel);return}
    if(miniatureLightOf(o)==='mood'){
      toggleMood(o);return;
    }
    // Overview hides the product controls. Let the owner tap the bedside lamp directly.
    if(!readOnly&&M.products[o?.k]?.modelCode==='GKW-MD082'&&document.body.classList.contains('room-overview')){
      const on=!lampOn(o);
      stopReaction();
      if(dream)poweredScreen=null;
      changePower([[o,on]]);
      if(on)approachAppliance(o,'lamp',true);
      setPanel('idle',true);
      return;
    }
    if(panel==='product'&&reaction&&reaction.itemId===o?.id&&!isSwitch(o))return;
    stopReaction();
    if(isSwitch(o)){
      pressSwitch(o);
      if(directTap&&panel==='product'){
        const lamp=linkedLights(o).find(light=>litLamps.has(light.id));
        approachAppliance(o,'switch',true,M.isHuman()?o:lamp||o);
        draw();
      }
      return;
    }
    if(o||!dream)poweredScreen=(isTV(o)||dreamScreen(o))&&savedPower(o)!==false?o:null;
    const family=M.products[o?.k]?.catalogFamily;
    const inspect=directTap&&['센서','AI 홈 허브'].includes(family);
    const kind=tapKind(o?.k)||(directTap&&isLamp(o)?'lamp':inspect?'inspect':null);
    if(kind){
      const off=o&&savedPower(o)===false;
      approachAppliance(o,off&&model.powerToggleKinds.has(productKind(o))?'inspect':kind,directTap);
      setPanel('product');
      return;
    }
    if(isTV(o)){
      if(my&&!hasHome()){setPanel('setup');return}
      if(directTap||poweredScreen)approachAppliance(o,poweredScreen?'tv':'inspect',directTap);
      setPanel('product');return;
    }
    resting=null;
    if(!friend||o&&M.products[o.k].catalogFamily){
      standing=position(performance.now());walking=false;
      target=o;
    }
    if(o&&M.products[o.k].catalogFamily){setPanel('product');return}
    furniture=null;setPanel('idle');
  }
  // A second tap toggles rest only after the character has reached the furniture.
  let resting=null;
  function takeRest(o){
    const now=performance.now(),current=position(now),sameItem=resting?.item===o;
    if(sameItem&&walking)return;
    const approach=sameItem?current:standingPoint(o,'rest',current);
    if(!approach){standing=current;start=null;walking=false;resting=null;target=null;draw();return}
    // Keep the clear floor point for routing, with a screen offset from the seat to start the walk.
    start=seatedPosition(current);
    target=sameItem?null:o;reaction=null;
    standing=approach;started=now;
    walking=!still()&&Math.hypot(standing.x-start.x,standing.y-start.y)>1;
    resting=sameItem?null:{item:o,kind:M.restKind(o)};
    draw();animate();
  }
  function beginCleaningScene(effects){
    const robots=list().filter(o=>effects[o.id]==='robot_vacuum');
    if(!robots.length)return;
    const now=performance.now(),current=position(now);
    sceneBeforeMovie={target,standing,start,walking,elapsed:now-started,reaction,
      arrivalOffset:reaction?reaction.arrives-now:0};
    reaction=null;
    target=robots[0];start=current;started=now;
    cleaningRuns=robots.map(item=>({itemId:item.id,kind:'robot_vacuum'}));
    standing=M.isHuman()?current:standingPoint(target,'cleaning');
    walking=!still()&&Math.hypot(standing.x-current.x,standing.y-current.y)>1;
    for(const run of cleaningRuns)run.arrives=now+(walking?approachMs:0);
    for(const item of robots)startCleaning(item);
  }
  const kindName=kind=>groups[kind]?.label||({tv:'TV',light:'조명'})[kind]||'기기';
  function supportsSavedStep(unit,step){
    if(step.kind==='hub'||step.kind==='switch')return model.customOptions(unit).some(a=>a.actionId===step.operation);
    if(step.family==='조명스위치'&&unit.k?.startsWith('catalog:switch:')&&!model.customOptions(unit).length)return false;
    if(step.family)return matchFamily?.(unit,step.family)||(step.family==='조명스위치'&&unit.registeredLight);
    return model.customOptions(unit).some(op=>op.actionId===(step.operation||step.actionId));
  }
  // Custom actions can run without a sprite. Built-in routines need their required unit in this room.
  function shelfState(record,devices){
    const summary=[];
    const steps=record.actions;
    for(const step of steps){
      const deviceId=record.bindings[step.actionId];
      const unit=devices.find(d=>d.id===deviceId&&supportsSavedStep(d,step));
      if(!unit){
        if(step.required)return {next:'repair',step,detail:kindName(step.kind)+' 다시 연결'};
        continue;
      }
      const name=ProductCatalog.unitTitle(unit,M.products[unit.k]);
      if(!record.custom){
        const location=placedRoom(unit.id);
        if(location!==room()){
          if(!step.required)continue;
          if(location)return {next:'visit',unit,location,detail:(activeRooms.length===1?'방':M.names[location])+'에서 '+name+' 보기'};
          return {next:'place',unit,detail:name+' 다시 놓기'};
        }
      }
      const setting=step.label||(step.kind==='light'?'밝기 '+step.value+'%':'켜기');
      summary.push(name+' '+setting);
    }
    return {next:'play',detail:summary.join(' · ')};
  }
  const runIntentKey='miniroom.run-from-inventory.'+(accountSnapshot?.user.id||'local');
  let resultPlayback=null;
  function runSaved(record,from){
    if(!my||playback)return;
    if(record.dexId||record.personal){
      if(shelfState(record,model.registeredAppliances()).next==='repair'){editDex(record);return}
      playCustom(record,from);
    }else if(record.custom)runCustom(record,from,from==='furniture'?furniture:null);
    if(playback)showRunResults(record);
  }
  function resultFamily(unit,step){
    return M.products[unit?.k]?.catalogFamily||unit?.category||step?.family||kindName(unit?.kind||step?.kind);
  }
  function routineSetting(unit,step){
    const op=step.operation||step.actionId;
    let family=resultFamily(unit,step),label=step.label||op;
    const power=model.powerOperations[op];
    if(op==='switch-on'||op==='switch-off'){
      const sw=list().find(o=>o.deviceId===unit?.id&&isSwitch(o));
      const lights=sw?linkedLights(sw):[];
      family=lights.length&&lights.every(o=>miniatureLightOf(o)==='ceiling')?'천장 조명':'스위치 연결 조명';
      label=power.value?'전체 켜짐':'전체 꺼짐';
    }else if(op==='air-quiet')label='취침';
    else if(op==='light-dim'&&Number.isFinite(step.value))label='밝기 '+step.value+'%';
    else if(op==='air-cool'&&Number.isFinite(step.value))label='냉방 '+step.value+'℃';
    else if(op===model.airOffTimer.actionId&&Number.isInteger(step.value))label=step.value+'시간 후 꺼짐';
    else if(power&&power.kind!=='hub'&&label===power.label&&/-(on|off)$/.test(op))label=power.value?'켜짐':'꺼짐';
    if(M.products[unit?.k]?.modelCode==='GKW-MD082')family='무드등';
    return {family,label};
  }
  function showRunResults(record){
    const run=playback,box=$('runResults'),rows=box.querySelector('ul');
    resultPlayback=run;rows.replaceChildren();box.hidden=false;
    $('routinePreviewBadge').textContent='루틴 실행';
    const units=model.registeredAppliances();
    function row(title,family){
      const li=document.createElement('li'),name=document.createElement('span'),status=document.createElement('strong');
      if(family){
        const category=document.createElement('b');
        category.className='result-family';category.textContent=family;name.append(category);
      }
      name.append((family?' · ':'')+title);li.append(name,status);
      rows.append(li);return status;
    }
    async function dispatch(step,deviceId,status){
      try{
        await roomStorage.whenSynced();
        if(playback!==run)return;
        const operation=step.operation||step.actionId;
        if(operation==='light-dim'&&step.value>0&&step.value<100&&!miniature?.moodDimming&&
           miniatureLightOf(list().find(o=>o.deviceId===deviceId))==='mood'){
          status.textContent='밝기를 조절할 수 없어요.';
          return;
        }
        const response=await fetch('/api/members/demo-routine-step',{method:'POST',signal:AbortSignal.timeout(7000),
          headers:{'Content-Type':'application/json','X-Miniroom':'1'},
          body:JSON.stringify({owner:accountSnapshot.user.id,home:model.homeSource,templateId:record.templateId,deviceId,actionId:step.actionId,operation})});
        if(!response.ok)throw Error();
        const result=await response.json();
        if(playback!==run)return;
        if(result.deviceId!==deviceId||result.actionId!==step.actionId||result.operation!==operation)throw Error();
        status.textContent=conditions.deviceOutcome(result);
        if(result.status==='confirmed'){
          const item=list().find(o=>o.deviceId===deviceId&&visible(o));
          if(item){
            if(operation===model.airOffTimer.actionId){
              if(Number.isFinite(result.offAt))model.setRoomOffAt(space,powerKey(item),result.offAt);
              syncOffAlarm();return;
            }
            const affected=['switch','hub'].includes(productKind(item))?
              model.controlledLights(item,list().filter(o=>visible(o))):[item];
            const brightness=operation==='light-dim'?(result.value??step.value):undefined;
            const on=brightness!=null?brightness>0:(model.powerOperations[operation]?.value??true);
            changePower(affected.filter(o=>model.powerToggleKinds.has(productKind(o))).map(o=>[o,on]),
              model.commonModes[operation]?.actionId,brightness);
            if(isSwitch(item))switchStep.delete(item.id);
            if(operation==='robot-pause')stopCleaning(item.id);
            draw();
          }
        }
      }catch{
        // A transport error gives us no device acknowledgement.
      }
    }
    let pending=Promise.resolve();
    for(const step of run.actions){
      const id=run.bindings[step.actionId],unit=units.find(d=>d.id===id);
      if(!id)continue;
      const {family,label}=routineSetting(unit,step);
      const status=row(label,family);
      if(!accountSnapshot||model.homeSource==='unavailable')continue;
      pending=pending.then(()=>dispatch(step,id,status));
    }
  }
  function useShelfRoutine(record,status){
    if(status.next==='place'){
      startBagPlacement(status.unit,toggleEdit,()=>{
        if(editMode)toggleEdit();
        setPanel('idle');
      });
      return;
    }
    if(status.next==='visit'){
      focusPlacement(status.location,o=>o.deviceId===status.unit.id);
      setPanel('idle');return;
    }
    if(status.next==='repair'){
      if(record.dexId||record.personal){editDex(record);return}
      repairingRecord=record;setPanel('repairStep');
      return;
    }
    runSaved(record,'idle');
  }
  let repairingRecord=null;
  function renderStepRepair(){
    const record=repairingRecord,devices=model.placedRoutineAppliances();
    const status=shelfState(record,devices);
    if(status.next!=='repair'){setPanel('idle');return}
    const step=status.step;
    const choices=devices.filter(d=>supportsSavedStep(d,step)&&
      (!record.custom||!Object.values(record.bindings).includes(d.id)||record.bindings[step.actionId]===d.id));
    show(routineName(record),choices.length?status.detail+' · '+(step.label||'동작'):kindName(step.kind)+' · 연결할 기기가 없어요.');
    if(choices.length){
      const field=document.createElement('label'),pick=document.createElement('select');
      field.append('대체 '+kindName(step.kind),pick);pick.add(new Option('기기 선택',''));
      for(const unit of choices)pick.add(new Option(ProductCatalog.unitTitle(unit,M.products[unit.k]),unit.id));
      $('lifeActions').append(field);
      const confirm=action('연결 변경',()=>{
        const updated={...record,bindings:{...record.bindings,[step.actionId]:pick.value}};
        persistRoutine(updated);setPanel('idle');
      },true);
      confirm.disabled=true;pick.onchange=()=>{confirm.disabled=!pick.value};
    }
    if(record.custom)action('동작 수정',()=>{setPanel('idle');openComposer(record)});
    action('취소',()=>setPanel('idle'));
  }
  function showDex(){
    if(dexView)dexView.open();else location.assign(inventoryUrl('dream',{dex:'open'}));
  }
  function openShelfAdd(){
    if(my){
      if(!model.placedRoutineAppliances().length){notice('마이룸에 등록 가전을 먼저 배치해 주세요.');return}
      const dialog=$('shelfAdd'),choices=$('shelfChoices');choices.replaceChildren();
      action('직접 만들기',()=>{dialog.close();personalEditor(null)},true,choices);
      action('도감에서 가져오기',()=>{dialog.close();showDex()},false,choices).classList.add('room-primary-action');
      dialog.showModal();return;
    }
    showDex();
  }
  let renderFriendSettings,personalEditor=null,matchFamily=null,syncHomeWatch=null;
  let pendingLocationRuns=[];
  function runNextLocationRoutine(){
    if(!pendingLocationRuns.length||document.hidden||editMode||playback||document.querySelector('dialog[open]')||
       !['idle','manageRoutines','product'].includes(panel))return;
    const placed=model.placedRoutineAppliances();
    while(pendingLocationRuns.length){
      const {templateId,anchorId,event}=pendingLocationRuns.shift();
      const record=model.state.savedRoutines.find(r=>r.templateId===templateId&&r.anchorId===anchorId&&r.condition?.event===event);
      if(record&&shelfState(record,placed).next==='play'){
        runSaved(record,'idle');return;
      }
    }
  }
  let importedCopies=accountSnapshot?.routineImports||[];
  function unconfiguredCopies(records){
    return importedCopies.filter(copy=>!records.some(r=>r.importId===copy.id||r.templateId==='friend-import-'+copy.id||r.templateId==='dex-import-'+copy.id));
  }
  function configureCopy(copy){
    if(!my){location.assign(inventoryUrl('my',{friendImport:copy.id,equipCopy:'1'}));return}
    if($('routineBag').open)$('routineBag').close();
    return personalEditor(copy.dexId??null,{copy,equip:true});
  }
  function canConfigureCopy(copy,units){
    const available=units.slice();
    return copy.steps.filter(s=>s.required).every(step=>{
      const index=available.findIndex(d=>supportsSavedStep(d,step));
      if(index<0)return false;
      available.splice(index,1);return true;
    })&&copy.steps.some(step=>units.some(d=>supportsSavedStep(d,step)));
  }
  function hasPlacedRoutineDevices(record,placed){
    return record.actions.some(step=>record.bindings?.[step.actionId])&&record.actions.every(step=>{
      const id=record.bindings?.[step.actionId];
      return !id&&!step.required||placed.some(unit=>unit.id===id&&supportsSavedStep(unit,step));
    });
  }
  function editDex(record){
    const copy=importedCopies.find(c=>c.id===record.importId);
    return personalEditor(record.dexId??null,{prior:record,copy:copy||(record.importId?{id:record.importId}:null)});
  }
  const openConditions=conditions?.conditionEditor({model,render,notice,resultFamily,run:record=>useShelfRoutine(record,shelfState(record,model.registeredAppliances()))});
  function collectedModels(state){
    return [...new Set([...(state?.collection||[]),...Object.keys(RoomShop.switches)])].filter(model.isCollectibleProduct)
      .sort((a,b)=>(state?.collectedAt?.[b]||0)-(state?.collectedAt?.[a]||0));
  }
  const labelSegments=new Intl.Segmenter('ko',{granularity:'grapheme'});
  function shortRoutineName(name){
    let letters=0;
    for(const {segment,index} of labelSegments.segment(name)){
      if(!segment.trim())continue;
      if(++letters>4)return name.slice(0,index).trimEnd().replace(/[·ㆍ]+$/u,'').trimEnd()+'…';
    }
    return name;
  }
  function showRoomList(){
    const section=$('roomList'),items=$('roomListItems');
    const previousScroll=items.scrollLeft;
    section.hidden=false;
    $('roomListTitle').textContent=my?'루틴 목록':'수집한 가전 목록';
    $('roomListSubtitle').hidden=my;
    $('roomListSubtitle').textContent=my?'':'COLLECTION';
    $('roomListAll').hidden=!my;
    $('roomListAll').onclick=()=>setPanel('manageRoutines');
    items.replaceChildren();
    function tile(name,open,sprite,mark,caption=name){
      const button=document.createElement('button'),icon=document.createElement('span'),label=document.createElement('span');
      button.type='button';button.onclick=open;button.classList.toggle('add-routine',mark==='＋');
      icon.className='room-list-icon';icon.setAttribute('aria-hidden','true');
      if(sprite){
        const pic=document.createElement('canvas');pic.width=36;pic.height=36;
        M.thumbnail(pic,sprite,tone());icon.append(pic);
      }else if(mark==='▶')icon.classList.add('routine-play-icon');
      else if(mark!=='＋')icon.textContent=mark;
      label.textContent=caption;button.setAttribute('aria-label',name);button.append(icon,label);items.append(button);
    }
    function empty(message){
      const text=document.createElement('p');text.textContent=message;items.append(text);
    }
    if(my){
      const records=model.state.savedRoutines;
      function routineTile(name,record,copy){
        const item=record||copy;
        const mark=model.routineDisplayIcon(item)||(copy?'☆':record.scene==='bedtime'?'🌙':'▶');
        tile(name,event=>{
          const devices=model.registeredAppliances(),placed=model.placedRoutineAppliances();
          showRoutineDetails(name,record,devices,placed,copy,{source:event.currentTarget}).catch(error=>notice(error.message));
        },null,mark,shortRoutineName(name));
      }
      for(const record of records)routineTile(routineName(record,records),record,null);
      const pending=unconfiguredCopies(records);
      for(const copy of pending)routineTile(copy.name,null,copy);
      tile('추가',openShelfAdd,null,'＋');
    }else{
      const keys=collectedModels(model.state),families=new Set();
      for(const key of keys){
        const product=M.products[key]||ProductCatalog.restore(M.products,key);
        if(!product)continue;
        const family=bagFamily(product);
        if(families.has(family))continue;
        families.add(family);tile(family,()=>openBag('appliance',family),key);
      }
      if(!keys.length)empty('가전을 촬영해 첫 제품을 수집해 보세요');
    }
    items.scrollLeft=previousScroll;
  }
  function renderRoutineShelf(running,scrollTop){
    const records=model.state.savedRoutines,devices=model.registeredAppliances();
    const placed=model.placedRoutineAppliances();
    const host=$('lifeActions');
    if(running){
      show('실행 중인 루틴');
      action('나가기',closeMovie,true,$('routineTools')).classList.add('room-primary-action');
      return;
    }
    const pending=unconfiguredCopies(records);
    show('내 루틴 '+(records.length+pending.length));
    action('＋ 추가',openShelfAdd,false,$('routineTools')).classList.add('room-primary-action');
    action('닫기',()=>{setPanel('idle');$('roomListAll').focus()},false,$('routineTools'));
    if(!records.length&&!pending.length){
      if(devices.length)show('내 루틴 0','＋ 추가에서 첫 루틴을 만들어 보세요.');
      else action('등록 가전 열기',openLibrary);
      return;
    }
    const items=[
      ...pending.map(copy=>({copy,name:copy.name})),
      ...records.map(record=>({record,name:routineName(record,records)}))
    ];
    for(const {record,copy,name} of items){
      const row=document.createElement('div');row.className='shelf-row';
      host.append(row);
      const personal=record?.dexId||record?.personal;
      if(copy){
        row.dataset.importId=copy.id;
        const title=document.createElement('strong');title.textContent=name;row.append(title);
      }else{
        row.dataset.routineId=record.templateId;
        action(name,()=>useShelfRoutine(record,shelfState(record,devices)),false,row).className='routine-card';
      }
      const equipped=!!record&&model.isEquipped('my',record);
      const ready=copy?canConfigureCopy(copy,placed):hasPlacedRoutineDevices(record,placed);
      const equip=action(copy?'설정 후 장착':equipped?'장착 해제':'장착',()=>{
        if(copy){configureCopy(copy);return}
        model.equipRoutine('my',record,!equipped);render();
      },false,row);
      equip.classList.add('shelf-equip','room-primary-action');
      equip.disabled=!equipped&&!ready;
      if(equip.disabled)equip.title='마이룸에 필요한 가전을 배치하고 연결해 주세요.';
      const settings=personal?undefined:record?[
        ['조건 설정',()=>openConditions(record,name)],
        ...(record.custom?[['동작 수정',()=>openComposer(record)]]:[])
      ]:[];
      action('상세',()=>showRoutineDetails(name,record,devices,placed,copy,{source:row,settings})
        .catch(error=>notice(error.message)),false,row).classList.add('shelf-detail');
    }
    $('roomBelow').scrollTop=scrollTop;
    if(revealSavedRoutine){
      const row=Array.from(host.children).find(el=>el.dataset.routineId===revealSavedRoutine);
      row?.scrollIntoView({block:'nearest'});
      revealSavedRoutine=null;
    }
  }
  function customSummary(record){
    const devices=model.registeredAppliances();
    const results=record.actions.map(a=>{
      const d=devices.find(d=>d.id===record.bindings[a.actionId]);
      if(!d)return a.label+' · 제외';
      const placed=list().find(o=>o.deviceId===d.id&&visible(o));
      const light=placed&&a.operation==='light-dim'?' ('+(miniatureLightOf(placed)==='mood'?moodLevel(placed)+'%':lampOn(placed)?'100%':'0%')+' → '+a.value+'%)':'';
      return ProductCatalog.unitTitle(d,M.products[d.k])+' '+a.label+(a.operation==='air-cool'&&a.value!=null?' '+a.value+'℃':a.operation==='light-dim'?' '+a.value+'%':'')+light+(placed?'':' (이 방에 미배치)');
    });
    return results.join(' · ')+(record.omitted?.length?' · 제외된 동작 '+record.omitted.join(', '):'');
  }
  function customSteps(record){
    return record.actions.map(a=>({deviceId:record.bindings[a.actionId],operation:a.operation}));
  }
  function customReady(record,devices=model.registeredAppliances()){
    if(record.dexId||record.personal)return shelfState(record,devices).next==='play';
    return customSteps(record).every(s=>devices.some(d=>d.id===s.deviceId&&model.customOptions(d).some(a=>a.actionId===s.operation)));
  }
  function routineName(record,records=model.state.savedRoutines){
    const title=r=>{
      if(r.name&&r.name!=='사용자 루틴')return r.name;
      const source=importedCopies.find(copy=>copy.id===r.importId);
      const actions=r.actions?.map(step=>step.label).filter(Boolean)||[];
      return source?.name||[...new Set(actions)].slice(0,2).join(' · ')||'저장한 루틴';
    };
    const name=title(record)||record.templateId;
    const matches=record.custom?records.filter(r=>r.custom&&title(r)===name):[];
    const index=matches.findIndex(r=>r.templateId===record.templateId);
    return matches.length>1&&index>=0?name+' ('+(index+1)+')':name;
  }
  function runCustom(record,from,attachTo=null){
    if((record.dexId||record.personal)&&!customReady(record)){editDex(record);return}
    if(customReady(record))playCustom(record,from);
    else openComposer(record,attachTo);
  }
  function saveFurnitureLinks(item,ids){
    const old=item.routineIds,before=JSON.stringify(list());item.routineIds=ids;
    if(save({retryable:true})){
      if(before!==JSON.stringify(list()))checkpoint(before);
      return true;
    }
    if(old===undefined)delete item.routineIds;else item.routineIds=old;
    notice('가구 연결을 저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.');
    return false;
  }
  function linkSavedRoutine(item,record){
    return saveFurnitureLinks(item,[...new Set([...(item.routineIds||[]),record.templateId])]);
  }
  function configureFurniture(item){
    const dialog=$('furnitureLinks'),rows=$('furnitureChoices');
    $('furnitureLinksTitle').textContent=M.products[item.k].n+' · 루틴 연결';
    rows.replaceChildren();
    for(const record of model.state.savedRoutines){
      const label=document.createElement('label'),box=document.createElement('input');
      label.className='batch-choice';box.type='checkbox';box.value=record.templateId;
      box.checked=item.routineIds?.includes(record.templateId)||false;
      label.append(box,routineName(record));rows.append(label);
    }
    $('applyFurnitureLinks').onclick=()=>{
      const ids=Array.from(rows.querySelectorAll('input:checked'),b=>b.value);
      if(!saveFurnitureLinks(item,ids))return;
      dialog.close();setPanel('furniture');
    };
    dialog.showModal();
  }
  const sofaSheet=$('sofaRoutines');
  $('sofaDismiss').onclick=()=>tap(null);
  $('sofaSettings').onclick=()=>configureFurniture(furniture);
  sofaSheet.addEventListener('cancel',event=>{event.preventDefault();tap(null)});
  function onSofaBackdrop(event){
    const rect=sofaSheet.getBoundingClientRect();
    return event.target===sofaSheet&&(event.clientY<rect.top||event.clientY>rect.bottom||event.clientX<rect.left||event.clientX>rect.right);
  }
  // A tap on the canvas can finish over the newly opened dialog.
  let pressedInSheet=false,backdropPress=false;
  sofaSheet.addEventListener('pointerdown',event=>{
    pressedInSheet=true;backdropPress=onSofaBackdrop(event);
  });
  sofaSheet.addEventListener('pointercancel',()=>{pressedInSheet=false;backdropPress=false});
  sofaSheet.addEventListener('click',event=>{
    if(event.detail&&!pressedInSheet){event.preventDefault();event.stopPropagation();return}
    pressedInSheet=false;
    if(backdropPress&&onSofaBackdrop(event))tap(null);
    backdropPress=false;
  },true);
  function positionItemMarker(mark,item){
    const cv=$('scene'),view=$('view');
    const {x,y,s}=M.place(room(),tone(),item),scale=cv.clientWidth/cv.width;
    const center=cv.offsetLeft+(x+s.w/2)*scale,top=cv.offsetTop+y*scale;
    mark.hidden=center<0||center>view.clientWidth||top>view.clientHeight||top+s.h*scale<0;
    if(mark.hidden)return;
    mark.style.left=Math.max(2,Math.min(center-mark.offsetWidth/2,view.clientWidth-mark.offsetWidth-2))+'px';
    mark.style.top=Math.max(2,top-mark.offsetHeight-3)+'px';
  }
  function markSelectedSofa(){
    if(sofaSheet.open&&furniture?.k==='sofa')positionItemMarker($('sofaSelection'),furniture);
  }
  function positionScanMarker(){
    if(panel==='scanPlaced'&&placedFromScan)positionItemMarker($('placedMarker'),placedFromScan);
  }
  const sofaResize=new ResizeObserver(markSelectedSofa);
  function leaveSofaSheet(){
    if(!sofaSheet.open)return;
    sofaResize.disconnect();$('sofaSelection').hidden=true;sofaSheet.close();
    $('roomBelow').append($('living'));
  }
  function renderFurniture(){
    const records=model.state.savedRoutines;
    const linked=records.filter(r=>furniture.routineIds?.includes(r.templateId));
    const detail=linked.length?'실행할 루틴을 선택하세요.':'이 가구에 연결된 루틴이 없어요.';
    const sofa=furniture.k==='sofa';
    show((sofa?'소파':M.products[furniture.k].n)+'에 연결된 루틴',detail);
    if(sofa){
      const icon=document.createElement('canvas');icon.width=32;icon.height=28;
      icon.setAttribute('aria-hidden','true');M.thumbnail(icon,furniture.k,tone());
      $('lifeTitle').prepend(icon);
      $('lifeDetail').classList.toggle('sofa-summary',linked.length>0);
    }
    for(const record of linked){
      const play=action(routineName(record),()=>{
        runSaved(record,'furniture');
      },true);
      play.classList.add('furniture-play');
      play.setAttribute('aria-label',routineName(record));
      const devices=document.createElement('small');
      devices.textContent=model.registeredAppliances().filter(d=>Object.values(record.bindings).includes(d.id)).map(d=>d.name).join(' · ');
      play.append(devices);
      if(sofa){
        const icon=document.createElement('span');icon.className='sofa-routine-icon';icon.setAttribute('aria-hidden','true');
        icon.textContent=model.routineDisplayIcon(record)||(record.scene==='bedtime'?'🌙':'✦');
        play.prepend(icon);
      }
    }
    if(sofa)$('sofaSettings').hidden=!records.length;
    else if(records.length)action('루틴 연결 설정',()=>configureFurniture(furniture));
    if(!records.length)action('드림룸 도감 열기',showDex).classList.add('room-primary-action');
    if(sofa){
      if(!sofaSheet.open){
        pressedInSheet=backdropPress=false;
        $('sofaSheetBody').append($('living'));sofaSheet.showModal();
        sofaResize.observe($('view'));sofaResize.observe($('scene'));markSelectedSofa();
      }
    }else action('닫기',()=>tap(null));
  }
  let friendCopy=null,friendWallet=Promise.resolve([]);
  async function loadFriendCopy(id){
    setPanel('friendLoading');
    try{
      const [res,coupons]=await Promise.all([fetch('/api/members/imports',{cache:'no-store'}),friendWallet]);
      if(!res.ok)throw Error('로그인 후 가져온 루틴을 열어 주세요.');
      friendCopy=(await res.json()).imports.find(copy=>String(copy.id)===id);
      if(!friendCopy)throw Error('이 계정에 보관된 루틴이 없어요.');
      if(params.get('equipCopy')==='1'){setPanel('idle');await configureCopy(friendCopy);return}
      if(friendCopy.dexId){setPanel('idle');await personalEditor(friendCopy.dexId,{copy:friendCopy});return}
      if(friendCopy.personal){setPanel('idle');await personalEditor(null,{copy:friendCopy});return}
      friendCopy.couponFamilies=new Set(coupons.filter(c=>c.importId===friendCopy.id).map(c=>c.family));
      const existing=model.state.savedRoutines.find(r=>r.templateId==='friend-import-'+id);
      const prior=existing?customSteps(existing):[];
      friendCopy.picks=friendCopy.steps.map((step,index)=>{
        if(existing?.importDevices)return existing.importDevices[index]||'';
        const match=prior.findIndex(s=>s.operation===step.operation);
        return match>=0?prior.splice(match,1)[0].deviceId:undefined;
      });
      friendCopy.condition={...existing?.condition};
      const arrivalUrl=location.href;
      const url=new URL(location.href);url.searchParams.delete('friendImport');history.replaceState(history.state,'',url);
      setPanel('friendMatch');
      QuestToast.arrive(accountSnapshot?.user.id,arrivalUrl);
    }catch(error){setPanel('idle');notice(error.message)}
  }
  function renderFriendMatch(){
    const devices=model.placedRoutineAppliances(),rows=[];
    const host=$('lifeActions');
    host.append($('friendMatchSheet').content.cloneNode(true));
    show('내 방에 적용');
    host.querySelector('.match-heading button').onclick=()=>setPanel('idle');
    host.querySelector('.match-name').textContent='‘'+friendCopy.name+'’를 내 가전에 맞춰요';
    host.querySelector('.match-name').after(renderFriendSettings(friendCopy));
    const familyArt={'tv-on':['TV','tvset'],'light-dim':['조명','floor_lamp'],'light-off':['조명','floor_lamp'],
      'air-cool':['에어컨','tower_ac'],'air-clean':['공기청정기','puri_m'],'air-quiet':['공기청정기','puri_m'],
      'wash-normal':['세탁기','wash_s'],'style-refresh':['스타일러','styler'],'robot-clean':['로봇청소기','robot_vacuum']};
    for(const [index,step] of friendCopy.steps.entries()){
      const options=devices.filter(d=>model.customOptions(d).some(op=>op.actionId===step.operation));
      const field=document.createElement('label'),pick=document.createElement('select');
      field.className='match-device';
      const label=step.label+(step.required?' · 필수':' · 선택');
      pick.setAttribute('aria-label',label);
      pick.add(new Option(options.length?(step.required?'기기 선택':'제외'):'연결할 기기 없음',''));
      for(const unit of options)pick.add(new Option(ProductCatalog.unitTitle(unit,M.products[unit.k]),unit.id));
      const previous=friendCopy.picks[index];
      if(options.some(d=>d.id===previous))pick.value=previous;
      else if(previous===undefined&&options.length===1&&!rows.some(row=>row.pick.value===options[0].id))pick.value=options[0].id;
      pick.disabled=!options.length;friendCopy.picks[index]=pick.value;
      const body=document.createElement('span'),title=document.createElement('small'),mark=document.createElement('span');
      title.textContent=label;body.append(title,pick);mark.className='match-mark';
      const thumb=document.createElement('span');
      const refresh=()=>{
        const unit=options.find(d=>d.id===pick.value);
        const [family,k]=familyArt[step.operation]||[];
        thumb.replaceChildren(deviceTile(unit||options[0]||{k}));
        const coupon=friendCopy.couponFamilies.has(family);
        mark.textContent=unit?'✓':!options.length&&coupon?'쿠폰':step.required?'필수':'제외';
        field.dataset.state=unit?'matched':step.required?'required':'omitted';
      };
      field.append(thumb,body,mark);host.querySelector('.match-rows').append(field);
      rows.push({pick,step,refresh});refresh();
    }
    const days=host.querySelector('[name=days]'),time=host.querySelector('[name=time]');
    days.value=friendCopy.condition.days||(friendCopy.condition.time?'daily':'');
    time.value=friendCopy.condition.time||'';
    const recordFromChoices=()=>{
      const selected=rows.filter(row=>row.pick.value).map(({pick,step})=>({deviceId:pick.value,operation:step.operation}));
      const record=model.customRoutine(friendCopy.name,selected,'friend-import-'+friendCopy.id);
      record.omitted=rows.filter(row=>!row.pick.value).map(row=>row.step.label);
      record.importDevices=friendCopy.picks.slice();
      record.condition=Object.keys(friendCopy.condition).length?{...friendCopy.condition}:null;
      return record;
    };
    const footer=host.querySelector('.match-actions');
    const preview=action('미리보기',()=>playCustom(recordFromChoices(),'friendMatch'),false,footer);
    const save=action('저장 · 퀘스트 확인',()=>saveFriendAndOpenRewards(recordFromChoices(),save),true,footer);
    const update=()=>{
      const ids=rows.map(r=>r.pick.value).filter(Boolean);
      const missing=rows.some(r=>r.step.required&&!r.pick.value);
      const duplicate=ids.length!==new Set(ids).size;
      const needsTime=days.value&&!time.value;
      time.parentElement.hidden=!days.value;
      host.querySelector('.match-time-summary').textContent=days.value?
        days.selectedOptions[0].text+' · '+(time.value||'시간을 정해 주세요'):'직접 실행 · 정해진 시간 없음';
      preview.disabled=save.disabled=missing||!ids.length||duplicate||!!needsTime;
      $('lifeDetail').textContent=missing?'필수 기기를 연결하면 실행할 수 있어요. 루틴은 계정에 보관돼요.':
        duplicate?'각 동작에 서로 다른 기기를 선택하세요.':needsTime?'실행 시각을 정해 주세요.':'';
    };
    rows.forEach(({pick,refresh},index)=>{pick.onchange=()=>{friendCopy.picks[index]=pick.value;refresh();update()}});
    days.onchange=time.oninput=()=>{
      delete friendCopy.condition.days;delete friendCopy.condition.time;
      if(days.value)Object.assign(friendCopy.condition,{days:days.value,time:time.value});
      update();
    };
    update();
  }
  async function saveFriendAndOpenRewards(record,button){
    button.disabled=true;
    try{
      persistRoutine(record,{replaceCondition:true});await roomStorage.whenSynced();
      location.replace('/members#quests');
    }catch(error){button.disabled=false;notice(error.message)}
  }
  function deviceTile(device){
    const tile=document.createElement('span');tile.className='device-tile';tile.setAttribute('aria-hidden','true');
    if(device&&M.products[device.k]){
      const pic=document.createElement('canvas');pic.width=pic.height=48;
      M.thumbnail(pic,device.k,tone());tile.append(pic);
    }else tile.textContent='–';
    return tile;
  }
  function renderPreviewChanges(){
    const box=$('previewChanges'),rows=box.querySelector('ul');
    const composing=my&&playback&&panel==='customPlaying'&&previousPanel==='composer';
    box.hidden=!composing;rows.replaceChildren();
    if(!composing)return;
    const devices=model.registeredAppliances();
    for(const step of playback.actions||[]){
      const unit=devices.find(d=>d.id===playback.bindings[step.actionId]);
      const placed=unit&&list().find(o=>o.deviceId===unit.id&&visible(o));
      const li=document.createElement('li'),info=document.createElement('div');
      const name=document.createElement('strong'),change=document.createElement('small');
      name.textContent=unit?ProductCatalog.unitTitle(unit,M.products[unit.k]):groups[step.kind]?.label||({light:'조명',tv:'TV'})[step.kind]||step.label;
      change.textContent=unit?step.label||model.customOptions(unit).find(a=>a.actionId===step.actionId)?.label||'켜기':'제외';
      if(placed&&step.operation==='light-dim')change.textContent=(miniatureLightOf(placed)==='mood'?moodLevel(placed)+'%':lampOn(placed)?'100%':'0%')+' → '+step.value+'%';
      if(unit&&!placed)change.textContent+=' · 이 방에 미배치';
      li.dataset.excluded=String(!unit);info.append(name,change);li.append(deviceTile(unit),info);rows.append(li);
    }
  }
  function openComposer(record=null,attachTo=null,seedDevice=null){
    composerFurniture=attachTo;
    const dialog=$('composer'),rows=$('customDevices'),name=$('customName'),submit=$('customPreview');
    const steps=record?customSteps(record):[],fields=[];
    $('composerTitle').textContent=(record?'루틴 수정':'새 루틴')+(attachTo?' · '+M.products[attachTo.k].n:'');
    const bedtime=!record&&attachTo?.k==='bed';
    name.value=record?.name||(bedtime?'취침 모드':'');rows.replaceChildren();
    let suggestedLight=false;
    const selected=()=>fields.filter(f=>f.select.value).map(f=>({deviceId:f.deviceId,operation:f.select.value}));
    const update=()=>{
      const count=selected().length;
      submit.disabled=$('customNext').disabled=!name.value.trim()||!count;
      $('customStatus').textContent=!fields.length?'지원하는 등록 기기가 없어요.':count?count+'개 동작 선택':'사용할 기기의 동작을 골라 주세요.';
    };
    for(const d of model.placedRoutineAppliances()){
      const options=model.customOptions(d);if(!options.length)continue;
      const label=document.createElement('label'),select=document.createElement('select');
      const deviceName=ProductCatalog.unitTitle(d,M.products[d.k]);
      const title=document.createElement('strong');title.textContent=deviceName;
      select.setAttribute('aria-label',deviceName);label.append(deviceTile(d),title,select);
      select.add(new Option('사용 안 함',''));
      for(const a of options)select.add(new Option(a.label,a.actionId));
      select.value=steps.find(s=>s.deviceId===d.id)?.operation||(d.id===seedDevice?options[0].actionId:'');
      if(bedtime&&!suggestedLight&&options.some(a=>a.actionId==='light-off')){
        select.value='light-off';suggestedLight=true;
      }
      select.onchange=update;rows.append(label);fields.push({deviceId:d.id,select});
    }
    name.oninput=update;update();
    if(steps.length>selected().length)$('customStatus').textContent='사용할 수 없는 기기가 있어요. 연결할 동작을 다시 골라 주세요.';
    const advance=preview=>{
      try{
        const draft=model.customRoutine(name.value,selected(),record?.templateId);
        if(bedtime||record?.scene==='bedtime')draft.scene='bedtime';
        dialog.close();
        if(preview)playCustom(draft,'composer');
        else openRoutineReview(draft,attachTo,()=>openComposer(draft,attachTo));
      }catch(e){$('customStatus').textContent=e.message}
    };
    submit.onclick=()=>advance(true);
    $('customNext').onclick=()=>advance(false);
    dialog.showModal();
  }
  function openRoutineReview(record,item,onBack){
    const dialog=$('routineReview'),mode=$('reviewMode'),time=$('reviewTime'),days=$('reviewDays');
    const existing=model.state.savedRoutines.find(r=>r.templateId===record.templateId&&r.anchorId===record.anchorId);
    const condition=existing?.condition||{};
    $('reviewName').textContent=routineName(record);
    $('reviewDevices').replaceChildren();
    for(const step of record.actions){
      const device=model.registeredAppliances().find(d=>d.id===record.bindings[step.actionId]);
      const row=document.createElement('li');
      row.textContent=(device?.name||'제외')+' · '+(step.label||kindName(step.kind));
      $('reviewDevices').append(row);
    }
    const canSchedule=!!accountSnapshot&&model.homeSource==='demo'&&condition.minTemp==null&&!condition.rain;
    mode.querySelector('[value=scheduled]').hidden=!canSchedule;
    for(const event of ['arrival','departure'])mode.querySelector('[value='+event+']').hidden=!accountSnapshot;
    const locationMode=()=>['arrival','departure'].includes(mode.value);
    mode.value=condition.event||(condition.time?(canSchedule&&existing.demoSchedule?'scheduled':'time'):'manual');time.value=condition.time||'23:00';days.value=condition.days||'weekday';
    const refreshMode=()=>{
      const timed=['time','scheduled'].includes(mode.value);$('reviewSchedule').hidden=!timed;time.required=timed;
      $('reviewNote').textContent=locationMode()?conditions.locationHelp:mode.value==='scheduled'?'앱을 닫아도 지정한 시각(한국 시간)에 실행해요.':timed?'저장 후 내 루틴에서 조건을 확인하고 실행할 수 있어요.':'방에서 직접 눌러 실행해요.';
    };
    mode.onchange=refreshMode;refreshMode();
    $('reviewBack').onclick=()=>dialog.close();
    dialog.onclose=()=>{dialog.onclose=null;onBack?.()};
    $('reviewForm').onsubmit=async event=>{
      event.preventDefault();
      try{
        const verified=model.customRoutine(record.name,customSteps(record),record.templateId);
        const next=locationMode()?{event:mode.value}:{...condition};
        if(locationMode()){
          await conditions.confirmLocation(accountSnapshot.user.id);
          if(!dialog.open)return;
        }else{
          delete next.days;delete next.time;delete next.event;
          if(mode.value!=='manual')Object.assign(next,{time:time.value,days:days.value});
        }
        persistRoutine({...record,...verified,demoSchedule:canSchedule&&mode.value==='scheduled',condition:Object.keys(next).length?next:null},{replaceCondition:true});
        if(canSchedule&&(existing?.demoSchedule||mode.value==='scheduled'))await roomStorage.whenSynced();
        dialog.onclose=null;dialog.close();finishRoutineSave(record,item,true);
      }catch(error){$('reviewNote').textContent=error.message}
    };
    dialog.showModal();
  }
  function sceneEffects(record,steps){
    const effects={};
    for(const step of steps){
      const deviceId=record.bindings[step.actionId];
      if(!deviceId||step.operation==='guide')continue;
      const item=list().find(o=>o.deviceId===deviceId&&visible(o));
      if(item)applySceneEffect(effects,item,step);
    }
    return effects;
  }
  function applySceneEffect(effects,item,step){
    const operation=step.operation||step.actionId;
    if(operation===model.airOffTimer.actionId)return;
    if(operation==='light-dim'&&step.value===0){effects[item.id]='light-off';return}
    const control=model.powerOperations[operation];
    if(isSwitch(item)||productKind(item)==='hub'){
      const lights=model.controlledLights(item,list().filter(o=>visible(o)));
      const value=control?.value??operation!=='light-off';
      for(const light of lights)effects[light.id]=operation==='light-dim'?'light-dim':model.powerEffect('light',value);
      return;
    }
    if(model.commonModes[operation]?.kind===productKind(item)){effects[item.id]=operation;return}
    if(operation==='robot-pause'){
      stopCleaning(item.id);
      effects[item.id]=operation;
      return;
    }
    effects[item.id]=control&&control.kind!=='robot_vacuum'?model.powerEffect(control.kind,control.value):
      groups[step.kind]?step.kind:operation;
  }
  function previewFriendMyRoom(record){
    if(!readOnly||visitSpace!=='my'||params.get('homePreview')!=='1'||!record||playback)return false;
    const items=new Map(list().filter(o=>visible(o)).map(o=>[o.id,o]));
    const actions=(record.previewActions||[]).filter(step=>items.has(step.itemId));
    if(!actions.length)return false;
    for(const step of actions)applySceneEffect(recipeEffects,items.get(step.itemId),step);
    playback={custom:true,bindings:{},actions};
    beginCleaningScene(recipeEffects);
    return true;
  }
  async function previewEquipped(record){
    if(my||record?.anchorId!=='dream-room')return false;
    const {lookupPlan,dreamCategory,matchesProduct}=await import('./dream-dex.mjs');
    previewScript??=await import('./dream-preview-script.mjs');
    const category=dreamCategory(record);
    return !!category&&previewDreamRoutine(lookupPlan(record.templateId.slice(4)),category,matchesProduct,true);
  }
  // `replay` swaps the running preview for another condition of the same routine without a second history entry.
  function previewDreamRoutine(plan,category,match,embedded=false,replay=false){
    const friendPreview=embedded&&visitSpace==='dream'&&params.get('homePreview')==='1';
    if(my||(readOnly&&!friendPreview)||editMode||(playback&&!replay)||!previewScript)return false;
    const items=list().filter(o=>!o.exhibit&&o.bundleId==null&&visible(o));
    if(!plan.discover.products.every(f=>items.some(o=>match(o,f))))return false;
    const actions=plan.steps.map(step=>({step,item:items.find(o=>match(o,step.family))})).filter(action=>action.item);
    if(!actions.length)return false;
    // Variant-specific choreography can override its category's first appliance.
    const family=plan.previewFamily||category.previewFamily;
    const focus=actions.find(a=>a.step.family===family)||actions[0];
    const {item,step}=focus;
    previousPanel='idle';
    if(!embedded&&!replay)history.pushState({...history.state,dotMovie:true},'');
    const now=performance.now();
    if(!replay)sceneBeforeMovie={target,standing,start,walking,resting,elapsed:now-started};
    resting=null;stopReaction();
    recipeEffects={};dreamTrail=[];
    const kind=['robot-pause','air-off','tv-off'].includes(step.operation)?'inspect':
      isTV(item)?'tv':isSwitch(item)?'switch':isLamp(item)?'lamp':tapKind(item.k)||'inspect';
    const P=previewScript;
    const stepFamilies=new Set(plan.steps.map(s=>s.family));
    // Situation: sensors that read the room and appliances that are already running.
    const triggers=P.triggerLines(plan.discover.products,stepFamilies)
      .map(line=>({...line,item:items.find(o=>match(o,line.family))})).filter(line=>line.item);
    for(const line of triggers)if(line.context&&P.contextEffect[line.family])recipeEffects[line.item.id]=P.contextEffect[line.family];
    // "Turn off" routines start from the appliances being on.
    const off=P.isOffRoutine(plan.steps);
    if(off)for(const {item:target,step:offStep} of actions){
      const on=P.onOperationFor(offStep.operation);
      if(on)applySceneEffect(recipeEffects,target,{...offStep,operation:on});
    }
    const ordered=P.stageOrder(plan.steps).map(s=>actions.find(a=>a.step===s)).filter(Boolean);
    const dock=ordered.filter(a=>a.step.operation==='robot-pause'&&productKind(a.item)==='robot_vacuum');
    const acts=ordered.filter(a=>a.step.operation!=='robot-pause').map((a,index)=>{
      const effects={};
      applySceneEffect(effects,a.item,a.step);
      const lights=['switch','hub'].includes(productKind(a.item))||isSwitch(a.item)
        ?model.controlledLights(a.item,list().filter(o=>visible(o))):[];
      return {...a,id:'step-'+index,effects,links:lights.map(light=>[a.item.id,light.id]),text:stepCaption(a.step)};
    });
    const captions=[];
    if(triggers.length)captions.push({id:'sense',lines:triggers.map(line=>line.text)});
    if(dock.length)captions.push({id:'dock',lines:['로봇청소기가 청소를 멈추고 충전대로 돌아가요']});
    for(const act of acts)captions.push({id:act.id,lines:[act.text]});
    const when=plan.discover.when||[];
    const rows=P.hudRows(plan);
    playback={templateId:'dex-'+plan.id,name:plan.name,dexCategory:category.id,variantId:plan.id,dreamPreview:true,custom:true,bindings:{},
      actions:plan.steps,captions};
    panel='dreamPreview';
    const targets=actions.map(a=>a.item.id);
    dreamPreview={ambient:P.ambientFor(when),clock:P.clockLabel(when),weather:P.weatherLabel(when),rows,rowStart:{}};
    for(const row of rows)if(row.start)dreamPreview.rowStart[row.id]=now;
    dreamStage={phase:triggers.length&&!still()?'sense':'start',item,kind,embedded,dock,acts,actIndex:0,
      senseUntil:now+PREVIEW_SENSE_MS,nextAt:0};
    if(dreamStage.phase==='sense'){
      dreamSignals={sources:triggers.map(line=>line.item.id),
        links:triggers.flatMap(line=>targets.filter(id=>id!==line.item.id).slice(0,4).map(id=>[line.item.id,id]))};
      setPreviewCaption('sense');
    }else setPreviewCaption('none');
    stepDreamStage(now);
    if(!embedded){render();draw();if(!still())animate()}
    return true;
  }
  // Another condition of the running routine: the same appliances, a different atmosphere and settings.
  async function playPreviewVariant(id){
    const {lookupPlan,catalog,matchesProduct}=await import('./dream-dex.mjs');
    const plan=lookupPlan(id),category=catalog.find(c=>c.id===playback?.dexCategory);
    if(!plan||!category||!playback?.dreamPreview)return;
    stopReaction();
    wanders.clear();cleaningRuns=[];dreamStage=null;dreamSignals=null;dreamTrail=[];recipeEffects={};
    if(!previewDreamRoutine(plan,category,matchesProduct,false,true)){closeMovie('idle');return}
    render();draw();if(!still())animate();
  }
  function stepCaption(step){
    const family=step.family==='조명스위치'?'스위치':step.family==='AI홈허브'?'AI 홈 허브':step.family;
    if(step.operation==='light-dim'&&step.value!=null)return '조명 밝기 '+step.value+'%';
    if(step.operation==='air-cool'&&step.value!=null)return '에어컨 냉방 '+step.value+'℃';
    return step.label.includes(family)||['조명스위치','AI홈허브'].includes(step.family)?step.label:family+' '+step.label;
  }
  // Highlight the group that is playing; earlier groups are done, later ones wait.
  function setPreviewCaption(id){
    const groups=playback?.captions;
    if(!groups)return;
    const index=groups.findIndex(group=>group.id===id);
    groups.forEach((group,i)=>{group.state=i<index?'done':i===index?'active':'pending'});
    for(const row of document.querySelectorAll('#living .preview-steps [data-group]')){
      const state=groups.find(group=>group.id===row.dataset.group)?.state||'pending';
      row.dataset.state=state;
      if(state==='active')row.setAttribute('aria-current','step');else row.removeAttribute('aria-current');
    }
    const active=groups[index];
    if(dreamStage?.embedded&&active&&parent!==window)
      parent.postMessage({type:'miniroom-home-caption',text:active.lines.join(' · ')},location.origin);
  }
  function stepDreamStage(now){
    if(dreamSignals?.until&&now>dreamSignals.until)dreamSignals=null;
    const stage=dreamStage;
    if(!stage)return;
    if(stage.phase==='sense'){
      if(now<stage.senseUntil)return;
      dreamSignals=null;stage.phase='start';
    }
    if(stage.phase==='start'){
      // A paused cleaner drives briefly and docks before anything else happens.
      stage.rounds=[];
      for(const {item:robot} of stage.dock){
        startCleaning(robot,PREVIEW_ROUND_MS);
        if(wanders.has(robot.id))stage.rounds.push(robot.id);
      }
      stage.limit=now+PREVIEW_ROUND_MS+PREVIEW_STAGE_LIMIT_MS;
      stage.phase='rounds';
      if(stage.rounds.length)setPreviewCaption('dock');
    }
    if(stage.phase==='rounds'){
      if(stage.rounds.some(id=>wanders.has(id))&&now<stage.limit)return;
      for(const id of stage.rounds)if(wanders.has(id))wanders.delete(id);
      for(const {item:robot} of stage.dock)recipeEffects={...recipeEffects,[robot.id]:'robot-pause'};
      // The moment the cleaner is back on its dock the routine starts, while the character heads for a seat.
      stage.docked=stage.rounds.length>0;
      approachAppliance(stage.item,stage.kind,true);
      stage.walkAt=now;
      stage.phase=stage.docked?'acting':'walk';
    }
    if(stage.phase==='walk'){
      if(!still()&&walking&&now<stage.walkAt+PREVIEW_STAGE_LIMIT_MS)return;
      stage.phase='acting';stage.nextAt=now;
    }
    if(stage.phase==='acting'){
      while(stage.actIndex<stage.acts.length&&now>=stage.nextAt){
        const act=stage.acts[stage.actIndex++];
        recipeEffects={...recipeEffects,...act.effects};
        if(productKind(act.item)==='robot_vacuum'&&act.step.operation!=='robot-pause')startCleaning(act.item,ROBOT_CLEAN_MS);
        setPreviewCaption(act.id);
        for(const row of dreamPreview?.rows||[])
          if(!row.start&&row.family===act.step.family&&dreamPreview.rowStart[row.id]==null)dreamPreview.rowStart[row.id]=now;
        if(act.links.length)dreamSignals={sources:[],links:act.links,until:now+PREVIEW_LINK_MS};
        stage.nextAt=now+(still()?0:PREVIEW_STEP_MS);
      }
      if(stage.actIndex>=stage.acts.length)dreamStage=null;
    }
  }
  function playCustom(record,from,replay=false){
    if(from!=='composer')composerFurniture=from==='furniture'?furniture:null;
    const verified=(record.dexId||record.personal)?structuredClone(record):model.customRoutine(record.name,customSteps(record),record.templateId);
    if(from==='friendMatch')Object.assign(verified,{condition:record.condition,importDevices:record.importDevices});
    if(record.scene==='bedtime')verified.scene='bedtime';
    if(record.omitted)verified.omitted=record.omitted;
    recipeEffects=sceneEffects(verified,verified.actions);
    if(!replay)history.pushState({...history.state,dotMovie:true},'');
    beginCleaningScene(recipeEffects);
    const screen=cleaningRuns.length?null:list().find(o=>recipeEffects[o.id]==='tv-on'&&visible(o));
    if(screen){
      const now=performance.now();
      sceneBeforeMovie={target,standing,start,walking,resting,elapsed:now-started,reaction,arrivalOffset:reaction?reaction.arrives-now:0};
      approachAppliance(screen,'tv',true);
    }
    previousPanel=from;playback=verified;setPanel('customPlaying',Boolean(screen));
    const activeItem=list().find(o=>recipeEffects[o.id]);
    if(activeItem&&model.state.savedRoutines.some(r=>r.templateId===record.templateId))void earnRoutineExperience('run',record.templateId,{product:activeItem.k});if(!still())animate();
  }
  let discoveryCheck=null,recheck=false,dexView=null,placementBaseline=null,dexRevision=0;
  let pendingFirstRoutine=null;
  function offerFirstRoutine(){
    const item=list().find(o=>!o.exhibit&&o.bundleId==null&&model.collected(o.k)&&dexView?.canSuggest(o));
    if(!item)return;
    pendingFirstRoutine={item,routine:dexView.firstRoutine(item)};
    showFirstRoutine();
  }
  function showFirstRoutine(){
    if(!pendingFirstRoutine||editMode)return;
    const {item,routine}=pendingFirstRoutine;pendingFirstRoutine=null;
    if(!list().some(o=>o.id===item.id&&o.k===item.k))return;
    const hint=$('firstRoutineHint');
    const text=(isTV(item)?'이 TV로':'이 가전으로')+' ‘'+routine.name+'’ 루틴을 해볼까요?';
    const open=()=>{hint.hidden=true;dexView.open(routine.id)};
    if(panel==='scanPlaced'){
      $('placedDetail').textContent=text;$('placedNext').textContent='루틴 보기';
      $('placedNext').onclick=()=>{setPanel('idle');open()};
    }else{
      $('firstRoutineText').textContent=text;
      $('firstRoutineOpen').onclick=open;$('firstRoutineClose').onclick=()=>{hint.hidden=true};
      hint.hidden=false;
    }
  }
  function checkDiscoveries(placedProduct=false){
    if(space!=='dream'||readOnly||params.has('homePreview')||compareWashers)return;
    if(placedProduct&&dexView)placementBaseline??=dexView.snapshot();
    if(discoveryCheck){recheck=true;return}
    // Read only committed placements. The drag preview and display models never count.
    let placed;
    try{placed=JSON.parse(roomStorage.getItem('dotroom')||'null')?.layouts?.A}catch{return}
    if(placed==null)placed=[];
    if(!Array.isArray(placed))return;
    if(!dexView)return;
    if(placedProduct&&!accountSnapshot&&!localStorage.getItem('miniroom.demo.firstRoutineSeen')&&placed.some(o=>!o.exhibit&&model.collected(o.k)&&dexView.canSuggest(o))){
      localStorage.setItem('miniroom.demo.firstRoutineSeen','1');offerFirstRoutine();
    }
    discoveryCheck=(async()=>{
      const beforeDex=dexView?.count();
      if(accountSnapshot){
        await roomStorage.whenSynced();
        const response=await fetch('/api/members/dream-discoveries',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},
          body:JSON.stringify({owner:accountSnapshot.user.id})});
        if(!response.ok)throw Error('도감 확인 실패');
        const status=await response.json();dexView.apply(status.dex);
      }else dexView.local(placed,$('view').dataset);
      const gained=beforeDex==null?0:Math.max(0,(dexView?.count()||0)-beforeDex);
      dexRevision++;
      if(gained)notice('루틴 도감 '+gained+'장 발견');
      if(dexTabOpen())showDexProgress();
    })().catch(()=>notice('도감 확인을 잠시 미뤘어요. 잠시 후 다시 확인해요.')).finally(()=>{
      discoveryCheck=null;
      if(recheck){recheck=false;checkDiscoveries();return}
      if(placementBaseline){
        const previous=placementBaseline;placementBaseline=null;
        dexView.openNew(previous);
      }
    });
  }
  function inventoryUrl(which,options={}){
    const url=new URL(route(which));
    for(const [k,v] of Object.entries(options))url.searchParams.set(k,v);
    return url;
  }
  let returnToBag=false;
  const furnitureFamilies={
    sofa:'소파',bed:'침대',wardrobe:'수납 가구',dresser:'수납 가구',bookshelf:'수납 가구',
    desk:'책상·테이블',nightstand:'책상·테이블',dining:'책상·테이블',coffee:'책상·테이블',
    chair:'의자·벤치',stool:'의자·벤치',bench:'의자·벤치',island:'주방 가구',counter:'주방 가구',
    vanity:'욕실 가구',shower:'욕실 가구',wall_light:'조명',floor_lamp:'조명'
  };
  function bagFamily(item){
    const type=ProductCatalog.productType(item.k);
    if(type)return type;
    if(item.catalogFamily)return item.catalogFamily;
    if(item.washerStyle)return '세탁기';
    const category=RoomShop.goods[item.k]?.category;
    return ['시계','테이블'].includes(category)?category:furnitureFamilies[item.k]||item.c;
  }
  let bagFilter='appliance',bagGroup='',applianceScope=my?'my':'dream',routineMode='mine';
  let furnitureScope='가구';
  let inventorySnapshot=null,homeLookupFailed=false;
  function stored(key){return JSON.parse(roomStorage.getItem(key)||'null')}
  function editFinish(key){
    const info=RoomShop.goods[key],picker=$('finishVariant'),dialog=$('finishPicker'),sample=$('finishSample');
    picker.replaceChildren(...Object.entries(info.variants).map(([id,v])=>new Option(v.name,id)));
    $('loftPartField').hidden=true;
    const current=currentFinish(info.category);
    if(current?.sku===key&&Object.hasOwn(info.variants,current.variant))picker.value=current.variant;
    $('finishTitle').textContent=info.name;
    picker.onchange=()=>sample.getContext('2d').drawImage(M.surfaceTexture(key,picker.value),0,0,sample.width,sample.height);
    picker.onchange();
    const apply=color=>{
      if(applyFinish(key,color)){
        dialog.close();$('routineBag').close();notice('방 마감을 적용했어요.');
      }
    };
    $('finishApply').onclick=()=>apply(picker.value);$('finishReset').onclick=()=>apply(null);
    dialog.showModal();
  }
  function renderFinishInventory(host){
    const keys=[...purchasedDecor].filter(key=>RoomShop.goods[key]?.category===furnitureScope);
    bookProgress(null,0,furnitureScope+' '+keys.length+'종');
    host.classList.remove('book-families');
    if(!keys.length){
      const empty=document.createElement('li');
      empty.textContent='보유한 '+(furnitureScope==='벽지'?'벽지가':'바닥재가')+' 없어요.';
      host.append(empty);
    }
    for(const key of keys){
      const info=RoomShop.goods[key],row=document.createElement('li'),button=document.createElement('button');
      const sample=document.createElement('canvas'),label=document.createElement('span'),action=document.createElement('span');
      row.dataset.finish=key;
      sample.width=48;sample.height=42;sample.setAttribute('aria-hidden','true');
      sample.getContext('2d').drawImage(M.surfaceTexture(key),0,0,sample.width,sample.height);
      label.textContent=info.name;
      action.className='bag-placement-action';action.textContent='적용';
      button.type='button';button.className='bag-unit';button.disabled=readOnly;
      button.append(sample,label,action);button.onclick=()=>editFinish(key);
      row.append(button);host.append(row);
    }
  }
  function furnitureEntries(){
    return RoomShop.inventoryFurniture.filter(k=>furnitureQuantity(k)>0).map(k=>({k}));
  }
  const bagPositions=new Map(),bagGroups=new Map(),bagPages=new Map();
  function navigateBag(filter,group){
    const host=$('bagItems'),previous=bagGroup;
    if(!host.hidden)bagPositions.set(bagFilter+'/'+bagGroup,host.scrollTop);
    showBagItems(filter,group);
    if(filter==='routine')return;
    const scroll=bagPositions.get(filter+'/'+bagGroup)||0;
    if(bagGroup!==previous){
      const focus=bagGroup?$('bagGroupBack'):[...host.querySelectorAll('[data-family]')].find(b=>b.dataset.family===previous);
      focus?.focus({preventScroll:true});
    }
    host.scrollTop=scroll;
  }
  function bookProgress(count,total,label){
    const progress=$('bookProgress');
    $('bookCount').textContent=count===null?label:label+' '+count+'/'+total;
    progress.max=Math.max(1,total||0);progress.value=count||0;
    progress.hidden=count===null;
  }
  let dexProgressRequest,dexProgress=null,dexProgressFailed=false;
  function dexTabOpen(){
    return $('routineBag').open&&bagFilter==='routine'&&routineMode==='book';
  }
  function showDexProgress(){
    const count=dexView?.count()??dexProgress?.count??null;
    bookProgress(count,dexView?.total??dexProgress?.total??0,
      count===null&&dexProgressFailed?'도감 기록을 확인하지 못했어요':'드림룸 도감');
    $('retryDexProgress').hidden=count!==null||!dexProgressFailed;
  }
  function refreshDexProgress(){
    if(dexProgressRequest)return dexProgressRequest;
    dexProgressFailed=false;
    if(dexTabOpen())showDexProgress();
    const revision=dexRevision;
    dexProgressRequest=(async()=>{
      const {activeCard,dexTotal,localDexAwards,localDexKey}=await import('./dream-dex.mjs');
      if(accountSnapshot){
        const res=await fetch('/api/members/dream-discoveries',{cache:'no-store',signal:AbortSignal.timeout(8000)});
        if(!res.ok)throw Error('도감 기록 조회 실패');
        const {dex}=await res.json();
        if(!Array.isArray(dex?.earned)||!Array.isArray(dex.products))throw Error('도감 기록 응답 오류');
        if(revision===dexRevision)dexView?.apply(dex);
        dexProgress={count:new Set(dex.earned.filter(activeCard)).size,total:dexTotal};
      }else{
        const cache=JSON.parse(localStorage.getItem(localDexKey)||'null');
        dexProgress={count:localDexAwards(cache).size,total:dexTotal};
      }
    })().catch(()=>{dexProgressFailed=true}).finally(()=>{
      dexProgressRequest=null;
      if(dexTabOpen())showDexProgress();
    });
    return dexProgressRequest;
  }
  function showBagItems(filter,group='',focusKey){
    const host=$('bagItems'),routines=filter==='routine';
    bagFilter=filter;bagGroup=group;
    $('bagGroupNav').hidden=true;
    $('furnitureScope').hidden=filter!=='furniture';
    for(const b of $('furnitureScope').children)b.setAttribute('aria-pressed',String(b.dataset.kind===furnitureScope));
    $('applianceScope').hidden=filter!=='appliance';$('routineScope').hidden=!routines;
    for(const b of $('applianceScope').children)b.setAttribute('aria-pressed',String(b.dataset.scope===applianceScope));
    for(const b of $('routineScope').children)b.setAttribute('aria-pressed',String(b.dataset.mode===routineMode));
    $('bagRows').hidden=!routines||routineMode!=='book';host.hidden=routines;
    $('savedRoutineList').hidden=!routines||routineMode!=='mine';
    for(const b of $('bagFilters').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.bag===filter));
    host.replaceChildren();
    if(routines){
      if(routineMode==='mine')bookProgress(null,0,'저장한 루틴 '+$('savedRoutineList').querySelectorAll('[data-routine-id],[data-import-id]').length+'개');
      else{showDexProgress();void refreshDexProgress()}
      return;
    }
    const basicFurniture=filter==='furniture';
    if(basicFurniture&&furnitureScope!=='가구'){renderFinishInventory(host);return}
    const counts=new Map();
    for(const item of list()){
      if(item.exhibit||!visible(item))continue;
      const key=my&&!basicFurniture&&item.deviceId?item.deviceId:item.k;
      counts.set(key,(counts.get(key)||0)+1);
    }
    const units=model.inventoryAppliances(my?model.registeredAppliances():inventorySnapshot?.registered||[]);
    const includeHome=applianceScope==='my',includeDream=applianceScope==='dream';
    const dreamState=my&&model.homeSource!=='demo'?stored('lg-miniroom.state'):model.state;
    const dreamPlaced=includeDream?model.placedCounts(my?stored('dotroom')?.layouts:getLayouts()):null;
    let entries;
    if(basicFurniture)entries=furnitureEntries();
    else{
      entries=[];
      if(includeHome)entries.push(...units.map(unit=>({...unit,from:'my'})));
      if(includeDream){
        const dream=my&&model.homeSource!=='demo'?stored('lg-miniroom.state'):model.state;
        const keys=collectedModels(dream);
        entries.push(...keys.map(k=>({k,from:'dream'})));
      }
    }
    const homeLocation=d=>my?placedRoom(d.id):inventorySnapshot?.locations?.[d.id];
    const placedEntry=d=>d.from==='my'?!!homeLocation(d):
      d.from==='dream'?!!dreamPlaced.get(model.stockKey(d.k)):counts.has(d.k);
    if(basicFurniture)bookProgress(null,0,'가구 '+entries.length+'종');
    else if(includeHome&&(my?model.homeSource==='unavailable':!inventorySnapshot))bookProgress(null,0,homeLookupFailed||my?'등록 가전 확인 필요':'등록 가전 확인 중');
    else if(applianceScope==='dream')bookProgress(entries.length,ProductCatalog.collectibleCount(),'수집');
    else bookProgress(null,0,'등록 가전 '+entries.length+'개');
    host.classList.toggle('book-families',!basicFurniture&&!group&&entries.length>0);
    if(!entries.length){
      const empty=document.createElement('li');
      empty.textContent=basicFurniture?'표시할 가구가 없어요.':applianceScope==='dream'?'가전 촬영으로 제품을 모아 보세요.':homeLookupFailed?'등록 목록을 불러오지 못했어요.':'표시할 가전이 없어요.';
      host.append(empty);return;
    }
    const families=new Map();
    for(const d of entries){
      const item=M.products[d.k]||ProductCatalog.restore(M.products,d.k);
      if(!item)continue;
      const family=bagFamily(item);
      if(!families.has(family))families.set(family,[]);
      families.get(family).push(d);
    }
    if(!families.has(group))bagGroup='';
    bagGroups.set(filter,bagGroup);
    $('bagGroupNav').hidden=!bagGroup;
    $('bagGroupTitle').textContent=bagGroup;
    for(const [family,members] of families){
      if(bagGroup&&family!==bagGroup)continue;
      if(!bagGroup&&!basicFurniture){
        const row=document.createElement('li'),button=document.createElement('button'),pic=document.createElement('canvas');
        const title=document.createElement('strong'),total=document.createElement('small');
        pic.width=48;pic.height=42;pic.setAttribute('aria-hidden','true');M.thumbnail(pic,members[0].k,tone());
        button.type='button';button.className='bag-group';button.dataset.family=family;
        button.classList.toggle('in-room',members.every(placedEntry));
        title.textContent=family;total.textContent=members.length+(applianceScope==='my'&&!basicFurniture?'대':'개')+(button.classList.contains('in-room')?' · 배치됨':' ›');
        button.append(pic,title,total);row.append(button);host.append(row);
        button.onclick=()=>navigateBag(filter,family);
        continue;
      }
      const key=filter+'/'+applianceScope+'/'+family;
      const page=inventoryPage(members,bagPages,key,focusKey?members.findIndex(d=>d.k===focusKey):-1);
      for(const d of page.items)appendItem(d);
      if(page.count>1){
        const row=document.createElement('li');
        row.append(pageNavigation(page,n=>{
          bagPages.set(key,n);showBagItems(filter,group);host.scrollTop=0;
          host.querySelector('button')?.focus({preventScroll:true});
        }));
        host.append(row);
      }
    }
    function appendItem(d){
      const item=M.products[d.k]||ProductCatalog.restore(M.products,d.k);
      const row=document.createElement('li'),pic=document.createElement('canvas'),label=document.createElement('span');
      row.dataset.item=d.k;if(d.id)row.dataset.unit=d.id;
      pic.width=48;pic.height=42;pic.setAttribute('aria-hidden','true');M.thumbnail(pic,d.k,tone());
      ProductCatalog.labelItem(label,item,d.from==='my'?d:null,null);
      if(!basicFurniture){
        const code=document.createElement('small');
        code.className='bag-model';code.textContent=d.modelCode||item.modelCode||'모델명 미등록';
        label.querySelector('small')?.remove();
        label.append(code);
      }
      const owned=basicFurniture?furnitureQuantity(d.k):d.from==='dream'?dreamOwned(dreamState,d.k):1;
      const quantity=document.createElement('strong');
      quantity.className='bag-quantity';quantity.textContent='×'+owned;
      const placed=basicFurniture?furnitureInUse(d.k):d.from==='my'?Number(!!homeLocation(d)):dreamPlaced.get(model.stockKey(d.k))||0;
      row.classList.toggle('in-room',placed>0);
      const content=document.createElement('button');content.type='button';content.className='bag-unit bag-placement-row';
      content.append(pic,label,quantity);
      const place=document.createElement('span');place.className='bag-placement-action';
      const otherSpace=d.from&&d.from!==space;
      content.disabled=otherSpace?placed>=owned:!canAdd(d.k,d.id);
      place.textContent=content.disabled&&placed>0?'배치됨':'배치';
      content.setAttribute('aria-label',ProductCatalog.unitTitle(d,item)+' '+place.textContent);
      content.setAttribute('aria-description','보유 '+owned+(basicFurniture?'개':'대'));
      content.onclick=()=>{
        if(otherSpace){locationAssignInventory(d);return}
        startBagPlacement(d,()=>{$('routineBag').close();if(!editMode)toggleEdit()});
      };
      content.append(place);row.append(content);
      host.append(row);
    }
  }
  function openProductInventory(key){
    const item=key&&(M.products[key]||ProductCatalog.restore(M.products,key));
    openBag('appliance',item?bagFamily(item):'',item?.k);
    const unit=params.get('deviceId');
    if(unit)$('bagItems').querySelector('[data-unit="'+CSS.escape(unit)+'"] button')?.focus();
  }
  function locationAssignInventory(d){
    const url=inventoryUrl(d.from,{product:d.k,...(d.id?{deviceId:d.id}:{})});
    url.pathname='/editor';url.searchParams.set('placeItem',d.k);location.assign(url);
  }
  const routineDetail=$('inventoryRoutineDetail');
  routineDetail.querySelector('.close').onclick=()=>routineDetail.close();
  function confirmRoutineRemoval(title,record,copy){
    const dialog=$('removeRoutine');
    $('removeRoutineMessage').textContent='‘'+title+'’을 내 루틴에서 삭제할까요?';
    $('removeRoutineError').textContent='';
    const confirm=dialog.querySelector('[value=remove]');
    const cancel=dialog.querySelector('[value=cancel]');
    confirm.onclick=async()=>{
      confirm.disabled=cancel.disabled=true;
      try{
        await roomStorage.whenSynced();
        const stateKey='lg-miniroom.state'+((my?model.homeSource:inventorySnapshot?.mode)==='thinq'?'.thinq':'');
        const response=await fetch('/api/members/routine-delete',{method:'POST',
          headers:{'Content-Type':'application/json','X-Miniroom':'1'},
          body:JSON.stringify({owner:accountSnapshot.user.id,key:stateKey,importId:copy?.id||record?.importId,
            templateId:record?.templateId,anchorId:record?.anchorId})});
        const result=await response.json();
        if(!response.ok)throw Error(result.error||'루틴을 삭제하지 못했어요.');
        try{
          for(const {key,before,value} of result.changes){
            roomStorage.acceptSnapshot(key,before,value);
            if(!my||key!==stateKey.replace('.state','.dot.my'))continue;
            for(const [layout,items] of Object.entries(JSON.parse(value).layouts)){
              const byId=new Map(items.map(item=>[item.id,item]));
              for(const item of getLayouts()[layout]||[]){
                if(item.routineIds&&byId.has(item.id))item.routineIds=byId.get(item.id).routineIds;
              }
            }
          }
        }catch{location.reload();return}
        importedCopies=result.imports;
        model.reloadCollection();
        dialog.close();
        routineDetail.close();
        render();
        if($('routineBag').open)refreshBagRoutines();
        notice('루틴을 삭제했어요.');
      }catch(error){$('removeRoutineError').textContent=error.message}
      finally{confirm.disabled=cancel.disabled=false}
    };
    dialog.oncancel=event=>{if(confirm.disabled)event.preventDefault()};
    dialog.showModal();
  }
  function actOnSavedRoutine(record,kind){
    if(!my){
      // A link alone must never run a routine. Consume this tab's intent only once in My Room.
      const intent=crypto.randomUUID();
      sessionStorage.setItem(runIntentKey,JSON.stringify({intent,kind,templateId:record.templateId,anchorId:record.anchorId}));
      location.assign(inventoryUrl('my',{routineIntent:intent}));
      return;
    }
    if($('routineBag').open){
      $('routineBag').close();
      window.restoreInventoryRoom();
      if(editMode)toggleEdit();
    }
    if(kind==='edit'){
      if(record.dexId||record.personal)return editDex(record);
      if(record.custom)return openComposer(record);
      return openConditions(record,routineName(record));
    }
    useShelfRoutine(record,shelfState(record,model.registeredAppliances()));
  }
  async function showRoutineDetails(title,record,registered,placed,copy,{source,settings}={}){
    const {routineProduct,friendSettings}=await import('./routine-templates.mjs');
    const describeRule=record&&(await import('./routine-conditions.mjs')).describeRule;
    if(source?!source.isConnected:!$('routineBag').open)return;
    const section=routineDetail.querySelector('section');
    const tools=routineDetail.querySelector('footer');
    section.replaceChildren();$('inventoryRoutineTitle').textContent=title;
    const append=(parent,tag,text)=>{
      const node=document.createElement(tag);node.textContent=text;parent.append(node);
      return node;
    };
    if(copy&&!record){
      section.append(friendSettings(copy));
    }else{
      append(section,'h3','시작 조건');
      append(section,'p',record.condition&&describeRule(record.condition)||'직접 시작');
    }
    append(section,'h3','가전과 동작');
    const rows=append(section,'ul','');
    for(const step of (record?.actions||copy.steps)){
      const li=append(rows,'li','');
      const bound=record?.bindings?.[step.actionId];
      const unit=registered.find(d=>d.id===bound);
      const family=routineProduct({...step,kind:step.kind||unit?.kind});
      append(li,'strong',family+' · '+(step.label||step.operation||step.actionId));
      if(unit)append(li,'small',unit.name+' · '+(placed.some(d=>d.id===unit.id)?'마이룸에 배치됨':'미배치'));
      else append(li,'small',step.required?'필수 · 연결할 가전 선택':'선택');
      if(record&&Number.isFinite(step.value)){
        const suffix={ 'air-cool':'°C','light-dim':'%','air-timer-off':'시간 후' }[step.operation];
        if(suffix)append(li,'small',step.value+suffix);
      }
    }
    tools.replaceChildren();
    if(!settings){
      if(record){
        const next=my?shelfState(record,registered).next:'play';
        settings=[
          [{play:'실행',place:'가전 배치',visit:'가전 보기',repair:'가전 연결'}[next],()=>actOnSavedRoutine(record,'run')],
          ['수정',()=>actOnSavedRoutine(record,'edit')]
        ];
      }else settings=source?[['내 루틴 설정',()=>configureCopy(copy)]]:[];
    }
    tools.hidden=!settings.length&&!accountSnapshot;
    for(const [label,open] of settings)action(label,()=>{routineDetail.close();open()},false,tools);
    if(accountSnapshot)action(record?'삭제':'루틴 삭제',()=>confirmRoutineRemoval(title,record,copy),false,tools).classList.add('routine-delete');
    if(!routineDetail.open)routineDetail.showModal();
  }
  function savedRoutineRows(records,registered,placed,unknown){
    const host=$('savedRoutineList');host.replaceChildren();
    const items=[
      ...unconfiguredCopies(records).map(copy=>({copy,title:copy.name})),
      ...records.map(record=>({record,title:routineName(record,records)}))
    ];
    if(!items.length){
      const empty=document.createElement('li');empty.className='inventory-empty';
      empty.textContent=unknown?'내 루틴을 불러오지 못했어요.':'아직 저장한 루틴이 없어요.';
      if(!unknown)action('도감 둘러보기',()=>chooseRoutineMode('book'),false,empty);
      host.append(empty);return;
    }
    for(const {copy,record,title} of items){
      const row=document.createElement('li');row.className='inventory-routine-row';
      if(copy)row.dataset.importId=copy.id;else row.dataset.routineId=record.templateId;
      const heading=document.createElement('strong');heading.textContent=title;row.append(heading);
      const ready=copy?canConfigureCopy(copy,placed):hasPlacedRoutineDevices(record,placed);
      const go=action('마이룸',()=>{
        if(copy){configureCopy(copy);return}
        if(!my){location.assign(inventoryUrl('my',{inventory:'1',savedRoutine:record.templateId}));return}
        $('routineBag').close();if(editMode)toggleEdit();useShelfRoutine(record,shelfState(record,placed));
      },false,row);
      go.classList.add('routine-main-action');go.disabled=!ready;
      if(!ready)go.title='루틴에 필요한 가전을 마이룸에 놓아 주세요.';
      action('상세',()=>showRoutineDetails(title,record,registered,placed,copy).catch(error=>notice(error.message)),false,row);
      host.append(row);
    }
  }
  function chooseRoutineMode(mode){
    if(mode===routineMode)return;
    routineMode=mode;showBagItems('routine');
    const panel=$(mode==='book'?'bagRows':'savedRoutineList');
    if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      panel.getAnimations().forEach(animation=>animation.cancel());
      panel.animate([{opacity:0.65,transform:'translateX('+(mode==='book'?6:-6)+'px)'},{opacity:1,transform:'none'}],{duration:140,easing:'ease-out'});
    }
  }
  function openPlacementInventory(){openBag('appliance')}
  function openBag(filter='routine',group='',focusKey){
    const dialog=$('routineBag');
    homeLookupFailed=false;inventorySnapshot=null;
    if(filter==='appliance')applianceScope=my?'my':'dream';
    if(filter==='routine'&&focusKey)routineMode='mine';
    bagPositions.clear();bagGroups.clear();bagPages.clear();showBagItems(filter,group,focusKey);
    $('bagItems').scrollTop=0;
    if(!editMode&&!readOnly&&['/editor','/inventory'].includes(location.pathname)){
      window.showInventoryPage(inventoryRedirect);inventoryRedirect=false;
    }
    else if(!dialog.open)dialog.showModal();
    refreshBagRoutines(filter==='routine'?focusKey:null);
  }
  function refreshBagRoutines(focusTemplate=null){
    const dialog=$('routineBag');
    const request=Symbol();bagRequest=request;
    async function drawRows(){
      let records,registered=[],placed=[],unknown=false;
      try{
        if(my){
          records=model.homeSource==='unavailable'?[]:model.state.savedRoutines;
          unknown=model.homeSource==='unavailable';

          registered=model.registeredAppliances();placed=model.placedRoutineAppliances();
        }else{
          const snapshot=await model.inventoryHome();
          if(request!==bagRequest)return;
          inventorySnapshot=snapshot;records=snapshot.records;
          registered=snapshot.registered||[];
          placed=snapshot.routineDevices;
          if(!matchFamily)({matchesProduct:matchFamily}=await import('./dream-dex.mjs'));
        }
      }catch{records=[];unknown=true}
      if(request!==bagRequest||!dialog.open)return;
      homeLookupFailed=unknown;
      savedRoutineRows(records,registered,placed,unknown);
      if(!my&&bagFilter==='appliance'&&applianceScope!=='dream')showBagItems(bagFilter,bagGroup);
      if(bagFilter==='routine'&&routineMode==='mine'){
        bookProgress(null,0,'저장한 루틴 '+(records.length+unconfiguredCopies(records).length)+'개');
      }
    }
    drawRows().catch(()=>{
      if(request===bagRequest&&dialog.open&&bagFilter==='routine'&&routineMode==='mine')bookProgress(null,0,'루틴 확인 필요');
    });
  }
  let bagRequest=null;
  function route(which){
    const url=new URL('/editor',location.href);url.searchParams.set('space',which);
    if(params.get('observe')==='1')url.searchParams.set('observe','1');
    if(params.get('app')==='thinq')url.searchParams.set('app','thinq');
    return url.href;
  }
  const photoPicker=space==='dream'?createPhotoPicker({$,showProducts,isCollectible:model.isCollectibleProduct,
    recognizePhoto:model.recognizePhoto,provider:model.photoProvider}):null;
  const catalog=space==='dream'?ProductCatalog.browser({$,scene:M,tone,collected:model.collected,collect(item,row){
    try{model.collect(item.k,'catalog')}catch(e){$('catalogStatus').textContent=e.message;return}
    inventory();refresh();render();$('catalogBrowse').hidden=true;showCollectionResult(item,row,true);
  }}):null;
  if(catalog)$('openCatalog').onclick=()=>{photoPicker.reset();catalog.gallery();$('library').scrollTop=0};
  // '카메라 사용'을 누른 순간에만 휴대폰 카메라를 열고 촬영한 사진을 LG 카메라에 넘긴다.
  // 브라우저는 사용자가 누른 그 순간에만 기본 카메라를 열 수 있으므로, 누른 순간이 아니면(다른 화면에서 넘어온 경우 등)
  // [카메라 열기]를 한 번 더 누르게 한다. 미니홈 카메라는 홈에서 바로 찍어 사진을 넘긴다(takeHandoffPhoto).
  // 메시지 규칙 (카메라 README 0장): lgcam.ready → lgcam.photo → lgcam.result
  const cameraOrigin=()=>new URL(document.querySelector('meta[name="camera-origin"]').content).origin;
  let cameraInput=null;
  function openScanner(){
    if(space!=='dream')return;
    // Outside a tap the browser refuses the phone camera, so ask for one tap instead of leaving for the camera page.
    if(navigator.userActivation&&!navigator.userActivation.isActive)return void askForCameraTap();
    if(!cameraInput){
      cameraInput=Object.assign(document.createElement('input'),{type:'file',accept:'image/*',hidden:true});
      cameraInput.setAttribute('capture','environment');
      cameraInput.onchange=()=>{const file=cameraInput.files[0];if(file)scanInFrame(file)};
      document.body.append(cameraInput);
    }
    cameraInput.value='';
    cameraInput.click();
  }
  // A photo taken on the mini home (see mini-home.js shootFromHome), used once within 10 minutes.
  function takeHandoffPhoto(){
    return new Promise(resolve=>{
      const key='miniroom.camera.photoTicket';
      const ticket=sessionStorage.getItem(key);
      if(!ticket)return resolve(null);
      sessionStorage.removeItem(key);
      const open=indexedDB.open('miniroom-camera',1);
      open.onupgradeneeded=()=>open.result.createObjectStore('photo');
      open.onerror=()=>resolve(null);
      open.onsuccess=()=>{
        const db=open.result;
        const tx=db.transaction('photo','readwrite');
        const photos=tx.objectStore('photo');
        const get=photos.get(ticket);
        photos.delete(ticket);
        tx.onabort=()=>{db.close();resolve(null)};
        tx.oncomplete=()=>{
          db.close();
          const record=get.result;
          if(!record||!(Date.now()-record.at<600000))return resolve(null);
          // New handoffs carry raw bytes (Safari private browsing cannot store files); older ones a Blob.
          if(record.data instanceof ArrayBuffer)return resolve(new File([record.data],record.name||'photo.jpg',{type:record.type||'image/jpeg'}));
          resolve(record.file instanceof Blob?record.file:null);
        };
      };
    }).catch(()=>null);
  }
  function askForCameraTap(){
    chooseApplianceSource(openScanner,searchWithoutCamera);
  }
  // 카메라 없이도 수집을 이어 갈 수 있게 모델명으로 직접 찾는 화면을 연다.
  function searchWithoutCamera(){
    for(const id of ['library','modelCorrection'])if($(id).open)$(id).close();
    void openCorrection();
  }
  function offerAfterCameraClose(){
    document.querySelector('dialog.camera-ask')?.remove();
    const dialog=document.createElement('dialog');dialog.className='camera-ask';dialog.setAttribute('aria-label','촬영을 닫았어요');
    const title=Object.assign(document.createElement('p'),{textContent:'촬영을 닫았어요. 어떻게 할까요?'});
    const button=(textContent,action,className='')=>{
      const b=Object.assign(document.createElement('button'),{type:'button',className,textContent});
      b.onclick=()=>{close();action?.()};return b;
    };
    const close=()=>{if(dialog.open)dialog.close();dialog.remove()};
    dialog.addEventListener('cancel',close);
    dialog.append(title,button('📷 다시 찍기',openScanner,'primary'),button('모델명으로 찾기',searchWithoutCamera),button('그만하기'));
    document.body.append(dialog);dialog.showModal();
  }
  const requestDialog=$('productRequest'),requestForm=$('requestForm'),requestFields=requestForm.querySelector('fieldset');
  const requestButton=requestForm.querySelector('button.primary[type=submit]'),requestStatus=$('requestStatus');
  const fields=requestForm.elements;
  const intakeCategories=['TV','냉장고','세탁기','건조기','공기청정기','가습기','제습기','로봇청소기','무선청소기','청소기','에어컨','센서','조명 스위치','조명','AI 홈 허브','모니터'];
  for(const family of intakeCategories)fields.category.add(new Option(family,family));
  let requestSession=0,requestRecord=null;
  function requestPhase(phase){
    requestDialog.dataset.phase=phase;
    const statusOnly=phase==='processing'||phase==='done';
    $('requestTitle').textContent=statusOnly?'제품 신청 현황':'제품 라벨 확인';
    fields.code.closest('label').hidden=statusOnly;
    fields.code.readOnly=phase==='processing';
    const showDetails=['details','photo'].includes(phase);
    requestFields.hidden=!showDetails;
    requestFields.disabled=!showDetails;
    const attached=Boolean(fields.photo.files.length);
    requestButton.hidden=['processing','done'].includes(phase)||(phase==='photo'&&!attached);
    fields.manual.hidden=!showDetails||attached;
    requestButton.textContent=phase==='lookup'?'모델명 확인':attached?'사진 첨부해 검수 요청':'제품 신청';
  }
  function requestProduct(code='',record=null,direct=false){
    if(space!=='dream')return;
    fields.manual.hidden=true;requestSession++;requestRecord=record;requestForm.reset();fields.code.value=code;
    if(record){fields.productName.value=record.displayName||'';fields.category.value=ProductCatalog.cameraModel(record).family||''}
    requestPhase(direct?'details':'lookup');fields.manual.disabled=false;requestButton.disabled=false;requestStatus.textContent='';
    if(!requestDialog.open)requestDialog.showModal();
    if(direct){
      fields.consent.checked=true;
      requestForm.requestSubmit(requestButton);
    }
  }
  $('requestProduct').hidden=space!=='dream';
  $('requestProduct').onclick=()=>requestProduct();
  $('requestClose').onclick=()=>requestDialog.close();
  requestDialog.onclose=()=>{requestSession++};
  fields.code.oninput=()=>{
    requestSession++;requestRecord=null;fields.photo.value='';fields.productName.value='';fields.category.value='';fields.consent.checked=false;
    requestPhase('lookup');requestButton.disabled=fields.manual.disabled=false;requestStatus.textContent='';
  };
  fields.photo.onchange=()=>requestPhase(requestDialog.dataset.phase);
  requestForm.onsubmit=async e=>{
    e.preventDefault();const session=requestSession,code=fields.code.value.trim().toUpperCase();
    const phase=requestDialog.dataset.phase;
    if(requestButton.disabled||['done','processing'].includes(phase)||(phase==='photo'&&!fields.photo.files.length&&e.submitter!==fields.manual))return;
    requestButton.disabled=fields.manual.disabled=true;
    try{
      if(phase==='lookup'){
        const result=await lookupCameraCode(code);
        if(session!==requestSession)return;
        if(['collectible','component_selection'].includes(result.status)){requestDialog.close();await receiveCamera(requestRecord||{modelCode:code});return}
        if(result.status!=='not_found')throw Error('단품 모델을 확인할 수 없어요. 본체 라벨을 확인해 주세요.');
        requestPhase('details');
        requestStatus.textContent='아직 등록되지 않은 모델이에요. 제품 정보를 확인해 주세요.';return;
      }
      const file=fields.photo.files[0];
      if(!file){
        const api=async mode=>{
          const r=await fetch('/api/product-submissions',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({mode,code,name:fields.productName.value,category:fields.category.value,consent:fields.consent.checked}),signal:AbortSignal.timeout(15000)});
          const result=await r.json();if(!r.ok)throw Error(result.error||'접수 상태를 확인해 주세요.');return result;
        };
        if(e.submitter===fields.manual){
          const result=await api('manual');if(session!==requestSession)return;
          if(['queued','processing'].includes(result.status)){requestStatus.textContent='이 모델의 제품 사진을 찾고 있어요. 잠시 후 신청 상태를 확인해 주세요.';return}
          if(result.status!=='needs_review')throw Error('모델 조회 결과가 바뀌었어요. 같은 라벨을 다시 확인해 주세요.');
          requestPhase('done');
          requestStatus.textContent='제품 사진 찾기를 요청했어요. 검수 후 같은 모델을 다시 촬영해 주세요.';return;
        }
        requestPhase('processing');
        requestStatus.textContent='제품 사진을 찾고 있어요.';
        let result=await api('ai');
        for(let attempt=0;attempt<90&&session===requestSession;attempt++){
          if(['pending_review','approved','components'].includes(result.status)){
            requestDialog.close();await receiveCamera(requestRecord||{modelCode:code});return;
          }
          if(result.status==='needs_review'){
            if(result.reviewStep==='photo'){
              requestPhase('photo');
              const issue=result.photoIssue==='no_candidates'?'모델과 일치하는 제품 사진을 확보하지 못했어요.':
                result.photoIssue==='verification_unavailable'?'자동 사진 검증을 마치지 못했어요.':'도트로 만들 단품 사진을 확인하지 못했어요.';
              requestStatus.textContent=issue+' 본체 사진을 첨부하거나 사진 없이 검수를 요청해 주세요.';
            }else{
              requestPhase('done');
              requestStatus.textContent=result.reviewStep==='duplicate'?'기존 제품과 모델명이 비슷해 관리자가 확인 중이에요.':result.reviewStep==='generation'?'도트 생성을 마치지 못했어요. 관리자가 확인할 예정이에요.':'검수 요청을 접수했어요. 관리자가 확인할 예정이에요.';
            }
            return;
          }
          if(result.status==='rejected'){requestPhase('done');requestStatus.textContent='검수에서 제외된 제품이에요.';return}
          requestStatus.textContent='제품 사진을 확인하고 도트를 준비하고 있어요.';
          await new Promise(resolve=>setTimeout(resolve,5000));
          if(session!==requestSession)return;
          result=await api('ai-status');
        }
        if(session===requestSession){requestPhase('done');requestStatus.textContent='처리 중이에요. 나중에 같은 모델을 스캔하면 결과를 확인할 수 있어요.'}
        return;
      }
      if(file.size>20_000_000)throw Error('20MB 이하의 제품 사진을 선택해 주세요.');
      const bitmap=await createImageBitmap(file);
      const factor=Math.min(1,1200/Math.max(bitmap.width,bitmap.height)),c=document.createElement('canvas');
      c.width=Math.max(1,Math.round(bitmap.width*factor));c.height=Math.max(1,Math.round(bitmap.height*factor));
      const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(bitmap,0,0,c.width,c.height);bitmap.close();
      if(session!==requestSession)return;
      const res=await fetch('/api/product-submissions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({code,name:fields.productName.value,category:fields.category.value,photo:c.toDataURL('image/jpeg',0.85).split(',')[1],consent:fields.consent.checked})});
      const result=await res.json();if(session!==requestSession)return;
      if(!res.ok)throw Error(result.error||'접수에 실패했어요.');
      requestPhase('done');
      requestStatus.textContent=result.status==='rejected'?'검수에서 제외된 모델이에요. 본체 라벨을 다시 확인해 주세요.':code+' 접수 완료. 검수 승인 후 같은 모델을 다시 스캔하면 수집할 수 있어요.';
    }catch(error){if(session===requestSession){requestPhase(phase);requestStatus.textContent=error.message}}
    finally{if(session===requestSession)requestButton.disabled=fields.manual.disabled=false}
  };
  function scanInFrame(file){
    const origin=cameraOrigin();
    const dialog=document.createElement('dialog'),frame=document.createElement('iframe');
    dialog.className='camera-frame';dialog.setAttribute('aria-label','LG 카메라');
    frame.src=origin+'/scan?embed=1';frame.title='LG 카메라';frame.allow='camera';
    // 카메라 화면이 무엇을 보여 주든 미니룸으로 돌아올 수 있게 닫기 버튼을 미니룸 쪽에 둔다
    const close=Object.assign(document.createElement('button'),{type:'button',className:'camera-frame-close icon-cross',textContent:'×'});
    close.setAttribute('aria-label','카메라 닫기');
    close.onclick=()=>leave();
    // 카메라가 준비되기 전에는 안내로 덮는다. 카메라 주소가 열리지 않으면 브라우저 오류 화면 대신 다른 방법을 보여 준다.
    const panel=className=>{
      const box=Object.assign(document.createElement('div'),{className}),text=document.createElement('p');text.setAttribute('role','status');
      const retry=Object.assign(document.createElement('button'),{type:'button',className:'primary',textContent:'다시 시도'});
      const search=Object.assign(document.createElement('button'),{type:'button',textContent:'모델명으로 찾기'});
      // 찍은 사진은 그대로 두고 카메라 창만 다시 부른다.
      retry.onclick=()=>{frame.src=origin+'/scan?embed=1';waitForCamera()};
      search.onclick=()=>{finish();searchWithoutCamera()};
      box.append(text,retry,search);return {box,text,retry,search};
    };
    const wait=panel('camera-frame-wait'),help=panel('camera-frame-help');
    help.box.hidden=true;
    dialog.append(frame,help.box,wait.box,close);document.body.append(dialog);dialog.showModal();
    let ready=false,done=false,slow;
    function waitForCamera(){
      clearTimeout(slow);ready=false;help.box.hidden=true;wait.box.hidden=false;
      wait.retry.hidden=wait.search.hidden=true;wait.text.textContent='카메라를 연결하고 있어요…';
      slow=setTimeout(()=>{
        wait.text.textContent='카메라 연결이 늦어지고 있어요.\n찍은 사진은 그대로 있어요.';
        wait.retry.hidden=wait.search.hidden=false;
      },8000);
    }
    // 카메라 판독 제한은 20초다. 그보다 오래 머물면 카메라 화면을 가리지 않고 아래에 다른 방법을 붙인다.
    function waitForResult(){
      clearTimeout(slow);wait.box.hidden=true;
      slow=setTimeout(()=>{help.text.textContent='제품이 안 나오나요?';help.box.hidden=false},25000);
    }
    // 이미 안내에서 다른 방법을 보여 줬으면 다시 묻지 않는다.
    const leave=()=>{
      const offered=!ready&&!wait.search.hidden;finish();
      if(offered)void receiveCamera(null);else offerAfterCameraClose();
    };
    waitForCamera();
    const finish=()=>{
      done=true;clearTimeout(slow);removeEventListener('message',onMessage);
      if(dialog.open)dialog.close();dialog.remove();
    };
    dialog.addEventListener('cancel',e=>{e.preventDefault();leave()});
    function onMessage(e){
      if(done||e.origin!==origin||e.source!==frame.contentWindow)return;
      const data=e.data||{};
      if(data.type==='lgcam.ready'&&!ready){ready=true;waitForResult();frame.contentWindow.postMessage({type:'lgcam.photo',file,intakeCategories},origin);return}
      if(data.type!=='lgcam.result')return;
      finish();
      if(['not_found','unregistered'].includes(data.status)){
        const item=data.item||{},code=String(item.modelCode||data.modelCode||'').trim().toUpperCase();
        const category=String(item.category||'');
        const direct=data.consent===true&&intakeCategories.includes(category)&&/^(?=.*[A-Z])(?=.*\d)[A-Z0-9][A-Z0-9-]{2,39}$/.test(code);
        requestProduct(code,{modelCode:code,category,displayName:direct?'LG '+code:String(item.displayName||'')},direct);
        return;
      }
      if(data.status!=='registered')return offerAfterCameraClose();
      let record;
      try{record=model.readCameraResult(new URLSearchParams({lgcam:'registered',lgcam_item:JSON.stringify(data.item)}))}
      catch(error){showCameraLanding();showCameraError(error);return}
      void receiveCamera(record);
    }
    addEventListener('message',onMessage);
  }
  function placementLabel(d){
    return placedRoom(d.id)?'방에서 보기':'방에 놓기';
  }
  function placeRegistered(d,targetRoom=room()){
    const destination=placedRoom(d.id);
    $('registeredDetail').close();
    $('library').close();
    const enterEditor=()=>{if(!editMode)toggleEdit()};
    if(destination){
      enterEditor();focusPlacement(destination,o=>o.deviceId===d.id);
    }else{
      changeRoom(targetRoom);startBagPlacement(d,enterEditor);
    }
  }
  function showProductPhoto(photoId, fallback, key){
    // Replace pending requests so a slower previous model cannot change this card.
    const previous=$(photoId), photo=previous.cloneNode(false);
    photo.hidden=true;
    photo.removeAttribute('src');
    previous.replaceWith(photo);
    const item=M.products[key];
    fallback.hidden=!item;
    if(!item || !ProductCatalog.hasModel(key))return;
    const url=item.photoUrl;
    if(!url?.startsWith('/api/catalog/photo?'))return;
    photo.onload=()=>{photo.hidden=false;fallback.hidden=true};
    photo.fetchPriority='high';
    photo.onerror=()=>{photo.onerror=null;photo.src=url};
    photo.src=url+'&size=card';
  }
  function showRegistered(deviceId){
    const d=model.registeredAppliances().find(unit=>unit.id===deviceId);
    if(!d){
      openLibrary();
      $('libraryStatus').textContent=model.homeSource==='unavailable'?'등록 목록을 불러오지 못했어요.':'현재 등록 목록에서 이 가전을 찾을 수 없어요.';
      return;
    }
    const item=M.products[d.k],destination=placedRoom(d.id);
    $('registeredTitle').textContent=ProductCatalog.unitTitle(d,item);
    $('registeredProduct').textContent=ProductCatalog.productTitle(d.k,item?.salesName||item?.n||d.name);
    $('registeredModel').textContent=d.modelCode||item?.modelCode||'';
    const pic=$('registeredPicture');pic.hidden=!item;
    if(item)M.thumbnail(pic,d.k,tone());
    showProductPhoto('registeredPhoto',pic,d.k);
    $('registeredPlacement').textContent=destination?'배치':'미배치';
    const button=$('registeredPlace');
    button.textContent=placementLabel(d);button.disabled=!item||(!destination&&!canAdd(d.k,d.id));
    const select=$('registeredRoom');
    select.replaceChildren(...activeRooms.map(key=>new Option(M.names[key],key)));
    select.value=activeRooms.includes(room())?room():activeRooms[0];
    $('registeredRoomChoice').hidden=!!destination||button.disabled||activeRooms.length<2;
    button.onclick=()=>placeRegistered(d,select.value);
    $('registeredDetail').showModal();
  }
  function openLibrary(){
    photoPicker?.reset();
    $('library').querySelector('header .close').setAttribute('aria-label','가전 목록 닫기');
    $('collectionResult').hidden=true;$('libraryBrowse').hidden=false;
    $('libraryTitle').textContent=my?'등록 가전':'가전 수집';
    $('libraryNote').textContent=my?(sample?(hasHome()?'등록한 가전은 배치 편집에서 방에 놓을 수 있어요.':'목록을 불러와 방에 놓을 가전을 선택하세요.'):
      model.homeSource==='thinq'?'이 계정에서 방에 배치할 수 있는 등록 가전이에요.':'ThinQ 등록 목록을 읽지 못했어요.'):'사진은 기기 안에서만 사용해요. 후보 체험에는 예시 제품이 표시돼요.';
    $('collectionPhoto').hidden=my;
    $('openCatalog').hidden=true;$('catalogBrowse').hidden=true;
    $('libraryStatus').textContent='';showProducts();if(!$('library').open)$('library').showModal();
  }
  function showCollectionResult(product,row,fromCatalog=false){
    const dialog=$('library'),offset=row.getBoundingClientRect().top-dialog.getBoundingClientRect().top;
    photoPicker.reset();
    $('collectionResult').classList.remove('scan-choice');
    $('libraryBrowse').hidden=true;$('collectionResult').hidden=false;
    $('libraryTitle').textContent='수집 완료';$('collectedName').textContent=ProductCatalog.productTitle(product.k,product.n);
    $('collectedUse').textContent=productUse(product.k);
    M.thumbnail($('collectedPic'),product.k,tone());
    showProductPhoto('collectedPhoto',$('collectedPic'),product.k);
    $('placeCollected').textContent='방에 놓기';
    $('keepScanned').hidden=true;$('correctScan').hidden=true;$('continueCollecting').hidden=false;
    $('placeCollected').onclick=()=>{
      dialog.close();
      if(!editMode)toggleEdit();
      placeCollected(product.k);
    };
    $('continueCollecting').onclick=()=>{
      if(fromCatalog){$('collectionResult').hidden=true;catalog.resume();return}
      $('collectionResult').hidden=true;$('libraryBrowse').hidden=false;
      $('libraryTitle').textContent='가전 수집';$('libraryStatus').textContent='';
      showProducts([...new Set([...ProductCatalog.representatives(),product.k])]);
      const anchor=$('libraryItems').querySelector('[data-product="'+product.k+'"]');
      dialog.scrollTop+=(anchor.getBoundingClientRect().top-dialog.getBoundingClientRect().top-offset)/(dialog.getBoundingClientRect().width/dialog.offsetWidth);
      anchor.tabIndex=-1;anchor.focus({preventScroll:true});
    };
    $('placeCollected').focus();
  }
  // 카메라 결과를 받을 화면: 마이룸은 등록 가전 목록, 드림룸은 수집 확인 창
  function showCameraLanding(){
    if(my)openLibrary();
    else{
      $('libraryBrowse').hidden=true;$('catalogBrowse').hidden=true;$('collectionResult').hidden=true;
      if(!$('library').open)$('library').showModal();
    }
  }
  function showCameraError(error){
    if(my)$('libraryStatus').textContent=error.message;
    else{$('library').close();notice(error.message)}
  }
  function chooseComponent(result,source=undefined){
    if($('library').open)$('library').close();
    const dialog=document.createElement('dialog');
    dialog.className='camera-ask';dialog.setAttribute('aria-label','세트 구성품 선택');
    dialog.append(Object.assign(document.createElement('p'),{textContent:result.saleCode+' · 수집할 제품을 선택해 주세요.'}));
    dialog.onclose=()=>dialog.remove();
    for(const unit of result.components){
      const ready=unit.status==='collectible',missing=unit.status==='not_found'&&space==='dream';
      const button=document.createElement('button');
      button.type='button';button.disabled=!ready&&!missing;
      button.textContent=unit.role+' '+unit.code+' · '+(ready?'선택':missing?'신청 확인':'검수 필요');
      button.onclick=()=>{
        dialog.close();
        if(ready&&source!==undefined){
          if(!$('library').open)$('library').showModal();
          showScanChoice(unit,source);
        }else if(ready)receiveCamera({modelCode:unit.code});
        else requestProduct(unit.code,{modelCode:unit.code,category:unit.category,displayName:'LG '+unit.role+' '+unit.code});
      };
      dialog.append(button);
    }
    dialog.append(Object.assign(document.createElement('button'),{type:'button',textContent:'취소',onclick:()=>dialog.close()}));
    document.body.append(dialog);dialog.showModal();
  }
  // 카메라 결과 하나를 처리한다 (주소로 돌아온 결과 · 미니룸 안에 띄운 카메라의 메시지 공통). record 가 null 이면 취소
  async function receiveCameraRecord(record){
    if(!record){
      if(my)$('libraryStatus').textContent='촬영을 취소했어요.';
      else{$('library').close();notice('촬영을 취소했어요.')}
      return;
    }
    const result=await lookupCameraCode(record.modelCode);
    if(result.reasons?.includes('outdoor_unit'))throw Error('실외기는 수집할 수 없어요. 실내기 라벨을 촬영해 주세요.');
    if(result.status==='component_selection'){
      if(record.fullCode&&record.fullCode!==record.modelCode)throw Error('세트 전체 코드를 확인할 수 없어요. 실내기나 단품 라벨을 촬영해 주세요.');
      return chooseComponent(result);
    }
    if(space==='dream'&&result.status==='not_found'){
      if($('library').open)$('library').close();
      requestProduct(record.modelCode,record);return;
    }
    if(result.status!=='collectible')throw Error(record.modelCode+'에 일치하는 수집 모델이 없어요. 제품 본체의 단품 모델 라벨을 확인해 주세요.');
    const code=result.modelCode||result.model;
    let review=false;
    if(record.fullCode&&record.fullCode!==record.modelCode){
      const full=await lookupCameraCode(record.fullCode);
      if(full.status==='not_found'&&record.modelCode===code&&record.fullCode.startsWith(code+'.')&&
          /^[A-Z0-9][A-Z0-9-]*$/.test(record.fullCode.slice(code.length+1))){
        review=true;
      }else if(full.status!=='collectible'||(full.modelCode||full.model)!==code||full.category!==result.category){
        throw Error('모델명과 전체 코드를 함께 확인할 수 없어요. 제품 라벨을 다시 촬영해 주세요.');
      }
    }
    if(!ProductCatalog.matchModel(result.category,code))await ProductCatalog.loadModels();
    const exact=ProductCatalog.matchModel(result.category,code);
    if(!exact)throw Error('이 제품은 아직 방에 등록할 수 없어요.');
    const unit={id:exact,modelCode:code,category:result.category,productType:result.productType,
      displayName:result.displayName||ProductCatalog.productTitle(exact,code),imageUrl:''};
    if($('library').open){
      if(review)reviewCameraProduct(unit);else acceptCameraProduct(unit);
    }
  }
  async function receiveCamera(record){
    showCameraLanding();
    try{await receiveCameraRecord(record)}catch(error){showCameraError(error)}
  }
  async function lookupCameraCode(code){
    const response=await fetch('/api/catalog/scan?'+new URLSearchParams({code}),{signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('제품 DB에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.');
    return response.json();
  }
  function duplicateCameraRegistration(today=false){
    const dialog=$('duplicateScan');
    dialog.querySelector('p').textContent=today?'오늘 이미 수집한 모델이에요. 내일 한 대 더 수집할 수 있어요.':'이미 등록된 가전입니다.';
    if(dialog.open)return;
    if($('library').open)$('library').close();
    dialog.showModal();
    const homeUrl=accountSnapshot?'/miniroom/home?space='+space:'/?tab=home';
    const timer=setTimeout(()=>location.replace(homeUrl),1800);
    dialog.oncancel=event=>{event.preventDefault();clearTimeout(timer);location.replace(homeUrl)};
    window.addEventListener('pagehide',()=>{clearTimeout(timer);dialog.close()},{once:true});
  }
  function acceptCameraProduct(unit){
    if(my){
      if(!model.registerFromCamera(unit))return duplicateCameraRegistration();
      inventory();render();openLibrary();$('libraryStatus').textContent=unit.displayName+' 등록 완료 · 등록 가전에 추가됐어요.';
    }else{
      if(!$('library').open)$('library').showModal();
      showScanChoice(unit);
    }
  }
  function reviewCameraProduct(unit){
    const dialog=$('scanReview'),photo=$('scanReviewPhoto');
    $('library').close();
    const name=unit.displayName.endsWith(' '+unit.modelCode)
      ?unit.displayName.slice(0,-unit.modelCode.length).trimEnd():unit.displayName;
    $('scanReviewName').textContent=name;
    $('scanReviewCode').hidden=name===unit.modelCode;
    $('scanReviewCode').textContent=unit.modelCode;
    const confirm=dialog.querySelector('button[value="confirm"]');
    confirm.disabled=true;photo.hidden=false;$('scanPhotoStatus').textContent='';
    photo.onload=()=>{confirm.disabled=false};
    photo.onerror=()=>{
      photo.hidden=true;
      $('scanPhotoStatus').textContent='제품 사진을 불러오지 못했어요. 라벨을 다시 촬영해 주세요.';
    };
    photo.src='/api/catalog/photo?'+new URLSearchParams({category:unit.category,model:unit.modelCode,size:'card'});
    dialog.returnValue='';
    dialog.onclose=()=>{
      if(dialog.returnValue==='retry'){void openScanner();return}
      if(dialog.returnValue==='confirm'){
        try{acceptCameraProduct(unit)}catch(error){notice(error.message)}
      }else if(my)openLibrary();
    };
    dialog.showModal();
  }
  let correctionVisit=0;
  function openCorrection(original=null){
    const dialog=$('modelCorrection'),visit=++correctionVisit;
    const query=$('correctionQuery'),submit=$('correctionSubmit');
    const matches=$('correctionMatches'),status=$('correctionStatus');
    $('correctionTitle').textContent=original?'모델명 정정':'제품명으로 검색';
    $('correctionRetry').textContent=original?'다시 촬영':'카메라 사용';
    function choice(row,key){
      const button=document.createElement('button'),pic=document.createElement('canvas');
      const text=document.createElement('span'),name=document.createElement('strong'),code=document.createElement('small'),action=document.createElement('b');
      button.className='correction-row';button.dataset.model=row.modelCode;
      pic.width=40;pic.height=44;pic.setAttribute('aria-hidden','true');
      ProductCatalog.restore(M.products,key);M.thumbnail(pic,key,tone());
      name.textContent=ProductCatalog.listTitle(key,row.displayName);
      code.textContent=row.modelCode;action.textContent='선택';
      text.append(name,code);button.append(pic,text,action);
      button.onclick=()=>{
        dialog.close();
        if(!$('library').open)$('library').showModal();
        showScanChoice(row,original);
      };
      return button;
    }
    // An edit or a new visit invalidates any in-flight result, even for the same code.
    let request=0;
    function clear(){
      request++;matches.replaceChildren();status.textContent='';
      submit.disabled=!query.value.trim();
    }
    query.value='';query.oninput=clear;clear();
    $('correctionSearch').onsubmit=async event=>{
      event.preventDefault();
      const code=query.value.trim().toUpperCase();
      if(!code||submit.disabled)return;
      clear();submit.disabled=true;
      const id=request,current=()=>id===request&&visit===correctionVisit&&dialog.open;
      status.textContent='모델명을 확인하고 있어요.';
      try{
        const row=await lookupCameraCode(code);
        if(!current())return;
        if(row.status==='component_selection'&&row.saleCode===code){
          dialog.close();chooseComponent(row,original);return;
        }
        if(row.reasons?.includes('outdoor_unit')){
          status.textContent='실외기는 수집할 수 없어요. 실내기 모델명을 입력해 주세요.';return;
        }
        const key=row.status==='collectible'&&ProductCatalog.matchModel(row.category,row.modelCode);
        if(!key||!model.isCollectibleProduct(key)||ProductCatalog.heldSale(key)){
          status.textContent='일치하는 수집 제품이 없어요. 모델명 전체를 확인해 주세요.';
          return;
        }
        status.textContent='';
        matches.replaceChildren(choice(row,key));
      }catch(error){
        if(current())status.textContent=error.message;
      }finally{if(current())submit.disabled=false}
    };
    $('correctionRetry').onclick=()=>{
      dialog.close();
      if($('library').open)$('library').close();
      openScanner();
    };
    $('correctionLevel').textContent=$('roomLevel').textContent;
    $('correctionXp').max=$('roomXp').max;$('correctionXp').value=$('roomXp').value;
    $('correctionPoints').textContent=$('roomPoints').textContent;
    dialog.showModal();dialog.querySelector('.correction-sheet').scrollTop=0;
    query.focus();
  }
  let placedFromScan=null;
  function showStored(key,name,isNew,message){
    render();
    const dialog=$('scanStored');
    $('storedName').textContent=name;
    $('storedFamily').textContent='인벤토리 › 가전 › '+bagFamily(M.products[key]);
    $('storedDetail').textContent=message;
    $('storedBadge').textContent=isNew?'NEW':'보유';
    M.thumbnail($('storedThumb'),key,tone());
    $('storedBook').onclick=()=>{
      const from=$('storedThumb').getBoundingClientRect();
      dialog.close();openBag('appliance',bagFamily(M.products[key]),key);
      const card=$('bagItems').querySelector('[data-item="'+CSS.escape(key)+'"]');
      if(!card)return;
      card.scrollIntoView({block:'nearest'});
      const thumb=card.querySelector('canvas');
      if(!thumb||reducedMotion.matches)return;
      const to=thumb.getBoundingClientRect(),scale=to.width/thumb.offsetWidth;
      if(!scale||!to.height)return;
      const x=(from.left-to.left+(from.width-to.width)/2)/scale;
      const y=(from.top-to.top+(from.height-to.height)/2)/scale;
      thumb.animate([{transform:'translate('+x+'px,'+y+'px) scale('+from.width/to.width+')'},{transform:'none'}],
        {duration:250,easing:'ease-out'});
    };
    $('storedScan').onclick=()=>{dialog.close();openScanner()};
    dialog.showModal();$('scanStoredTitle').focus({preventScroll:true});
  }
  function showPlaced(item,name,isNew){
    placedFromScan=item;
    notice('');
    $('scanPlacedTitle').textContent=ProductCatalog.listTitle(item.k,name)+' 배치 완료';
    $('placedDetail').textContent='드림룸 도감에서 이 배치로 발견할 수 있는 루틴을 확인하세요.';
    M.thumbnail($('placedThumb'),item.k,tone());
    $('placedEdit').onclick=()=>{toggleEdit();focusPlacement(room(),o=>o.id===item.id)};
    $('placedClose').onclick=()=>{setPanel('idle');$('view').focus({preventScroll:true})};
    $('placedNext').textContent='드림룸 도감 열기';
    $('placedNext').onclick=()=>{setPanel('idle');showDex()};
    $('placedMarker').textContent=bagFamily(M.products[item.k]);
    setPanel('scanPlaced');
    positionScanMarker();
    $('roomContext').textContent=(isNew?'NEW · ':'')+bagFamily(M.products[item.k]);
    $('scanPlacedTitle').focus({preventScroll:true});
  }
  async function dailyPhoto(exact,record,options){
    await roomStorage.whenSynced();
    const key='lg-miniroom.state',before=roomStorage.getItem(key);
    const response=await fetch('/api/members/dream-photo',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},
      body:JSON.stringify({owner:accountSnapshot.user.id,key:exact,code:record.modelCode,...options})});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'촬영 수량을 확인하지 못했어요.');
    if(result.value){roomStorage.acceptSnapshot(key,before,result.value);model.reloadCollection()}
    return result;
  }
  let scanChoiceVersion=0;
  async function showScanChoice(record,original=record){
    const {exact}=ProductCatalog.cameraModel(record);
    if(!exact){$('library').close();notice(record.modelCode+'에 일치하는 수집 모델이 없어요.');return}
    const daily=!!accountSnapshot,version=++scanChoiceVersion;
    const ticket=daily?transactionId():null;
    const isNew=!model.collected(exact);
    let fromStock=false;
    if(daily){
      try{
        const check=await dailyPhoto(exact,record,{preview:true});
        if(version!==scanChoiceVersion||!$('library').open)return;
        if(check.today){
          if(!canAdd(exact))return duplicateCameraRegistration(true);
          fromStock=true;
        }
      }catch(error){if(version===scanChoiceVersion)showCameraError(error);return}
    }else if(!isNew)return duplicateCameraRegistration();
    const item=ProductCatalog.restore(M.products,exact),dialog=$('library');
    $('libraryBrowse').hidden=true;$('collectionResult').hidden=false;$('libraryTitle').textContent='촬영 결과';
    if(!original||original.modelCode!==record.modelCode)$('libraryTitle').textContent='선택한 모델';
    $('correctScan').hidden=false;$('correctScan').onclick=()=>openCorrection(original);
    dialog.querySelector('header .close').setAttribute('aria-label','촬영 결과 닫기');
    $('collectionResult').classList.add('scan-choice');
    $('scanBadge').textContent=fromStock?'보유 중':isNew?'NEW!':'추가 수집';
    $('scanBadge').setAttribute('aria-label',fromStock?'인벤토리에 보관 중':isNew?'새로 발견한 가전':'같은 모델 한 대 더 수집');
    $('scanBadge').classList.toggle('owned',!isNew);
    $('collectedName').textContent=ProductCatalog.productTitle(exact,record.displayName.replaceAll(record.modelCode,'').trim()||item.catalogFamily||record.category);
    $('collectedUse').textContent=record.modelCode;
    $('scanFamily').textContent=bagFamily(item);
    $('scanChoiceError').textContent='';
    M.thumbnail($('collectedPic'),exact,tone());
    showProductPhoto('collectedPhoto',$('collectedPic'),exact);
    dialog.querySelector('.scan-prompt').textContent=fromStock?'오늘 수집한 모델이에요. 보관 중인 가전을 놓을까요?':'어디에 둘까요?';
    $('placeCollected').textContent='드림룸에 놓기';$('keepScanned').hidden=fromStock;$('continueCollecting').hidden=true;
    let busy=false;
    async function accept(place){
      if(busy)return;
      busy=true;
      const decision=!original?'search':original.modelCode===record.modelCode?'confirmed':'corrected';
      try{
        if(!fromStock&&daily){
          const result=await dailyPhoto(exact,record,{ticket,decision});
          if(!result.added)return duplicateCameraRegistration(result.today);
        }else if(!daily){
          if(model.collected(exact))return duplicateCameraRegistration();
          model.collect(exact,original?'photo':'catalog',original?{provider:'lg-camera',decision}:null);
        }
      }catch(error){$('scanChoiceError').textContent=error.message;return}
      finally{busy=false}
      const name=$('collectedName').textContent;
      dialog.close();
      if(!place){
        showStored(exact,name,isNew,'수집한 제품을 인벤토리에 보관했어요.');
        return;
      }
      const started=startBagPlacement({k:exact,name},()=>{if(!editMode)toggleEdit()},(committed,item)=>{
        if(editMode)toggleEdit();
        if(committed)showPlaced(item,name,isNew)
        else showStored(exact,name,isNew,'배치를 취소했어요. 제품은 인벤토리에 있어요.');
      });
      if(!started)showStored(exact,name,isNew,'지금은 방에 놓을 수 없어 인벤토리에 보관했어요.');
    }
    $('placeCollected').onclick=()=>accept(true);$('keepScanned').onclick=()=>accept(false);
    dialog.scrollTop=0;
    $('collectedName').focus({preventScroll:true});
  }
  function showProducts(keys){
    const host=$('libraryItems');host.replaceChildren();
    const entries=my?model.inventoryAppliances().filter(d=>d.registeredLight||d.camera||ProductCatalog.hasModel(d.k)):
      (keys||ProductCatalog.representatives()).filter(ProductCatalog.hasModel).map(k=>ProductCatalog.restore(M.products,k));
    const hints=ProductCatalog.differences(entries.map(d=>d.k));
    for(const d of entries){
      if(ProductCatalog.componentOnly(d.k)||(!my&&ProductCatalog.heldSale(d.k)))continue;
      const row=document.createElement('div'),pic=document.createElement('canvas'),label=document.createElement('span');
      pic.width=40;pic.height=36;pic.setAttribute('aria-hidden','true');
      if(M.products[d.k])M.thumbnail(pic,d.k,tone());
      ProductCatalog.labelItem(label,M.products[d.k]||d,my?d:null,hints);
      if(d.camera){
        const info=document.createElement('small');
        info.textContent=d.modelCode+(M.products[d.k]?.spriteKey==='camera_generic'?' · 기본 아이콘':'');
        label.append(info);
      }
      row.dataset.product=d.k||'';row.append(pic,label);host.append(row);
      if(!M.products[d.k])label.append(' · 배치 미지원');
      if(my){
        row.dataset.deviceId=d.id;
        const destination=placedRoom(d.id);
        const status=document.createElement('small');status.textContent=destination?'배치':'미배치';
        label.append(status);
        const info=document.createElement('button');info.type='button';info.className='registered-info';
        info.setAttribute('aria-label',ProductCatalog.unitTitle(d,M.products[d.k])+' 상세');
        info.onclick=()=>showRegistered(d.id);info.append(pic,label);row.append(info);
        const button=action(placementLabel(d),()=>placeRegistered(d),false,row);
        button.disabled=!M.products[d.k]||(!destination&&!canAdd(d.k,d.id));
      }else{
        const name=Array.from(label.childNodes,n=>n.textContent).join(' · '),role=document.createElement('small');
        role.textContent=productUse(d.k);label.append(role);
        const button=action(model.collected(d.k)?'수집 완료':'수집',()=>{
          const selection=photoPicker.selection(d.k);
          try{model.collect(d.k,selection?'photo':'catalog',selection)}
          catch(e){$('libraryStatus').textContent=e.message;return}
          inventory();refresh();render();showCollectionResult(d,row);
        },false,row);
        button.disabled=model.collected(d.k);button.setAttribute('aria-label',name+' 수집');
      }
    }
    if(my&&!entries.length&&hasHome())host.textContent='제품 DB와 일치하는 등록 모델이 없어요.';
    if(my&&!sample)action('목록 새로고침',()=>location.reload(),false,host);
  }
  const transactionId=()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('');
  function renderRoomChrome(){
    if(readOnly||params.get('homePreview')==='1')return;
    const browse=!editMode||!!(document.documentElement.dataset.inventoryEntry&&$('routineBag').open);
    document.body.classList.toggle('personal-browse',browse);
    document.body.classList.toggle('personal-edit',!browse);
    document.body.dataset.space=space;
    const user=accountSnapshot?.user;
    $('roomNotesLink').href=user?'/members?'+new URLSearchParams({visit:user.id,space,layout:room(),from:'editor'})+'#guestbook':'/members';
    const title=$('personalRoomName');title.hidden=!browse;
    const menuButton=$('more'),clock=$('environmentLabel');
    menuButton.hidden=browse&&params.get('observe')!=='1';
    if(browse && menuButton.parentElement!==$('spaces')){
      document.querySelector('.room-status').prepend(clock);
      title.after(menuButton);
    }else if(!browse && menuButton.parentElement===$('spaces')){
      document.querySelector('.top').append(clock,menuButton);
    }
    $('myRoomRoutines').hidden=!my||!browse;
    $('myRoomRoutines').disabled=!!playback||model.homeSource==='unavailable';
    if(browse){
      if($('editMode').parentElement!==$('menu')){
        $('myRoomRoutines').before($('editMode'),$('libraryButton'));
        $('spaces').append($('routineBagButton'));
      }
    }else if($('editMode').parentElement!==document.querySelector('.top')){
      $('editHeading').closest('h1').after($('editMode'));
      $('spaces').append($('libraryButton'));
    }
    const context=$('roomContext');
    if(panel!=='scanPlaced'){
      const equipped=model.equippedRecords(space);
      context.textContent=equipped.length>1?'장착 루틴 '+equipped.length+'개':equipped.length?'장착 루틴 · '+routineName(equipped[0]):'';
    }
    $('dreamEquippedOpen').hidden=!browse||space!=='dream'||panel!=='idle'||!dexView;
    context.hidden=!browse||(panel!=='scanPlaced'&&(space==='dream'||!context.textContent));
  }
  function render(){
    syncOffAlarm();
    if(syncHomeWatch){void syncHomeWatch();if(pendingLocationRuns.length)queueMicrotask(runNextLocationRoutine)}
    if(resultPlayback!==playback){resultPlayback=null;$('runResults').hidden=true}
    const placementComplete=panel==='scanPlaced';
    $('scanPlaced').hidden=!placementComplete;
    document.body.classList.toggle('scan-placed',placementComplete);
    if(!placementComplete){placedFromScan=null;$('placedMarker').hidden=true}
    if(panel!=='furniture'||furniture?.k!=='sofa'||editMode)leaveSofaSheet();
    $('roomList').hidden=true;
    renderRoomChrome();
    $('living').dataset.panel=panel;
    document.body.classList.toggle('friend-matching',panel==='friendMatch');
    renderPreviewChanges();
    const badge=$('routinePreviewBadge');
    badge.hidden=!playback;
    if(playback)badge.textContent=resultPlayback===playback?'루틴 실행':!$('previewChanges').hidden?'미리보기':'루틴 미리보기';
    $('living').classList.toggle('model-card',panel==='product'&&!editMode);
    for(const b of $('rooms').children)b.disabled=readOnly||!!playback;
    for(const option of $('overviewRoom').children){
      option.disabled=readOnly||!!playback;
      option.setAttribute('aria-pressed',String(option.dataset.room===room()));
    }
    $('overviewLocation').textContent=activeRooms.length===1?'전체 보기':M.names[room()]+' · 전체 보기';
    $('overviewSpace').textContent=(visitSpace||(my?'my':'dream'))==='my'?'마이룸':'드림룸';
    $('overviewEdit').textContent=editMode?'배치 완료':'배치 편집';
    $('overviewHint').textContent=linking?(linking.chosen.length+1)+'번째 조명을 눌러 연결하세요 · '+linking.gangs+'구':'';
    $('overviewHint').hidden=!linking;
    $('overviewAdd').hidden=!editMode;
    $('shareRoom').hidden=editMode;
    $('overviewRoom').hidden=editMode||$('overviewRoom').children.length<2;
    $('editHeading').hidden=!editMode||readOnly;
    $('logo').hidden=!$('editHeading').hidden;
    $('routineBagButton').hidden=readOnly||!editMode;$('routineBagButton').disabled=!!playback;
    $('editMode').hidden=readOnly;$('saveFile').hidden=readOnly;
    $('libraryButton').hidden=readOnly||!my;$('libraryButton').disabled=!!playback;
    $('libraryButton').textContent=my?'등록 가전':'가전 수집';
    if($('scanDream'))$('scanDream').hidden=editMode||!!playback;
    if($('bgm'))$('bgm').disabled=!!playback;
    $('friendRoom').href=route('example');$('mini').href=$('account-data')&&params.get('observe')!=='1'?'/miniroom/home?space='+(my?'my':'dream'):route('menu');
    $('spaces').hidden=false;$('friendRoom').hidden=friend;$('mini').hidden=menu;
    $('dreamLink').href=route('dream');$('myLink').href=route('my');
    if(!readOnly){
      const active=$(my?'myLink':'dreamLink');
      active.setAttribute('aria-current','page');
      active.onclick=event=>event.preventDefault();
    }
    $('editMode').textContent=editMode?'배치 완료':'배치 편집';$('editMode').disabled=!!playback||(my&&model.homeSource==='unavailable');
    $('overviewEdit').disabled=$('editMode').disabled;
    $('overview').disabled=!!playback;
    document.body.classList.toggle('visiting',!editMode);$('living').hidden=editMode;
    for(const el of [$('reset'),$('clear'),$('openFile')])el.hidden=!editMode;
    const detail=$('lifeDetail'),actions=$('lifeActions'),tools=$('routineTools');
    const shelfScroll=$('living').classList.contains('routine-shelf')?$('roomBelow').scrollTop:0;
    if(detail.parentElement!==$('living'))actions.before(detail);
    actions.replaceChildren();tools.replaceChildren();
    const running=!!playback&&previousPanel==='idle'&&panel==='customPlaying';
    const shelf=my&&!editMode&&(panel==='manageRoutines'||(running&&model.state.savedRoutines.some(r=>r.templateId===playback.templateId)));
    $('living').classList.toggle('browse-card',!shelf&&(!readOnly||compareWashers)&&!editMode&&(!my||hasHome())&&
      (panel==='idle'||panel==='product'||panel==='furniture'));
    tools.hidden=!shelf;
    $('living').classList.toggle('routine-shelf',shelf);
    if(shelf){renderRoutineShelf(running,shelfScroll);return}
    if(editMode||placementComplete)return;
    if(menu){
      show('LG 미니룸');
      action('드림룸 들어가기',()=>{log('miniroom_open');location.assign(route('dream'))},true).id='enter';
      action('예시 친구 방',()=>location.assign(route('example')));
      return;
    }
    if(compareWashers&&panel==='idle'){
      show('세탁기 모델 비교','제품을 눌러 모델명과 사진을 확인하세요.');return;
    }
    if(friend&&panel==='idle'){show('예시 친구 방');return}
    if(panel==='friendLoading'){show('가져온 루틴','불러오는 중…');return}
    if(panel==='friendMatch'){renderFriendMatch();return}
    if(panel==='linkRetry'){renderLinkRetry();return}
    if(panel==='dreamPreview'){
      show(playback.name,'드림룸 루틴 미리보기');
      if(playback.captions?.length){
        const steps=document.createElement('ol');
        steps.className='preview-steps';steps.setAttribute('aria-label','루틴 진행 순서');
        for(const group of playback.captions)for(const line of group.lines){
          const row=document.createElement('li');
          row.dataset.group=group.id;row.dataset.state=group.state||'pending';
          if(group.state==='active')row.setAttribute('aria-current','step');
          row.textContent=line;steps.append(row);
        }
        actions.append(steps);
      }
      const variantList=dexView?.previewVariants(playback.dexCategory)||[];
      if(variantList.length){
        const section=document.createElement('section');
        section.className='preview-variants';
        const label=document.createElement('strong');
        label.textContent='발견한 세부 루틴';
        section.append(label);
        const cards=document.createElement('div');
        for(const {id,name,hint} of variantList.slice(0,3)){
          const card=document.createElement('div');
          card.className='preview-variant';
          if(playback.variantId===id)card.dataset.current='true';
          const play=action(name,()=>void playPreviewVariant(id),false,card);
          play.dataset.previewVariant=id;
          if(playback.variantId===id)play.setAttribute('aria-pressed','true');
          if(hint){
            const line=document.createElement('small');
            line.textContent=hint;
            play.append(line);
          }
          const detail=action('도감에서 보기',()=>dexView.openVariant(playback.dexCategory,id),false,card);
          detail.className='preview-variant-detail';detail.dataset.variantDetail=id;
          cards.append(card);
        }
        section.append(cards);
        actions.append(section);
      }
      action('미리보기 종료',()=>closeMovie('idle')).className='room-primary-action';
      return;
    }
    if(panel==='customPlaying'){
      const record=playback;
      show(routineName(record),customSummary(record));
      if(record.dexId||record.personal){action('재생 종료',()=>closeMovie(previousPanel));return}
      action('다시 보기',()=>{
        cleaningRuns=[];restorePreviewPosition(true);
        playCustom(record,previousPanel,true);
      });
      if(previousPanel==='friendMatch'){
        action('기기·시간 설정으로',()=>closeMovie('friendMatch'));
        const finish=action('저장하고 보상 보기',()=>saveFriendAndOpenRewards(record,finish));
        action('내 루틴에 저장',()=>{persistRoutine(record,{replaceCondition:true});closeMovie('idle');notice(record.name+' 루틴을 저장했어요.');},true);
        action('저장하지 않고 닫기',()=>closeMovie('idle'));return;
      }
      if(previousPanel==='composer')action('실행 설정',()=>openRoutineReview(record,composerFurniture));
      if(previousPanel==='composer')action(saveLabel(composerFurniture),()=>{
        persistRoutine(record);
        finishRoutineSave(record,composerFurniture);
      },true);
      action('동작 수정',()=>closeMovie('composer'));
      action('재생 종료',()=>closeMovie(previousPanel==='furniture'?'furniture':'idle'));return;
    }
    if(my&&model.homeSource==='unavailable'){
      show('마이룸','ThinQ 등록 목록을 불러오지 못했어요. 연결 설정을 확인해 주세요.');
      action('목록 다시 불러오기',()=>location.reload());return;
    }
    if(panel==='repairStep'){renderStepRepair();return}
    if(panel==='idle'&&!readOnly){
      $('living').hidden=true;
      if(params.get('homePreview')!=='1')showRoomList();
      return;
    }
    if(panel==='setup'){
      show('마이룸','등록 가전에서 방에 놓을 기기를 선택하세요.');
      action('등록 가전 보기',openLibrary,true);
      action('드림룸 도감 열기',showDex).classList.add('room-primary-action');return;
    }
    if(panel==='furniture'){renderFurniture();return}
    if(panel==='switchLink'&&linking){
      const next=linking.chosen.length+1;
      show('조명 연결 · '+linking.gangs+'구 스위치','누르는 순서가 켜지는 순서예요. '+Math.min(next,linking.gangs)+'번째로 켜질 조명을 눌러 주세요 ('+linking.chosen.length+'/'+linking.gangs+')');
      if(linking.chosen.length)action('선택 지우기',()=>{linking.chosen.length=0;render();draw()});
      productRoutineActions(linking.sw);
      action('취소',cancelLink);
      return;
    }
    if(panel==='product'){
      const item=target,k=item.k;
      const product=M.products[k];
      if(product.modelCode){
        const category=product.catalogFamily||(product.washerStyle?'세탁기':'가전');
        show(product.salesName||category);
        if(!product.salesName)ProductCatalog.loadSalesName(product,category).then(name=>{
          if(name&&panel==='product'&&target===item&&!editMode)$('lifeTitle').textContent=name;
        });
      }else show(my&&isTV(item)&&item.deviceId?model.registeredAppliances().find(device=>device.id===item.deviceId)?.name||product.n:product.n);
      const kind=productKind(item);
      if(isSwitch(item)){
        const n=gangsOf(item),linked=linkedLights(item).length===n;
        show(product.salesName||(n+'구 스위치'),switchStatus(item));
        if(!readOnly){
          if(linked){
            const lights=linkedLights(item),turnOn=!lights.every(lampOn);
            action(turnOn?'연결 조명 모두 켜기':'연결 조명 모두 끄기',()=>{
              changePower(lights.map(light=>[light,turnOn]));setPanel('product');
            },true);
          }
          action(linked?'조명 다시 연결':'조명 연결',()=>beginLink(item),!linked);
        }
      }else if(!readOnly&&model.powerToggleKinds.has(kind)){
        powerButton(item,kind);
      }else if(!readOnly&&kind==='robot_vacuum'){
        const status=robotStatus(item);
        $('lifeDetail').textContent=status;
        const control=action(status==='대기'?'자동 청소':'충전대로 복귀',()=>{
          if(status==='청소 중')stopCleaning(item.id);
          else approachAppliance(item,'robot_vacuum',true);
          setPanel('product');
        },true);
        control.disabled=status==='복귀 중';
      }else if(!readOnly&&kind==='hub'){
        const lights=model.controlledLights(item,list().filter(o=>visible(o)));
        $('lifeDetail').textContent=lights.length?'연결 조명 '+lights.length+'개':'조명 스위치에 조명을 연결하면 루틴에서 사용할 수 있어요.';
      }else if(!readOnly&&kind==='fridge'){
        $('lifeDetail').textContent='전원 유지';
      }else if(!readOnly&&model.laundryKinds.has(kind)){
        $('lifeDetail').textContent='원격 시작은 본체에서 준비해 주세요.';
      }
      if(my&&!readOnly&&item.deviceId){
        const device=model.placedRoutineAppliances().find(d=>d.id===item.deviceId);
        if(device&&model.customOptions(device).length)action('이 가전으로 루틴 만들기',()=>personalEditor?.(null,{seedDevice:device.id}));
      }
      productRoutineActions(item);
      action('닫기',()=>tap(null));return;
    }
    if(space==='dream'&&room()==='C'&&list().some(o=>o.exhibit)){
      show('현관 투존 · 가전 전시','제품을 눌러 살펴보거나 배치 편집에서 돌려 보세요.');return;
    }
    show(my?'마이룸':'드림룸',list().some(o=>isTV(o)&&visible(o))?'방 안의 TV를 눌러 보세요.':
      my?'배치 편집에서 등록 가전을 놓아 보세요.':'가전을 촬영하거나 인벤토리에서 골라 방에 놓아 보세요.');
  }
  async function enter(){
    if(my&&!readOnly){
      if(accountSnapshot&&!params.has('homePreview'))watchMiniature();
      ({matchesProduct:matchFamily}=await import('./dream-dex.mjs'));
      if(accountSnapshot&&!params.has('homePreview')&&location.pathname==='/editor'){
        const {watchHome}=await import('./routine-location.mjs');
        syncHomeWatch=watchHome({owner:accountSnapshot.user.id,records:()=>model.state.savedRoutines,
          onPause:()=>{pendingLocationRuns=[]},onCrossing:event=>{
            pendingLocationRuns=model.state.savedRoutines.filter(r=>r.condition?.event===event)
              .map(({templateId,anchorId})=>({templateId,anchorId,event}));
            runNextLocationRoutine();
          }});
        document.addEventListener('close',()=>queueMicrotask(runNextLocationRoutine),true);
      }
      ({friendSettings:renderFriendSettings}=await import('./routine-templates.mjs'));
      const {createPersonalEditor}=await import('./dex-personal.mjs');
      personalEditor=createPersonalEditor({model,member:accountSnapshot,notice,afterSave:(record,equipped)=>{
        revealSavedRoutine=record.templateId;setPanel('manageRoutines');notice(record.name+(equipped?' · 마이룸에 장착됨':' · 내 루틴에 저장됨'));
      }});
    }
    if(space==='dream'&&!readOnly&&!params.has('homePreview')){
      if(!compareWashers){
        previewScript??=await import('./dream-preview-script.mjs');
        dexView=(await import('./dream-dex-view.mjs')).createDexView(model,accountSnapshot,
          id=>location.assign(inventoryUrl('my',{dexCard:id})),
          (id,details)=>earnRoutineExperience('read',id,{details}),previewDreamRoutine,()=>{
            renderRoomChrome();window.dispatchEvent(new Event('miniroom-wallet-changed'));
          });
        renderRoomChrome();
      }
      // A placement deep link can be confirmed before the first weather check finishes.
      if(accountSnapshot&&dexView)await refreshDexProgress();
      if(params.has('dex'))dexView?.open(params.get('dex'));
      const retry=()=>{if(!document.hidden)checkDiscoveries()};
      $('view').addEventListener('room-environment',retry);
      document.addEventListener('visibilitychange',retry);
      const timer=setInterval(retry,60000);
      window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
    }
    const account=$('account-data');
    if(!readOnly&&params.get('homePreview')!=='1'){
      const user=account&&JSON.parse(account.textContent).user;
      $('personalRoomName').textContent=user?user.nickname+'의 미니룸':'내 미니룸';
      $('roomHomeLink').href='/miniroom/home?space='+space;
      const inventory=new URL(route(space));inventory.pathname='/inventory';
      $('sideInventory').href=inventory.href;
      let walletVersion=0;
      function refreshWallet(){
        const version=++walletVersion;
        friendWallet=fetch('/api/members/wallet',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(w=>{
          if(!w||version!==walletVersion)return [];
          $('roomLevel').textContent='LV.'+w.level;$('roomPointsValue').textContent=w.points;$('roomPoints').setAttribute('aria-label','상점 열기 · 보유 '+w.points+'코인');
          $('roomXp').value=w.level>=99?10:w.xp%10;$('roomXpText').textContent=w.level>=99?'MAX':w.xp%10+'/10';
          return w.coupons||[];
        }).catch(()=>[]);
      }
      if(user){
        window.addEventListener('miniroom-collection-saved',refreshWallet);
        window.addEventListener('miniroom-wallet-changed',refreshWallet);
        window.addEventListener('miniroom-first-placement',()=>{
          notice('첫 가전 배치 +3 EXP · 300코인');
          if(space==='dream'&&dexView)offerFirstRoutine();
        });
        refreshWallet();
        if(space==='dream'){
          const refreshEquippedXp=()=>{
            const refs=model.state.equippedRoutines?.dream;
            if(!document.hidden&&(Array.isArray(refs)?refs.length:refs))refreshWallet();
          };
          const timer=setInterval(refreshEquippedXp,60000);
          document.addEventListener('visibilitychange',refreshEquippedXp);
          window.addEventListener('pagehide',()=>{
            clearInterval(timer);document.removeEventListener('visibilitychange',refreshEquippedXp);
          },{once:true});
        }
      }
    }
    $('washerComparison').hidden=compareWashers;
    if(menu){$('view').tabIndex=-1;$('view').setAttribute('aria-label','드림룸 미리보기')}
    if(friend)$('view').setAttribute('aria-label',compareWashers?'세탁기 비교. 제품을 탭하거나 방향키로 선택하고 Enter로 모델 정보를 확인하세요.':'예시 친구 방. 소파를 누르거나 방향키로 선택한 뒤 Enter로 루틴을 열 수 있어요.');
    if(model.observing){
      if(menu)$('dreamLink').addEventListener('click',()=>log('miniroom_open'));
      $('observationFile').hidden=false;
      $('observationFile').onclick=()=>{try{model.exportObservation()}catch{notice('관찰 기록을 내려받을 수 없어요.')}};
    }
    reducedMotion.addEventListener('change',()=>{
      if(reducedMotion.matches)walking=false;
      if(playback||reaction||poweredScreen){render();draw();if(!still())animate()}
    });
    document.addEventListener('inventory-return',renderRoomChrome);
    $('routineBagButton').onclick=openPlacementInventory;
    const shop=$('decorShop'),status=$('shopNotice'),submit=$('shopSubmit');
    const filter=$('shopFilter');
    const furnitureGroups=[...new Set(RoomShop.inventoryFurniture.map(k=>RoomShop.goods[k].category))];
    const filterDialog=$('shopFilterDialog'),choices=$('shopFilterChoices');
    const selectedGroups={decor:new Set(),finish:new Set()};
    filter.onclick=()=>{
      const groups=shopTab==='finish'?['벽지','바닥']:furnitureGroups;
      choices.replaceChildren(...groups.map(group=>{
        const label=document.createElement('label'),input=document.createElement('input');
        input.type='checkbox';input.value=group;input.checked=selectedGroups[shopTab].has(group);
        label.append(input,group);return label;
      }));
      filterDialog.showModal();
      (choices.querySelector('input:checked') || choices.querySelector('input'))?.focus();
    };
    $('shopFilterReset').onclick=()=>{
      for(const input of choices.querySelectorAll('input'))input.checked=false;
    };
    $('shopFilterCancel').onclick=()=>filterDialog.close();
    $('shopFilterApply').onclick=()=>{
      selectedGroups[shopTab]=new Set(Array.from(choices.querySelectorAll('input:checked'),input=>input.value));
      filterDialog.close();showShop(shopTab);
    };
    let shopTab='decor',processing=false;
    const pendingKey='miniroom.trade.'+accountSnapshot?.user.id;
    const pendingTrade=()=>accountSnapshot&&JSON.parse(sessionStorage.getItem(pendingKey)||'null');
    const gallery=$('shopGallery'),confirm=$('shopConfirm');
    const offerRow=document.createElement('li');
    offerRow.className='shop-offer';
    let offerButton=null,offerScroll=0,offerVersion=0;
    function hideOffer(){
      confirm.hidden=true;
      offerButton?.setAttribute('aria-expanded','false');
      offerButton=null;
      gallery.before(confirm);offerRow.remove();
    }
    function placeOffer(item){
      hideOffer();
      const cards=Array.from(gallery.children),idx=cards.findIndex(card=>card.dataset.sku===item);
      if(idx>=0){
        const card=cards[idx];
        const end=shopTab!=='sale'&&idx%2===0&&cards[idx+1]?cards[idx+1]:card;
        end.after(offerRow);offerRow.append(confirm);
        offerButton=card.querySelector('button');
        offerButton.setAttribute('aria-expanded','true');
      }
      confirm.hidden=false;
    }
    function resetQuantity(){
      offerVersion++;
      $('shopQuantity').hidden=true;$('shopTotal').hidden=true;
      submit.disabled=false;
    }
    async function chooseQuantity(request,price,saleLimit){
      const version=offerVersion,input=$('shopCount'),minus=$('shopMinus'),plus=$('shopPlus');
      const limit=$('shopLimit'),total=$('shopTotal');
      const sale=request.kind==='sell',unit=sale?'대':'개';
      $('shopCountLabel').textContent=sale?'판매 수량':'구매 수량';
      $('shopQuantity').hidden=false;total.hidden=false;
      input.value='1';input.disabled=true;minus.disabled=true;plus.disabled=true;submit.disabled=true;
      total.textContent='';limit.textContent='';
      try{
        let max=saleLimit;
        if(!sale){
          limit.textContent='구매 가능 수량 확인 중…';
          const response=await fetch('/api/members/wallet',{cache:'no-store'});
          if(!response.ok)throw Error();
          const {points}=await response.json();
          if(version!==offerVersion)return;
          max=Math.max(0,Math.floor(points/price));
        }
        input.max=String(max);input.disabled=max===0;
        limit.textContent=sale?'최대 '+max+'대 판매 가능':max?'최대 '+max+'개 구매 가능':'포인트가 부족해요.';
        function update(){
          const count=input.valueAsNumber,valid=Number.isSafeInteger(count)&&count>=1&&count<=max;
          minus.disabled=!(count>1);plus.disabled=!(count<max);submit.disabled=!valid;
          total.textContent=valid?(sale?'받을 포인트 ':'합계 ')+(price*count)+'P':max?'1~'+max+unit+'를 선택해 주세요.':'';
          request.quantity=valid?count:0;
        }
        input.oninput=update;
        minus.onclick=()=>{input.stepDown();update()};
        plus.onclick=()=>{input.stepUp();update()};
        update();
      }catch{
        if(version===offerVersion)limit.textContent='잔액을 확인하지 못했어요. 취소 후 다시 시도해 주세요.';
      }
    }
    function drawOffer(kind,item,name,price,saleLimit){
      if(!accountSnapshot){status.textContent='로그인한 내 방에서 거래할 수 있어요.';return}
      if(processing)return;
      const pending=pendingTrade();
      if(pending){resumeTrade(pending);return}
      offerScroll=shop.scrollTop;
      resetQuantity();
      const ticket=transactionId();
      const request={kind,item,ticket,owner:accountSnapshot.user.id};
      placeOffer(item);
      const detail=kind==='sell'?'1대당 '+price+'P':price+'P 사용';
      $('shopPrompt').textContent=name+' · '+detail;
      submit.textContent=kind==='buy'?'구매 확정':'판매';
      if(kind==='sell')$('shopCancel').before(submit);else $('shopCancel').after(submit);
      submit.onclick=()=>sendTrade({...request});
      if(kind==='sell'||RoomShop.goods[item]?.w)chooseQuantity(request,price,saleLimit);
      $('shopConfirm').scrollIntoView({block:'nearest'});$('shopCancel').focus({preventScroll:true});
    }
    function resumeTrade(request){
      resetQuantity();
      if(my&&request.kind==='sell'){status.textContent='드림룸 상점에서 이전 판매 결과를 확인해 주세요.';return}
      placeOffer(request.item);$('shopPrompt').textContent='이전 거래의 처리 결과를 확인해 주세요.';
      submit.textContent='거래 다시 확인';submit.onclick=()=>sendTrade(request);
    }
    function reloadShop(message){
      sessionStorage.setItem(pendingKey+'.notice',message);
      const url=new URL(location.href);
      url.searchParams.set('homeAction','shop');url.searchParams.set('shopTab',shopTab);url.searchParams.set('room',room());
      if(document.documentElement.dataset.shopEntry){
        history.replaceState(history.state,'',url);location.reload();
      }else location.replace(url);
    }
    async function sendTrade(request){
      if(processing)return;
      processing=true;$('shopQuantity').disabled=true;submit.disabled=true;$('shopCancel').disabled=true;
      try{
        await roomStorage.whenSynced();
        sessionStorage.setItem(pendingKey,JSON.stringify(request));
        const response=await fetch('/api/members/trade',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},body:JSON.stringify(request)});
        const result=await response.json();
        if(!response.ok){
          if(response.status<500){sessionStorage.removeItem(pendingKey);hideOffer()}
          if(result.code==='already-owned'){
            reloadShop('이미 구매한 상품이에요.');return;
          }
          if(request.kind==='sell'&&['collection-missing','last-unit','stock-in-use','stock-insufficient','item-unlisted'].includes(result.code)){
            reloadShop(result.error);return;
          }
          throw Error(result.error||'거래를 확인하지 못했어요.');
        }
        sessionStorage.removeItem(pendingKey);
        if(request.kind==='sell'){reloadShop(result.points+'P를 받고 판매했어요.');return}
        accountSnapshot.decorQuantities=result.decorQuantities;
        purchasedDecor.clear();
        for(const key of Object.keys(result.decorQuantities))purchasedDecor.add(key);
        processing=false;
        showShop(shopTab,gallery.querySelectorAll('[data-sku]').length);
        status.textContent='구매했어요.';
        shop.scrollTop=offerScroll;
        $('shopGallery').querySelector('[data-sku="'+CSS.escape(request.item)+'"] button:enabled')?.focus({preventScroll:true});
        window.dispatchEvent(new Event('miniroom-wallet-changed'));
      }catch(e){
        status.textContent=e.message;if(pendingTrade())resumeTrade(request);
      }finally{processing=false;$('shopQuantity').disabled=false;submit.disabled=false;$('shopCancel').disabled=false}
    }
    $('shopCancel').onclick=()=>{const button=offerButton;resetQuantity();hideOffer();button?.focus({preventScroll:true})};
    shop.addEventListener('cancel',e=>{if(processing)e.preventDefault()});
    function showShop(tab,visibleCount=24){
      if(processing)return;
      resetQuantity();
      if(my&&tab==='sale')tab='decor';
      shop.querySelector('[data-shop=sale]').hidden=my;
      shopTab=tab;const sale=tab==='sale',finish=tab==='finish';
      const groups=selectedGroups[tab];
      $('shopSubnav').hidden=sale;
      if(groups){
        filter.textContent=groups.size?'필터 '+groups.size:'필터';
        filter.setAttribute('aria-label',groups.size?'필터 '+groups.size+'개 선택, '+[...groups].join(', '):'필터, 전체 상품');
      }
      hideOffer();
      for(const button of shop.querySelectorAll('[data-shop]'))button.setAttribute('aria-pressed',String(button.dataset.shop===tab||(button.dataset.shop==='goods'&&!sale)));
      const dreamStock=sale?stored('lg-miniroom.state'):null;
      const placements=sale?model.placedCounts(stored('dotroom')?.layouts):null;
      const duplicateKeys=new Map();
      if(sale)for(const item of dreamStock?.collection||[]){
        const key=model.stockKey(item);
        if(duplicateKeys.has(key)||model.ownedCount(dreamStock,key)<2)continue;
        const displayKey=model.isCollectibleProduct(item)?item:
          key.startsWith('catalog:washer:')&&ProductCatalog.matchModel('세탁기',key.slice('catalog:washer:'.length));
        if(displayKey&&!ProductCatalog.heldSale(displayKey))duplicateKeys.set(key,displayKey);
      }
      const keys=sale?[...duplicateKeys.values()]:
        RoomShop.listings.buy.filter(k=>{
          const info=RoomShop.goods[k];
          if(!info)return k==='retro-set'&&!finish&&!groups.size;
          const surface=['벽지','바닥'].includes(info.category);
          return surface===finish&&(!groups.size||groups.has(info.category));
        });
      status.textContent=keys.length?'':'등록된 상품이 없어요.';
      if(sale){
        status.textContent=keys.length?'중복 수집한 가전 '+keys.length+'종 · 모델마다 한 대는 보관해요.':
          '같은 모델을 두 대 이상 수집하면 여기에 표시돼요.';
      }
      if(keys.length&&!accountSnapshot)status.textContent='로그인 후 거래 가능';
      gallery.dataset.tab=tab;gallery.replaceChildren();
      function card(key){
        const bundle=key==='retro-set',info=bundle?RoomShop.set:RoomShop.goods[key];
        const sprite=bundle?info.items[0]:key;
        const item=M.products[sprite]||ProductCatalog.restore(M.products,sprite);
        if(!finish&&!item)return;
        const name=sale?ProductCatalog.listTitle(key,item.n):info.name;
        const price=sale?RoomShop.salePrice(key):info.price;
        const row=document.createElement('li'),pic=document.createElement('canvas');
        pic.width=48;pic.height=42;pic.setAttribute('aria-hidden','true');
        if(finish)pic.getContext('2d').drawImage(M.surfaceTexture(key),0,0,pic.width,pic.height);
        else M.thumbnail(pic,sprite,tone());
        const button=document.createElement('button');
        const owned=!sale&&!bundle&&purchasedDecor.has(key);
        const partial=bundle&&info.items.some(k=>purchasedDecor.has(k));
        const ownedUnits=sale?model.ownedCount(dreamStock,key):0;
        const placedUnits=sale?(placements.get(model.stockKey(key))||0):0;
        const saleLimit=Math.max(0,ownedUnits-Math.max(1,placedUnits));
        const inUse=sale&&saleLimit===0;
        if(sale){
          button.className='shop-purchase';
          button.textContent=inUse?'수납 후 판매':'판매 +'+price+'P';
        }else{
          button.className='shop-purchase';
          button.textContent=owned&&finish?'구매 완료':partial?'보유 상품 포함':'구매';
        }
        button.disabled=partial||inUse||!accountSnapshot||(finish&&owned);
        row.className='shop-card';
        row.dataset.sku=key;
        button.setAttribute('aria-controls','shopConfirm');button.setAttribute('aria-expanded','false');
        button.onclick=()=>drawOffer(sale?'sell':'buy',key,name,price,saleLimit);
        const title=document.createElement('span');
        row.append(pic,title);
        if(sale){
          title.className='sale-details';
          const product=document.createElement('strong');product.textContent=name;
          title.append(product);
          const code=ProductCatalog.spriteModel(key)?.model;
          if(code&&!name.includes(code)){
            const modelCode=document.createElement('span');modelCode.textContent=code;
            title.append(modelCode);
          }
          const stock=document.createElement('small');
          stock.textContent='보유 '+ownedUnits+'대 · 판매 가능 '+saleLimit+'대';
          title.append(stock);
        }else{
          title.textContent=name;
          const amount=document.createElement('small');amount.textContent=price+'P';row.append(amount);
        }
        row.append(button);
        if(bundle){const detail=document.createElement('small');detail.textContent=info.items.map(k=>RoomShop.goods[k].name).join(' · ')+' (380P → 350P)';row.append(detail)}
        gallery.append(row);
      }
      let shown=0;
      function more(){keys.slice(shown,shown+24).forEach(card);shown+=24;$('shopMore').hidden=shown>=keys.length}
      $('shopMore').onclick=more;
      do{more()}while(shown<visibleCount&&shown<keys.length);
      if(pendingTrade())resumeTrade(pendingTrade());
    }
    function openShop(tab='decor'){showShop(tab);shop.removeAttribute('aria-busy');if(!shop.open)shop.show()}
    if((space==='dream'||my)&&!readOnly&&location.pathname==='/editor'){
      $('roomPoints').onclick=event=>{
        if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
        event.preventDefault();openShop();
      };
      if($('roomPoints').dataset.openShop==='pending'){
        delete $('roomPoints').dataset.openShop;
        openShop();
      }
    }
    for(const button of $('decorShop').querySelectorAll('[data-shop]'))button.onclick=()=>showShop(button.dataset.shop==='goods'?'decor':button.dataset.shop);
    $('bookConfirm').onclick=()=>$('routineBag').close();
    if($('scanDream')&&!readOnly){
      $('scanDream').addEventListener('click',askForCameraTap);
      $('scanDream').disabled=false;
    }
    $('bagGroupBack').onclick=()=>navigateBag(bagFilter,'');
    $('routineBag').addEventListener('cancel',event=>{
      if(!bagGroup)return;
      event.preventDefault();navigateBag(bagFilter,'');
    });
    for(const b of $('applianceScope').children)b.onclick=()=>{
      applianceScope=b.dataset.scope;bagGroups.delete('appliance');bagPages.clear();navigateBag('appliance','');
    };
    for(const b of $('furnitureScope').children)b.onclick=()=>{
      furnitureScope=b.dataset.kind;showBagItems('furniture');$('bagItems').scrollTop=0;
    };
    $('inventoryDexOpen').onclick=showDex;
    $('retryDexProgress').onclick=refreshDexProgress;
    for(const b of $('routineScope').children)b.onclick=()=>chooseRoutineMode(b.dataset.mode);
    for(const b of $('bagFilters').querySelectorAll('button'))b.onclick=()=>navigateBag(b.dataset.bag,bagGroups.get(b.dataset.bag)||'');
    $('editMode').onclick=()=>{if($('menu').open)$('menu').close();editMode?saveEditing():toggleEdit()};
    $('libraryButton').onclick=()=>{if($('menu').open)$('menu').close();openLibrary()};
    $('myRoomRoutines').onclick=()=>{$('menu').close();setPanel('manageRoutines')};
    window.addEventListener('storage',e=>{
      const suffix=sample?'':'.'+model.homeSource;
      if(!friend&&(e.key==='lg-miniroom.state'+suffix||e.key===(my?'lg-miniroom.dot.my'+suffix:'dotroom')||e.key===null))location.reload();
    });
    if(my&&params.has('dexCard')){
      const url=new URL(location.href);url.searchParams.delete('dexCard');history.replaceState(history.state,'',url);
      await personalEditor(params.get('dexCard'),{quick:true});
    }
    if(my&&(params.has('inventoryImport')))openShelfAdd();
    if(history.state?.dotMovie)history.replaceState(null,'');
    if(my&&params.has('friendImport'))void loadFriendCopy(params.get('friendImport'));
    if(my&&!readOnly&&params.has('routineIntent')){
      const url=new URL(location.href),token=params.get('routineIntent');
      url.searchParams.delete('routineIntent');history.replaceState(history.state,'',url);
      const raw=sessionStorage.getItem(runIntentKey);
      sessionStorage.removeItem(runIntentKey);
      let request;
      try{request=JSON.parse(raw)}catch{}
      const record=token&&request?.intent===token&&model.state.savedRoutines.find(r=>
        r.templateId===request.templateId&&r.anchorId===request.anchorId);
      if(record&&['run','edit'].includes(request.kind))actOnSavedRoutine(record,request.kind);
      else notice('내 루틴에서 다시 선택해 주세요.');
    }
    if(my&&params.has('inventoryRun')){
      const id=params.get('inventoryRun'),url=new URL(location.href);
      url.searchParams.delete('inventoryRun');history.replaceState(history.state,'',url);
      const record=model.state.savedRoutines.find(r=>r.custom&&r.templateId===id);
      const requested=sessionStorage.getItem(runIntentKey)===id;sessionStorage.removeItem(runIntentKey);
      if(record&&hasHome()){
        returnToBag=customReady(record);
        if(requested)runSaved(record,'idle');else runCustom(record,'idle');
      }
      else{openBag();notice('이 계정에서 저장한 루틴을 확인해 주세요.')}
    }
    if(!readOnly&&params.has('placeItem')){
      const k=params.get('placeItem'),id=params.get('deviceId');
      const unit=my?model.inventoryAppliances(model.registeredAppliances()).find(d=>d.id===id&&d.k===k):{k};
      const clean=new URL(location.href);
      for(const key of ['placeItem','deviceId','product'])clean.searchParams.delete(key);
      history.replaceState(history.state,'',clean);
      if(unit&&M.products[k]&&canAdd(k,id))startBagPlacement(unit,()=>{if(!editMode)toggleEdit()});
      else notice('이 방에 놓을 수 있는 수량이 없어요.');
    }
    if(!readOnly&&(location.pathname==='/shop'||params.has('homeAction'))){
      const action=location.pathname==='/shop'?'shop':params.get('homeAction'),key=params.get('product');
      const clean=new URL(location.href);clean.searchParams.delete('homeAction');clean.searchParams.delete('product');clean.searchParams.delete('deviceId');history.replaceState(history.state,'',clean);
      if(action==='scan'&&space==='dream')askForCameraTap();
      if(action==='search'&&space==='dream')searchWithoutCamera();
      if(action==='scanPhoto'&&space==='dream')void takeHandoffPhoto().then(file=>file?scanInFrame(file):openScanner());
      if(action==='shop'){
        if(document.documentElement.dataset.shopEntry){
          document.documentElement.dataset.shopEntry='ready';
          shop.querySelectorAll('nav, #shopSubnav').forEach(el=>el.inert=false);
          shop.removeAttribute('aria-busy');
        }
        openShop(['sale','finish'].includes(params.get('shopTab'))?params.get('shopTab'):'decor');
        const message=sessionStorage.getItem(pendingKey+'.notice');
        if(message){status.textContent=message;sessionStorage.removeItem(pendingKey+'.notice')}
      }
      if(action==='equipped'){if(my)setPanel('manageRoutines');else dexView?.openEquipped()}
      if(action==='registered'&&my)openLibrary();
      if(action==='device'&&my)showRegistered(params.get('deviceId'));
      if(action==='products'&&!inventoryLanding)openProductInventory(key);
    }
    if(!readOnly&&(inventoryLanding||params.get('inventory')==='1')){
      const url=new URL(location.href);url.searchParams.delete('inventory');history.replaceState(history.state,'',url);
      $('bagFilters').inert=false;
      $('routineBag').removeAttribute('aria-busy');
      const requested=params.get('savedRoutine');
      if(params.get('book')==='1'){
        routineMode='book';openBag('routine');
      }else if(requested){
        routineMode='mine';openBag('routine');
        $('savedRoutineList').querySelector('[data-routine-id="'+CSS.escape(requested)+'"] button')?.focus();
      }else openProductInventory(params.get('product'));
      if(location.pathname==='/inventory')document.documentElement.dataset.inventoryEntry='ready';
    }
    if((my&&(params.has('modelCode')||params.get('camera')==='register'))||(space==='dream'&&params.get('camera')==='collect')){
      showCameraLanding();
      try{
        const directSearch=space==='dream'&&params.get('lgcam')==='search';
        if(directSearch){$('library').close();void openCorrection()}
        else await receiveCameraRecord(model.readCameraResult(params));
      }catch(error){showCameraError(error)}
      finally{
        const clean=new URL(location.href);
        for(const field of [...clean.searchParams.keys()]){
          if(!['space','app','observe','room'].includes(field))clean.searchParams.delete(field);
        }
        history.replaceState(history.state,'',clean);
      }
    }
    if(model.storageMessage)notice(model.storageMessage);
    window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
  }
  const interactive=o=>!menu&&(isAppliance(o.k)||isSwitch(o)||isClock(o)||((directInteractions||linking)&&isLamp(o))||!!M.restKind(o));
  return {previewEquipped,previewFriendMyRoom,checkDiscoveries,isLamp,isSwitch,queueSwitchLink:queueLink,switchBlocked,enter,saveEditing,openPlacementInventory,registeredReplacement,visible,allowed,owned,get grantedFurniture(){return furnitureEntries().map(d=>d.k)},unitSummary,isAppliance,bindUnit,interactive,identifyDevices,positionScanMarker,editing:()=>editMode,frame,tap,
    ownedBedding:listOwnedBedding,idle:()=>panel==='idle'&&!menu&&!playback,canAdd,canRestore,reset};
}

function createPhotoPicker({$,showProducts,isCollectible,recognizePhoto,provider}){
  const dialog=$('library'),input=$('photoInput'),preview=$('photoPreview');
  const mode=$('photoMode'),manual=$('photoManual'),retry=$('photoRetry'),status=$('libraryStatus');
  let file=null,url=null,decoded=false,request=null,outcome='not_requested',candidates=[];

  function stop(){
    if(request){
      clearTimeout(request.timer);
      request.controller.abort();
      request=null;
    }
  }
  function reset(clearInput=true){
    stop();
    if(url)URL.revokeObjectURL(url);
    file=url=null;decoded=false;outcome='not_requested';candidates=[];
    if(clearInput)input.value='';
    preview.removeAttribute('src');preview.hidden=true;
    mode.value='manual';manual.hidden=true;retry.hidden=true;
  }
  function useCatalog(){
    stop();mode.value='manual';manual.hidden=true;retry.hidden=true;
    showProducts();status.textContent='카탈로그에서 사진 속 제품을 직접 선택하세요.';
  }
  function fallback(reason){
    outcome=reason;candidates=[];manual.hidden=true;retry.hidden=false;
    showProducts();
    status.textContent={
      no_match:'일치하는 제품이 없어요.',
      error:'후보를 불러오지 못했어요.',
      timeout:'후보 응답이 늦어지고 있어요.'
    }[reason]+' 다시 시도하거나 아래 목록에서 직접 선택하세요.';
  }
  async function run(){
    stop();
    if(!file||!decoded||!dialog.open)return;
    if(mode.value==='manual'){useCatalog();return}
    const current={controller:new AbortController()};
    request=current;outcome='pending';candidates=[];
    current.timer=setTimeout(()=>{
      if(request!==current||!dialog.open)return;
      stop();fallback('timeout');
    },8000);
    manual.hidden=false;retry.hidden=true;showProducts([]);
    status.textContent='예시 후보를 불러오는 중이에요.';
    try{
      const keys=await recognizePhoto(file,{example:mode.value,signal:current.controller.signal});
      if(request!==current||!dialog.open)return;
      if(!Array.isArray(keys))throw Error('후보 목록 형식 오류');
      candidates=[...new Set(keys.filter(isCollectible))];
      if(!candidates.length){fallback('no_match');return}
      outcome=candidates.length===1?'single':'multiple';
      showProducts(candidates);
      status.textContent=candidates.length===1?'예시 후보 1개예요. 사진 속 제품과 맞으면 수집하세요.':
        '예시 후보 '+candidates.length+'개 중 사진과 일치하는 제품을 선택하세요.';
      $('libraryItems').firstElementChild?.scrollIntoView({block:'nearest'});
    }catch{
      if(request===current&&dialog.open)fallback('error');
    }finally{
      clearTimeout(current.timer);
      if(request===current)request=null;
    }
  }

  input.onchange=async()=>{
    const selected=input.files[0];
    if(!selected)return;
    const example=mode.value;
    reset(false);mode.value=example;showProducts();status.textContent='';
    if(selected.type&&!selected.type.startsWith('image/')){
      status.textContent='이미지 파일을 선택하거나 카탈로그에서 수집하세요.';return;
    }
    file=selected;url=URL.createObjectURL(file);
    const currentURL=url;
    preview.src=url;preview.hidden=false;
    try{await preview.decode()}catch{
      if(url===currentURL&&dialog.open){
        reset();status.textContent='이 사진을 열 수 없어요. 다른 사진이나 카탈로그를 선택하세요.';
      }
      return;
    }
    if(url!==currentURL||!dialog.open)return;
    decoded=true;run();
  };
  mode.onchange=run;manual.onclick=useCatalog;retry.onclick=run;
  dialog.addEventListener('close',()=>{if(!dialog.open)reset()});

  function selection(key){
    if(!file)return null;
    if(outcome==='not_requested')return {decision:'manual'};
    const decision=candidates.length?(candidates.includes(key)?'confirmed':'corrected'):'manual';
    return {provider,outcome,decision};
  }
  return {reset,selection};
}
