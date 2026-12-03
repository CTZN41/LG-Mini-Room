const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const first=await context.newPage(), second=await context.newPage();
    await join(first,base,'save-notices');
    const key='lg-miniroom.discovered.notice-test', otherKey=key+'-other';
    const open=page=>page.goto(base+'/members#profile');
    const put=(page,key,value)=>page.evaluate(([k,v])=>{
      roomStorage.setItem(k,v);
      return roomStorage.whenSynced().then(()=>true,()=>false);
    },[key,value]);
    const read=(page,k)=>page.evaluate(k=>roomStorage.getItem(k),k);
    await Promise.all([open(first),open(second)]);
    const status=second.locator('#accountSaveStatus');
    assert.ok(await status.isHidden());
    let release,started;
    const gate=new Promise(r=>{release=r}), observed=new Promise(r=>{started=r});
    await first.route('**/api/members/save',async route=>{started();await gate;await route.continue()});
    const saving=put(first,key,'first');
    await observed;
    assert.ok(await first.locator('#accountSaveStatus').isHidden());
    release();assert.ok(await saving);
    assert.ok(await first.locator('#accountSaveStatus').isHidden());

    assert.equal(await put(second,key,'second'),false);
    assert.match(await status.innerText(),/최신 저장본 보기/);
    second.once('dialog',d=>d.dismiss());await status.tap();
    assert.equal(await read(second,key),'second');
    assert.equal(await put(second,otherKey,'keep'),false);
    second.once('dialog',d=>d.accept());
    await Promise.all([second.waitForEvent('load'),status.tap()]);
    await second.evaluate(()=>roomStorage.whenSynced());
    assert.ok(await status.isHidden());
    await first.reload();
    assert.equal(await read(first,key),'first');
    assert.equal(await read(first,otherKey),'keep');

    await second.route('**/api/members/save',r=>r.abort());
    assert.equal(await put(second,otherKey,'offline edit'),false);
    assert.match(await status.innerText(),/다시 시도/);
    await second.unroute('**/api/members/save');await status.tap();
    await status.waitFor({state:'hidden'});await first.reload();
    assert.equal(await read(first,otherKey),'offline edit');
    console.log('PASS: quiet pending/success, real two-tab conflict, cancel/restore, unrelated draft retained, offline retry');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
