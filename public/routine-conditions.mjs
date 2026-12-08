// All conditions use the home's Korean local time, independent of the phone's zone.
import {locationNames,homeRadius} from './routine-location.mjs';
const minute = 60_000;
export function seoulClock(instant) {
  const time = new Date(instant);
  if (!Number.isFinite(time.getTime())) throw Error('서버 시각을 확인할 수 없어요.');
  const local = new Date(time.getTime() + 9 * 60 * minute);
  const iso = local.toISOString();
  return {day:local.getUTCDay(), date:iso.slice(0,10), time:iso.slice(11,16)};
}

export function timeBand(instant){
  const hour=Number(seoulClock(instant).time.slice(0,2));
  return hour<6||hour>=20?'밤':hour<9?'아침':hour<17?'활동 시간':'저녁';
}
export const bands=['아침','활동 시간','저녁','밤','하루'];
export function validateRule(rule) {
  if (rule && Object.hasOwn(rule,'event')) {
    if (Object.keys(rule).length!==1 || !Object.hasOwn(locationNames,rule.event)) throw Error('귀가 또는 외출을 선택해 주세요.');
    return;
  }
  if (!rule || typeof rule !== 'object' || Array.isArray(rule) ||
      !Object.keys(rule).length || (Object.keys(rule).length===1&&rule.days==='daily') || Object.keys(rule).some(k=>!['time','days','band','minTemp','maxTemp','minHumidity','maxHumidity','rain','precipitation'].includes(k)))
    throw Error('시간이나 날씨 조건을 골라 주세요.');
  if('band' in rule&&(!bands.includes(rule.band)||rule.time))throw Error('시간 구간을 확인해 주세요.');
  if('minHumidity' in rule&&(!Number.isFinite(rule.minHumidity)||rule.minHumidity<0||rule.minHumidity>100))throw Error('실외 습도를 확인해 주세요.');
  if ('days' in rule && !['daily','weekday','weekend'].includes(rule.days)&&
      !(Array.isArray(rule.days)&&rule.days.length>0&&rule.days.length<=7&&new Set(rule.days).size===rule.days.length&&rule.days.every(d=>Number.isInteger(d)&&d>=0&&d<=6)))throw Error('요일을 확인해 주세요.');
  if ('time' in rule) {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time) || !rule.days)
      throw Error('요일과 시각을 확인해 주세요.');
  }
  if ('minTemp' in rule && (!Number.isFinite(rule.minTemp) || rule.minTemp < -50 || rule.minTemp > 60))
    throw Error('바깥 기온을 -50~60°C 사이로 입력해 주세요.');
  if ('rain' in rule && rule.rain !== true) throw Error('강수 조건을 확인해 주세요.');
  if ('maxTemp' in rule && (!Number.isFinite(rule.maxTemp)||rule.maxTemp < -50||rule.maxTemp>60||rule.maxTemp<rule.minTemp))throw Error('기온 상한을 확인해 주세요.');
  if ('maxHumidity' in rule && (!Number.isFinite(rule.maxHumidity)||rule.maxHumidity<0||rule.maxHumidity>100||rule.maxHumidity<rule.minHumidity))throw Error('습도 상한을 확인해 주세요.');
  if ('precipitation' in rule && (!Array.isArray(rule.precipitation)||rule.precipitation.join(',')!=='snow,mixed'||rule.rain))throw Error('눈·진눈깨비 조건을 확인해 주세요.');
}
const dayNames={daily:'매일',weekday:'평일',weekend:'주말'};
const dayLabel=days=>Array.isArray(days)?days.map(d=>'일월화수목금토'[d]).join('·'):dayNames[days];
export function describeRule(rule) {
  if(rule.event)return locationNames[rule.event]+' · 집 반경 '+homeRadius+'m';
  return [!rule.time&&dayLabel(rule.days),rule.band&&rule.band+' 구간 중 한 번',rule.minHumidity!=null&&'실외 습도 '+rule.minHumidity+'% 이상',rule.time && dayLabel(rule.days)+' '+rule.time,
    rule.maxTemp!=null&&'바깥 '+rule.maxTemp+'°C 이하',rule.maxHumidity!=null&&'실외 습도 '+rule.maxHumidity+'% 이하',rule.precipitation&&'눈·진눈깨비',
    rule.minTemp != null && '바깥 '+rule.minTemp+'°C 이상',rule.rain && '비가 올 때'].filter(Boolean).join(' · ');
}
export const needsWeather = rule => rule.minTemp != null || rule.maxTemp!=null || rule.minHumidity!=null || rule.maxHumidity!=null || !!rule.precipitation || rule.rain === true;
export function evaluateRule(rule, {now,weather}) {
  validateRule(rule);
  if(rule.event)return {status:'pending',detail:'집 반경 이동 대기'};
  const clock=seoulClock(now), reasons=[];
  const weekend=[0,6].includes(clock.day);
  if(rule.days==='weekday'&&weekend||rule.days==='weekend'&&!weekend||Array.isArray(rule.days)&&!rule.days.includes(clock.day))return {status:'miss',detail:'설정한 요일 대기'};
  if(rule.band&&rule.band!=='하루'&&timeBand(now)!==rule.band)return {status:'miss',detail:'설정한 시간 구간 대기'};
  if(rule.time){
    const weekend=clock.day===0||clock.day===6;
    if(rule.time!==clock.time || (rule.days==='weekday'&&weekend) || (rule.days==='weekend'&&!weekend))
      return {status:'miss',detail:'현재 한국 시각 '+clock.date+' '+clock.time+' · 설정 '+dayLabel(rule.days)+' '+rule.time};
    reasons.push('한국 시각 '+clock.time);
  }
  if(needsWeather(rule)){
    const age=Date.parse(now)-Date.parse(weather?.observedAt);
    if(!Number.isFinite(age)||age<0||age>90*minute)
      return {status:'pending',detail:'최근 90분 안의 동네 날씨를 확인할 수 없어요.'};
    if(rule.minHumidity!=null&&!Number.isFinite(weather.humidity))return {status:'pending',detail:'날씨 확인 대기 · 실외 습도'};
    for(const [limit,field] of [['maxTemp','temperature'],['maxHumidity','humidity']]){
      if(rule[limit]==null)continue;
      if(!Number.isFinite(weather[field]))return {status:'pending',detail:'최근 관측값 확인 대기'};
      if(weather[field]>rule[limit])return {status:'miss',detail:'실외 관측값이 설정한 상한보다 높아요.'};
      reasons.push(field==='temperature'?'기온 상한 충족':'습도 상한 충족');
    }
    if(rule.precipitation){
      if(!weather.precipitation)return {status:'pending',detail:'강수 형태 확인 대기'};
      if(!rule.precipitation.includes(weather.precipitation))return {status:'miss',detail:'눈·진눈깨비 대기'};
      reasons.push('눈·진눈깨비 관측');
    }
    if(rule.minTemp!=null){
      if(!Number.isFinite(weather.temperature))return {status:'pending',detail:'바깥 기온 확인 대기'};
      if(weather.temperature<rule.minTemp)return {status:'miss',detail:'현재 '+weather.temperature+'°C · 설정한 '+rule.minTemp+'°C보다 낮아요.'};
      reasons.push('바깥 '+weather.temperature+'°C');
    }
    if(rule.minHumidity!=null){
      if(weather.humidity<rule.minHumidity)return {status:'miss',detail:'실외 습도 기준 미달'};
      reasons.push('실외 습도 '+weather.humidity+'%');
    }
    if(rule.rain){
      if(typeof weather.raining!=='boolean')return {status:'pending',detail:'강수 형태 확인 대기'};
      if(!weather.raining)return {status:'miss',detail:'현재 우리 동네에 비가 오지 않아요.'};
      reasons.push('우리 동네에 비가 와요');
    }
  }
  return {status:'match',detail:reasons.join(' · ')};
}
