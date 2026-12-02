const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

async function verify(width,height){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'room-visits-'));
  const clock=path.join(dir,'time'),loader=path.join(dir,'clock.cjs');
  const midnight=Date.parse('2026-12-03T00:00:00+09:00');
  fs.writeFileSync(clock,String(midnight-1000));
  fs.writeFileSync(loader,`Date.now=()=>Number(require('node:fs').readFileSync(${JSON.stringify(clock)},'utf8'));`);
  try{
    await withServer(async base=>{
      const browser=await chromium.launch({channel:'chrome'});
      try{
        const prefix=base+'/api/members/';
        const post=(c,route,data)=>c.request.post(prefix+route,{headers:{'X-Miniroom':'1'},data});
        const name='긴닉네임'.repeat(7);
        async function join(username,nickname,avatar,myPublic=false){
          const c=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
          const res=await post(c,'join',{username,nickname,name:'테스트',avatar,myPublic,password:'012345'});
          assert.equal(res.status(),201);
          return {c,id:(await res.json()).id};
        }
        const a=await join('visits-a',name,'woman',true),b=await join('visits-b','손님','cat'),c=await join('visits-c','다음집','man');
        for(const template of ['movie-night','room-comfort','cleaning-time']){
          assert.ok((await post(a.c,'save',{owner:a.id,key:'lg-miniroom.discovered.'+template,before:null,value:'collection'})).ok());
        }
        const roomPath=(owner,space='dream')=>'room?id='+owner.id+'&space='+space;
        async function checkCounts(owner,today,total){
          const room=await (await b.c.request.get(prefix+roomPath(owner))).json();
          assert.deepEqual(room.visits,{today,total});
        }
        const page=await b.c.newPage();
        const errors=[];page.on('pageerror',error=>errors.push(error.message));
        const counts=(today,total)=>page.locator('#visitCounts').getByText('TODAY '+today+' · TOTAL '+total,{exact:true}).waitFor();
        const url=base+'/members?visit='+a.id+'&space=dream&random=1';
        await checkCounts(a,0,0);
        await page.goto(url);await counts(1,1);
        assert.equal(await page.locator('#visitUid').textContent(),'#'+a.id);
        assert.equal(await page.locator('#visitAvatar').textContent(),'👩');
        assert.ok(await page.locator('#visitTitle').evaluate(e=>e.scrollWidth>e.clientWidth));
        assert.ok(await page.locator('#visitorStatus').isHidden());
        await page.getByRole('button',{name:'루틴 도감 3개'}).tap();
        await page.locator('#friendBook:modal').waitFor();
        assert.equal(await page.locator('#recipeGrid button').count(),3);
        await page.locator('#friendBook [data-close]').tap();
        await page.locator('#roomTabs').getByText('마이룸',{exact:true}).tap();await counts(1,1);
        await page.getByRole('button',{name:'설정한 루틴 0개'}).tap();
        await page.getByText('아직 설정한 루틴이 없어요.',{exact:true}).waitFor();
        await page.locator('#friendBook [data-close]').tap();
        await page.locator('#visitNotes').tap();await page.locator('#noteBack').waitFor();
        await page.reload();await page.locator('#noteBack').tap();await counts(1,1);
        await page.locator('#roomTabs').getByText('드림룸',{exact:true}).tap();await counts(1,1);
        // Re-enter the same owner's room within the same document while its older POST is in flight.
        // Unlike a full navigation, the old callback can still run here.
        let releaseOld,receivedOld;
        const oldGate=new Promise(resolve=>releaseOld=resolve),oldReady=new Promise(resolve=>receivedOld=resolve);
        await page.route('**/api/members/visit',async route=>{
          const response=await route.fetch();
          receivedOld();await oldGate;await route.fulfill({response});
        },{times:1});
        await page.goto(url);await oldReady;
        const visit=(visitor,owner,space='dream')=>post(visitor.c,'visit',{owner:visitor.id,source:owner.id,space});
        assert.deepEqual((await (await visit(c,a)).json()).visits,{today:2,total:2});
        assert.deepEqual((await (await visit(a,a)).json()).visits,{today:2,total:2});
        await checkCounts(a,2,2);
        await page.evaluate(()=>{location.hash='visit'});
        await counts(2,2);
        const oldDelivered=page.waitForResponse(async r=>r.url().endsWith('/api/members/visit')&&(await r.json()).visits.total===1);
        releaseOld();await oldDelivered;
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        await counts(2,2);
        assert.equal((await b.c.request.get(prefix+roomPath(c,'my'))).status(),404);
        assert.equal((await visit(b,c,'my')).status(),404);
        await page.goto(base+'/members?visit='+c.id+'&space=my');
        await page.locator('#status').getByText(/방을 열 수 없어요/).waitFor();
        assert.ok(await page.locator('#visit').isHidden());
        await checkCounts(c,0,0);

        // Hold the POST for A after the server has counted it. The wave arrow must still open C.
        let release,arrived,finished;
        const gate=new Promise(r=>release=r),pending=new Promise(r=>arrived=r),settled=new Promise(r=>finished=r);
        await page.route('**/api/members/visit',async route=>{
          if(route.request().postDataJSON().source!==a.id)return route.continue();
          const response=await route.fetch();
          arrived();await gate;
          try{await route.fulfill({response})}catch(e){if(!/closed|cancel|Invalid Interception/i.test(e.message))throw e}
          finally{finished()}
        });
        await page.goto(url);await pending;
        try{
          await page.locator('#nextRandomRoom').tap();
          await page.locator('#visitUid').getByText('#'+c.id,{exact:true}).waitFor();
          await counts(1,1);
        }finally{release()}
        await settled;
        assert.equal(await page.locator('#visitTitle').textContent(),'다음집의 드림룸');
        assert.equal(await page.locator('#visitAvatar').textContent(),'👨');
        assert.equal(await page.locator('#visitCounts').textContent(),'TODAY 1 · TOTAL 1');
        fs.writeFileSync(clock,String(midnight));
        await checkCounts(a,0,2);
        assert.deepEqual((await (await visit(b,a)).json()).visits,{today:1,total:3});
        await checkCounts(a,1,3);
        assert.deepEqual(errors,[]);
        console.log('PASS '+width+'×'+height+' · 첫 방문, 왕복, 자기 방문, 비공개 차단, 지연된 파도타기 응답, 한국 자정 재방문');
      }finally{await browser.close()}
    },{nodeArgs:['--require',loader]});
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
}
(async()=>{for(const [w,h] of [[320,568],[390,844]])await verify(w,h)})().catch(e=>{console.error(e);process.exitCode=1});
