import {stockKey,ownedCount} from './dream-stock.mjs';
import {lifeScenes} from './routine-templates.mjs';
import {timeBand} from './routine-conditions.mjs';
export const discoverySource='dream_context';
export function placedKinds(items,state,starterSwitches={}){
  const kinds=new Set();
  if(!Array.isArray(items)||!Array.isArray(state?.collection))return kinds;
  for(const item of items){
    if(!item||item.exhibit||item.bundleId!=null||typeof item.k!=='string')continue;
    const key=stockKey(item.k);
    if(!(ownedCount(state,key)&&state.collection.includes(key))&&!Object.hasOwn(starterSwitches,key))continue;
    const [source,kind,model]=key.split(':');
    if(source==='catalog'&&model)kinds.add(kind);
  }
  return kinds;
}
export function hasDreamPair(items,state){
  const kinds=placedKinds(items,state);return kinds.has('ac')&&kinds.has('purifier');
}
export function sceneMatches(scene,now,weather){
  const rule=scene.unlock;
  if(rule.band&&timeBand(now)!==rule.band)return false;
  if(!rule.rain&&rule.minTemp==null&&rule.minHumidity==null)return true;
  const age=now-Date.parse(weather?.observedAt);
  const rain=weather?.precipitation!=null?weather.precipitation==='rain':weather?.raining===true;
  return age>=0&&age<=90*60000&&(!rule.rain||rain)&&
    (rule.minTemp==null||Number.isFinite(weather.temperature)&&weather.temperature>=rule.minTemp)&&
    (rule.minHumidity==null||Number.isFinite(weather.humidity)&&weather.humidity>=rule.minHumidity&&weather.humidity<=100);
}
export function matchingScenes(now,weather,kinds=new Set(['ac','purifier'])){
  return lifeScenes.filter(s=>s.kinds.every(k=>kinds.has(k))&&sceneMatches(s,now,weather)).map(s=>s.id);
}
