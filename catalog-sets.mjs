// Verified from the LG product's 구성품 table. Also available on read-only catalogs
// before the intake service has initialized the association table.
const verified=[
  {
    "code": "FQ18GC2EB1",
    "source": "https://www.lge.co.kr/product/air-conditioners/fq18gc2eb1",
    "units": [
      {
        "code": "FQ18GC2EBN",
        "category": "에어컨",
        "role": "스탠드 실내기"
      }
    ],
    "outdoor": [
      "FQ24GUAU"
    ]
  },
  {
    "code": "FQ18GC2EB2",
    "source": "https://www.lge.co.kr/product/air-conditioners/fq18gc2eb2",
    "units": [
      {
        "code": "FQ18GC2EBN",
        "category": "에어컨",
        "role": "스탠드 실내기"
      },
      {
        "code": "SQ06GA1WAJ",
        "category": "에어컨",
        "role": "벽걸이 실내기"
      }
    ],
    "outdoor": [
      "FQ24GUAU"
    ]
  },
  {
    "code": "RG9WN-T7WX3",
    "source": "https://www.lge.co.kr/product/all-in-one-laundry/rg9wn-t7wx3",
    "units": [
      {
        "code": "RG19WN",
        "category": "건조기",
        "role": "건조기"
      },
      {
        "code": "T17WX3",
        "category": "세탁기",
        "role": "세탁기"
      }
    ],
    "outdoor": []
  },
  {
    "code": "SQ09EJ1WAS",
    "source": "https://www.lge.co.kr/product/air-conditioners/sq09ej1was-akor",
    "units": [
      {
        "code": "SQ09EJ1WAN",
        "category": "에어컨",
        "role": "벽걸이 실내기"
      }
    ],
    "outdoor": [
      "SQ09EJAU"
    ]
  }
];

export function ensureSets(db){
  db.exec('CREATE TABLE IF NOT EXISTS catalog_sale_sets(code TEXT PRIMARY KEY, spec TEXT NOT NULL)');
  const seed=db.prepare('INSERT OR IGNORE INTO catalog_sale_sets VALUES(?,?)');
  for(const set of verified)seed.run(set.code,JSON.stringify(set));
}
export function saleIndex(db){
  const sets=new Map(verified.map(set=>[set.code,set]));
  if(db.prepare("SELECT 1 FROM sqlite_schema WHERE name='catalog_sale_sets'").get()){
    for(const row of db.prepare('SELECT code,spec FROM catalog_sale_sets').iterate())sets.set(row.code,JSON.parse(row.spec));
  }
  return {sets,outdoor:new Set([...sets.values()].flatMap(set=>set.outdoor))};
}
export function resolveUnits(set,lookup){
  const components=set.units.map(unit=>{
    const match=lookup(unit.code);
    if(match.status==='collectible'&&match.category!==unit.category)
      return {...unit,status:'review_required',reasons:['category_mismatch']};
    return {...unit,...match};
  });
  if(components.length===1&&components[0].status==='collectible')
    return {...components[0],saleCode:set.code};
  return {status:'component_selection',saleCode:set.code,components};
}
