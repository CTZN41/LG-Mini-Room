// Both visit layouts use the same published routines, device matching and import flow.
function createVisitorRoutineBook({api, myId, currentRoom, prepareDevices, onCount, onImport, report}) {
  const $=id=>document.getElementById(id);
  const host=document.createElement('div');
  host.className='social visit-routine-dialogs';
  host.innerHTML=`<dialog id="friendBook" aria-labelledby="bookTitle"><header><h2 id="bookTitle"></h2><small id="bookCount"></small><button data-close aria-label="닫기" class="icon-cross">×</button></header><div id="recipeGrid"></div></dialog>
<dialog id="recipeDetail" aria-labelledby="detailTitle"><header><span id="detailSymbol" aria-hidden="true"></span><h2 id="detailTitle"></h2><button data-close aria-label="상세 닫기" class="icon-cross">×</button></header><h3>이 루틴에 쓰이는 가전 <small id="detailCount"></small></h3><ul id="steps"></ul><div id="publicTiming"></div><footer id="detailActions"></footer><p role="status" id="detailStatus"></p></dialog>
<dialog id="couponDialog" aria-labelledby="couponTitle"><h2 id="couponTitle">할인 쿠폰</h2><p id="couponMessage"></p><p>할인율 미정</p><div id="couponNext"></div><button data-close>확인</button></dialog>`;
  document.body.append(host);
  function element(tag,text){const node=document.createElement(tag);node.textContent=text;return node}
  function link(label,href){const node=element('a',label);node.href=href;return node}
  function button(label,fn){const b=element('button',label);b.type='button';b.onclick=()=>Promise.resolve().then(fn).catch(report);return b}
  function matchLink(copy){
    return link(copy.name+' · 내 기기에 맞추기','/editor?'+new URLSearchParams({space:'my',friendImport:copy.id,equipCopy:'1',app:'thinq'}));
  }
  async function myOperations(){
    try{
      await prepareDevices();
      await ProductCatalog.loadModels();
      const model=await import('/state.js'),home=await model.inventoryHome();
      const {matchesProduct}=await import('/dream-dex.mjs');
      const placedIds=new Set((home.placed||[]).map(item=>item.deviceId));
      return home.registered.filter(unit=>placedIds.has(unit.id)).map(unit=>{
        ProductCatalog.restore(DotScene.products,unit.k);
        const options=model.customOptions(unit);
        return {unit,matches:family=>matchesProduct(unit,family),kinds:new Set(options.map(op=>op.kind)),operations:new Set(options.map(op=>op.actionId))};
      });
    }catch{return null}
  }
  function compatibility(recipe,units){
    const remaining=units?.slice();
    const result=[];
    for(const step of recipe.steps){
      const index=remaining?.findIndex(d=>step.family?d.matches(step.family):(step.operation==='air-on'||step.operation==='purifier-on'?d.kinds.has(step.kind):d.operations.has(step.operation)));
      result.push(remaining?(index>=0?remaining.splice(index,1)[0].unit:false):null);
    }
    return result;
  }
  function dismiss(dialog){if(dialog.open)dialog.close()}
  for(const dialog of [$('friendBook'),$('recipeDetail'),$('couponDialog')]){
    dialog.querySelector('[data-close]').onclick=()=>dialog.close();
    dialog.addEventListener('click',event=>{
      const r=dialog.getBoundingClientRect();
      if(event.target===dialog&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom))dialog.close();
    });
  }
  const stepIcons={'tv-on':'📺','light-dim':'💡','light-off':'🌙','air-cool':'❄️','air-clean':'🌀','air-quiet':'🌀','wash-normal':'🧺','style-refresh':'👔','robot-clean':'🧹'};
  function routineSymbol(step,iconChoice){
    const icon=element('span',iconChoice||stepIcons[step?.operation]||'✦');
    icon.className='routine-symbol';icon.setAttribute('aria-hidden','true');return icon;
  }
  async function showDetail(room,recipe,units){
    const {friendSettings,routineProduct}=await import('/routine-templates.mjs');
    if(currentRoom()!==room)return;
    const matching=compatibility(recipe,units);
    $('publicTiming').replaceChildren(...(recipe.share?[friendSettings(recipe,room.owner.nickname)]:[]));
    $('detailTitle').textContent=recipe.name;$('detailStatus').textContent='';
    $('detailSymbol').replaceChildren(routineSymbol(recipe.steps[0],recipe.icon));
    $('detailCount').textContent=!recipe.share?'발견한 루틴':units?matching.filter(Boolean).length+'/'+recipe.steps.length+' 보유':'내 기기 확인 대기';
    const placed=recipe.placedProducts;
    if(placed)await prepareDevices().then(()=>ProductCatalog.loadModels()).catch(()=>{});
    const canDraw=typeof DotScene!=='undefined'&&typeof ProductCatalog!=='undefined';
    if(currentRoom()!==room)return;
    function thumbnail(li,key,step){
      if(key&&canDraw){
        ProductCatalog.restore(DotScene.products,key);
        if(DotScene.products[key]){
          const pic=document.createElement('canvas');pic.width=pic.height=48;
          DotScene.thumbnail(pic,key,'pink');li.append(pic);return;
        }
      }
      li.append(routineSymbol(step));
    }
    const rows=placed?placed.map(product=>({family:product.family,key:product.key,
      step:recipe.steps.find(candidate=>candidate.family===product.family)})):
      recipe.steps.map((step,index)=>({step,family:step.family,unit:matching[index],key:matching[index]?.k}));
    $('steps').replaceChildren(...rows.map(({family,key,step,unit})=>{
      const li=element('li',''),info=element('div','');
      if(recipe.share)li.dataset.available=unit===null?'unknown':unit?'yes':'no';
      thumbnail(li,key,step);
      const item=key&&canDraw&&DotScene.products[key];
      info.append(element('strong',routineProduct({family,kind:step?.kind})),
        element('small',step?step.label+' · '+(step.required?'필수':'선택'):'발견 조건'));
      const modelCode=placed?(item?.modelCode||key.split(':').at(-1)):'';
      const label=name=>[name,modelCode].filter(Boolean).join(' · ');
      const productName=placed&&item?ProductCatalog.productTitle(key,item.salesName):unit?.name;
      if(productName||modelCode){
        const subtitle=element('small',label(productName));
        info.append(subtitle);
        if(placed&&item&&!productName)void ProductCatalog.loadSalesName(item,item.catalogFamily)
          .then(name=>{if(name)subtitle.textContent=label(name)});
      }
      li.append(info);
      if(recipe.share)li.append(element('span',unit===null?'확인 대기':unit?'마이룸에 배치됨':'배치된 가전 없음'));
      return li;
    }));
    $('detailActions').replaceChildren();
    if(room.space==='my'&&recipe.share&&room.owner.id!==myId()){
      const initialButtons=()=>Array.from($('detailActions').children).filter(b=>!b.disabled);
      let busy=false;
      async function keep(apply){
        if(busy)return;busy=true;
        const enabled=initialButtons();for(const b of enabled)b.disabled=true;
        try{
          const copy=await api('import',{source:room.owner.id,space:'my',share:recipe.share});
          const target=matchLink({...copy,name:recipe.name,sceneId:recipe.sceneId});
          const wallet=await api('wallet');
          await onImport(copy,target,wallet);
          dismiss($('recipeDetail'));dismiss($('friendBook'));
          const coupons=wallet.coupons.filter(c=>c.importId===copy.id);
          if(coupons.length){
            $('couponMessage').textContent=coupons.map(c=>c.family).join(' · ')+' 할인 쿠폰을 보관했어요.';
            const cards=coupons.filter(c=>c.product).map(c=>{
              const card=link(c.product.name,'/members#coupons'),img=new Image(44,44);
              img.alt='';img.src='/api/catalog/photo?'+new URLSearchParams({category:c.family,model:c.product.model});
              card.prepend(img);return card;
            });
            $('couponNext').replaceChildren(...cards,...(ready?[target]:[]),link('쿠폰 제품 보기','/members#coupons'));
            const dialog=$('couponDialog');
            let destination=null;
            dialog.returnValue='';
            dialog.querySelector('[data-close]').onclick=()=>dialog.close('confirm');
            for(const anchor of $('couponNext').querySelectorAll('a')){
              anchor.onclick=event=>{
                if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
                event.preventDefault();destination=anchor.href;dialog.close();
              };
            }
            dialog.addEventListener('close',()=>{
              if(apply&&dialog.returnValue==='confirm')destination=target.href;
              if(destination)QuestToast.go(destination,myId(),copy.quest);
              else QuestToast.show(copy.quest);
            },{once:true});
            dialog.showModal();
          }else if(apply){QuestToast.go(target.href,myId(),copy.quest);return}
          else QuestToast.show(copy.quest);
        }catch(e){$('detailStatus').textContent=e.message}
        finally{busy=false;for(const b of enabled)b.disabled=false}
      }
      const ready=matching.some(Boolean)&&matching.every((unit,i)=>!recipe.steps[i].required||unit);
      const configure=button('설정 후 장착',()=>keep(true));
      configure.disabled=!ready;
      $('detailActions').append(button('내 루틴에 가져오기',()=>keep(false)),configure);
      if(!ready)$('detailStatus').textContent='내 루틴에 보관하고, 필수 가전을 마이룸에 놓은 뒤 장착할 수 있어요.';
    }
    $('recipeDetail').showModal();
  }
  function roomRoutineLabel(space){return space==='my'?'설정한 루틴':'루틴 도감'}
  let bookRequest=0;
  async function openBook({equipped=false}={}){
    const room=currentRoom();if(!room)return;
    const dream=room.space==='dream';
    const label=equipped?'장착 루틴':roomRoutineLabel(room.space);
    $('bookTitle').textContent=room.owner.nickname+'의 '+label;
    $('friendBook').querySelector('[data-close]').setAttribute('aria-label',label+' 닫기');
    const sheet=$('friendBook');
    if(sheet.open)return;
    const request=++bookRequest;
    $('recipeGrid').textContent='루틴을 불러오는 중이에요.';
    $('bookCount').textContent='';
    sheet.showModal();
    const isCurrent=()=>currentRoom()===room && sheet.open && request===bookRequest;
    let published,units;
    try{
      [published,units]=await Promise.all([api('room?'+new URLSearchParams({id:room.owner.id,space:room.space})),dream?null:myOperations()]);
    }catch(error){
      if(isCurrent())$('recipeGrid').textContent=error.message;
      return;
    }
    if(!isCurrent())return;
    const recipes=equipped?published.equippedRoutines:dream?published.discoveries:published.recipes;
    if(!equipped)onCount(room.space,recipes.length);
    $('bookCount').textContent=recipes.length+'개';
    $('recipeGrid').replaceChildren(...recipes.map(r=>{
      const b=button('',()=>showDetail(room,r,units));
      const ready=dream||compatibility(r,units).every((unit,i)=>!r.steps[i].required||unit);
      const name=element('span',r.name);
      name.className='orb-name';
      b.append(routineSymbol(r.steps[0],r.icon),name);
      b.className='orb';b.dataset.ready=String(ready);b.setAttribute('aria-label',r.name+' · '+(dream?'발견한 루틴':ready?'모두 가능':'기기 확인 필요'));return b;
    }));
    if(!recipes.length)$('recipeGrid').textContent=equipped?'아직 장착한 루틴이 없어요.':dream?'아직 발견한 루틴이 없어요.':'아직 설정한 루틴이 없어요.';
  }
  return {openBook, myOperations, showDetail};
}
