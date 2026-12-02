const assert=require('node:assert/strict');
const sharp=require('sharp');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const capture=require('./support/capture-appliance.cjs');

withServer(async base=>{
  const {makeCardPhoto}=await import('../catalog-preview.mjs');
  // A dark frame around a white appliance face: the backdrop goes, the face stays.
  const data=Buffer.alloc(64*64*3,255);
  for(let y=8;y<56;y++)for(let x=16;x<48;x++){
    if(y===8||y===55||x===16||x===47)data.fill(35,(64*y+x)*3,(64*y+x)*3+3);
  }
  const input=await sharp(data,{raw:{width:64,height:64,channels:3}}).png().toBuffer();
  const {data:pixels,info}=await sharp(await makeCardPhoto(input)).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  assert.equal(pixels[3],0);assert.equal(pixels[4*(Math.floor(info.height/2)*info.width+Math.floor(info.width/2))+3],255);

  const product=await (await fetch(base+'/api/catalog/scan?code=27U411A')).json();
  const original=await fetch(base+'/api/catalog/photo?id='+product.id);
  const cardUrl=original.url+'&size=card',card=await fetch(cardUrl);
  const originalBytes=Buffer.from(await original.arrayBuffer()), cardBytes=Buffer.from(await card.arrayBuffer());
  const meta=await sharp(cardBytes).metadata();
  assert.ok(meta.width<=480 && meta.height<=480);assert.ok(!(await sharp(cardBytes).stats()).isOpaque);
  assert.ok(cardBytes.length<originalBytes.length);
  const byModel=await fetch(base+'/api/catalog/photo?'+new URLSearchParams({model:'27U411A',category:'모니터',size:'card'}));
  assert.deepEqual(Buffer.from(await byModel.arrayBuffer()),cardBytes);
  assert.equal((await fetch(cardUrl,{headers:{'If-None-Match':card.headers.get('etag')}})).status,304);
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[390,844]]){
      const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true});
      await page.goto(base+'/editor?space=dream');
      await page.waitForFunction(()=>ProductCatalog.matchModel('모니터','27U411A') && DotScene.bg('A','pink'));
      await capture(page,{id:'27U411A',category:'모니터',modelCode:'27U411A',displayName:'LG PC 모니터 FHD'});
      const picture=page.locator('#collectedPhoto');
      await picture.waitFor({state:'visible'});
      assert.match(await picture.getAttribute('src'),/size=card/);
      const box=await picture.boundingBox(),art=await page.locator('.scan-art').boundingBox(),title=await page.locator('#collectedName').boundingBox();
      const badge=await page.locator('#scanBadge').boundingBox();assert.ok(box.y>=badge.y+badge.height-1);
      assert.ok(box.y>=art.y-1 && box.y+box.height<=art.y+art.height+1 && title.y>=art.y+art.height-1);
      await page.close();
    }
  }finally{await browser.close()}
  console.log('PASS transparent border, intact white face, smaller WebP, cache, both photo URLs and scan title bounds');
}).catch(error=>{console.error(error);process.exitCode=1});
