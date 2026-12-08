const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const ctx = await browser.newContext({viewport:{width:360,height:780},hasTouch:true,isMobile:true});
    const page = await ctx.newPage();
    page.setDefaultTimeout(25000);
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    const url=base+'/api/members/device-status';
    const join=async (context,name)=>{
      const res=await context.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},
        data:{username:name,name,nickname:name,password:'012345'}});
      assert.equal(res.status(),201);return (await res.json()).id;
    };
    assert.equal((await ctx.request.get(url)).status(),401);
    const owner=await join(ctx,'device-status');
    const state={schemaVersion:1,revision:0,collection:[],savedRoutines:[],dreamLayout:{},myLayout:{},myFixtureId:'sample-home-v1',registeredTvIds:['my-tv-1','my-tv-2']};
    async function save(before,next){
      const r=await ctx.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},
        data:{owner,key:'lg-miniroom.state',value:JSON.stringify(next),before:before&&JSON.stringify(before)}});
      assert.equal(r.status(),200);
    }
    await save(null,state);
    const first=await (await ctx.request.get(url)).json();
    assert.equal(first.owner,owner);
    assert.equal(first.source,'demo');
    assert.deepEqual(first.readings,[{deviceId:'my-tv-1',power:'on'},{deviceId:'my-tv-2',power:'off'}]);
    const other=await browser.newContext();await join(other,'empty-status');
    assert.deepEqual((await (await other.request.get(url+'?owner='+owner)).json()).readings,[]);
    await other.close();
    const home=base+'/miniroom/home?space=my';
    const unit=name=>page.locator('#rows .unit').filter({has:page.getByText(name,{exact:true})});
    const power=(name,text)=>unit(name).getByText(text,{exact:true}).waitFor();
    const detail=page.locator('#registeredDetail[open]');
    await page.goto(home);
    await page.getByText('등록된 가전이 없어요.',{exact:true}).waitFor();
    assert.equal(await page.locator('#rows .unit').count(),0,'legacy demo devices are excluded from the home list');
    await save(state,{...state,registeredTvIds:['my-tv-1']});
    assert.deepEqual((await (await ctx.request.get(url)).json()).readings,[{deviceId:'my-tv-1',power:'on'}]);

    // Same catalog model, different device IDs. The test provider can change and lose its signal.
    const devices=['거실 TV','침실 TV'].map((name,i)=>({name,id:'id-'+i,category:'TV',modelCode:'55LX1QKNA'}));
    await ctx.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'thinq',devices}}));
    let readings=[{deviceId:'id-1',power:'off'},{deviceId:'id-0',power:'on'}],mode='ok',reads=0;
    await ctx.route('**/api/members/device-status',async r=>{
      assert.equal(r.request().method(),'GET');reads++;
      if(mode==='offline')return r.abort('internetdisconnected');
      if(mode==='timeout')return; // Remain pending until the browser's request deadline.
      return r.fulfill({json:{owner:mode==='other'?'99999999':owner,source:'thinq',readings}});
    });
    await page.goto(home);
    await power('거실 TV','켜짐');await power('침실 TV','꺼짐');
    readings=[{deviceId:'id-0',power:'off'},{deviceId:'id-1',power:'on'}];
    await power('거실 TV','꺼짐');await power('침실 TV','켜짐'); // 15-second automatic refresh
    await unit('침실 TV').tap();await detail.waitFor();
    assert.equal(await detail.locator('#registeredPlacement').innerText(),'미배치');
    assert.doesNotMatch(await detail.innerText(),/가동 상태|루틴 만들기/);
    assert.equal(await detail.locator('#registeredModel').innerText(),'55LX1QKNA');
    mode='timeout';await page.goto(home);await power('침실 TV','확인할 수 없음'); // Dropped response must retire the old positive state.
    mode='ok';await power('침실 TV','켜짐');
    mode='offline';await Promise.all([page.waitForEvent('requestfailed',{predicate:r=>r.url()===url,timeout:25000}),page.goto(home)]);
    await Promise.all(devices.map(d=>power(d.name,'확인할 수 없음')));
    mode='ok';readings=[{deviceId:'id-1',power:'off'}];
    await page.reload();await power('침실 TV','꺼짐');await power('거실 TV','확인할 수 없음');
    mode='other';await Promise.all([page.waitForResponse(url),page.reload()]);
    await power('침실 TV','확인할 수 없음');
    await page.goto(base+'/miniroom/home?space=dream');
    await page.locator('#roomImage').waitFor();
    const previous=reads;
    await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
    assert.equal(reads,previous);
    assert.deepEqual(errors,[]);
    console.log('PASS 6-A: scoped demo, two identical TVs, placement-only detail, periodic changes, timeout/offline, recovery, missing ID and foreign session');
  } finally {await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
