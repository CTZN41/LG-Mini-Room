import assert from 'node:assert/strict';
import {weatherService,homeWeatherGrid,currentWeatherGrid} from '../weather.mjs';
const clock=()=>Date.parse('2026-11-27T15:07:00Z');
const none=weatherService({clock,key:'',provider:'kma',request:()=>{throw Error('unexpected request')}});
assert.equal((await none('seoul-jongno')).source,'unconfigured');
assert.equal((await none(null)).weather,null);await assert.rejects(()=>none('../test'));
let calls=[];
const request=async url=>{
  calls.push(url);
  const q=url.searchParams, date=q.get('base_date'),time=q.get('base_time');
  const header={resultCode:time==='0000'?'03':'00'};
  const item=[['T1H','28'],['REH','70'],['PTY','3']].map(([category,obsrValue])=>({category,obsrValue,baseDate:date,baseTime:time,nx:60,ny:127}));
  return Response.json({response:{header,body:{items:{item}}}});
};
const kma=weatherService({clock,key:'test+key',provider:'kma',request});
const [a,b]=await Promise.all([kma('seoul-jongno'),kma('seoul-jongno')]);
assert.deepEqual(a,b);assert.deepEqual(a.weather,{temperature:28,humidity:70,raining:false,precipitation:'snow',observedAt:'2026-11-27T14:50:00.000Z'});
await kma('seoul-jongno');assert.equal(calls.length,2);assert.equal(calls[1].searchParams.get('base_date'),'20261127');
assert.equal(calls[1].searchParams.get('serviceKey'),'test+key');
assert.deepEqual(calls.map(url=>url.searchParams.get('base_time')),['0000','2350']);
const recent=weatherService({clock:()=>Date.parse('2026-11-27T01:45:00Z'),key:'test',provider:'kma',request});
assert.equal((await recent('seoul-jongno')).weather.observedAt,'2026-11-27T01:40:00.000Z');
for(const [code,expected,raining] of [[0,'none',false],[1,'rain',true],[2,'mixed',true],[3,'snow',false],[5,'rain',true],[6,'mixed',true],[7,'snow',false]]){
 const service=weatherService({clock,key:'test',request:async url=>{
  const response=await (await request(url)).json();
  response.response.body.items.item.find(i=>i.category==='PTY').obsrValue=String(code);
  return Response.json(response);
 }});
 const result=await service('seoul-jongno');assert.equal(result.weather.precipitation,expected);assert.equal(result.weather.raining,raining);
}
let nowMs=clock(),upstreamCalls=0;
const shared=weatherService({clock:()=>nowMs,provider:'open-meteo',request:async()=>{
  upstreamCalls++;nowMs+=1200;
  return Response.json({current:{time:nowMs/1000,temperature_2m:8,relative_humidity_2m:69,weather_code:upstreamCalls===1?61:73}});
}});
const first=await shared('seoul-jongno');
assert.equal(first.weather.humidity,69);
nowMs=clock()+59_999;
assert.deepEqual((await shared('seoul-jongno')).weather,first.weather);
assert.equal(upstreamCalls,1);
nowMs=clock()+60_000;
const next=await Promise.all([shared('seoul-jongno'),shared('seoul-jongno')]);
assert.equal(upstreamCalls,2);
assert.ok(next.every(context=>context.weather.precipitation==='snow'));
const broken=weatherService({clock,key:'test',request:async()=>{throw Error('offline')},provider:'kma'});
assert.equal((await broken('busan-yeonje')).weather,null);
for(const [code,rain] of [[61,true],[73,false],[null,null]]){
 const service=weatherService({clock,provider:'open-meteo',request:async()=>Response.json({current:{time:clock()/1000,temperature_2m:0,weather_code:code}})});
 const result=await service('jeju-si');assert.equal(result.weather.raining,rain);assert.equal(result.weather.precipitation,code===61?'rain':code===73?'snow':null);assert.equal(result.weather.temperature,0);assert.equal(result.weather.humidity,null);
}
const grids=[[37.573,126.979,60,127],[35.176,129.080,98,76]].map(([latitude,longitude,nx,ny])=>{
 const place=homeWeatherGrid({latitude,longitude});assert.deepEqual([place.nx,place.ny],[nx,ny]);return place;
});
const requests=[];
const homes=weatherService({clock,provider:'open-meteo',request:async url=>{
 requests.push(url.searchParams.get('latitude'));return Response.json({current:{time:clock()/1000,temperature_2m:requests.length}});
}});
await Promise.all(grids.map(homes));assert.equal(requests.length,2);
assert.notEqual((await homes(grids[0])).weather.temperature,(await homes(grids[1])).weather.temperature);
const local=currentWeatherGrid({latitude:35.179714,longitude:129.076253});
assert.deepEqual([local.id,local.lat,local.lon,local.nx,local.ny],['current',35.18,129.08,98,76]);
assert.equal((await homes(local)).placeId,'current');
for(const point of [null,{latitude:'35.18',longitude:129.08},{latitude:51.5,longitude:-.1}])
 assert.equal(currentWeatherGrid(point),null);
console.log('PASS API key absence, concurrent requests, cache, previous day fallback, rain/snow, missing data and provider failure');
