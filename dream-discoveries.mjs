import {places} from './public/routine-places.mjs';
import {setupDex,syncDex,reconcileDex} from './dream-dex-history.mjs';
import {atomic} from './rewards.mjs';
import shop from './public/shop-catalog.js';
export function setupSceneHistory(db){
  setupDex(db);
  db.exec('CREATE TABLE IF NOT EXISTS scene_observations(place TEXT,instant INTEGER,weather TEXT,PRIMARY KEY(place,instant))');
}

// Called inside the layout save transaction. A is the currently supported personal room;
// B/C from older layouts are archived inventory and must never participate.
export function syncPlacementWindows(db,owner,now){
  const read=k=>JSON.parse(db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(owner,k)?.value||'null');
  const state=read('lg-miniroom.state'),layout=read('dotroom');
  const place=state?.weatherPlace||places[0].id;
  syncDex(db,owner,now,layout?.layouts?.A,state,place);
}
export function recordObservation(db,sample,now){
  const at=Date.parse(sample?.weather?.observedAt),age=now-at;
  if(!sample?.placeId||!(age>=0&&age<=90*60000))return;
  db.prepare('INSERT OR REPLACE INTO scene_observations VALUES(?,?,?)').run(sample.placeId,at,JSON.stringify(sample.weather));
}
export async function checkDreamScenes(db,owner,context,clock=Date.now){
  atomic(db,()=>syncPlacementWindows(db,owner,clock()));
  const candidates=db.prepare('SELECT place FROM dex_span WHERE owner=? AND end IS NULL').all(owner);
  for(const {place} of candidates){
    const sample=await context(place).catch(()=>null);
    if(sample?.placeId===place)recordObservation(db,sample,clock());
  }
  atomic(db,()=>{
    const now=clock();syncPlacementWindows(db,owner,now);
    reconcileDex(db,owner,now);
  });
}
export async function tickDreamScenes(db,context,clock=Date.now){
  const owners=db.prepare("SELECT owner FROM saves WHERE key='dotroom'").all();
  for(const {owner} of owners)await checkDreamScenes(db,owner,context,clock);
}
