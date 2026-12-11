const assert=require('node:assert/strict');

// While a routine plays on the home room card: the 전체/1층/복층 tabs step aside, and the picture can be zoomed by
// wheel or pinch, dragged, and put back with 원래 크기. A tap is left alone so it still opens the full-room view.
module.exports=async function assertHomeZoom(page){
  const scene=page.locator('.home-routine-scene');
  await scene.waitFor();
  await page.locator('.room.playing').waitFor();
  assert.equal(await page.locator('#floorViews').evaluate(e=>getComputedStyle(e).display),'none','루틴 미리보기 중에는 층 버튼을 숨김');
  const transform=()=>scene.evaluate(e=>e.style.transform);
  assert.equal(await transform(),'');
  assert.ok(await page.locator('.home-zoom-reset').isHidden());
  const fire=(type,init)=>page.evaluate(({type,init})=>{
    const enter=document.querySelector('#enter'),box=enter.getBoundingClientRect();
    const x=box.left+box.width/2,y=box.top+box.height/2;
    if(type==='wheel')return enter.dispatchEvent(new WheelEvent('wheel',{clientX:x,clientY:y,deltaY:init.deltaY,bubbles:true,cancelable:true}));
    return enter.dispatchEvent(new PointerEvent(type,{pointerId:init.id,clientX:x+init.dx,clientY:y+init.dy,bubbles:true,pointerType:'touch',isPrimary:init.id===1}));
  },{type,init});
  assert.equal(await fire('wheel',{deltaY:200}),true,'원래 크기에서 아래로 굴리면 페이지 스크롤을 막지 않음');
  await fire('wheel',{deltaY:-400});
  const wheeled=await transform();
  assert.match(wheeled,/scale\(/,'휠로 확대');
  assert.ok(await page.locator('.home-zoom-reset').isVisible());
  await page.locator('.home-zoom-reset').click();
  assert.equal(await transform(),'');
  assert.ok(await page.locator('.home-zoom-reset').isHidden());
  await fire('pointerdown',{id:1,dx:-30,dy:0});await fire('pointerdown',{id:2,dx:30,dy:0});
  for(let step=1;step<=8;step++){await fire('pointermove',{id:1,dx:-30-step*8,dy:0});await fire('pointermove',{id:2,dx:30+step*8,dy:0})}
  await fire('pointerup',{id:1,dx:0,dy:0});await fire('pointerup',{id:2,dx:0,dy:0});
  const pinched=await transform();
  assert.match(pinched,/scale\(([2-3](\.\d+)?)\)/,'두 손가락으로 확대');
  await fire('pointerdown',{id:7,dx:0,dy:0});
  for(let step=1;step<=6;step++)await fire('pointermove',{id:7,dx:step*10,dy:step*4});
  await fire('pointerup',{id:7,dx:60,dy:24});
  assert.notEqual(await transform(),pinched,'확대한 상태에서 끌어 이동');
  await page.locator('.home-zoom-reset').click();
  assert.equal(await transform(),'');
};
