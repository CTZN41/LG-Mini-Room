import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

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
