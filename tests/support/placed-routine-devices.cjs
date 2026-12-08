const assert=require('node:assert/strict');

module.exports=async function placeDevices(base,ctx,owner,products){
  const devices=products.map(([kind,category,code])=>({modelCode:code,displayName:category,category}));
  const items=products.map(([kind,category,code],i)=>({id:i+1,k:'catalog:'+kind+':'+code,
    deviceId:'camera-unit:'+code,x:8+i*8,y:10,f:0,e:0}));
  const state={schemaVersion:1,revision:1,collection:[],savedRoutines:[],dreamLayout:{},myLayout:{},cameraAppliances:devices};
  const html=await (await ctx.request.get(base+'/editor?space=my')).text();
  const entries=JSON.parse(html.match(/<script type="application\/json" id="account-data">([^<]+)<\/script>/)[1]).entries;
  const layout={room:'A',theme:'pink',layouts:{A:items}};
  for(const [key,obj] of [['lg-miniroom.dot.my',layout],['lg-miniroom.state',state]]){
    const response=await ctx.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},
      data:{owner,key,value:JSON.stringify(obj),before:entries[key]??null}});
    assert.ok(response.ok(),await response.text());
  }
  return state;
};
