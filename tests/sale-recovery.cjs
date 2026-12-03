const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');

const tv = 'catalog:tv:55LX1QKNA', fridge = 'catalog:fridge:B315DS11';
const legacyWasher = 'washer_fg19wnr', washer = 'catalog:washer:FG19WNR';
const tradePath = '**/api/members/trade';
const stateKey = 'lg-miniroom.state';
function placement(k, id) { return { id, k, x: 12 + 18 * id, y: 18, f: 0, turn: 0, e: 0 }; }

withServer(async (base, filename) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout=5000');
  const errors = [];
  const query = (sql, ...args) => db.prepare(sql).all(...args);
  function snapshot(owner) {
    return {
      saves: Object.fromEntries(query('SELECT key,value FROM saves WHERE owner=? ORDER BY key', owner)
        .map(r => [r.key, JSON.parse(r.value)])),
      ledger: query('SELECT kind,event,points FROM rewards WHERE owner=? ORDER BY rowid', owner),
      receipts: query('SELECT ticket,item,points FROM shop_receipts WHERE owner=? ORDER BY rowid', owner)
    };
  }
  async function create(name, width, height) {
    const ctx = await browser.newContext({ viewport: {width,height}, isMobile:true, hasTouch:true });
    const post = (path, data) => ctx.request.post(base+'/api/members/'+path, { headers:{'X-Miniroom':'1'}, data });
    const joined = await post('join', {name, username:name, password:'123456', nickname:name});
    assert.equal(joined.status(),201);
    const {id:owner} = await joined.json();
    const registered = {id:'own-tv', modelCode:'55LX1QKNA', category:'TV', displayName:'거실 TV'};
    const state = { schemaVersion:1, revision:4, collection:[tv,fridge,washer,legacyWasher],
      collectedAt:{[tv]:1,[fridge]:2}, collectionSources:{[tv]:'photo',[fridge]:'photo'},
      photoSelections:{[tv]:'tv-photo',[fridge]:'fridge-photo'}, dreamLayout:{screen:tv, kitchen:fridge},
      myLayout:{screen:'own-tv'}, cameraAppliances:[registered],
      savedRoutines:[{templateId:'movie-night',anchorId:'sofa',bindings:{'tv-on':'own-tv'},exclusions:{}}] };
    const layouts={ A:[placement(tv,1),placement(fridge,2)], B:[placement(tv,3),placement(legacyWasher,4)],
      C:[placement(tv,5),placement(washer,6)] };
    const room={room:'A',theme:'pink',woodRooms:['A','B','C'],layoutVersion:1,layouts};
    for(const [key,value] of Object.entries({[stateKey]:state,dotroom:room,'lg-miniroom.dot.my':room,'lg-miniroom.dot.my.thinq':room})){
      const res=await post('save',{owner,key,value:JSON.stringify(value),before:null});assert.ok(res.ok(),await res.text());
    }
    return {ctx,owner,post,sell:(item,ticket=randomUUID())=>post('trade',{owner,item,ticket,kind:'sell'})};
  }
  async function shop(account,expectedBalance=0){
    const page=await account.ctx.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(20000);
    await page.goto(base+'/editor?space=dream&app=thinq&homeAction=shop&shopTab=sale');
    await page.locator('#roomPointsValue').filter({hasText:new RegExp('^'+expectedBalance+'$')}).waitFor();
    return page;
  }
  const row=(page,k)=>page.locator('#shopGallery li[data-sku="'+k+'"] button');
  async function offer(page,k) {
    await row(page,k).tap();
    await page.getByRole('button',{name:'판매 확정',exact:true}).waitFor();
  }
  function verifySale(before,after,keys,price){
    const expected=structuredClone(before.saves);
    const state=expected[stateKey];state.revision++;
    state.collection=state.collection.filter(k=>!keys.includes(k));
    for(const [slot,k] of Object.entries(state.dreamLayout))if(keys.includes(k))delete state.dreamLayout[slot];
    for(const field of ['collectedAt','collectionSources','photoSelections'])
      for(const k of keys)delete state[field][k];
    for(const [room,placements] of Object.entries(expected.dotroom.layouts))
      expected.dotroom.layouts[room]=placements.filter(o=>!keys.includes(o.k));
    assert.deepEqual(after.saves,expected,'all unrelated saves, rooms, devices and routine bindings survive');
    assert.deepEqual(after.ledger.slice(0,-1),before.ledger);
    assert.deepEqual(after.receipts.slice(0,-1),before.receipts);
    const receipt=after.receipts.at(-1);assert.ok(keys.includes(receipt.item));assert.equal(receipt.points,price);
    assert.deepEqual({...after.ledger.at(-1)},{kind:'sell',event:receipt.ticket,points:price});
  }
  try {
    const spectator=await create('saleneighbor',390,844);
    const untouched=snapshot(spectator.owner);
    const mobile=await create('salephone',320,568);
    const page=await shop(mobile);
    await offer(page,tv);await page.evaluate(()=>miniroomStorage.whenSynced());
    const start=snapshot(mobile.owner);
    await page.locator('#shopCancel').tap();assert.deepEqual(snapshot(mobile.owner),start);
    await offer(page,tv);
    await page.route(tradePath,route=>route.abort('internetdisconnected'),{times:1});
    await page.locator('#shopSubmit').tap();
    await page.getByRole('button',{name:'거래 다시 확인'}).waitFor();
    assert.deepEqual(snapshot(mobile.owner),start,'disconnect before request reaches server');
    const retryKey=await page.evaluate(owner=>JSON.parse(sessionStorage.getItem('miniroom.trade.'+owner)).ticket,mobile.owner);
    await page.reload();
    // Reopen the shop from the room, as after returning from another screen.
    await page.locator('#more').tap();await page.locator('#editMode').tap();await page.locator('#placementShop').tap();
    await page.getByRole('button',{name:'거래 다시 확인'}).waitFor();
    let handled;const captured=new Promise(resolve=>{handled=resolve});
    await page.route(tradePath,async route=>{
      const request=route.request().postDataJSON();
      const result=await route.fetch();await route.abort('failed');handled({request,status:result.status()});
    },{times:1});
    await page.locator('#shopSubmit').tap();
    await page.getByRole('button',{name:'거래 다시 확인'}).waitFor();
    const observed=await captured;assert.equal(observed.request.ticket,retryKey);
    assert.equal(observed.status,200);const committed=snapshot(mobile.owner);verifySale(start,committed,[tv],30);
    await page.reload();
    await page.locator('#more').tap();await page.locator('#editMode').tap();await page.locator('#placementShop').tap();
    await page.getByRole('button',{name:'거래 다시 확인'}).tap();
    await page.locator('#roomPointsValue').filter({hasText:/^30$/}).waitFor();
    await page.locator('[data-shop=sale]').tap();assert.equal(await row(page,tv).count(),0);
    assert.deepEqual(snapshot(mobile.owner),committed);
    // A legitimate later collection is a separate item lifetime. A delayed receipt from the first sale must leave it intact.
    const original=committed.saves[stateKey];
    const recollected={...original,collection:[...original.collection,tv],revision:original.revision+1};
    assert.ok((await mobile.post('save',{owner:mobile.owner,key:stateKey,value:JSON.stringify(recollected),before:JSON.stringify(original)})).ok());
    const resaved=snapshot(mobile.owner);
    assert.ok((await mobile.sell(tv,retryKey)).ok());assert.deepEqual(snapshot(mobile.owner),resaved);
    assert.equal((await mobile.sell(fridge,retryKey)).status(),409);assert.deepEqual(snapshot(mobile.owner),resaved);
    assert.ok((await mobile.sell(tv)).ok());verifySale(resaved,snapshot(mobile.owner),[tv],30);
    console.log('PASS 320x568 cancel, lost request, lost response, reloads, recollection, ticket conflict, unplaced TV');
    await mobile.ctx.close();

    const multi=await create('saletabs',390,844);
    const first=await shop(multi),second=await shop(multi);
    await Promise.all([offer(first,tv),offer(second,tv)]);
    await Promise.all([first,second].map(p=>p.evaluate(()=>miniroomStorage.whenSynced())));
    const before=snapshot(multi.owner);
    let arrivals=0,release;
    const ready=new Promise(resolve=>{release=resolve});
    for(const p of [first,second])await p.route(tradePath,async route=>{
      if(++arrivals===2)release();await ready;await route.continue();
    },{times:1});
    const results=await Promise.all([first,second].map(async p=>{
      const [response]=await Promise.all([p.waitForResponse(r=>r.url().endsWith('/trade')),p.locator('#shopSubmit').tap()]);
      return {p,status:response.status()};
    }));
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    const after=snapshot(multi.owner);verifySale(before,after,[tv],30);
    const loser=results.find(r=>r.status===409).p;
    const stale=await multi.post('save',{owner:multi.owner,key:'dotroom',before:JSON.stringify(before.saves.dotroom),
      value:JSON.stringify({...before.saves.dotroom,theme:'lime'})});
    assert.equal(stale.status(),409);assert.deepEqual(snapshot(multi.owner),after);
    await loser.locator('#roomPointsValue').filter({hasText:/^30$/}).waitFor();
    assert.equal(await row(loser,tv).count(),0,'the losing tab should stop offering the sold TV');
    console.log('PASS 390x844 two simultaneous tabs, stale saves, losing tab refreshed');
    await multi.ctx.close();
    const returning=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const login=await returning.request.post(base+'/api/members/login',{headers:{'X-Miniroom':'1'},
      data:{username:'saletabs',password:'123456'}});
    assert.ok(login.ok(),await login.text());
    const reopened=await shop({ctx:returning},30);
    assert.equal(await row(reopened,tv).count(),0);await row(reopened,fridge).waitFor();
    assert.deepEqual(snapshot(multi.owner),after,'new browser session reads the same stored inventory');
    await returning.close();

    const api=await create('saleatomic',360,780);
    const initial=snapshot(api.owner),ticket=randomUUID();
    // Fail the last write in a disposable DB after the inventory and ledger statements have run.
    db.exec("CREATE TRIGGER test_receipt_failure BEFORE INSERT ON shop_receipts BEGIN SELECT RAISE(ABORT,'test rollback'); END");
    try{assert.equal((await api.sell(fridge,ticket)).status(),500);assert.deepEqual(snapshot(api.owner),initial)}
    finally{db.exec('DROP TRIGGER test_receipt_failure')}
    db.exec('BEGIN IMMEDIATE');
    const unlock=setTimeout(()=>db.exec('ROLLBACK'),250);
    try {
      const response=await api.sell(fridge,ticket);
      assert.equal(response.status(),200,'temporary SQLite writer contention should clear');
    } finally {
      clearTimeout(unlock);
      if(db.isTransaction)db.exec('ROLLBACK');
    }
    const receipts=await Promise.all(Array.from({length:8},()=>api.sell(fridge,ticket)));
    assert.ok(receipts.every(r=>r.ok()));
    verifySale(initial,snapshot(api.owner),[fridge],40);
    const beforeWasher=snapshot(api.owner);
    const distinct=await Promise.all([api.sell(legacyWasher),api.sell(washer)]);
    assert.deepEqual(distinct.map(r=>r.status()).sort(),[200,409]);
    verifySale(beforeWasher,snapshot(api.owner),[washer,legacyWasher],30);
    assert.deepEqual(snapshot(spectator.owner),untouched);
    // Different products sold nearly simultaneously must both commit, with one receipt per product.
    const independent=await Promise.all([spectator.sell(tv),spectator.sell(fridge)]);
    assert.ok(independent.every(r=>r.ok()));
    const combined=snapshot(spectator.owner);
    assert.deepEqual(combined.receipts.map(r=>[r.item,r.points]).sort(),[[tv,30],[fridge,40]].sort());
    assert.equal(combined.ledger.reduce((sum,r)=>sum+r.points,0),70);
    assert.deepEqual(combined.saves[stateKey].collection,[washer,legacyWasher]);
    assert.deepEqual(combined.saves[stateKey].savedRoutines,untouched.saves[stateKey].savedRoutines);
    assert.deepEqual(combined.saves['lg-miniroom.dot.my'],untouched.saves['lg-miniroom.dot.my']);
    for(const room of ['A','B','C'])assert.deepEqual(combined.saves.dotroom.layouts[room],
      untouched.saves.dotroom.layouts[room].filter(o=>o.k!==tv&&o.k!==fridge));
    assert.deepEqual(errors,[]);
    console.log('PASS rollback and retry, eight requests, refrigerator pricing, washer aliases, other account intact');
  } finally {db.close();await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
