import {catalog,dexProducts,evaluateSpan,inheritLegacy,legacyCards,matchesProduct} from './dream-dex.mjs';

export function createDexView(model,member,register,onRead,onPinChange){
  const byId=new Map(catalog.map(p=>[p.id,p]));
  const detailCount=catalog.reduce((sum,p)=>sum+p.variants.length,0);
  const localKey='miniroom.demo.dream-dex.v1';
  let cache=member?null:JSON.parse(localStorage.getItem(localKey)||'null');
  let earned=new Set(cache?.earned),products=cache?.products||[],selected=null,filterItem=null,ready=!member;
  if(!member&&!cache)inheritLegacy(earned,Object.keys(legacyCards).filter(id=>model.discovery(id)));
  const dialog=document.getElementById('dreamDex'),roomButton=document.getElementById('dreamDexOpen');
  const content=dialog.querySelector('section'),title=dialog.querySelector('h2');
  function pinned(){return byId.get(model.state.dreamDexPin)}
  function usesItem(p,item){return p.products.some(f=>matchesProduct(item,f))}
  function productPin(item){
    const p=pinned();
    if(p&&usesItem(p,item))return p;
  }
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
  function renderButton(){roomButton.textContent=pinned()?pinned().name+' · 힌트':'루틴 도감';roomButton.hidden=false}
  function node(tag,text){const el=document.createElement(tag);el.textContent=text;return el}
  function button(label,fn){const b=node('button',label);b.type='button';b.onclick=fn;return b}
  let pendingRead=null;
  function show(id){
    pendingRead=id;
    selected=byId.get(id)||null;render();
    if(!dialog.open)dialog.showModal();
    content.scrollTop=0;
  }
  function render(){
    title.textContent=selected?.name||(filterItem?'이 제품과 함께 쓰는 루틴':'드림룸 루틴 도감');content.replaceChildren();
    if(!ready){content.append(node('p','수집 기록을 확인하고 있어요.'));return}
    if(!selected){
      const missing=p=>p.products.filter(family=>!products.includes(family)).length;
      const choices=filterItem?catalog.filter(p=>usesItem(p,filterItem)):catalog;
      if(filterItem)content.append(button('전체 도감',()=>open()));
      for(const p of [...choices].sort((a,b)=>Number(earned.has(b.id))-Number(earned.has(a.id))||missing(a)-missing(b))){
        const b=button(p.name+' · '+(earned.has(p.id)?p.variants.filter(v=>earned.has(v.id)).length+'/'+p.variants.length:'미발견'),()=>show(p.id));
        b.append(node('small',p.products.map(familyName).join(' + ')));b.dataset.dexId=p.id;content.append(b);
      }
      return;
    }
    const p=selected,unlocked=earned.has(p.id);
    content.append(button(filterItem?'제품 조합 목록':'전체 도감',()=>show(null)),node('p','기본 제품 · '+p.products.map(familyName).join(' + ')));
    if(filterItem)appendProductHint(p);
    if(!unlocked){const missing=p.products.filter(k=>!products.includes(k));content.append(node('p',missing.length?missing.map(f=>familyName(f)+' 놓기').join(' / '):'배치 완료 후 발견 여부를 확인해 주세요.'));return}
    function registration(id){
      const b=button('마이룸에 이대로 등록',()=>register(id));b.dataset.registerCard=id;return b;
    }
    content.append(registration(p.id));
    if(pendingRead===p.id){
      pendingRead=null;
      const feedback=node('div','');content.append(feedback);onRead(p.id,feedback);
    }
    const active=pinned()===p;
    content.append(button(active?'힌트 장착 해제':'이 도감 힌트 장착',()=>{
      model.update(s=>{if(active)delete s.dreamDexPin;else s.dreamDexPin=p.id});
      renderButton();render();onPinChange();
    }));
    const groups=[[],[],[]];
    for(const v of p.variants){
      const missing=missingProducts(p,v);
      const index=earned.has(v.id)?2:missing.length?1:0;
      groups[index].push({v,missing});
    }
    for(const [i,group] of groups.entries()){
      const label=['지금 배치로 발견 가능','제품을 더 놓으면 발견 가능','발견한 세부 도감'][i];
      content.append(node('h3',label+' · '+group.length));
      for(const {v,missing} of group){
        const row=node('details','');row.dataset.card=v.id;
        row.append(node('summary',v.name));
        const hint=discoveryHint(v,i===2?v.extra:missing);
        if(hint)row.append(node('p',hint));
        if(i===2){
          row.append(registration(v.id));
          row.addEventListener('toggle',()=>{if(row.open)onRead(v.id,row)});
        }
        content.append(row);
      }
    }
  }
  dialog.querySelector('.close').onclick=()=>dialog.close();
  function open(id){filterItem=null;show(id)}
  roomButton.onclick=()=>open(pinned()?.id);
  renderButton();
  function openNew(previous){
    if(!previous)return;
    const id=[...earned].find(key=>!previous.has(key));
    if(!id)return;
    const parent=id.split('-')[0];
    open(parent);
    if(parent!==id){
      const row=content.querySelector('[data-card="'+id+'"]');
      if(row){row.open=true;row.scrollIntoView({block:'nearest'})}
    }
  }
  return {snapshot:()=>ready?new Set(earned):null,openNew,total:catalog.length+detailCount,open,productPin,canSuggest:item=>catalog.some(p=>usesItem(p,item)),
    openFor(item,id){filterItem=item;show(id)},count:()=>ready?earned.size:null,
    apply(status){
      if(!status)return;
      const changed=!ready||status.earned.length!==earned.size||String(products)!==String(status.products);
      earned=new Set(status.earned);products=status.products;ready=true;
      if(dialog.open&&changed)render();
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
      products=next;cache={products:next,start,checked:now,place,earned:[...earned]};
      localStorage.setItem(localKey,JSON.stringify(cache));
      if(dialog.open&&changed)render();
    }};
}
