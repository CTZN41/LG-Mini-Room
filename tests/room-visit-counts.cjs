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
        const counts=(today,total)=>page.locator('#visits').getByText('TODAY '+today+' · TOTAL '+total,{exact:true}).waitFor();
        const url=base+'/miniroom/home?visit='+a.id+'&space=dream&random=1';
        await checkCounts(a,0,0);
        await page.goto(url);await counts(1,1);
        // The room is shown in the home layout: the owner's name, avatar and no UID anywhere.
        assert.equal(await page.locator('.avatar').textContent(),'👩');
        assert.ok(await page.locator('#nickname').evaluate(e=>e.scrollWidth>e.clientWidth||e.parentElement.scrollWidth>e.parentElement.clientWidth||e.getBoundingClientRect().right<=innerWidth));
        assert.ok(!(await page.locator('body').innerText()).includes(a.id));
        await page.locator('.switch [data-space=my]').tap();await page.locator('body[data-space=my]').waitFor();await counts(1,1);
        await page.locator('#guest[href]').tap();await page.locator('#noteBack').waitFor();
        await page.reload();await page.locator('#noteBack').tap();await counts(1,1);
        await page.locator('.switch [data-space=dream]').tap();await page.locator('body[data-space=dream]').waitFor();await counts(1,1);
        // The visit is counted on the server first; the answer may arrive late, and the page must keep working meanwhile.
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
        const oldDelivered=page.waitForResponse(async r=>r.url().endsWith('/api/members/visit')&&(await r.json()).visits.total===1);
        releaseOld();await oldDelivered;
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        await page.unroute('**/api/members/visit');
        assert.equal((await b.c.request.get(prefix+roomPath(c,'my'))).status(),404);
        assert.equal((await visit(b,c,'my')).status(),404);
        // A private 마이룸 cannot be opened: the link lands on the 드림룸 and the 마이룸 button stays dimmed.
        await page.goto(base+'/miniroom/home?visit='+c.id+'&space=my');
        await page.locator('body[data-space=dream]').waitFor();
        assert.equal(await page.locator('.switch [data-space=my]').isDisabled(),true);
        await counts(1,1);
        await checkCounts(c,1,1);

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
          await page.locator('.next-room').tap();
          await page.waitForURL(u=>new URL(u).searchParams.get('visit')===c.id);
          await counts(1,1);
        }finally{release()}
        await settled;
        assert.equal(await page.locator('#nickname').textContent(),'다음집의 방');
        assert.equal(await page.locator('.avatar').textContent(),'👨');
        assert.equal(await page.locator('#visits').textContent(),'TODAY 1 · TOTAL 1');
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
