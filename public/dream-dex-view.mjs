import {activeCard,catalog,dreamCategory,lookupPlan,equippedRefs,dexProducts,dexTotal,evaluateSpan,localDexAwards,localDexKey,matchesProduct} from './dream-dex.mjs';

import {missingCardFamilies} from './dex-personal.mjs';

export function createDexView(model,member,register,onRead,preview,onEquipmentChange){
  const byId=new Map(catalog.map(p=>[p.id,p]));
  let cache=member?null:JSON.parse(localStorage.getItem(localDexKey)||'null');
  let earned=member?new Set():localDexAwards(cache),products=cache?.products||[],selected=null,filterItem=null,ready=!member;
  let read=new Set(cache?.read||[]);
  const reading=new Set();
  const dialog=document.getElementById('dreamDex'),roomButton=document.getElementById('dreamDexOpen');
  const content=dialog.querySelector('section'),title=dialog.querySelector('h2');
  function usesItem(p,item){return p.products.some(f=>matchesProduct(item,f))}
  function missingProducts(p,v){return [...p.products,...v.extra].filter(f=>!products.includes(f))}
  const conditions={
    morning:'6시부터 9시',day:'9시부터 17시',evening:'17시부터 20시',night:'20시부터 다음 날 6시',
    weekday:'평일',weekend:'주말',rain:'비 오는 날',snowOrMixed:'눈이나 진눈깨비 오는 날',
    hot:'바깥 기온 28℃ 이상',cold:'바깥 기온 10℃ 이하',humid:'바깥 습도 70% 이상',dry:'바깥 습도 40% 이하'
  };
  function familyName(name){return ({AI홈허브:'AI 홈 허브',조명스위치:'조명 스위치'})[name]||name}
  function discoveryHint(v,missing){
    return [...missing.map(f=>familyName(f)+' 놓기'),...v.when.map(k=>conditions[k])].filter(Boolean).join(' / ');
  }
  function appendProductHint(p){
    const choices=p.variants.filter(v=>!earned.has(v.id)).map(v=>({v,missing:missingProducts(p,v)}));
    const next=choices.sort((a,b)=>a.missing.length-b.missing.length)[0];
    const box=node('aside','');box.className='product-dex-hint';
    box.append(node('strong','세부 루틴 힌트'));
    if(next){
      box.append(node('p',next.v.name),node('p',discoveryHint(next.v,next.missing)));
    }else box.append(node('p','이 제품과 관련된 세부 루틴을 모두 발견했어요.'));
    content.append(box);
  }
  function node(tag,text){const el=document.createElement(tag);el.textContent=text;return el}
  function button(label,fn){const b=node('button',label);b.type='button';b.onclick=fn;return b}
  let pendingRead=null,equipmentList=false,myRoomInventory;
  dialog.addEventListener('close',()=>{myRoomInventory=null});
  function registration(id){
    const b=button('마이룸에 이대로 등록',()=>register(id));
    b.dataset.registerCard=id;
    b.disabled=true;
    b.setAttribute('aria-busy','true');
    myRoomInventory??=model.inventoryHome();
    myRoomInventory.then(({registered,placed})=>{
      const placedIds=new Set((placed||[]).map(item=>item.deviceId));
      const missing=missingCardFamilies(lookupPlan(id),registered.filter(unit=>placedIds.has(unit.id)));
      b.disabled=missing.length>0;
      if(b.disabled)b.title=missing.map(f=>familyName(f)+' 놓기').join(' / ');
    }).catch(()=>{
      b.title='마이룸 배치를 확인하지 못했어요.';
    }).finally(()=>b.removeAttribute('aria-busy'));
    return b;
  }
  const equippedButton=document.getElementById('dreamEquippedOpen');
  function openEquipped(){
    equipmentList=true;selected=null;filterItem=null;render();
    if(!dialog.open)dialog.showModal();
    content.scrollTop=0;
  }
  equippedButton.onclick=openEquipped;
  function show(id){
    equipmentList=false;pendingRead=id;
    selected=byId.get(id)||null;render();
    if(!dialog.open)dialog.showModal();
    content.scrollTop=0;
  }
  const dreamRef=id=>({templateId:'dex-'+id,anchorId:'dream-room'});
  const equipped=id=>model.isEquipped('dream',dreamRef(id));
  function equipButton(id,missing){
    const active=equipped(id);
    const b=button(active?'드림룸 장착 해제':'드림룸에 장착',async()=>{
      b.disabled=true;
      try{
        model.equipRoutine('dream',dreamRef(id),!active);
        await globalThis.miniroomStorage?.whenSynced?.();
        onEquipmentChange();
        if(equipmentList){render();return}
        for(const other of content.querySelectorAll('[data-equip]')){
          const card=other.dataset.equip;
          other.replaceWith(equipButton(card,lookupPlan(card).discover.products.filter(f=>!products.includes(f))));
        }
      }catch(error){
        b.disabled=false;
        b.after(node('p',error.message||'장착 상태를 저장하지 못했어요.'));
      }
    });
    b.dataset.equip=id;b.setAttribute('aria-pressed',String(active));
    b.disabled=!active&&missing.length>0;
    if(b.disabled)b.title=missing.map(f=>familyName(f)+' 놓기').join(' / ');
    return b;
  }
  const unread=id=>earned.has(id)&&!read.has(id);
  async function seeCard(id,target){
    if(!unread(id)||reading.has(id))return;
    reading.add(id);
    try{
      if(member&&!await onRead(id,target))return;
      read.add(id);
      if(!member&&cache){
        cache.read=[...read];localStorage.setItem(localDexKey,JSON.stringify(cache));
      }
      content.querySelector(`[data-card="${id}"] .dex-unread`)?.remove();
    }finally{reading.delete(id)}
  }
  function render(keepOpen=false){
    const openCards=keepOpen?new Set(Array.from(content.querySelectorAll('details[data-card][open]'),row=>row.dataset.card)):null;
    if(equipmentList){
      title.textContent='장착 루틴';content.replaceChildren();
      const refs=equippedRefs(model.state,'dream');
      if(!refs.length)content.append(node('p','아직 장착한 루틴이 없어요.'));
      for(const ref of refs){
        const category=dreamCategory(ref),id=ref.templateId.slice(4),plan=category&&lookupPlan(id);
        const row=node('article','');row.className='equipped-dream-row';
        row.append(node('strong',plan?.name||model.state.savedRoutines?.find(r=>r.templateId===ref.templateId)?.name||'이전 장착 루틴'));
        if(plan){
          if(category.name!==plan.name)row.append(node('small',category.name));
          const run=button('실행',()=>{
            if(preview(plan,category,matchesProduct)){dialog.close();return}
            run.disabled=true;row.append(node('small','루틴에 필요한 가전을 이 방에 놓아 주세요.'));
          });
          row.append(run,equipButton(id,[]));
        }
        content.append(row);
      }
      content.append(button('루틴 도감 열기',()=>open()));return;
    }
    title.textContent=selected?.name||(filterItem?'이 제품과 함께 쓰는 루틴':'드림룸 루틴 도감');content.replaceChildren();
    if(!ready){content.append(node('p','수집 기록을 확인하고 있어요.'));return}
    if(!selected){
      const hasUnread=card=>unread(card.id)||card.variants.some(v=>unread(v.id));
      const priority=card=>hasUnread(card)?2:earned.has(card.id)?1:0;
      const missing=p=>p.products.filter(family=>!products.includes(family)).length;
      const choices=filterItem?catalog.filter(p=>usesItem(p,filterItem)):catalog;
      if(filterItem)content.append(button('전체 도감',()=>open()));
      if(!filterItem){
        for(const ref of equippedRefs(model.state,'dream').filter(ref=>ref.anchorId!=='dream-room')){
          const record=model.state.savedRoutines?.find(r=>r.templateId===ref.templateId&&r.anchorId===ref.anchorId);
          const remove=button((record?.name||'이전 장착 루틴')+' · 장착 해제',async()=>{
            remove.disabled=true;
            try{
              model.equipRoutine('dream',ref,false);
              await globalThis.miniroomStorage?.whenSynced?.();
              render();
            }catch(error){
              remove.disabled=false;remove.after(node('p',error.message||'장착 상태를 저장하지 못했어요.'));
            }
          });
          content.append(remove);
        }
      }
      const grid=node('div','');grid.className='dex-stamps';content.append(grid);
      const symbols={TV:'📺',에어컨:'❄️',공기청정기:'🌀',조명:'💡',조명스위치:'💡',로봇청소기:'🧹',가습기:'💧',제습기:'💧',독립형건조기:'🧺',세탁기:'🧺'};
      for(const p of [...choices].sort((a,b)=>priority(b)-priority(a)||Number(equipped(b.id))-Number(equipped(a.id))||missing(a)-missing(b))){
        const unlocked=earned.has(p.id),b=button('',()=>show(p.id));
        const stamp=node('span',p.products.map(f=>symbols[f]).find(Boolean)||'✨');stamp.setAttribute('aria-hidden','true');
        b.append(stamp,node('strong',p.name),node('small',unlocked?(hasUnread(p)?'미확인 · ':equipped(p.id)?'장착 중 · ':'발견 · ')+p.variants.filter(v=>earned.has(v.id)).length+'/'+p.variants.length:'미발견'));
        b.dataset.dexId=p.id;b.dataset.unlocked=String(unlocked);
        if(unlocked){
          const slot=node('div','');slot.className='dream-stamp-slot';
          slot.append(b,equipButton(p.id,p.products.filter(f=>!products.includes(f))));grid.append(slot);
        }else grid.append(b);
      }
      return;
    }
    const p=selected,unlocked=earned.has(p.id);
    content.append(button(filterItem?'제품 조합 목록':'전체 도감',()=>show(null)),node('p','기본 제품 · '+p.products.map(familyName).join(' + ')));
    if(filterItem)appendProductHint(p);
    if(!unlocked){const missing=p.products.filter(k=>!products.includes(k));content.append(node('p',missing.length?missing.map(f=>familyName(f)+' 놓기').join(' / '):'배치 완료 후 발견 여부를 확인해 주세요.'));return}
    content.append(equipButton(p.id,p.products.filter(f=>!products.includes(f))),registration(p.id));
    if(pendingRead===p.id){
      pendingRead=null;
      const feedback=node('div','');content.append(feedback);void seeCard(p.id,feedback);
    }
    const groups=[[],[],[],[]];
    for(const v of p.variants){
      const missing=missingProducts(p,v);
      const index=unread(v.id)?0:earned.has(v.id)?1:missing.length?3:2;
      groups[index].push({v,missing});
    }
    for(const [i,group] of groups.entries()){
      if(!group.length)continue;
      const label=['발견 · 미확인','발견한 세부 도감','지금 배치로 발견 가능','제품을 더 놓으면 발견 가능'][i];
      content.append(node('h3',label+' · '+group.length));
      for(const {v,missing} of group){
        const row=node('details','');row.dataset.card=v.id;
        const summary=node('summary',v.name);row.append(summary);
        if(unread(v.id)){
          const badge=node('small','미확인');badge.className='dex-unread';summary.append(badge);
        }
        const hint=discoveryHint(v,earned.has(v.id)?v.extra:missing);
        if(hint)row.append(node('p',hint));
        if(earned.has(v.id)){
          row.append(equipButton(v.id,missing),registration(v.id));
          summary.addEventListener('click',()=>{if(!row.open)void seeCard(v.id,row)});
          row.addEventListener('toggle',()=>{if(row.open)void seeCard(v.id,row)});
        }
        if(openCards?.has(v.id))row.open=true;
        content.append(row);
      }
    }
  }
  dialog.querySelector('.close').onclick=()=>dialog.close();
  function open(id){filterItem=null;show(id)}
  roomButton.onclick=()=>open();
  roomButton.hidden=false;
  function openNew(previous){
    if(!previous)return;
    const id=[...earned].find(key=>!previous.has(key));
    if(!id)return;
    const parent=id.split('-')[0];
    openVariant(parent,id);
  }
  function openVariant(parent,id){
    open(parent);
    if(parent===id)return;
    const row=content.querySelector('[data-card="'+id+'"]');
    if(row){row.open=true;row.scrollIntoView({block:'nearest'})}
  }
  function previewVariants(id){
    const category=byId.get(id);
    return (category?.variants||[]).filter(v=>earned.has(v.id)).sort((a,b)=>Number(unread(b.id))-Number(unread(a.id)))
      .map(v=>({id:v.id,name:v.name,hint:discoveryHint(v,v.extra)}));
  }
  return {previewVariants,openVariant,snapshot:()=>ready?new Set(earned):null,openNew,openEquipped,total:dexTotal,open,canSuggest:item=>catalog.some(p=>usesItem(p,item)),
    firstRoutine:item=>catalog.find(p=>usesItem(p,item)),
    openFor(item){filterItem=item;show(null)},count:()=>ready?earned.size:null,
    apply(status){
      if(!status)return;
      const nextEarned=new Set(status.earned.filter(activeCard));
      const changed=!ready||nextEarned.size!==earned.size||[...nextEarned].some(id=>!earned.has(id))||String(products)!==String(status.products);
      earned=nextEarned;products=status.products;ready=true;
      for(const id of status.read||[])read.add(id);
      if(dialog.open&&changed)render(true);
    },
    local(items,env){
      const now=Date.now(),place=model.state.weatherPlace||'seoul-jongno';
      const next=dexProducts(items,model.state,(_key,code,raw)=>ProductCatalog.productType(raw)||(ProductCatalog.hasModel(raw)?'세탁기':undefined),RoomShop.switches);
      const same=cache&&String(cache.products)===String(next)&&cache.place===place;
      if(cache&&!same)evaluateSpan(cache.products,cache.checked,now-1,[],earned);
      const start=same?cache.start:now;
      const at=Date.parse(env.observedAt);
      const samples=at<=now&&at>=now-90*60000?[{observedAt:env.observedAt,temperature:env.temperature?Number(env.temperature):null,
        humidity:env.humidity?Number(env.humidity):null,precipitation:env.precipitation,raining:env.weather==='rain'}]:[];
      evaluateSpan(next,Math.max(start,same?cache.checked-90*60000:start),now,samples,earned);
      const changed=!cache||cache.earned.length!==earned.size||!same;
      products=next;cache={products:next,start,checked:now,place,earned:[...earned],read:[...read]};
      localStorage.setItem(localDexKey,JSON.stringify(cache));
      if(dialog.open&&changed)render(true);
    }};
}
