const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const path=require('node:path');
const {tmpdir}=require('node:os');
const withServer=require('./member-server.cjs');
const key='catalog:tv:55LX1QKNA';
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[360,780],[390,844]]){
      const ctx=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
      const p=await ctx.newPage();p.setDefaultTimeout(20000);
      await p.route('**/api/routine-context?**', route=>route.fulfill({json:{
        placeId:new URL(route.request().url()).searchParams.get('place'),
        weather:{raining:true,observedAt:new Date().toISOString()}}}));
      const errors=[],posts=[];
      p.on('pageerror',err=>errors.push(err.message));p.on('request',r=>{if(r.method()==='POST')posts.push(r.url())});
      const api=(part,data)=>ctx.request.post(base+'/api/members/'+part,{headers:{'X-Miniroom':'1'},data});
      const {id:owner}=await (await api('join',{name:'검수',username:'home-'+width,password:'123456',nickname:'구름'})).json();
      const inactive=[{id:8,k:key,x:12,y:12,f:0,e:0,deviceId:'camera-unit:55LX1QKNA'}];
      const couch={id:1,k:'sofa',x:46,y:26,turn:1,f:1,e:0};
      const layout={layoutVersion:1,room:'C',theme:'pink',woodRooms:['A','B','C'],layouts:{A:[couch],C:inactive}};
      const fridge='catalog:fridge:M876GBC472',ac='catalog:ac:FQ16ET4HSN',robot='catalog:robot:R560BL1';
      const collection=[robot,key,fridge,ac];
      const collectedAt=width===320?{}:{[fridge]:1700000000000,[key]:1710000000000,[robot]:1720000000000};
      const message='드림룸 방명록 시험 · 새로 꾸민 거실과 가전이 잘 어울려요. 다음에는 어떤 가전을 놓을지 궁금해요.';
      const data={'dotroom':{...layout,layouts:{...layout.layouts,A:[couch,{id:2,k:key,x:10,y:12,f:0,e:0}]}},
        'lg-miniroom.dot.my':layout,'lg-miniroom.state':{schemaVersion:1,revision:1,collection,collectedAt,dreamLayout:{},myLayout:{},savedRoutines:[{templateId:'movie-night',anchorId:'sofa',actions:[{actionId:'tv-on',required:true}],bindings:{'tv-on':'camera-unit:55LX1QKNA'},exclusions:{}}],cameraAppliances:[{modelCode:'55LX1QKNA',category:'TV',displayName:'거실 TV'},{modelCode:'M876GBC472',category:'냉장고',displayName:'주방 냉장고'},{modelCode:'FQ16ET4HSN',category:'에어컨',displayName:'거실 에어컨'}]}};
      const stateKey='lg-miniroom.state', layoutKey='lg-miniroom.dot.my';
      const initial={...data[stateKey],savedRoutines:[]};
      const active={...layout,layouts:{A:[...layout.layouts.A,...inactive]}};
      async function save(key,value,before=null){
        assert.equal((await api('save',{owner,key,before:before&&JSON.stringify(before),value:JSON.stringify(value)})).status(),200);
      }
      await save(stateKey,initial);
      await save(layoutKey,active);
      await save(stateKey,data[stateKey],initial);
      await save(layoutKey,layout,active);
      await save('dotroom',data.dotroom);
      assert.equal((await api('note',{owner,source:owner,space:'dream',message:'이전 방명록 글이에요.'})).status(),201);
      assert.equal((await api('note',{owner,source:owner,space:'dream',message})).status(),201);
      if(width!==390)assert.equal((await api('note',{owner,source:owner,space:'my',message:'마이룸 구경 왔어요.'})).status(),201);
      await p.goto(base+'/miniroom/home?space=dream');
      async function checkMusicBar(){
        const bars=await p.locator('#bgm .music-meter i').evaluateAll(items=>items.map(item=>{
          const {x,bottom,width,height}=item.getBoundingClientRect();
          return {x,bottom,width,height,color:getComputedStyle(item).backgroundColor};
        }));
        assert.deepEqual(bars.map(b=>b.height),[8,13,10,15]);
        for(const [i,b] of bars.entries()){
          assert.equal(b.width,3);assert.equal(b.bottom,bars[0].bottom);
          if(i)assert.equal(b.x-bars[i-1].x,5);
        }
        assert.notEqual(bars[0].color,bars[1].color);
      }
      const shot=p.locator('#roomImage');
      await shot.waitFor();assert.match(await shot.getAttribute('alt'),/드림룸의 현재 배치/);
      await p.getByText('구름의 방',{exact:true}).waitFor();
      await p.locator('#notes').getByText('드림룸 방명록 시험',{exact:false}).waitFor();
      const visibleProducts=await p.locator('#rows .unit').evaluateAll(rows=>rows.map(a=>new URL(a.href).searchParams.get('product')));
      assert.deepEqual(visibleProducts,width===320?[ac,fridge]:[robot,key]);
      assert.equal(await p.locator('#all').innerText(),'전체 4 ›');
      assert.ok((await p.locator('.guest').boundingBox()).height>=(height<=660?64:108));
      const row=await p.locator('#notes p').first().evaluate(node=>({height:node.getBoundingClientRect().height,cut:node.scrollWidth>node.clientWidth,ellipsis:getComputedStyle(node).textOverflow}));
      assert.ok(row.height<26,'guestbook entry on home stays on one line');
      assert.ok(row.cut&&row.ellipsis==='ellipsis','long guestbook entry is cut with an ellipsis');
      assert.equal(await p.locator('#notes p b').first().innerText(),'구름','row starts with the writer nickname');
      await p.evaluate(()=>document.fonts.ready);
      assert.ok(await p.evaluate(()=>document.fonts.check('18px Jua')&&['#listTitle','#all','.hud','.status'].every(selector=>getComputedStyle(document.querySelector(selector)).fontFamily.split(',')[0]==='Jua')));
      await checkMusicBar();
      if(width===360){
        const box=await p.locator('.room').boundingBox(),bgm=await p.locator('#bgm').boundingBox();
        assert.ok(Math.abs(box.width-286)<=2);
        assert.equal(bgm.y,660);assert.equal(bgm.height,40);
      }
      async function checkHomeLayout(space){
        const box=async selector=>p.locator(selector).boundingBox();
        assert.equal(await p.locator('.room [data-equipped]').count(),0);
        assert.equal(await p.locator('.badge svg:visible').count(),1);
        assert.equal(await p.locator('.badge svg:visible use').getAttribute('href'),'/home-icons.svg#'+(space==='my'?'night':'air'));
        assert.equal(await p.locator('.thinq-tabs [aria-current]').getAttribute('href'),'/miniroom/home?space='+space);
        const guestCount=await box('#noteTotal'),allCount=await box('#all');
        assert.ok(Math.abs(guestCount.x+guestCount.width-allCount.x-allCount.width)<=1,'두 개수 표시의 오른쪽 끝 정렬');
        const notes=await box('#notes'),sheet=await box('#sheet');
        assert.ok(notes.y+notes.height<=sheet.y+sheet.height,'방명록 내용이 첫 화면에 표시됨 '+JSON.stringify({space,width,notes,sheet}));
        const name=await box('#rows .unit:first-child strong'),detail=await box('#rows .unit:first-child .unit-detail');
        assert.ok(Math.abs(name.x-detail.x)<=1 && name.y+name.height<=detail.y+1,'제품명 아래에 보조 정보 표시');
        const list=await box('.list');
        const rightInset=list.x+list.width-allCount.x-allCount.width;
        assert.ok(Math.abs(rightInset-18)<=1,'카메라가 있는 홈에서도 두 숫자는 제목 오른쪽에 표시');
        assert.equal(await p.locator('#editMessage').evaluate(el=>getComputedStyle(el).fontSize),'12px');
        if(space==='my')assert.equal(await p.locator('#shoot').count(),0);
        else {
          const camera=await box('#shoot');
          assert.ok(guestCount.y+guestCount.height<=camera.y || camera.y+camera.height<=guestCount.y || guestCount.x+guestCount.width<=camera.x,'촬영 버튼이 새 글 수를 가리지 않음');
        }
        const overflow=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
        assert.equal(overflow,false);
        if(width===360){
          const geometry=[
            ['.hud .quest',316,32,30,30],['.badge b',252.5,98.5,56,56],
            ['.room',23.5,182.5,285,242],['.switch',177.5,190.5,123,29],
            ['.side a[href$="#search"]',322,378,34,52],['#rows .unit:first-child',23.5,463.5,285,44.4],
            ['#shoot',293,593,53,53],['#bgm',0,660,360,40]
          ];
          for(const [selector,x,y,w,h] of geometry){
            if(space==='my'&&selector==='#shoot')continue;
            const rect=await box(selector);
            for(const [field,value] of Object.entries({x,y,width:w,height:h}))
              assert.ok(Math.abs(rect[field]-value)<=2,selector+' '+field+' '+rect[field]+' expected '+value);
          }
        }
      }
      async function headerBounds(selectors){
        return Promise.all(selectors.map(selector=>p.locator(selector).boundingBox()));
      }
      const homeHeader=await headerBounds(['.sky-top','.status','#clock','.status img','.hud','#level','#xp','#xpText','#coins','.quest','#sheet']);
      await checkHomeLayout('dream');
      const cameraStyle=el=>{
        const style=getComputedStyle(el),icon=getComputedStyle(el,'::before');
        return [style.width,style.height,style.border,style.backgroundColor,style.boxShadow,icon.width,icon.maskImage,icon.backgroundColor];
      };
      const homeCamera=await p.locator('#shoot').evaluate(cameraStyle);
      const myPreview=new Map();
      const dream=await shot.getAttribute('src');
      if(width===360)await p.screenshot({path:path.join(tmpdir(),'miniroom-H03.png')});
      // 하단 BGM 바를 누르면 설정으로 가지 않고 이 화면에서 BGM 시트가 올라온다
      const homeUrl=p.url();
      await p.locator('#bgm .pick').tap();await p.locator('#music[open]').waitFor();await p.waitForFunction(n=>document.querySelectorAll('.track').length===n,require('../data/bgm-tracks.json').length);
      assert.equal(p.url(),homeUrl);
      await p.locator('.track').nth(2).tap();assert.equal(await p.locator('.apply').isEnabled(),true);
      if(width===360)await p.screenshot({path:path.join(tmpdir(),'miniroom-H02.png')});
      // 뒤로 가기는 시트만 닫고 홈에 머문다
      await p.goBack();await p.locator('#music').waitFor({state:'hidden'});assert.equal(p.url(),homeUrl);
      await p.getByRole('button',{name:'마이룸'}).tap();await p.locator('#roomImage[alt^="마이룸"]').waitFor();
      await checkHomeLayout('my');
      assert.match(await shot.getAttribute('alt'),/마이룸의 현재 배치/);assert.notEqual(await shot.getAttribute('src'),dream);
      await p.locator('.unit small').first().waitFor();
      assert.ok((await p.locator('.unit small').allTextContents()).every(t=>['배치','미배치'].includes(t)));
      await p.locator('#notes').getByText(width===390?'아직 남겨진 글이 없어요.':'마이룸 구경 왔어요.',{exact:false}).waitFor();
      assert.equal(await p.locator('#rows .unit').count(),2);
      assert.equal(await p.locator('#all').innerText(),'전체 3 ›');
      assert.equal(await p.locator('#rows .unit-detail').count(),0);
      const sheetBounds=await p.locator('#sheet').boundingBox(), notesBounds=await p.locator('#notes').boundingBox();
      assert.equal(await p.locator('#sheet').evaluate(el=>el.scrollTop),0);
      assert.ok(notesBounds.y+notesBounds.height<=sheetBounds.y+sheetBounds.height,'방명록 내용까지 첫 화면에 표시 '+width+' '+JSON.stringify({notesBounds,sheetBounds}));
      if(width===360)await p.screenshot({path:path.join(tmpdir(),'miniroom-H01.png')});
      assert.deepEqual(posts,[],'home preview must not save or control anything');
      const size=await p.locator('.thinq-footer').boundingBox();
      assert.ok(size.y+size.height<=height+1);
      if(width===390){
        await p.getByRole('button',{name:'드림룸'}).tap();
        const start=p.url(),sky=p.locator('#enter[data-weather=rain]');
        await sky.waitFor();
        const gradient=await sky.evaluate(el=>getComputedStyle(el).backgroundImage);
        await sky.tap();
        const expanded=p.locator('body.room-overview #view[data-weather=rain]');
        await expanded.waitFor();assert.equal(await expanded.evaluate(el=>getComputedStyle(el).backgroundImage),gradient);
        await p.reload();await p.locator('body.room-overview #overview').tap();
        await p.waitForURL(start);await p.locator('#roomImage').waitFor();
        await p.getByRole('button',{name:'마이룸'}).tap();await p.locator('#roomImage').waitFor();
      }
      const roomHomeUrl=p.url();
      await p.locator('#enter[data-weather=rain]').waitFor();
      assert.equal(await p.locator('#enter').getAttribute('href'),await p.locator('#full').getAttribute('href'));
      await p.locator(width===360?'#full':'#enter').tap();await p.locator('body.room-overview').waitFor();
      assert.equal(await p.locator('#rooms [data-room]').count(),0,'방은 A 롱 스튜디오 하나');
      await p.locator('#overview').tap();await p.waitForURL(roomHomeUrl);
      await p.locator('#roomTab').tap();
      await p.locator('body.personal-browse:not(.room-overview) #roomList').waitFor();
      await p.locator('#view[data-weather=rain]').waitFor();
      await p.locator('#view').tap({position:{x:6,y:6}});
      await p.locator('body.room-overview #overview').tap();
      await p.locator('body.personal-browse:not(.room-overview) #roomList').waitFor();
      await p.locator('body.personal-browse #bgm').waitFor();await checkMusicBar();
      const roomHeader=await headerBounds(['#roomHud','.room-status','#environmentLabel','.room-status img','.room-wallet','#roomLevel','#roomXp','#roomXpText','#roomPoints','.room-wallet .quest','#spaces']);
      for(const [i,bounds] of roomHeader.entries())for(const dim of ['x','y','width','height']){
        // Clock digits can have different widths when the minute changes between screens.
        if((i===2 && dim==='width')||(i===10 && dim==='height'))continue;
        assert.ok(Math.abs(bounds[dim]-homeHeader[i][dim])<=1,'header '+i+' '+dim+': '+bounds[dim]+' vs home '+homeHeader[i][dim]);
      }
      assert.match(await p.locator('#environmentLabel').innerText(),/^\d{2}:\d{2}$/);
      assert.ok(await p.locator('#more').isHidden());
      assert.equal(await p.locator('#roomTools').count(),0);
      const toggle=p.locator('#spaces .space-switch');
      assert.equal((await toggle.boundingBox()).width,123);
      assert.equal(await toggle.locator('#myLink use').getAttribute('href'),'/home-icons.svg#home');
      assert.equal(await toggle.locator('#dreamLink use').getAttribute('href'),'/home-icons.svg#sparkles');
      // The chosen link is transparent: the sliding highlight under it carries the room color (and sits under it).
      assert.equal(await toggle.locator('.seg-pill').evaluate(pill=>getComputedStyle(pill).backgroundColor),'rgb(255, 121, 171)');
      // One room per space: the editor always shows A 롱 스튜디오 and has no room switch.
      const current=r=>p.waitForFunction(r=>document.querySelector('#overviewLocation')?.textContent.startsWith(r+' '),r);
      async function returnFromEditorNotes(space,layout){
        await p.locator('#roomNotesLink').tap();await p.locator('[data-view=guestbook]:not([hidden])').waitFor();
        const origin=new URL(p.url()).searchParams;
        assert.deepEqual([origin.get('space'),origin.get('layout'),origin.get('from')],[space,layout,'editor']);
        await p.reload();await p.locator('#noteBack').tap();await current(layout);
        assert.equal(new URL(p.url()).pathname,'/editor');
        assert.equal(await p.locator('body').getAttribute('data-space'),space);
        await p.locator('#overview').tap();await p.locator('#overviewEdit').tap();
        await p.locator('body.personal-edit').waitFor();
        await p.locator('#overviewEdit').tap();await p.locator('#overview').tap();await p.locator('body.personal-browse:not(.room-overview)').waitFor();
        assert.equal(ctx.pages().length,1);
      }
      {
        const r='A';await current(r);
        assert.equal(await p.locator('#rooms button').count(),0);
        myPreview.set(r,await p.locator('#view').boundingBox());
        assert.equal(await p.locator('#roomBelow').getByRole('heading',{name:'수집한 가전'}).count(),0);
        assert.ok(await p.locator('#roomShortcuts').isHidden());
        if(width===360)await p.screenshot({path:path.join(tmpdir(),'miniroom-B01.png')});
        // The old C layout held this TV. In the active room the saved movie offers placement.
        await p.locator('#roomListItems').getByRole('button',{name:'영화 보기',exact:true}).tap();
        await p.locator('#inventoryRoutineDetail').getByRole('button',{name:'가전 배치',exact:true}).tap();
        await p.locator('body.personal-edit').waitFor();
        await p.getByRole('button',{name:'취소',exact:true}).filter({visible:true}).first().tap();
      }
      await p.evaluate(()=>roomStorage.whenSynced());
      await p.reload();await current('A');
      if(width===360)await returnFromEditorNotes('my','A');
      // The TV saved in the old C room is no longer placed: saving keeps only room A.
      assert.equal(await p.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.dot.my')).layouts.C),undefined);
      await p.goto(base+'/miniroom/home?space=my');await shot.waitFor();
      assert.match(await shot.getAttribute('alt'),/마이룸의 현재 배치/);
      await p.locator('#all').tap();await p.locator('#library[open]').waitFor();await p.goBack();
      await p.locator('#noteTab[href]').tap();await p.locator('#notes li').first().waitFor();
      assert.equal(await p.locator('#guestbook').isVisible(),false,'owner does not write on their own guestbook');
      await p.locator('#noteBack').tap();await shot.waitFor();
      assert.equal(p.url(),base+'/miniroom/home?space=my');assert.equal(ctx.pages().length,1);
      await p.locator('#bookTab').tap();await p.locator('html[data-inventory-entry=ready] #routineBag[open]').waitFor();await p.goBack();
      await p.locator('#roomTab').tap();await current('A');await p.goBack();
      await p.getByRole('button',{name:'드림룸'}).tap();await shot.waitFor();await p.locator('#roomTab').tap();await current('A');
      assert.ok(await p.locator('#more').isHidden());
      assert.equal(await toggle.locator('.seg-pill').evaluate(pill=>getComputedStyle(pill).backgroundColor),'rgb(141, 214, 177)');
      assert.deepEqual(await p.locator('#scanDream').evaluate(cameraStyle),homeCamera);
      if(width===360)await returnFromEditorNotes('dream','A');
      assert.deepEqual(await p.locator('#view').boundingBox(),myPreview.get('A'),'same preview bounds in both spaces');
      if(width===360)await p.screenshot({path:path.join(tmpdir(),'miniroom-B02.png')});
      await p.locator('#sideInventory').tap();await p.locator('#bagItems [data-family="TV"]').tap();
      await p.locator('#routineBag[open] .bag-unit').first().waitFor();
      await p.goto(base+'/miniroom/home?space=dream');await shot.waitFor();
      // A PNG encoder may choose a different encoding for the same frame.
      const pixelDifference=await shot.evaluate(async (current,original)=>{
        const previous=new Image();previous.src=original;await previous.decode();await current.decode();
        const canvas=document.createElement('canvas');canvas.width=previous.width;canvas.height=previous.height;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        const pixels=img=>{ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0);return ctx.getImageData(0,0,canvas.width,canvas.height).data};
        const a=pixels(previous),b=pixels(current);let different=0,left=canvas.width,top=canvas.height,right=0,bottom=0;
        for(let i=0;i<a.length;i+=4){
          if(a[i]===b[i]&&a[i+1]===b[i+1]&&a[i+2]===b[i+2]&&a[i+3]===b[i+3])continue;
          different++;const x=i/4%canvas.width,y=Math.floor(i/4/canvas.width);
          left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
        return {different,left,right,top,bottom};
      },dream);
      if(pixelDifference.different){
        const fs=require('node:fs');
        for(const [name,url] of [['before',dream],['after',await shot.getAttribute('src')]])
          fs.writeFileSync(path.join(tmpdir(),'miniroom-preview-'+width+'-'+name+'.png'),Buffer.from(url.split(',')[1],'base64'));
      }
      assert.equal(pixelDifference.different,0,JSON.stringify(pixelDifference));
      for(const selector of ['#listTitle a','#all','#rows .unit:first-child']){
        const link=p.locator(selector),url=new URL(await link.getAttribute('href'),base);
        assert.equal(url.pathname,'/inventory');
        const navigated=[];
        const track=request=>{if(request.isNavigationRequest()&&request.frame()===p.mainFrame())navigated.push(new URL(request.url()).pathname)};
        p.on('request',track);await link.tap();
        const bag=p.locator('html[data-inventory-entry=ready] #routineBag[open]');
        await bag.waitFor();p.off('request',track);assert.deepEqual(navigated,['/inventory']);
        if(url.searchParams.has('product'))await bag.locator('.bag-unit').first().waitFor();
        else await bag.locator('[data-family]').first().waitFor();
        assert.equal(await bag.locator('header').getByText('INVENTORY',{exact:true}).count(),0);
        await p.goBack();await shot.waitFor();
      }
      // 홈 카메라도 누른 순간 휴대폰 기본 카메라를 연다 (카메라 페이지로 이동하지 않음)
      const [homeShot]=await Promise.all([p.waitForEvent('filechooser'),p.locator('#shoot').tap().then(()=>p.locator('.camera-entry .capture').tap())]);
      assert.equal(await homeShot.element().getAttribute('capture'),'environment');
      assert.ok(new URL(p.url()).pathname.startsWith('/miniroom/home'));
      if(width===360){
        // An old link to room C opens room A, and saving drops the old C layout.
        await p.goto(base+'/editor?space=my&room=C');await current('A');
        await p.evaluate(()=>roomStorage.whenSynced());
        const html=await (await ctx.request.get(base+'/editor?space=my')).text();
        const restored=JSON.parse(JSON.parse(html.match(/id="account-data">([^<]+)</)[1]).entries['lg-miniroom.dot.my']);
        assert.equal(restored.room,'A');assert.equal(restored.layouts.C,undefined);
      }
      // Home always shows room A; there is no 대표 방 choice on home or on the room page.
      const image=(page,space)=>page.getByRole('img',{name:space+'의 현재 배치'}).waitFor();
      await p.goto(base+'/miniroom/home?space=dream');await image(p,'드림룸');
      assert.equal(await p.getByRole('combobox',{name:'홈에 표시할 대표 방'}).count(),0);
      await p.goto(base+'/editor?space=dream&app=thinq');await p.locator('body.personal-browse').waitFor();
      assert.equal(await p.getByRole('combobox',{name:'홈에 표시할 대표 방'}).count(),0);
      await p.goto(base+'/miniroom/home?space=my');await image(p,'마이룸');
      await p.locator('#enter').tap();await p.locator('body.room-overview').waitFor();await current('A');
      assert.ok(await p.locator('#overviewRoom').isHidden(),'전체 보기에도 방 전환이 없다');
      assert.deepEqual(errors,[]);await ctx.close();console.log('PASS H01/H03 studio preview, B01/B02 one room, cards and navigation',width,height);
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
