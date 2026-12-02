const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const withServer = require('./member-server.cjs');
const capture = require('./support/capture-appliance.cjs');
const review = require('../data/monitor-photo-review.json');

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/editor?space=dream&room=A');
    await page.waitForFunction(()=>ProductCatalog.matchModel('모니터','27GS60QC') && DotScene.bg('A','pink'));
    const codes = Object.keys(review).filter(k=>review[k].decision==='ok');
    const info = await page.evaluate(codes => {
      const bodies = new Set();
      const size = {};
      function bounds(canvas) {
        const {width,height}=canvas;
        const pixels=canvas.getContext('2d').getImageData(0,0,width,height).data;
        let left=width,right=-1,top=height,bottom=-1;
        for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(pixels[(y*width+x)*4+3]){
          left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        }
        return [right-left+1,bottom-top+1];
      }
      for(const model of codes){
        const k=ProductCatalog.matchModel('모니터',model);
        const item=ProductCatalog.restore(DotScene.products,k);
        if(!item?.displayInches || item.spriteKey==='db_monitor')throw Error(model+' missing art');
        bodies.add(item.spriteKey);
        const placed={id:1,k,x:18,y:9,e:0,artVersion:1};
        const art=[];
        for(let turn=0;turn<4;turn++){
          const {s}=DotScene.place('A','pink',{...placed,turn,f:turn%2});
          const canvas=turn%2?s.flipped:s.im;
          if(bounds(canvas).some(n=>n<4))throw Error(model+' empty turn '+turn);
          art.push(canvas.toDataURL());
        }
        if(art[0]===art[2])throw Error(model+' rear matches front');
        if(['27GS60QC','32GS60QC'].includes(model)){
          const thumb=document.createElement('canvas');thumb.width=48;thumb.height=42;
          DotScene.thumbnail(thumb,k,'pink');
          const {s}=DotScene.place('A','pink',placed);
          size[model]={thumb:bounds(thumb),room:bounds(s.im),legacy:DotScene.dims({...placed,artVersion:undefined})};
        }
      }
      return {bodies:bodies.size,size};
    },codes);
    for(const kind of ['room','thumb'])for(const axis of [0,1])
      assert.ok(info.size['32GS60QC'][kind][axis]>info.size['27GS60QC'][kind][axis],kind+' larger panel');
    assert.deepEqual(info.size['32GS60QC'].legacy,{w:12,d:5});
    const model='32GS60QC', key='catalog:monitor:'+model;
    await capture(page,{id:model,category:'모니터',modelCode:model,displayName:'LG 울트라기어 게이밍모니터'});
    await page.waitForFunction(()=>{const p=document.getElementById('collectedPhoto');return p && !p.hidden && p.naturalWidth>0 && new URL(p.src).searchParams.get('model')==='32GS60QC'});
    await page.getByRole('button',{name:'드림룸에 놓기',exact:true}).tap();
    await page.getByRole('button',{name:'여기에 놓기',exact:true}).tap();
    await page.reload();
    await page.locator('#sideInventory').tap();
    await page.locator('[data-bag="appliance"]').tap();
    await page.locator('#bagItems [data-family="모니터"]').tap();
    await page.locator('#bagItems canvas').first().waitFor();
    const saved=await page.evaluate(()=>JSON.parse(localStorage.dotroom));
    assert.ok(saved.layouts[saved.room].some(o=>o.k===key&&o.artVersion===1));
    assert.deepEqual(errors,[]);
    console.log('PASS',codes.length,'monitor models,',info.bodies,'art profiles, four directions, camera result → place → reopen inventory',info.size);
  }finally{await browser.close()}
}).catch(err=>{console.error(err);process.exitCode=1});
