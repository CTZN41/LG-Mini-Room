const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

async function inspect(browser,base,width,height){
  const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
  page.setDefaultTimeout(7000);
  const modelCode='55LX1QKNA',key='catalog:tv:'+modelCode;
  const scan=()=>page.goto(base+'/editor?'+new URLSearchParams({space:'dream',app:'thinq',camera:'collect',lgcam:'registered',
    lgcam_item:JSON.stringify({id:key,category:'TV',modelCode,displayName:'포제 TV'})}));
  const tap=id=>page.locator('#'+id).tap();
  const items=()=>page.evaluate(k=>Object.values(JSON.parse(roomStorage.getItem('dotroom')).layouts).flat().filter(o=>o.k===k),key);
  async function verifyFrame(screen,ids){
    const bounds=await Promise.all(ids.map(id=>page.locator('#'+id).boundingBox()));
    for(const b of bounds)assert.ok(b&&b.x>=0&&b.y>=0&&b.x+b.width<=width+1&&b.y+b.height<=height+1,screen+' fits at '+width);
    if(process.env.SCAN_SHOTS)await page.screenshot({path:path.join(process.env.SCAN_SHOTS,screen+'-'+width+'.png')});
  }
  try{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await join(page,base,'receipts-'+width);
    await scan();await tap('placeCollected');
    assert.deepEqual(await items(),[]);
    await tap('bagPlaceCancel');
    assert.match(await page.locator('#storedDetail').innerText(),/취소/);
    assert.equal(await page.locator('#storedBadge').innerText(),'NEW');
    await verifyFrame('C04',['storedName','storedBook','storedScan']);
    assert.deepEqual(await items(),[]);
    await page.route('https://lg-camera-lab.pages.dev/scan?**',r=>r.fulfill({body:'Camera'}));
    await tap('storedScan');await page.waitForURL('https://lg-camera-lab.pages.dev/scan?**');
    assert.equal(new URL(new URL(page.url()).searchParams.get('returnTo')).origin,base);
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
    assert.ok(!(await page.locator('#roomContext').innerText()).includes('NEW'));
    assert.equal(await page.locator('#placedMarker').innerText(),'TV');
    await verifyFrame('C03',['view','placedMarker','scanPlacedTitle','placedEdit','placedNext']);
    assert.equal((await items()).length,1);
    await tap('placedNext');
    await page.getByRole('dialog',{name:'영화 보기 상세'}).waitFor();
    await page.evaluate(()=>roomStorage.whenSynced());await page.reload();
    assert.ok(await page.locator('#scanPlaced').isHidden());
    await scan();await tap('placeCollected');await tap('bagPlaceConfirm');
    const placed=await items();assert.equal(placed.length,2);
    await tap('placedEdit');await tap('remove');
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
