const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const tables=['bedside_bamboo','bedside_steel'];
withServer(async(base,file)=>{
  const db=new DatabaseSync(file);
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const join=await page.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{
      name:'테이블',nickname:'테이블',username:'table-shop',password:'123456',completedIntro:true}});
    const {id}=await join.json();
    db.prepare("INSERT INTO rewards VALUES(?,'tutorial','fixture',1000,0,?)").run(id,Date.now());
    await page.goto(base+'/shop?app=thinq');
    await page.locator('#decorShop[open]:not([aria-busy])').waitFor();
    await page.locator('#shopFilter').tap();
    await page.getByRole('checkbox',{name:'테이블',exact:true}).tap();
    await page.locator('#shopFilterApply').tap();
    const gallery=page.locator('#shopGallery [data-sku]');
    assert.deepEqual(await gallery.evaluateAll(rows=>rows.map(r=>r.dataset.sku)),tables);
    if(process.env.BEDSIDE_SHOTS)await page.screenshot({path:process.env.BEDSIDE_SHOTS+'/shop.png'});
    const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
    const start=await wallet();
    for(const k of tables){
      await page.locator('#shopGallery [data-sku="'+k+'"] button').tap();
      await page.locator('#shopSubmit').tap();
      await page.locator('#shopNotice').filter({hasText:'구매했어요'}).waitFor();
    }
    assert.equal(await wallet(),start-300);
    await page.evaluate(keys=>{
      const M=DotScene,lampKey='catalog:light:GKW-MD082';
      ProductCatalog.restore(M.products,lampKey);
      for(const k of keys)for(let turn=0;turn<4;turn++){
        const bed={id:1,k:'art_05a',x:20,y:10,f:0,turn:0,e:0};
        const table={id:2,k,x:20+M.dims(bed).w,y:10,turn,f:turn%2,e:0};
        const lamp={id:3,k:lampKey,x:table.x+2,y:table.y+2,f:0,e:0};
        if(M.placementBlocker(table,[bed],'A'))throw Error('Cannot place next to bed '+k);
        if(!M.placementBlocker({...table,x:table.x-2},[bed],'A'))throw Error('Missing collision '+k);
        const items=[bed,table,lamp];
        if(!M.settleOnFurniture('A',lamp,items)||!M.restingOn('A',table,items).includes(lamp)
          ||lamp.e!==(k==='bedside_bamboo'?10:8)||M.placementBlocker(lamp,items,'A'))throw Error('Lamp support '+k);
      }
    },tables);
    for(const [i,k] of tables.entries()){
      const space=i===0?'my':'dream';
      await page.goto(base+'/inventory?app=thinq&space='+space);
      await page.locator('html[data-inventory-entry=ready] #routineBag[open] [data-bag=furniture]').tap();
      await page.locator('#bagItems [data-item="'+k+'"] button').tap();
      await page.locator('#bagPlaceConfirm').tap();
      await page.locator('#overviewEdit').tap();
      await page.locator('body.room-overview:not(.personal-edit) #overviewEdit').waitFor();
      await page.evaluate(()=>roomStorage.whenSynced());
      const room=await (await page.request.get(base+'/api/members/room?id='+id+'&space='+space)).json();
      const item=room.items.find(o=>o.k===k);
      assert.ok(item,'saved '+space+' '+k);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS table filter, purchase, bed adjacency, lamp support, My/Dream inventory placement and saves');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
