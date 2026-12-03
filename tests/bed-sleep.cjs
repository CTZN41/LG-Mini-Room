// Dream room bed: tap to sleep and tap again to get up, and bedding from the shop
// (preview on my bed → buy and apply once → edit mode → 침구 → reload).
// BED_SHOTS=<folder> also saves the screens for a design review.
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const shots=process.env.BED_SHOTS;

withServer(async(base,filename)=>{
  const browser=await chromium.launch({channel:'chrome'}),db=new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout=5000');
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
    const shot=async name=>{if(shots)await page.screenshot({path:shots+'/'+name+'.png'})};
    await join(page,base,'sleeper');
    const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id,H={'X-Miniroom':'1'};
    const save=(key,value)=>page.request.post(base+'/api/members/save',{headers:H,data:{owner,key,before:null,value:JSON.stringify(value)}});
    await save('lg-miniroom.state',{schemaVersion:1,revision:1,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[]});
    await save('dotroom',{layoutVersion:1,room:'A',theme:'pink',layouts:{A:[{id:1,k:'bed',x:60,y:10,f:0,turn:0,e:0},{id:2,k:'sofa',x:20,y:30,f:0,e:0}]}});
    db.prepare("INSERT INTO rewards VALUES(?,'tutorial','fixture',300,0,?)").run(owner,Date.now());
    const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
    const start=await wallet();

    await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      const paint=DotScene.paint;DotScene.paint=function(...a){window.paintedItems=a[3];if(a[5])window.fx=a[5];return paint.apply(this,a)};
    }));
    const bed=()=>page.evaluate(()=>{const b=window.paintedItems.find(o=>o.k==='bed');return {bedding:b.bedding??null,turn:b.turn??0,f:b.f}});
    const open=async()=>{await page.goto(base+'/editor?space=dream');await page.locator('body.personal-browse').waitFor();await page.waitForFunction(()=>window.paintedItems)};
    async function tapBed(){
      const spot=await page.evaluate(()=>{
        const o=window.paintedItems.find(o=>o.k==='bed'),c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width,b=DotScene.place('A','pink',o);
        return {x:r.x+(b.x+b.s.w*.45)*k,y:r.y+(b.y+b.s.h*.62)*k};
      });
      await page.touchscreen.tap(spot.x,spot.y);
    }
    await open();

    // Every heading puts the face on the yellow pillow in front of the headboard.
    const pillows=await page.evaluate(()=>[0,1,2,3].map(turn=>{
      const o={id:9,k:'bed',x:60,y:10,turn,f:turn%2,e:0},p=DotScene.bedPoint('A','pink',o),loc=DotScene.place('A','pink',o);
      const x=Math.round(p.x-loc.x),y=Math.round(p.y-loc.y)+1,s=loc.s,col=o.f?s.w-1-x:x,i=(y*s.w+col)*4;
      return [s.pixels[i],s.pixels[i+1],s.pixels[i+2]];
    }));
    for(const [r,g,b] of pillows)assert.ok(r>220&&g>190&&b<150,'베개 위 노란 점 '+[r,g,b]);

    // 1. 한밤의 별: preview on my bed, cancel restores the plain blanket.
    await page.locator('#roomPoints').tap();
    await page.locator('#decorShop [data-shop=bedding]').tap();
    const star=page.locator('#shopGallery li[data-sku=bedding_star] button');
    assert.equal(await star.innerText(),'내 침대에 미리보기');
    await shot('bed_1_shop');
    await star.tap();
    await page.locator('#beddingPreview').waitFor();
    assert.equal((await bed()).bedding,'bedding_star');
    assert.match(await page.locator('#beddingPreviewText').innerText(),/한밤의 별 미리보기 · 120P/);
    await shot('bed_2_preview');
    await page.locator('#beddingCancel').tap();
    assert.equal((await bed()).bedding,null);
    assert.ok(await page.locator('#decorShop').evaluate(d=>d.open));

    // 2. Buy and apply: two quick taps are charged once.
    await star.tap();await page.locator('#beddingPreview').waitFor();
    await page.locator('#beddingBuy').evaluate(b=>{b.click();b.click()});
    await page.locator('#beddingPreview').waitFor({state:'hidden'});
    assert.equal(await wallet(),start-120);
    assert.equal(db.prepare("SELECT count(*) n FROM shop_receipts WHERE owner=? AND item='bedding_star'").get(owner).n,1);
    assert.deepEqual(db.prepare('SELECT sku FROM decor_owned WHERE owner=?').all(owner).map(r=>r.sku),['bedding_star']);
    await page.waitForFunction(()=>roomStorage.whenSynced().then(()=>true));
    await page.waitForFunction(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A.find(o=>o.k==='bed').bedding==='bedding_star');

    // 3. Tap the bed to sleep, tap it again to get up beside it.
    await tapBed();
    await page.waitForFunction(()=>window.fx?.sleepBed===1);
    await page.waitForTimeout(400);await shot('bed_3_sleep');
    await tapBed();
    await page.waitForFunction(()=>window.fx&&window.fx.sleepBed==null);
    const cat=await page.evaluate(()=>window.fx.cat);
    const beside=await page.evaluate(({x,y})=>{
      const o=window.paintedItems.find(o=>o.k==='bed'),b=DotScene.place('A','pink',o);
      return x>b.x-30&&x<b.x+b.s.w+30&&y>b.y&&y<b.y+b.s.h+30;
    },cat);
    assert.ok(beside,'침대 옆에서 일어남');
    await shot('bed_4_wake');

    // 4. Reload: the bought bedding stays on the bed.
    await open();
    assert.equal((await bed()).bedding,'bedding_star');

    // 5. Edit mode → bed → 침구: plain blanket and back for free; then turn the bed and sleep.
    await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
    await page.waitForTimeout(400);
    await tapBed();
    await page.locator('#bedding').waitFor();
    await page.locator('#bedding').tap();
    await page.locator('#beddingPicker[open]').waitFor();await shot('bed_6_picker');
    await page.locator('#beddingChoices [data-bedding=""]').tap();
    assert.equal((await bed()).bedding,null);
    await page.locator('#bedding').tap();
    await page.locator('#beddingChoices [data-bedding=bedding_star]').tap();
    assert.equal((await bed()).bedding,'bedding_star');
    await page.locator('#flip').tap();await page.locator('#flip').tap();
    assert.equal((await bed()).turn,2);
    await page.locator('#overviewEdit').tap();
    // 배치 완료 also closes the overview.
    await page.locator('#overview[aria-pressed=false]').waitFor();
    await page.waitForTimeout(400);
    await tapBed();
    await page.waitForFunction(()=>window.fx?.sleepBed===1);
    await page.waitForTimeout(400);await shot('bed_5_turned_sleep');
    await open();
    assert.deepEqual(await bed(),{bedding:'bedding_star',turn:2,f:0});

    // 6. Not enough coins: the price gap is shown and buying is off.
    db.prepare("INSERT INTO rewards VALUES(?,'tutorial','spend-fixture',?,0,?)").run(owner,10-(await wallet()),Date.now());
    await open();
    await page.locator('#roomPoints').tap();await page.locator('#decorShop [data-shop=bedding]').tap();
    await page.waitForFunction(()=>document.querySelector('#shopBalance').textContent.includes('10P'));
    await page.locator('#shopGallery li[data-sku=bedding_plum] button').tap();
    assert.equal(await page.locator('#beddingBuy').innerText(),'110P 부족');
    await shot('bed_7_short');
    assert.ok(await page.locator('#beddingBuy').isDisabled());
    await page.locator('#beddingCancel').tap();
    assert.equal((await bed()).bedding,'bedding_star');

    // Friends see the bought bedding; a bedding that was never bought falls back to the plain blanket.
    const preview=async()=>(await (await page.request.get(base+'/api/members/room?id='+owner+'&space=dream')).json()).items.find(o=>o.k==='bed');
    assert.equal((await preview()).bedding,'bedding_star');
    db.prepare("DELETE FROM decor_owned WHERE owner=?").run(owner);
    assert.equal((await preview()).bedding,undefined);

    assert.deepEqual(errors,[]);
    console.log('PASS bed sleep on tap, bedding preview/buy once/apply, edit-mode bedding, turned bed, reload, coin shortfall');
  }finally{await browser.close();db.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
