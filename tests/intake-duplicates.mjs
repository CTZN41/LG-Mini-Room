import assert from 'node:assert/strict';
import {once} from 'node:events';
import {copyFileSync,mkdtempSync,rmSync} from 'node:fs';
import http from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {chromium} from 'playwright';
import sharp from 'sharp';

import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
if(!process.env.DUPLICATE_TEST_DIR){
  const dir=mkdtempSync(join(tmpdir(),'miniroom-duplicate-'));
  try{
    const p=spawnSync(process.execPath,[fileURLToPath(import.meta.url)],{
      stdio:'inherit',windowsHide:true,env:{...process.env,DUPLICATE_TEST_DIR:dir}
    });
    process.exitCode=p.status??1;
  }finally{rmSync(dir,{recursive:true,force:true,maxRetries:3})}
  process.exit(process.exitCode);
}
const dir=process.env.DUPLICATE_TEST_DIR;
const path=join(dir,'catalog.db');
copyFileSync('data/lg_appliances.db',path);
process.env.MINIROOM_CATALOG_DB=path;
delete process.env.MINIROOM_PHOTO_BUCKET;
process.env.MINIROOM_REVIEW_EMAIL='test@example.invalid';
const {openIntake}=await import('../ai-intake/catalog.mjs');
const {aiService}=await import('../ai-intake/service.mjs');
const {scanModel}=await import('../catalog.mjs');
const {duplicateCandidates}=await import('../ai-intake/duplicates.mjs');
const {db,get,submit}=openIntake(path);
const all=sql=>db.prepare(sql).all();
const count=()=>all('SELECT count(*) n FROM products')[0].n;
const size=count(),original=()=>all('SELECT * FROM catalog_sprite_views WHERE product_id=1263 ORDER BY view');
const sprites=original();
const photo=await sharp({create:{width:120,height:180,channels:3,background:'#ae7e95'}}).jpeg().toBuffer();
const art=await sharp(Buffer.from('<svg width="42" height="60"><rect x="3" y="3" width="36" height="54" fill="blue"/></svg>')).png().toBuffer();
const input=(code,owner='00000001')=>({code,category:'냉장고',name:'테스트 '+code,owner,consent:true});
const weekly='lg-catalog-refresh';
let generations=0;
const api=aiService({base:'http://localhost',csrf:'test',enabled:()=>true,analyze:async()=>({}),
  generate:async row=>{
    if(row.referencePhoto){
      generations++;
      return {art:art.toString('base64')};
    }
    assert.equal(row.view,'check-duplicate');
    if(row.code==='M876G8B472')throw Error('insufficient_candidates');
    if(row.code==='QAIMAGE123')return {photo:Buffer.from(all('SELECT data FROM images WHERE image_id=942')[0].data).toString('base64'),verification:{status:'verified'}};
    return {photo:photo.toString('base64'),name:row.name,source:'https://www.lge.co.kr/',verification:{status:'verified'}};
  }});
const server=http.createServer(async(req,res)=>{
  try{
    let s='';for await(const part of req)s+=part;
    const u=new URL(req.url,'http://localhost');
    await api(u.pathname,req,u,s?JSON.parse(s):null,(data,mime='application/json')=>{
      res.setHeader('content-type',mime);res.end(mime.startsWith('application/json')?JSON.stringify(data):data);
    });
  }catch(e){res.writeHead(e.status||500);res.end(JSON.stringify({error:e.message}))}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const base='http://127.0.0.1:'+server.address().port;
const post=(path,data)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json','x-review-token':'test'},body:JSON.stringify(data)});
const review=data=>post('/ai/review',data);
async function ready(code,status){
  for(let i=0;i<200;i++){if(get(code)?.status===status)return get(code);await wait(25)}
  assert.fail(code+' '+get(code)?.status+' '+get(code)?.reason);
}
const browser=await chromium.launch({channel:'chrome'});
try{
  for(const code of ['M876GBB472',' m876gbb472 ','M876GBB472.AKOR','SQO9EJ1WAN','SQ09EJ1WAS']){
    assert.throws(()=>submit(input(code),weekly),e=>[400,409].includes(e.status));
  }
  for(const [code,category,expected] of [['AS101DSSO','공기청정기','AS101DSS0'],['M876G8B472','냉장고','M876GBB472'],
    ['M876GBB472AKOR','냉장고','M876GBB472'],['M876GBB472AKR','냉장고','M876GBB472']]){
    assert.ok(duplicateCandidates(db,{code,category,name:'LG'}).some(m=>m.code===expected));
  }
  const sameName={...input('QAIDENTITY817'),name:'LG 스탠바이미 2 Max',category:'TV'};
  assert.ok(duplicateCandidates(db,sameName).some(m=>m.reasons.includes('제품명 일치')));
  const code='M876G8B472';
  const requests=await Promise.all(Array.from({length:8},(_,i)=>post('/ai/enqueue',input(code,i%2?weekly:'00000001'))));
  assert.ok(requests.every(r=>r.ok));
  const held=await ready(code,'needs_review');
  assert.equal(held.reason,'possible_duplicate');
  assert.equal(count(),size);assert.equal(generations,0);
  const cmd={code,version:held.version,action:'link-existing',targetId:1263};
  assert.equal((await review({...cmd,targetId:1})).status,400);
  assert.equal((await review({...cmd,action:'preview-redraw'})).status,409);
  assert.equal((await review({...cmd,action:'replace'})).status,409);
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.on('dialog',dialog=>dialog.accept());
  await page.goto(base+'/ai/admin?code='+code);
  await page.waitForFunction(()=>document.querySelector('#registered img')?.naturalWidth>0,null,{timeout:5000});
  assert.match(await page.locator('#registered').textContent(),/1263/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.locator('#link-existing').click();
  await ready(code,'components');
  assert.equal((await review(cmd)).status,409);
  assert.equal(scanModel(code).id,1263);
  assert.equal((await post('/ai/status',{code}).then(r=>r.json())).status,'approved');
  assert.equal(count(),size);assert.deepEqual(original(),sprites);
  assert.throws(()=>submit(input(code),weekly),e=>e.status===409);
  const other='M876GBB472-AKOR';
  await post('/ai/enqueue',input(other,weekly));
  const next=await ready(other,'needs_review');
  assert.equal(generations,0);
  assert.equal(next.reason,'possible_duplicate');
  await page.goto(base+'/ai/admin?code='+other);
  await page.waitForFunction(()=>[...document.querySelectorAll('#compare img')].filter(i=>i.naturalWidth).length===2,null,{timeout:5000});
  // The incoming and catalog names can wrap to different line counts.
  for(const width of [320,360,390,430,980]){
    await page.setViewportSize({width,height:844});
    const [left,right]=await page.locator('#compare img').evaluateAll(images=>images.map(img=>{
      const {top,left,right,width,height}=img.getBoundingClientRect();
      return {top,left,right,width,height};
    }));
    assert.equal(left.top,right.top,'photo alignment at '+width);
    assert.equal(left.height,right.height);
    assert.ok(Math.abs(left.width-right.width)<1 && left.width>0 && left.height>0);
    assert.ok(left.left>=0 && left.right<right.left && right.right<=width);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.setViewportSize({width:390,height:844});
  await page.locator('#keep-separate').click();
  const created=await ready(other,'pending_review');
  assert.notEqual(created.product_id,1263);
  assert.equal(count(),size+1);assert.equal(generations,1);
  assert.equal((await review({...cmd,code:other,version:next.version})).status,409);
  const byImage='QAIMAGE123';
  await post('/ai/enqueue',input(byImage));
  const matched=await ready(byImage,'needs_review');
  assert.ok(JSON.parse(matched.evidence).duplicates.some(m=>m.id===1263&&m.reasons.includes('사진 일치')));
  assert.equal(count(),size+1);assert.equal(generations,1);
  const manual=submit(input('M876GBB472-KR'),'00000002',photo,true);
  assert.equal(manual.reason,'possible_duplicate');
  assert.equal((await post('/ai/digest',{}).then(r=>r.json())).send,true);
  assert.equal((await review({code:manual.code,version:manual.version,action:'keep-separate'})).status,200);
  assert.equal(get(manual.code).status,'needs_review');assert.equal(get(manual.code).reason,null);
  assert.equal(count(),size+1);assert.deepEqual(original(),sprites);
  assert.deepEqual(all('PRAGMA foreign_key_check'),[]);
  console.log('PASS camera + weekly concurrent duplicate, typo, suffix, name, photo, manual, digest, 390px link/separate, stale and invalid targets, preserved sprites');
}finally{
  await browser.close();server.close();db.close();
}
