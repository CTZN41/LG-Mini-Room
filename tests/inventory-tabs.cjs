const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[390,844]]){
      const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
      try{
        page.setDefaultTimeout(6500);
        const errors=[];page.on('pageerror',e=>errors.push(e.message));
        const join=await page.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{name:'검수',nickname:'인벤토리',username:'inv-'+width,password:'123456'}});
        assert.equal(join.status(),201);
        const owner=(await join.json()).id,key='catalog:tv:55LX1QKNA';
        const state={schemaVersion:1,revision:0,collection:[key],dreamLayout:{},myFixtureId:null,myLayout:{},savedRoutines:[]};
        const set=await page.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},data:{owner,key:'lg-miniroom.state',before:null,value:JSON.stringify(state)}});
        assert.equal(set.status(),200);
        const bag=page.locator('#routineBag'),tab=key=>bag.locator('[data-bag="'+key+'"]').tap();
        const mode=key=>bag.locator('[data-mode="'+key+'"]').tap(),scope=key=>bag.locator('[data-scope="'+key+'"]').tap();
        const open=async space=>{await page.goto(base+'/miniroom/home?space='+space);await page.getByRole('link',{name:'인벤토리',exact:true}).tap();await bag.waitFor()};
        const movie=()=>bag.locator('[data-card-id="movie-night"] .routine-card').tap();
        const sheet=bag.locator('.book-sheet[open]'),take=sheet.getByRole('button',{name:'루틴 가져오기',exact:true});
        await open('dream');
        assert.deepEqual(await bag.locator('#bagFilters button:visible').allTextContents(),['가전','루틴','가구']);
        await scope('dream');await bag.locator('[data-family="TV"]').waitFor();
        await tab('routine');await mode('book');await movie();assert.ok(await take.isDisabled());await sheet.getByRole('button',{name:'닫기',exact:true}).tap();
        await tab('furniture');await bag.locator('[data-item="sofa"]').waitFor();assert.equal(await bag.locator('[data-item="decor_coffee"]').count(),0);
        await page.goto(base+'/editor?space=my&app=thinq');await page.locator('body.personal-browse').waitFor();await page.locator('#more').tap();await page.locator('#libraryButton').tap();await page.getByRole('button',{name:'체험용 기기 사용',exact:true}).tap();await page.evaluate(()=>roomStorage.whenSynced());
        await open('dream');await scope('all');await bag.locator('[data-family="TV"]').tap();
        await page.waitForFunction(()=>document.querySelectorAll('#bagItems [data-unit]').length===2);
        assert.equal(await bag.locator('#bagItems [data-item]').count(),3);
        await scope('my');await bag.locator('[data-family="TV"]').tap();assert.equal(await bag.locator('#bagItems [data-item]').count(),2);
        await tab('routine');await mode('book');await movie();await take.tap();
        const dialog=page.locator('#importRoutineDialog[open]'),save=dialog.getByRole('button',{name:'내 루틴에 추가'});
        assert.ok(await save.isDisabled());await dialog.getByLabel(/TV 켜기/).selectOption('my-tv-2');
        await dialog.getByLabel(/조명/).selectOption('my-light-1');await save.tap();
        await bag.locator('#savedRoutineList [data-routine-id="movie-night"]').waitFor();
        await mode('book');await movie();assert.ok(await sheet.getByRole('button',{name:'내 루틴에 추가됨'}).isDisabled());
        await open('my');await tab('routine');await bag.locator('#savedRoutineList [data-routine-id="movie-night"]').waitFor();
        await bag.locator('#bookConfirm').tap();
        assert.ok(await page.locator('#living').isHidden());
        await page.locator('#more').tap();await page.locator('#myRoomRoutines').tap();
        await page.locator('.shelf-row[data-routine-id="movie-night"]').getByRole('button',{name:'조건 설정'}).waitFor();
        const records=await page.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.state')).savedRoutines);
        assert.equal(records.length,1);assert.equal(records[0].bindings['tv-on'],'my-tv-2');assert.equal(records[0].exclusions['curtain-close'],'no_device');
        assert.deepEqual(errors,[]);console.log('PASS',width,height,'appliance scopes, owned furniture, import eligibility, TV selection, catalog retained, saved list after reload');
      }finally{await page.close()}
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
