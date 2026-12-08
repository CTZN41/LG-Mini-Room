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
  if(url.pathname.endsWith('/coord2regioncode.json')){
    if(url.searchParams.get('x')!=='126.979123'||url.searchParams.get('y')!=='37.573456')return new Response(null,{status:400});
    return Response.json({documents:[{region_type:'B',address_name:'서울 종로구 세종로'}]});
  }
  const query=url.searchParams.get('query');
  if(query==='서버오류')return new Response(null,{status:503});
  const documents=query==='세종대로'?['110','120'].map(no=>({x:'126.9779',y:'37.5664',road_address:{address_name:'서울 중구 세종대로 '+no}})):[];
  return Response.json({documents});
};`;

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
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
    const page=await context.newPage();
    const settings=async()=>{
      await page.goto(base+'/members#profile');
      await page.getByText('집 위치 설정',{exact:true}).tap();
      await page.waitForFunction(()=>!document.getElementById('locateHome').disabled);
    };
    const registered={latitude:37.5735,longitude:126.9791,label:'서울 종로구 세종로'};
    await settings();
    await page.locator('#locateHome').tap();
    await page.getByText(/예상 오차 약 18m/).waitFor();
    assert.equal((await read(context)).home,null);
    await page.locator('#cancelHome').tap();
    assert.equal(await page.locator('#saveHome').isHidden(),true);
    await page.locator('#locateHome').tap();
    await page.getByText(/서울 종로구 세종로 · 예상 오차/).waitFor();
    await page.getByRole('button',{name:'아니요, 주소로 찾기'}).tap();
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
      await page.locator('#homeAddressForm button').tap();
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
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#removeHome').tap();
    await page.getByText('집에서 현재 위치를 확인하거나 주소로 찾아보세요.').waitFor();
    assert.equal((await read(context)).home,null);
    console.log('PASS home location: preview, cancel, save, relogin, isolation, invalid coordinates, denied, replace, delete (360x780)');
  }finally{await browser.close()}
}, {nodeArgs:['--import','data:text/javascript,'+encodeURIComponent(providerFixture)]}).catch(error=>{console.error(error);process.exitCode=1});
