const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const context=await browser.newContext({viewport:{width:360,height:780},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
    const page=await context.newPage();
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    let time='2026-12-02T03:00:00Z',weather='dry';
    await page.clock.setFixedTime(new Date(time));
    await page.route('**/api/routine-context?**',route=>{
      if(weather==='unknown')return route.fulfill({status:503,body:''});
      return route.fulfill({json:{placeId:new URL(route.request().url()).searchParams.get('place'),
        weather:{observedAt:time,raining:weather==='rain'||weather==='mixed',precipitation:weather==='dry'?'none':weather,temperature:10}}});
    });
    const api=(op,data)=>context.request.post(base+'/api/members/'+op,{headers:{'X-Miniroom':'1'},data});
    const account={name:'검수',username:'room-skins',nickname:'구름',password:'123456'};
    const {id:owner}=await (await api('join',account)).json();
    const tv='catalog:tv:55LX1QKNA';
    const items=[{id:1,k:'sofa',x:46,y:26,turn:1,f:1,e:0},{id:2,k:tv,x:10,y:12,f:0,e:0}];
    const layout={layoutVersion:1,room:'A',theme:'pink',woodRooms:['A'],layouts:{A:items}};
    for(const [key,value] of Object.entries({'lg-miniroom.state':{schemaVersion:1,revision:1,collection:[tv],
      collectedAt:{[tv]:1700000000000},dreamLayout:{},myLayout:{},savedRoutines:[]},dotroom:layout})){
      assert.equal((await api('save',{owner,key,before:null,value:JSON.stringify(value)})).status(),200);
    }
    async function settings(){await page.goto(base+'/members#profile')}
    async function skin(value){
      await settings();await page.locator('[data-pref="skin"][data-value="'+value+'"]').tap();
      await page.locator('html[data-skin="'+value+'"] [data-pref="skin"][aria-pressed=true][data-value="'+value+'"]').waitFor();
    }
    async function home(){
      await page.goto(base+'/miniroom/home?space=dream');
      await page.locator('#roomImage[alt^="드림룸"]').waitFor();
    }
    async function backdrop(id,period){
      const el=page.locator(id+'[data-period='+period+'][data-weather='+weather+']');
      await el.waitFor();
      return el.evaluate(node=>({image:getComputedStyle(node).backgroundImage,
        rain:node.querySelector('.room-precipitation')?.dataset.precipitation??'none',
        pointer:node.querySelector('.room-precipitation')&&getComputedStyle(node.querySelector('.room-precipitation')).pointerEvents}));
    }
    const shots=process.env.ROOM_SKIN_SHOTS;
    if(shots)await fs.mkdir(shots,{recursive:true});
    const images=new Map();
    let artwork,position;
    for(const value of ['sky','sunset','night','blossom']){
      await skin(value);await home();
      const bg=await backdrop('#enter','day');
      assert.notEqual(bg.image,'none');assert.equal(bg.rain,'none');
      const img=page.locator('#roomImage');await img.evaluate(el=>el.decode());
      const src=await img.getAttribute('src'),rect=await img.boundingBox();
      if(artwork){assert.equal(src,artwork,'same transparent room pixels including the TV');assert.deepEqual(rect,position)}
      else{artwork=src;position=rect}
      images.set(value,bg.image);
      if(shots)await page.screenshot({path:path.join(shots,'room-'+value+'-360x780.png')});
    }
    assert.equal(new Set(images.values()).size,4);
    await settings();await page.getByRole('button',{name:'블루',exact:true}).tap();
    await page.locator('html[data-tone=blue]').waitFor();await home();
    assert.equal((await backdrop('#enter','day')).image,images.get('blossom'));
    await page.locator('#enter').tap();await page.locator('body.room-overview').waitFor();
    assert.equal((await backdrop('#view','day')).image,images.get('blossom'));
    await page.locator('#in').tap();await page.locator('#overviewEdit').tap();
    await page.locator('body.room-overview.personal-edit').waitFor();
    assert.equal((await backdrop('#view','day')).image,images.get('blossom'));
    await page.locator('#overviewEdit').tap();
    await page.locator('body.room-overview:not(.personal-edit)').waitFor();
    await home();await page.locator('#roomTab').tap();
    await page.locator('#myLink').tap();await page.locator('body[data-space=my]').waitFor();
    assert.equal((await backdrop('#view','day')).image,images.get('blossom'));

    time='2026-12-02T09:00:00Z';weather='rain';await page.clock.setFixedTime(new Date(time));await home();
    const dusk=await backdrop('#enter','dusk');
    assert.equal(dusk.rain,'rain');assert.equal(dusk.pointer,'none');assert.notEqual(dusk.image,images.get('blossom'));
    assert.ok(dusk.image.includes('rgb(237, 180, 206)')&&dusk.image.includes('image/svg+xml'));
    const layer=page.locator('#enter .room-precipitation');
    async function pixels(){return layer.evaluate(canvas=>canvas.toDataURL())}
    const frozen=await pixels();
    await page.waitForTimeout(100);assert.equal(await pixels(),frozen,'reduced motion freezes rain');
    for(const kind of ['snow','mixed']){
      weather=kind;await home();
      await page.locator('#enter .room-precipitation[data-precipitation='+kind+']').waitFor();
      assert.equal(await page.locator('#enter').evaluate(el=>getComputedStyle(el).backgroundImage),dusk.image);
      assert.equal(await page.locator('#roomImage').getAttribute('src'),artwork);
      await page.emulateMedia({reducedMotion:'no-preference'});
      const first=await pixels();
      await page.waitForFunction(first=>document.querySelector('#enter .room-precipitation').toDataURL()!==first,first);
      await page.emulateMedia({reducedMotion:'reduce'});
    }
    const response=page.waitForResponse(r=>r.url().includes('/api/routine-context?')&&r.status()===503);
    weather='unknown';await page.reload();await response;
    const failed=await backdrop('#enter','dusk');assert.equal(failed.image,dusk.image);assert.equal(failed.rain,'none');
    time='2026-12-02T14:00:00Z';weather='dry';await page.clock.setFixedTime(new Date(time));await page.reload();
    const night=await backdrop('#enter','night');assert.notEqual(night.image,dusk.image);
    assert.ok(night.image.includes('rgb(237, 180, 206)'));
    async function switchAccount(username){
      await settings();await page.locator('#accountDetails summary').tap();await page.locator('#logout').tap();
      await page.waitForURL('**/login');
      await page.locator('#login [name=username]').fill(username);
      await page.locator('#login [name=password]').fill(account.password);
      await page.locator('#login .primary').tap();await page.waitForURL(base+'/');
    }
    await switchAccount(account.username);await home();
    assert.equal((await backdrop('#enter','night')).image,night.image);
    const other=await browser.newContext();
    const joined=await other.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{...account,username:'other-skins'}});
    assert.equal(joined.status(),201);await other.close();
    await switchAccount('other-skins');
    time='2026-12-02T03:00:00Z';await page.clock.setFixedTime(new Date(time));await home();
    assert.equal((await backdrop('#enter','day')).image,images.get('sky'));
    await page.evaluate(()=>document.documentElement.removeAttribute('data-skin'));
    assert.equal((await backdrop('#enter','day')).image,images.get('sky'));
    assert.deepEqual(errors,[]);
    console.log('PASS 360×780 rain, snow, mixed motion, reduced motion, four account skins, identical artwork and position, overview, editing, My Room, tone, weather and account restoration');
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
