const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

// Keep requests inside the test server while exercising the real GPS-to-KMA path.
const forecast=`
process.env.MINIROOM_KMA_KEY='test';
process.env.MINIROOM_WEATHER_PROVIDER='kma';
const original=globalThis.fetch;
globalThis.fetch=(url,options)=>{
  if(url.host!=='apis.data.go.kr')return original(url,options);
  const p=url.searchParams,baseDate=p.get('base_date'),baseTime=p.get('base_time'),nx=+p.get('nx'),ny=+p.get('ny');
  const local=nx===98&&ny===76;
  return Promise.resolve(Response.json({response:{header:{resultCode:'00'},body:{items:{item:[
    {baseDate,baseTime,nx,ny,category:'T1H',obsrValue:local?18:4},
    {baseDate,baseTime,nx,ny,category:'PTY',obsrValue:local?1:3}
  ]}}}}));
};`;

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await context.setGeolocation({latitude:35.179714,longitude:129.076253,accuracy:20});
    const page=await context.newPage();
    await page.addInitScript(()=>{
      window.weatherPositionReads=0;
      const get=navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      navigator.geolocation.getCurrentPosition=(success,error,options)=>{
        window.weatherPositionReads++;
        return get(position=>success({coords:position.coords,timestamp:Date.now()}),error,options);
      };
    });
    await join(page,base,'mobile-weather');
    const {user}=await (await page.request.get(base+'/api/members/me')).json();
    const home=()=>page.request.get(base+'/api/members/home-location').then(r=>r.json());
    const post=(path,data)=>page.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data:{owner:user.id,...data}});
    assert.ok((await post('home-location',{home:{latitude:37.573,longitude:126.979,label:'우리 집'}})).ok());
    const savedHome=await home();
    const invalid=await post('current-weather',{point:{latitude:90,longitude:0}});
    assert.equal(invalid.status(),400);

    await page.goto(base+'/editor?space=my&app=thinq');
    await page.locator('#view[data-weather-place="seoul-jongno"][data-precipitation="snow"]').waitFor();
    assert.equal(await page.evaluate(()=>weatherPositionReads),0,'no location prompt on entry');
    await context.grantPermissions(['geolocation']);

    await page.goto(base+'/members#profile');
    assert.equal(await page.locator('#useCurrentWeather').count(),0);
    await page.clock.install();
    const locations=[];
    page.on('request',r=>{
      if(r.url()===base+'/api/members/current-weather')locations.push(r.postDataJSON().point);
    });
    for(const [url,selector] of [['/miniroom/home?space=dream','#enter'],['/editor?space=my&app=thinq','#view'],
      ['/editor?space=dream&app=thinq','#view']]){
      await page.goto(base+url);
      await page.locator(selector+'[data-weather-place="current"][data-precipitation="rain"][data-temperature="18"]').waitFor();
    }
    assert.ok(locations.length>=3);
    assert.ok(locations.every(point=>point.latitude===35.18&&point.longitude===129.08));
    await page.locator('#overview').tap();
    await page.locator('body.room-overview #view[data-weather-place="current"]').waitFor();

    await context.setGeolocation({latitude:37.573,longitude:126.979,accuracy:20});
    await page.clock.fastForward(61_000);
    await page.locator('#view[data-weather-place="current"][data-precipitation="snow"]').waitFor();
    const reads=locations.length;
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await context.setGeolocation({latitude:35.179714,longitude:129.076253,accuracy:20});
    await page.clock.fastForward(15_000);
    assert.equal(locations.length,reads,'a hidden room stops polling');
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:false});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.locator('#view[data-weather-place="current"][data-precipitation="rain"]').waitFor();
    assert.equal(locations.length,reads+1,'returning to the room refreshes without waiting a minute');

    await page.route('**/api/members/current-weather',r=>r.fulfill({json:{placeId:'current',weather:null}}));
    await page.reload();
    await page.locator('#view[data-weather-place="seoul-jongno"][data-precipitation="snow"]').waitFor();
    assert.deepEqual(await home(),savedHome);
    console.log('PASS 390×844 · automatic GPS after grant, foreground refresh and minute updates, no entry prompt, current weather in home and both rooms, provider fallback, home coordinates preserved');
  }finally{await browser.close()}
},{nodeArgs:['--import','data:text/javascript;base64,'+Buffer.from(forecast).toString('base64')]})
.catch(error=>{console.error(error);process.exitCode=1});
