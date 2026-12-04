// Materialize the same sprites and attachment points used by the room editor.
const {chromium}=require('playwright');
const {DatabaseSync}=require('node:sqlite');
const {resolve}=require('node:path');
const {gzipSync}=require('node:zlib');
const {writeFileSync}=require('node:fs');
const {createHash}=require('node:crypto');
const sharp=require('sharp');
const withServer=require('../tests/member-server.cjs');

async function build(source,destination){
  process.env.MINIROOM_CATALOG_DB=resolve(source);
  const db=new DatabaseSync(process.env.MINIROOM_CATALOG_DB,{readOnly:true});
  let models;
  try {
    const reviewed=db.prepare("SELECT 1 FROM sqlite_schema WHERE name='reviewed_product_art'").get();
    models=db.prepare(`SELECT category,model_name FROM products p
      ${reviewed?'WHERE NOT EXISTS(SELECT 1 FROM reviewed_product_art a WHERE a.product_id=p.product_id)':''}
      GROUP BY category,model_name ORDER BY category,model_name`).all();
  } finally { db.close(); }
  await withServer(async origin=>{
    const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'});
    try {
      const page=await browser.newPage();
      await page.route('**/__sprite_build',r=>r.fulfill({contentType:'text/html',body:'<!doctype html>'}));
      await page.goto(origin+'/__sprite_build');
      for(const file of ['dot-assets','purifier-profiles','catalog-art','product-catalog','shop-catalog','room-expansion','dot-scene'])
        await page.addScriptTag({url:origin+'/'+file+'.js'});
      const pack=await page.evaluate(async models=>{
        await Promise.all([ProductCatalog.loadModels(),ProductCatalog.loadBodies(),DotScene.load([])]);
        const sprites=[],ids=new Map(),entries=[];
        for(const {category,model_name:model} of models){
          const key=ProductCatalog.matchModel(category,model);
          const item=ProductCatalog.restore(DotScene.products,key);
          if(!item)throw Error('No catalog sprite: '+category+' '+model);
          const views={};
          for(const part of (item.hasDock?['','station','mobile']:[''])){
            for(const [direction,turn] of [['front',0],['rear',2]]){
              const pose={k:key,turn,robotPart:part};
              const s=DotScene.catalogSprite(pose,'pink');
              const lime=DotScene.catalogSprite(pose,'lime');
              if(lime!==s && lime.im.toDataURL()!==s.im.toDataURL())throw Error('Unmapped theme variant: '+model);
              if(!ids.has(s)){
                const meta={};
                for(const name of ['w','h','ax','ay','heightPx','mistOutlet','outlet','perch','drumCenter','doorEdge','lid','screen','glass','base'])
                  if(s[name]!=null)meta[name]=s[name];
                ids.set(s,sprites.length);sprites.push({meta,png:s.im.toDataURL('image/png').split(',')[1]});
              }
              views[[part,direction].filter(Boolean).join('-')]=ids.get(s);
            }
          }
          entries.push([category,model,views]);
        }
        return {sprites,entries};
      },models);
      const images={},frames=[];
      for(const {meta,png} of pack.sprites){
        const bytes=await sharp(Buffer.from(png,'base64')).png({compressionLevel:9,adaptiveFiltering:true}).toBuffer();
        const hash=createHash('sha256').update(bytes).digest('hex');
        images[hash]=bytes.toString('base64');frames.push([hash,meta]);
      }
      writeFileSync(destination,gzipSync(JSON.stringify({version:1,images,frames,entries:pack.entries}),{level:9}));
      console.log('Models:',models.length,'Distinct PNGs:',Object.keys(images).length);
    }finally{await browser.close();}
  });
}
if(process.argv.length!==4)throw Error('Usage: node scripts/build-product-sprites.cjs SOURCE_CATALOG OUTPUT.pack.gz');
build(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1;});
