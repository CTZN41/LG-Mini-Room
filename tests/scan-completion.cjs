const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

async function inspect(browser,base,width,height){
  const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(7000);
  const modelCode='55LX1QKNA',key='catalog:tv:'+modelCode;
  const scan=(code=modelCode,category='TV')=>page.goto(base+'/editor?'+new URLSearchParams({space:'dream',app:'thinq',camera:'collect',lgcam:'registered',
    lgcam_item:JSON.stringify({id:code,category,modelCode:code,displayName:code})}));
  const tap=id=>page.locator('#'+id).tap();
  const items=(product=key)=>page.evaluate(k=>Object.values(JSON.parse(roomStorage.getItem('dotroom')).layouts).flat().filter(o=>o.k===k),product);
  async function verifyFrame(screen,ids){
    const bounds=await Promise.all(ids.map(id=>page.locator('#'+id).boundingBox()));
    for(const b of bounds)assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=width+1&&b.y+b.height<=height+1,screen+' fits at '+width);
    if(process.env.SCAN_SHOTS)await page.screenshot({path:path.join(process.env.SCAN_SHOTS,screen+'-'+width+'.png')});
  }
  try{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await join(page,base,'receipts-'+width);
    await scan('27U411A','모니터');await tap('placeCollected');
    assert.deepEqual(await items(),[]);
    await tap('bagPlaceCancel');
    assert.match(await page.locator('#storedDetail').innerText(),/취소/);
    assert.equal(await page.locator('#storedBadge').innerText(),'NEW');
    await verifyFrame('C04',['storedName','storedBook','storedScan']);
    assert.deepEqual(await items(),[]);
    const chooser=page.waitForEvent('filechooser');await tap('storedScan');
    const capture=await chooser;
    assert.equal(await capture.element().getAttribute('capture'),'environment');await capture.setFiles([]);
    await scan();await tap('placeCollected');
    await page.evaluate(()=>{
      const write=roomStorage.setItem.bind(roomStorage);
      roomStorage.setItem=(k,v)=>{
        if(k==='dotroom'){roomStorage.setItem=write;throw Error('Test write failure')}
        return write(k,v);
      };
    });
    await tap('bagPlaceConfirm');assert.ok(await page.locator('#scanPlaced').isHidden());
    assert.deepEqual(await items(),[]);await tap('bagPlaceConfirm');
    await page.locator('#scanPlaced:visible').waitFor();
    assert.equal(await page.locator('#notice').textContent(),'');
    assert.match(await page.locator('#placedDetail').innerText(),/1개/);
    assert.ok((await page.locator('#roomContext').innerText()).includes('NEW'));
    assert.equal(await page.locator('#placedMarker').innerText(),'TV');
    await verifyFrame('C03',['view','placedMarker','scanPlacedTitle','placedEdit','placedNext']);
    assert.equal((await items()).length,1);
    await tap('placedNext');
    await page.getByRole('dialog',{name:'영화 보기 상세'}).waitFor();
    await page.evaluate(()=>roomStorage.whenSynced());await page.reload();
    assert.ok(await page.locator('#scanPlaced').isHidden());
    const placed=await items();
    await scan('D646GBB071','냉장고');await tap('placeCollected');await tap('bagPlaceConfirm');
    assert.equal((await items('catalog:fridge:D646GBB071')).length,1);
    await tap('placedEdit');await tap('remove');
    assert.equal((await items('catalog:fridge:D646GBB071')).length,0);
    assert.deepEqual((await items()).map(o=>o.id),[placed[0].id]);
    await page.evaluate(()=>roomStorage.whenSynced());await page.reload();
    await page.locator('body.personal-browse').waitFor();
    assert.deepEqual((await items()).map(o=>o.id),[placed[0].id]);
    assert.deepEqual(errors,[]);
    console.log('PASS C03/C04',width,height,'cancel, camera, retry, routine, exact placed copy, reload');
  }finally{await page.close()}
}
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{for(const [w,h] of [[320,568],[360,780],[390,844]])await inspect(browser,base,w,h)}
  finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
