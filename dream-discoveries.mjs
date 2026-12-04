import {placedKinds,sceneMatches,discoverySource} from './public/scene-discovery.mjs';
import {places} from './public/routine-places.mjs';
import {lifeScenes} from './public/routine-templates.mjs';
import {setupDex,syncDex,reconcileDex} from './dream-dex-history.mjs';
import {atomic} from './rewards.mjs';
import shop from './public/shop-catalog.js';
const prefix='lg-miniroom.discovered.';
export function setupSceneHistory(db){
  setupDex(db);
  db.exec(`CREATE TABLE IF NOT EXISTS scene_placements(owner TEXT,room TEXT,scene TEXT,place TEXT,start INTEGER,end INTEGER);
    CREATE UNIQUE INDEX IF NOT EXISTS scene_open ON scene_placements(owner,room,scene) WHERE end IS NULL;
    CREATE INDEX IF NOT EXISTS scene_ranges ON scene_placements(owner,scene,start,end);
    CREATE TABLE IF NOT EXISTS scene_observations(place TEXT,instant INTEGER,weather TEXT,PRIMARY KEY(place,instant));`);
}
function grant(db,owner,id){
  db.prepare('INSERT INTO saves(owner,key,value) VALUES(?,?,?) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value WHERE value<>excluded.value').run(owner,prefix+id,discoverySource);
}
export function earnedDreamScenes(db,owner){
  const read=db.prepare('SELECT value FROM saves WHERE owner=? AND key=?');
  return lifeScenes.filter(s=>{
    const source=read.get(owner,prefix+s.id)?.value;
    return source===discoverySource||s.id==='movie-night'&&source==='collection';
  }).map(s=>s.id);
}
// Called inside the layout save transaction. A is the currently supported personal room;
// B/C from older layouts are archived inventory and must never participate.
export function syncPlacementWindows(db,owner,now){
  const read=k=>JSON.parse(db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(owner,k)?.value||'null');
  const state=read('lg-miniroom.state'),layout=read('dotroom');
  const place=state?.weatherPlace||places[0].id,kinds=placedKinds(layout?.layouts?.A,state,shop.switches);
  syncDex(db,owner,now,layout?.layouts?.A,state,place);
  const active=db.prepare('SELECT * FROM scene_placements WHERE owner=? AND end IS NULL').all(owner);
  for(const scene of lifeScenes){
    const prior=active.find(w=>w.scene===scene.id),valid=scene.kinds.every(k=>kinds.has(k));
    if(prior&&(!valid||place!==prior.place))db.prepare('UPDATE scene_placements SET end=? WHERE owner=? AND scene=? AND end IS NULL').run(now,owner,scene.id);
    if(valid&&(!prior||place!==prior.place))db.prepare('INSERT OR IGNORE INTO scene_placements VALUES(?,?,?,?,?,NULL)').run(owner,'A',scene.id,place,now);
    if(valid&&sceneMatches(scene,now,null))grant(db,owner,scene.id);
  }
}
export function recordObservation(db,sample,now){
  const at=Date.parse(sample?.weather?.observedAt),age=now-at;
  if(!sample?.placeId||!(age>=0&&age<=90*60000))return;
  db.prepare('INSERT OR REPLACE INTO scene_observations VALUES(?,?,?)').run(sample.placeId,at,JSON.stringify(sample.weather));
}
function reconcile(db,owner,now){
  const earned=new Set(earnedDreamScenes(db,owner));
  for(const span of db.prepare('SELECT * FROM scene_placements WHERE owner=? ORDER BY start').all(owner)){
    if(earned.has(span.scene))continue;
    const scene=lifeScenes.find(s=>s.id===span.scene);
    const end=span.end==null?now:Math.min(now,span.end-1);
    if(!scene||end<span.start)continue;
    let match=false;
    if(scene.unlock.rain||scene.unlock.minTemp!=null||scene.unlock.minHumidity!=null){
      const samples=db.prepare('SELECT instant,weather FROM scene_observations WHERE place=? AND instant BETWEEN ? AND ?').all(span.place,span.start,end);
      match=samples.some(s=>sceneMatches(scene,s.instant,JSON.parse(s.weather)));
    }else{
      // All shared time bands repeat every Korean calendar day at whole hours.
      match=sceneMatches(scene,span.start,null);
      for(let t=(Math.floor(span.start/3600000)+1)*3600000;!match&&t<=Math.min(end,span.start+86400000);t+=3600000)match=sceneMatches(scene,t,null);
    }
    if(match){grant(db,owner,scene.id);earned.add(scene.id)}
  }
  return earnedDreamScenes(db,owner);
}
export async function checkDreamScenes(db,owner,context,clock=Date.now){
  atomic(db,()=>syncPlacementWindows(db,owner,clock()));
  const candidates=db.prepare('SELECT place FROM dex_span WHERE owner=? AND end IS NULL UNION SELECT place FROM scene_placements WHERE owner=? AND end IS NULL').all(owner,owner);
  for(const {place} of candidates){
    const sample=await context(place).catch(()=>null);
    if(sample?.placeId===place)recordObservation(db,sample,clock());
  }
  return atomic(db,()=>{
    const now=clock();syncPlacementWindows(db,owner,now);
    const ids=reconcile(db,owner,now);
    reconcileDex(db,owner,now,ids);
    return ids;
  });
}
export async function tickDreamScenes(db,context,clock=Date.now){
  const owners=db.prepare("SELECT owner FROM saves WHERE key='dotroom' UNION SELECT owner FROM scene_placements WHERE end IS NULL").all();
  for(const {owner} of owners)await checkDreamScenes(db,owner,context,clock);
}
