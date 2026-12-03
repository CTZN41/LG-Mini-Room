const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async(base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);
  try{
    const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(12000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const join=await page.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{
      name:'가구',nickname:'가구',username:'furniture-colors',password:'123456'}});
    assert.ok(join.ok());
    const {id}=await join.json();
    db.prepare("INSERT INTO rewards VALUES(?,'tutorial','fixture',1000,0,?)").run(id,Date.now());
    const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
    const start=await wallet();
    const rejected=await page.request.post(base+'/api/members/trade',{headers:{'X-Miniroom':'1'},data:{
      owner:id,ticket:require('node:crypto').randomUUID(),kind:'buy',item:'art_01a_mint'}});
    assert.equal(rejected.status(),409);assert.equal(await wallet(),start);
    const open=async(space='dream')=>{
      await page.goto(base+'/editor?space='+space+'&app=thinq&homeAction=shop');
      await page.locator('#decorShop[open]').waitFor();
    };
    const row=key=>page.locator('#shopGallery [data-sku="'+key+'"] button');
    await open();await page.locator('#shopFilter').selectOption('소파');
    assert.equal(await page.locator('#shopGallery li').count(),3);
    const sofa='art_01a';
    await row(sofa).tap();await page.locator('#shopSubmit').tap();
    await row(sofa).filter({hasText:'방에 놓기'}).waitFor();
    assert.equal(await wallet(),start-150);
    const place=async(color,save=true)=>{
      await row(sofa).tap();const select=page.locator('#placementVariant');
      assert.equal(await select.locator('option').count(),4);
      await select.selectOption(color);
      await page.locator(save?'#bagPlaceConfirm':'#bagPlaceCancel').tap();
      await page.locator('#bagPlacement').waitFor({state:'hidden'});
      await page.locator('#overviewEdit').tap();
      await page.evaluate(()=>roomStorage.whenSynced());
    };
    await place('mint');await open();await place('navy');
    await open();await place('charcoal',false);
    const room=async(space)=>(await (await page.request.get(base+'/api/members/room?id='+id+'&space='+space)).json());
    assert.deepEqual((await room('dream')).items.filter(o=>o.k===sofa).map(o=>o.variant),['mint','navy']);
    await open('my');await place('charcoal');
    assert.deepEqual((await room('my')).items.filter(o=>o.k===sofa).map(o=>o.variant),['charcoal']);
    assert.equal(await wallet(),start-150);
    await open();
    const different=await page.evaluate(()=>{
      const pose={k:'art_01a',x:10,y:10,f:0,turn:0,e:0};
      const image=color=>DotScene.place('A','pink',{...pose,variant:color}).s.im.toDataURL();
      return image('mint')!==image('navy');
    });assert.ok(different);
    await page.locator('[data-shop=finish]').tap();await page.locator('#shopFilter').selectOption('벽지');
    assert.equal(await page.locator('#shopGallery li').count(),3);
    const key='art_09c';
    await row(key).tap();await page.locator('#shopSubmit').tap();await row(key).filter({hasText:'마감 적용'}).tap();
    await page.locator('#finishVariant').selectOption('green');await page.locator('#finishApply').tap();
    await page.evaluate(()=>roomStorage.whenSynced());
    assert.deepEqual((await room('dream')).finishes['벽지'],{sku:key,variant:'green'});
    assert.deepEqual((await room('my')).finishes,{});
    assert.equal(await wallet(),start-280);
    await open();await page.locator('#decorShop .close').tap();
    const pixelsChanged=await page.evaluate(()=>{
      const render=()=>{const source=DotScene.bg('A','pink'),c=document.createElement('canvas');
        c.width=source.width;c.height=source.height;
        DotScene.paint(c.getContext('2d'),'A','pink',[],null,null,false,true,true);return c.toDataURL()};
      const decorated=render();DotScene.setFinishes('A',{});return decorated!==render();
    });
    assert.ok(pixelsChanged,'wallpaper must draw on the room after reload');
    assert.equal(db.prepare('SELECT count(*) AS n FROM decor_owned WHERE owner=?').get(id).n,2);
    assert.deepEqual(errors,[]);
    console.log('PASS 360×780 shop filters, one purchase, two independent colors, cancel, both rooms, wallpaper, saved room API and balance');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
