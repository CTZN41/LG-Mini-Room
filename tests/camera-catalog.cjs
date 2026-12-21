const assert = require('node:assert/strict');
const withServer = require('./member-server.cjs');

withServer(async base => {
  async function lookup(code, expectedStatus) {
    const res = await fetch(base + '/api/catalog/scan?' + new URLSearchParams({code}));
    assert.equal(res.status, 200, code);
    const result = await res.json();
    assert.equal(result.status, expectedStatus, code);
    return result;
  }
  // Existing short codes keep the same inventory IDs. Each panel variant has its own full sales code.
  for(const [code,id] of Object.entries({M874:1772,M874FBS451S:1772,M874GBC451S:1774,
    M873:1861,M873GBB551:1861,H874:1907,H874GBB312:1907,T873:1902,T873MWG012:1902,
    W823:2013,W823GBB472:2013,T873MKE012:1969})){
    assert.equal((await lookup(code,'collectible')).id,id,code);
  }
  assert.equal((await lookup(' rd21gsg ', 'collectible')).model, 'RD21GSG');
  assert.equal((await lookup('55LX1QKNA', 'collectible')).model, '55LX1QKNA');
  assert.equal((await lookup('RD21GSGR', 'collectible')).model, 'RD21GSGR');
  assert.equal((await lookup('rd21gsgr.akor', 'collectible')).model, 'RD21GSGR');
  for(const code of ['RD21GSGR-KG','RD21GSGR-KG.AKOR','RD21GSGR.BAD','27U411A-BD.XXXXX'])
    await lookup(code, 'not_found');
  // 모니터 라벨은 모델명 뒤 하이픈 두 글자로 패널을 표기한다. 검증된 라벨 코드만 같은 모니터로 받는다 (모니터에만 적용)
  assert.equal((await lookup('27U411A-BD.CKRRMV', 'collectible')).model, '27U411A');
  assert.equal((await lookup('27LX6TPGAF', 'collectible')).model, '27LX6TPGAF');
  assert.ok((await lookup('RG19WNX', 'review_required')).reasons.includes('sale_package'));
  const browse=await (await fetch(base+'/api/catalog?'+new URLSearchParams({category:'건조기',q:'RG19WN'}))).json();
  assert.ok(browse.rows.some(row=>row.model==='RG19WN'));
  assert.ok(!browse.rows.some(row=>row.model==='RG19WNX'));
  assert.ok((await lookup('FX4EC', 'review_required')).reasons.includes('mini_wash'));
  assert.ok((await lookup('KX23GNRENER', 'review_required')).reasons.includes('retired_sale'));
  assert.ok((await lookup('LZ-H154GB', 'review_required')).reasons.includes('excluded'));
  for(const [code,id] of [['M876GBB472',1263],['M876GBB472.AKOR',1263],['32GN650',300106],['LKW-LB032-W',300103],['LKW-LB032-R',300104],['GKW-MD082',300105],['SQ09EJ1WAS',101043]]){
    assert.equal(Number((await lookup(code,'collectible')).id),id,code);
  }
  const corrected=await lookup('SQO9EJ1WAN','collectible');
  assert.deepEqual([Number(corrected.id),corrected.model],[101043,'SQ09EJ1WAN']);
  const split=await lookup('FQ18GC2EB2','component_selection');
  assert.deepEqual(split.components.map(u=>u.modelCode),['FQ18GC2EBN','SQ06GA1WAJ']);
  const indoorSet=await lookup('FQ17DDNBC2','component_selection');
  assert.deepEqual(indoorSet.components.map(u=>u.code),['FQ17DDNBCN','SQ06BDAWAJ']);
  for(const unit of indoorSet.components){
    assert.equal(unit.status,'collectible');
    assert.equal(unit.id,(await lookup(unit.code,'collectible')).id);
  }
  assert.deepEqual((await lookup('FQ23DNAU','review_required')).reasons,['outdoor_unit']);
  assert.equal((await lookup('SQ06BCACBJ.AKORB','collectible')).model,'SQ06BCACBJ.AKORB');
  for(const alias of ['65UL3J-B','75UL3J-B','86UL3J-B','75UH5F-H','86UH5F-H']){
    assert.equal((await lookup(alias,'collectible')).id,(await lookup(alias.split('-')[0],'collectible')).id,alias);
  }
  for(const sku of ['OLED55CXCS.AKRG','OLED55CXCW.AKRG']){
    assert.equal((await lookup(sku,'collectible')).model,'OLED55CXCNA');
  }
  assert.equal((await lookup('SQ09EJ1WAS','collectible')).id,(await lookup('SQ09EJ1WAN','collectible')).id);
  assert.deepEqual((await lookup('SQ09EJAU','review_required')).reasons,['outdoor_unit']);
  await lookup('SQ09EJ1WAS.BAD','not_found');
  assert.deepEqual((await lookup('RG9WN-T7WX3','component_selection')).components.map(u=>u.category),['건조기','세탁기']);
  await lookup('ZZTEST9999', 'not_found');
  assert.equal((await fetch(base+'/api/catalog/scan?code=')).status, 400);
  const models = await (await fetch(base+'/api/catalog/models')).json();
  assert.ok(models.some(([,model]) => model === 'RD21GSG'));
  assert.ok(!models.some(([,model]) => model === '14Z90R-GALGL'));
  const origin='https://lg-camera-lab.pages.dev';
  const feedResponse=await fetch(base+'/api/catalog/camera-products',{headers:{Origin:origin}});
  assert.equal(feedResponse.headers.get('access-control-allow-origin'),origin);
  const feed=await feedResponse.json();
  assert.ok(feed.find(p=>p.modelCode==='SQ09EJ1WAN').labelCodes.includes('SQ09EJ1WAS'));
  for(const [sale,indoor] of Object.entries({
    PW060PT2SR:'PNW060PT2SR',PW072PT2SR:'PNW072PT2SR',PW083PT2SR:'PNW083PT2SR',
    PW1100U2HR:'PNW1100U2HR',PW1300U2HR:'PNW1300U2HR',PW145PF9SR:'PNW145PF9SR',
    PW2300F9SF:'PNW2300F9SF',PW2900F9SF:'PNW2900F9SF',TW0722Y2BR:'TNW0722Y2BR',
    TW0722Y2SR:'TNW0722Y2SR',TW0900Y2BR:'TNW0900Y2BR',TW0900Y2SR:'TNW0900Y2SR'
  })){
    assert.equal((await lookup(sale,'collectible')).id,(await lookup(indoor,'collectible')).id);
    assert.ok(feed.find(p=>p.modelCode===indoor).labelCodes.includes(sale));
  }
  for(const code of ['W16GG','AS153HBAS','27SR50FG','M871AAA031','SQ06BDJWAJ','32LM630BGNA']){
    assert.equal((await lookup(code,'collectible')).modelCode,code);
  }
  assert.equal((await lookup('SQ6BDJWAJ','collectible')).modelCode,'SQ06BDJWAJ');
  await lookup('PUW060PT2SR','review_required');
  assert.ok(!feed.some(p=>p.modelCode==='SQO9EJ1WAN'));
  assert.ok(feed.find(p=>p.modelCode==='SQ09EJ1WAN').labelCodes.includes('SQO9EJ1WAN'));
  const inventory=await (await fetch(base+'/api/catalog/models?labels=1')).json();
  const supported=inventory.filter(row=>!row[6]);
  assert.deepEqual(new Set(feed.map(p=>p.modelCode)),new Set(supported.map(row=>row[1])));
  const labels=new Set();
  for(const p of feed){
    for(const key of ['id','brand','displayName','modelCode','category','source'])assert.ok(p[key]?.trim());
    for(const code of [p.modelCode,...p.labelCodes]){
      assert.ok(!labels.has(code),code); labels.add(code);
    }
  }
  // Family keys remain stable for saved rooms. The three browse lists must partition the washer family.
  const types=['세탁기','워시타워','워시콤보'];
  const listed=new Set();
  for(const productType of types){
    const expected=new Set(feed.filter(p=>p.category==='세탁기'&&p.productType===productType).map(p=>p.modelCode));
    assert.ok(expected.size>0,productType);
    for(let offset=0;offset<expected.size;offset+=16){
      const params=new URLSearchParams({category:'세탁기',productType,offset});
      const page=await (await fetch(base+'/api/catalog?'+params)).json();
      assert.equal(page.total,expected.size);
      for(const row of page.rows){
        assert.ok(expected.has(row.model)&&!listed.has(row.model),row.model);
        listed.add(row.model);
      }
    }
  }
  assert.equal(listed.size,feed.filter(p=>p.category==='세탁기').length);
  for(const [code,type] of [['W20EGZ','워시타워'],['FC2521EQ6C','워시콤보'],['FG19WNR','세탁기'],['RG19WN','건조기'],['RG18WN','건조기']]){
    const scan=await lookup(code,'collectible');
    assert.equal(scan.productType,type);
    const details=await (await fetch(base+'/api/catalog/product?id='+scan.id)).json();
    assert.equal(details.id,scan.id);
    assert.equal(details.model,code);
    const photo=await fetch(base+'/api/catalog/photo?id='+scan.id);
    assert.equal(photo.status,200);
    assert.ok((await photo.arrayBuffer()).byteLength>0);
    assert.equal(details.productType,type);
    assert.equal(details.category,type==='건조기'?'건조기':'세탁기');
  }
  const dryer=feed.find(p=>p.modelCode==='RD21GSGR');
  assert.ok(dryer.labelCodes.includes('RD21GSGR.AKOR'));
  const registered=await lookup('RD21GSGR.AKOR','collectible');
  assert.equal(String(registered.id),dryer.id);
  assert.equal(registered.displayName,dryer.displayName);
  assert.ok(!feed.some(p=>p.modelCode==='RG19WNX'));
  const denied=await fetch(base+'/api/catalog/scan?code=RD21GSGR',{headers:{Origin:'https://other.example'}});
  assert.equal(denied.headers.get('access-control-allow-origin'),null);
  console.log('Shared catalog:',feed.length,'models and',labels.size-feed.length,'verified label aliases');
  console.log('PASS unified camera lookup, verified unit aliases, package rejection, exclusions and inventory isolation');
}).catch(error => { console.error(error); process.exitCode = 1; });
