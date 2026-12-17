const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const capture=require('./support/capture-appliance.cjs');

async function verifyLegacySale(){
  const {setupRewards,setupDreamStock,trade,atomic,receiveDreamPhoto}=await import('../rewards.mjs');
  const shop=require('../public/shop-catalog.js');
  const key='catalog:monitor:27U411A',id='owner';
  const db=new DatabaseSync(':memory:');
  try{
    db.exec("CREATE TABLE members(id TEXT PRIMARY KEY); INSERT INTO members VALUES('owner'); CREATE TABLE saves(owner TEXT,key TEXT,value TEXT,PRIMARY KEY(owner,key));");
    setupRewards(db);
    const put=(k,v)=>db.prepare('INSERT OR REPLACE INTO saves VALUES(?,?,?)').run(id,k,JSON.stringify(v));
    const read=k=>JSON.parse(db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(id,k).value);
    const state='lg-miniroom.state',layout={layouts:{A:[{k:key}],B:[{k:key}],C:[{k:key}]}};
    const captured=Date.parse('2026-12-02T23:59:00+09:00');
    put(state,{collection:[key],revision:8,collectedAt:{[key]:captured},collectionSources:{[key]:'photo'}});
    put('dotroom',layout);
    atomic(db,()=>setupDreamStock(db));
    assert.equal(read(state).stock[key],3);
    assert.equal(receiveDreamPhoto(db,id,{key,code:'27U411A',preview:true},captured).today,true);
    const sell=(ticket=randomUUID())=>trade(db,id,{kind:'sell',item:key,ticket});
    // Retired B/C rooms no longer consume stock, even before the next layout save.
    assert.equal((await import('../public/dream-stock.mjs')).placedCounts(layout.layouts).get(key),1);
    layout.layouts={A:[{k:key},{k:key},{k:key}]};put('dotroom',layout);
    assert.throws(()=>sell(),e=>e.code==='stock-in-use');
    layout.layouts.A.pop();put('dotroom',layout);
    atomic(db,()=>setupDreamStock(db));assert.equal(read(state).stock[key],3);
    const ticket=randomUUID();sell(ticket);sell(ticket);
    assert.equal(read(state).stock[key],2);assert.deepEqual(read('dotroom'),layout);
    assert.equal(db.prepare("SELECT sum(points) AS points FROM rewards WHERE kind='sell'").get().points,shop.salePrice(key));
    layout.layouts.A=[];put('dotroom',layout);sell();
    assert.throws(()=>sell(),e=>e.code==='last-unit');
    assert.deepEqual(read(state).collection,[key]);
    const sameDay=receiveDreamPhoto(db,id,{key,code:'27U411A',ticket:randomUUID()},captured);
    assert.equal(sameDay.added,false);assert.equal(sameDay.count,1);
    console.log('PASS grandfather three placements, all-in-use refusal, last unit retained, receipt replay, no reacquisition same day');
  }finally{db.close()}
}

async function run(){
  await verifyLegacySale();
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dream-stock-clock-'));
  const clock=path.join(dir,'clock.txt'),loader=path.join(dir,'clock.cjs');
  const midnight=Date.parse('2026-12-03T00:00:00+09:00');
  const modelCode='27U411A',key='catalog:monitor:'+modelCode;
  const item={id:key,modelCode,category:'모니터',displayName:'LG 모니터'};
  fs.writeFileSync(clock,String(midnight-1000));
  fs.writeFileSync(loader,`Date.now=()=>Number(require('node:fs').readFileSync(${JSON.stringify(clock)},'utf8'));`);
  try{await withServer(async(base,file)=>{
    const browser=await chromium.launch({channel:'chrome'});
    const db=new DatabaseSync(file);
    try{
      const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
      page.setDefaultTimeout(10000);
      await join(page,base,'daily-stock');
      const {user}=await (await page.request.get(base+'/api/members/me')).json();
      const saved=k=>JSON.parse(db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(user.id,k)?.value||'null');
      const balance=()=>db.prepare("SELECT sum(points) points,sum(half_xp) xp FROM rewards WHERE owner=? AND kind='collection'").get(user.id);
      const post=(route,body)=>page.request.post(base+'/api/members/'+route,{headers:{'X-Miniroom':'1'},data:{owner:user.id,...body}});
      const photo=(ticket,code=modelCode,k=key)=>post('dream-photo',{ticket,code,key:k});
      const go=async()=>{
        await page.goto(base+'/editor?space=dream&app=thinq');
        await page.locator('body.personal-browse').waitFor();
        assert.equal(await page.locator('#rooms [data-room]:visible').count(),0);
      };
      const row=page.locator('#bagItems [data-item="'+key+'"]');
      const open=()=>page.locator('#roomListItems').getByRole('button',{name:'모니터',exact:true}).tap();
      const tap=id=>page.locator('#'+id).tap();
      const sync=()=>page.evaluate(()=>roomStorage.whenSynced());
      const put=async()=>{
        await go();await open();
        await row.locator('.bag-unit').tap();
        await tap('bagPlaceConfirm');
        await tap('overviewEdit');await tap('overview');await sync();
      };
      const counts=()=>['A','B','C'].map(r=>(saved('dotroom')?.layouts[r]||[]).filter(o=>o.k===key).length);
      await page.goto(base+'/miniroom/home?space=dream');
      await capture(page,item,'#shoot');await page.locator('#keepScanned').waitFor();
      const request=page.waitForRequest(r=>r.url().endsWith('/dream-photo')&&r.postDataJSON()?.ticket);
      await tap('keepScanned');const original=(await request).postDataJSON().ticket;
      await page.locator('#scanStored:modal').waitFor();
      assert.equal(saved('lg-miniroom.state').stock[key],1);
      await go();await capture(page,item);await page.getByText('보유 중',{exact:true}).waitFor();
      assert.ok(await page.locator('#keepScanned').isHidden());
      assert.equal(saved('lg-miniroom.state').stock[key],1);
      const duplicate=randomUUID();assert.equal((await (await photo(duplicate)).json()).added,false);
      fs.writeFileSync(clock,String(midnight));
      for(const ticket of [original,duplicate])assert.equal((await (await photo(ticket)).json()).added,false);
      await go();await tap('scanDream');await page.locator('.camera-entry .search').tap();
      await page.locator('#correctionQuery').fill(modelCode);await tap('correctionSubmit');
      await page.locator('#correctionMatches button').tap();await page.getByText('추가 수집',{exact:true}).waitFor();
      await tap('keepScanned');await page.locator('#scanStored:modal').waitFor();
      assert.equal(saved('lg-miniroom.state').stock[key],2);
      assert.equal(saved('lg-miniroom.state').collectionSources[key],'catalog');
      assert.equal((await (await photo(randomUUID())).json()).added,false);
      assert.deepEqual({...balance()},{points:20,xp:20});
      const fridge='M876GBC472',responses=await Promise.all([photo(randomUUID(),fridge,'catalog:fridge:'+fridge),photo(randomUUID(),fridge,'catalog:fridge:'+fridge)]);
      const results=await Promise.all(responses.map(r=>r.json()));assert.equal(results.filter(r=>r.added).length,1);
      assert.deepEqual({...balance()},{points:40,xp:40});
      await put();await put();assert.deepEqual(counts(),[2,0,0]);
      await go();await open();
      assert.equal(await row.locator('.bag-quantity').innerText(),'×2');assert.doesNotMatch(await row.innerText(),/보유|놓을 수 있는 수량/);
      assert.ok(await row.locator('.bag-unit').isDisabled());assert.ok(await page.locator('#bagPlaceConfirm').isHidden());
      const layouts=saved('dotroom'),before=JSON.stringify(layouts);layouts.layouts.A.push({...layouts.layouts.A.find(o=>o.k===key),id:'overflow'});
      assert.equal((await post('save',{key:'dotroom',before,value:JSON.stringify(layouts)})).status(),409);
      await go();await tap('overview');await tap('overviewEdit');
      const point=await page.evaluate(key=>{
        const canvas=document.querySelector('#scene'),rect=canvas.getBoundingClientRect();
        const state=JSON.parse(roomStorage.getItem('dotroom')),items=state.layouts.A;
        const item=items.filter(o=>o.k===key).at(-1),box=DotScene.place('A',state.theme,item);
        for(let y=box.y;y<box.y+box.s.h;y++)for(let x=box.x;x<box.x+box.s.w;x++){
          const px=rect.x+(x+.5)*rect.width/canvas.width,py=rect.y+(y+.5)*rect.height/canvas.height;
          if(document.elementFromPoint(px,py)?.id==='view'&&DotScene.hits('A',state.theme,[item],x,y).length)return {px,py};
        }
        throw Error('배치한 모니터가 보이지 않아요.');
      },key);
      await page.touchscreen.tap(point.px,point.py);await tap('remove');await tap('overviewEdit');await tap('overview');await sync();
      assert.deepEqual(counts(),[1,0,0]);
      await put();await page.reload();await open();assert.deepEqual(counts(),[2,0,0]);assert.equal(saved('lg-miniroom.state').stock[key],2);
      assert.equal(saved('lg-miniroom.state').collectionSources[key],'catalog');
      assert.equal((await (await photo(randomUUID())).json()).added,false);
      console.log('PASS home/dream camera, KST midnight, duplicate tickets, concurrent scans, first-only rewards, A-room capacity, store and reload');
    }finally{db.close();await browser.close()}
  },{nodeArgs:['--require',loader]})}finally{fs.rmSync(dir,{recursive:true,force:true})}
}
run().catch(e=>{console.error(e);process.exitCode=1});
