// Cosmetic editions reuse the room's sprite geometry and have their own palette.
const RoomShop={
  // Published lists are separate from the sprite definitions used by saved rooms.
  inventoryFurniture:[],
  listings:{buy:[],sell:[]},
  goods:{
    decor_coffee:{base:'coffee',name:'호박빛 티테이블',price:100},
    decor_stool:{base:'stool',name:'레트로 스툴',price:100},
    decor_plant:{base:'plant_small',name:'살구빛 도트 화분',price:100},
    decor_frame:{base:'frame',name:'레트로 벽 장식',price:80},
    decor_rug:{base:'rug_round',name:'노을빛 원형 러그',price:130},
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
const furnitureData=typeof module!=='undefined'?require('../furniture-catalog.cjs').collection:
  typeof furnitureCatalog!=='undefined'?furnitureCatalog:{};
for(const [sku,info] of Object.entries(furnitureData)){
  if(Object.keys(info.variants).length<2)continue;
  RoomShop.goods[sku]=info;
  RoomShop.listings.buy.push(sku);
  if(info.w)RoomShop.inventoryFurniture.push(sku);
}
// Only freestanding shop furniture consumes a copy. Finishes and blankets are reusable.
RoomShop.placedFurniture=function(layouts){
  const counts={};
  for(const item of layouts?.A||[]){
    if(item&&!item.exhibit&&RoomShop.goods[item.k]?.w)counts[item.k]=(counts[item.k]||0)+1;
  }
  return counts;
};
if(typeof module!=='undefined')module.exports=RoomShop;
