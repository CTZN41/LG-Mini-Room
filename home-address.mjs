// Only return the address fields used by the owner's settings panel.
export function validPoint(point){
  return Number.isFinite(point?.latitude)&&Math.abs(point.latitude)<=90&&
    Number.isFinite(point.longitude)&&Math.abs(point.longitude)<=180;
}

export async function lookupHomeAddress(input,{key=process.env.KAKAO_REST_API_KEY,request=fetch}={}){
  const searching=typeof input.query==='string';
  const query=searching?input.query.trim():'';
  if(searching?(query.length<2||query.length>100):!validPoint(input)){
    throw Object.assign(new Error('주소나 위치를 다시 확인해 주세요.'),{status:400});
  }
  const unavailable=()=>Object.assign(new Error('주소를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.'),{status:503});
  if(!key)throw unavailable();
  const url=new URL(searching?'search/address.json':'geo/coord2regioncode.json','https://dapi.kakao.com/v2/local/');
  url.search=new URLSearchParams(searching?{query,size:10}:{x:input.longitude,y:input.latitude});
  try{
    const response=await request(url,{headers:{Authorization:'KakaoAK '+key},redirect:'error',signal:AbortSignal.timeout(6000)});
    if(!response.ok)throw unavailable();
    const {documents}=await response.json();
    if(!Array.isArray(documents))throw unavailable();
    if(!searching){
      const region=documents.find(row=>row.region_type==='B')||documents[0];
      return {label:region?.address_name||''};
    }
    return {results:documents.map(row=>({
      label:row.road_address?.address_name||row.address?.address_name||row.address_name,
      latitude:parseFloat(row.y),longitude:parseFloat(row.x)
    })).filter(point=>point.label&&validPoint(point))};
  }catch{throw unavailable()}
}
