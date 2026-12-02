// Monitors and small decor ride up onto furniture tops, travel with the furniture and drop to the floor without it.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.argv[2]||'http://127.0.0.1:4173';
const item=(id,k,x,y)=>({id,k,x,y,f:0,e:0});
const monitor='catalog:monitor:27U411A';
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:1150,height:750}});
    page.setDefaultTimeout(9000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'demo'}}));
    const layout=()=>page.evaluate(()=>JSON.parse(localStorage.dotroom).layouts.A);
    const byId=async id=>(await layout()).find(o=>o.id===id);
    const edit=async()=>{
      await page.locator('body.personal-browse').waitFor();
      if(!await page.locator('#overviewEdit').isVisible())await page.locator('#overview').click();
      await page.locator('#overviewEdit').click();await page.locator('body.personal-edit').waitFor();
    };
    await page.goto(base+'/editor?space=dream');await page.locator('#scene').waitFor();
    await page.evaluate(items=>{
      localStorage.setItem('dotroom',JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:items}}));
      localStorage['lg-miniroom.state']=JSON.stringify({schemaVersion:1,revision:1,collection:['catalog:monitor:27U411A'],dreamLayout:{},myLayout:{},savedRoutines:[]});
    },[item(1,'dresser',4,4),item(2,monitor,30,26),item(3,'plant_small',36,8),item(4,'nightstand',40,20)]);
    await page.reload();await edit();
    const point=id=>page.evaluate(id=>{
      const data=JSON.parse(localStorage.dotroom),items=DotScene.sorted('A',data.layouts.A);
      const o=items.find(o=>o.id===id),q=DotScene.place('A','pink',o);
      const canvas=document.querySelector('#scene'),box=canvas.getBoundingClientRect(),k=box.width/canvas.width;
      let best=null,bd=Infinity;
      for(let y=q.y+2;y<q.y+q.s.h-2;y++)for(let x=q.x+2;x<q.x+q.s.w-2;x++){
        if(![[0,0],[1,1],[-1,-1]].every(([dx,dy])=>DotScene.hits('A','pink',items,x+dx,y+dy)[0]===o))continue;
        const px=box.x+(x+.5)*k,py=box.y+(y+.5)*k,dist=Math.hypot(x-q.x-q.s.w/2,y-q.y-q.s.h/2);
        if(dist<bd&&document.elementFromPoint(px,py)?.id==='view'){bd=dist;best={x:px,y:py,k}}
      }
      if(!best)throw Error('No visible point for '+id);
      return best;
    },id);
    async function drag(id,wx,wy){
      const p=await point(id),tx=p.x+2*(wx-wy)*p.k,ty=p.y+(wx+wy)*p.k;
      await page.mouse.move(p.x,p.y);await page.mouse.down();
      for(let i=1;i<=8;i++)await page.mouse.move(p.x+(tx-p.x)*i/8,p.y+(ty-p.y)*i/8);
      await page.mouse.up();
    }
    await drag(2,-22,-19);
    await page.waitForFunction(()=>JSON.parse(localStorage.dotroom).layouts.A.find(o=>o.id===2).e>0);
    const raised=await byId(2);
    assert.deepEqual([raised.x,raised.y],[8,7]);
    assert.equal(raised.e,await page.evaluate(()=>{const l=JSON.parse(localStorage.dotroom).layouts.A,d=l[0];return DotScene.topElevation('A',d)}),'monitor stands on the dresser top');
    await drag(3,6,10);
    await page.waitForFunction(()=>JSON.parse(localStorage.dotroom).layouts.A.find(o=>o.id===3).e===9);
    await drag(1,0,6);
    await page.waitForFunction(()=>JSON.parse(localStorage.dotroom).layouts.A.find(o=>o.id===1).y===10);
    const rode=await byId(2);
    assert.deepEqual([rode.x,rode.y,rode.e],[8,13,raised.e],'monitor travels with the dresser');
    await page.reload();await edit();
    assert.deepEqual(await byId(2),rode,'height survives a reload');
    await drag(2,20,14);
    await page.waitForFunction(()=>JSON.parse(localStorage.dotroom).layouts.A.find(o=>o.id===2).e===0);
    await drag(2,-20,-14);
    await page.waitForFunction(()=>JSON.parse(localStorage.dotroom).layouts.A.find(o=>o.id===2).e>0);
    const p=await point(1);await page.mouse.click(p.x,p.y);await page.locator('#remove').click();
    await page.waitForFunction(()=>!JSON.parse(localStorage.dotroom).layouts.A.some(o=>o.id===1));
    assert.equal((await byId(2)).e,0,'monitor drops to the floor when the dresser goes');
    assert.equal((await byId(3)).e,9,'other furniture keeps its decor');
    // Near the edge of a dresser the monitor can hit a wardrobe before its support does.
    const start=[item(1,'dresser',4,4),item(2,monitor,30,26),item(4,'wardrobe',24,19)];
    await page.evaluate(items=>{
      const data=JSON.parse(localStorage.dotroom);data.layouts.A=items;
      localStorage.dotroom=JSON.stringify(data);
    },start);
    await page.reload();await edit();
    await drag(2,-13,-19);
    const perched=await byId(2);
    assert.deepEqual([perched.x,perched.y],[17,7]);assert.ok(perched.e>0);
    await page.reload();await edit();
    const support=await point(1);await page.mouse.click(support.x,support.y);
    await page.keyboard.press('ArrowDown');
    assert.equal((await byId(1)).y,5);
    assert.deepEqual(await byId(2),{...perched,y:8},'one key moves the entire group');
    await page.keyboard.press('Control+z');
    assert.equal((await byId(1)).y,4);assert.deepEqual(await byId(2),perched);

    await drag(1,0,10);
    const stopped=await byId(1),screen=await byId(2);
    assert.ok(stopped.y>4 && stopped.y<14,'stop at the last valid drag position');
    assert.deepEqual(screen,{...perched,y:perched.y+stopped.y-4});
    assert.equal(await page.evaluate(()=>{
      const items=JSON.parse(localStorage.dotroom).layouts.A;
      return items.some(o=>DotScene.placementBlocker(o,items,'B'));
    }),false,'all saved items are clear of the wardrobe');
    // The last pointer event may have skipped a grid cell. Walk up to the exact edge.
    const focus=await point(1);await page.mouse.click(focus.x,focus.y);
    for(let i=0;i<10;i++)await page.keyboard.press('ArrowDown');
    const atEdge=await layout();
    assert.equal((await byId(2)).y+5,19,'monitor touches, but does not enter, the wardrobe');
    await page.keyboard.press('ArrowDown');assert.deepEqual(await layout(),atEdge);
    await page.reload();assert.deepEqual(await layout(),atEdge);
    assert.deepEqual(errors,[]);
    console.log('PASS monitor and decor on furniture: raise, drag, keys, group collision, undo, reload and removal');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
