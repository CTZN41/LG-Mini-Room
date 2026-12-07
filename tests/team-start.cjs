const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const withServer = require('./member-server.cjs');

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:360,height:780}, isMobile:true, hasTouch:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    assert.equal((await page.goto(base + '/experience')).status(), 200);
    await page.locator('#fridgeCard').tap();
    await page.locator('#fridgeCard[data-placed=true]').waitFor();
    await page.locator('#cinema summary').tap();
    await page.locator('#tvCard').tap();
    await page.locator('#tvCard[data-placed=true]').press('Enter');
    await page.getByRole('button', {name:'영화 보기',exact:true}).tap();
    assert.equal(await page.locator('#hint').innerText(), 'TV 켜기');
    await page.getByRole('button', {name:'미리보기 닫기'}).tap();
    for (const code of ['B315DS11', 'RD21GSGR']) {
      const scan = await page.request.get(base + '/api/catalog/scan?code=' + code);
      assert.equal(scan.status(), 200, code);
      const product = await scan.json();
      assert.equal(product.status, 'collectible');
      assert.equal(product.model, code);
      const photo = await page.goto(base + '/api/catalog/photo?id=' + product.id);
      assert.equal(photo.status(), 200);
      assert.match(photo.headers()['content-type'], /^image\//);
      await page.locator('img').evaluate(image => image.decode());
      assert.ok(await page.locator('img').evaluate(image => image.naturalWidth > 0));
    }
    assert.deepEqual(errors, []);
    console.log('PASS 360×780 Chrome · 체험 냉장고 배치 · 냉장고/건조기 조회와 사진 표시');
  } finally {
    await browser.close();
  }
}).catch(error => { console.error(error); process.exitCode = 1; });
