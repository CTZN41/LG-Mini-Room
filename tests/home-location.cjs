const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

// Intercept only Kakao in the isolated test server. Production uses real HTTPS.
const providerFixture=`
process.env.KAKAO_REST_API_KEY='fixture';
const original=globalThis.fetch;
globalThis.fetch=(url,options)=>{
  if(!(url instanceof URL)||url.hostname!=='dapi.kakao.com')return original(url,options);
  if(options.headers.Authorization!=='KakaoAK fixture')return new Response(null,{status:401});
  if(url.pathname.endsWith('/coord2address.json')){
    if(url.searchParams.get('x')==='126.98')return Response.json({documents:[{address:{address_name:'서울 종로구 세종로 1'}}]});
    if(url.searchParams.get('x')==='126.97')return Response.json({documents:[]});
    if(url.searchParams.get('x')!=='126.979123'||url.searchParams.get('y')!=='37.573456')return new Response(null,{status:400});
    return Response.json({documents:[{road_address:{address_name:'서울 중구 세종대로 110'},address:{address_name:'서울 중구 태평로1가 31'}}]});
  }
  const query=url.searchParams.get('query');
  if(query==='서버오류')return new Response(null,{status:503});
  const documents=query==='세종대로'?['110','120'].map(no=>({x:'126.9779',y:'37.5664',road_address:{address_name:'서울 중구 세종대로 '+no}})):[];
  return Response.json({documents});
};`;

async function checkChangingAccuracy(page){
  // Simulate a phone refining its first fix, using the same stream for both APIs.
  await page.evaluate(()=>{
    let nextFix, watchId=0;
    window.gpsTest={
      emit(accuracy,latitude,longitude){nextFix?.({coords:{accuracy,latitude,longitude}})},
      active(){return Boolean(nextFix)}
    };
    Object.assign(navigator.geolocation,{
      getCurrentPosition(success){nextFix=value=>{nextFix=null;success(value)}},
      watchPosition(success){nextFix=success;return ++watchId},
      clearWatch(id){if(id===watchId)nextFix=null}
    });
  });
  let lookups=0;
  page.on('request',request=>{if(request.url().endsWith('/home-address'))lookups++});
  const emit=(metres,lat=37.573456,lon=126.979123)=>page.evaluate(
    ([accuracy,latitude,longitude])=>window.gpsTest.emit(accuracy,latitude,longitude),[metres,lat,lon]);
  const start=async()=>{
    await page.locator('#locateHome').tap();
    await page.waitForFunction(()=>window.gpsTest.active());
  };
  const active=()=>page.evaluate(()=>window.gpsTest.active());
  const status=page.locator('#homeLocationStatus');
  await start();
  await emit(185,37.572,126.978);
  await status.filter({hasText:'185m'}).waitFor();
  await emit(65,37.573,126.979);
  await emit(22);
  await page.locator('#saveHome').waitFor();
  assert.match(await status.innerText(),/22m/,'the final preview must use the refined location');
  assert.match(await status.innerText(),/서울 중구 세종대로 110/);
  assert.equal(lookups,1);
  assert.equal(await active(),false);
  await page.locator('#cancelHome').tap();
  await page.clock.install();
  await start();
  await emit(70);
  await emit(135,37.572,126.978);
  await page.clock.fastForward(15001);
  await page.locator('#saveHome').waitFor();
  assert.match(await status.innerText(),/70m/);
  assert.equal(await active(),false);
  await page.locator('#cancelHome').tap();
  await start();
  await emit(185);
  await page.clock.fastForward(15001);
  await page.locator('#saveHome').waitFor();
  assert.equal(await page.locator('#homeAddressForm').isHidden(),true);
  assert.doesNotMatch(await status.innerText(),/실제 집과|아래에서/);
  assert.match(await status.innerText(),/185m/);
  assert.equal(await active(),false);
  assert.equal(lookups,3);
  assert.match(await status.innerText(),/서울 중구 세종대로 110/);
  await page.locator('#cancelHome').tap();
  await start();
  await emit(18,37.573456,126.98);
  await page.locator('#saveHome').waitFor();
  assert.match(await status.innerText(),/서울 종로구 세종로 1/);
  await page.locator('#cancelHome').tap();
  await start();
  await emit(18,37.573456,126.97);
  await page.locator('#homeAddressQuery').waitFor();
  assert.equal(await page.locator('#saveHome').isHidden(),true);
  await page.locator('#cancelHome').tap();
  await start();
  await emit(160);
  await page.locator('#cancelHome').tap();
  assert.equal(await active(),false);
  assert.equal(await page.locator('#saveHome').isHidden(),true);
  await page.reload(); // Restore the native browser APIs for the remaining tests.
}


withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome',ignoreDefaultArgs:['--hide-scrollbars']});
  try{
    const context=await browser.newContext({viewport:{width:360,height:780},isMobile:true,hasTouch:true,
      permissions:['geolocation'],geolocation:{latitude:37.573456,longitude:126.979123,accuracy:18}});
    const endpoint=base+'/api/members/';
    const post=(ctx,path,data)=>ctx.request.post(endpoint+path,{headers:{'X-Miniroom':'1'},data});
    const read=async ctx=>(await ctx.request.get(endpoint+'home-location')).json();
    const credentials={username:'home-location-qa',password:'012345'};
    const joined=await post(context,'join',{...credentials,name:'테스트',nickname:'집 위치'});
    assert.equal(joined.status(),201);
    const {id}=await joined.json();
    const frame=await browser.newContext({viewport:{width:390,height:844},storageState:await context.storageState()});
    const framePage=await frame.newPage();
    await framePage.goto(base+'/members#profile');
    await framePage.locator('#chooseFrame').waitFor();
    const measure=()=>framePage.locator('#sheet').evaluate(sheet=>({
      width:sheet.clientWidth,card:sheet.querySelector('.pref-card').offsetWidth,outer:sheet.getBoundingClientRect().toJSON(),
      scrollable:sheet.scrollHeight>sheet.clientHeight
    }));
    for(const id of ['homeLocation','accountDetails']){
      const before=await measure(),summary=framePage.locator('#'+id+' > summary');
      await summary.click();
      await framePage.locator('#'+id+'[open]').waitFor();
      if(id==='homeLocation')await framePage.locator('#locateHome').waitFor();
      const {scrollable,...after}=await measure();
      assert.equal(scrollable,true);
      assert.deepEqual(after,{width:before.width,card:before.card,outer:before.outer});
      await summary.click();
    }
    await frame.close();
    const page=await context.newPage();
    const settings=async()=>{
      await page.goto(base+'/members#profile');
      await page.getByText('집 위치 설정',{exact:true}).tap();
      await page.waitForFunction(()=>!document.getElementById('locateHome').disabled);
    };
    const registered={latitude:37.57346,longitude:126.97912,label:'서울 중구 세종대로 110'};
    await settings();
    await checkChangingAccuracy(page);
    await settings();
    await page.locator('#locateHome').tap();
    await page.getByText(/예상 오차 약 18m/).waitFor();
    assert.equal((await read(context)).home,null);
    await page.locator('#cancelHome').tap();
    assert.equal(await page.locator('#saveHome').isHidden(),true);
    await page.locator('#locateHome').tap();
    await page.getByText(/서울 중구 세종대로 110/).waitFor();
    await page.setViewportSize({width:320,height:568});
    const buttons=page.locator('.home-location-actions button:visible');
    async function checkActions(names,primary){
      assert.deepEqual(await buttons.allTextContents(),names);
      const tops=await buttons.evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().top));
      assert.ok(tops.every(top=>Math.abs(top-tops[0])<1));
      assert.equal(await primary.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(185, 50, 72)');
    }
    await checkActions(['우리 집으로 저장','주소 검색','취소'],page.locator('#saveHome'));
    await page.getByRole('button',{name:'주소 검색',exact:true}).tap();
    await checkActions(['검색','취소'],page.locator('#searchHome'));
    await page.locator('#cancelHome').tap();
    await page.locator('#locateHome').tap();
    await page.locator('#saveHome').tap();
    await page.getByText(/등록된 우리 집 ·/).waitFor();
    assert.deepEqual((await read(context)).home,registered);
    await post(context,'logout',{owner:id});
    assert.equal((await context.request.get(endpoint+'home-location')).status(),401);
    assert.equal((await post(context,'login',credentials)).status(),200);
    await page.goto('about:blank');
    await settings();
    await page.getByText(/등록된 우리 집 ·/).waitFor();
    const other=await browser.newContext();
    const otherJoin=await post(other,'join',{name:'검수',nickname:'다른 집',username:'other-gps',password:'012345'});
    assert.equal(otherJoin.status(),201);
    assert.equal((await read(other)).home,null);
    assert.equal((await post(other,'home-location',{owner:id,home:null})).status(),409);
    assert.equal((await post(context,'home-location',{owner:id,home:{latitude:91,longitude:122}})).status(),400);
    assert.deepEqual((await read(context)).home,registered);

    await page.locator('#findHome').tap();
    const search=async query=>{
      await page.locator('#homeAddressQuery').fill(query);
      await page.getByRole('button',{name:'검색',exact:true}).tap();
    };
    await search('없는주소');
    await page.getByText(/검색 결과가 없어요/).waitFor();
    await search('서버오류');
    await page.getByText(/주소를 불러오지 못했어요/).waitFor();
    await search('세종대로');
    await page.getByRole('button',{name:'서울 중구 세종대로 110',exact:true}).tap();
    assert.deepEqual((await read(context)).home,registered);
    await page.locator('#cancelHome').tap();
    assert.deepEqual((await read(context)).home,registered);

    const session=await context.newCDPSession(page);
    await session.send('Browser.setPermission',{origin:base,permission:{name:'geolocation'},setting:'denied',browserContextId:(await session.send('Target.getTargetInfo')).targetInfo.browserContextId});
    await page.locator('#locateHome').tap();
    await page.getByText(/위치 권한이 꺼져/).waitFor();
    assert.deepEqual((await read(context)).home,registered);
    await search('세종대로');
    await page.getByRole('button',{name:'서울 중구 세종대로 120',exact:true}).tap();
    await page.getByRole('button',{name:'이 주소로 저장'}).tap();
    await page.getByText('등록된 우리 집 · 서울 중구 세종대로 120').waitFor();
    await page.reload();
    await settings();
    await page.getByText('등록된 우리 집 · 서울 중구 세종대로 120').waitFor();
    assert.deepEqual((await read(context)).home,{latitude:37.5664,longitude:126.9779,label:'서울 중구 세종대로 120'});
    assert.equal((await read(other)).home,null);
    const confirmation=page.getByRole('dialog',{name:'등록한 우리 집 위치를 지울까요?'});
    let removals=0;
    page.on('request',request=>{
      if(request.url()===endpoint+'home-location'&&request.method()==='POST'&&request.postDataJSON().home===null)removals++;
    });
    for(const [width,height] of [[320,568],[390,844],[1000,900]]){
      await page.setViewportSize({width,height});
      await page.locator('#removeHome').tap();
      const card=await confirmation.boundingBox(),phone=await page.locator('body').boundingBox();
      assert.ok(card&&card.x>=phone.x&&card.y>=phone.y&&card.x+card.width<=phone.x+phone.width&&card.y+card.height<=phone.y+phone.height);
      await confirmation.getByRole('button',{name:'취소'}).tap();
      assert.equal((await read(context)).home.label,'서울 중구 세종대로 120');
    }
    await page.setViewportSize({width:360,height:780});
    await page.locator('#removeHome').tap();await page.keyboard.press('Escape');
    await confirmation.waitFor({state:'hidden'});assert.equal(removals,0);
    await page.locator('#removeHome').tap();
    await confirmation.getByRole('button',{name:'등록 해제'}).tap();
    await page.getByText('집에서 현재 위치를 확인하거나 주소로 찾아보세요.').waitFor();
    assert.equal((await read(context)).home,null);
    assert.equal(removals,1);
    await settings();
    assert.equal(await page.locator('#removeHome').isHidden(),true);
    console.log('PASS home location: preview, cancel, save, relogin, isolation, invalid coordinates, denied, replace, delete (360x780)');
  }finally{await browser.close()}
}, {nodeArgs:['--import','data:text/javascript,'+encodeURIComponent(providerFixture)]}).catch(error=>{console.error(error);process.exitCode=1});
