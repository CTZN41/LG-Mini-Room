const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

withServer(async(base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await join(p,base,'hud-first-paint');
    const {user}=await (await p.request.get(base+'/api/members/me')).json();
    const db=new DatabaseSync(file);
    try{db.prepare('INSERT INTO rewards VALUES(?,?,?,?,?,?)').run(user.id,'tutorial','hud-test',432,27,Date.now())}
    finally{db.close()}
    const {level,points,xp}=await (await p.request.get(base+'/api/members/wallet')).json();
    assert.ok(level>1 && points>=432);
    // A broken/slow wallet or home API must not clear a header already drawn by the server.
    for(const path of ['wallet','home'])await p.route('**/api/members/'+path+'*',r=>r.fulfill({status:503,body:'{}'}));
    let bounds;
    const paths=['/miniroom/home','/editor?space=dream&app=thinq','/editor?space=my&app=thinq',
      '/inventory?space=my&app=thinq','/members#guestbook','/members#search','/members#profile','/members#balance'];
    for(const path of paths){
      const response=await p.goto(base+path,{waitUntil:'commit'});
      const doc=response?await response.text():null;
      if(doc){
        assert.equal(response.headers()['cache-control'],'no-store');
        assert.ok(doc.includes('>LV.'+level+'</a>') && doc.includes('>'+points+'</span>') && doc.includes('>'+xp%10+'/10</small>'));
      }
      const hud=p.locator('.hud,.room-wallet').first();
      await hud.waitFor();
      await p.evaluate(()=>document.fonts.ready);
      assert.equal(await hud.locator('small').evaluate(el=>getComputedStyle(el).fontSize),'12px');
      const snapshot=await hud.evaluate(el=>{
        const links=[...el.querySelectorAll('a')];
        const clock=el.previousElementSibling.querySelector('time');
        return {level:links[0].textContent,coins:links[1].textContent,clock:clock?.textContent,
          quest:links[2].getAttribute('href'),bounds:links.map(a=>{const r=a.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)})};
      });
      assert.equal(snapshot.level,'LV.'+level);assert.equal(snapshot.coins,String(points));
      assert.match(snapshot.clock,/^\d\d:\d\d$/);assert.equal(snapshot.quest,'/members#quests');
      if(bounds)assert.deepEqual(snapshot.bounds,bounds,path+' header moved');
      bounds=snapshot.bounds;
    }
    const other=await browser.newPage();
    await join(other,base,'hud-second-user');
    const secondWallet=await (await other.request.get(base+'/api/members/wallet')).json();
    assert.notEqual(secondWallet.points,points);
    const html=await (await other.request.get(base+'/miniroom/home')).text();
    assert.ok(html.includes('상점 열기 · 보유 '+secondWallet.points+'코인'));
    console.log('PASS first HTML and visible HUD across seven routes, with data APIs unavailable and a second account');
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
