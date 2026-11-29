const assert=require('node:assert/strict');
const path=require('node:path');
const { chromium }=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

async function check(browser,base,width,height,space){
  const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
  const tap=name=>page.getByRole('button',{name,exact:true}).tap();
  try{
    await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'thinq',devices:[
      {id:'living-tv',name:'거실 TV',category:'TV',modelCode:'55LX1QKNA'}
    ]}}));
    await join(page,base,'edit-'+space+'-'+width);
    await page.goto(base+'/editor?app=thinq&space='+space);
    await tap('배치 편집');
    await page.locator('#rooms [data-room=B]').tap();
    if(space==='my')await page.locator('[data-unit="living-tv"]').tap();
    else{
      await page.locator('#categories [data-cat="가구"]').tap();
      await page.locator('#products [data-key=bed]').tap();
    }
    await tap('오른쪽 90도 회전');
    await page.locator('#placementShop').tap();
    await page.locator('#decorShop:modal [data-shop=finish]').tap();
    assert.ok(await page.locator('#shopGallery li').count()>0);
    await tap('상점 닫기');
    assert.ok(await page.locator('#flip').isVisible());
    await tap('인벤토리');
    assert.equal(await page.locator('#bagFilters [data-bag=appliance]').getAttribute('aria-pressed'),'true');
    await tap('인벤토리 닫기');
    const box=id=>page.locator(id).boundingBox();
    const view=await box('#view'),rotate=await box('#flip'),undo=await box('#undo'),footer=await box('#placementFooter');
    const heading=page.locator('#editHeading');
    assert.ok(await heading.evaluate(el=>el.offsetWidth<=el.parentElement.clientWidth));
    assert.ok(view.width>=width*.74 && view.height>=145);
    assert.ok(rotate.y>=view.y+view.height && Math.abs(rotate.y-undo.y)<3);
    const tabs=await box('.thinq-footer');
    assert.ok(footer.y>=view.y+view.height && footer.y+footer.height<=tabs.y);
    assert.ok(footer.x+footer.width<=(await box('#roomSide')).x+2);
    if(process.env.PLACEMENT_SHOTS)await page.screenshot({path:path.join(process.env.PLACEMENT_SHOTS,'B03-'+space+'-'+width+'.png')});
    const key=space==='my'?'lg-miniroom.dot.my.thinq':'dotroom';
    const state=()=>page.evaluate(k=>JSON.parse(roomStorage.getItem(k)).layouts.B,key);
    const arranged=await state();
    await page.locator('#placementSave').tap();
    await page.locator('.personal-browse').waitFor();
    await page.evaluate(()=>roomStorage.whenSynced());
    await page.reload();await tap('배치 편집');
    assert.deepEqual(await state(),arranged);
    await tap('방으로 돌아가기');
    assert.ok(await page.locator('#placementFooter').isHidden());
    console.log('PASS B03',space,width,height);
  }finally{await page.close()}
}
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{for(const [width,height] of [[320,568],[360,780],[390,844]])for(const space of ['my','dream'])await check(browser,base,width,height,space)}
  finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
