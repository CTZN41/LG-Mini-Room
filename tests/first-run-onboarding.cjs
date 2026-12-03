const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {tmpdir} = require('node:os');
const path = require('node:path');
const withServer = require('./member-server.cjs');

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for (const [width,height] of [[320,568],[360,780],[390,844]]) {
      const context = await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('response', r => { if (r.status() >= 400 && new URL(r.url()).origin === base) errors.push(r.url()); });
      async function screen(id, control) {
        await control.waitFor();
        const box = await control.boundingBox();
        assert.ok(box.x >= 0 && box.y >= 0 && box.x+box.width <= width+1 && box.y+box.height <= height+1, id+' outside viewport');
        await page.waitForFunction(()=>[...document.images].every(i=>i.complete && i.naturalWidth));
        if (width === 360) await page.screenshot({path:path.join(tmpdir(),'miniroom-first-'+id+'.png')});
      }
      const link = name => page.getByRole('link',{name,exact:true});
      const button = name => page.getByRole('button',{name,exact:true});
      await page.goto(base+'/experience/qr?observe=1');
      assert.equal(await page.locator('#entry').getAttribute('href'),base+'/miniroom/start?observe=1');
      await page.getByRole('link',{name:'미니룸 체험 소개'}).tap();
      await page.waitForURL(base+'/experience/start?observe=1');
      await page.goto(base+'/experience/qr?audience=judges&observe=1');
      await page.locator('#qr svg').waitFor();
      assert.equal(await page.locator('#entry').getAttribute('href'),base+'/experience/start?observe=1');
      await page.locator('#entry').tap();
      await screen('campaign',link('내 방에 놓아 보기'));
      assert.equal(await link('내 방에 놓아 보기').evaluate(a=>a.href),base+'/experience?observe=1');
      await link('내 방에 놓아 보기').tap();
      await page.locator('#fridgeCard').waitFor();
      await link('ThinQ에서 내 방 만들기').tap();
      await screen('guest-login',button('로그인'));
      await page.goBack();
      await page.locator('#fridgeCard').waitFor();
      await page.goBack();
      await link('로그인하고 내 미니룸 열기').tap();
      await link('문 열고 들어가기').waitFor();
      await page.goto(base);
      await page.evaluate(()=>localStorage.setItem('miniroom.intro.v1','1')); // Previously completed on the old version.
      await page.reload();
      await screen('devices',page.locator('.room-invite'));
      await page.locator('.room-invite').tap();
      await screen('door',link('문 열고 들어가기'));
      await link('다음에 할게요').tap();
      await link('마이룸').tap();
      await button('로그인').waitFor();
      await link('미니룸 소개 다시 보기').tap();
      await link('문 열고 들어가기').tap();
      await page.waitForURL('**#place');
      const intro = [['놓아 보기','다음'],['살아 보기','다음'],['가져와 쓰기','내 미니룸 만들기']];
      for (const [index,[name,action]] of intro.entries()) {
        await page.getByRole('heading',{name,exact:true}).waitFor();
        await screen(name,button(action));
        // 이전 appears from the second slide on and steps back exactly one slide.
        assert.equal(await button('이전').isVisible(),index>0,name+' 이전 button');
        if (index>0) {
          await button('이전').tap();
          await page.getByRole('heading',{name:intro[index-1][0],exact:true}).waitFor();
          assert.equal(await page.locator('#progress').innerText(),index+' / 3');
          assert.equal(await button('이전').isVisible(),index>1,'이전 on '+intro[index-1][0]);
          await button(intro[index-1][1]).tap();
          await page.getByRole('heading',{name,exact:true}).waitFor();
        }
        await button(action).tap();
      }
      await screen('login',button('로그인'));
      await page.goto(base+'/miniroom/start');
      await button('로그인').waitFor();
      const target = '/editor?space=my&app=thinq';
      await page.goto(base+target);
      await button('로그인').waitFor();
      await link('미니룸 소개 다시 보기').tap();
      await link('문 열고 들어가기').tap();
      await page.waitForURL('**#place');
      assert.ok(await page.locator('#loading').isHidden());
      await button('건너뛰기').tap();
      assert.equal(new URL(page.url()).searchParams.get('next'),target);
      await button('회원가입').tap();
      for (const [name,value] of Object.entries({name:'시험',nickname:'테스트',username:'intro-'+width,password:'012345'})) {
        await page.locator('#join [name='+name+']').fill(value);
      }
      await button('가입하고 시작하기').tap();
      await page.waitForURL(base+target);
      await page.goto(base+'/?tab=devices');
      for (const entry of [page.locator('.room-invite'),link('마이룸')]) {
        await entry.tap();
        await page.waitForURL(base+'/miniroom/home?space=dream');
        await page.goto(base+'/?tab=devices');
      }
      if(width===320){
        // A new browser has no intro storage. The member restores the decision from the server.
        const fresh=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
        try{
          const loginPage=await fresh.newPage();
          await loginPage.goto(base+'/login');
          await loginPage.locator('#login [name=username]').fill('intro-'+width);
          await loginPage.locator('#login [name=password]').fill('012345');
          await loginPage.getByRole('button',{name:'로그인',exact:true}).tap();
          await loginPage.waitForURL(base+'/');
          await loginPage.goto(base+'/miniroom/start');
          await loginPage.waitForURL(base+'/miniroom/home?space=dream');
          const settings=loginPage.locator('.side a[href$="#profile"]');
          const friendBox=await loginPage.locator('.side a[href$="#search"]').boundingBox();
          const settingsBox=await settings.boundingBox();
          assert.ok(settingsBox.y>=friendBox.y+friendBox.height);
          for(const space of ['my','dream']){
            await loginPage.goto(base+'/editor?space='+space+'&app=thinq');
            await loginPage.locator('#roomSide a[href$="#profile"]').tap();
            await loginPage.locator('#accountDetails summary').tap();
            await loginPage.locator('#profileHeading').waitFor();
          }
          await loginPage.goto(base+'/miniroom/home?space=dream');
          await settings.tap();
          await loginPage.locator('.side a[aria-current="page"][href$="#profile"]').waitFor();
          await loginPage.locator('#accountDetails summary').tap();
          await loginPage.getByRole('heading',{name:'프로필 꾸미기',exact:true}).waitFor();
          await loginPage.locator('#settingsMusic').tap();
          await loginPage.locator('#music:modal').waitFor();
          await loginPage.goBack();
          await loginPage.getByRole('link',{name:'미니룸 소개 다시 보기'}).tap();
          await loginPage.locator('#door').waitFor();
        }finally{await fresh.close()}
        // The guest completion on this browser must not skip a different member's first visit.
        const api=(path,data)=>context.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data});
        const me=await (await context.request.get(base+'/api/members/me')).json();
        assert.ok((await api('logout',{owner:me.user.id})).ok());
        assert.ok((await api('join',{name:'테스트',nickname:'두번째',username:'second-intro',password:'012345'})).ok());
        await page.goto(base+'/miniroom/start');
        await link('문 열고 들어가기').tap();await button('건너뛰기').tap();
        await page.waitForURL(base+'/miniroom/home?space=dream');
        await page.goto(base+'/miniroom/start');await page.waitForURL(base+'/miniroom/home?space=dream');
      }
      assert.deepEqual(errors,[]);
      await context.close();
      console.log('PASS Devices → onboarding → login, skip/replay, signup, deep link, returning member',width,height);
    }
  } finally {await browser.close();}
}).catch(e=>{console.error(e);process.exitCode=1});
