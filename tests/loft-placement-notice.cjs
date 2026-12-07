const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');
const join = require('./support/join.cjs');

withServer(async (base, file) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const db = new DatabaseSync(file);
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await join(page, base, 'loft-notice');
    const owner = (await (await page.request.get(base + '/api/members/me')).json()).user.id;
    const fridge = 'catalog:fridge:M876GBC472';
    const save = async (key, value) => {
      const response = await page.request.post(base + '/api/members/save', {
        headers: { 'X-Miniroom': '1' }, data: { owner, key, before: null, value: JSON.stringify(value) }
      });
      assert.ok(response.ok(), await response.text());
    };
    db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(owner, 'A', '[[0,0]]', '{"x":20,"y":62,"dir":"front"}');
    await save('lg-miniroom.state', { schemaVersion: 1, revision: 1, collection: [fridge], dreamLayout: {}, myLayout: {}, savedRoutines: [] });
    await save('dotroom', { layoutVersion: 1, room: 'A', theme: 'pink', layouts: { A: [{ id: 1, k: fridge, x: 75, y: 10, f: 0, e: 0 }] } });
    const touch = await page.context().newCDPSession(page);
    await page.goto(base + '/editor?space=dream&app=thinq');
    await page.locator('body.personal-browse').waitFor();
    await page.locator('#overview').tap();
    await page.locator('#overviewEdit').tap();
    await page.locator('body.personal-edit').waitFor();
    for (const size of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      const floors = page.locator('#loftViews');
      for (const view of ['loft', 'all', 'ground']) {
        const button = floors.locator('[data-view="' + view + '"]');
        await button.tap();
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
      }
      assert.ok(await page.locator('#overviewHint').isHidden());
      const start = await page.evaluate(() => {
        const object = JSON.parse(roomStorage.getItem('dotroom')).layouts.A[0];
        const box = DotScene.place('A', 'pink', object);
        const canvas = document.querySelector('#scene'), rect = canvas.getBoundingClientRect();
        const scale = rect.width / canvas.width;
        for (let y = box.y + 2; y < box.y + box.s.h; y++) {
          for (let x = box.x + 2; x < box.x + box.s.w; x++) {
            if (DotScene.hits('A', 'pink', [object], x, y).length) {
              return { x: rect.x + (x + .5) * scale, y: rect.y + (y + .5) * scale, scale };
            }
          }
        }
        throw Error('냉장고를 잡을 수 있는 픽셀을 찾지 못했습니다.');
      });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start.x, y: start.y }] });
      for (let step = 1; step <= 10; step++) {
        const distance = step * 5 * start.scale;
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x - 2 * distance, y: start.y - distance }] });
      }
      const notice = page.locator('#placementHint');
      await notice.filter({ hasText: '복층 아래에는 키 큰 가구를 놓을 수 없어요' }).waitFor({timeout: 3000});
      const [row, alert, scene] = await Promise.all([floors.boundingBox(), notice.boundingBox(), page.locator('#view').boundingBox()]);
      assert.ok(row.y - scene.y < 16, '층 선택 버튼이 캔버스 첫 줄에 표시됨');
      assert.ok(alert.y >= row.y + row.height + 6, '경고가 버튼 아래 별도 줄에 표시됨');
      assert.ok(alert.x >= scene.x && alert.x + alert.width <= scene.x + scene.width, '긴 안내가 화면 안에 표시됨');
      if (process.env.LOFT_NOTICE_SHOTS) await page.screenshot({path: require('node:path').join(process.env.LOFT_NOTICE_SHOTS, 'loft-notice-' + size.width + '.png')});
      await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await notice.waitFor({ state: 'hidden' });
      console.log('PASS', size.width, size.height, '냉장고 드래그 경고, 층 버튼 전환 및 간격', alert.y - row.y - row.height);
    }
  } finally {
    db.close();
    await browser.close();
  }
}).catch(error => { console.error(error); process.exitCode = 1; });
