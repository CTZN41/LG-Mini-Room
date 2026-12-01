const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[360,780],[390,844]]){
      const ctx=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:true});
      const page=await ctx.newPage();
      page.setDefaultTimeout(15000);
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      const api=(path,data)=>ctx.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data});
      try{
        const {id:owner}=await (await api('join',{name:'시험',username:'equip-'+width,password:'123456',nickname:'테스트'})).json();
        const movie={templateId:'movie-night',anchorId:'sofa',bindings:{'tv-on':'my-tv-2'},exclusions:{'curtain-close':'no_device'}};
        const lights={templateId:'custom-light',anchorId:'my-room',name:'침실 취침',custom:true,
          actions:[{actionId:'step-0',kind:'light',operation:'light-off',required:true,label:'조명 끄기',value:0}],
          bindings:{'step-0':'my-light-1'},exclusions:{}};
        const state={schemaVersion:1,revision:0,collection:[],myLayout:{'light-slot':'my-light-1'},dreamLayout:{},
          myFixtureId:'sample-home-v1',registeredTvIds:['my-tv-1','my-tv-2'],savedRoutines:[movie,lights]};
        const save=(before,value)=>api('save',{owner,key:'lg-miniroom.state',before,value:JSON.stringify(value)});
        assert.equal((await save(null,state)).status(),200);
        const tap=name=>page.getByRole('button',{name,exact:true}).tap();
        const detail=name=>tap(name+' 상세');
        const book=async space=>{
          await page.goto(base+'/editor?space='+space+'&inventory=1');
          await page.locator('[data-bag=routine]').tap();await page.locator('[data-mode=book]').tap();
          await page.locator('#bagRows [data-card-id="movie-night"]').waitFor();
        };
        const stored=()=>page.evaluate(async()=>{
          await roomStorage.whenSynced();
          return JSON.parse(roomStorage.getItem('lg-miniroom.state'));
        });
        async function confirm(label){await page.locator('#equipDialog:modal').getByRole('button',{name:label,exact:true}).tap()}
        const sheet=page.locator('.book-sheet:modal');
        async function home(space,label){
          await page.goto(base+'/miniroom/home?space='+space);
          await page.locator('#roomImage:not([hidden])').waitFor();
          assert.equal(await page.locator('.room [data-equipped]').count(),0);
          await page.getByRole('button',{name:'장착 중 · '+label,exact:true}).tap();
        }
        await book('my');await detail('영화 보기');await tap('루틴 장착');await confirm('취소');
        assert.equal((await stored()).equippedRoutines,undefined);
        await sheet.waitFor();await tap('루틴 장착');await confirm('장착하기');
        await sheet.waitFor();await tap('닫기');assert.equal(await page.locator('#bagRows article').count(),1);await page.locator('[data-mode=mine]').tap();await page.locator('#savedRoutineList [data-routine-id="custom-light"]').getByRole('button',{name:'상세 보기'}).tap();await tap('루틴 교체');await confirm('취소');
        assert.equal((await stored()).equippedRoutines.my.templateId,'movie-night');
        await sheet.waitFor();await tap('루틴 교체');await confirm('교체하기');
        assert.equal((await stored()).equippedRoutines.my.templateId,'custom-light');
        await book('dream');await detail('영화 보기');await tap('루틴 장착');await confirm('장착하기');
        const equipped=await stored();
        assert.deepEqual(equipped.savedRoutines,state.savedRoutines);
        assert.equal(equipped.equippedRoutines.dream.templateId,'movie-night');
        await home('my','침실 취침');await sheet.waitFor();assert.match(await sheet.innerText(),/이 방에 장착됨/);
        await home('dream','영화 보기');await sheet.waitFor();assert.match(await sheet.innerText(),/장착 해제/);
        const raw=await page.evaluate(()=>roomStorage.getItem('lg-miniroom.state'));
        const missing=JSON.parse(raw);missing.registeredTvIds=['my-tv-1'];missing.revision++;
        assert.equal((await save(raw,missing)).status(),200);
        await page.reload();await page.locator('#sideInventory').tap();await page.locator('[data-bag=routine]').tap();await page.locator('[data-mode=book]').tap();await detail('영화 보기');
        assert.match(await sheet.innerText(),/재연결 필요/);
        await tap('장착 해제');await confirm('해제하기');
        const final=await stored();assert.equal(final.equippedRoutines.dream,undefined);
        assert.equal(final.equippedRoutines.my.templateId,'custom-light');assert.deepEqual(final.savedRoutines,state.savedRoutines);
        await page.goto(base+'/editor?space=my&homeAction=device&deviceId=my-tv-1');
        await page.locator('#registeredCompose').tap();
        const selects=page.locator('#customDevices select');
        assert.deepEqual(await selects.evaluateAll(nodes=>nodes.filter(n=>n.value).map(n=>n.value)),['tv-on']);
        assert.deepEqual(errors,[]);
        console.log('PASS',width,height,'저장과 장착 분리, 교체 취소, 두 홈 재진입, 기기 소실, 해제, 기기 지정');
      }finally{await ctx.close()}
    }
    const page=await browser.newPage({viewport:{width:360,height:780},hasTouch:true,isMobile:true});
    try{
      const now='2026-11-29T13:00:00Z';
      let temperature=10,raining=false,observedAt=now;
      await page.clock.setFixedTime(new Date(now));
      await page.route('**/api/routine-context?**',route=>route.fulfill({json:{
        placeId:new URL(route.request().url()).searchParams.get('place'),
        weather:{temperature,raining,observedAt}
      }}));
      await page.addInitScript(()=>{
        if(!localStorage.getItem('lg-miniroom.state'))localStorage.setItem('lg-miniroom.state',JSON.stringify({
          schemaVersion:1,revision:0,collection:[],dreamLayout:{},myLayout:{'light-slot':'my-light-1'},
          myFixtureId:'sample-light-v1',registeredTvIds:[],savedRoutines:[]
        }));
      });
      for(const [space,temp,rain] of [['my',10,false],['my',29,true],['dream',29,true]]){
        temperature=temp;raining=rain;
        await page.goto(base+'/editor?space='+space);
        await page.locator('#view[data-period=night][data-weather='+(rain?'rain':'dry')+']').waitFor();
        assert.equal(await page.locator('#contextHint').count(),0);
        await page.locator('#sideInventory').tap();await page.locator('[data-bag=routine]').tap();
        for(const mode of ['mine','book']){
          await page.locator('[data-mode='+mode+']').tap();
          assert.equal(await page.locator('#routineBag').getByRole('button',{name:/추천/}).count(),0);
        }
        await page.locator('#bagRows [data-card-id="movie-night"]').waitFor();
        assert.equal(await page.locator('#bagRows article').count(),1);
      }
      await page.goto(base+'/editor?space=my');await page.locator('#more').tap();await page.locator('#myRoomRoutines').tap();
      await page.getByRole('button',{name:'＋ 추가',exact:true}).tap();
      const add=page.locator('#shelfAdd:modal');
      assert.equal(await add.locator('h2').innerText(),'루틴 추가');
      assert.equal(await add.getByRole('button',{name:/추천/}).count(),0);
      await add.getByRole('button',{name:'직접 만들기'}).tap();
      await page.locator('#customName').fill('내가 만든 취침');
      await page.locator('#customDevices select').first().selectOption('light-off');
      await page.locator('#customNext').tap();await page.locator('#reviewSave').tap();
      await page.locator('#savedRoutineList').getByText('내가 만든 취침',{exact:true}).waitFor();
      await page.reload();await page.locator('#sideInventory').tap();await page.locator('[data-bag=routine]').tap();
      await page.locator('#savedRoutineList').getByText('내가 만든 취침',{exact:true}).waitFor();
      console.log('PASS no room or inventory recommendations, movie catalog and manual routine creation after reload');
    }finally{await page.close()}
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
