const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

async function main(){
  const {installSprites}=await import('../scripts/install-product-sprites.mjs');
  const {ensureSpriteStore}=await import('../catalog-sprites.mjs');
  const legacy=new DatabaseSync(':memory:');
  legacy.exec("CREATE TABLE products(product_id INTEGER PRIMARY KEY); INSERT INTO products VALUES (1); CREATE TABLE reviewed_product_art(product_id INTEGER PRIMARY KEY,receipt TEXT,png BLOB); INSERT INTO reviewed_product_art VALUES(1,'keep',x'0102')");
  ensureSpriteStore(legacy);ensureSpriteStore(legacy);
  assert.equal(legacy.prepare('SELECT hex(png) value FROM reviewed_product_art').get().value,'0102');
  legacy.prepare("UPDATE reviewed_product_art SET png=x'0304' WHERE receipt='keep'").run();
  assert.equal(legacy.prepare('SELECT hex(png) value FROM catalog_sprite_images').get().value,'0304');
  legacy.close();

  const path=process.env.MINIROOM_CATALOG_DB||'data/lg_appliances.db';
  const counts=installSprites(path);
  assert.deepEqual(installSprites(path),counts);
  const db=new DatabaseSync(path,{readOnly:true});
  assert.equal(counts.products,db.prepare('SELECT count(*) n FROM products').get().n);
  for(const r of db.prepare('SELECT DISTINCT meta,png FROM catalog_sprite_views JOIN catalog_sprite_images USING(asset) WHERE receipt IS NULL').iterate()){
    const b=Buffer.from(r.png),m=JSON.parse(r.meta);
    assert.equal(b.readUInt32BE(16),m.w);assert.equal(b.readUInt32BE(20),m.h);
  }
  // Reinstalling the generic pack must not lose reviewed fronts, rear views or interactions.
  const art=db.prepare('SELECT product_id,view,receipt,meta FROM catalog_sprite_views WHERE product_id=? AND view=?');
  assert.deepEqual(db.prepare("SELECT product_id FROM products WHERE model_name='M876GBB472'").all().map(row=>row.product_id),[1263]);
  assert.deepEqual(JSON.parse(art.get(1263,'front').meta).doorEdge,[5,57]);
  assert.ok(art.get(1263,'rear'));
  for(const [id,model] of [[300106,'32GN650'],[300121,'WT5480CW'],[300124,'FQ17D7DWAN']]){
    assert.equal(art.get(id,'front').receipt,'ai:'+model);
    assert.ok(art.get(id,'rear'),model);
  }
  const ac=art.get(101043,'front');
  assert.equal(ac.receipt,'ai:SQ09EJ1WAN');
  assert.equal(JSON.parse(ac.meta).manualInteraction,true);
  assert.deepEqual(JSON.parse(ac.meta).outlet,[48,25]);
  assert.ok(art.get(101043,'rear'));
  assert.equal(art.get(300127,'front'),undefined);
  assert.ok(JSON.parse(art.get(300126,'front').meta).glass);
  db.close();
  await withServer(async origin=>{
    const browser=await chromium.launch({channel:'chrome'});
    try{
      const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
      await page.route('**/__sprite_test',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}));
      await page.goto(origin+'/__sprite_test');
      for(const name of ['dot-assets','purifier-profiles','catalog-art','product-catalog','shop-catalog','room-expansion','dot-scene'])
        await page.addScriptTag({url:origin+'/'+name+'.js'});
      const sizes=await page.evaluate(async()=>{
        await Promise.all([ProductCatalog.loadModels(),ProductCatalog.loadBodies(),DotScene.load(['A'])]);
        if(!ProductCatalog.storedSprites())throw Error('store not advertised');
        const ac=ProductCatalog.matchModel('에어컨','SQ09EJ1WAN');
        ProductCatalog.restore(DotScene.products,ac);
        const unit=DotScene.place('A','pink',{k:ac,x:0,y:0,e:0,f:0,turn:0}).s;
        if(!unit.reviewed || !unit.outlet || unit.outlet[0]<0 || unit.outlet[0]>=unit.w ||
           unit.outlet[1]<0 || unit.outlet[1]>=unit.h)throw Error('Missing wall AC reviewed outlet');
        const sizes={};
        for(const [category,model] of [['냉장고','M876GBB472'],['모니터','27GS60QC'],['모니터','32GS60QC'],['세탁기','WL2521WDUR'],['에어컨','FQ17ET1BCN'],['에어컨','FQ17ET1HCN'],['로봇청소기','R560BL1']]){
          const k=ProductCatalog.matchModel(category,model);ProductCatalog.restore(DotScene.products,k);
          for(const turn of [0,2]){
            const pose={k,x:0,y:0,e:0,f:0,turn};
            const base=DotScene.catalogSprite(pose,'pink');
            let shown=DotScene.place('A','pink',pose).s;
            for(let i=0;i<100 && shown===base;i++){
              await new Promise(r=>setTimeout(r,20));shown=DotScene.place('A','pink',pose).s;
            }
            if(shown===base)throw Error('PNG did not replace fallback: '+model);
            // The full catalog used for export has original photographs. The dev catalog
            // substitutes previews, so compare visible pixels with the delivered PNG.
            const response=await fetch('/api/catalog/sprite?'+new URLSearchParams({category,model,view:turn?'rear':'front'}));
            const meta=JSON.parse(response.headers.get('X-Sprite-Meta'));
            const original=await createImageBitmap(await response.blob());
            const c=document.createElement('canvas');c.width=original.width;c.height=original.height;
            c.getContext('2d').drawImage(original,0,0);original.close();
            if(c.toDataURL()!==shown.im.toDataURL()||meta.ax!==shown.ax||meta.ay!==shown.ay)throw Error('Changed PNG or anchor: '+model);
            if(model==='M876GBB472' && !turn && (shown.doorEdge?.[0]!==5 || shown.doorEdge[1]!==57))throw Error('Changed fridge door position');
            sizes[model]=[shown.w,shown.h];
          }
        }
        return sizes;
      });
      assert.ok(sizes['32GS60QC'][0]>sizes['27GS60QC'][0]);
      const get=async model=>fetch(origin+'/api/catalog/sprite?'+new URLSearchParams({category:'에어컨',model}));
      assert.notEqual((await get('FQ17ET1BCN')).headers.get('etag'),(await get('FQ17ET1HCN')).headers.get('etag'));
      console.log('PASS stored PNGs, model size and finish, front/rear, anchors, idempotent install, AI compatibility',counts,sizes);
    }finally{await browser.close();}
  });
}
main().catch(e=>{console.error(e);process.exitCode=1;});
