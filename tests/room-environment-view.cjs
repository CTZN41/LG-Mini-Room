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
        const previousTime=await page.locator('#environmentLabel').innerText();
        await page.clock.fastForward(2000);
        assert.notEqual(await page.locator('#environmentLabel').innerText(),previousTime);
        assert.match(await page.locator('#environmentLabel').innerText(),/^12:00:\d{2}/);
        assert.equal(await view.getAttribute('data-zoom'),'1');
        assert.equal(await page.locator('[data-tone],#wallView,#scale').count(),0);
        assert.equal(await page.locator('.camera button:visible').count(),1);
        const camera=await page.locator('#scanDream').boundingBox();
        const sheet=await page.locator('main').boundingBox(),content=await page.locator('#roomBelow').boundingBox();
        assert.ok(camera.width>=44&&camera.height>=44);
        assert.ok(camera.x+camera.width<=sheet.x+sheet.width-8,'촬영 버튼과 오른쪽 탭 사이 여백');
        assert.ok(camera.y>=content.y+content.height,'촬영 버튼이 추천과 수집품을 가리지 않음');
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
        await page.locator('#overviewRoom [data-room=C]').tap();
        assert.equal(await page.locator('#overviewRoom [aria-pressed=true]').getAttribute('data-room'),'C');
        assert.match(await page.locator('#overviewLocation').innerText(),/C 현관 투존/);
        assert.equal(await view.getAttribute('data-zoom'),'1');
        await button.tap();await page.locator('#overviewTools').waitFor({state:'hidden'});assert.equal(await view.getAttribute('data-zoom'),'1');
        assert.equal(await page.locator('#rooms [aria-pressed=true]').getAttribute('data-room'),'C');
        await button.tap();await page.locator('#in').tap();
        const beforeEdit=await page.evaluate(()=>({url:location.href,length:history.length,zoom:document.querySelector('#view').dataset.zoom,left:document.querySelector('#scene').offsetLeft}));
        await page.locator('#overviewEdit').tap();await page.locator('body.room-overview.personal-edit').waitFor();
        assert.deepEqual(await page.evaluate(()=>({url:location.href,length:history.length,zoom:document.querySelector('#view').dataset.zoom,left:document.querySelector('#scene').offsetLeft})),beforeEdit);
        await page.locator('#overviewAdd').tap();await page.locator('#drawer.expanded').waitFor();
        await page.locator('#categories [data-cat="가구"]').tap();
        await page.locator('#products [data-key="sofa"]').tap();
        await page.locator('#drawer').waitFor({state:'hidden'});
        const position=()=>page.evaluate(()=>{
          const state=JSON.parse(roomStorage.getItem('dotroom'));
          const sofa=state.layouts.C.filter(o=>o.k==='sofa').at(-1);
          return {id:sofa.id,x:sofa.x,y:sofa.y,turn:DotScene.heading(sofa)};
        });
        const initial=await position();
        const hit=await page.evaluate(({id})=>{
          const state=JSON.parse(roomStorage.getItem('dotroom')),items=DotScene.sorted('C',state.layouts.C);
          const tone=state.theme,o=items.find(o=>o.id===id),box=DotScene.place('C',tone,o);
          const canvas=document.querySelector('#scene'),rect=canvas.getBoundingClientRect(),k=rect.width/canvas.width;
          for(let y=box.y+2;y<box.y+box.s.h-2;y++)for(let x=box.x+2;x<box.x+box.s.w-2;x++){
            const px=rect.x+(x+.5)*k,py=rect.y+(y+.5)*k;
            if(document.elementFromPoint(px,py)?.id==='view'&&DotScene.hits('C',tone,items,x,y)[0]?.id===id)return {px,py,k};
          }
          throw Error('전체 보기에서 소파를 터치할 수 없어요.');
        },initial);
        for(const [type,dx] of [['touchStart',0],['touchMove',10],['touchEnd',10]]){
          await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:hit.px+dx*hit.k,y:hit.py+dx*hit.k/2,id:1}]});
        }
        const moved=await position();assert.notEqual(moved.x,initial.x);
        await page.locator('#flip').tap();
        const placed=await position();assert.notEqual(placed.turn,moved.turn);
        assert.equal(await page.locator('#rooms [aria-pressed=true]').getAttribute('data-room'),'C');
        await page.locator('#overviewEdit').tap();
        await page.locator('body.room-overview.personal-browse').waitFor();
        assert.equal(await view.getAttribute('data-zoom'),beforeEdit.zoom);
        await button.tap();
        await page.locator('body:not(.room-overview)').waitFor();
        await page.evaluate(async()=>{const model=await import('/state.js');model.update(s=>{s.weatherPlace='jeju-si'})});
        now='2026-11-27T13:00:00.000Z';rain=true;await page.clock.setSystemTime(new Date(now));await page.reload();await ready('night','rain');assert.deepEqual(await position(),placed);
        assert.equal(requested,'jeju-si');assert.match(await page.locator('#environmentLabel').innerText(),/22:00:\d{2} · 비/);
        age=96*60*1000;await page.reload();await ready('night','unknown');
        assert.doesNotMatch(await page.locator('#environmentLabel').innerText(),/비|°/);
        offline=true;await page.reload();await page.locator('#view[data-weather=unknown]').waitFor();
        assert.match(await page.locator('#environmentLabel').getAttribute('title'),/날씨 확인 대기/);
        assert.deepEqual(errors,[]);console.log('PASS',width,height,'preview, full-room fit, zoom buttons, pinch, camera action, local weather, stale and unavailable readings');
      }finally{await page.close()}
    }
  }finally{await browser.close()}
}).catch(err=>{console.error(err);process.exitCode=1});
