const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[390,844]]){
      const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
      try{
        const errors=[];
        page.on('pageerror',err=>errors.push(err.message));
        let now='2026-11-27T03:00:00.000Z',rain=false,age=0,offline=false,requested='';
        await page.clock.install({time:new Date(now)});
        await page.route('**/api/routine-context?**',route=>{
          requested=new URL(route.request().url()).searchParams.get('place');
          return offline?route.abort():route.fulfill({json:{now:"2020-01-01T00:00:00Z",placeId:requested,
            weather:{temperature:15.2,raining:rain,observedAt:new Date(Date.parse(now)-age).toISOString()}}});
        });
        await page.goto(base+'/editor?space=dream');
        const view=page.locator('#view'),button=page.locator('#overview');
        const ready=async(period,weather)=>page.locator('#view[data-period='+period+'][data-weather='+weather+']').waitFor();
        await ready('day','dry');assert.equal(requested,'seoul-jongno');
        await page.locator('#view[data-zoom]').waitFor();
        const label=page.locator('#environmentLabel');
        assert.equal(await label.innerText(),'12:00');
        await page.clock.fastForward(2000);
        assert.equal(await label.innerText(),'12:00');
        const nextWeather=page.waitForResponse(r=>r.url().includes('/api/routine-context?'));
        rain=true;
        await page.clock.fastForward(60000);
        await nextWeather;await ready('day','rain');
        assert.equal(await view.locator('canvas.room-precipitation').getAttribute('data-precipitation'),'rain');
        assert.equal(await label.innerText(),'12:01');
        assert.equal(await view.getAttribute('data-zoom'),'1');
        assert.equal(await page.locator('[data-tone],#wallView,#scale').count(),0);
        assert.equal(await page.locator('.camera button:visible').count(),1);
        const camera=await page.locator('#scanDream').boundingBox();
        const sheet=await page.locator('main').boundingBox();
        assert.ok(camera.width>=44&&camera.height>=44);
        assert.ok(camera.x+camera.width<=sheet.x+sheet.width-8,'촬영 버튼과 오른쪽 탭 사이 여백');
        const cameraTap=page.waitForEvent('filechooser');
        await page.locator('#scanDream').tap();await page.locator('.camera-entry .capture').tap();
        await (await cameraTap).setFiles([]);
        assert.ok(await page.locator('#libraryButton').isHidden());
        await button.tap();assert.equal(await view.getAttribute('data-zoom'),'1');
        const rect=await view.boundingBox();assert.ok(rect.height>height*.6);
        const plus=await page.locator('#in').boundingBox(),minus=await page.locator('#out').boundingBox();
        assert.deepEqual(await page.locator('.map-zoom button').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label'))),['확대','축소']);
        assert.equal(plus.width,44);assert.equal(plus.height,44);
        assert.equal(await page.locator('#in').evaluate(b=>getComputedStyle(b,'::before').width),'32px');
        assert.ok(plus.x>=width*.7&&plus.x===minus.x&&plus.y+plus.height<=minus.y);
        assert.ok(await page.locator('#scanDream').isHidden());
        await page.getByRole('button',{name:'확대',exact:true}).tap();
        assert.ok(Number(await view.getAttribute('data-zoom'))>1);
        await page.getByRole('button',{name:'축소',exact:true}).tap();
        const cdp=await page.context().newCDPSession(page);
        for(const [type,dist] of [['touchStart',26],['touchMove',45],['touchMove',65],['touchEnd',0]]){
          await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:
            [-1,1].map((side,i)=>({x:width/2+dist*side,y:height/2,id:i+1}))});
        }
        assert.ok(Number(await view.getAttribute('data-zoom'))>1.5);
        const left=()=>page.locator('#scene').evaluate(c=>c.offsetLeft);
        const previousLeft=await left();
        for(const [type,dx] of [['touchStart',0],['touchMove',22],['touchMove',50],['touchEnd',50]]){
          await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:width/2+dx,y:height/2,id:1}]});
        }
        assert.notEqual(await left(),previousLeft,'drag pans the zoomed room');
        // One room per space: no room switch in the full view, it shows A 롱 스튜디오.
        assert.ok(await page.locator('#overviewRoom').isHidden());
        assert.match(await page.locator('#overviewLocation').innerText(),/A 롱 스튜디오/);
        await button.tap();await page.locator('#overviewTools').waitFor({state:'hidden'});
        assert.equal(await page.locator('#rooms button').count(),0);
        await button.tap();await page.locator('#in').tap();
        const beforeEdit=await page.evaluate(()=>({url:location.href,length:history.length,zoom:document.querySelector('#view').dataset.zoom,left:document.querySelector('#scene').offsetLeft}));
        await page.locator('#overviewEdit').tap();await page.locator('body.room-overview.personal-edit').waitFor();
        assert.deepEqual(await page.evaluate(()=>({url:location.href,length:history.length,zoom:document.querySelector('#view').dataset.zoom,left:document.querySelector('#scene').offsetLeft})),beforeEdit);
        await page.locator('#overviewAdd').tap();await page.locator('#routineBag:modal').waitFor();
        assert.ok(await page.locator('#drawer').isHidden());
        await page.locator('#bookConfirm').tap();
        const position=()=>page.evaluate(()=>{
          const state=JSON.parse(roomStorage.getItem('dotroom'));
          const sofa=state.layouts.A.filter(o=>o.k==='sofa').at(-1);
          return {id:sofa.id,x:sofa.x,y:sofa.y,turn:DotScene.heading(sofa)};
        });
        const initial=await position();
        const hit=await page.evaluate(({id})=>{
          const state=JSON.parse(roomStorage.getItem('dotroom')),items=DotScene.sorted('A',state.layouts.A);
          const tone=state.theme,o=items.find(o=>o.id===id),box=DotScene.place('A',tone,o);
          const canvas=document.querySelector('#scene'),rect=canvas.getBoundingClientRect(),k=rect.width/canvas.width;
          for(let y=box.y+2;y<box.y+box.s.h-2;y++)for(let x=box.x+2;x<box.x+box.s.w-2;x++){
            const px=rect.x+(x+.5)*k,py=rect.y+(y+.5)*k;
            if(document.elementFromPoint(px,py)?.id==='view'&&DotScene.hits('A',tone,items,x,y)[0]?.id===id)return {px,py,k};
          }
          throw Error('전체 보기에서 소파를 터치할 수 없어요.');
        },initial);
        for(const [type,dx] of [['touchStart',0],['touchMove',10],['touchEnd',10]]){
          await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:hit.px+dx*hit.k,y:hit.py+dx*hit.k/2,id:1}]});
        }
        const moved=await position();assert.notEqual(moved.x,initial.x);
        await page.locator('#flip').tap();
        const placed=await position();assert.notEqual(placed.turn,moved.turn);
        assert.equal(await page.locator('#rooms button').count(),0);
        await page.locator('#overviewEdit').tap();
        await page.locator('body.room-overview:not(.personal-edit) #shareRoom').waitFor();
        assert.ok(await page.locator('#flip').isHidden());
        assert.equal(await page.locator('#placementSaved').innerText(),'배치를 저장했어요.');
        assert.deepEqual(await position(),placed);
        await page.locator('#overview').tap();
        await page.locator('body.personal-browse').waitFor();
        await page.locator('body:not(.room-overview)').waitFor();
        await page.evaluate(async()=>{const model=await import('/state.js');model.update(s=>{s.weatherPlace='jeju-si'})});
        now='2026-11-27T13:00:00.000Z';rain=true;await page.clock.setSystemTime(new Date(now));await page.reload();await ready('night','rain');assert.deepEqual(await position(),placed);
        assert.equal(requested,'jeju-si');assert.equal(await label.innerText(),'22:00');
        age=96*60*1000;await page.reload();await ready('night','unknown');
        assert.doesNotMatch(await page.locator('#environmentLabel').innerText(),/비|°/);
        offline=true;await page.reload();await page.locator('#view[data-weather=unknown]').waitFor();
        assert.match(await page.locator('#environmentLabel').getAttribute('title'),/날씨 확인 대기/);
        assert.deepEqual(errors,[]);console.log('PASS',width,height,'preview, full-room fit, zoom buttons, pinch, camera action, local weather, stale and unavailable readings');
      }finally{await page.close()}
    }
  }finally{await browser.close()}
}).catch(err=>{console.error(err);process.exitCode=1});
