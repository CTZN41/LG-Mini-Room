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
          assert.equal(await page.locator('#roomRoutine span').innerText(),label);
          await page.locator('#roomRoutine').tap();
        }
        await book('my');await detail('영화 보기');await tap('루틴 장착');await confirm('취소');
        assert.equal((await stored()).equippedRoutines,undefined);
        await sheet.waitFor();await tap('루틴 장착');await confirm('장착하기');
        await sheet.waitFor();await tap('닫기');await detail('침실 취침');await tap('루틴 교체');await confirm('취소');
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
        await page.reload();await page.locator('#routineBagButton').tap();await page.locator('[data-bag=routine]').tap();await page.locator('[data-mode=book]').tap();await detail('영화 보기');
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
      await page.goto(base+'/editor?space=my');await page.getByRole('button',{name:'조명 한 대로 체험'}).tap();
      const hint=page.locator('#contextHint');
      await hint.waitFor();assert.match(await hint.innerText(),/밤이에요/);
      await hint.getByRole('button',{name:'시간대 추천 닫기'}).tap();await page.reload();
      await page.locator('body.personal-browse #routineBagButton').waitFor();
      assert.equal(await hint.isVisible(),false,'같은 밤에 다시 제안하지 않는다');
      await page.locator('#routineBagButton').tap();await page.locator('[data-bag=routine]').tap();await page.locator('#bookRecommend').tap();
      assert.match(await page.locator('#shelfChoices').innerText(),/밤이에요/);
      await page.goto(base+'/editor?space=dream&inventory=1');await page.locator('[data-bag=routine]').tap();await page.locator('#bookRecommend').tap();
      assert.equal(await page.locator('#shelfAddTitle').innerText(),'드림룸 추천 루틴');
      assert.equal(await page.getByRole('button',{name:'직접 만들기'}).count(),0);
      temperature=29;
      await page.goto(base+'/editor?space=my');
      await page.evaluate(async()=>{const model=await import('/state.js');model.update(s=>{s.myFixtureId='sample-home-v1'})});
      await page.reload();await page.locator('#view[data-temperature="29"]').waitFor();
      const recommendations=async()=>{
        await page.locator('#routineBagButton').tap();await page.locator('[data-bag=routine]').tap();await page.locator('#bookRecommend').tap();
        return page.locator('#shelfChoices').innerText();
      };
      assert.match(await recommendations(),/바깥 기온이 29°/);
      temperature=14;raining=true;await page.reload();await page.locator('#view[data-weather=rain]').waitFor();
      assert.match(await recommendations(),/비가 오는 날/);
      observedAt='2026-11-29T10:00:00Z';await page.reload();await page.locator('body.personal-browse').waitFor();
      assert.doesNotMatch(await recommendations(),/비가 오는 날|바깥 기온이/);
      console.log('PASS 새 기온·비 관측 반영, 오래된 관측 제외');
      console.log('PASS 밤에 조명 추천, 닫은 뒤 재접속 중복 방지, 마이룸·드림룸 추천 목록 분리');
    }finally{await page.close()}
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
