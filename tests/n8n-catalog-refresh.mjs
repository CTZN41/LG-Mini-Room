import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {serveSubmission} from '../catalog-submissions.mjs';

const workflow = JSON.parse(readFileSync(new URL('../ai-intake/lg-catalog-refresh.json', import.meta.url)));
function runCode(name, items, lookup = {}) {
  const node = workflow.nodes.find(node => node.name === name);
  const context = {$input: {all: () => items, first: () => items[0]}, $: key => lookup[key]};
  return JSON.parse(JSON.stringify(runInNewContext('(function(){' + node.parameters.jsCode + '})()', context)));
}

const official = 'https://www.lge.co.kr';
const paths = ['monitors/qa27test', 'air-conditioners/fq25gn9be2', 'tvs/77qatest-wall', 'humidifiers/hyqa510',
  'air-purifier/asqa300', 'notebook/16z95test', 'wash-tower/wlqa25test', 'washers/qa123wash'];
const latest = '<section data-area="메인 최신 제품 소식 영역">' + paths.map(path => '<a href="/' + path + '">제품</a>').join('') +
  '<a href="/product/monitors/qa27test">중복</a><a href="//example.test/monitors/foreign">외부</a></section>';
const parsed = runCode('공식 최신 목록 읽기', [{json: {data: '<a href="/monitors/old23test">이전 제품</a>' + latest}}]);
assert.deepEqual(parsed.map(item => item.json.url), paths.map(path => official + '/product/' + path));
assert.throws(() => runCode('공식 최신 목록 읽기', [{json: {data: '<section>오류</section>'}}]), /최신 제품 소식/);

function detail(title, model, sku = model) {
  const product = JSON.stringify({'@type': 'Product', model, sku: sku + '.AKR'});
  return {json: {data: '<title>' + title + ' | LG전자</title><script type="application/ld+json">' + product + '</script>'}};
}
const pages = [
  detail('LG 울트라기어 | QA27TEST | 모니터', 'QA27TEST'),
  detail('LG 휘센 에어컨 2in1 | FQ25GN9BE2 | 에어컨', 'FQ25GN9BE2'),
  detail('LG OLED | 77QATEST | TV', '77QATEST', '77QATESTX'),
  detail('LG 가습기 | HYQA510 | 가습기', 'HYQA510'),
  detail('LG 퓨리케어 | ASQA300 | 공기청정기', 'ASQA300'),
  detail('LG 그램 | 16Z95TEST | 노트북', '16Z95TEST'),
  detail('LG 트롬 워시타워 | WLQA25TEST | 워시타워', 'WLQA25TEST'),
  detail('LG 세탁기 전용 거치대 | QA123WASH | 세탁기', 'QA123WASH')
];
const verified = runCode('제품 상세와 모델 일치 확인', pages, {'공식 최신 목록 읽기': {all: () => parsed}});
assert.deepEqual(verified.map(item => item.json.review),
  ['standalone', 'set_or_accessory', 'model_mismatch', 'standalone', 'standalone', 'unsupported_family', 'standalone', 'set_or_accessory']);
assert.equal(verified[6].json.category, '세탁기');
assert.equal(runCode('제품 상세와 모델 일치 확인', [{json: {error:'unavailable'}}, pages[1]], {
  '공식 최신 목록 읽기': {all: () => parsed}
})[0].pairedItem.item, 1);

const items = (...data) => data.map(json => ({json}));
const states = (...statuses) => items(...statuses.map(status => ({status})));
const link = items => ({itemMatching: index => items[index]});
const audited = runCode('제품별 DB 판정', items(
  {status: 'collectible', modelCode: 'QA27BASE'},
  {status: 'not_found'}, {status: 'not_found'}, {status: 'not_found'}, {status: 'not_found'}, {status: 'not_found'},
  {status: 'review_required', reasons: ['component_only']}, {status: 'not_found'}
), {'제품 상세와 모델 일치 확인': link(verified)});
assert.equal(audited[0].json.matchedCode, 'QA27BASE');
assert.deepEqual(audited[6].json.dbReasons, ['component_only']);
const packagePage=detail('LG 휘센 에어컨 2in1 | FQ25GN9BE2 | 에어컨', 'FQ25GN9BE2');
packagePage.json.data+='<dl><dt>구성품</dt><dd>내역</dd></dl>';
const [candidate]=runCode('제품 상세와 모델 일치 확인',[packagePage],{'공식 최신 목록 읽기':{all:()=>[parsed[1]]}});
assert.equal(candidate.json.review,'set_candidate');
const split={saleCode:'FQ25GN9BE2',status:'component_selection',components:[
  {code:'FQ211NN',role:'스탠드 실내기',category:'에어컨',status:'collectible',modelCode:'FQ211NN'},
  {code:'SQ212NN',role:'벽걸이 실내기',category:'에어컨',status:'not_found'}]};
const components=runCode('제품별 DB 판정',items(split,split),{'제품 상세와 모델 일치 확인':link([candidate,candidate])});
const mismatch=runCode('제품별 DB 판정',items(split),{'제품 상세와 모델 일치 확인':link([verified[1]])});
assert.equal(runCode('DB에 없는 단품만 추리기',mismatch).length,0);
const newUnits=runCode('DB에 없는 단품만 추리기',components);
assert.deepEqual(newUnits.map(x=>x.json.code),['SQ212NN']);
assert.equal(newUnits[0].json.source,undefined);
const missing = runCode('DB에 없는 단품만 추리기', audited);
assert.deepEqual(missing.map(item => item.json.code), ['HYQA510', 'ASQA300']);
for (const preview of [true, false]) {
  const choices = runCode('새로 신청할 모델만 추리기', states('queued', 'unknown'), {
    '수동 조회 · 신청 안 함': {isExecuted: preview}, 'DB에 없는 단품만 추리기': link(missing)
  });
  assert.deepEqual(choices.map(item => item.json.code), ['ASQA300']);
  const enqueue = runCode('예약 실행에서만 신청', choices);
  assert.deepEqual(enqueue.map(item => item.json.code), preview ? [] : ['ASQA300']);
}
assert.equal(workflow.settings.timezone, 'Asia/Seoul');
console.log('PASS official catalog, bundle and accessory exclusion, exact DB matches and aliases, queue and preview');

const unified=JSON.parse(readFileSync(new URL('../ai-intake/miniroom-unified-intake.json',import.meta.url)));
const get=name=>unified.nodes.find(node=>node.name===name);
const next=name=>unified.connections[name]?.main.flat().map(link=>link.node)??[];
assert.equal(unified.active,false);
assert.equal(unified.settings.timezone,'Asia/Seoul');
assert.equal(new Set(unified.nodes.map(node=>node.name)).size,unified.nodes.length);
for(const name of Object.keys(unified.connections)){
  assert.ok(get(name),name);
  for(const target of next(name))assert.ok(get(target),target);
}
for(const node of workflow.nodes.filter(node=>node.parameters.jsCode)){
  assert.equal(get(node.name).parameters.jsCode,node.parameters.jsCode);
}
assert.deepEqual(next('앱에서 넘긴 신청 검증'),['AI 또는 수동 검수 접수']);
assert.deepEqual(next('LG 신제품으로 접수'),['AI 또는 수동 검수 접수']);
assert.equal(get('카메라 신청 · 내부 Webhook').parameters.authentication,'headerAuth');
assert.equal(get('검수 대기 확인 · 내부 Webhook').parameters.authentication,'headerAuth');
assert.equal(get('Gmail 제품 사진과 도트 발송').parameters.nodeCredentialType,'gmailOAuth2');
assert.equal(get('Gmail 제품 사진과 도트 발송').credentials,undefined);
assert.deepEqual(next('Gmail 제품 사진과 도트 발송'),['발송 완료 기록']);
assert.match(get('발송 완료 기록').parameters.jsonBody,/messageId: \$json.id/);

const runUnified=(name,input)=>JSON.parse(JSON.stringify(runInNewContext(
  '(function(){'+get(name).parameters.jsCode+'})()',{$input:{all:()=>input,first:()=>input[0]}})));
const owner='00000001',fixtureKey='fixture-only';
const code='QAN8NTEST821',submission={code,category:'모니터',name:'QA 카메라 테스트',consent:true};
const app=createServer((req,res)=>serveSubmission(req,res,req.headers['x-test-member']?{id:owner}:null));
const calls=[];
const bridge=createServer(async(req,res)=>{
  const pieces=[];for await(const part of req)pieces.push(part);
  const body=JSON.parse(Buffer.concat(pieces).toString());
  calls.push({path:req.url,headers:req.headers,body});
  res.setHeader('content-type','application/json');
  if(req.url==='/webhook/miniroom-camera-intake'){
    assert.equal(req.headers['x-miniroom-intake-key'],fixtureKey);
    const [item]=runUnified('앱에서 넘긴 신청 검증',items({body}));
    assert.equal(item.json.payload.owner,owner);
    if(body.mode==='auto')return res.end(JSON.stringify({status:'queued'}));
    assert.equal(item.json.payload.manualReview,true);
    res.writeHead(409).end(JSON.stringify({error:'기존 접수'}));return;
  }
  assert.equal(req.url,'/ai/status');
  res.end(JSON.stringify({status:'pending_review'}));
});
bridge.listen(0,'127.0.0.1');app.listen(0,'127.0.0.1');
await Promise.all([once(bridge,'listening'),once(app,'listening')]);
try{
  process.env.MINIROOM_N8N_CAMERA_PORT=String(bridge.address().port);
  process.env.MINIROOM_N8N_CAMERA_KEY=fixtureKey;
  process.env.MINIROOM_REVIEW_PORT=String(bridge.address().port);
  const submit=(input,member=true)=>fetch('http://127.0.0.1:'+app.address().port+'/api/product-submissions',{
    method:'POST',headers:{'Content-Type':'application/json',...(member&&{'X-Test-Member':'1'})},
    body:JSON.stringify({...submission,...input})
  });
  assert.equal((await submit({mode:'ai'},false)).status,401);
  assert.equal(calls.length,0);
  assert.deepEqual(await (await submit({mode:'ai',owner:'00000099',photo:'ignored'})).json(),{code,status:'queued'});
  assert.equal(calls.at(-1).body.photo,undefined);
  assert.equal((await submit({mode:'ai',category:undefined,name:undefined,consent:false})).status,400);
  assert.equal((await submit({mode:'ai',category:undefined,name:undefined})).status,200);
  assert.equal(calls.at(-1).body.category,'자동 분류');
  assert.equal(calls.at(-1).body.name,'LG '+code);
  assert.deepEqual(await (await submit({mode:'ai-status'})).json(),{code,status:'pending_review'});
  const manualResult=await submit({mode:'manual',photo:'fixture-image'});
  assert.equal(manualResult.status,409);
  assert.deepEqual(await manualResult.json(),{error:'기존 접수'});
  assert.equal(calls.at(-1).body.photo,'fixture-image');
  assert.throws(()=>runUnified('앱에서 넘긴 신청 검증',items({body:{...submission,mode:'auto',owner:'not-a-member'}})),/확인된 카메라 신청/);
  const [weekly]=runUnified('LG 신제품으로 접수',items(submission));
  assert.equal(weekly.json.payload.owner,'lg-catalog-refresh');
  const [queue]=runUnified('제품별 검수 상태 요약',items({csrf:'private',jobs:[{
    ...submission,status:'needs_review',photoHold:true,evidence:'private evidence'
  }]}));
  assert.deepEqual(Object.keys(queue.json.jobs[0]),['code','name','category','status','photoHold']);
  assert.equal(queue.json.csrf,undefined);
}finally{app.close();bridge.close()}
console.log('PASS unified workflow joins camera and schedule, protects the queue and acknowledges Gmail success only');
