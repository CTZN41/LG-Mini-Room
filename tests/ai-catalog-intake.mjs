import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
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
// Simulate the first correction before the approved alias existed in the catalog.
const fixtureDb=new DatabaseSync(dbFile);
try{
  fixtureDb.prepare("DELETE FROM camera_label WHERE label='SQO9EJ1WAN' AND model_code='SQ09EJ1WAN'").run();
}finally{fixtureDb.close()}
process.env.MINIROOM_CATALOG_DB=dbFile;
delete process.env.MINIROOM_PHOTO_BUCKET;
process.env.MINIROOM_REVIEW_EMAIL='qa@example.invalid';
const jpeg=await sharp({create:{width:120,height:180,channels:3,background:'tan'}}).jpeg().toBuffer();
const candidateJpeg=await sharp({create:{width:160,height:180,channels:3,background:'steelblue'}}).jpeg().toBuffer();
const art=async color=>sharp(Buffer.from('<svg width="42" height="60"><rect x="3" y="3" width="36" height="54" fill="'+color+'"/></svg>')).png().toBuffer();
const original=await art('blue'),replacement=await art('red');
const displayArt=await sharp(Buffer.from('<svg width="72" height="62"><path fill="#76768f" d="M4 4h4l59 14v31l-59-14H4z"/><path fill="#181923" d="M7 7l57 13v25L7 32z"/><path fill="#626574" d="M32 42l8 2v8l10 6H21v-4l11-2z"/></svg>')).png().toBuffer();
const fridge='QAFRIDGE817',robotCode='QAROBOT819';
const washer='QAWASH821',washerLid={hingeLeft:[13,8],hingeRight:[32,11],frontLeft:[6,19],frontRight:[25,22],display:[21,6]};
const {validWasherInteraction}=await import('../washer-interaction.mjs');
const washerPixels=Buffer.alloc(38*56*4,255);
assert.equal(validWasherInteraction({type:'front',lid:washerLid},{pixels:washerPixels,w:38,h:56}),null);
assert.deepEqual(validWasherInteraction({type:'top',lid:{...washerLid,display:[19,15]}},{pixels:washerPixels,w:38,h:56}),{washerTopLoad:true});
const verifiedDoors=[[4,7,24,31,14,31,'right'],[4,28,46,31,35,53,'right']];
const displays=new Map([['QATV777','TV'],['QAMON777','모니터']]);
const {resolveScreenGlass}=await import('../public/sprite-screen.mjs');
const w43=96,h43=83,screen43=new Uint8ClampedArray(w43*h43*4);
for(let x=3;x<=91;x++){
  const top=18-Math.floor((x-3)*.145),bottom=65+Math.floor((x-3)*.09);
  for(let y=top;y<=bottom;y++)screen43.set([29,29,29,255],(y*w43+x)*4);
}
const restored=resolveScreenGlass({w:w43,h:h43,pixels:screen43},
  {top:[[5,20],[77,9]],bottom:[[5,63],[77,67]]});
assert.ok(restored.top.at(-1)[0]>=88,'a screen that reaches the lower scan boundary keeps its right edge');
const panel=Buffer.alloc(96*87*4);
for(let x=2;x<94;x++)for(let y=3+Math.floor(x/5);y<=65+Math.floor(x/5);y++)panel[(y*96+x)*4+3]=255;
const fullPanel=resolveScreenGlass({w:96,h:87,pixels:panel},{top:[[4,6],[90,23]],bottom:[[4,63],[90,71]]});
assert.ok(fullPanel.bottom.at(-1)[1]>78,'a standless monitor reaches below the old 85% cutoff');
const {aiService}=await import('../ai-intake/service.mjs');
const {createReviewAccess}=await import('../ai-intake/review-access.mjs');
const access=createReviewAccess('https://review.example.invalid/ai/admin','test-key-'.repeat(4));
const tokenFrom=link=>'Bearer '+new URLSearchParams(new URL(link).hash.slice(1)).get('review');
assert.equal(access.scope(tokenFrom(access.link(code))),code);
assert.equal(access.scope(tokenFrom(access.link(code,{queue:true}))),'*');
assert.equal(access.scope(tokenFrom(access.link(code,{queue:true}))+'x'),null);
let calls=0,redraws=0,chosenReference;
const secondShot='https://www.lge.co.kr/qa/monitor-side.jpg';
let candidateReference,redrawFeedback,fridgeCheckCount=0,fridgeCheckOk=true;
const api=aiService({base:'http://localhost',csrf:'test',reviewAccess:access,enabled:()=>true,analyze:async r=>{
  if(r.code===washer){
    assert.equal(r.view,'washer-parts');
    const png=await sharp(Buffer.from(r.sprite,'base64')).metadata();
    assert.deepEqual([png.width,png.height],[38,56]);
    return {type:'top',lid:washerLid};
  }
  fridgeCheckCount++;
  assert.equal(r.view,'fridge-doors');
  assert.equal(r.code,fridge);
  const png=await sharp(Buffer.from(r.sprite,'base64')).metadata();
  assert.deepEqual([png.width,png.height],[38,56]);
  assert.ok(Buffer.from(r.referencePhoto,'base64').length);
  return {confirmed:true,doors:fridgeCheckOk?verifiedDoors:[[4,7,24,390,14,31,'right']]};
},generate:async r=>{
  if(r.view==='review-set'&&r.code==='SQ09EJ1WAS')return {sale:{
    code:r.code,source:r.officialSource,units:[{code:'SQ09EJ1WAN',category:'에어컨',role:'벽걸이 실내기'}],outdoor:['SQ09EJAU']}};
  if(r.code.startsWith('QASET')){
    return {sale:{code:r.code,source:'https://www.lge.co.kr/product/air-conditioners/'+r.code.toLowerCase(),
      units:[{code:'SQ09EJ1WAN',category:'에어컨',role:'벽걸이 실내기'},
        {code:'QANEW817',category:'에어컨',role:'스탠드 실내기'}],outdoor:['QAOUT817']}};
  }
  if(r.view==='review-photo'){
    assert.equal(r.candidateUrl,secondShot);
    return {photo:candidateJpeg.toString('base64')};
  }
  if(r.code==='QAMON777'&&r.referencePhoto){
    assert.equal(r.projection,'front');
    chosenReference=r.referencePhoto;
    return {art:displayArt.toString('base64')};
  }
  if(r.referencePhoto){
    redraws++;assert.ok(Buffer.from(r.referencePhoto,'base64').length>0);
    if(r.code==='QAFAIL123')candidateReference=Buffer.from(r.referencePhoto,'base64');
    if(r.code===code)redrawFeedback=r.feedback;
    return {art:replacement.toString('base64')};
  }
  calls++;await wait(300);
  if(r.code==='QAFAIL123')return {hold:{reason:'detector_rejected',candidates:[{image:secondShot}],
    firstPage:{page:'https://www.lge.co.kr/product/tvs/qafail123',title:'LG 공식 첫 검색 결과'},
    candidate:{kind:'selected',name:'LG 테스트 TV',model:r.code,photo:candidateJpeg.toString('base64'),
      page:'https://www.lge.co.kr/product/tvs/qafail123',image:'https://static.lge.co.kr/qa/first.jpg'},
  }};
  if(r.code==='QAFAIL444')throw Error('worker_failed');
  if(r.code==='QAYOLO444')throw Error('detector_unavailable');
  if(r.code==='QAYOLO446')throw Error('photo_worker_failed');
  if([fridge,robotCode,washer].includes(r.code)||r.code.startsWith('QAPOINT'))return {photo:jpeg.toString('base64'),art:original.toString('base64'),source:'https://www.lge.co.kr/',name:r.name,verification:{status:'verified'}};
  if(displays.has(r.code))return {candidates:[{image:secondShot,sourceType:'official'}],photo:jpeg.toString('base64'),art:displayArt.toString('base64'),source:'https://www.lge.co.kr/',name:r.name,verification:{status:'verified'}};
  if(r.code!=='QAYOLO445'&&r.code!==code)throw Error('no_single_product');
  return {category:'청소기',photo:jpeg.toString('base64'),art:original.toString('base64'),source:'https://www.lge.co.kr/',name:r.name,verification:{status:r.code===code?'verified':'deferred',score:.91},candidates:[]};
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
    const queued=await call('/ai/enqueue',{owner:code==='QAYOLO444'?'lg-catalog-refresh':'qa-yolo',code,category:'무선청소기',name:'테스트 제품',consent:true});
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
  await signup(page,base,'aiintake1');await page.goto(base+'/editor?space=dream');
  const cameraPosts=[];
  page.on('request',request=>{
    if(request.url().endsWith('/api/product-submissions')&&request.postDataJSON()?.mode==='ai')cameraPosts.push(request.postDataJSON());
  });
  await capture(page,item,'#scanDream',{status:'unregistered',item:{modelCode:code},consent:true});
  const form=page.locator('#requestForm');
  await page.locator('#productRequest[data-phase=processing]').waitFor();
  assert.deepEqual(cameraPosts,[{mode:'ai',code,consent:true}]);
  assert.equal(await form.locator('[name=code]').isVisible(),false);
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
  const fixture=new DatabaseSync(dbFile);
  fixture.prepare("INSERT INTO ai_review_events(code,version,decision,comment,created) VALUES(?,0,'needs_review','older event',?)").run(code,Date.now()-1000);
  fixture.close();
  const pending=await call('/ai/digest').then(r=>r.json());
  assert.equal(pending.send,true);
  const mime=Buffer.from(pending.raw,'base64url').toString();
  assert.equal((mime.match(/Content-ID: <photo/g)||[]).length,0);
  assert.equal((mime.match(/Content-ID: <art/g)||[]).length,0);
  const html=Buffer.from(mime.match(/Content-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/)[1].replace(/\s/g,''),'base64').toString();
  assert.doesNotMatch(html,new RegExp(code+'|QAYOLO445|QAYOLO446'));
  assert.match(html,/QAYOLO444.*공식 신제품/);
  assert.equal(access.scope(tokenFrom(html.match(/href="(https:[^"]+)">검수 열기/)[1])),'*');
  assert.equal((await call('/ai/digest').then(r=>r.json())).send,false);
  assert.equal((await call('/ai/digest/ack',{token:pending.token,messageId:'test-id'})).status,200);
  assert.equal((await call('/ai/digest').then(r=>r.json())).send,false);
  const admin=await browser.newPage();await admin.goto(addr+'/ai/admin?code='+code);
  await admin.locator('#photo').setInputFiles({name:'qa-reference.jpg',mimeType:'image/jpeg',buffer:jpeg});
  await admin.locator('#preview').getByAltText('첨부한 제품 사진').waitFor();
  assert.ok(await admin.locator('[data-act=approve]').isDisabled());
  await admin.locator('#comment').fill('몸체 색상을 반영해 주세요.');
  await admin.getByText('AI로 다시 그려보기',{exact:true}).click();
  const sideBySide=admin.locator('#preview');
  await sideBySide.getByAltText('첨부한 제품 사진').waitFor();
  await sideBySide.getByAltText('적용할 새 도트').waitFor();
  assert.equal(redrawFeedback,'몸체 색상을 반영해 주세요.');
  const savedReview=()=>{
    const log=new DatabaseSync(dbFile,{readOnly:true});
    try{return log.prepare('SELECT decision,comment FROM ai_review_events WHERE code=? AND version=2').get(code)}
    finally{log.close()}
  };
  assert.equal(savedReview(),undefined,'redraw forwards feedback without finalizing the review');
  for(const width of [390,800]){
    await admin.setViewportSize({width,height:844});
    assert.ok(await sideBySide.evaluate(el=>{
      const [photo,dot]=[...el.children].map(figure=>figure.getBoundingClientRect());
      return photo.right<dot.left&&photo.top===dot.top&&dot.right<=window.innerWidth;
    }));
  }
  const interaction=admin.getByRole('dialog',{name:'상호작용 미리보기'});
  const canvasHas=(rgb)=>interaction.locator('canvas').evaluate((c,[r,g,b])=>{
    const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    for(let i=0;i<pixels.length;i+=4)if(pixels[i]===r&&pixels[i+1]===g&&pixels[i+2]===b&&pixels[i+3]===255)return true;
    return false;
  },rgb);
  for(const [gallery,rgb] of [[admin.locator('#assets'),[0,0,255]],[sideBySide,[255,0,0]]]){
    await gallery.getByRole('button',{name:'상호작용 미리보기'}).click();
    await interaction.getByRole('button',{name:'정지'}).click();
    assert.equal(await interaction.getByLabel('동작').locator('option').first().innerText(),'청소기 반응');
    assert.ok(await canvasHas(rgb),'interaction displays art from the selected card');
    const facing=interaction.getByLabel('방향');
    await facing.selectOption('1');
    assert.equal(await facing.locator('option:checked').innerText(),'뒷면');
    assert.ok(await canvasHas(rgb[0]===255?[164,90,90]:[90,90,152]),'estimated rear uses the selected art palette');
    await facing.selectOption('3');
    assert.ok(await canvasHas(rgb),'mirrored front still displays the selected art');
    await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  }
  assert.equal(await admin.locator('#info').count(),0);
  assert.equal(await readPng(),oldArt);
  assert.equal(redraws,1);
  const reviewAhead=(await fetch(addr+'/ai/list').then(r=>r.json())).jobs;
  assert.equal(reviewAhead.length,4);
  const spin=admin.getByRole('dialog',{name:'도트 3D 미리보기'});
  const rotationArt=spin.getByRole('img',{name:'앞면 도트'});
  const rotationStage=spin.locator('#rotation-stage');
  const right=spin.getByRole('button',{name:'오른쪽으로 회전'});
  const left=spin.getByRole('button',{name:'왼쪽으로 회전'});
  const closeSpin=spin.getByRole('button',{name:'3D 미리보기 닫기'});
  const pose=()=>rotationArt.evaluate(img=>img.style.transform);
  const rotationRequests=[];
  const recordRequest=request=>rotationRequests.push(request.method()+' '+request.url());
  for(const gallery of [admin.locator('#assets'),sideBySide]){
    const source=await gallery.locator('[data-art] img').evaluate(img=>img.src);
    admin.on('request',recordRequest);
    await gallery.getByRole('button',{name:'3D로 보기',exact:true}).click();
    await rotationArt.waitFor();
    assert.equal(await rotationArt.evaluate(img=>img.src),source);
    assert.equal(await rotationArt.evaluate(img=>getComputedStyle(img).imageRendering),'pixelated');
    assert.equal(await pose(),'rotateY(0deg) rotateX(0deg)');
    assert.ok(await rotationArt.evaluate(img=>{
      const art=img.getBoundingClientRect(),stage=img.parentElement.getBoundingClientRect();
      return art.top>stage.top&&art.bottom<stage.bottom&&art.left>stage.left&&art.right<stage.right;
    }), 'the original sprite fits within the stage');
    await spin.getByRole('button',{name:'뒷면 보기'}).click();
    await spin.getByText(/뒷면 추정/).waitFor();
    const rearArt=spin.getByRole('img',{name:'뒷면 도트'});
    assert.equal(await pose(),'rotateY(180deg) rotateX(0deg)');
    assert.deepEqual(await rearArt.evaluate(img=>[img.naturalWidth,img.naturalHeight]),
      await rotationArt.evaluate(img=>[img.naturalWidth,img.naturalHeight]));
    await spin.getByRole('button',{name:'앞면 보기'}).click();
    await left.click();
    assert.equal(await pose(),'rotateY(-15deg) rotateX(0deg)');
    await right.click();
    assert.equal(await pose(),'rotateY(0deg) rotateX(0deg)');
    await spin.getByRole('button',{name:'처음 방향'}).click();
    const bounds=await rotationStage.boundingBox();
    await admin.mouse.move(bounds.x+15,bounds.y+15);
    await admin.mouse.down();
    await admin.mouse.move(bounds.x+bounds.width-15,bounds.y+bounds.height-15,{steps:3});
    await admin.mouse.up();
    const [,yaw,pitch]=(await pose()).match(/rotateY\(([-.\d]+)deg\) rotateX\(([-.\d]+)deg\)/);
    assert.ok(Math.abs(Number(yaw))>45);
    assert.equal(Number(pitch),24);
    await spin.getByRole('button',{name:'처음 방향'}).click();
    assert.equal(await pose(),'rotateY(0deg) rotateX(0deg)');
    await closeSpin.click();
    admin.off('request',recordRequest);
  }
  assert.ok(rotationRequests.every(request=>request.startsWith('GET ')),rotationRequests.join(', '));
  assert.deepEqual(await read(),{code,status:'pending_review',version:1});
  assert.equal(await readPng(),oldArt);
  assert.equal((await call('/ai/review',{code,version:1,action:'preview-rotation'})).status,400);
  assert.equal(redraws,1);
  await admin.locator('#comment').fill('앞면 색상 수정');await admin.getByText('수정본 적용',{exact:true}).click();
  await admin.waitForFunction(code=>![...document.querySelector('#jobs').options].some(option=>option.value===code),code);
  assert.equal(await admin.locator('#status').innerText(),'승인했어요.');
  assert.equal(savedReview().decision,'approved');
  assert.equal(savedReview().comment,'앞면 색상 수정');
  assert.equal((await scan()).id,first.id);assert.notEqual(await readPng(),oldArt);assert.ok(await artRevision()>initialRevision);
  assert.equal((await call('/ai/review',{code,version:1,action:'reject',comment:'stale'})).status,409);
  assert.equal((await call('/ai/review',{code,version:2,action:'reject',comment:'bad'},'wrong')).status,403);
  await page.reload();await page.locator('#scanDream').waitFor();
  const second=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await signup(second,base,'aiintake2');await second.goto(base+'/editor?space=dream');await capture(second,item);
  await second.locator('#placeCollected').waitFor();assert.equal(calls,1);
  const rearAsset=()=>fetch(addr+'/ai/asset?code='+code+'&type=rear');
  assert.equal((await rearAsset()).status,404);
  assert.equal(await admin.getByRole('button',{name:'뒷면 저장'}).count(),0);
  await call('/ai/review',{code,version:(await read()).version,action:'reject',comment:'공개 중단'});
  assert.equal((await scan()).status,'review_required');
  const failCode='QAFAIL123';
  const enqueue=()=>call('/ai/enqueue',{code:failCode,category:'TV',name:'검증 보류 TV',owner:'2',consent:true});
  await Promise.all([enqueue(),enqueue()]);
  for(let i=0;i<50;i++){const x=await call('/ai/status',{code:failCode}).then(r=>r.json());if(x.status==='needs_review')break;await wait(100)}
  assert.equal(calls,2);
  assert.equal((await fetch(base+'/api/catalog/scan?code='+failCode).then(r=>r.json())).status,'not_found');
  await second.goto(base+'/editor?space=dream');
  await capture(second,{...item,modelCode:failCode,displayName:'검수용 TV',category:'TV'});
  const fallback=second.locator('#requestForm');
  await fallback.getByText('모델명 확인',{exact:true}).tap();
  assert.equal(await fallback.locator('[name=productName],[name=category],input[type=file]:visible').count(),0);
  await fallback.locator('[name=consent]').check();
  await fallback.getByText('미등록 제품 신청',{exact:true}).tap();
  await second.getByText(/QAFAIL123 제품 검수 요청이 접수됐어요/).waitFor();
  assert.equal(await fallback.getByText('제품 신청',{exact:true}).isVisible(),false);
  assert.equal(await fallback.getByRole('button',{name:'확인',exact:true}).isVisible(),true);
  for(const [width,height] of [[320,568],[360,780],[390,844],[1100,900]]){
    await second.setViewportSize({width,height});
    const box=await second.locator('#productRequest').boundingBox();
    assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=height+1);
    assert.ok(await fallback.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const frame=await second.locator('body').boundingBox();
    assert.ok(box.x>=frame.x&&box.x+box.width<=frame.x+frame.width+1);
    const scroll=await fallback.evaluate(el=>{
      el.scrollTop=el.scrollHeight;
      const action=el.querySelector('#requestConfirm').getBoundingClientRect();
      return {visible:action.bottom<=el.getBoundingClientRect().bottom+1,header:el.closest('dialog').querySelector('header').getBoundingClientRect().top};
    });
    assert.ok(scroll.visible&&scroll.header>=box.y);
    if(width===390 && process.env.MINIROOM_INTAKE_SCREENSHOT){
      await second.screenshot({path:process.env.MINIROOM_INTAKE_SCREENSHOT});
    }

  }
  await second.setViewportSize({width:390,height:844});
  await fallback.locator('[name=photo]').setInputFiles({name:'tv.jpg',mimeType:'image/jpeg',buffer:jpeg});
  await fallback.locator('[name=photoConsent]').check();
  await fallback.getByText('사진 추가하기',{exact:true}).tap();
  await second.getByText(/QAFAIL123 검수에 본체 사진을 추가했어요/).waitFor();
  const adminPhoto=await fetch(addr+'/ai/asset?code='+failCode+'&type=photo');
  assert.equal(adminPhoto.status,200);
  assert.equal((await sharp(Buffer.from(await adminPhoto.arrayBuffer())).metadata()).width,120);
  const supplement=await call('/ai/digest').then(r=>r.json());
  const supplementMime=Buffer.from(supplement.raw,'base64url').toString();
  assert.match(supplementMime,/Content-ID: <photo/);
  assert.match(supplementMime,/Content-ID: <candidate/);
  const supplementHtml=Buffer.from(supplementMime.match(/Content-Type: text\/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/)[1].replace(/\s/g,''),'base64').toString();
  assert.match(supplementHtml,/Luna가 처음 선택한 사진/);
  assert.match(supplementHtml,/카메라 · 자동 검증 보류/);
  assert.match(supplementHtml,/https:\/\/static\.lge\.co\.kr\/qa\/first\.jpg/);
  await admin.goto(addr+'/ai/admin?code='+failCode);
  await admin.getByAltText('Luna가 처음 선택한 사진').waitFor();
  assert.equal(await admin.locator('#sources [data-choice]').count(),1);
  await admin.getByAltText('사용자 첨부 사진').waitFor();
  const candidateAsset=await fetch(addr+'/ai/asset?type=candidate&code='+failCode);
  assert.equal(candidateAsset.headers.get('content-type'),'image/jpeg');
  const candidateBytes=Buffer.from(await candidateAsset.arrayBuffer());
  assert.equal((await fetch(addr+'/ai/asset?type=art&code='+failCode)).status,404);
  await admin.getByRole('button',{name:'이 사진으로 도트 생성'}).click();
  await admin.getByAltText('적용할 새 도트').waitFor();
  assert.deepEqual(candidateReference,candidateBytes);
  assert.equal((await call('/ai/status',{code:failCode}).then(r=>r.json())).status,'needs_review');
  assert.equal((await fetch(base+'/api/catalog/scan?code='+failCode).then(r=>r.json())).status,'not_found');
  await admin.getByRole('button',{name:'수정본 적용'}).click();
  await admin.waitForFunction(code=>![...document.querySelector('#jobs').options].some(option=>option.value===code),failCode);
  assert.equal((await call('/ai/status',{code:failCode}).then(r=>r.json())).status,'approved');
  assert.equal((await fetch(base+'/api/catalog/scan?code='+failCode).then(r=>r.json())).status,'collectible');
  const publishedPhoto=await fetch(addr+'/ai/asset?type=photo&code='+failCode);
  assert.deepEqual(Buffer.from(await publishedPhoto.arrayBuffer()),candidateBytes);
  await second.goto(base+'/editor?space=dream');
  await capture(second,{...item,modelCode:'QAMANUAL333'});
  await fallback.getByText('모델명 확인',{exact:true}).tap();
  assert.equal(await fallback.locator('#requestConfirm').isVisible(),false);
  await fallback.locator('[name=consent]').check();
  await fallback.getByText('미등록 제품 신청',{exact:true}).tap();
  await second.getByText(/QAMANUAL333 제품 검수 요청이 접수됐어요/).waitFor();
  await fallback.getByRole('button',{name:'확인',exact:true}).tap();
  await second.locator('#productRequest').waitFor({state:'hidden'});
  assert.equal((await call('/ai/status',{code:'QAMANUAL333'}).then(r=>r.json())).status,'needs_review');
  await admin.goto(addr+'/ai/admin?code=QAMANUAL333');
  await admin.getByRole('heading',{name:/QAMANUAL333/}).waitFor();
  assert.equal(await admin.getByRole('button',{name:'이 사진으로 도트 생성'}).isVisible(),false);
  await admin.locator('#review-category').selectOption('청소기');
  await admin.locator('#assign-category').click();
  await admin.locator('#classify').waitFor({state:'hidden'});
  assert.equal(calls,3);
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
  assert.equal((await call('/ai/digest/ack',{token:supplement.token,messageId:'test-hold'})).status,200);
  const unclassified=await call('/ai/digest').then(r=>r.json());
  assert.equal(unclassified.send,true);
  assert.equal((await call('/ai/digest/ack',{token:unclassified.token,messageId:'test-category'})).status,200);
  assert.equal((await call('/ai/digest').then(r=>r.json())).send,false);
  // Replay a photo hold and a failed status read without resubmitting the model.
  const notice=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await signup(notice,base,'reviewnotice');await notice.goto(base+'/editor?space=dream');
  const modes=[],replies=[{status:'queued'},{status:'needs_review',reviewStep:'photo',photoIssue:'no_candidates'},
    {status:'processing'},{status:'unknown'},{status:'needs_review',reviewStep:'generation'},
    {status:'needs_review',reviewStep:'duplicate'}];
  await notice.route('**/api/product-submissions',route=>{
    modes.push(route.request().postDataJSON().mode);
    return route.fulfill({json:{code:'W17WTA',...replies.shift()}});
  });
  const requestNotice=()=>capture(notice,item,'#scanDream',{status:'unregistered',item:{modelCode:'W17WTA'},consent:true});
  const closeNotice=()=>notice.locator('#requestConfirm').tap();
  await requestNotice();
  await notice.getByText(/W17WTA 제품 검수 요청이 접수됐어요/).waitFor({timeout:6000});
  assert.ok(await notice.locator('#requestForm [name=photo]').isVisible());
  assert.equal(await notice.getByText('사진 없이 검수 요청').count(),0);
  await wait(2200);
  assert.deepEqual(modes,['ai','ai-status']);
  await closeNotice();
  await requestNotice();
  await notice.getByRole('button',{name:'신청 상태 확인',exact:true}).tap();
  await notice.getByText(/W17WTA 제품 검수 요청이 접수됐어요/).waitFor();
  assert.equal(await notice.locator('#requestForm [name=photo]').isVisible(),false);
  await closeNotice();await requestNotice();
  await notice.getByText(/기존 제품과 같은 모델인지/).waitFor();
  assert.deepEqual(modes,['ai','ai-status','ai','ai-status','ai-status','ai']);
  await notice.close();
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
    const name=category==='TV'?'LG 스탠바이미 QA TV 777':'LG '+category;
    assert.equal((await call('/ai/enqueue',{code,category,name,owner:displayOwner,consent:true})).status,200);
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
  await admin.route(secondShot,route=>route.fulfill({body:candidateJpeg,contentType:'image/jpeg'}));
  await admin.goto(addr+'/ai/admin?code=QAMON777');
  await admin.setViewportSize({width:390,height:844});
  const editSaved=admin.locator('#assets').getByRole('button',{name:'상호작용 설정'});
  await editSaved.click();
  await admin.locator('#region-x').fill('12');
  await admin.locator('#region-x').press('Tab');
  await admin.locator('#try-region').click();
  await admin.locator('#save-region').click();
  await interaction.getByText(/영역을 저장했어요/).waitFor();
  await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  const monitorMeta=async()=> (await fetch(addr+'/ai/asset?type=interaction&code=QAMON777').then(r=>r.json())).meta;
  const savedMeta=await monitorMeta();
  assert.equal(savedMeta.glass.top[0][0],12);
  assert.equal(savedMeta.manualInteraction,true);
  assert.equal((await call('/ai/status',{code:'QAMON777'}).then(r=>r.json())).status,'pending_review');
  assert.equal((await call('/ai/review',{code:'QAMON777',action:'save-interaction',version:1,interaction:savedMeta})).status,409);
  assert.equal((await call('/ai/review',{code:'QAMON777',action:'save-interaction',version:2,interaction:{...savedMeta,glass:null}})).status,400);
  assert.equal((await call('/ai/review',{code:'QAMON777',action:'candidate-photo',version:2,index:99})).status,400);
  await admin.locator('#sources summary').click();
  await admin.locator('[data-choice]').first().click();
  await admin.getByAltText('선택한 후보 사진').waitFor();
  await admin.locator('#projection').selectOption('front');
  const beforeFailure=await admin.getByAltText('선택한 후보 사진').getAttribute('src');
  await admin.route('**/ai/review',route=>route.fulfill({status:503,json:{error:'테스트 중 생성 실패'}}),{times:1});
  await admin.locator('[data-act=preview-redraw]').click();
  await admin.getByText('테스트 중 생성 실패').waitFor();
  assert.equal(await admin.getByAltText('선택한 후보 사진').getAttribute('src'),beforeFailure);
  await admin.locator('[data-act=preview-redraw]').click();
  await admin.locator('#preview').getByRole('button',{name:'상호작용 설정'}).click();
  assert.equal(await admin.getByAltText('선택한 후보 사진').getAttribute('src'),'data:image/jpeg;base64,'+chosenReference);
  await admin.locator('#try-region').click();
  await interaction.getByText(/수정본 적용 시/).waitFor();
  assert.ok(await canvasHas([34,38,74]),'manual monitor screen shows the game');
  await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  await admin.locator('[data-act=replace]').click();
  await admin.waitForFunction(()=>![...document.querySelector('#jobs').options].some(option=>option.value==='QAMON777'));
  assert.equal((await monitorMeta()).manualInteraction,true);
  const photoBytes=await fetch(addr+'/ai/asset?type=photo&code=QAMON777').then(r=>r.arrayBuffer());
  assert.equal(Buffer.from(photoBytes).toString('base64'),chosenReference);
  console.log('PASS selected candidate matches AI input and saved photo, editable screen works before and after redraw.');
  const rear=await art('green');
  const rearHash=createHash('sha256').update(rear).digest('hex');
  const {width:w,height:h}=await sharp(rear).metadata();
  const cabinet=new DatabaseSync(dbFile);
  cabinet.prepare('INSERT INTO catalog_sprite_images VALUES(?,?)').run(rearHash,rear);
  cabinet.prepare(`INSERT INTO catalog_sprite_views(product_id,view,asset,meta)
    SELECT product_id,'rear',?,? FROM ai_intake WHERE code='QATV777'`).run(rearHash,JSON.stringify({w,h,ax:21,ay:58}));
  cabinet.prepare("UPDATE ai_intake SET version=version+1 WHERE code='QATV777'").run();
  cabinet.prepare(`INSERT INTO ai_review_events(code,version,decision,comment,created)
    SELECT code,version,'sprite_updated','QA rear sprite',? FROM ai_intake WHERE code='QATV777'`).run(Date.now());
  cabinet.close();
  await admin.locator('#reload').click();
  await admin.getByLabel('검수 모델').selectOption('QATV777');
  await admin.locator('#assets').getByRole('button',{name:'3D로 보기'}).click();
  await spin.getByRole('button',{name:'뒷면 보기'}).click();
  await spin.getByText('저장된 뒷면 도트',{exact:true}).waitFor();
  assert.ok(await spin.getByRole('img',{name:'뒷면 도트'}).evaluate(async img=>{
    await img.decode();
    const c=document.createElement('canvas');
    c.width=img.naturalWidth;c.height=img.naturalHeight;
    const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
    const middle=ctx.getImageData(c.width>>1,c.height>>1,1,1).data;
    return middle[0]===0&&middle[1]===128&&middle[2]===0&&middle[3]===255;
  }));
  await closeSpin.click();
  await admin.locator('#assets').getByRole('button',{name:'상호작용 미리보기'}).click();
  await interaction.getByRole('button',{name:'정지'}).click();
  await interaction.getByLabel('방향').selectOption('1');
  assert.ok(await canvasHas([0,128,0]),'interaction uses the same saved rear as the rotation preview');
  await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  await admin.emulateMedia({reducedMotion:'reduce'});
  await admin.locator('#assets').getByRole('button',{name:'상호작용 미리보기'}).click();
  const play=interaction.getByRole('button',{name:'재생',exact:true});
  const videoCanvas=interaction.locator('canvas');
  await play.waitFor();
  await admin.waitForFunction(()=>!document.querySelector('#interaction-play').disabled);
  assert.equal(await canvasHas([39,55,90]),false,'reduced motion waits for explicit playback');
  const screenMask=await videoCanvas.evaluate(c=>{
    const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data,screen=[];
    let top=c.height,bottom=-1;
    for(let i=0;i<d.length;i+=4){
      if(!d[i+3])continue;
      const y=Math.floor(i/4/c.width);
      top=Math.min(top,y);bottom=Math.max(bottom,y);
      if(d[i]===24&&d[i+1]===25&&d[i+2]===35)screen.push(i);
    }
    return {screen,height:bottom-top+1};
  });
  assert.ok(screenMask.height>=64,'the appliance is framed at a readable zoom: '+screenMask.height);
  assert.ok(screenMask.screen.length>300);
  await play.click();
  const firstFrame=await videoCanvas.evaluate(c=>c.toDataURL());
  await admin.waitForFunction(first=>document.querySelector('#interaction-canvas').toDataURL()!==first,firstFrame);
  const filmCoverage=await videoCanvas.evaluate((c,screen)=>{
    const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    return screen.filter(i=>d[i]!==24||d[i+1]!==25||d[i+2]!==35).length/screen.length;
  },screenMask.screen);
  assert.ok(filmCoverage>.65,'video covers the whole panel inside the bezel: '+filmCoverage);
  await interaction.getByRole('button',{name:'정지',exact:true}).click();
  assert.equal(await canvasHas([39,55,90]),false);
  await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  await admin.emulateMedia({reducedMotion:'no-preference'});

  await admin.locator('#art').setInputFiles({name:'updated-dot.png',mimeType:'image/png',buffer:replacement});
  await admin.locator('#preview').getByRole('button',{name:'상호작용 미리보기'}).click();
  await interaction.getByRole('button',{name:'정지'}).click();
  assert.ok(await canvasHas([255,0,0]),'an uploaded PNG can be previewed before applying it');
  await interaction.getByLabel('방향').selectOption('1');
  assert.equal(await interaction.getByLabel('방향').locator('option:checked').innerText(),'뒷면');
  assert.equal(await canvasHas([0,128,0]),false,'uploads never pair with the old saved rear');
  await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  const rearIndex=await fetch(base+'/api/catalog/models?labels=1').then(r=>r.json());
  assert.equal(rearIndex.find(row=>row[1]==='QATV777')?.[9]?.rearPng,rear.toString('base64'));
  await displayPage.reload();
  await displayPage.evaluate(()=>ProductCatalog.loadModels());
  await displayPage.waitForFunction(()=>{
    if(typeof DotScene==='undefined'||typeof ProductCatalog==='undefined')return false;
    const k='catalog:tv:QATV777',item=ProductCatalog.restore(DotScene.products,k);
    if(item?.body?.shape!=='tvMobile'||!ProductCatalog.reviewedArt(k)?.rear)return false;
    const {s}=DotScene.place('A','pink',{k,x:10,y:10,turn:1,f:1,e:0});
    return s.reviewed&&!s.glass&&s.pixels.some((value,i)=>i%4===1&&value>90&&s.pixels[i-1]<20);
  },undefined,{timeout:8000}).catch(async error=>{
    const state=await displayPage.evaluate(()=>{
      const k='catalog:tv:QATV777',img=ProductCatalog.reviewedArt(k);
      return {body:DotScene.products[k]?.body?.shape,hasArt:Boolean(img),hasRear:Boolean(img?.rear)};
    });
    throw Object.assign(error,{catalogState:state});
  });
  await admin.goto(addr+'/ai/admin?code=QATV777');
  await admin.getByRole('heading',{name:/QATV777/}).waitFor();
  await admin.getByRole('button',{name:'승인',exact:true}).click();
  await admin.waitForFunction(()=>![...document.querySelector('#jobs').options].some(option=>option.value==='QATV777'));
  assert.equal((await call('/ai/status',{code:'QATV777'}).then(r=>r.json())).status,'approved');
  assert.equal((await call('/ai/enqueue',{code:fridge,category:'냉장고',name:'QA 상하 2도어 냉장고',owner:displayOwner,consent:true})).status,200);
  for(let i=0;i<35;i++){
    if((await call('/ai/status',{code:fridge}).then(r=>r.json())).status==='pending_review')break;
    await wait(100);
  }
  const storedFridge=async()=>await fetch(addr+'/ai/asset?type=interaction&code='+fridge).then(r=>r.json());
  assert.deepEqual((await storedFridge()).meta?.fridgeDoors,verifiedDoors);
  assert.equal(fridgeCheckCount,1);
  const fridgeIndex=await fetch(base+'/api/catalog/models?labels=1').then(r=>r.json());
  assert.deepEqual(fridgeIndex.find(row=>row[1]===fridge)?.[9]?.fridgeDoors,verifiedDoors);
  await admin.goto(addr+'/ai/admin?code='+fridge);
  await admin.getByRole('heading',{name:new RegExp(fridge)}).waitFor();
  await admin.locator('#assets').getByRole('button',{name:'상호작용 미리보기'}).click();
  await admin.waitForFunction(()=>!document.querySelector('#interaction-play').disabled);
  await admin.waitForFunction(()=>{
    const c=document.querySelector('#interaction-canvas'),data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    const shelves=[];
    for(let i=0;i<data.length;i+=4){
      if(data[i]===255&&data[i+1]===243&&data[i+2]===212&&data[i+3]===255)shelves.push(Math.floor(i/4/c.width));
    }
    return shelves.length>100&&Math.max(...shelves)-Math.min(...shelves)>36;
  });
  await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  await editSaved.click();
  await admin.locator('#hinge').selectOption('left');
  await admin.locator('#try-region').click();
  await admin.locator('#save-region').click();
  await interaction.getByText(/영역을 저장했어요/).waitFor();
  await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  assert.equal((await storedFridge()).meta.fridgeDoors[0][6],'left');
  fridgeCheckOk=false;
  await admin.locator('#comment').fill('테스트 떼기');
  await admin.getByRole('button',{name:'AI로 다시 그려보기'}).click();
  await admin.locator('#preview').getByRole('button',{name:'상호작용 미리보기'}).click();
  await interaction.getByText('이 도트의 문 위치는 검수 대기 중이에요.').waitFor();
  assert.equal(await canvasHas([255,243,212]),false);
  await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  assert.equal((await storedFridge()).meta.fridgeDoors[0][6],'left');
  await admin.getByRole('button',{name:'수정본 적용',exact:true}).click();
  await admin.getByText('승인했어요.',{exact:true}).waitFor();
  assert.equal((await storedFridge()).meta.fridgeDoors,undefined);
  console.log('PASS AI fridge generates door regions from the normalized image, publishes verified coordinates and drops invalid coordinates after art replacement.');
  assert.equal((await call('/ai/enqueue',{code:robotCode,category:'로봇청소기',name:'QA 이동 로봇청소기',owner:displayOwner,consent:true})).status,200);
  for(let i=0;i<35;i++){
    if((await call('/ai/status',{code:robotCode}).then(r=>r.json())).status==='pending_review')break;
    await wait(100);
  }
  await admin.emulateMedia({reducedMotion:'reduce'});
  await admin.goto(addr+'/ai/admin?code='+robotCode);
  await admin.locator('#assets').getByRole('button',{name:'상호작용 미리보기'}).click();
  await admin.waitForFunction(()=>!document.querySelector('#interaction-play').disabled);
  await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  await admin.evaluate(()=>{
    const create=DotScene.interactionPreview;
    DotScene.interactionPreview=(...args)=>{
      const draw=create(...args);
      window.previewRobot=draw;
      return draw;
    };
  });
  await admin.locator('#assets').getByRole('button',{name:'상호작용 미리보기'}).click();
  await admin.waitForFunction(()=>!document.querySelector('#interaction-play').disabled);
  assert.deepEqual(await interaction.getByLabel('동작').locator('option').allTextContents(),['자동 청소']);
  const centroids=await interaction.locator('canvas').evaluate(c=>{
    const ctx=c.getContext('2d');
    function centroid(time){
      window.previewRobot(ctx,{kind:'robot_vacuum',turn:0,time,playing:true});
      const data=ctx.getImageData(0,0,c.width,c.height).data;
      let x=0,y=0,count=0;
      for(let i=0;i<data.length;i+=4)if(data[i]===0&&data[i+1]===0&&data[i+2]===255&&data[i+3]===255){
        x+=(i/4)%c.width;y+=Math.floor(i/4/c.width);count++;
      }
      if(!count)throw Error('robot body missing');
      return [Math.round(x/count),Math.round(y/count)];
    }
    return [0,2200,5000,10400].map(centroid);
  });
  assert.ok(Math.abs(centroids[0][0]-centroids[1][0])>16,'the body travels far enough to see the movement');
  assert.ok(Math.abs(centroids[0][0]-centroids[2][0])>28,'the body traverses the route');
  assert.deepEqual(centroids[0],centroids[3],'the preview returns to its start');
  await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  console.log('PASS robot interaction preview moves the submitted dot and returns to its start.');
  assert.equal((await call('/ai/enqueue',{code:washer,category:'세탁기',name:'QA 통돌이 세탁기',owner:displayOwner,consent:true})).status,200);
  for(let i=0;i<40;i++){
    if((await call('/ai/status',{code:washer}).then(r=>r.json())).status==='pending_review')break;
    await wait(100);
  }
  const washerMeta={washerTopLoad:true,washerLid};
  const washerIndex=await fetch(base+'/api/catalog/models?labels=1').then(r=>r.json());
  assert.deepEqual(washerIndex.find(row=>row[1]===washer)?.[9]?.washerInteraction,washerMeta);
  await admin.goto(addr+'/ai/admin?code='+washer);
  await admin.locator('#assets').getByRole('button',{name:'상호작용 미리보기'}).click();
  await admin.waitForFunction(()=>!document.querySelector('#interaction-play').disabled);
  assert.deepEqual(await interaction.getByLabel('동작').locator('option').allTextContents(),['뚜껑 열고 닫기','세탁 동작']);
  await interaction.getByRole('button',{name:'재생'}).click();
  await admin.waitForFunction(()=>{
    const c=document.querySelector('#interaction-canvas');
    return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((value,i,a)=>
      i%4===0&&value===48&&a[i+1]===55&&a[i+2]===67&&a[i+3]===255);
  });
  await interaction.getByLabel('동작').selectOption('1');
  await admin.waitForFunction(()=>{
    const c=document.querySelector('#interaction-canvas');
    return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((value,i,a)=>
      i%4===0&&value===195&&a[i+1]===234&&a[i+2]===219&&a[i+3]===255);
  });
  await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  await editSaved.click();
  await admin.locator('#regions').waitFor();
  assert.equal(await admin.locator('#region-type').inputValue(),'lid');
  await admin.locator('#handle').selectOption('4');
  await admin.locator('#region-x').fill('22');
  await admin.locator('#region-x').press('Tab');
  await admin.locator('#try-region').click();
  await admin.locator('#save-region').waitFor();
  await interaction.getByRole('button',{name:'상호작용 미리보기 닫기'}).click();
  await admin.locator('[data-act=approve]').click();
  await admin.waitForFunction(code=>![...document.querySelector('#jobs').options].some(option=>option.value===code),washer);
  const updatedWasher=await fetch(addr+'/ai/asset?type=interaction&code='+washer).then(r=>r.json());
  assert.deepEqual(updatedWasher.meta.washerInteraction.washerLid.display,[22,6]);
  for(const [i,category] of ['에어컨','제습기','공기청정기','가습기','건조기'].entries()){
    const code='QAPOINT'+(901+i),key=category==='가습기'?'mistOutlet':category==='건조기'?'drumCenter':'outlet';
    assert.equal((await call('/ai/enqueue',{code,category,name:'QA '+category,owner:displayOwner,consent:true})).status,200);
    for(let j=0;j<40;j++){
      if((await call('/ai/status',{code}).then(r=>r.json())).status==='pending_review')break;
      await wait(100);
    }
    await admin.goto(addr+'/ai/admin?code='+code);
    await editSaved.click();
    await admin.locator('#regions').waitFor();
    assert.equal(await admin.locator('#region-type').inputValue(),key);
    await admin.locator('#region-canvas').click();
    await admin.locator('#try-region').click();
    await admin.locator('#save-region').click();
    await interaction.getByText(/영역을 저장했어요/).waitFor();
    const sprite=await fetch(base+'/api/catalog/sprite?'+new URLSearchParams({category,model:code,view:'front'}));
    const point=JSON.parse(sprite.headers.get('X-Sprite-Meta'))[key];
    assert.ok(Math.abs(point[0]-19)<=1&&Math.abs(point[1]-28)<=1,category+' updated point '+point);
  }
  await page.goto(base+'/editor?space=dream');
  await capture(page,{...item,modelCode:'FQ18GC2EB2',category:'에어컨'});
  const options=page.locator('dialog.camera-ask');
  await options.getByText(/스탠드 실내기 FQ18GC2EBN/).waitFor();
  await options.getByText(/벽걸이 실내기 SQ06GA1WAJ/).click();
  await page.locator('#placeCollected').waitFor();
  const scanSale=code=>fetch(base+'/api/catalog/scan?code='+code).then(r=>r.json());
  const saleSource='https://www.lge.co.kr/product/air-conditioners/qaset817';
  const proposal={code:'QASET817',officialSource:saleSource,preview:true};
  const planned=await call('/ai/catalog-resolve',proposal).then(r=>r.json());
  assert.deepEqual(planned.components.map(u=>u.status),['collectible','not_found']);
  assert.equal((await scanSale(proposal.code)).status,'not_found');
  assert.equal((await call('/ai/catalog-resolve',{...proposal,officialSource:'https://example.org/product/air-conditioners/qaset817'})).status,400);
  const setRequest={owner:'qa-set',consent:true,category:'에어컨',name:'LG 세트',code:proposal.code};
  assert.equal((await call('/intake',{...setRequest,manualReview:true})).status,200);
  await admin.goto(addr+'/ai/admin?code='+proposal.code);
  await admin.locator('#set-check summary').click();
  await admin.locator('#set-url').fill(saleSource);
  await admin.locator('#set-preview').click();
  await admin.locator('#set-apply').waitFor();
  assert.match(await admin.locator('#set-plan').innerText(),/SQ09EJ1WAN.*기존 제품 연결[\s\S]*QANEW817[\s\S]*QAOUT817.*제외/);
  assert.equal((await scanSale(proposal.code)).status,'not_found');
  await admin.locator('#set-apply').click();
  await admin.getByText('QASET817 구성품을 연결했어요.').waitFor();
  assert.deepEqual(await scanSale(proposal.code),planned);
  assert.equal((await scanSale('QAOUT817')).reasons[0],'outdoor_unit');
  assert.equal((await call('/ai/status',{code:'QAOUT817'}).then(r=>r.json())).status,'unknown');
  const typo='SQO9EJ1WAN',officialSource='https://www.lge.co.kr/product/air-conditioners/sq09ej1was-akor';
  assert.equal((await call('/intake',{...setRequest,code:typo,manualReview:true})).status,200);
  const heldTypo=await call('/ai/status',{code:typo}).then(r=>r.json());
  assert.equal(heldTypo.reviewStep,'duplicate');
  const correction={code:typo,officialSource:officialSource+'?utm_source=test#detail',action:'preview-set',version:heldTypo.version};
  const plan=await call('/ai/review',correction).then(r=>r.json());
  assert.equal(plan.result.observed,typo);
  assert.equal((await scanSale(typo)).status,'not_found');
  assert.equal((await call('/ai/review',{...correction,action:'apply-set'})).status,409);
  assert.equal((await call('/ai/review',{...correction,action:'apply-set',confirmed:JSON.stringify(plan.sale)})).status,200);
  assert.equal((await scanSale(typo)).id,(await scanSale('SQ09EJ1WAN')).id);
  const auto={...setRequest,code:'QASET818'};
  assert.equal((await call('/ai/enqueue',auto)).status,200);
  for(let i=0;i<40&&(await scanSale(auto.code)).status==='not_found';i++)await wait(100);
  assert.equal((await scanSale(auto.code)).status,'component_selection');
  const check=new DatabaseSync(dbFile,{readOnly:true});
  assert.equal(check.prepare("SELECT COUNT(*) n FROM ai_intake WHERE code='QANEW817'").get().n,1);
  assert.equal(check.prepare("SELECT COUNT(*) n FROM ai_intake WHERE code LIKE 'QASET%' AND status='components' AND product_id IS NULL").get().n,2);
  check.close();
  console.log('PASS camera and admin package resolution, protected preview, ID reuse, outdoor exclusion and queued child deduplication.');
  console.log('PASS manual outlet and drum positions survive preview and reach the room catalog for all five families.');
  console.log('PASS AI top loader stores lid and control coordinates, opens the lid and lights the console in review.');
  console.log('PASS AI TV and monitor publish screen metadata, place, and render distinct in-screen animations.');
  console.log('PASS failed search → supplemental photo → admin preview and digest; manual request without photo; AI redraw preview before apply.');
  console.log('PASS 390x844 camera → AI intake → first placement before review; correction and stable product ID; second account reuse; stale/unauthorized review; reject; failed detection and dedup; digest attachments/ack. External AI and Gmail delivery simulated.');
}finally{
  await browser?.close();if(server.exitCode===null){const end=once(server,'exit');server.kill();await end}
  bridge.closeAllConnections();bridge.close();
}
