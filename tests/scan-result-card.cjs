const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  const modelCode='D646GBB071',key='catalog:fridge:'+modelCode;
  const item={id:key,category:'냉장고',modelCode,displayName:'LG 냉장고 '+modelCode};
  const resultUrl=base+'/editor?'+new URLSearchParams({app:'thinq',space:'dream',camera:'collect',lgcam:'registered',lgcam_item:JSON.stringify(item)});
  try{
    for(const [width,height] of [[320,568],[360,780],[390,844]]){
      const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
      try{
        const errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        const result=page.locator('#library:modal .scan-choice');
        await join(page,base,'scan-card-'+width);
        await page.goto(resultUrl);await result.waitFor();
        assert.equal(await result.locator('#scanBadge').innerText(),'NEW!');
        assert.match(await result.locator('#collectedName').innerText(),/Fit & Max.*컨버터블 드로어/);
        assert.ok(!(await result.locator('#collectedName').innerText()).includes(modelCode));
        assert.equal(await result.locator('#collectedUse').innerText(),modelCode);
        assert.equal(await result.locator('#scanFamily').innerText(),'냉장고');
        await page.evaluate(()=>document.fonts.ready);
        const boxes=await Promise.all(['.scan-art','#collectedName','#collectedUse','.scan-tags','#placeCollected','#keepScanned','#correctScan'].map(sel=>result.locator(sel).boundingBox()));
        for(const [i,b] of boxes.entries()){
          assert.ok(b.x>=0&&b.x+b.width<=width+1&&b.y>=0&&b.y+b.height<=height+1,'visible field '+i);
          if(i)assert.ok(b.y>=boxes[i-1].y+boxes[i-1].height-1,'field order '+i);
        }
        assert.ok(await result.evaluate(el=>el.scrollWidth<=el.clientWidth));
        if(process.env.SCAN_SHOTS)await page.screenshot({path:path.join(process.env.SCAN_SHOTS,'C02-'+width+'.png')});
        const collection=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.state')||'{}').collection||[]);
        const layout=()=>page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts);
        const before=await layout();
        await page.getByRole('button',{name:'촬영 결과 닫기'}).tap();assert.deepEqual(await collection(),[]);assert.deepEqual(await layout(),before);
        await page.reload();assert.ok(await result.isHidden());
        await page.goto(resultUrl);await result.locator('#keepScanned').tap();
        await page.locator('#scanStored:modal').waitFor();
        assert.match(await page.locator('#storedName').innerText(),/Fit & Max/);
        assert.equal(await page.locator('#storedBadge').innerText(),'NEW');
        await page.evaluate(()=>document.fonts.ready);
        if(process.env.SCAN_SHOTS)await page.screenshot({animations:'disabled',path:path.join(process.env.SCAN_SHOTS,'C04-stored-'+width+'.png')});
        await page.locator('#storedBook').tap();
        await page.locator('html[data-inventory-entry] #routineBag[open] [data-item="'+key+'"]').waitFor();
        assert.deepEqual(await collection(),[key]);assert.deepEqual(await layout(),before);
        await page.goto(resultUrl);assert.equal(await result.locator('#scanBadge').innerText(),'이미 수집');
        await result.locator('#placeCollected').tap();await page.locator('#bagPlaceConfirm').tap();await page.locator('#scanPlaced').waitFor();
        assert.match(await page.locator('#placedDetail').innerText(),/연결된 루틴은 아직/);
        await page.locator('#placedNext').tap();
        await page.locator('html[data-inventory-entry] #routineBag[open] [data-item="'+key+'"]').waitFor();
        await page.evaluate(()=>roomStorage.whenSynced());
        await page.reload();await page.locator('body.personal-browse').waitFor();assert.deepEqual(await collection(),[key]);
        assert.equal(Object.values(await layout()).flat().filter(o=>o.k===key).length,1);
        assert.deepEqual(errors,[]);
        console.log('PASS C02',width,height,'long catalog title, model, new/owned, cancel, store, place and reload');
      }finally{await page.close()}
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
