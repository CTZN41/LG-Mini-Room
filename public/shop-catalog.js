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
  // Bedding covers the blanket of a bed. One purchase can go on any bed; each bed remembers its own.
  // Priced between the wall frame (80P) and the rug (130P), the nearest textile decor.
  bedding:{
    bedding_hotel:{name:'호텔 화이트',detail:'아이보리 바탕에 네이비 이중 테두리',price:120},
    bedding_denim:{name:'데님 스트라이프',detail:'바랜 데님 블루에 굵은 아이보리 세로줄',price:120},
    bedding_gingham:{name:'버터 깅엄',detail:'버터 옐로와 크림색 체크',price:120},
    bedding_plum:{name:'플럼 퀼트',detail:'자두색 다이아몬드 누빔과 연분홍 안감',price:120},
    bedding_star:{name:'한밤의 별',detail:'짙은 남색 바탕에 작은 별과 초승달',price:120}
  },
  set:{name:'레트로 거실 세트',price:350,items:['decor_coffee','decor_stool','decor_plant','decor_frame']},
  salePrice(key){return key.startsWith('catalog:fridge:')?40:30}
};
if(typeof module!=='undefined')module.exports=RoomShop;
