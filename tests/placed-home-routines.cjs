const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(12000);
    await join(page,base,'placed-routine');
    const api=base+'/api/members/';
    const owner=(await (await page.request.get(api+'me')).json()).user.id;
    function readEntries(){
      const db=new (require('node:sqlite').DatabaseSync)(file,{readOnly:true});
      try{return Object.fromEntries(db.prepare('SELECT key,value FROM saves WHERE owner=?').all(owner).map(r=>[r.key,r.value]))}
      finally{db.close()}
    }
    const saved=new Map();
    async function write(key,value){
      const raw=JSON.stringify(value);
      const response=await page.request.post(api+'save',{headers:{'X-Miniroom':'1'},data:{owner,key,value:raw,before:saved.get(key)??null}});
      if(response.ok())saved.set(key,raw);
      return response;
    }
    const key='lg-miniroom.state',layoutKey='lg-miniroom.dot.my',code='55LX1QKNA',unit='camera-unit:'+code;
    const home={schemaVersion:1,revision:1,collection:[],savedRoutines:[],dreamLayout:{},myLayout:{},myFixtureId:'sample-home-v1',
      cameraAppliances:[{modelCode:code,displayName:'거실 TV',category:'TV'}]};
    const record={templateId:'movie-night',anchorId:'sofa',actions:[{actionId:'tv-on',required:true}],bindings:{'tv-on':unit},exclusions:{}};
    const tv={k:'catalog:tv:'+code,deviceId:unit,id:1,x:12,y:12,f:0,e:0};
    const layout=items=>({room:'A',theme:'pink',layouts:{A:items}});
    async function denied(record){
      const response=await write(key,{...home,savedRoutines:[record]});
      assert.equal(response.status(),409);
      assert.equal((await response.json()).code,'routine_device_not_placed');
    }
    assert.ok((await write(key,home)).ok());
    await denied(record);
    assert.ok((await write(layoutKey,layout([{...tv,deviceId:'my-tv-1'}]))).ok());
    await denied({...record,bindings:{'tv-on':'my-tv-1'}});
    await page.goto(base+'/editor?space=my&app=thinq');
    const add=page.locator('#roomList').getByRole('button',{name:/추가/});
    await add.tap();
    assert.ok(await page.getByText('마이룸에 등록 가전을 먼저 배치해 주세요.',{exact:true}).isVisible());
    const discoveries=new (require('node:sqlite').DatabaseSync)(file);
    try{
      const award=discoveries.prepare('INSERT INTO dex_award(owner,card) VALUES(?,?)');
      for(const card of ['B03','B03-01','B08'])award.run(owner,card);
    }finally{discoveries.close()}
    async function checkDreamRegistration(tvPlaced){
      await page.goto(base+'/editor?space=dream&app=thinq&dex=B03');
      const dex=page.locator('#dreamDex:modal');
      const film=dex.locator('[data-register-card="B03"]:not([aria-busy])');
      await film.waitFor();
      assert.equal(await film.isEnabled(),tvPlaced,'기본 루틴에는 마이룸에 배치한 TV가 필요해요.');
      await dex.locator('[data-card="B03-01"] summary').tap();
      const detail=dex.locator('[data-register-card="B03-01"]:not([aria-busy])');
      await detail.waitFor();
      assert.equal(await detail.isEnabled(),tvPlaced,'발견한 세부 루틴도 마이룸 배치를 확인해요.');
      await dex.getByRole('button',{name:'전체 도감'}).tap();
      await dex.locator('[data-dex-id="B08"]').tap();
      const cooling=dex.locator('[data-register-card="B08"]:not([aria-busy])');
      await cooling.waitFor();
      assert.ok(await cooling.isDisabled(),'TV를 놓아도 에어컨 루틴은 활성화되지 않아요.');
      await dex.locator('.close').tap();
    }
    await checkDreamRegistration(false);
    // Obtain the editor's latest representation before writing the next arrangement.
    const entries=readEntries();
    for(const [k,v] of Object.entries(entries))saved.set(k,v);
    assert.ok((await write(layoutKey,layout([tv]))).ok());
    await denied({...record,bindings:{'light-dim':unit}});
    await checkDreamRegistration(true);
    await page.goto(base+'/editor?space=my&app=thinq');await add.tap();
    await page.getByRole('button',{name:'직접 만들기',exact:true}).tap();
    const form=page.locator('#dexPersonal:modal');
    for(const [width,height] of [[920,900],[320,568],[390,844]]){
      await page.setViewportSize({width,height});
      const fits=await form.evaluate(dialog=>{
        const box=dialog.getBoundingClientRect(),phone=document.body.getBoundingClientRect();
        const section=dialog.querySelector('section'),save=dialog.querySelector('[type=submit]').getBoundingClientRect();
        return box.left>=phone.left&&box.right<=phone.right&&box.top>=phone.top&&box.bottom<=phone.bottom&&
          section.scrollWidth<=section.clientWidth+1&&save.bottom<=box.bottom;
      });
      assert.ok(fits,'dialog must fit phone at '+width+'×'+height);
    }
    await form.getByRole('radio',{name:'청소',exact:true}).check();
    if(process.env.ROUTINE_SCREENSHOT)await page.screenshot({path:process.env.ROUTINE_SCREENSHOT});
    await form.getByLabel('루틴 이름').fill('배치한 TV 켜기');
    await form.getByLabel('가전',{exact:true}).selectOption(unit);
    await form.getByLabel('시작 방식',{exact:true}).selectOption('context');
    await form.getByRole('button',{name:/정확한 한국 시각/}).tap();
    await form.locator('#routineTimePanel').getByRole('button',{name:'확인',exact:true}).tap();
    await form.locator('[type=submit]').tap();
    await form.waitFor({state:'hidden'});
    await page.reload();
    await page.locator('#roomList').getByRole('button',{name:'배치한 TV 켜기',exact:true}).waitFor();
    const final=readEntries();
    const state=JSON.parse(final[key]);
    assert.equal(state.savedRoutines[0].icon,'🧹');
    assert.ok(await page.locator('#roomList').getByText('🧹',{exact:true}).isVisible());
    const {publicRecipes}=await import('../community.mjs');
    assert.equal(publicRecipes(final)[0].icon,'🧹');
    assert.equal(state.savedRoutines[0].bindings['step-0'],unit);
    for(const [k,v] of Object.entries(final))saved.set(k,v);
    assert.ok((await write(layoutKey,layout([]))).ok());
    assert.ok((await write(key,{...state,revision:state.revision+1})).ok());
    await denied(record);
    await checkDreamRegistration(false);
    console.log('PASS 드림룸 기본·세부 루틴의 마이룸 등록 버튼, 배치 및 수납 반영');
    // The discovery is seeded so this also covers editing a known card in a room missing its devices.
    await page.route('**/api/members/dream-discoveries',route=>route.fulfill({json:{dex:{earned:['B08']}}}));
    await page.goto(base+'/editor?space=my&app=thinq&dexCard=B08');
    await form.getByRole('heading',{name:'침실 냉방 시작'}).waitFor();
    assert.equal(await form.locator('.routine-icon-picker input[type=radio]').count(),6);
    assert.ok(await form.getByRole('button',{name:'내 루틴에 저장'}).isDisabled());
    assert.match(await form.locator('output').innerText(),/에어컨/);
    if(process.env.COOLING_SCREENSHOT)await page.screenshot({path:process.env.COOLING_SCREENSHOT});
    await form.getByRole('button',{name:'설정 닫기'}).tap();
    for(const source of ['home','editor']){
      await page.goto(base+'/members?space=my&from='+source+'#guestbook');
      const back=page.getByRole('link',{name:'방으로 돌아가기'});
      await back.tap();
      await page.waitForURL(url=>url.pathname===(source==='home'?'/miniroom/home':'/editor')&&url.searchParams.get('space')==='my');
    }
    const guest=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await join(guest,base,'guest-note-back');
    await guest.goto(base+'/miniroom/home?visit='+owner+'&space=dream');
    await guest.locator('#guest[href]').tap();
    const guestBack=guest.getByRole('link',{name:'방으로 돌아가기'});
    assert.equal(await guestBack.innerText(),'‹');
    await guestBack.tap();
    await guest.waitForURL(url=>url.pathname==='/miniroom/home'&&url.searchParams.get('visit')===owner);
    console.log('PASS friend guestbook returns to original host');
    console.log('PASS placed registered TV, empty room, fixture, missing required action, storage, guestbook home and editor return');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
