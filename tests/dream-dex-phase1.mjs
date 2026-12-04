import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {catalog,cardPlan,dexProducts,evaluateSpan} from '../public/dream-dex.mjs';
import {checkDreamScenes,setupSceneHistory,syncPlacementWindows} from '../dream-discoveries.mjs';
import {dexStatus} from '../dream-dex-history.mjs';
const db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE saves(owner TEXT,key TEXT,value TEXT,PRIMARY KEY(owner,key))');
setupSceneHistory(db);
let now=Date.parse('2026-12-04T16:59:00+09:00');
const tv='catalog:tv:55LX1QKNA',owner='pilot';
const movie={templateId:'movie-night',anchorId:'sofa',bindings:{'tv-on':'my-tv-2'},exclusions:{'curtain-close':'no_device'}};
const state=JSON.stringify({schemaVersion:1,revision:2,collection:[tv],stock:{[tv]:1},savedRoutines:[movie]});
const put=(key,value)=>db.prepare('INSERT OR REPLACE INTO saves VALUES(?,?,?)').run(owner,key,value);
put('lg-miniroom.state',state);
const layout=items=>put('dotroom',JSON.stringify({layouts:{A:items,B:[{k:tv}]}}));
const earned=()=>dexStatus(db,owner).earned;
const weather=async placeId=>({placeId,weather:{observedAt:new Date(now).toISOString(),precipitation:'rain',raining:true}});
layout([]);await checkDreamScenes(db,owner,weather,()=>now);assert.deepEqual(earned(),[]);
layout([{k:tv}]);syncPlacementWindows(db,owner,now);assert.deepEqual(earned(),[]);
await checkDreamScenes(db,owner,weather,()=>now);assert.deepEqual(earned(),[]);
layout([{k:tv},{k:'catalog:switch:TMCS2W4W'}]);syncPlacementWindows(db,owner,now);assert(earned().includes('B03'));assert(!earned().includes('B03-01'));
now+=60000;await checkDreamScenes(db,owner,async()=>{throw Error('offline')},()=>now);assert(!earned().includes('B03-01'));
await checkDreamScenes(db,owner,weather,()=>now);assert(earned().includes('B03-01'));
const once=earned();await checkDreamScenes(db,owner,weather,()=>now);assert.deepEqual(earned(),once);
layout([]);now+=1;await checkDreamScenes(db,owner,weather,()=>now);
assert.deepEqual(earned(),once);assert.deepEqual(dexStatus(db,'other').earned,[]);
assert.equal(db.prepare("SELECT value FROM saves WHERE owner=? AND key='lg-miniroom.state'").get(owner).value,state);
put('lg-miniroom.discovered.fresh-morning','dream_context');await checkDreamScenes(db,owner,weather,()=>now);
assert(earned().includes('B01-01')&&earned().includes('B01'));
const washer='washer_w20egz';assert.deepEqual(dexProducts([{k:washer}],{collection:[washer]},()=> '워시타워'),['세탁기','워시타워']);
const all=catalog.flatMap(p=>p.variants.map(v=>[p,v]));assert.equal(catalog.length,54);assert.equal(all.length,3769);
assert.equal(new Set(catalog.map(p=>p.products.slice().sort().join('|'))).size,catalog.length);
for(const [p,v] of all){
  const kinds=[...p.products,...v.extra];
  assert(!(kinds.includes('가습기')&&kinds.includes('공기청정기')),v.id);
}
const rainyEvening=Date.parse('2026-12-04T18:10:00+09:00');
const rain={observedAt:new Date(rainyEvening).toISOString(),precipitation:'rain'};
const livingRoom=cardPlan(catalog[2],catalog[2].variants.find(v=>v.id==='B03-71')).discover.products;
for(const family of livingRoom){
  const partial=new Set();
  evaluateSpan(livingRoom.filter(f=>f!==family),rainyEvening,rainyEvening,[rain],partial);
  assert(!partial.has('B03-71'),family);
}
const dryEvening=new Set();evaluateSpan(livingRoom,rainyEvening,rainyEvening,[],dryEvening);
assert(!dryEvening.has('B03-71'));
const cache=new Map();
for(const p of catalog){
  assert(new Set(p.products).size>=2,p.id);
  assert.equal(new Set(p.variants.map(v=>JSON.stringify([[...v.extra].sort(),[...v.when].sort()]))).size,p.variants.length,p.id);
  for(const family of p.products){
    const result=new Set();evaluateSpan([family,family],now,now,[],result);assert.equal(result.size,0,family);
  }
}
for(const [p,v] of all){
  const plan=cardPlan(p,v),rules=v.when,products=plan.discover.products;
  const hour=rules.includes('night')?22:rules.includes('morning')?7:rules.includes('evening')?18:12;
  const at=Date.UTC(2026,11,rules.includes('weekend')?5:4,hour-9),w={observedAt:new Date(at).toISOString(),
    temperature:rules.includes('cold')?6:29,humidity:rules.includes('dry')?30:75,
    precipitation:rules.includes('rain')?'rain':rules.includes('snowOrMixed')?'snow':'none'};
  const key=JSON.stringify([products,at,w]);
  if(!cache.has(key)){const set=new Set();evaluateSpan(products,at,at,[w],set);cache.set(key,set)}
  assert(cache.get(key).has(v.id),v.id);
}
db.close();console.log('PASS 54 parents / 3769 reachable details; saved TV unchanged, weather outage, archived room exclusion, deduplication, legacy mapping');
