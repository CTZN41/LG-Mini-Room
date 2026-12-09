import {seoulClock} from './public/routine-conditions.mjs';
import {places} from './public/routine-places.mjs';

const minute=60_000;
function numeric(raw,low,high){
  if(raw==null || typeof raw==='boolean'|| String(raw).trim()==='')return null;
  const value=Number(raw);
  return Number.isFinite(value)&&value>=low&&value<=high?value:null;
}
async function getJson(url,request){
  const response=await request(url,{signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw Error('upstream unavailable');
  return response.json();
}
async function openMeteo(place,request){
  const url=new URL('https://api.open-meteo.com/v1/forecast');
  url.search=new URLSearchParams({latitude:place.lat,longitude:place.lon,current:'temperature_2m,relative_humidity_2m,weather_code',timeformat:'unixtime',timezone:'UTC',forecast_days:'1'});
  const {current}=await getJson(url,request);
  if(!Number.isFinite(current?.time))throw Error('missing time');
  const code=numeric(current.weather_code,0,99);
  const rain=[51,53,55,56,57,61,63,65,66,67,80,81,82];
  const snow=[71,73,75,77,85,86];
  const dry=[0,1,2,3,45,48];
  const precipitation=rain.includes(code)?'rain':snow.includes(code)?'snow':dry.includes(code)?'none':null;
  return {observedAt:new Date(current.time*1000).toISOString(),temperature:numeric(current.temperature_2m,-80,65),
    humidity:numeric(current.relative_humidity_2m,0,100),precipitation,raining:precipitation===null?null:precipitation==='rain'};
}
async function kma(place,key,now,request){
  const interval=10*minute;
  const latest=Math.floor(now/interval)*interval;
  // The latest observation may still be publishing, including just after midnight.
  for(const instant of [latest,latest-interval,latest-2*interval]){
    const local=seoulClock(instant),date=local.date.replaceAll('-',''),time=local.time.replace(':','');
    const url=new URL('https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtNcst');
    url.search=new URLSearchParams({serviceKey:key,dataType:'JSON',numOfRows:'20',pageNo:'1',base_date:date,base_time:time,nx:place.nx,ny:place.ny});
    const {response}=await getJson(url,request);
    if(response?.header?.resultCode==='03')continue;
    if(response?.header?.resultCode!=='00')throw Error('observation unavailable');
    const items=response.body?.items?.item;
    if(!Array.isArray(items))continue;
    const observations=items.filter(i=>String(i.baseDate)===date&&String(i.baseTime).padStart(4,'0')===time&&Number(i.nx)===place.nx&&Number(i.ny)===place.ny);
    const value=name=>observations.find(i=>i.category===name)?.obsrValue;
    const temperature=numeric(value('T1H'),-80,65),pty=numeric(value('PTY'),0,7);
    const raining=[1,2,4,5,6].includes(pty)?true:[0,3,7].includes(pty)?false:null;
    const precipitation=({0:'none',1:'rain',2:'mixed',3:'snow',4:'rain',5:'rain',6:'mixed',7:'snow'})[pty]??null;
    if(temperature!==null||raining!==null)return {observedAt:new Date(instant).toISOString(),temperature,humidity:numeric(value('REH'),0,100),raining,precipitation};
  }
  throw Error('no observation');
}

// KMA village forecast, 5 km Lambert conformal conic grid.
export function homeWeatherGrid(home){
  if(!home)return null;
  const {latitude:lat,longitude:lon}=home;
  const rad=Math.PI/180, tangent=deg=>Math.tan(Math.PI/4+deg*rad/2);
  const n=Math.log(Math.cos(30*rad)/Math.cos(60*rad))/Math.log(tangent(60)/tangent(30));
  const scale=6371.00877/5*Math.cos(30*rad)*tangent(30)**n/n;
  const radius=scale/tangent(lat)**n,angle=(lon-126)*rad*n;
  const nx=Math.round(43+radius*Math.sin(angle)),ny=Math.round(136+scale/tangent(38)**n-radius*Math.cos(angle));
  return {id:'home',lat,lon,nx,ny};
}

export function currentWeatherGrid(point){
  const {latitude,longitude}=point||{};
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude<32||latitude>40||longitude<123||longitude>133)return null;
  const grid=homeWeatherGrid({latitude:Number(latitude.toFixed(2)),longitude:Number(longitude.toFixed(2))});
  return {...grid,id:'current'};
}

export function weatherService({key=process.env.MINIROOM_KMA_KEY,provider=process.env.MINIROOM_WEATHER_PROVIDER,request=fetch,clock=Date.now}={}){
  const cache=new Map(),pending=new Map();
  const source=provider==='open-meteo'?'open-meteo':key?'kma':'unconfigured';
  return async function context(placeId){
    const place=['home','current'].includes(placeId?.id)?placeId:places.find(p=>p.id===placeId);
    if(placeId&&!place)throw Error('지원 지역을 선택해 주세요.');
    const now=clock();
    let weather=null;
    if(place && source!=='unconfigured'){
      const cacheKey=source==='kma'?[place.nx,place.ny].join(','):[place.lat,place.lon].join(',');
      const cached=cache.get(cacheKey);
      if(cached&&now<cached.expires)weather=cached.weather;
      else{
        if(!pending.has(cacheKey)){
          if(!cached)for(const [key,entry] of cache)if(entry.expires<=now)cache.delete(key);
          const lookup=source==='kma'?kma(place,key,now,request):openMeteo(place,request);
          pending.set(cacheKey,lookup.catch(()=>null).then(value=>{
            // Start the success window at request time so a slow response doesn't skip the next poll.
            cache.set(cacheKey,{weather:value,expires:value?now+minute:clock()+30_000});return value;
          }).finally(()=>pending.delete(cacheKey)));
        }
        weather=await pending.get(cacheKey);
      }
    }
    return {now:new Date(clock()).toISOString(),placeId:place?.id??null,source,weather};
  };
}
