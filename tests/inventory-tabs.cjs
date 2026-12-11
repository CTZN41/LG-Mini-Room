const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
withServer(async (base,file)=>{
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
        const db=new (require('node:sqlite').DatabaseSync)(file);
        db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,1)').run(owner,'floor_lamp');db.close();
        const lamp={id:3,k:'floor_lamp',x:35,y:10,f:0,e:0};
        const layout={layoutVersion:1,room:'A',theme:'pink',woodRooms:['A','B','C'],layouts:{A:[lamp]}};
        const fixture=await page.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},
          data:{owner,key:'lg-miniroom.dot.my',before:null,value:JSON.stringify(layout)}});
        assert.equal(fixture.status(),200);
        const bag=page.locator('#routineBag'),tab=key=>bag.locator('[data-bag="'+key+'"]').tap();
        const mode=key=>bag.locator('[data-mode="'+key+'"]').tap(),scope=key=>bag.locator('[data-scope="'+key+'"]').tap();
        const open=async space=>{await page.goto(base+'/miniroom/home?space='+space);await page.getByRole('link',{name:'인벤토리',exact:true}).tap();await page.locator('html[data-inventory-entry=ready] #routineBag[open]').waitFor()};
        const movie=()=>bag.locator('[data-card-id="movie-night"] .routine-card').tap();
        const sheet=bag.locator('.book-sheet[open]'),take=sheet.getByRole('button',{name:'루틴 가져오기',exact:true});
        await open('dream');
        assert.deepEqual(await bag.locator('#bagFilters button:visible').allTextContents(),['가전','루틴','가구']);
        await scope('dream');await bag.locator('[data-family="TV"]').waitFor();
        await tab('routine');await mode('mine');await bag.getByText('아직 저장한 루틴이 없어요.').waitFor();
        await mode('book');await bag.locator('#bagRows strong').filter({hasText:/^영화 보기$/}).first().waitFor();
        assert.deepEqual(await bag.locator('#bagRows article').evaluateAll(nodes=>nodes.map(n=>n.dataset.cardId)),['movie-night']);
        await movie();assert.ok(await take.isDisabled());
        assert.doesNotMatch(await sheet.innerText(),/저장 후 장착 가능|가전 \d+\/\d+|미발견/,'저장 전 도감 상세는 기기 목록과 버튼만');
        await sheet.getByRole('button',{name:'닫기',exact:true}).tap();
        for(const space of ['dream','my']){
          await open(space);await tab('furniture');
          await bag.locator('#bagItems [data-item="floor_lamp"]').waitFor();
          assert.deepEqual(await bag.locator('#bagItems [data-item]').evaluateAll(items=>items.map(i=>i.dataset.item).sort()),space==='dream'?['floor_lamp','wall_light']:['floor_lamp']);
        }
        const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
        const balance=await wallet();
        await page.goto(base+'/editor?space=dream&homeAction=shop&shopTab=sale');
        const shop=page.locator('#decorShop[open]');
        for(const section of ['sale','goods','finish','decor']){
          await shop.locator('[data-shop="'+section+'"]').tap();
          assert.equal(await shop.locator('#shopGallery li').count(),section==='sale'?0:section==='finish'?6:19);
          assert.ok(await shop.locator('#shopMore').isHidden());
        }
        assert.equal(await wallet(),balance);
        for(const [kind,item] of [['buy','decor_coffee'],['buy','retro-set'],['sell',key]]){
          const attempt=await page.request.post(base+'/api/members/trade',{headers:{'X-Miniroom':'1'},
            data:{owner,kind,item,ticket:require('node:crypto').randomUUID()}});
          assert.equal(attempt.status(),409);assert.equal((await attempt.json()).code,kind==='sell'?'last-unit':'item-unlisted');
        }
        assert.equal(await wallet(),balance);
        await open('my');
        const lamps=()=>page.frames().find(f=>['/editor','/inventory'].includes(new URL(f.url()).pathname)).evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.dot.my')).layouts.A.filter(o=>o.k==='floor_lamp'));
        const initialLamps=await lamps();assert.equal(initialLamps.length,1);assert.ok(!initialLamps[0].deviceId);
        await page.goto(base+'/editor?space=my&homeAction=registered&app=thinq');await page.getByRole('button',{name:'가전 목록 불러오기',exact:true}).tap();await page.evaluate(()=>roomStorage.whenSynced());
        assert.equal(await page.locator('#libraryItems [data-product="floor_lamp"]').count(),0);
        assert.deepEqual(await lamps(),initialLamps);
        await open('dream');await scope('dream');
        assert.equal(await bag.locator('[data-family="조명"]').count(),0);await bag.locator('[data-family="TV"]').tap();
        await bag.locator('#bagItems [data-item]').first().waitFor();
        assert.equal(await bag.locator('#bagItems [data-unit]').count(),0);
        assert.equal(await bag.locator('#bagItems [data-item]').count(),1);
        await scope('my');await bag.locator('[data-family="TV"]').tap();assert.equal(await bag.locator('#bagItems [data-item]').count(),2);
        await tab('routine');await mode('book');await movie();await take.tap();
        const dialog=page.locator('#importRoutineDialog[open]'),save=dialog.getByRole('button',{name:'내 루틴에 추가'});
        assert.ok(await save.isDisabled());await dialog.getByLabel(/TV 켜기/).selectOption('my-tv-2');
        await dialog.getByLabel(/조명/).selectOption('my-light-1');await save.tap();
        await bag.locator('#savedRoutineList [data-routine-id="movie-night"]').waitFor();
        await mode('book');await movie();assert.ok(await sheet.getByRole('button',{name:'내 루틴에 추가됨'}).isDisabled());
        await sheet.getByRole('button',{name:'닫기',exact:true}).tap();
        await open('my');await tab('routine');await bag.locator('#savedRoutineList [data-routine-id="movie-night"]').waitFor();
        await page.goBack();
        await page.waitForURL(base+'/miniroom/home?space=my');
        await page.locator('#roomTab').tap();
        await page.locator('body.personal-browse').waitFor();
        assert.ok(await page.locator('#living').isHidden());
        await page.locator('#roomListAll').tap();
        await page.locator('.shelf-row[data-routine-id="movie-night"]').getByRole('button',{name:'조건 설정'}).waitFor();
        const records=await page.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.state')).savedRoutines);
        assert.equal(records[0].bindings['light-dim'],'my-light-1');
        assert.equal(records.length,1);assert.equal(records[0].bindings['tv-on'],'my-tv-2');assert.equal(records[0].exclusions['curtain-close'],'no_device');
        assert.deepEqual(errors,[]);console.log('PASS',width,height,'empty owned furniture, categorized shop, balance and placements preserved, appliance scopes, import eligibility, TV selection, catalog retained, saved list after reload');
      }finally{await page.close()}
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
