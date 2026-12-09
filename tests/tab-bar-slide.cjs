// Bottom tab bar: the same size and place on every tab, the same rounded phone frame, and a highlight that
// slides to the tapped tab before the page changes.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[390,844],[360,780],[320,568]]){
      const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
      const join=await context.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{name:'탭',nickname:'탭',username:'tabs'+width,password:'012345'}});
      assert.equal(join.status(),201);
      const {id:owner}=await join.json();
      for(const [key,value] of [['skin','night'],['tone','purple']]){
        const appearance=await context.request.post(base+'/api/members/appearance',{headers:{'X-Miniroom':'1'},data:{owner,key,value}});
        assert.equal(appearance.status(),200);
      }
      const page=await context.newPage();page.setDefaultTimeout(20000);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      const nav=page.getByRole('navigation',{name:'ThinQ 하단 메뉴'});
      const tab=name=>nav.getByRole('link',{name,exact:true});
      const geometry=()=>page.evaluate(()=>{
        const box=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)};
        return {footer:box('.thinq-footer'),nav:box('.thinq-tabs'),radius:getComputedStyle(document.body).borderRadius,
          pill:box('.tab-pill'),active:box('.thinq-tabs [aria-current=page]'),
          pillColor:getComputedStyle(document.querySelector('.tab-pill')).backgroundColor,
          footerColor:getComputedStyle(document.querySelector('.thinq-footer')).backgroundColor,
          pillCorners:['TopLeft','TopRight','BottomLeft','BottomRight'].map(corner=>
            parseFloat(getComputedStyle(document.querySelector('.tab-pill'))['border'+corner+'Radius'])),
          // label font and icon size of every tab, in the same order
          look:[...document.querySelectorAll('.thinq-tabs a')].map(a=>{const s=getComputedStyle(a),i=a.querySelector('.tab-icon');
            return [s.fontFamily.split(',')[0].replace(/"/g,''),s.fontSize,s.fontWeight,i?Math.round(i.getBoundingClientRect().width)+'x'+Math.round(i.getBoundingClientRect().height):'no icon'].join(' ')})};
      });

      // --- one bar on every tab, inside the same rounded frame ---
      const seen=[];
      for(const url of ['/?tab=home','/?tab=devices','/miniroom/home?space=dream','/?tab=care','/?tab=menu','/editor?space=my&app=thinq']){
        await page.goto(base+url);await page.locator('.tab-pill').waitFor();
        await page.evaluate(()=>document.fonts.ready);
        const status=page.locator('.phone-status');
        assert.equal(await status.count(),1,url);
        assert.ok(await status.isHidden(),url+' mobile uses the operating-system status bar');
        const top=await page.evaluate(()=>{
          const strip=document.querySelector('.thinq-status-strip, .sky-top, #roomHud');
          const bounds=strip.getBoundingClientRect(),style=getComputedStyle(strip);
          return {theme:document.querySelector('meta[name="theme-color"]').content,
            nativeStyle:document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]').content,
            surface:getComputedStyle(document.documentElement).backgroundColor,strip:style.backgroundColor,
            gradient:style.backgroundImage,position:style.position,bounds:[bounds.x,bounds.y,bounds.width,bounds.height]};
        });
        const expected=url==='/?tab=home'?['#151d42','rgb(21, 29, 66)']:
          url.startsWith('/?tab=')?['#000000','rgb(0, 0, 0)']:['#505589','rgb(80, 85, 137)'];
        assert.deepEqual([top.theme,top.surface],expected,url+' browser chrome follows the page background');
        assert.equal(top.nativeStyle,'default',url);
        assert.equal(top.strip,top.surface,url+' opaque status edge');
        assert.equal(top.gradient,'none',url);
        assert.equal(top.position,'sticky',url);
        assert.deepEqual(top.bounds.slice(0,3),[0,0,width],url);
        assert.ok(top.bounds[3]>=12,url);
        if(url.startsWith('/?tab=')){
          const bodyFonts=await page.locator('.screen:not([hidden])').evaluate(el=>
            [...el.querySelectorAll('h1,h2,strong,a,button')].map(n=>getComputedStyle(n).fontFamily));
          assert.ok(bodyFonts.length && bodyFonts.every(font=>font.startsWith('"Apple SD Gothic Neo"')),url+' ThinQ text');
          const home=url==='/?tab=home';
          const background=await page.evaluate(()=>({
            screen:getComputedStyle(document.querySelector('.screen:not([hidden])')).backgroundImage,
            canvas:getComputedStyle(document.body).backgroundImage,
            base:getComputedStyle(document.body).backgroundColor
          }));
          assert.equal(background.base,'rgb(0, 0, 0)',url);
          if(home){
            assert.match(background.canvas,/radial-gradient/);
            assert.equal(background.screen,'none','one continuous gradient behind clock and content');
          }else assert.equal(background.canvas,'none',url);
          assert.equal(await status.locator('img').evaluate(el=>getComputedStyle(el).filter),'brightness(0) invert(1)',url);
        }
        if(url.includes('devices')){
          assert.equal(await page.locator('#devices header img').count(),0);
          assert.equal(await page.locator('#devices').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 0, 0)');
          assert.equal(await page.locator('#home h1').textContent(),'우리 집');
          const tip=page.locator('.entry-tip');
          const box=await tip.boundingBox();
          const footer=await page.locator('.thinq-footer').boundingBox();
          const body=await page.locator('#screens').boundingBox();
          assert.ok(body.y+body.height<=box.y && box.y+box.height+8<footer.y,'tip and pointer clear the content and footer');
          assert.equal(await tip.evaluate(el=>getComputedStyle(el).fontSize),'13px');
        }
        seen.push({url,...await geometry()});
      }
      for(const entry of seen){
        assert.deepEqual(entry.footer,seen[0].footer,entry.url+' footer');
        assert.deepEqual(entry.nav,seen[0].nav,entry.url+' tab bar');
        assert.equal(entry.radius,'0px 0px 28px 28px',entry.url+' flat top and rounded bottom');
        assert.deepEqual(entry.pill,entry.active,entry.url+' highlight sits under the current tab');
        assert.ok(entry.pillCorners.every(radius=>radius>=entry.pill[3]/2),entry.url+' fully rounded highlight');
        assert.equal(entry.pillColor,'rgb(178, 153, 226)',entry.url+' uses the account theme for the selected tab');
        assert.equal(entry.footerColor,'rgb(16, 16, 19)',entry.url+' uses the My Room footer background');
        assert.deepEqual(entry.look,Array(5).fill('Jua 11px 400 22x22'),entry.url+' tab typeface and icon size');
      }
      // The bar is centered in its footer: as much room below as above.
      const {footer,nav:bar}=seen[0];
      assert.ok(Math.abs((bar[1]-footer[1])-(footer[1]+footer[3]-bar[1]-bar[3]))<=1,'equal space above and below the bar');

      if(width===390){
        const desktop=await browser.newPage({viewport:{width:1024,height:844},storageState:await context.storageState()});
        await desktop.goto(base+'/?tab=care');
        assert.match(await desktop.locator('.phone-status').innerText(),/^\d{2}:\d{2}$/);
        assert.ok(await desktop.locator('.phone-status img').isVisible());
        assert.equal(await desktop.locator('body').evaluate(el=>getComputedStyle(el).borderRadius),'28px');
        await desktop.close();
      }
      // Changing the notebook theme in settings updates the visible highlight on the current page.
      await page.goto(base+'/members#profile');
      await page.locator('.tab-pill').waitFor();
      await page.evaluate(()=>Object.assign(document.documentElement.dataset,{tone:'blue',skin:'blossom'}));
      await page.waitForFunction(()=>document.querySelector('meta[name="theme-color"]').content==='#f5accd'&&
        getComputedStyle(document.documentElement).backgroundColor==='rgb(245, 172, 205)');
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('.tab-pill')).backgroundColor==='rgb(118, 178, 237)');

      // --- the highlight slides, then the page changes ---
      await page.goto(base+'/?tab=home');await page.locator('.tab-pill').waitFor();
      const start=(await geometry()).pill[0];
      const lefts=[];
      const sampler=setInterval(()=>page.evaluate(()=>Math.round(document.querySelector('.tab-pill')?.getBoundingClientRect().left)).then(v=>lefts.push(v),()=>{}),25);
      await tab('케어').tap();
      await page.waitForURL('**tab=care');await page.locator('.tab-pill').waitFor();
      clearInterval(sampler);
      const arrived=await geometry();
      assert.ok(arrived.pill[0]>start,'ended to the right of where it began');
      assert.deepEqual(arrived.pill,arrived.active,'the next page draws the highlight under the new tab');
      assert.ok(lefts.some(v=>v>start+2&&v<arrived.pill[0]-2),'it passed through positions between the two tabs: '+lefts.join(','));

      // --- the latest tap wins, and tapping the current tab again cancels ---
      await page.goto(base+'/?tab=home');await page.locator('.tab-pill').waitFor();
      await tab('디바이스').tap();await tab('케어').tap();
      await page.waitForURL('**tab=care');
      await page.goto(base+'/?tab=home');await page.locator('.tab-pill').waitFor();
      await tab('메뉴').tap();await tab('홈').tap();
      await page.waitForTimeout(500);
      assert.equal(new URL(page.url()).searchParams.get('tab'),'home','tapping the current tab cancels the move');
      assert.deepEqual((await geometry()).pill,(await geometry()).active,'highlight is back under the current tab');

      // --- going back restores the bar as it was ---
      await tab('디바이스').tap();await page.waitForURL('**tab=devices');await page.locator('.tab-pill').waitFor();
      await page.goBack();await page.locator('.tab-pill').waitFor();
      const back=await geometry();
      assert.deepEqual(back.pill,back.active,'after Back the highlight is under the page\'s own tab');
      assert.deepEqual(errors,[]);
      await context.close();
      console.log('PASS tab bar: same bar and frame on every tab, sliding highlight, latest tap wins',width,height);
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
