import shop from './public/shop-catalog.js';
import {activeCard,dexProductGroups,dexProducts,evaluateSpan,legacyCards} from './public/dream-dex.mjs';
import {scanModel} from './catalog.mjs';
const types=new Map();
function washerType(key,code){
  if(!types.has(code)){
    const row=scanModel(code);
    if(row.status==='collectible')types.set(code,row.productType);
  }
  return types.get(code);
}
export const placedDexProducts=(items,state)=>dexProductGroups(items,state,washerType,shop.switches);

export function setupDex(db){
  db.exec(`CREATE TABLE IF NOT EXISTS dex_award(owner TEXT,card TEXT,PRIMARY KEY(owner,card));
    CREATE TABLE IF NOT EXISTS dex_span(owner TEXT,place TEXT,products TEXT,start INTEGER,end INTEGER,checked INTEGER);
    CREATE UNIQUE INDEX IF NOT EXISTS dex_active ON dex_span(owner) WHERE end IS NULL;
    CREATE INDEX IF NOT EXISTS dex_recent ON dex_span(owner,end);`);
}
export function dexStatus(db,owner){
  const row=db.prepare('SELECT products FROM dex_span WHERE owner=? AND end IS NULL').get(owner);
  return {earned:db.prepare('SELECT card FROM dex_award WHERE owner=? ORDER BY card').all(owner).map(r=>r.card).filter(activeCard),products:JSON.parse(row?.products||'[]')};
}
export function readDexCards(db,owner){
  return db.prepare("SELECT event FROM rewards WHERE owner=? AND kind='routine-read'").all(owner)
    .map(({event})=>legacyCards[event]||event).filter(activeCard);
}
export function syncDex(db,owner,now,items,state,place){
  const products=dexProducts(items,state,washerType,shop.switches), serialized=JSON.stringify(products);
  const active=db.prepare('SELECT products,place FROM dex_span WHERE owner=? AND end IS NULL').get(owner);
  if(active?.products===serialized&&active.place===place)return;
  if(active)db.prepare('UPDATE dex_span SET end=? WHERE owner=? AND end IS NULL').run(now,owner);
  if(!products.length)return;
  db.prepare('INSERT INTO dex_span(owner,place,products,start) VALUES(?,?,?,?)').run(owner,place,serialized,now);
  const first=new Set();evaluateSpan(products,now,now,[],first);saveCards(db,owner,first);
}
function saveCards(db,owner,ids){
  const insert=db.prepare('INSERT OR IGNORE INTO dex_award(owner,card) VALUES(?,?)');
  for(const id of ids)insert.run(owner,id);
}
export function reconcileDex(db,owner,now){
  const previous=new Set(dexStatus(db,owner).earned),earned=new Set(previous);
  // A weather reading may arrive up to 90 minutes late. Closed windows still own readings from before storage.
  const spans=db.prepare('SELECT rowid,* FROM dex_span WHERE owner=? AND (end IS NULL OR checked IS NULL OR checked<end OR end>=?)')
    .all(owner,now-90*60000);
  const samples=db.prepare('SELECT weather FROM scene_observations WHERE place=? AND instant BETWEEN ? AND ?');
  const mark=db.prepare('UPDATE dex_span SET checked=? WHERE rowid=?');
  for(const span of spans){
    const end=span.end==null?now:Math.min(now,span.end-1);
    const start=Math.max(span.start,(span.checked??span.start)-90*60000);
    const weather=samples.all(span.place,start,end).map(r=>JSON.parse(r.weather));
    evaluateSpan(JSON.parse(span.products),start,end,weather,earned);
    mark.run(span.end==null?now:Math.min(span.end,now),span.rowid);
  }
  saveCards(db,owner,[...earned].filter(id=>!previous.has(id)));
}
