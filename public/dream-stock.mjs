// Native washer sprites and catalog washer keys can refer to the same model.
export function stockKey(key){
  return typeof key==='string'&&/^washer_[a-z0-9]+$/.test(key)?'catalog:washer:'+key.slice(7).toUpperCase():key;
}
export function placedCounts(layouts,rooms=['A']){
  const counts=new Map();
  for(const room of rooms){
    if(!Array.isArray(layouts?.[room]))continue;
    for(const item of layouts[room]){
      if(!item||item.exhibit||item.bundleId!=null)continue;
      const key=stockKey(item.k);
      counts.set(key,(counts.get(key)||0)+1);
    }
  }
  return counts;
}
export function ownedCount(state,key){
  const canonical=stockKey(key);
  return state?.stock?.[canonical]??(state?.collection?.some(k=>stockKey(k)===canonical)?1:0);
}
