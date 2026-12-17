import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import sharp from 'sharp';
import {docker,dockerWorkflow,headerCredential,importIntakeCredential,importWorkflow} from '../ai-intake/n8n-docker.mjs';

const withServer=createRequire(import.meta.url)('./member-server.cjs');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check,label){
  for(let attempt=0;attempt<100;attempt++){
    if(await check())return;
    await wait(180);
  }
  throw Error('확인 시간 초과 · '+label);
}
if(!process.env.MINIROOM_N8N_FIXTURE_DIR){
  const dir=await mkdtemp(join(tmpdir(),'miniroom-n8n-test-'));
  let result;
  try{
    result=spawnSync(process.execPath,[fileURLToPath(import.meta.url)],{stdio:'inherit',windowsHide:true,
      env:{...process.env,MINIROOM_N8N_FIXTURE_DIR:dir}});
  }finally{
    await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
  process.exit(result.status??1);
}

const dir=process.env.MINIROOM_N8N_FIXTURE_DIR;
const database=join(dir,'catalog.sqlite');
const baseDb=new DatabaseSync('data/lg_appliances.db',{readOnly:true});
baseDb.prepare('VACUUM INTO ?').run(database);
baseDb.close();
process.env.MINIROOM_CATALOG_DB=database;
process.env.MINIROOM_REVIEW_EMAIL='integration@example.invalid';
delete process.env.MINIROOM_PHOTO_BUCKET;
const {aiService}=await import('../ai-intake/service.mjs');
const photo=(await sharp({create:{width:100,height:160,channels:3,background:'#f3ede8'}}).jpeg().toBuffer()).toString('base64');
const art=(await sharp(Buffer.from('<svg width="85" height="95"><rect x="9" y="14" width="64" height="62" fill="#262737"/></svg>')).png().toBuffer()).toString('base64');
const camera='QAN8NCAMERA30',manual='QAN8NMANUAL30',weekly='QAN8NLG30',bundle='QAN8NBUNDLE30',existing='27U411A';
const sale='QAN8NSET30',child='QAN8NAC30',outdoor='QAN8NOUT30',indoor='SQ09EJ1WAN';
const salePage='https://www.lge.co.kr/product/air-conditioners/'+sale.toLowerCase();
const officialModel='https://www.lge.co.kr/product/monitors/'+weekly.toLowerCase();
const generated=[],mail=[],requests=[];
let rejectMail=true,reviewBase,ai;
const htmlModel=(code,label='LG 단품')=>`<title>${label} | ${code} | 모니터 | LG전자</title><script type="application/ld+json">${JSON.stringify({'@type':'Product',model:code,sku:code+'.AKR'})}</script>`;
const generate=async row=>{
  if(row.view==='review-set'){
    assert.equal(row.officialSource,salePage);
    return {sale:{code:sale,source:salePage,outdoor:[outdoor],units:[
      {code:indoor,category:'에어컨',role:'벽걸이 실내기'},{code:child,category:'에어컨',role:'스탠드 실내기'}]}};
  }
  generated.push(row);
  if(row.code===child)return {hold:{reason:'no_single_product'}};
  if(row.code===camera)return {hold:{reason:'detector_rejected',candidate:{kind:'selected',model:camera,name:row.name,photo}}};
  return {art,photo,source:row.officialSource,name:row.name,selected:{page:row.officialSource,sourceType:'official'},verification:{status:'verified'}};
};
const review=createServer(async(req,res)=>{
  const reqUrl=new URL(req.url,reviewBase);
  const path=reqUrl.pathname;
  const send=(value,type='application/json')=>res.writeHead(200,{'Content-Type':type}).end(type==='application/json'?JSON.stringify(value):value);
  try{
    if(req.method==='POST')assert.equal(req.headers.host,new URL(reviewBase).host);
    const parts=[];for await(const chunk of req)parts.push(chunk);
    const body=parts.length?JSON.parse(Buffer.concat(parts).toString()):null;
    requests.push({path,code:body?.code,viaN8n:req.headers['x-fixture-n8n']==='1'});
    if(path==='/lg-home')return send('<section data-area="메인 최신 제품 소식 영역">'+
      '<a href="/air-conditioners/'+sale.toLowerCase()+'">세트</a>'+
      [weekly,existing,bundle].map(code=>'<a href="/monitors/'+code.toLowerCase()+'">제품</a>').join('')+'</section>','text/html');
    if(path.startsWith('/lg-model/')){
      const code=path.split('/').at(-1).toUpperCase();
      if(code===sale)return send(htmlModel(code,'LG 2in1').replace('모니터','에어컨')+
        '<dl><dt>구성품</dt><dd>'+child+' (실내기)</dd></dl>','text/html');
      return send(htmlModel(code,code===bundle?'LG 세트':'LG 단품'),'text/html');
    }
    if(path==='/gmail-fixture'){
      mail.push(body.raw);
      if(rejectMail)return res.writeHead(502).end();
      return send({id:'fixture-message-id'});
    }
    return await ai(path,req,reqUrl,body,send);
  }catch(error){res.writeHead(error.status||500,{'Content-Type':'application/json'}).end(JSON.stringify({error:error.message}))}
});
review.listen(0,'127.0.0.1');await once(review,'listening');
const reviewPort=review.address().port;
reviewBase='http://127.0.0.1:'+reviewPort;
ai=aiService({csrf:'fixture',base:reviewBase,enabled:()=>true,generate});
process.env.MINIROOM_REVIEW_PORT=String(reviewPort);
const container='miniroom-n8n-fixture-'+randomUUID().slice(0,8),key=randomBytes(32).toString('hex');
const dockerReview='http://host.docker.internal:'+reviewPort;
const routing={Host:'127.0.0.1:'+reviewPort,'X-Miniroom-Intake-Key':key};
let started=false;
try{
  const portProbe=createServer().listen(0,'127.0.0.1');
  await once(portProbe,'listening');
  const n8nPort=portProbe.address().port;
  await new Promise(resolve=>portProbe.close(resolve));
  await docker(['run','-d','--rm','--name',container,'-p','127.0.0.1:'+n8nPort+':5678',
    '-e','N8N_DIAGNOSTICS_ENABLED=false','-e','N8N_PERSONALIZATION_ENABLED=false','-e','N8N_VERSION_NOTIFICATIONS_ENABLED=false',
    process.env.MINIROOM_N8N_IMAGE||'n8nio/n8n:latest']);
  started=true;
  const origin='http://127.0.0.1:'+n8nPort;
  process.env.MINIROOM_N8N_CAMERA_PORT=new URL(origin).port;
  process.env.MINIROOM_N8N_CAMERA_KEY=key;
  await until(()=>fetch(origin+'/healthz/readiness').then(r=>r.ok,()=>false),'n8n readiness');
  const setup=await fetch(origin+'/rest/owner/setup',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({firstName:'Fixture',lastName:'Local',email:'fixture@example.invalid',password:randomBytes(18).toString('hex')+'Aa1'})});
  assert.ok(setup.ok,await setup.clone().text());
  const n8nCookie=setup.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
  await withServer(async app=>{
    const flow=await dockerWorkflow({appPort:Number(new URL(app).port),reviewPort});
    const node=name=>flow.nodes.find(n=>n.name===name);
    for(const [name,path] of [['한국 시간 매주 목요일 09:30','fixture-weekly'],['수동 조회 · 신청 안 함','fixture-manual'],['한국 시간 09·12·18시','fixture-mail']]){
      Object.assign(node(name),{type:'n8n-nodes-base.webhook',typeVersion:2,webhookId:path,credentials:{httpHeaderAuth:headerCredential},
        parameters:{httpMethod:'POST',path,authentication:'headerAuth',responseMode:'responseNode',options:{}}});
    }
    const pointAt=(name,url)=>{
      const p=node(name).parameters;
      Object.assign(p,{url,sendHeaders:true,headerParameters:{parameters:[{name:'Host',value:routing.Host}]}});
    };
    pointAt('LG전자 홈 가져오기',dockerReview+'/lg-home');
    pointAt('공식 제품 상세 가져오기',"={{ '"+dockerReview+"/lg-model/' + $json.path }}");
    pointAt('Gmail 제품 사진과 도트 발송',dockerReview+'/gmail-fixture');
    delete node('Gmail 제품 사진과 도트 발송').parameters.authentication;
    delete node('Gmail 제품 사진과 도트 발송').parameters.nodeCredentialType;
    node('AI 또는 수동 검수 접수').parameters.headerParameters.parameters.push({name:'X-Fixture-N8n',value:'1'});
    // This test replaces the schedule with a webhook, which also needs a response node.
    flow.nodes.push({id:'fixture-mail-reply',name:'Fixture mail reply',type:'n8n-nodes-base.respondToWebhook',
      typeVersion:1.4,position:[1260,930],parameters:{respondWith:'allIncomingItems',options:{}}});
    const mailReply={node:'Fixture mail reply',type:'main',index:0};
    flow.connections['발송 완료 기록']={main:[[mailReply]]};
    flow.connections['발송할 제품이 있음'].main[1]=[mailReply];
    flow.settings.saveDataSuccessExecution='all';
    flow.settings.saveDataErrorExecution='all';
    await importIntakeCredential(container,key);
    await importWorkflow(container,flow);
    const workflowUrl=origin+'/rest/workflows/'+flow.id;
    const n8nHeaders={Cookie:n8nCookie,'Content-Type':'application/json'};
    const workspace=await fetch(workflowUrl,{headers:n8nHeaders});
    assert.ok(workspace.ok,await workspace.clone().text());
    const {data:{versionId,checksum}}=await workspace.json();
    const published=await fetch(workflowUrl+'/activate',{method:'POST',headers:n8nHeaders,
      body:JSON.stringify({versionId,expectedChecksum:checksum})});
    assert.ok(published.ok,await published.clone().text());
    const trigger=(path,auth=true)=>fetch(origin+'/webhook/'+path,{method:'POST',headers:auth?{'X-Miniroom-Intake-Key':key}:{}});
    await until(async()=>[401,403].includes((await trigger('fixture-weekly',false)).status),'signed webhooks are registered');
    const join=await fetch(app+'/api/members/join',{method:'POST',headers:{'Content-Type':'application/json','X-Miniroom':'1'},
      body:JSON.stringify({username:'n8n-fixture',name:'미니룸 테스트',nickname:'n8n테스트',password:'348251'})});
    assert.equal(join.status,201,await join.clone().text());
    const cookie=join.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
    const submit=(code,mode='ai')=>fetch(app+'/api/product-submissions',{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},
      body:JSON.stringify({name:'LG 테스트',category:'모니터',code,mode,consent:true,...(mode==='manual'&&{photo})})});
    const response=await submit(camera);
    assert.equal(response.status,200,await response.clone().text());
    assert.equal((await response.json()).status,'queued');
    assert.ok(requests.some(r=>r.path==='/ai/enqueue'&&r.code===camera&&r.viaN8n));
    const read=new DatabaseSync(database,{readOnly:true});
    const job=code=>read.prepare('SELECT * FROM ai_intake WHERE code=?').get(code);
    await until(()=>job(camera)?.status==='needs_review','camera YOLO hold');
    assert.equal((await submit(manual,'manual')).status,200);
    assert.equal(job(manual).status,'needs_review');
    assert.ok(requests.some(r=>r.path==='/intake'&&r.code===manual&&r.viaN8n));
    assert.equal((await trigger('fixture-manual')).status,200);
    await until(()=>requests.some(r=>r.path==='/ai/status'&&r.code===weekly),'manual looked up new model');
    assert.equal(job(weekly),undefined);
    assert.equal(job(child),undefined);
    const stored=()=>read.prepare('SELECT spec FROM catalog_sale_sets WHERE code=?').get(sale);
    assert.equal(stored(),undefined);
    assert.equal((await trigger('fixture-weekly')).status,200);
    await until(()=>job(weekly)?.status==='pending_review','weekly publication');
    assert.equal(job(existing),undefined);
    assert.equal(job(bundle),undefined);
    await until(()=>job(child)?.status==='needs_review','weekly set split');
    assert.equal(JSON.parse(stored().spec).source,salePage);
    for(const skip of [sale,outdoor,indoor])assert.equal(job(skip),undefined);
    assert.equal(generated.filter(row=>row.code===child).length,1);
    assert.equal(generated.find(row=>row.code===child).officialSource,undefined);
    const units=await fetch(app+'/api/catalog/scan?code='+sale).then(r=>r.json());
    assert.deepEqual(units.components.map(u=>u.code),[indoor,child]);
    assert.equal(units.components[0].status,'collectible');
    assert.equal(generated.find(row=>row.code===weekly).officialSource,officialModel);
    const state=await fetch(app+'/api/catalog/scan?code='+weekly).then(r=>r.json());
    assert.equal(state.status,'collectible');
    const registrationUrl=code=>origin+'/webhook/miniroom-catalog-registration?code='+encodeURIComponent(code);
    const registration=async code=>{
      const response=await fetch(registrationUrl(code),{headers:{'X-Miniroom-Intake-Key':key}});
      assert.ok(response.ok,await response.clone().text());
      return response.json();
    };
    assert.ok([401,403].includes((await fetch(registrationUrl(weekly))).status));
    assert.deepEqual(await registration(weekly.toLowerCase()),{code:weekly,reviewStatus:'pending_review',
      appLookupStatus:'collectible',collectible:true,productId:job(weekly).product_id,matchedCode:weekly});
    assert.deepEqual(await registration(camera),{code:camera,reviewStatus:'needs_review',
      appLookupStatus:'not_found',collectible:false,productId:null,matchedCode:null});
    const queue=await fetch(origin+'/webhook/miniroom-review-queue',{headers:{'X-Miniroom-Intake-Key':key}}).then(r=>r.json());
    assert.deepEqual(new Set(queue.jobs.map(r=>r.code)),new Set([camera,manual,weekly,child]));
    assert.equal(queue.csrf,undefined);
    assert.equal((await trigger('fixture-mail')).status,500);
    await until(()=>mail.length===1,'Gmail first attempt');
    assert.equal(read.prepare('SELECT count(*) n FROM ai_review_events WHERE emailed IS NOT NULL').get().n,0);
    const db=new DatabaseSync(database);
    db.exec('UPDATE ai_mail_batch SET created=0');
    rejectMail=false;
    assert.equal((await trigger('fixture-mail')).status,200);
    await until(()=>read.prepare('SELECT count(*) n FROM ai_review_events WHERE emailed IS NOT NULL').get().n===3,'Gmail acknowledged');
    const mime=Buffer.from(mail.at(-1),'base64url').toString();
    assert.match(mime,/Content-ID: <candidate\d+>/);
    assert.match(mime,/Content-ID: <art\d+>/);
    assert.equal(read.prepare('SELECT emailed FROM ai_review_events WHERE code=?').get(manual).emailed,null);
    const reviewProduct=(code,action,details={})=>fetch(reviewBase+'/ai/review',{
      method:'POST',headers:{'Content-Type':'application/json','X-Review-Token':'fixture'},
      body:JSON.stringify({code,version:job(code).version,action,...details})});
    const approval=await reviewProduct(weekly,'approve');
    assert.equal(approval.status,200);
    assert.equal(job(weekly).status,'approved');
    assert.deepEqual(await registration(weekly),{code:weekly,reviewStatus:'approved',
      appLookupStatus:'collectible',collectible:true,productId:state.id,matchedCode:weekly});
    const manualApproval=await reviewProduct(manual,'replace',{art,comment:'수동 사진과 도트 확인'});
    assert.equal(manualApproval.status,200,await manualApproval.clone().text());
    assert.deepEqual(await registration(manual),{code:manual,reviewStatus:'approved',
      appLookupStatus:'collectible',collectible:true,productId:job(manual).product_id,matchedCode:manual});
    const rejection=await reviewProduct(camera,'reject',{comment:'본체 사진 식별 불가'});
    assert.equal(rejection.status,200,await rejection.clone().text());
    assert.deepEqual(await registration(camera),{code:camera,reviewStatus:'rejected',
      appLookupStatus:'review_required',collectible:false,productId:null,matchedCode:null});
    const after=await fetch(origin+'/webhook/miniroom-review-queue',{headers:{'X-Miniroom-Intake-Key':key}}).then(r=>r.json());
    assert.ok(after.jobs.every(row=>![weekly,manual,camera].includes(row.code)));
    console.log('PASS real Docker n8n · camera and manual routing · weekly LG filtering and verified set split · Gmail retry and ACK · catalog registration across review states');
    db.close();read.close();
  });
}catch(error){
  if(started){
    console.error(await docker(['logs','--tail','15',container]));
    console.error(await docker(['exec',container,'node','--input-type=commonjs','-e',`
      const {DatabaseSync}=require('node:sqlite');
      const db=new DatabaseSync(process.env.HOME+'/.n8n/database.sqlite',{readOnly:true});
      console.log(JSON.stringify({workflows:db.prepare('SELECT id,active,activeVersionId,triggerCount FROM workflow_entity').all(),
        webhooks:db.prepare('SELECT webhookPath,method FROM webhook_entity').all()}));
    `]));
  }
  throw error;
}finally{
  if(started)await docker(['stop',container]);
  await new Promise(resolve=>review.close(resolve));
}
