const assert=require('node:assert/strict');
const {mkdtempSync,writeFileSync,rmSync}=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const dir=mkdtempSync(path.join(require('node:os').tmpdir(),'thinq-switch-'));
const devicesFile=path.join(dir,'devices.json'),tokensFile=path.join(dir,'accounts.json');
writeFileSync(tokensFile,JSON.stringify({'00000001':'fixture-owner'}));
// Exercise the real account-scoped inventory and save endpoints, substituting only the ThinQ transport.
const preload=`
import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';
import {promisify} from 'node:util';import {readFile} from 'node:fs/promises';
process.env.MINIROOM_THINQ_TOKENS_FILE=${JSON.stringify(tokensFile)};
const original=promisify(cp.execFile);
const cpOriginal=cp.execFile;
const wrapped=(...args)=>cpOriginal(...args);
cp.execFile=wrapped;
wrapped[promisify.custom]=async(file,args,options)=>{
 if(!args[0]?.endsWith('thinq_inventory.py'))return original(file,args,options);
 if(options.env.THINQ_PAT!=='fixture-owner')throw Error('unexpected member');
 return {stdout:await readFile(${JSON.stringify(devicesFile)},'utf8')};
};
syncBuiltinESMExports();`;
const two='TMCS2W4W',three='TMCS3W4W';
const setDevices=models=>writeFileSync(devicesFile,JSON.stringify(models.map(([id,modelCode])=>({id,modelCode,category:'조명 스위치',name:modelCode}))));
setDevices([['a',two],['a',two],['b',two],['c',three]]);
withServer(async(base,file)=>{
 const browser=await chromium.launch({channel:'chrome'}),db=new DatabaseSync(file);
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(12000);
  const other=await browser.newPage();
  const join=async(p,username)=>(await (await p.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{name:'검수',nickname:'검수',username,password:'123456'}})).json()).id;
  const owner=await join(page,'switch-owner');await join(other,'no-switch');
  const post=(name,data)=>page.request.post(base+'/api/members/'+name,{headers:{'X-Miniroom':'1'},data:{owner,...data}});
  const devices=async p=>(await (await p.request.get(base+'/api/my-appliances')).json()).mode;
  assert.equal(await devices(page),'thinq');assert.equal(await devices(other),'demo');
  const inventory=async(space)=>{
    await page.goto(base+'/inventory?space='+space+'&app=thinq');
    await page.locator('html[data-inventory-entry=ready] #routineBag [data-bag=furniture]').tap();
  };
  const badge=k=>page.locator('#bagItems [data-item="'+k+'"] .bag-quantity');
  for(const [space,n] of [['my',7],['dream',5]]){
    await inventory(space);
    for(const k of ['wall_light','floor_lamp'])assert.equal(await badge(k).innerText(),'×'+n);
  }
  const old={},sprites=(key,n)=>Array.from({length:n},(_,i)=>({id:i+1,k:key,x:i*6,y:0,f:0,e:0}));
  async function save(key,items){
    const value=JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:items}});
    const response=await post('save',{key,before:old[key]??null,value});
    if(response.ok())old[key]=value;
    return response.status();
  }
  const dream='dotroom',my='lg-miniroom.dot.my.thinq',lamp=n=>sprites('wall_light',n);
  const cdp=await page.context().newCDPSession(page);
  const browserItems=key=>page.evaluate(key=>JSON.parse(roomStorage.getItem(key)).layouts.A,key);
  const storedItems=key=>JSON.parse(db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(owner,key).value).layouts.A;
  async function dragLight(key,id,dx,dy){
    const hand=await page.evaluate(({key,id})=>{
      const {layouts,theme}=JSON.parse(roomStorage.getItem(key));
      const items=DotScene.sorted('A',layouts.A),item=items.find(o=>o.id===id);
      const sprite=DotScene.place('A',theme,item);
      const canvas=document.querySelector('#scene'),rect=canvas.getBoundingClientRect(),scale=rect.width/canvas.width;
      for(let y=sprite.y;y<sprite.y+sprite.s.h;y++)for(let x=sprite.x;x<sprite.x+sprite.s.w;x++){
        if(DotScene.hits('A',theme,items,x+.5,y+.5)[0]===item)
          return {x:rect.left+(x+.5)*scale,y:rect.top+(y+.5)*scale,scale};
      }
      throw Error('Wall light is not visible');
    },{key,id});
    const send=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
    const point=t=>({id:1,x:hand.x+dx*t*hand.scale,y:hand.y+dy*t*hand.scale});
    await send('touchStart',[point(0)]);
    for(let i=1;i<=8;i++)await send('touchMove',[point(i/8)]);
    await send('touchEnd',[]);
    await page.evaluate(()=>roomStorage.whenSynced());
    return (await browserItems(key)).find(o=>o.id===id);
  }
  async function verifyWallDrag(space,key,item){
    await page.goto(base+'/editor?space='+space+'&app=thinq');
    await page.locator('#view:not([aria-busy])').waitFor();
    if(!await page.locator('body.room-overview').count())await page.locator('#overview').tap();
    await page.locator('#overviewEdit').tap();
    await page.locator('body.personal-edit').waitFor();
    const up=await dragLight(key,item.id,0,-20);
    assert.deepEqual([up.x,up.y,up.f],[item.x,item.y,item.f],'dragging up keeps the wall position');
    assert.ok(up.e>item.e,'dragging straight up raises the light');
    const down=await dragLight(key,item.id,0,10);
    assert.deepEqual([down.x,down.y,down.f],[up.x,up.y,up.f]);
    assert.ok(down.e<up.e&&down.e>item.e,'dragging down adjusts the same light');
    const axis=down.f?'y':'x',step=down[axis]>20?-10:10;
    const side=await dragLight(key,item.id,(down.f?-2:2)*step,step);
    assert.ok(Math.abs(side[axis]-down[axis]-step)<=1,'light slides along the same wall');
    assert.ok(Math.abs(side.e-down.e)<=1,'sliding parallel to the wall keeps the height');
    const center=await page.evaluate(o=>{const {w,d}=DotScene.dims(o);return o.f?-(o.y+d/2):o.x+w/2},side);
    const across=await dragLight(key,item.id,2*((side.f?14:-14)-center),0);
    assert.equal(across.f,1-side.f,'dragging across the corner switches walls');
    assert.equal(across[across.f?'x':'y'],0);
    assert.deepEqual(storedItems(key).find(o=>o.id===item.id),across);
    await page.locator('#overviewEdit').tap();
    await page.locator('body:not(.personal-edit)').waitFor();
    await page.reload();
    await page.locator('#view:not([aria-busy])').waitFor();
    assert.deepEqual((await browserItems(key)).find(o=>o.id===item.id),across,'the edit survives reload');
  }
  assert.equal(await save(my,lamp(7)),200);assert.equal(await save(my,lamp(8)),409);
  assert.equal(await save(dream,lamp(5)),200);assert.equal(await save(dream,lamp(6)),409);
  db.prepare("INSERT INTO rewards VALUES(?,'test','coins',1000,0,?)").run(owner,Date.now());
  const payload={kind:'buy',item:'wall_light',ticket:require('crypto').randomUUID(),quantity:2};
  for(let i=0;i<2;i++)assert.equal((await post('trade',payload)).status(),200);
  assert.equal(db.prepare('SELECT quantity FROM decor_owned WHERE owner=? AND sku=?').get(owner,'wall_light').quantity,2);
  assert.equal(await save(dream,lamp(6)),200);assert.equal(await save(my,lamp(8)),200);
  assert.equal(await save(my,lamp(9)),409);
  assert.equal(await save(dream,lamp(5)),200);assert.equal(await save(my,lamp(9)),200);
  setDevices([['c',three]]);await inventory('my');assert.equal(await badge('floor_lamp').innerText(),'×3');
  setDevices([['b',two]]);await inventory('my');assert.equal(await badge('floor_lamp').innerText(),'×3');
  setDevices([]);await inventory('my');assert.equal(await badge('floor_lamp').innerText(),'×3');
  assert.equal(await save(my,sprites('floor_lamp',3)),200);
  assert.equal(await save(my,sprites('floor_lamp',4)),409);
  assert.equal(await save(my,lamp(10)),409);
  for(const code of [two,three]){
    assert.equal(await save(dream,sprites('catalog:switch:'+code,1)),200);
    assert.equal(await save(dream,sprites('catalog:switch:'+code,2)),409);
  }
  const lights=['거실 조명','침실 조명'].map((name,i)=>({id:'lamp-'+i,name,category:'조명',modelCode:'LKW-LB032-W'}));
  writeFileSync(devicesFile,JSON.stringify([...lights,lights[0]]));
  const openLights=async()=>{
    await page.goto(base+'/inventory?space=my&app=thinq');
    await page.locator('html[data-inventory-entry=ready] #bagItems [data-family="조명"]').tap();
  };
  await openLights();
  const rows=page.locator('#bagItems [data-unit]');
  assert.equal(await rows.count(),2);
  const placed=rows.filter({hasText:'거실 조명'}).locator('.bag-unit');
  assert.equal(await placed.locator('.bag-placement-action').innerText(),'배치');
  await placed.tap();
  await page.locator('#bagMountBulb').tap();
  assert.equal(await page.locator('#bagMountBulb').innerText(),'바닥에 놓기');
  await page.locator('#bagPlaceConfirm').tap();
  await page.evaluate(()=>roomStorage.whenSynced());
  await openLights();
  assert.equal(await placed.isDisabled(),true);
  assert.equal(await placed.locator('.bag-placement-action').innerText(),'배치됨');
  assert.equal(await rows.filter({hasText:'침실 조명'}).locator('.bag-unit').isEnabled(),true);
  const savedLights=JSON.parse(db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(owner,my).value).layouts.A.filter(o=>o.deviceId==='lamp-0');
  assert.deepEqual(savedLights.map(o=>o.k),['catalog:light:LKW-LB032-W']);
  assert.equal(savedLights[0].mount,'wall');
  assert.ok(savedLights[0].e>0&&(savedLights[0].x===0||savedLights[0].y===0));
  await verifyWallDrag('my',my,savedLights[0]);
  const color='catalog:light:LKW-LB032-R';
  const state=await post('save',{key:'lg-miniroom.state',before:null,
    value:JSON.stringify({schemaVersion:1,revision:1,collection:[color],myLayout:{},dreamLayout:{},savedRoutines:[]})});
  assert.ok(state.ok(),await state.text());
  await page.goto(base+'/inventory?space=dream&app=thinq&product='+encodeURIComponent(color));
  await page.locator('html[data-inventory-entry=ready]').waitFor();
  await page.locator('#bagItems [data-item="'+color+'"] .bag-unit').tap();
  await page.locator('#bagMountBulb').tap();
  await page.locator('#bagPlaceConfirm').tap();
  await page.evaluate(()=>roomStorage.whenSynced());
  const preview=await (await other.request.get(base+'/api/members/room?id='+owner+'&space=dream')).json();
  const mounted=preview.items.find(o=>o.k===color);
  assert.equal(mounted.mount,'wall');
  assert.ok(mounted.e>0&&(mounted.x===0||mounted.y===0));
  const colorBulb=storedItems(dream).find(o=>o.k===color);
  await page.locator('#mountBulb').tap();
  await page.evaluate(()=>roomStorage.whenSynced());
  const floor=JSON.parse(db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(owner,dream).value).layouts.A.find(o=>o.k===color);
  assert.equal(floor.mount,undefined);
  assert.equal(floor.e,0);
  await post('save',{key:dream,before:db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(owner,dream).value,
    value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:[
      {...colorBulb,x:24,y:0,f:0,turn:0,e:24},
      {id:colorBulb.id+1,k:'wall_light',x:0,y:37,f:1,turn:3,e:0}
    ]}})}).then(async response=>assert.ok(response.ok(),await response.text()));
  await verifyWallDrag('dream',dream,storedItems(dream).find(o=>o.k===color));
  await verifyWallDrag('dream',dream,storedItems(dream).find(o=>o.k==='wall_light'));
  for(const model of ['LKW-LB032-W','LKW-LB032-R','GKW-MD082']){
    const scan=await (await page.request.get(base+'/api/catalog/scan?code='+model)).json();
    assert.equal(scan.status,'collectible');
    const query=new URLSearchParams({category:'조명',model});
    for(const [resource,mime] of [['photo','image/webp'],['sprite','image/png']]){
      const response=await page.request.get(base+'/api/catalog/'+resource+'?'+query);
      assert.equal(response.status(),200);
      assert.equal(response.headers()['content-type'],mime);
    }
  }
  console.log('PASS registered ThinQ lamps · two aliases, duplicate ID, placement, reload, one placement per device');
  console.log('PASS Chrome 390×844 · account isolation, wall and floor bulb placement, minimum 3 My Room lamps, new dream switch stock, grants 2+2+3, deduplication, disconnect, paid stock shared across rooms, limits and retry');
 }finally{await browser.close();db.close()}
},{nodeArgs:['--import','data:text/javascript;base64,'+Buffer.from(preload).toString('base64')]})
.catch(error=>{console.error(error);process.exitCode=1}).finally(()=>rmSync(dir,{recursive:true,force:true}));
