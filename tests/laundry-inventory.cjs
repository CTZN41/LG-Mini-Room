// Only the scanner and the ThinQ device feed are simulated. All catalog and room calls use the app.
const assert=require('node:assert/strict');
const {mkdir}=require('node:fs/promises');
const path=require('node:path');
const {chromium}=require('playwright');
const capture=require('./support/capture-appliance.cjs');
const {tapPlacement}=require('./catalog-phase-five.cjs');
const base=process.argv[2]||'http://127.0.0.1:4173';
const previous=process.env.LAUNDRY_PREVIOUS_URL;
const evidence=process.env.LAUNDRY_SCREENSHOTS;
const models=[['FG19WNR','세탁기'],['W20EGZ','워시타워'],['FC2521EQ6C','워시콤보'],['RG19WN','건조기']];
const dream='/editor?space=dream';
const category=type=>type==='건조기'?type:'세탁기';
async function captureModel(page,i){
  const [code,type]=models[i];
  await capture(page,{id:'label',modelCode:code,displayName:code,category:category(type),fullCode:''});
}
async function storeModel(page,i,check=true){
  await captureModel(page,i);
  await page.locator('#keepScanned').tap();
  if(check)assert.ok((await page.locator('#storedFamily').innerText()).endsWith(models[i][1]));
}
async function placed(page,code){
  return page.evaluate(code=>{
    const state=JSON.parse(localStorage.dotroom);
    return state.layouts[state.room].find(o=>o.k===ProductCatalog.matchModel('세탁기',code));
  },code);
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const opts={viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'};
    const page=await browser.newPage(opts);

    const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
    const saved=async name=>{if(evidence){await mkdir(evidence,{recursive:true});await page.screenshot({path:path.join(evidence,name+'.png')})}};
    const devices=models.map(([code,type])=>({id:'laundry-'+code,category:category(type),modelCode:code,name:type}));
    await page.route('**/api/my-appliances',route=>route.fulfill({json:{mode:'thinq',devices}}));
    // Build genuine legacy storage with the prior release when verifying an upgrade.
    const old=previous||base;
    for(const i of [0,1,3]){
      await page.goto(old+dream);await storeModel(page,i,false);
    }
    await page.locator('#storedBook').tap();
    await page.goto(old+dream);
    const legacyGroup=page.locator('#roomListItems').getByRole('button',{name:previous?'세탁기':'워시타워',exact:true});
    await legacyGroup.tap();
    const towerKey=await page.evaluate(()=>ProductCatalog.matchModel('세탁기','W20EGZ'));
    await page.locator('#bagItems [data-item="'+towerKey+'"] .bag-unit').tap();
    await page.getByRole('button',{name:'여기에 놓기',exact:true}).tap();
    await page.locator('#overviewEdit').tap();
    await page.locator('body.personal-browse').waitFor();
    const original=await placed(page,'W20EGZ');assert.ok(original);
    // Saving a placement keeps overview open. Return to the room before scanning again.
    if(await page.locator('body.room-overview').count()){
      await page.locator('#overview').tap();
      await page.locator('body.room-overview').waitFor({state:'detached'});
    }
    if(previous){
      const storage=await page.evaluate(()=>Object.fromEntries(Object.entries(localStorage)));
      await page.goto(base+dream);
      await page.evaluate(storage=>{for(const [k,v] of Object.entries(storage))localStorage.setItem(k,v)},storage);
    }
    await page.goto(base+dream);await page.locator('#scanDream').waitFor();
    assert.deepEqual(await placed(page,'W20EGZ'),original);
    await page.locator('body.personal-browse').waitFor();
    await page.locator('#roomListItems').getByRole('button',{name:'워시타워',exact:true}).waitFor();
    await storeModel(page,2);
    await page.locator('#storedBook').tap();
    assert.equal(await page.locator('#bagGroupTitle').innerText(),'워시콤보');
    await page.locator('#bagGroupBack').tap();
    const groups=page.locator('#bagItems [data-family]');
    assert.deepEqual((await groups.evaluateAll(nodes=>nodes.map(n=>n.dataset.family))).filter(type=>models.some(m=>m[1]===type)).sort(),models.map(m=>m[1]).sort());
    await saved('groups');
    for(const [code,type] of models){
      await page.locator('#bagItems [data-family="'+type+'"]').tap();
      const key=await page.evaluate(([type,code])=>ProductCatalog.matchModel(type,code),[category(type),code]);
      const items=page.locator('#bagItems [data-item]');
      assert.deepEqual(await items.evaluateAll(nodes=>nodes.map(n=>n.dataset.item)),[key]);
      assert.equal(await items.locator('.bag-quantity').innerText(),'×1');
      if(type==='워시타워'||type==='워시콤보')await saved(type==='워시타워'?'tower':'combo');
      await page.locator('#bagGroupBack').tap();
    }
    await page.locator('#bagItems [data-family="워시콤보"]').tap();
    await page.locator('#bagItems .bag-unit').tap();
    await page.getByRole('button',{name:'여기에 놓기',exact:true}).tap();
    const combo=await placed(page,'FC2521EQ6C');assert.ok(combo);
    await page.locator('#overviewEdit').tap();await page.locator('body.personal-browse').waitFor();
    await page.goto(base+dream);await page.locator('#roomListItems button').first().waitFor({state:'attached'});
    await page.reload();await page.locator('#roomListItems button').first().waitFor({state:'attached'});assert.deepEqual(await placed(page,'FC2521EQ6C'),combo);
    if(await page.locator('#overviewEdit').innerText()==='배치 편집')await page.locator('#overviewEdit').tap();
    assert.equal(await page.locator('#products [data-key="'+combo.k+'"] small').first().innerText(),'워시콤보');
    await tapPlacement(page,combo.id);await page.locator('#remove').tap();
    assert.equal(await placed(page,'FC2521EQ6C'),undefined);
    await page.locator('#overviewEdit').tap();
    await page.goto(base+'/inventory?space=dream');
    await page.locator('#bagItems [data-family="워시콤보"]').tap();
    assert.equal(await page.locator('#bagItems [data-item]').count(),1);
    await page.goto(base+'/inventory?space=my');
    await page.locator('#applianceScope [data-scope="my"]').tap();
    for(const [,type] of models)await page.locator('#bagItems [data-family="'+type+'"]').waitFor();
    // A device removed from the ThinQ test feed disappears only from My Room.
    devices.splice(1,1);await page.goto(base+'/inventory?space=my');
    await page.locator('#applianceScope [data-scope="my"]').tap();
    await page.locator('#bagItems [data-family="워시콤보"]').waitFor();
    assert.equal(await page.locator('#bagItems [data-family="워시타워"]').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS 390×844 four separate groups, quantities, collection, placement, reload, storage and ThinQ scope'+(previous?', migration from previous release':''));
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
