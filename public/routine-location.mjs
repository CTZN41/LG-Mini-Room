export const homeRadius = 500;
export const locationNames = Object.freeze({arrival:'귀가', departure:'외출'});
export const locationHelp = `위치 권한이 허용되어 있고 마이룸을 보는 동안, 집 반경 ${homeRadius}m에 들어오거나 나가면 실행해요.`;

export async function accountHome(owner) {
  const response = await fetch('/api/members/home-location', {cache:'no-store'});
  if (!response.ok) throw Error('저장한 집 위치를 확인할 수 없어요. 다시 시도해 주세요.');
  const data = await response.json();
  if (data.owner !== owner) throw Error('로그인한 계정을 다시 확인해 주세요.');
  if (!data.home) throw Error('설정에서 집 위치를 먼저 저장해 주세요.');
  return data.home;
}

export async function confirmLocation(owner) {
  await accountHome(owner);
  if (!navigator.geolocation) throw Error('이 브라우저에서 위치를 사용할 수 없어요.');
  await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,
    error=>reject(Error(error.code===1?'브라우저에서 위치 권한을 허용해 주세요.':'현재 위치를 확인하지 못했어요. 다시 시도해 주세요.')),
    {enableHighAccuracy:true,maximumAge:30000,timeout:12000}));
}

export async function currentWeatherPoint({ask=false}={}) {
  if (!navigator.geolocation) return null;
  if (!ask && (await navigator.permissions?.query({name:'geolocation'}))?.state!=='granted') return null;
  const position=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,
    {enableHighAccuracy:false,maximumAge:60000,timeout:5000}));
  const {latitude,longitude,accuracy}=position.coords;
  if (Date.now()-position.timestamp>60000 || ![latitude,longitude,accuracy].every(Number.isFinite) ||
    accuracy<0 || accuracy>5000) return null;
  return {latitude:Number(latitude.toFixed(2)),longitude:Number(longitude.toFixed(2))};
}

export function zone(home, {latitude,longitude,accuracy}) {
  if (![latitude,longitude,accuracy].every(Number.isFinite) || accuracy < 0) return null;
  const rad = Math.PI / 180;
  const a = Math.sin((latitude-home.latitude)*rad/2)**2 +
    Math.cos(latitude*rad)*Math.cos(home.latitude*rad)*Math.sin((longitude-home.longitude)*rad/2)**2;
  const distance = 12742000 * Math.asin(Math.sqrt(Math.min(1,a)));
  if (distance + accuracy <= homeRadius) return 'inside';
  if (distance - accuracy > homeRadius) return 'outside';
  return null;
}

// Each foreground session establishes its own baseline. Live coordinates stay on the phone.
export function watchHome({owner,records,onCrossing,onPause}) {
  let active=false,version=0,watch=null;
  function stop() {
    active=false;version++;
    if (watch!==null) navigator.geolocation.clearWatch(watch);
    watch=null;onPause();
  }
  async function sync() {
    if (document.hidden || !records().some(r=>r.condition?.event)) {
      if (active) stop();
      return;
    }
    if (active) return;
    active=true;
    const token=++version;
    try {
      // Auto-start only when the browser can confirm an existing grant.
      const permission=await navigator.permissions?.query({name:'geolocation'});
      if (token!==version || permission?.state!=='granted' || !navigator.geolocation) return;
      const home=await accountHome(owner);
      if (token!==version || permission.state!=='granted') return;
      let previous=null;
      watch=navigator.geolocation.watchPosition(({coords,timestamp})=>{
        if (token!==version || document.hidden || Date.now()-timestamp>60000) return;
        const current=zone(home,coords);
        if (!current || previous===current) return;
        const initial=previous===null;
        previous=current;
        if (!initial) onCrossing(current==='inside'?'arrival':'departure');
      },error=>{
        if (token!==version) return;
        // A transient unavailable sample is common while GPS changes providers.
        if (error.code===1) stop();
      },{enableHighAccuracy:true,maximumAge:0,timeout:60000});
    } catch { /* Automatic entry never asks for location. */ }
    finally {
      if(token===version&&watch===null)active=false;
    }
  }
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('pagehide',stop);
  window.addEventListener('pageshow',sync);
  void sync();
  return sync;
}
