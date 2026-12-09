const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async (base,filename)=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const origin=base+'/api/members/';
    const context=()=>browser.newContext({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    const host=await context(),guest=await context();
    const post=async(ctx,path,data)=>{
      const res=await ctx.request.post(origin+path,{headers:{'X-Miniroom':'1'},data});
      const body=await res.json();assert.ok(res.ok(),path+' '+JSON.stringify(body));return body;
    };
    const wallet=async ctx=>(await ctx.request.get(origin+'wallet')).json();
    async function checkCoin(container){
      const icon=container.locator('svg');
      assert.equal(await icon.count(),1);
      assert.equal(await icon.locator('use').getAttribute('href'),'/home-icons.svg#coin');
      await icon.waitFor({state:'visible'});
      const box=await icon.boundingBox();
      assert.deepEqual([box.width,box.height],[16,16]);
    }
    async function checkHeader(page,selector,points){
      const coin=page.locator(selector);
      await coin.locator('span').filter({hasText:new RegExp('^'+points+'$')}).waitFor();
      await checkCoin(coin);
      assert.equal(await coin.evaluate(el=>getComputedStyle(el,'::before').content),'none');
      const icon=await coin.locator('svg').boundingBox(),value=await coin.locator('span').boundingBox();
      assert.equal(value.x-icon.x-icon.width,8);
    }
    async function checkQuestPage(page,points){
      await page.waitForFunction(n=>document.getElementById('questPoints').textContent===String(n),points);
      const quests=page.locator('[data-view=quests]:visible');
      assert.equal(await quests.locator('#ledger').count(),0);
      assert.doesNotMatch(await quests.innerText(),/포인트 내역|아직 받은 포인트가 없어요/);
      assert.deepEqual(await quests.locator('.quest-actions a').allTextContents(),['내 레벨','상점']);
      assert.equal(await quests.getByRole('link',{name:/^(가져온 루틴|할인 쿠폰|내 방명록)$/}).count(),0);
      await checkHeader(page,'#coins',points);
      await checkCoin(quests.locator('#questPoints'));
      await checkCoin(quests.locator('#dailyBonus'));
      assert.equal(await quests.locator('#dailyTasks b').count(),4);
    }
    const state={schemaVersion:1,revision:0,collection:[],savedRoutines:[],myLayout:{},dreamLayout:{}};
    const recipe={name:'영화와 공기 관리',custom:true,templateId:'custom-1',anchorId:'my-room',
      actions:['tv-on','air-clean','air-cool'].map(operation=>({actionId:operation,operation,required:true})),
      bindings:{'tv-on':'host-tv','air-clean':'host-purifier','air-cool':'host-ac'}};
    const {id:source}=await post(host,'join',{name:'회원',username:'host',password:'012345',nickname:'공유자'});
    const hostProducts=[['tv','TV','55LX1QKNA'],['purifier','공기청정기','AS235DWSA'],['ac','에어컨','FQ16ET4HSN']];
    const hostDevices=hostProducts.map(([,category,modelCode])=>({category,modelCode,displayName:category}));
    const hostLayout={room:'A',theme:'pink',layouts:{A:hostProducts.map(([group,,code],i)=>({
      id:i+1,k:'catalog:'+group+':'+code,x:6+i*14,y:11,f:0,e:0,deviceId:'camera-unit:'+code
    }))}};
    recipe.actions.forEach((action,i)=>{recipe.bindings[action.actionId]=hostLayout.layouts.A[i].deviceId});
    await post(host,'save',{owner:source,key:'lg-miniroom.dot.my',value:JSON.stringify(hostLayout),before:null});
    await post(host,'save',{owner:source,key:'lg-miniroom.state',value:JSON.stringify({...state,cameraAppliances:hostDevices,
      savedRoutines:[recipe],equippedRoutines:{my:{templateId:recipe.templateId,anchorId:recipe.anchorId}}}),before:null});
    await post(host,'profile',{owner:source,nickname:'공유자',myPublic:true});
    const tv='catalog:tv:55LX1QKNA', purifier='catalog:purifier:AS235DWSA';
    const layout={room:'A',theme:'pink',layoutVersion:1,layouts:{A:[{k:tv,x:20,y:30,exhibit:true}]}};
    const home={...state,collection:[tv,purifier,tv,'catalog:tv:UNKNOWN'],
      cameraAppliances:[{id:'my-own-tv',modelCode:'55LX1QKNA',category:'TV',displayName:'거실 TV'}]};
    const {id:owner}=await post(guest,'join',{name:'회원',username:'guest',password:'012345',nickname:'방문자'});
    await post(guest,'save',{owner,key:'lg-miniroom.state',value:JSON.stringify(home),before:null});
    await post(guest,'save',{owner,key:'dotroom',value:JSON.stringify(layout),before:null});
    const room=await (await guest.request.get(origin+'room?id='+source+'&space=my')).json();
    await post(guest,'visit',{owner,source,space:'dream'});
    await post(guest,'friend',{owner,friend:source,action:'request'});
    await post(host,'friend',{owner:source,friend:owner,action:'accept'});
    await post(guest,'visit',{owner,source,space:'dream'});
    await post(guest,'note',{owner,source,space:'dream',message:'방 잘 봤어요.'});
    const imports=await Promise.all(Array.from({length:5},()=>post(guest,'import',{owner,source,share:room.recipes[0].share})));
    assert.equal(new Set(imports.map(r=>r.id)).size,1);
    const first=await wallet(guest);
    assert.equal(first.points,50);assert.equal(first.xp,22);   // 2 appliances × (20 coins, 10 EXP) + a friend routine (10 coins, 2 EXP)
    assert.deepEqual(first.coupons.map(c=>c.family).sort(),['공기청정기','에어컨'].sort());
    const exhibit=await post(guest,'claim',{owner});
    assert.deepEqual(exhibit.counts,{collection:2,friend:1});assert.equal(exhibit.points,50);assert.equal(exhibit.xp,22);
    const page=await guest.newPage();
    const errors=[];page.on('pageerror',err=>errors.push(err.message));
    await page.goto(base+'/members');await page.waitForFunction(t=>document.getElementById('balance')?.textContent===t,'레벨 3 · 경험치 22 · 50 포인트');
    // Saving the layout awards the tutorial, without visiting quests or claiming it.
    const personal={...layout,layouts:{A:[{k:tv,x:22,y:32}]}};
    await page.evaluate(async value=>{miniroomStorage.setItem('dotroom',JSON.stringify(value));await miniroomStorage.whenSynced()},personal);
    const placedWallet=await wallet(guest);assert.equal(placedWallet.xp,25);assert.equal(placedWallet.points,350);
    const repeated=await Promise.all(Array.from({length:5},()=>post(guest,'claim',{owner})));
    for(const w of repeated){assert.equal(w.firstPlacement,false);assert.equal(w.points,350);assert.equal(w.counts.tutorial,1);assert.equal(w.coupons.length,2)}
    await page.reload();await page.waitForFunction(t=>document.getElementById('balance')?.textContent===t,'레벨 3 · 경험치 25 · 350 포인트');
    await page.goto(base+'/members#coupons');await page.locator('[data-view=coupons]:visible').waitFor();
    assert.equal(await page.locator('#coupons li').count(),2);
    const coupon=(await wallet(guest)).coupons.find(c=>c.family==='공기청정기');
    assert.ok(coupon.product?.model);
    assert.equal(await page.locator('[data-view=coupons] h1').innerText(),'내 할인 쿠폰');
    const row=page.locator('#coupons li').filter({hasText:coupon.family});
    assert.equal(await row.locator('strong').innerText(),coupon.family+' · 할인 쿠폰');
    await row.locator('summary').tap();await row.getByText(coupon.product.model).waitFor();
    assert.equal(await row.getByRole('button').count(),0,'쿠폰에는 체험 적용 버튼이 없다');
    assert.doesNotMatch(await page.locator('[data-view=coupons]').innerText(),/체험/);
    await page.goto(base+'/members#quests');await page.getByRole('button',{name:'오늘의 보상 받기'}).tap();
    await page.locator('#questDone').filter({hasText:'4/4'}).waitFor();await page.locator('#dailyBonusPaid').waitFor();
    const dailyNow=(await wallet(guest)).daily;
    assert.equal(await page.locator('#dailyBonusValue').innerText(),dailyNow.bonus+' · +'+dailyNow.bonusXp+' EXP');
    assert.equal((await wallet(guest)).xp,65);   // quests 5+5+5+10 and the bonus 15 come with the coins
    assert.equal((await page.locator('#dailyBonusPaid').innerText()).trim(),'· 받음');
    assert.ok(await page.locator('#claimDaily').isHidden(),'받을 보상이 없으면 버튼 숨김');
    assert.equal((await wallet(guest)).points,530);

    await checkQuestPage(page,530);
    await page.reload();await checkQuestPage(page,530);
    await page.goto(base+'/miniroom/home');
    await checkHeader(page,'#coins',530);
    await page.locator('#roomTab').tap();await checkHeader(page,'#roomPoints',530);
    await page.locator('#sideInventory').tap();
    await page.locator('html[data-inventory-entry=ready] #routineBag[open]').waitFor();
    await checkHeader(page,'#roomPoints',530);
    await page.locator('#roomNotesLink').tap();await page.locator('[data-view=guestbook]:not([hidden])').waitFor();await checkHeader(page,'#coins',530);
    await page.locator('.side a[href="/members#search"]').tap();await page.locator('[data-view=search]:visible').waitFor();await checkHeader(page,'#coins',530);
    await page.locator('.side .settings-tab').tap();await page.locator('[data-view=profile]:visible').waitFor();await checkHeader(page,'#coins',530);
    await page.locator('.hud .quest').tap();await checkQuestPage(page,530);
    const quests=page.locator('[data-view=quests]');
    await quests.getByRole('link',{name:'내 레벨',exact:true}).tap();await page.locator('[data-view=balance]:visible').waitFor();
    await page.getByRole('link',{name:'오늘의 퀘스트'}).tap();
    await quests.getByRole('link',{name:'상점',exact:true}).tap();await page.locator('#decorShop[open]').waitFor();
    assert.equal((await post(guest,'daily-claim',{owner})).points,530);
    assert.equal((await wallet(host)).points,0);
    const newcomer=await context();
    const {id:fresh}=await post(newcomer,'join',{name:'첫 배치',username:'fresh',password:'012345',nickname:'첫 배치'});
    const freshPage=await newcomer.newPage();await freshPage.setViewportSize({width:360,height:780});
    await freshPage.goto(base+'/members#quests');await checkQuestPage(freshPage,0);
    assert.equal(await freshPage.locator('#dailyBonusPaid').isVisible(),false);
    await post(newcomer,'save',{owner:fresh,key:'lg-miniroom.state',value:JSON.stringify({...state,collection:[tv]}),before:null});
    await post(newcomer,'save',{owner:fresh,key:'dotroom',value:JSON.stringify(personal),before:null});
    const receipts=await Promise.all(Array.from({length:4},()=>post(newcomer,'claim',{owner:fresh})));
    assert.equal(receipts.filter(r=>r.firstPlacement).length,0);
    assert.ok(receipts.every(r=>r.points===320));
    assert.ok(receipts.every(r=>r.xp===13));
    const exp=(action,templateId='movie-night')=>post(newcomer,'routine-experience',{owner:fresh,action,templateId,space:'dream',product:tv});
    assert.equal((await exp('read')).xp,0);
    assert.equal((await exp('read','B03')).xp,0,'TV만 배치하면 영화 보기 도감은 아직 잠겨 있다');
    const movieLayout={...personal,layouts:{A:[...personal.layouts.A,{k:'catalog:switch:TMCS2W4W',x:12,y:12}]}};
    await post(newcomer,'save',{owner:fresh,key:'dotroom',before:JSON.stringify(personal),value:JSON.stringify(movieLayout)});
    const discovered=await (await newcomer.request.get(origin+'dream-discoveries')).json();
    assert.ok(discovered.ids.includes('movie-night'));
    await freshPage.goto(base+'/inventory?space=dream&book=1');
    await freshPage.getByRole('button',{name:'드림룸 도감 열기'}).tap();
    const dex=freshPage.locator('#dreamDex:modal');
    await dex.locator('[data-dex-id=B03]').tap();
    await dex.getByText('도감 첫 열람 +3 EXP').waitFor();
    assert.ok((await Promise.all(['B03','movie-night','B03','movie-night'].map(id=>exp('read',id)))).every(r=>r.xp===0));
    const credits=await Promise.all(Array.from({length:4},()=>exp('run')));
    assert.equal(credits.reduce((sum,r)=>sum+r.xp,0),2);
    const leveled=await wallet(newcomer);assert.equal(leveled.xp,18);assert.equal(leveled.level,2);assert.equal(leveled.points,320);
    const variant=discovered.dex.earned.find(id=>id.startsWith('B03-'));
    assert.ok(variant,'현재 시간대에 해당하는 세부 도감도 발견된다');
    const detail=dex.locator('[data-card="'+variant+'"]');
    await detail.locator('summary').tap();
    await detail.getByText('도감 첫 열람 +3 EXP').waitFor();
    assert.equal((await exp('read',variant)).xp,0);
    await freshPage.close();
    const clockDb=new (require('node:sqlite').DatabaseSync)(filename);
    try{
      clockDb.exec('PRAGMA busy_timeout=5000');
      const {routineExperience,dreamUsage}=await import('../rewards.mjs');
      const midnight=Date.parse('2030-01-01T15:00:00Z');
      const run={action:'run',templateId:'movie-night',space:'dream',product:tv};
      assert.equal(routineExperience(clockDb,fresh,{...run,product:'floor_lamp'},midnight-1).xp,0);
      for(const [offset,xp] of [[-2,2],[-1,0],[0,2],[1,0]])assert.equal(routineExperience(clockDb,fresh,run,midnight+offset).xp,xp);
      const beforeTime=(await wallet(newcomer)).xp;
      for(let i=0;i<2;i++)assert.equal(dreamUsage(clockDb,fresh,{session:'usage-clock-check',weight:1}).active,false);
      assert.equal((await wallet(newcomer)).xp,beforeTime);
    }finally{clockDb.close()}
    await newcomer.close();
    const {levelFor,setupCollectionBackfill,settleOldCollection}=await import('../rewards.mjs');
    assert.deepEqual([0,9.5,10,980,10000].map(levelFor),[1,1,2,99,99]);
    // An older account claimed its TV for points only, and never got credit for its monitor.
    const legacy=new (require('node:sqlite').DatabaseSync)(':memory:');
    try{
      legacy.exec(`CREATE TABLE members(id TEXT PRIMARY KEY); INSERT INTO members VALUES('old');
        CREATE TABLE saves(owner TEXT,key TEXT,value TEXT);
        CREATE TABLE rewards(owner TEXT,kind TEXT,event TEXT,points INTEGER,half_xp INTEGER,created INTEGER,PRIMARY KEY(owner,kind,event));
        INSERT INTO rewards VALUES('old','collection','TV/55LX1QKNA',1,0,1);`);
      for(const key of ['lg-miniroom.state','lg-miniroom.state.thinq'])
        legacy.prepare('INSERT INTO saves VALUES(?,?,?)').run('old',key,JSON.stringify({...state,collection:[tv,'catalog:monitor:27U411A']}));
      for(let i=0;i<2;i++){setupCollectionBackfill(legacy);settleOldCollection(legacy,'old')}
      const totals=legacy.prepare('SELECT sum(points) p,sum(half_xp) h,count(*) n FROM rewards').get();
      assert.deepEqual([totals.p,totals.h,totals.n],[2,2,2]);
    }finally{legacy.close()}
    assert.deepEqual(errors,[]);
    console.log('PASS Phase 5 concurrent import and claims, registered vs collected families, coupon history, exhibit exclusion, level cap, account isolation and wallet reload');
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
