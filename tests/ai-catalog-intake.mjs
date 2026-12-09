import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {chromium} from 'playwright';
import sharp from 'sharp';
import capture from './support/capture-appliance.cjs';
import signup from './support/join.cjs';
import tapItem from './support/tap-room-item.cjs';

if(!process.env.MINIROOM_AI_TEST_DIR){
  const dir=mkdtempSync(join(tmpdir(),'ai-intake-'));
  let result;
  try{result=spawnSync(process.execPath,[fileURLToPath(import.meta.url)],{stdio:'inherit',windowsHide:true,env:{...process.env,MINIROOM_AI_TEST_DIR:dir}})}
  finally{rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:200})}
  process.exit(result.status??1);
}
const dir=process.env.MINIROOM_AI_TEST_DIR,code='QAVAC718',dbFile=join(dir,'catalog.db');
const source=new DatabaseSync(process.env.MINIROOM_CATALOG_DB||'data/lg_appliances.db',{readOnly:true});
source.exec("VACUUM INTO '"+dbFile.replaceAll("'","''")+"'");source.close();
process.env.MINIROOM_CATALOG_DB=dbFile;
delete process.env.MINIROOM_PHOTO_BUCKET;
process.env.MINIROOM_REVIEW_EMAIL='qa@example.invalid';
const jpeg=await sharp({create:{width:120,height:180,channels:3,background:'tan'}}).jpeg().toBuffer();
const art=async color=>sharp(Buffer.from('<svg width="42" height="60"><rect x="3" y="3" width="36" height="54" fill="'+color+'"/></svg>')).png().toBuffer();
const original=await art('blue'),replacement=await art('red');
const displayArt=await sharp(Buffer.from('<svg width="72" height="62"><path fill="#76768f" d="M4 4h4l59 14v31l-59-14H4z"/><path fill="#181923" d="M7 7l57 13v25L7 32z"/><path fill="#626574" d="M32 42l8 2v8l10 6H21v-4l11-2z"/></svg>')).png().toBuffer();
const displays=new Map([['QATV777','TV'],['QAMON777','모니터']]);
const {aiService}=await import('../ai-intake/service.mjs');
let calls=0,redraws=0;
const api=aiService({base:'http://localhost',csrf:'test',enabled:()=>true,generate:async r=>{
  if(r.referencePhoto){
    redraws++;assert.ok(Buffer.from(r.referencePhoto,'base64').length>0);
    return {art:replacement.toString('base64')};
  }
  calls++;await wait(300);
  if(r.code==='QAFAIL123')throw Error('insufficient_candidates');
  if(r.code==='QAFAIL444')throw Error('worker_failed');
  if(r.code==='QAYOLO444')throw Error('detector_unavailable');
  if(r.code==='QAYOLO446')throw Error('photo_worker_failed');
  if(displays.has(r.code))return {photo:jpeg.toString('base64'),art:displayArt.toString('base64'),source:'https://www.lge.co.kr/',name:r.name,verification:{status:'verified'}};
  if(r.code!=='QAYOLO445'&&r.code!==code)throw Error('no_single_product');
  return {photo:jpeg.toString('base64'),art:original.toString('base64'),source:'https://www.lge.co.kr/',name:r.name,verification:{status:r.code===code?'verified':'deferred',score:.91},candidates:[]};
}});
const bridge=http.createServer(async(req,res)=>{try{
  let s='';for await(const chunk of req)s+=chunk;const u=new URL(req.url,'http://localhost');
  await api(u.pathname,req,u,s?JSON.parse(s):null,(v,m='application/json')=>{res.setHeader('content-type',m);res.end(m.startsWith('application/json')?JSON.stringify(v):v)});
}catch(e){res.writeHead(e.status||500);res.end(JSON.stringify({error:e.message}))}});
bridge.listen(0,'127.0.0.1');await once(bridge,'listening');
const addr='http://127.0.0.1:'+bridge.address().port;
const call=(path,data={},token='test')=>fetch(addr+path,{method:'POST',headers:{'Content-Type':'application/json','x-review-token':token},body:JSON.stringify(data)});
const port=4266,base='http://127.0.0.1:'+port;
if(await fetch(base).then(()=>true).catch(()=>false))throw Error('테스트 포트 사용 중');
const server=spawn(process.execPath,['server.mjs'],{windowsHide:true,stdio:'ignore',env:{...process.env,LG_MINI_ROOM_PORT:String(port),MINIROOM_MEMBERS_DB:join(dir,'members.db'),MINIROOM_REVIEW_PORT:String(bridge.address().port)}});
let browser;
try{
  for(let i=0;i<80;i++){if(await fetch(base).then(r=>r.ok).catch(()=>false))break;await wait(150)}
  for (const code of ['QAYOLO444','QAYOLO445','QAYOLO446']) {
    const queued=await call('/ai/enqueue',{owner:'qa-yolo',code,category:'무선청소기',name:'테스트 제품',consent:true});
    assert.equal(queued.ok,true,await queued.text());
    let status;
    for(let i=0;i<40;i++){
      status=await call('/ai/status',{code}).then(r=>r.json());
      if(status.status==='needs_review')break;
      await wait(100);
    }
    assert.equal(status?.status,'needs_review');
    assert.equal(status.reviewStep,'photo');
    assert.equal((await fetch(base+'/api/catalog/scan?code='+code).then(r=>r.json())).status,'not_found');
    assert.equal((await fetch(addr+'/ai/asset?type=art&code='+code)).status,404);
  }
  assert.equal(calls,3);
  calls=0;
  const scanKnown=()=>fetch(base+'/api/catalog/scan?code=27U411A').then(r=>r.json());
  const known=await scanKnown();
  assert.equal(known.status,'collectible');
  assert.ok(known.id);
  assert.deepEqual(await scanKnown(),known);
  assert.equal(calls,0);
  browser=await chromium.launch({channel:'chrome'});
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(20000);
  const item={id:'test',modelCode:code,fullCode:'',category:'청소기',displayName:'LG 업소용 청소기'};
  await signup(page,base,'aiintake1');await page.goto(base+'/editor?space=dream');await capture(page,item);
  const form=page.locator('#requestForm');
  await form.getByText('모델명 확인',{exact:true}).tap();
  assert.equal(await form.locator('[name=productName]').inputValue(),item.displayName);
  assert.equal(await form.locator('[name=category]').inputValue(),item.category);
  await form.locator('[name=consent]').check();await form.getByText('제품 신청',{exact:true}).tap();
  await page.locator('#productRequest[data-phase=processing]').waitFor();
  assert.equal(await form.locator('button:visible').count(),0);
  await page.locator('#placeCollected').tap();await page.getByRole('button',{name:'여기에 놓기',exact:true}).tap();
  assert.equal(calls,1);
  const scan=async()=>(await fetch(base+'/api/catalog/scan?code='+code)).json();
  const first=await scan();assert.equal(first.status,'collectible');assert.equal(first.category,'청소기');
  const artFamilies=await page.evaluate(()=>{
    const definitions=DotScene.products;
    return ['monitor','humid','dryer','cleaner'].map(family=>
      ProductCatalog.restore(definitions,'catalog:'+family+':QATEST123').behaviorKey);
  });
  assert.deepEqual(artFamilies,['monitor','humidifier','dryer','vacuum']);
  const contactOffsets=await page.evaluate(k=>{
    DotScene.setLoft('A',{cells:[[0,0]]});
    try{
      return [1,2].flatMap(lv=>[0,1,2,3].map(turn=>{
        const item={k,x:6,y:6,e:0,lv,turn,f:turn%2};
        const {w,d}=DotScene.dims(item),{s,y}=DotScene.place('A','pink',item);
        const [,centerY]=DotScene.project('A',item.x+w/2,item.y+d/2,DotScene.elevation('A',item));
        let last=s.pixels.length-4;
        while(last>=0&&s.pixels[last+3]<128)last-=4;
        return y+Math.floor(last/4/s.w)-centerY;
      }));
    }finally{DotScene.setLoft('A',null);}
  },'catalog:cleaner:'+code);
  assert.ok(contactOffsets.every(offset=>Math.abs(offset)<=1),'cleaner wheels land at the placement center on both floors: '+contactOffsets);

  const read=()=>call('/ai/status',{code}).then(r=>r.json());
  assert.equal((await read()).status,'pending_review');
  const readPng=async()=>{const rows=await fetch(base+'/api/catalog/models?labels=1').then(r=>r.json());return rows.find(r=>r[1]===code)[7]};
  const artRevision=async()=>{
    const response=await fetch(base+'/api/catalog/ai-version');
    assert.equal(response.status,200);
    return (await response.json()).rev;
  };
  const initialRevision=await artRevision();
  assert.ok(initialRevision>0);
  const oldArt=await readPng();
  const admin=await browser.newPage();await admin.goto(addr+'/ai/admin?code='+code);
  await admin.getByText('AI로 다시 그려보기',{exact:true}).click();
  await admin.locator('#preview img').waitFor();
  assert.equal(await readPng(),oldArt);
  assert.equal(redraws,1);
  await admin.locator('#comment').fill('앞면 색상 수정');await admin.getByText('수정본 적용',{exact:true}).click();
  await admin.waitForFunction(()=>!document.querySelector('#status').textContent.includes('새 도트를 확인'));
  assert.equal(await admin.locator('#status').innerText(),'저장했어요.');
  assert.equal((await scan()).id,first.id);assert.notEqual(await readPng(),oldArt);assert.ok(await artRevision()>initialRevision);
  assert.equal((await call('/ai/review',{code,version:1,action:'reject',comment:'stale'})).status,409);
  assert.equal((await call('/ai/review',{code,version:2,action:'reject',comment:'bad'},'wrong')).status,403);
  await page.reload();await page.locator('#scanDream').waitFor();
  const second=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await signup(second,base,'aiintake2');await second.goto(base+'/editor?space=dream');await capture(second,item);
  await second.locator('#placeCollected').waitFor();assert.equal(calls,1);
  const pending=await call('/ai/digest').then(r=>r.json());
  assert.equal(pending.send,true);const mime=Buffer.from(pending.raw,'base64url').toString();
  assert.match(mime,/Content-ID: <photo/);assert.match(mime,/Content-ID: <art/);
  assert.equal((await call('/ai/digest').then(r=>r.json())).send,false);
  assert.equal((await call('/ai/digest/ack',{token:pending.token,messageId:'test-id'})).status,200);
  assert.equal((await call('/ai/digest').then(r=>r.json())).send,false);
  await call('/ai/review',{code,version:2,action:'reject',comment:'공개 중단'});assert.equal((await scan()).status,'review_required');
  const failCode='QAFAIL123';
  const enqueue=()=>call('/ai/enqueue',{code:failCode,category:'TV',name:'검증 보류 TV',owner:'qa',consent:true});
  await Promise.all([enqueue(),enqueue()]);
  for(let i=0;i<50;i++){const x=await call('/ai/status',{code:failCode}).then(r=>r.json());if(x.status==='needs_review')break;await wait(100)}
  assert.equal(calls,2);
  assert.equal((await fetch(base+'/api/catalog/scan?code='+failCode).then(r=>r.json())).status,'not_found');
  await second.goto(base+'/editor?space=dream');
  await capture(second,{...item,modelCode:failCode,displayName:'검수용 TV',category:'TV'});
  const fallback=second.locator('#requestForm');
  await fallback.getByText('모델명 확인',{exact:true}).tap();
  await fallback.locator('[name=productName]').fill('검수용 TV');await fallback.locator('[name=category]').selectOption('TV');
  await fallback.locator('[name=consent]').check();
  await fallback.getByText('제품 신청',{exact:true}).tap();
  await second.getByText(/모델과 일치하는 제품 사진을 확보하지 못했어요/).waitFor();
  assert.equal(await fallback.getByText('제품 신청',{exact:true}).isVisible(),false);
  assert.equal(await fallback.getByRole('button',{name:'사진 없이 검수 요청'}).isVisible(),true);
  for(const [width,height] of [[320,568],[360,780],[390,844],[1100,900]]){
    await second.setViewportSize({width,height});
    const box=await second.locator('#productRequest').boundingBox();
    assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=height+1);
    assert.ok(await fallback.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const frame=await second.locator('body').boundingBox();
    assert.ok(box.x>=frame.x&&box.x+box.width<=frame.x+frame.width+1);
    const scroll=await fallback.evaluate(el=>{
      el.scrollTop=el.scrollHeight;
      const action=el.elements.manual.getBoundingClientRect();
      return {visible:action.bottom<=el.getBoundingClientRect().bottom+1,header:el.closest('dialog').querySelector('header').getBoundingClientRect().top};
    });
    assert.ok(scroll.visible&&scroll.header>=box.y);
    if(width===390 && process.env.MINIROOM_INTAKE_SCREENSHOT){
      await second.screenshot({path:process.env.MINIROOM_INTAKE_SCREENSHOT});
    }

  }
  await second.setViewportSize({width:390,height:844});
  await fallback.locator('[name=photo]').setInputFiles({name:'tv.jpg',mimeType:'image/jpeg',buffer:jpeg});
  await fallback.getByText('사진 첨부해 검수 요청',{exact:true}).tap();
  await second.getByText(/QAFAIL123 접수 완료/).waitFor();
  const adminPhoto=await fetch(addr+'/ai/asset?code='+failCode+'&type=photo');
  assert.equal(adminPhoto.status,200);
  assert.equal((await sharp(Buffer.from(await adminPhoto.arrayBuffer())).metadata()).width,120);
  const supplement=await call('/ai/digest').then(r=>r.json());
  assert.match(Buffer.from(supplement.raw,'base64url').toString(),/Content-ID: <photo/);
  await second.goto(base+'/editor?space=dream');
  await capture(second,{...item,modelCode:'QAMANUAL333'});
  await fallback.getByText('모델명 확인',{exact:true}).tap();
  await fallback.locator('[name=productName]').fill(item.displayName);await fallback.locator('[name=category]').selectOption(item.category);
  await fallback.locator('[name=consent]').check();
  await fallback.getByText('사진 없이 검수 요청',{exact:true}).tap();
  await second.getByText(/제품 사진 찾기를 요청했어요/).waitFor();
  assert.equal((await call('/ai/status',{code:'QAMANUAL333'}).then(r=>r.json())).status,'needs_review');
  assert.equal(calls,2);
  const technical={code:'QAFAIL444',name:'LG 청소기',category:'청소기',consent:true,mode:'ai'};
  const technicalStart=await second.request.post(base+'/api/product-submissions',{data:technical});
  assert.ok(technicalStart.ok());
  let result;
  for(let i=0;i<50;i++){
    result=await second.request.post(base+'/api/product-submissions',{data:{code:technical.code,mode:'ai-status'}}).then(r=>r.json());
    if(result.status==='needs_review')break;
    await wait(100);
  }
  assert.equal(result.reviewStep,'generation');
  const displayPage=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await signup(displayPage,base,'aiintakedisplay');
  await displayPage.goto(base+'/members#quests');
  assert.equal(await displayPage.getByText('이전 배치 보상 확인',{exact:true}).count(),0);
  const displayOwner=(await displayPage.request.get(base+'/api/members/me').then(r=>r.json())).user.id;
  const post=async(path,data)=>{
    const response=await displayPage.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data:{owner:displayOwner,...data}});
    assert.ok(response.ok(),await response.text());
  };
  const placed=[];
  for(const [code,category] of displays){
    assert.equal((await call('/ai/enqueue',{code,category,name:'LG '+category,owner:displayOwner,consent:true})).status,200);
    let status;
    for(let i=0;i<50;i++){
      status=await call('/ai/status',{code}).then(r=>r.json());
      if(status.status==='pending_review')break;
      await wait(100);
    }
    assert.equal(status?.status,'pending_review');
    const response=await fetch(base+'/api/catalog/sprite?'+new URLSearchParams({category,model:code,view:'front'}));
    assert.equal(response.status,200);
    const meta=JSON.parse(response.headers.get('X-Sprite-Meta'));
    assert.equal(meta.generated,true);
    assert.ok(meta.glass.top.length>30,'canvas screen coordinates saved in the catalog');
    const {width,height}=await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    assert.deepEqual([meta.w,meta.h],[width,height]);
    const k='catalog:'+(category==='TV'?'tv':'monitor')+':'+code;
    await post('dream-photo',{key:k,code,ticket:randomUUID()});
    placed.push({k,id:10+placed.length,x:5+placed.length*26,y:10,turn:0,f:0,e:0});
  }
  const wallet=()=>displayPage.request.get(base+'/api/members/wallet').then(r=>r.json());
  const beforePlacement=await wallet(),layout=JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:placed}});
  assert.equal(beforePlacement.counts.tutorial,undefined);
  await Promise.all([post('save',{key:'dotroom',before:null,value:layout}),post('save',{key:'dotroom',before:null,value:layout})]);
  const afterPlacement=await wallet();
  assert.equal(afterPlacement.points-beforePlacement.points,300);
  assert.equal(afterPlacement.xp-beforePlacement.xp,3);
  assert.equal(afterPlacement.counts.tutorial,1);
  await displayPage.goto(base+'/editor?space=dream&app=thinq');
  await displayPage.locator('#view[data-zoom]:not([aria-busy])').waitFor();
  assert.deepEqual(await displayPage.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A.map(o=>o.id)),[10,11]);
  await displayPage.evaluate(()=>{
    const paint=DotScene.paint;
    window.displayColors=new Set();
    DotScene.paint=function(ctx,room,tone,items,selected,fx,...opts){
      paint.call(this,ctx,room,tone,items,selected,fx,...opts);
      for(const item of items.filter(o=>o.id===10||o.id===11)){
        const {s,x,y}=DotScene.place(room,tone,item);
        const pixels=ctx.getImageData(x,y,s.w,s.h).data;
        const color=item.id===10?[193,138,170]:[255,126,176];
        for(let i=0;i<pixels.length;i+=4)if(color.every((channel,n)=>pixels[i+n]===channel))window.displayColors.add(item.id);
      }
    };
  });
  for(const {id} of placed){
    await tapItem(displayPage,id,'dotroom');
    await displayPage.waitForFunction(id=>window.displayColors.has(id),id);
  }
  console.log('PASS AI TV and monitor publish screen metadata, place, and render distinct in-screen animations.');
  console.log('PASS failed search → supplemental photo → admin preview and digest; manual request without photo; AI redraw preview before apply.');
  console.log('PASS 390x844 camera → AI intake → first placement before review; correction and stable product ID; second account reuse; stale/unauthorized review; reject; failed detection and dedup; digest attachments/ack. External AI and Gmail delivery simulated.');
}finally{
  await browser?.close();if(server.exitCode===null){const end=once(server,'exit');server.kill();await end}
  bridge.closeAllConnections();bridge.close();
}
