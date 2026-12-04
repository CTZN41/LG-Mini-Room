import {catalog,dexProducts,evaluateSpan,inheritLegacy,legacyCards,cardPlan} from './dream-dex.mjs';

export function createDexView(model,member,register){
  const byId=new Map(catalog.map(p=>[p.id,p]));
  const localKey='miniroom.demo.dream-dex.v1';
  let cache=member?null:JSON.parse(localStorage.getItem(localKey)||'null');
  let earned=new Set(cache?.earned),products=cache?.products||[],selected=null,ready=!member;
  if(!member&&!cache)inheritLegacy(earned,Object.keys(legacyCards).filter(id=>model.discovery(id)));
  const dialog=document.getElementById('dreamDex'),roomButton=document.getElementById('dreamDexOpen');
  const content=dialog.querySelector('section'),title=dialog.querySelector('h2');
  function pinned(){return byId.get(model.state.dreamDexPin)}
  function renderButton(){roomButton.textContent=pinned()?pinned().name+' · 힌트':'루틴 도감';roomButton.hidden=false}
  function node(tag,text){const el=document.createElement(tag);el.textContent=text;return el}
  function button(label,fn){const b=node('button',label);b.type='button';b.onclick=fn;return b}
  function show(id){
    selected=byId.get(id)||null;render();
    if(!dialog.open)dialog.showModal();
    content.scrollTop=0;
  }
  function render(){
    title.textContent=selected?.name||'드림룸 루틴 도감';content.replaceChildren();
    if(!ready){content.append(node('p','수집 기록을 확인하고 있어요.'));return}
    if(!selected){
      content.append(node('p','기본 '+catalog.filter(p=>earned.has(p.id)).length+'/54 · 세부 '+[...earned].filter(id=>id.includes('-')).length+'/3,766'));
      for(const p of [...catalog].sort((a,b)=>Number(earned.has(b.id))-Number(earned.has(a.id)))){
        const b=button(p.name+' · '+(earned.has(p.id)?p.variants.filter(v=>earned.has(v.id)).length+'/'+p.variants.length:'미발견'),()=>show(p.id));
        b.dataset.dexId=p.id;content.append(b);
      }
      return;
    }
    const p=selected,unlocked=earned.has(p.id);
    content.append(button('전체 도감',()=>show(null)),node('p','기본 제품 · '+p.products.join(' + ')));
    if(!unlocked){content.append(node('p','수집한 기본 제품을 내 드림룸에 함께 배치해 보세요.'));return}
    function registration(id){
      const b=button('마이룸에 이대로 등록',()=>register(id));b.dataset.registerCard=id;return b;
    }
    content.append(registration(p.id));
    const active=pinned()===p;
    content.append(button(active?'힌트 장착 해제':'이 도감 힌트 장착',()=>{
      model.update(s=>{if(active)delete s.dreamDexPin;else s.dreamDexPin=p.id});
      renderButton();render();
    }));
    const groups=[[],[],[]];
    for(const v of p.variants){
      const missing=[...p.products,...v.extra].filter(k=>!products.includes(k));
      const index=earned.has(v.id)?2:missing.length?1:0;
      groups[index].push({v,missing});
    }
    for(const [i,group] of groups.entries()){
      const label=['지금 배치로 발견 가능','제품을 더 놓으면 발견 가능','발견한 세부 도감'][i];
      content.append(node('h3',label+' · '+group.length));
      for(const {v,missing} of group){
        const row=node('details','');row.dataset.card=v.id;
        row.append(node('summary',v.name));
        const condition=v.hint.split(' → ').at(-1);
        const plan=cardPlan(p,v);
        row.append(node('p',i===2?plan.guidance:(missing.length?'같은 방에 '+missing.join(' + ')+' 놓기':'지금 배치 유지')+' · '+condition));
        if(i===2&&plan.steps.length)row.append(node('p',plan.steps.map(s=>s.label+' · '+(s.required?'필수':'선택')).join(' / ')));
        if(i===2)row.append(registration(v.id));
        content.append(row);
      }
    }
  }
  dialog.querySelector('.close').onclick=()=>dialog.close();
  roomButton.onclick=()=>show(pinned()?.id);
  renderButton();
  return {open:(id)=>show(id),count:()=>ready?earned.size:null,
    apply(status){
      if(!status)return;
      const changed=!ready||status.earned.length!==earned.size||String(products)!==String(status.products);
      earned=new Set(status.earned);products=status.products;ready=true;
      if(dialog.open&&changed)render();
    },
    local(items,env){
      const now=Date.now(),place=model.state.weatherPlace||'seoul-jongno';
      const next=dexProducts(items,model.state,(_key,code,raw)=>ProductCatalog.productType(raw)||(ProductCatalog.hasModel(raw)?'세탁기':undefined));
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
