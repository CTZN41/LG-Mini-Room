// Cosmetic editions reuse the room's sprite geometry and have their own palette.
const RoomShop={
  // Published lists are separate from the sprite definitions used by saved rooms.
  retiredRugs:['art_04b','decor_rug','rug_round'],
  inventoryFurniture:[],
  listings:{buy:[]},
  goods:{
    decor_coffee:{base:'coffee',name:'호박빛 티테이블',price:100},
    decor_stool:{base:'stool',name:'레트로 스툴',price:100},
    decor_plant:{base:'plant_small',name:'살구빛 도트 화분',price:100},
    decor_frame:{base:'frame',name:'레트로 벽 장식',price:80},
    decor_dresser:{base:'dresser',name:'레트로 서랍장',price:150}
  },
  // Names for bedding already equipped in older rooms. These items are no longer sold.
  bedding:{
    bedding_hotel:{name:'호텔 화이트'},
    bedding_denim:{name:'데님 스트라이프'},
    bedding_gingham:{name:'버터 깅엄'},
    bedding_plum:{name:'플럼 퀼트'},
    bedding_star:{name:'한밤의 별'}
  },
  set:{name:'레트로 거실 세트',price:350,items:['decor_coffee','decor_stool','decor_plant','decor_frame']},
  salePrice(key){return key.startsWith('catalog:fridge:')?40:30}
};
// Body colours are shared by the renderer and the server's saved-room projection.
const bodyColours={
  mint:{name:'민트',rgb:[115,195,165]},cream:{name:'크림',rgb:[221,197,147]},
  navy:{name:'네이비',rgb:[68,92,151]},charcoal:{name:'차콜',rgb:[83,80,94]},
  coral:{name:'코랄',rgb:[224,130,119]},lilac:{name:'라일락',rgb:[174,142,213]},
  sky:{name:'하늘',rgb:[105,177,219]}
};
function furnitureVariants(original){
  const options={base:original.base};
  for(const [key,colour] of Object.entries(bodyColours)){
    if(colour.name===original.base.name&&!original[key])continue;
    options[key]=colour;
  }
  return options;
}
const furnitureData=typeof module!=='undefined'?require('../furniture-catalog.cjs').collection:
  typeof furnitureCatalog!=='undefined'?furnitureCatalog:{};
for(const [sku,info] of Object.entries(furnitureData)){
  if(Object.keys(info.variants).length<2&&info.category!=='러그')continue;
  RoomShop.goods[sku]=info.w?{...info,variants:furnitureVariants(info.variants)}:info;
  RoomShop.listings.buy.push(sku);
  if(info.w)RoomShop.inventoryFurniture.push(sku);
}
// Starter copies belong to their own room. Purchased lights can be used in either room.
RoomShop.switches={'catalog:switch:TMCS2W4W':2,'catalog:switch:TMCS3W4W':3};
// Count linked lights separately from free starter switches. The single switch must be collected.
RoomShop.switchGangs=key=>key==='catalog:switch:TMCS1W4W'?1:RoomShop.switches[key];
RoomShop.isLight=k=>k==='wall_light'||k==='floor_lamp';
for(const [sku,name] of [['wall_light','벽 조명'],['floor_lamp','스탠드 조명']]){
  RoomShop.goods[sku]={name,category:'조명',price:150,w:1,variants:furnitureVariants({base:{name:'기본'}})};
  RoomShop.inventoryFurniture.push(sku);
  RoomShop.listings.buy.push(sku);
}
// Compact two-tier tables share the room's normal tabletop and colour controls.
for(const [sku,name,d,material,rgb] of [
  ['bedside_bamboo','대나무 침대 협탁',8,'대나무',[216,166,101]],
  ['bedside_steel','블랙 철제 침대 협탁',7,'블랙',[56,56,68]]
]){
  RoomShop.goods[sku]={name,category:'테이블',price:150,w:9,d,bedside:true,variants:furnitureVariants({base:{name:material,rgb}})};
  RoomShop.inventoryFurniture.push(sku);
  RoomShop.listings.buy.push(sku);
}
// Wall clocks are decorative furniture, independent of lighting and routine controls.
for(const [sku,name,w,rgb] of [
  ['clock_oak','오크 원형 벽시계',12,[193,132,76]],
  ['clock_station','역 광장 벽시계',12,[62,90,117]],
  ['clock_sun','햇살 벽시계',15,[242,166,52]],
  ['clock_chalet','숲속 뻐꾸기 시계',12,[172,84,60]]
]){
  RoomShop.goods[sku]={name,category:'시계',price:150,w,d:1,wall:1,elev:26,variants:furnitureVariants({base:{name:'기본',rgb}})};
  RoomShop.inventoryFurniture.push(sku);
  RoomShop.listings.buy.push(sku);
}
RoomShop.switchGrant=devices=>{
  const seen=new Map();
  for(const device of devices||[]){
    if(!device.id||device.camera)continue;
    const model=String(device.modelCode||'').trim().toUpperCase().split('.')[0];
    const gangs=RoomShop.switchGangs('catalog:switch:'+model)||RoomShop.switchGangs(device.k);
    if(gangs)seen.set(device.id,gangs);
  }
  return [...seen.values()].reduce((sum,n)=>sum+n,0);
};
// A physical floor lamp already supplies its own unit; one device ID covers one placement.
RoomShop.lightUse=(sku,rooms,registered={})=>{
  const used={dream:0,my:0},seen=new Set();
  for(const [key,layouts] of Object.entries(rooms)){
    const ids=registered[key]||[];
    for(const o of layouts?.A||[]){
      if(!o||o.k!==sku)continue;
      if(key!=='dotroom'&&sku==='floor_lamp'&&ids.includes(o.deviceId)&&!seen.has(o.deviceId)){
        seen.add(o.deviceId);continue;
      }
      used[key==='dotroom'?'dream':'my']++;
    }
  }
  return used;
};
RoomShop.demoLightIds=state=>state?.myFixtureId==='sample-light-v1'||(state?.myFixtureId==='sample-home-v1'&&state?.myLayout?.['light-slot']==='my-light-1')?['my-light-1']:[];
RoomShop.lightCapacity=(my,purchased,myGrant,usedElsewhere)=>{
  const myIncluded=Math.max(3,myGrant),dreamIncluded=5;
  return (my?myIncluded:dreamIncluded)+Math.max(0,purchased-Math.max(0,usedElsewhere-(my?dreamIncluded:myIncluded)));
};
// Only freestanding shop furniture consumes a copy. Finishes and blankets are reusable.
RoomShop.placedFurniture=function(layouts){
  const counts={};
  for(const item of layouts?.A||[]){
    if(item&&(!item.exhibit||RoomShop.isLight(item.k))&&RoomShop.goods[item.k]?.w)counts[item.k]=(counts[item.k]||0)+1;
  }
  return counts;
};
if(typeof module!=='undefined')module.exports=RoomShop;
