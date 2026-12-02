const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const capture=require('./support/capture-appliance.cjs');

async function verify(base){
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:360,height:780},hasTouch:true,isMobile:true});
    const errors=[];
    page.setDefaultTimeout(10000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(base+'/editor?space=dream');
    await capture(page,{id:'monitor',category:'모니터',modelCode:'32GS60QC',displayName:'LG 울트라기어'});
    await page.locator('#placeCollected').tap();
    await page.locator('#bagPlaceConfirm').tap();await page.locator('#scanPlaced').waitFor();
    await page.reload();await page.locator('#overview').tap();
    const hit=()=>page.evaluate(()=>{
      const {room,theme,layouts}=JSON.parse(localStorage.dotroom);
      const items=DotScene.sorted(room,layouts[room]),o=items.find(item=>item.k==='catalog:monitor:32GS60QC');
      const box=DotScene.place(room,theme,o),canvas=document.querySelector('#scene'),rect=canvas.getBoundingClientRect();
      const k=rect.width/canvas.width;
      for(let y=3;y<box.s.h-3;y++)for(let x=3;x<box.s.w-3;x++){
        const px=rect.x+(box.x+x+.5)*k,py=rect.y+(box.y+y+.5)*k;
        if(document.elementFromPoint(px,py)?.id==='view'&&DotScene.hits(room,theme,items,box.x+x,box.y+y)[0]?.id===o.id)return {x:px,y:py};
      }
      throw Error('모니터를 누를 위치가 없어요.');
    });
    await page.evaluate(()=>{
      const paint=DotScene.paint;
      window.gameFramesSeen=new Set();
      DotScene.paint=function(ctx,room,tone,items,selected,fx,...rest){
        paint.call(this,ctx,room,tone,items,selected,fx,...rest);
        window.observedReaction=fx?.reaction?.kind||'';
        if(window.observedReaction!=='monitor')return;
        const item=items.find(o=>o.id===fx.reaction.itemId),box=DotScene.place(room,tone,item);
        const pixels=ctx.getImageData(box.x,box.y,box.s.w,box.s.h).data;
        let hero=-1,block=-1;
        for(let i=0;i<pixels.length;i+=4){
          if(pixels[i]===255&&pixels[i+1]===126&&pixels[i+2]===176)hero=i;
          if(pixels[i]===255&&pixels[i+1]===201&&pixels[i+2]===94)block=i;
        }
        if(hero>=0)window.gameFramesSeen.add(hero+','+block);
      };
    });
    let target=await hit();
    await page.mouse.move(target.x-25,target.y);await page.mouse.down();
    await page.mouse.move(target.x,target.y,{steps:5});await page.mouse.up();
    assert.ok(!await page.evaluate(()=>window.observedReaction));
    target=await hit();
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[target]});
    await page.waitForTimeout(600);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    assert.notEqual(await page.locator('#living').getAttribute('data-panel'),'product','길게 누르면 반응하지 않음');
    await page.touchscreen.tap(target.x,target.y);
    await page.waitForFunction(()=>window.gameFramesSeen.size>1,null,{timeout:8000});
    await page.locator('#overview').tap();
    await page.locator('body:not(.room-overview)').waitFor();
    assert.equal(await page.evaluate(()=>window.observedReaction),'monitor');
    assert.deepEqual(errors,[]);
    console.log('PASS 360×780 전체 보기 드래그, 모니터 탭, 게임 픽셀 움직임, 전체 보기 닫은 후 반응 유지');
  }finally{await browser.close()}
}
(process.argv[2]?verify(process.argv[2]):withServer(verify)).catch(error=>{console.error(error);process.exitCode=1});
