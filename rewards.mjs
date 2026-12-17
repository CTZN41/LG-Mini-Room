import {ownedCount,placedCounts,stockKey} from './public/dream-stock.mjs';
import {activeCard,legacyCards} from './public/dream-dex.mjs';
import {scanModel} from './catalog.mjs';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import shop from './public/shop-catalog.js';
import expansions from './public/room-expansion.js';
import {operations} from './community.mjs';

const families={tv:'TV',monitor:'모니터',washer:'세탁기',fridge:'냉장고',dryer:'건조기',purifier:'공기청정기',humid:'가습기',dehumid:'제습기',stick:'무선청소기',cleaner:'청소기',robot:'로봇청소기',ac:'에어컨',sensor:'센서',light:'조명',switch:'조명 스위치',hub:'AI 홈 허브'};
const kinds={tv:'TV',light:'조명',air:'에어컨',purifier:'공기청정기',washer:'세탁기',styler:'스타일러',robot_vacuum:'로봇청소기'};
const cameraNames={'스탠바이미':'TV','벽걸이형 에어컨':'에어컨','시스템 에어컨':'에어컨','의류관리기':'스타일러','세탁 건조기':'세탁기','가습 공기청정기':'공기청정기'};
let catalog;
function products(){
  return catalog??=new DatabaseSync(process.env.MINIROOM_CATALOG_DB||fileURLToPath(new URL('./data/lg_appliances.db',import.meta.url)),{readOnly:true});
}
function identity(key){
  if(typeof key!=='string'||key.length>150)return null;
  const legacy=/^washer_([a-z0-9]+)$/.exec(key);
  const found=/^catalog:([a-z]+):([^:]+)$/.exec(key);
  if(!legacy&&(!found||!Object.hasOwn(families,found[1])))return null;
  const category=legacy?'세탁기':families[found[1]];
  let code;try{code=legacy?legacy[1].toUpperCase():decodeURIComponent(found[2])}catch{return null}
  return products().prepare('SELECT 1 FROM products WHERE category=? AND model_name=? LIMIT 1').get(category,code)?category+'/'+code:null;
}
function collectibleStockModel(key,code){
  if(typeof key!=='string'||key.length>150)return false;
  const parts=stockKey(key).split(':');
  if(parts.length!==3||parts[0]!=='catalog'||!Object.hasOwn(families,parts[1]))return false;
  if(code===undefined){
    try{code=decodeURIComponent(parts[2])}catch{return false}
  }
  const row=scanModel(code.trim().toUpperCase());
  return row.status==='collectible'&&row.category===families[parts[1]]&&parts[2]===encodeURIComponent(row.modelCode);
}
export function setupRewards(db){
  db.exec(`CREATE TABLE IF NOT EXISTS decor_owned(owner TEXT NOT NULL REFERENCES members(id),sku TEXT NOT NULL,quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity>=1),PRIMARY KEY(owner,sku));
    CREATE TABLE IF NOT EXISTS shop_receipts(owner TEXT NOT NULL REFERENCES members(id),ticket TEXT NOT NULL,kind TEXT NOT NULL,item TEXT NOT NULL,points INTEGER NOT NULL,PRIMARY KEY(owner,ticket));
    CREATE TABLE IF NOT EXISTS thinq_light_grants(owner TEXT PRIMARY KEY REFERENCES members(id),gangs INTEGER NOT NULL,light_ids TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS room_expansions(owner TEXT NOT NULL REFERENCES members(id),room TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(owner,room));
    CREATE TABLE IF NOT EXISTS room_floors(owner TEXT NOT NULL REFERENCES members(id),room TEXT NOT NULL,left_blocks INTEGER NOT NULL,right_blocks INTEGER NOT NULL,PRIMARY KEY(owner,room));
    CREATE TABLE IF NOT EXISTS room_cells(owner TEXT NOT NULL REFERENCES members(id),room TEXT NOT NULL,cells TEXT NOT NULL,PRIMARY KEY(owner,room));
    CREATE TABLE IF NOT EXISTS room_lofts(owner TEXT NOT NULL REFERENCES members(id),room TEXT NOT NULL,cells TEXT NOT NULL,stair TEXT NOT NULL,PRIMARY KEY(owner,room));
    CREATE TABLE IF NOT EXISTS room_refunds(owner TEXT NOT NULL REFERENCES members(id),source TEXT NOT NULL,cell TEXT NOT NULL,shrink TEXT NOT NULL,points INTEGER NOT NULL,PRIMARY KEY(owner,source,cell));
    CREATE TABLE IF NOT EXISTS daily_activity(owner TEXT NOT NULL REFERENCES members(id),day TEXT NOT NULL,task TEXT NOT NULL,PRIMARY KEY(owner,day,task));
    CREATE TABLE IF NOT EXISTS dream_usage(owner TEXT PRIMARY KEY REFERENCES members(id),session TEXT,last_ms INTEGER,weight INTEGER NOT NULL DEFAULT 0,weighted_ms INTEGER NOT NULL DEFAULT 0,elapsed_ms INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS rewards(
    owner TEXT NOT NULL REFERENCES members(id),kind TEXT NOT NULL,event TEXT NOT NULL,points INTEGER NOT NULL,half_xp INTEGER NOT NULL,
    created INTEGER NOT NULL,PRIMARY KEY(owner,kind,event));
    CREATE TABLE IF NOT EXISTS coupons(owner TEXT NOT NULL REFERENCES members(id),family TEXT NOT NULL,import_id INTEGER NOT NULL REFERENCES imports(id),
    created INTEGER NOT NULL,PRIMARY KEY(owner,family));`);
  if(!db.prepare('PRAGMA table_info(dream_usage)').all().some(column=>column.name==='elapsed_ms')){
    // Weighted history cannot tell how much real time passed when equipment changed.
    db.exec('ALTER TABLE dream_usage ADD COLUMN elapsed_ms INTEGER NOT NULL DEFAULT 0');
  }
  if(!db.prepare('PRAGMA table_info(shop_receipts)').all().some(column=>column.name==='quantity')){
    db.exec('ALTER TABLE shop_receipts ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity>=1)');
  }
}
function grant(db,id,kind,event,points,halfXp){
  return db.prepare('INSERT INTO rewards VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING').run(id,kind,event,points,halfXp,Date.now()).changes;
}
function states(db,id){
  return db.prepare("SELECT value FROM saves WHERE owner=? AND key IN ('lg-miniroom.state','lg-miniroom.state.thinq')").all(id).map(r=>JSON.parse(r.value));
}
function ownedFamilies(homes){
  const owned=new Set();
  for(const h of homes){
    if(h.myFixtureId==='sample-light-v1')owned.add('조명');
    if(h.myFixtureId==='sample-home-v1'){
      for(const family of ['에어컨','공기청정기','세탁기','냉장고','무선청소기','로봇청소기'])owned.add(family);
      if((h.registeredTvIds??['my-tv-1']).length)owned.add('TV');
      if(h.myLayout?.['light-slot'])owned.add('조명');
    }
    for(const d of h.cameraAppliances||[]){
      if(!d||typeof d.modelCode!=='string')continue;
      const row=products().prepare('SELECT category FROM products WHERE model_name=? LIMIT 1').get(d.modelCode);
      owned.add(row?.category||cameraNames[d.category]||d.category);
      if(d.category==='청소기'&&/로봇|로보킹|로보틱|R9|M9/i.test(d.displayName))owned.add('로봇청소기');
    }
  }
  return owned;
}
export function rewardImport(db,owner,id,recipe){
  if(!grant(db,owner,'friend',String(id),10,4))return;
  const owned=ownedFamilies(states(db,owner));
  const put=db.prepare('INSERT INTO coupons VALUES(?,?,?,?) ON CONFLICT DO NOTHING');
  for(const step of recipe.steps){
    const kind=operations[step.operation]?.[0],family=kinds[kind];
    if(family&&!owned.has(family))put.run(owner,family,id,Date.now());
  }
}
const dreamKey='lg-miniroom.state';
const readSave=(db,id,key)=>JSON.parse(db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(id,key)?.value||'null');
function writeDream(db,id,state){
  const value=JSON.stringify(state);
  db.prepare('INSERT INTO saves(owner,key,value) VALUES(?,?,?) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value').run(id,dreamKey,value);
  return value;
}
// Run once in the startup transaction, before any room can be edited or furniture put away.
export function setupDreamStock(db){
  db.exec(`CREATE TABLE IF NOT EXISTS dream_photo_requests(owner TEXT NOT NULL REFERENCES members(id),ticket TEXT NOT NULL,model TEXT NOT NULL,
    PRIMARY KEY(owner,ticket))`);
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name='dream_collections'").get())return;
  db.exec(`CREATE TABLE dream_collections(owner TEXT NOT NULL REFERENCES members(id),model TEXT NOT NULL,day TEXT NOT NULL,ticket TEXT NOT NULL,
    PRIMARY KEY(owner,model,day),UNIQUE(owner,ticket))`);
  for(const {owner,value} of db.prepare('SELECT owner,value FROM saves WHERE key=?').all(dreamKey)){
    const s=JSON.parse(value),counts=placedCounts(readSave(db,owner,'dotroom')?.layouts,['A','B','C']);
    let changed=false;
    for(const k of s.collection){
      const key=stockKey(k),count=counts.get(key)||0;
      if(count>1){(s.stock??={})[key]=count;changed=true}
      const at=s.collectedAt?.[k];
      if(s.collectionSources?.[k]==='photo'&&Number.isFinite(at)&&at>0&&at<8640000000000000-86400000)
        db.prepare('INSERT OR IGNORE INTO dream_collections VALUES(?,?,?,?)').run(owner,key,dayAt(at),'legacy:'+key);
    }
    if(changed){s.revision++;writeDream(db,owner,s)}
  }
}
const furnitureLayouts=['dotroom','lg-miniroom.dot.my','lg-miniroom.dot.my.thinq'];
function placedFurnitureFor(db,id,except){
  const counts={};
  for(const key of furnitureLayouts){
    if(key===except)continue;
    for(const [sku,n] of Object.entries(shop.placedFurniture(readSave(db,id,key)?.layouts)))
      counts[sku]=(counts[sku]||0)+n;
  }
  return counts;
}
export function setupFurnitureStock(db){
  if(db.prepare('PRAGMA table_info(decor_owned)').all().some(column=>column.name==='quantity'))return;
  db.exec('ALTER TABLE decor_owned ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity>=1)');
  const keep=db.prepare('UPDATE decor_owned SET quantity=? WHERE owner=? AND sku=?');
  for(const {owner} of db.prepare('SELECT DISTINCT owner FROM decor_owned').all()){
    for(const [sku,count] of Object.entries(placedFurnitureFor(db,owner)))if(count>1)keep.run(count,owner,sku);
  }
}
export function decorQuantities(db,id){
  return Object.fromEntries(db.prepare('SELECT sku,quantity FROM decor_owned WHERE owner=?').all(id).map(row=>[row.sku,row.quantity]));
}
export function verifyFurnitureLayout(db,id,key,prior,next){
  if(!furnitureLayouts.includes(key))return;
  const before=shop.placedFurniture(prior?.layouts),after=shop.placedFurniture(next?.layouts);
  const owned=decorQuantities(db,id);
  const elsewhere=placedFurnitureFor(db,id,key);
  const rooms=Object.fromEntries(furnitureLayouts.map(source=>[source,source===key?prior?.layouts:readSave(db,id,source)?.layouts]));
  const grant=db.prepare('SELECT gangs,light_ids FROM thinq_light_grants WHERE owner=?').get(id);
  const registered={'lg-miniroom.dot.my.thinq':JSON.parse(grant?.light_ids||'[]'),'lg-miniroom.dot.my':shop.demoLightIds(readSave(db,id,dreamKey))};
  for(const [sku,count] of Object.entries(after)){
    if(shop.isLight(sku)){
      const my=key!=='dotroom',space=my?'my':'dream';
      const prev=shop.lightUse(sku,rooms,registered);
      const used=shop.lightUse(sku,{...rooms,[key]:next?.layouts},registered);
      const limit=shop.lightCapacity(my,owned[sku]||0,grant?.gangs||0,my?used.dream:used.my);
      if(used[space]>prev[space]&&used[space]>limit)problem(409,'이 방에 놓을 수 있는 조명을 모두 배치했어요.','furniture-limit');
      continue;
    }
    if(count<=(before[sku]||0))continue;
    if(count+(elsewhere[sku]||0)>(owned[sku]||0))problem(409,'보유한 가구를 모두 배치했어요.','furniture-limit');
  }
}
export function verifyDreamLayout(db,id,prior,next){
  const after=placedCounts(next?.layouts),before=placedCounts(prior?.layouts),s=readSave(db,id,dreamKey);
  for(const [key,count] of after){
    if(typeof key!=='string'||!key.startsWith('catalog:')||count<=(before.get(key)||0))continue;
    if(count>ownedCount(s,key)+(shop.switches[key]?1:0))problem(409,'보유한 수량을 모두 배치했어요. 다른 방에서 수납해 주세요.','stock-limit');
  }
}
export function receiveDreamPhoto(db,id,{key,code,ticket,preview,decision},now=Date.now()){
  if(typeof code!=='string'||!code||code.length>200||typeof key!=='string'||key.length>150||
     (!preview&&(typeof ticket!=='string'||!/^[-a-z0-9]{16,80}$/i.test(ticket))))problem(400,'촬영한 모델을 확인해 주세요.');
  const canonical=stockKey(key);
  if(!collectibleStockModel(key,code))problem(400,'등록 가능한 단품 모델을 확인해 주세요.');
  const day=dayAt(now);
  return atomic(db,()=>{
    const state=readSave(db,id,dreamKey)||{schemaVersion:1,revision:0,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[]};
    const seen=db.prepare('SELECT 1 FROM dream_collections WHERE owner=? AND model=? AND day=?').get(id,canonical,day);
    const prior=!preview&&db.prepare('SELECT model FROM dream_photo_requests WHERE owner=? AND ticket=?').get(id,ticket);
    if(prior&&prior.model!==canonical)problem(409,'다른 촬영에 사용한 요청이에요.');
    const count=ownedCount(state,key);
    if(!preview&&!prior)db.prepare('INSERT INTO dream_photo_requests VALUES(?,?,?)').run(id,ticket,canonical);
    if(preview||seen||prior)return {added:false,today:!!seen,count,value:preview?undefined:JSON.stringify(state)};
    db.prepare('INSERT INTO dream_collections VALUES(?,?,?,?)').run(id,canonical,day,ticket);
    if(!count)state.collection.push(key);
    (state.stock??={})[canonical]=count+1;
    (state.collectedAt??={})[key]=now;
    (state.collectionSources??={})[key]=decision==='search'?'catalog':'photo';
    if(decision==='search'){
      if(state.photoSelections)delete state.photoSelections[key];
    }else (state.photoSelections??={})[key]={provider:'lg-camera',decision:decision==='corrected'?'corrected':'confirmed'};
    state.revision++;
    creditCollection(db,id,[key]);
    return {added:true,count:count+1,value:writeDream(db,id,state)};
  });
}

export function setupCollectionBackfill(db){
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pending_collection_rewards'").get())return;
  db.exec(`CREATE TABLE pending_collection_rewards(owner TEXT PRIMARY KEY REFERENCES members(id));
    INSERT INTO pending_collection_rewards SELECT DISTINCT owner FROM saves WHERE key IN ('lg-miniroom.state','lg-miniroom.state.thinq');
    UPDATE rewards SET half_xp=1 WHERE kind='collection' AND half_xp=0;`);
}
// A newly collected model pays 20 coins and 10 EXP (half_xp counts half points, so 20). The old backfill below
// passes its small amounts, so accounts migrated from the first version keep what they were promised.
export const collectionReward={points:20,halfXp:20};
export function creditCollection(db,id,keys,halfXp=collectionReward.halfXp,points=collectionReward.points){
  for(const key of new Set(keys)){
    const model=identity(key);
    if(model)grant(db,id,'collection',model,points,halfXp);
  }
}
export function settleOldCollection(db,id){
  if(!db.prepare('SELECT 1 FROM pending_collection_rewards WHERE owner=?').get(id))return;
  const settle=()=>{
    for(const home of states(db,id))creditCollection(db,id,home.collection||[],1,1);
    db.prepare('DELETE FROM pending_collection_rewards WHERE owner=?').run(id);
  };
  if(db.isTransaction)settle();else atomic(db,settle);
}
export function creditFirstPlacement(db,id){
  if(db.prepare("SELECT 1 FROM rewards WHERE owner=? AND kind='tutorial' AND event='first-placement'").get(id))return false;
  const keys=new Set(states(db,id).flatMap(h=>h.collection||[]));
  const layout=db.prepare("SELECT value FROM saves WHERE owner=? AND key='dotroom'").get(id);
  const activeItems=layout?JSON.parse(layout.value).layouts?.A:[];
  const placed=Array.isArray(activeItems)&&activeItems.some(o=>o&&!o.exhibit&&keys.has(o.k)&&identity(o.k));
  return placed && !!grant(db,id,'tutorial','first-placement',300,6);
}
export function claim(db,id){
  settleOldCollection(db,id);
  const firstPlacement=creditFirstPlacement(db,id);
  for(const copy of db.prepare('SELECT id,recipe FROM imports WHERE owner=?').all(id))
    rewardImport(db,id,copy.id,JSON.parse(copy.recipe));
  return firstPlacement;
}
export function levelFor(xp){return Math.min(99,1+Math.floor(xp/10))}
export function walletSummary(db,id){
  const usage=db.prepare('SELECT * FROM dream_usage WHERE owner=?').get(id);
  if(usage?.session===equipSession&&usage.weight){
    const settle=()=>setDreamEquipmentWeight(db,id,null);
    if(db.isTransaction)settle();else atomic(db,settle);
  }
  settleOldCollection(db,id);
  const totals=db.prepare('SELECT coalesce(sum(points),0) points,coalesce(sum(half_xp),0) half FROM rewards WHERE owner=?').get(id);
  const xp=totals.half/2;
  return {points:totals.points,xp,level:levelFor(xp)};
}
export function wallet(db,id){
  // Recover old eligible placements automatically after removing the manual claim button.
  creditFirstPlacement(db,id);
  const summary=walletSummary(db,id);
  const counts=Object.fromEntries(db.prepare('SELECT kind,count(*) n FROM rewards WHERE owner=? GROUP BY kind').all(id).map(r=>[r.kind,r.n]));
  const coupons=db.prepare('SELECT family,import_id AS importId,created FROM coupons WHERE owner=? AND family<>? ORDER BY created,family').all(id,'커튼');
  const history=db.prepare('SELECT kind,points,created FROM rewards WHERE owner=? ORDER BY created DESC,rowid DESC LIMIT 30').all(id);
  const usage=db.prepare('SELECT session,weight,elapsed_ms FROM dream_usage WHERE owner=?').get(id);
  return {...summary,counts,coupons:coupons.map(couponCard),history,
    daily:dailyStatus(db,id),decor:ownedDecor(db,id),dreamMinutes:Math.floor((usage?.elapsed_ms||0)/60000),
    dreamHourlyXp:usage?.session===equipSession?usage.weight/2:0};
}

const problem=(status,message,code,extra)=>{throw Object.assign(new Error(message),{status,code,...extra})};
export function atomic(db,fn){
  db.exec('BEGIN IMMEDIATE');
  try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}
}
// [key, name, coins, EXP]. A quest pays its coins and EXP together when the day's rewards are claimed.
const tasks=[['friend-visit','친구 드림룸 방문하기',30,5],['note','친구 방명록 남기기',20,5],
  ['stranger','모르는 사람 드림룸 구경하기',30,5],['import','친구 루틴 가져오기',50,10]];
const dailyBonus={points:50,xp:15};
const dayAt=now=>new Date(now+9*3600000).toISOString().slice(0,10);
// A discovery is persisted by the existing placement/preview flow. Custom routines must be saved.
export function routineExperience(db,id,{action,templateId,space,product},now=Date.now()){
  if(typeof templateId!=='string'||!templateId||templateId.length>120)problem(400,'루틴을 확인해 주세요.');
  if(action!=='read'&&action!=='run')problem(400,'루틴 동작을 확인해 주세요.');
  if(space!=='dream')return {xp:0};
  if(action==='read'){
    const card=activeCard(templateId)&&db.prepare('SELECT card FROM dex_award WHERE owner=? AND card=?').get(id,templateId);
    if(!card)return {xp:0};
    // An older client may already have claimed the same card under its scene name.
    const event=Object.keys(legacyCards).find(scene=>legacyCards[scene]===templateId)??templateId;
    return {xp:grant(db,id,'routine-read',event,0,6)?3:0};
  }
  if(typeof product!=='string'||!readSave(db,id,'dotroom')?.layouts?.A?.some(o=>o?.k===product&&!o.exhibit))return {xp:0};
  if(!states(db,id).some(s=>s.savedRoutines?.some(r=>r.templateId===templateId&&Object.values(r.bindings||{}).some(Boolean))))return {xp:0};
  return {xp:grant(db,id,'routine-run',dayAt(now),0,4)?2:0};
}
// Records today's quest. Returns the quest when this call completed it for the first time today,
// so the screen where it happened can say "미션 성공"; null when it was already done.
export function markDaily(db,id,task,now=Date.now()){
  const day=dayAt(now);
  if(!db.prepare('INSERT OR IGNORE INTO daily_activity VALUES(?,?,?)').run(id,day,task).changes)return null;
  const quest=tasks.find(([key])=>key===task);if(!quest)return null;
  const done=db.prepare('SELECT COUNT(*) AS n FROM daily_activity WHERE owner=? AND day=?').get(id,day).n;
  return {key:quest[0],name:quest[1],points:quest[2],xp:quest[3],done:Math.min(done,tasks.length),total:tasks.length};
}
function dailyStatus(db,id,now=Date.now()){
  const day=dayAt(now);
  const done=new Set(db.prepare('SELECT task FROM daily_activity WHERE owner=? AND day=?').all(id,day).map(r=>r.task));
  const paid=new Set(db.prepare("SELECT event FROM rewards WHERE owner=? AND kind='daily' AND event LIKE ?").all(id,day+'/%').map(r=>r.event));
  return {day,bonus:dailyBonus.points,bonusXp:dailyBonus.xp,bonusPaid:paid.has(day+'/bonus'),
    tasks:tasks.map(([key,name,points,xp])=>({key,name,points,xp,done:done.has(key),paid:paid.has(day+'/'+key)}))};
}
export function claimDaily(db,id,now=Date.now()){
  const daily=dailyStatus(db,id,now);
  for(const task of daily.tasks)if(task.done)grant(db,id,'daily',daily.day+'/'+task.key,task.points,task.xp*2);
  if(daily.tasks.every(t=>t.done))grant(db,id,'daily',daily.day+'/bonus',daily.bonus,daily.bonusXp*2);
}
export function ownedDecor(db,id){return db.prepare('SELECT sku FROM decor_owned WHERE owner=?').all(id).map(r=>r.sku)}
function couponCard(c){
  const row=products().prepare('SELECT model_name AS model,product_name AS name FROM products WHERE category=? AND image_id IS NOT NULL ORDER BY model_name LIMIT 1').get(c.family);
  return {...c,product:row||null};
}
export function trade(db,id,{ticket,kind,item,quantity=1}){
  if(!Number.isSafeInteger(quantity)||quantity<1)problem(400,'거래 수량을 확인해 주세요.');
  if(typeof ticket!=='string'||!/^[-a-z0-9]{16,80}$/i.test(ticket)||typeof item!=='string'||!['buy','sell'].includes(kind))problem(400,'거래 정보를 확인해 주세요.');
  return atomic(db,()=>{
    const receipt=db.prepare('SELECT kind,item,points,quantity FROM shop_receipts WHERE owner=? AND ticket=?').get(id,ticket);
    if(receipt){
      if(receipt.item!==item||receipt.kind!==kind||receipt.quantity!==quantity)problem(409,'이 요청은 다른 거래에 사용됐어요.');
      return receipt;
    }
    if(kind==='buy'&&!shop.listings.buy.includes(item))problem(409,'현재 거래할 수 없는 상품이에요.','item-unlisted');
    if(kind==='buy'&&quantity!==1&&!shop.goods[item]?.w)problem(400,'이 상품은 한 개씩만 거래할 수 있어요.');
    let points;
    if(kind==='buy'){
      const bundle=item==='retro-set',goods=bundle?shop.set:shop.goods[item];
      if(!bundle&&!Object.hasOwn(shop.goods,item))problem(400,'상점에서 상품을 골라 주세요.');
      const items=bundle?shop.set.items:[item],owned=ownedDecor(db,id);
      if((bundle||!goods.w)&&items.some(k=>owned.includes(k)))problem(409,'이미 보유한 장식이 포함돼 있어요.','already-owned');
      points=-goods.price*quantity;
      if(!Number.isSafeInteger(points))problem(400,'구매 수량을 확인해 주세요.');
      const balance=db.prepare('SELECT coalesce(sum(points),0) AS n FROM rewards WHERE owner=?').get(id).n;
      if(balance+points<0)problem(409,'포인트가 부족해요.');
      const add=db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,?) ON CONFLICT(owner,sku) DO UPDATE SET quantity=quantity+excluded.quantity');
      for(const sku of items)add.run(id,sku,quantity);
    }else{
      const key=stockKey(item);
      if(!collectibleStockModel(key))
        problem(409,'매입 가능한 단품 모델을 선택해 주세요.','item-unlisted');
      const state=readSave(db,id,dreamKey),owned=ownedCount(state,key);
      if(!owned||!state.collection.some(k=>stockKey(k)===key))problem(409,'드림룸에 이 수집품이 없어요.','collection-missing');
      if(owned<2)problem(409,'마지막 한 대는 보관해요. 같은 모델을 두 대 이상 수집하면 판매할 수 있어요.','last-unit');
      const placed=placedCounts(readSave(db,id,'dotroom')?.layouts).get(key)||0;
      if(placed>=owned)problem(409,'배치된 제품을 먼저 수납해 주세요.','stock-in-use');
      if(quantity>owned-Math.max(1,placed))problem(409,'판매 가능 수량이 부족해요.','stock-insufficient');
      state.stock[key]=owned-quantity;
      state.revision++;writeDream(db,id,state);
      points=shop.salePrice(item)*quantity;
      if(!Number.isSafeInteger(points))problem(400,'판매 수량을 확인해 주세요.');
    }
    grant(db,id,kind,ticket,points,0);
    db.prepare('INSERT INTO shop_receipts(owner,ticket,kind,item,points,quantity) VALUES(?,?,?,?,?,?)').run(id,ticket,kind,item,points,quantity);
    return {kind,item,points,quantity};
  });
}
// Bought floor blocks per room as grid cells beyond the base 2 x 2, e.g. {A:{cells:[[0,2],[2,0]]}}.
// Earlier purchases are read the same way: the 8→12평 rectangle is one block in front of each half,
// and {left,right} counts are blocks in front of the left and right halves.
const cellsKey=cells=>cells.map(([x,y])=>x+','+y).sort().join(';');
export function roomFloors(db,id){
  const floors={};
  for(const r of db.prepare('SELECT room FROM room_expansions WHERE owner=?').all(id))floors[r.room]={cells:[[0,2],[1,2]]};
  for(const r of db.prepare('SELECT room,left_blocks,right_blocks FROM room_floors WHERE owner=?').all(id)){
    const cells=[];
    for(let i=0;i<r.left_blocks;i++)cells.push([0,2+i]);
    for(let i=0;i<r.right_blocks;i++)cells.push([1,2+i]);
    floors[r.room]={cells};
  }
  for(const r of db.prepare('SELECT room,cells FROM room_cells WHERE owner=?').all(id))floors[r.room]={cells:JSON.parse(r.cells)};
  return floors;
}
// Runs inside the member DB startup transaction. Existing purchases keep their cell IDs.
export function migrateSquareFloors(db){
  db.exec('CREATE TABLE IF NOT EXISTS room_geometry_versions(version INTEGER PRIMARY KEY)');
  if(db.prepare('SELECT 1 FROM room_geometry_versions WHERE version=1').get())return;
  const oldDepth=32,newDepth=expansions.A.block.d;
  const shift=y=>Math.floor(y/oldDepth)*(newDepth-oldDepth);
  for(const {id} of db.prepare('SELECT id FROM members').all()){
    const loft=db.prepare("SELECT stair FROM room_lofts WHERE owner=? AND room='A'").get(id);
    if(!loft&&!roomFloors(db,id).A?.cells?.length)continue;
    if(loft){
      const stair=JSON.parse(loft.stair);
      stair.y+=shift(stair.y);
      db.prepare("UPDATE room_lofts SET stair=? WHERE owner=? AND room='A'").run(JSON.stringify(stair),id);
    }
    const saved=readSave(db,id,'dotroom');
    let moved=false;
    for(const item of saved?.layouts?.A||[]){
      if(!Number.isFinite(item.y)||item.y<oldDepth)continue;
      item.y+=shift(item.y);
      moved=true;
    }
    if(moved)db.prepare("UPDATE saves SET value=? WHERE owner=? AND key='dotroom'").run(JSON.stringify(saved),id);
  }
  db.prepare('INSERT INTO room_geometry_versions VALUES(1)').run();
}
// One purchase of the chosen blocks: coins and the larger floor are written in the same transaction, so a
// failure leaves both untouched. Each new block must touch the floor (or another new block) and lie in front
// of or to the right of the walls. The client sends the floor it saw (`from`); if the room changed meanwhile
// nothing is charged. Retrying with the same ticket returns the first result without charging again.
export function expandRoom(db,id,{ticket,room,space='dream',add,from}){
  const cell=c=>Array.isArray(c)&&c.length===2&&c.every(v=>Number.isSafeInteger(v)&&v>=0);
  if(typeof ticket!=='string'||!/^[-a-z0-9]{16,80}$/i.test(ticket)||room!=='A'||!['dream','my'].includes(space)||
    !Array.isArray(add)||!add.length||add.length>40||!add.every(cell)||!Array.isArray(from)||!from.every(cell))
    problem(400,'넓힐 곳을 확인해 주세요.');
  const {price,maxCellCoordinate}=expansions[room],cost=price*add.length;
  const floorKey=space==='my'?'my-'+room:room;
  if(add.some(([x,y])=>x>maxCellCoordinate||y>maxCellCoordinate))problem(400,'넓힐 곳을 확인해 주세요.');
  const result=atomic(db,()=>{
    const current=roomFloors(db,id)[floorKey]||{cells:[]};
    const receipt=db.prepare('SELECT kind,item FROM shop_receipts WHERE owner=? AND ticket=?').get(id,ticket);
    // A receipt can refer to an earlier, smaller floor. A new purchase must match the current floor.
    if(from.length>current.cells.length||(!receipt&&(from.length!==current.cells.length||cellsKey(current.cells)!==cellsKey(from))))
      problem(409,'방 모양이 바뀌었어요. 다시 골라 주세요.','floor-changed',{floor:current});
    const item=floorKey+':'+cellsKey(from)+'+'+cellsKey(add);
    if(receipt){
      if(receipt.kind!=='expand'||receipt.item!==item)problem(409,'이 요청은 다른 거래에 사용됐어요.');
      return {charged:0};
    }
    const have=new Set(['0,0','1,0','0,1','1,1',...current.cells.map(([x,y])=>x+','+y)]),wanted=new Map(add.map(([x,y])=>[x+','+y,[x,y]]));
    if(wanted.size!==add.length||[...wanted.keys()].some(k=>have.has(k)))problem(400,'이미 있는 바닥이에요.');
    // Every chosen block has to join the floor through its neighbours.
    for(let grew=true;grew&&wanted.size;){
      grew=false;
      for(const [k,[x,y]] of wanted)if([[x-1,y],[x+1,y],[x,y-1],[x,y+1]].some(([u,v])=>have.has(u+','+v))){have.add(k);wanted.delete(k);grew=true}
    }
    if(wanted.size)problem(400,'바닥에 붙은 곳만 넓힐 수 있어요.');
    const balance=db.prepare('SELECT coalesce(sum(points),0) AS n FROM rewards WHERE owner=?').get(id).n;
    if(balance<cost)problem(409,(cost-balance)+'코인이 더 필요해요.','not-enough',{need:cost-balance});
    grant(db,id,'expand',ticket,-cost,0);
    db.prepare('INSERT INTO room_cells VALUES(?,?,?) ON CONFLICT(owner,room) DO UPDATE SET cells=excluded.cells')
      .run(id,floorKey,JSON.stringify([...current.cells,...add]));
    db.prepare('INSERT INTO shop_receipts(owner,ticket,kind,item,points) VALUES(?,?,?,?,?)').run(id,ticket,'expand',item,-cost);
    return {charged:cost};
  });
  const floors=roomFloors(db,id);
  return {...result,room,space,floor:floors[floorKey],floors,points:wallet(db,id).points};
}
// Lofts (복층) per room: {A:{cells:[[cx,cy],...], stair:{x,y,dir}}}.
export function roomLofts(db,id){
  const out={};
  if(Object.values(expansions).every(p=>p.loft?.enabled===false))return out;
  for(const r of db.prepare('SELECT room,cells,stair FROM room_lofts WHERE owner=?').all(id))out[r.room]={cells:JSON.parse(r.cells),stair:JSON.parse(r.stair)};
  return out;
}
// Build a loft: one 2평 block against a back wall (first row or column) and its stair. The stair must stand on open
// ground floor and its top must meet the block's edge. Lofts bought earlier in other shapes are kept as they are.
// A stair stands on open ground floor (not under the loft) and its top step meets an edge of the loft.
function checkStair(plan,floor,loft,stair){
  const {w:cw,d:cd}=plan.block,c=plan.loft.stair,run=c.steps*c.tread;
  const box=stair.dir==='right'?{x0:stair.x,x1:stair.x+run,y0:stair.y,y1:stair.y+c.width}:{x0:stair.x,x1:stair.x+c.width,y0:stair.y,y1:stair.y+run};
  for(let cx=Math.floor(box.x0/cw);cx*cw<box.x1;cx++)for(let cy=Math.floor(box.y0/cd);cy*cd<box.y1;cy++)
    if(box.x0<0||box.y0<0||!floor.has(cx+','+cy)||loft.has(cx+','+cy))problem(400,'계단은 복층 아래가 아닌 1층 바닥에 놓여야 해요.');
  const meets=stair.dir==='front'
    ?stair.y%cd===0&&Array.from({length:c.width},(_,i)=>Math.floor((stair.x+i)/cw)).every(cx=>loft.has(cx+','+(stair.y/cd-1)))
    :stair.x%cw===0&&Array.from({length:c.width},(_,i)=>Math.floor((stair.y+i)/cd)).every(cy=>loft.has((stair.x/cw-1)+','+cy));
  if(!meets)problem(400,'계단 꼭대기가 복층 가장자리에 닿아야 해요.');
}
const validStair=s=>s&&Number.isInteger(s.x)&&Number.isInteger(s.y)&&s.x>=0&&s.y>=0&&s.x<=4000&&s.y<=4000&&['front','right'].includes(s.dir);
// 계단 옮기기: the stair of a built loft moves, free, to another open edge of the loft. The page sends the stair it saw
// (from); when another tab moved it meanwhile nothing changes. Sending the same move again just answers the result.
export function moveLoftStair(db,id,{room,stair,from}){
  const plan=expansions[room];
  if(!plan?.loft||!validStair(stair)||!validStair(from))problem(400,'계단 위치를 확인해 주세요.');
  if(plan.loft.enabled===false)problem(409,'지금은 복층을 바꿀 수 없어요.','loft-off');
  const same=(a,b)=>a.x===b.x&&a.y===b.y&&a.dir===b.dir;
  atomic(db,()=>{
    const current=roomLofts(db,id)[room];
    if(!current)problem(409,'먼저 복층을 만들어 주세요.','no-loft');
    if(same(current.stair,stair))return;
    if(!same(current.stair,from))problem(409,'계단이 이미 다른 곳으로 옮겨졌어요. 다시 골라 주세요.','stair-changed',{loft:current});
    const floor=new Set(['0,0','1,0','0,1','1,1',...(roomFloors(db,id)[room]?.cells||[]).map(([x,y])=>x+','+y)]);
    checkStair(plan,floor,new Set(current.cells.map(([x,y])=>x+','+y)),stair);
    db.prepare('UPDATE room_lofts SET stair=? WHERE owner=? AND room=?').run(JSON.stringify({x:stair.x,y:stair.y,dir:stair.dir}),id,room);
  });
  return {room,loft:roomLofts(db,id)[room]};
}
export function buildLoft(db,id,{ticket,room,cells,stair}){
  const plan=expansions[room],cell=c=>Array.isArray(c)&&c.length===2&&c.every(v=>Number.isInteger(v)&&v>=0&&v<=40);
  if(typeof ticket!=='string'||!/^[-a-z0-9]{16,80}$/i.test(ticket)||!plan?.loft||!Array.isArray(cells)||!cells.length||cells.length>200||!cells.every(cell)||
    !stair||!Number.isInteger(stair.x)||!Number.isInteger(stair.y)||!['front','right'].includes(stair.dir))problem(400,'복층 정보를 확인해 주세요.');
  if(plan.loft.enabled===false)problem(409,'지금은 복층을 만들 수 없어요.','loft-off');
  if(cells.length!==1)problem(400,'복층은 2평 한 칸으로 시작해요.','loft-one');
  const cost=plan.loft.price*cells.length,{w:cw,d:cd}=plan.block,c=plan.loft.stair,run=c.steps*c.tread;
  const result=atomic(db,()=>{
    const item=room+':loft:'+cellsKey(cells)+':'+stair.dir+stair.x+','+stair.y;
    const receipt=db.prepare('SELECT kind,item FROM shop_receipts WHERE owner=? AND ticket=?').get(id,ticket);
    if(receipt){if(receipt.kind!=='loft'||receipt.item!==item)problem(409,'이 요청은 다른 거래에 사용됐어요.');return {charged:0}}
    if(db.prepare('SELECT 1 FROM room_lofts WHERE owner=? AND room=?').get(id,room))problem(409,'이미 복층이 있어요.','loft-exists');
    const floor=new Set(['0,0','1,0','0,1','1,1',...(roomFloors(db,id)[room]?.cells||[]).map(([x,y])=>x+','+y)]);
    const loft=new Set(cells.map(([x,y])=>x+','+y));
    if(loft.size!==cells.length||[...loft].some(k=>!floor.has(k)))problem(400,'복층은 1층 바닥 위에만 만들어요.');
    const limit=Math.floor(floor.size*.4);
    if(loft.size>limit)problem(409,'복층은 1층 면적의 40%('+limit*plan.blockPyeong+'평)까지 만들 수 있어요.','loft-limit');
    if(!cells.some(([x,y])=>x===0||y===0))problem(400,'복층은 뒤쪽 벽에 붙여 만들어요.');
    const seen=new Set([cells[0].join(',')]),todo=[cells[0]];
    while(todo.length){const [x,y]=todo.pop();for(const [u,v] of [[x+1,y],[x-1,y],[x,y+1],[x,y-1]])if(loft.has(u+','+v)&&!seen.has(u+','+v)){seen.add(u+','+v);todo.push([u,v])}}
    if(seen.size!==loft.size)problem(400,'복층 칸이 서로 이어져야 해요.');
    checkStair(plan,floor,loft,stair);
    const balance=db.prepare('SELECT coalesce(sum(points),0) AS n FROM rewards WHERE owner=?').get(id).n;
    if(balance<cost)problem(409,(cost-balance)+'코인이 더 필요해요.','not-enough',{need:cost-balance});
    grant(db,id,'loft',ticket,-cost,0);
    db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(id,room,JSON.stringify(cells),JSON.stringify({x:stair.x,y:stair.y,dir:stair.dir}));
    db.prepare('INSERT INTO shop_receipts(owner,ticket,kind,item,points) VALUES(?,?,?,?,?)').run(id,ticket,'loft',item,-cost);
    return {charged:cost};
  });
  return {...result,room,loft:roomLofts(db,id)[room],points:wallet(db,id).points};
}
// Grow a loft by one block per purchase. The block must be ground floor, share a side with the loft, and stay off the stair;
// the loft may reach 40% of the ground floor (rounded down to blocks). A loft built larger under an earlier
// rule is kept, but cannot grow until the floor allows it.
export function expandLoft(db,id,{ticket,room,add,from,layoutKey,before}){
  const plan=expansions[room],cell=c=>Array.isArray(c)&&c.length===2&&c.every(v=>Number.isInteger(v)&&v>=0&&v<=40);
  if(typeof ticket!=='string'||!/^[-a-z0-9]{16,80}$/i.test(ticket)||!plan?.loft||!Array.isArray(add)||!add.length||add.length>40||!add.every(cell)||
    !Array.isArray(from)||!from.every(cell))problem(400,'넓힐 곳을 확인해 주세요.');
  if(plan.loft.enabled===false)problem(409,'지금은 복층을 넓힐 수 없어요.','loft-off');
  if(add.length!==1)problem(400,'복층은 한 번에 2평씩 넓혀요.','loft-one');
  const cost=plan.loft.price*add.length,{w:cw,d:cd}=plan.block,c=plan.loft.stair,run=c.steps*c.tread;
  const result=atomic(db,()=>{
    const item=room+':loft+:'+cellsKey(from)+'+'+cellsKey(add);
    const receipt=db.prepare('SELECT kind,item FROM shop_receipts WHERE owner=? AND ticket=?').get(id,ticket);
    if(receipt){if(receipt.kind!=='loft'||receipt.item!==item)problem(409,'이 요청은 다른 거래에 사용됐어요.');return {charged:0}}
    if(layoutKey!==undefined){
      if(!furnitureLayouts.includes(layoutKey))problem(400,'방을 다시 선택해 주세요.');
      const saved=db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(id,layoutKey)?.value??null;
      if(saved!==before)problem(409,'다른 곳에서 배치가 바뀌었어요. 새로고침한 뒤 다시 골라 주세요.','layout-changed');
    }
    const current=roomLofts(db,id)[room];
    if(!current)problem(409,'먼저 복층을 만들어 주세요.','no-loft');
    if(cellsKey(current.cells)!==cellsKey(from))problem(409,'복층 모양이 바뀌었어요. 다시 골라 주세요.','loft-changed',{loft:current});
    const floor=new Set(['0,0','1,0','0,1','1,1',...(roomFloors(db,id)[room]?.cells||[]).map(([x,y])=>x+','+y)]);
    const limit=Math.floor(floor.size*.4),total=current.cells.length+add.length;
    if(total>limit){
      const need=Math.ceil(total/.4)*plan.blockPyeong;
      problem(409,'복층을 '+total*plan.blockPyeong+'평으로 넓히려면 1층이 '+need+'평 이상이어야 해요.','loft-limit',{need});
    }
    const have=new Set(current.cells.map(([x,y])=>x+','+y)),wanted=new Map(add.map(([x,y])=>[x+','+y,[x,y]]));
    const s=current.stair,box=s.dir==='right'?{x0:s.x,x1:s.x+run,y0:s.y,y1:s.y+c.width}:{x0:s.x,x1:s.x+c.width,y0:s.y,y1:s.y+run};
    const stairCells=new Set();
    for(let cx=Math.floor(box.x0/cw);cx*cw<box.x1;cx++)for(let cy=Math.floor(box.y0/cd);cy*cd<box.y1;cy++)stairCells.add(cx+','+cy);
    if(wanted.size!==add.length||[...wanted.keys()].some(k=>have.has(k)||!floor.has(k)||stairCells.has(k)))problem(400,'1층 바닥이 있고 계단이 없는 곳만 넓힐 수 있어요.');
    for(let grew=true;grew&&wanted.size;){
      grew=false;
      for(const [k,[x,y]] of wanted)if([[x-1,y],[x+1,y],[x,y-1],[x,y+1]].some(([u,v])=>have.has(u+','+v))){have.add(k);wanted.delete(k);grew=true}
    }
    if(wanted.size)problem(400,'복층에 붙은 곳만 넓힐 수 있어요.');
    const balance=db.prepare('SELECT coalesce(sum(points),0) AS n FROM rewards WHERE owner=?').get(id).n;
    if(balance<cost)problem(409,(cost-balance)+'코인이 더 필요해요.','not-enough',{need:cost-balance});
    grant(db,id,'loft',ticket,-cost,0);
    db.prepare('UPDATE room_lofts SET cells=? WHERE owner=? AND room=?').run(JSON.stringify([...current.cells,...add]),id,room);
    db.prepare('INSERT INTO shop_receipts(owner,ticket,kind,item,points) VALUES(?,?,?,?,?)').run(id,ticket,'loft',item,-cost);
    return {charged:cost};
  });
  return {...result,room,loft:roomLofts(db,id)[room],points:wallet(db,id).points};
}
// What each 2평 block cost when it was bought, read back from the purchase receipts: the 8→12평 rectangle (item 'A',
// two blocks), the left/right blocks ('A:L,R+l,r', l and r are 0 or 1), grid blocks ('A:from+add'), the loft's first
// blocks ('A:loft:cells:stair') and its growth ('A:loft+:from+add'). Each receipt is split evenly over its blocks.
// A block refunded once is not refunded again from the same receipt.
function blockPayments(db,id,room,layer){
  const rows=db.prepare(`SELECT s.ticket,s.kind,s.item,s.points,coalesce(r.created,0) AS created FROM shop_receipts s
    LEFT JOIN rewards r ON r.owner=s.owner AND r.kind=s.kind AND r.event=s.ticket WHERE s.owner=? AND s.kind=?`).all(id,layer==='loft'?'loft':'expand');
  const parse=list=>list?list.split(';').filter(Boolean).map(c=>c.split(',').map(Number)):[];
  const out=new Map();
  for(const r of rows){
    let cells=null;
    if(layer==='ground'){
      if(r.item===room)cells=[[0,2],[1,2]];
      else if(r.item.startsWith(room+':')){
        const [from,add]=r.item.slice(room.length+1).split('+');
        const [ax,ay]=(add||'').split(',').map(Number);
        if(/^\d+,\d+$/.test(from)&&/^\d+,\d+$/.test(add||'')&&ax<2&&ay<2){
          const [L,R]=from.split(',').map(Number);cells=[];if(ax)cells.push([0,2+L]);if(ay)cells.push([1,2+R]);
        }else cells=parse(add);
      }
    }else if(r.item.startsWith(room+':loft:'))cells=parse(r.item.split(':')[2]);
    else if(r.item.startsWith(room+':loft+:'))cells=parse(r.item.slice((room+':loft+:').length).split('+')[1]);
    if(!cells?.length||-r.points%cells.length)continue;
    for(const [x,y] of cells){const k=x+','+y;if(!out.has(k))out.set(k,[]);out.get(k).push({source:r.ticket,points:-r.points/cells.length,created:r.created})}
  }
  return out;
}
function refundFor(db,id,room,layer,k){
  const tag=(layer==='loft'?'l:':'g:')+k;
  const paid=(blockPayments(db,id,room,layer).get(k)||[]).filter(p=>!db.prepare('SELECT 1 FROM room_refunds WHERE owner=? AND source=? AND cell=?').get(id,p.source,tag));
  paid.sort((a,b)=>a.created-b.created);
  const last=paid.at(-1);
  return last?{points:last.points,source:last.source,tag}:{points:0,source:null,tag};
}
// 줄이기: take one 2평 block off the ground floor or the loft. Coins come back from that block's own receipt (or not at
// all when no receipt shows what it cost), the layout the page computed (furniture off the new floor taken back to the
// inventory) is written in the same transaction, and the same ticket never refunds twice. With quote the server only
// answers what would happen.
export function shrinkRoom(db,id,{ticket,room,layer,cell,from,loftFrom,before,layout,quote}){
  const plan=expansions[room],rules=expansions.shrink,ok=c=>Array.isArray(c)&&c.length===2&&c.every(v=>Number.isInteger(v)&&v>=0&&v<=40);
  if(!plan||!['ground','loft'].includes(layer)||!ok(cell)||!Array.isArray(from)||!from.every(ok)||(loftFrom!=null&&(!Array.isArray(loftFrom)||!loftFrom.every(ok)))||
    (!quote&&(typeof ticket!=='string'||!/^[-a-z0-9]{16,80}$/i.test(ticket)||typeof layout!=='string'||layout.length>900000||(before!=null&&typeof before!=='string'))))
    problem(400,'줄일 곳을 확인해 주세요.');
  const k=rules.key(...cell);
  const run=()=>{
    const item=room+':'+layer+':'+k+':'+cellsKey(layer==='loft'?loftFrom||[]:from);
    const receipt=!quote&&db.prepare('SELECT kind,item,points FROM shop_receipts WHERE owner=? AND ticket=?').get(id,ticket);
    if(receipt){
      if(receipt.kind!=='shrink'||receipt.item!==item)problem(409,'이 요청은 다른 거래에 사용됐어요.');
      return {charged:0,refund:receipt.points,repeated:true};
    }
    const current=roomFloors(db,id)[room]||{cells:[]},loft=roomLofts(db,id)[room]||null;
    if(cellsKey(current.cells)!==cellsKey(from)||cellsKey(loft?.cells||[])!==cellsKey(loftFrom||[]))
      problem(409,'방 모양이 바뀌었어요. 다시 골라 주세요.','floor-changed',{floor:current,loft});
    const floor=new Set([...rules.base,...current.cells.map(([x,y])=>x+','+y)]);
    let issue,demolish=false;
    if(layer==='ground')issue=rules.groundIssue(plan,floor,loft,k);
    else{
      if(!loft)problem(409,'복층이 없어요.','no-loft');
      issue=rules.loftIssue(plan,loft,k);demolish=!issue&&loft.cells.length===1;
    }
    if(issue)problem(409,issue.message,issue.code,{blockers:issue.blockers||null});
    const refund=refundFor(db,id,room,layer,k);
    if(quote)return {refund:refund.points,verified:!!refund.source,demolish};
    const saved=db.prepare("SELECT value FROM saves WHERE owner=? AND key='dotroom'").get(id)?.value??null;
    if(saved!==(before??null))problem(409,'다른 곳에서 배치가 바뀌었어요. 새로고침한 뒤 다시 골라 주세요.','layout-changed');
    let next;try{next=JSON.parse(layout)}catch{}
    const old=JSON.parse(saved||'null');
    if(!next?.layouts||!['A','B','C'].includes(next.room))problem(400,'배치 저장 형식을 확인하세요.');
    // The new layout may only take things out of the room: every item still there is unchanged.
    const was=new Map((old?.layouts?.[room]||[]).map(o=>[o.id,JSON.stringify(o)]));
    if(!(next.layouts[room]||[]).every(o=>was.get(o?.id)===JSON.stringify(o)))problem(400,'줄이기에서는 가구를 빼기만 할 수 있어요.');
    if(layer==='ground'){
      const rest=current.cells.filter(([x,y])=>x+','+y!==k);
      db.prepare('INSERT INTO room_cells VALUES(?,?,?) ON CONFLICT(owner,room) DO UPDATE SET cells=excluded.cells').run(id,room,JSON.stringify(rest));
    }else if(demolish)db.prepare('DELETE FROM room_lofts WHERE owner=? AND room=?').run(id,room);
    else db.prepare('UPDATE room_lofts SET cells=? WHERE owner=? AND room=?').run(JSON.stringify(loft.cells.filter(([x,y])=>x+','+y!==k)),id,room);
    db.prepare("INSERT INTO saves(owner,key,value) VALUES(?,'dotroom',?) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value").run(id,layout);
    if(refund.points)grant(db,id,'shrink',ticket,refund.points,0);
    db.prepare('INSERT INTO room_refunds VALUES(?,?,?,?,?)').run(id,refund.source||'none:'+ticket,refund.tag,ticket,refund.points);
    db.prepare('INSERT INTO shop_receipts(owner,ticket,kind,item,points) VALUES(?,?,?,?,?)').run(id,ticket,'shrink',item,refund.points);
    return {charged:0,refund:refund.points,verified:!!refund.source,demolish};
  };
  const result=quote?run():atomic(db,run);
  if(quote)return result;
  const floors=roomFloors(db,id);
  return {...result,room,floor:floors[room]||{cells:[]},loft:roomLofts(db,id)[room]||null,points:wallet(db,id).points,
    layout:db.prepare("SELECT value FROM saves WHERE owner=? AND key='dotroom'").get(id)?.value??null};
}
// The server owns this clock. Legacy foreground pulses cannot overwrite it.
const equipSession='@equipped',dreamHourMs=3600000;
export function setDreamEquipmentWeight(db,id,weight,now=Date.now()){
  const last=db.prepare('SELECT * FROM dream_usage WHERE owner=?').get(id);
  const equipped=last?.session===equipSession;
  if(weight===null&&!equipped)return;
  if(weight!==null&&(equipped?weight===last.weight:!weight))return;
  const next=weight??last.weight;
  const stamp=Math.max(now,last?.last_ms??now);
  const stretch=equipped&&last.weight>0?stamp-last.last_ms:0;
  const previousElapsed=last?.elapsed_ms||0,elapsed=previousElapsed+stretch;
  const total=(last?.weighted_ms||0)+stretch*(last?.weight||0);
  const completedHours=Math.floor(elapsed/dreamHourMs);
  if(completedHours>Math.floor(previousElapsed/dreamHourMs)){
    // Rate changes affect only the time they were active. Keep the incomplete hour and any fractional EXP for later.
    const completedWeight=total-elapsed%dreamHourMs*last.weight;
    const paid=db.prepare("SELECT COALESCE(SUM(half_xp),0) n FROM rewards WHERE owner=? AND kind='dream-time'").get(id).n;
    const earned=Math.floor(completedWeight/dreamHourMs)-paid;
    if(earned>0)grant(db,id,'dream-time','elapsed-hour:'+completedHours,0,earned);
  }
  db.prepare('INSERT OR REPLACE INTO dream_usage(owner,session,last_ms,weight,weighted_ms,elapsed_ms) VALUES(?,?,?,?,?,?)')
    .run(id,equipSession,stamp,next,total,elapsed);
}
// Older tabs still send foreground pulses. The saved equipment is the only source of timed EXP.
export function dreamUsage(db,id,{session,weight}){
  if(typeof session!=='string'||!/^[-a-z0-9]{16,80}$/i.test(session)||!Number.isInteger(weight)||weight<0||weight>8)problem(400,'드림룸 실행 정보를 확인해 주세요.');
  const usage=db.prepare('SELECT session,weight FROM dream_usage WHERE owner=?').get(id);
  return {active:usage?.session===equipSession&&usage.weight>0};
}
