const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');

withServer(async (base, file) => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for (const [width,height] of [[320,568],[390,844]]) {
      const context = await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
      const post = (path,data) => context.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data});
      const joined = await post('join',{name:'검수',nickname:'검수',username:'notebook'+width,password:'012345'});
      assert.equal(joined.status(),201);
      const {id} = await joined.json();
      const db = new DatabaseSync(file);
      try {
        for (const [i,nickname] of ['지수','도준','주원','하늘','노을'].entries()) {
          const peer = String(width*100+i).padStart(8,'0');
          db.prepare('INSERT INTO members(id,nickname,status_message) VALUES(?,?,?)').run(peer,nickname,'방 꾸미는 중');
          db.prepare('INSERT INTO member_friends VALUES(?,?),(?,?)').run(id,peer,peer,id);
          db.prepare("INSERT INTO home_visits VALUES(?,?,date('now','+9 hours'))").run(id,peer);
          db.prepare("INSERT INTO rewards VALUES(?, 'collection','demo',1,1,?)").run(peer,Date.now()+i);
        }
      } finally { db.close(); }
      const room = await context.request.get(base+'/api/members/room?id='+id+'&space=dream');
      assert.deepEqual((await room.json()).visits,{today:5,total:5});
      const p = await context.newPage();
      const errors = []; p.on('pageerror',e=>errors.push(e.message));
      await p.goto(base+'/members#search');
      await p.getByText('TODAY 5 · TOTAL 5').waitFor();
      assert.equal(await p.locator('#friendNews a').count(),3);
      if(process.env.NOTEBOOK_SHOTS)await p.screenshot({path:require('path').join(process.env.NOTEBOOK_SHOTS,'social-news-before-'+width+'.png')});
      // Clearing hides the current news for this account, even after a reload, but later news still shows.
      await p.getByRole('button',{name:'지우기',exact:true}).tap();
      await p.locator('#toast').getByText('친구 소식을 지웠어요.').waitFor();
      await p.locator('#friendNews').getByText('아직 친구의 새 소식이 없어요.').waitFor();
      assert.ok(await p.locator('#clearNews').isHidden());
      if(process.env.NOTEBOOK_SHOTS)await p.screenshot({path:require('path').join(process.env.NOTEBOOK_SHOTS,'social-news-after-'+width+'.png')});
      await p.reload();await p.getByText('TODAY 5 · TOTAL 5').waitFor();
      assert.equal(await p.locator('#friendNews a').count(),0);
      const later = new DatabaseSync(file);
      try { later.prepare("INSERT INTO rewards VALUES(?, 'collection','later',1,1,?)").run(String(width*100).padStart(8,'0'),Date.now()+1000); }
      finally { later.close(); }
      await p.reload();await p.locator('#friendNews a').first().waitFor();
      assert.equal(await p.locator('#friendNews a').count(),1);
      assert.equal(await p.locator('#friends article').count(),4);
      assert.equal(await p.locator('[data-view=search] a[href="#copies"]').count(),0);
      await p.locator('#allFriends').tap();
      assert.equal(await p.locator('#friends article').count(),5);
      await p.locator('#friends article button').first().tap();
      await p.locator('#friendDetail:modal a').first().waitFor();
      await p.getByRole('button',{name:'친구 정보 닫기'}).tap();
      await p.locator('#allFriends').tap();
      if(process.env.NOTEBOOK_SHOTS)await p.screenshot({path:require('path').join(process.env.NOTEBOOK_SHOTS,'social-friends-'+width+'.png')});
      await p.getByRole('link',{name:'설정',exact:true}).tap();
      await p.locator('#noteAlert').waitFor();
      if(process.env.NOTEBOOK_SHOTS)await p.screenshot({path:require('path').join(process.env.NOTEBOOK_SHOTS,'social-settings-'+width+'.png')});
      assert.equal(await p.locator('#accountDetails').getAttribute('open'),null);
      await p.getByRole('button',{name:'벚꽃',exact:true}).tap();
      await p.locator('html[data-skin="blossom"]').waitFor();
      await p.getByRole('button',{name:'블루',exact:true}).tap();
      await p.locator('html[data-tone="blue"]').waitFor();
      const alert=p.locator('#noteAlert');
      let releaseSave;
      const pendingSave=new Promise(resolve=>{releaseSave=resolve});
      const savedValues=[];
      const appearance='**/api/members/appearance';
      await p.route(appearance,async route=>{
        savedValues.push(route.request().postDataJSON().value);
        await pendingSave;
        await route.continue();
      });
      const started=p.waitForRequest(appearance);
      await alert.focus();await alert.press('Space');await started;
      await alert.press('Space');
      assert.ok(await alert.isChecked());
      const saved=p.waitForResponse(r=>r.url().endsWith('/appearance')&&r.request().postDataJSON().value==='on');
      releaseSave();await saved;
      assert.deepEqual(savedValues,['off','on']);
      await p.unroute(appearance);
      await p.emulateMedia({reducedMotion:'reduce'});
      assert.equal(await alert.evaluate(el=>getComputedStyle(el,'::after').transitionDuration),'0s');
      await alert.uncheck();
      await p.locator('html[data-note-alert="off"]').waitFor();
      for (const route of ['/miniroom/home','/editor?space=my&app=thinq','/members#profile']) {
        await p.goto(base+route);
        await p.locator('html[data-note-alert="off"][data-skin="blossom"][data-tone="blue"]').waitFor();
        if(route==='/miniroom/home')assert.equal(await p.locator('#noteTotal').isVisible(),false);
      }
      assert.equal(await p.locator('#noteAlert').isChecked(),false);
      assert.equal(await p.getByRole('button',{name:'벚꽃',exact:true}).getAttribute('aria-pressed'),'true');
      assert.equal((await post('appearance',{owner:id,key:'my_public',value:'on'})).status(),400);
      assert.deepEqual(errors,[]);
      await context.close();
      console.log('PASS',width,height,'방문자 · 친구 상세와 전체 보기 · 소식 · 스킨/테마/알림 저장 및 세 화면 복원');
    }
  } finally {await browser.close();}
}).catch(error=>{console.error(error);process.exitCode=1});
