// 모니터 (scripts/import-monitors.py 적용 후): 검수한 단품 모니터만 카메라 목록 · 조회에 나오고, 세트 · 스탠드는 빠진다
const assert = require('node:assert/strict');
const review = require('../data/monitor-photo-review.json');
const withServer = require('./member-server.cjs');

withServer(async base => {
  const ok = Object.keys(review).filter(code => review[code].decision === 'ok');
  const excluded = Object.keys(review).filter(code => review[code].decision === 'exclude');
  const scan = async code => (await fetch(base + '/api/catalog/scan?' + new URLSearchParams({code}))).json();

  const approved = ['27GN800','32GN650','49UH5C'];
  const products = await (await fetch(base + '/api/catalog/camera-products')).json();
  const monitors = products.filter(p => p.category === '모니터');
  assert.deepEqual(monitors.map(p => p.modelCode).sort(), [...ok,...approved].sort(), '검수한 모니터만 카메라 목록에');

  for (const code of approved) {
    const hit = await scan(code);
    assert.deepEqual([hit.status, hit.category, hit.model], ['collectible', '모니터', code]);
  }
  const unit = await scan('27u411a');
  assert.deepEqual([unit.status, unit.category, unit.model], ['collectible', '모니터', '27U411A']);
  assert.match(unit.displayName, /^LG전자 .*27U411A$/);
  const photo = await fetch(base + '/api/catalog/photo?' + new URLSearchParams({category: '모니터', model: '27U411A'}));
  assert.ok(photo.ok && /^image\//.test(photo.headers.get('content-type')), '모니터 사진');

  // 두 대 세트 · 모니터+스탠드 세트 · 스탠드 단품 · 공식 사진 없는 모델은 들어가지 않는다
  for (const code of ['22U401ATWIN', '27U730SAW+STA32F', '32U889SA33P.BKGRAB', 'STA32F', '32U720B'])
    assert.equal((await scan(code)).status, 'not_found', code);
  // 카메라가 라벨에서 읽는 전체 코드(모델명-패널.접미사)도 같은 모니터로 확인된다
  for (const [label, model] of [['27U411A-BD.CKRRMV', '27U411A'], ['22U401A-BN.CKRPMV', '22U401A'], ['22U401A.AKRQ', '22U401A']]) {
    const hit = await scan(label);
    assert.deepEqual([hit.status, hit.category, hit.model], ['collectible', '모니터', model], label);
  }
  const labelled = products.find(p => p.modelCode === '27U411A');
  assert.ok(labelled.labelCodes.includes('27U411A-BD.CKRRMV'), '카메라 목록에도 라벨 코드');
  // 이미 TV(스윙 이동형 패키지)로 있는 모델은 그대로 TV 하나
  const swing = await scan('27U730SAW');
  assert.deepEqual([swing.status, swing.category], ['collectible', 'TV']);
  assert.equal(excluded.length + ok.length, 132);
  console.log(`PASS ${monitors.length} reviewed monitors in the camera list and scan lookup, sets and stands excluded, TV swing unchanged`);
}).catch(error => { console.error(error); process.exitCode = 1; });
