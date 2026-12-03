const join=require('./join.cjs');

async function login(page,base,username,space){
  await join(page,base,username);
  await page.context().clearCookies();
  await page.goto(base+'/login');
  await page.locator('#login [name=username]').fill(username);
  await page.locator('#login [name=password]').fill('123456');
  await page.getByRole('button',{name:'로그인',exact:true}).tap();
  await page.waitForURL(base+'/');
  await page.goto(base+'/editor?space='+space+'&app=thinq');
  await page.locator('body.personal-browse').waitFor();
}

async function arrange(page,key,items){
  await page.evaluate(async({key,items})=>{
    if(key==='dotroom'){
      const state=JSON.parse(roomStorage.getItem('lg-miniroom.state')||'{"schemaVersion":1,"revision":0,"dreamLayout":{},"myLayout":{},"savedRoutines":[]}');
      state.collection=[...new Set([...(state.collection||[]),...items.map(o=>o.k).filter(k=>k.startsWith('catalog:'))])];
      roomStorage.setItem('lg-miniroom.state',JSON.stringify(state));
      await roomStorage.whenSynced();
    }
    roomStorage.setItem(key,JSON.stringify({layoutVersion:1,room:'A',theme:'pink',woodRooms:['A'],layouts:{A:items}}));
    await roomStorage.whenSynced();
  },{key,items});
  await page.reload();
  await page.locator('body.personal-browse').waitFor();
  await page.locator('#overview').tap();
  await page.locator('#overviewEdit').tap();
  await page.locator('body.room-overview.personal-edit').waitFor();
}

module.exports={login,arrange};
