const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { chromium } = require('playwright');
const path = require('node:path');
const withServer = require('./member-server.cjs');

const furniture = ['sofa', 'desk', 'floor_lamp', 'bed'];
const collectedMonitor = 'catalog:monitor:27U411A';

withServer(async (base, file) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const db = new DatabaseSync(file);
  try {
    for (const [width, height] of [[360, 780], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
      page.setDefaultTimeout(10000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      async function post(endpoint, data) {
        const response = await page.request.post(base + '/api/members/' + endpoint, {
          headers: { 'X-Miniroom': '1' }, data
        });
        assert.ok(response.ok(), endpoint + ' ' + response.status());
        return response.json();
      }
      const { id: owner } = await post('join', {
        name: '가구 검수', username: 'furniture-' + width, password: '012345', nickname: '가구 검수', completedIntro: true
      });
      const state = {
        schemaVersion: 1, revision: 0, collection: [collectedMonitor], dreamLayout: {},
        myLayout: {}, myFixtureId: 'sample-home-v1', savedRoutines: []
      };
      await post('save', { owner, key: 'lg-miniroom.state', before: null, value: JSON.stringify(state) });
      const drawer = page.locator('#drawer');
      const bag = page.locator('#routineBag');
      const overview = page.locator('#overview');
      const edit = page.locator('#overviewEdit');
      const openDrawer = page.locator('#overviewAdd');
      const categories = drawer.locator('[data-cat]');
      const furnitureTab = drawer.locator('[data-cat="가구"]');
      const cards = drawer.locator('#products [data-key]');
      const keys = () => cards.evaluateAll(items => items.map(item => item.dataset.key));
      const layout = space => page.evaluate(key => JSON.parse(roomStorage.getItem(key))?.layouts.A ?? [],
        space === 'my' ? 'lg-miniroom.dot.my' : 'dotroom');
      async function openEditor(space) {
        await page.goto(base + '/editor?' + new URLSearchParams({ space, app: 'thinq', room: 'A' }));
        await page.locator('body.personal-browse').waitFor();
        await overview.tap();
        await edit.tap();
        await openDrawer.tap();
        await drawer.locator('#drawerTitle').getByText('제품 서랍', { exact: true }).waitFor();
      }
      await openEditor('my');
      assert.deepEqual(await categories.allTextContents(), ['가전']);
      assert.ok((await cards.count()) > 0, 'registered appliances are available through the My Room drawer');
      for (const card of await cards.all()) assert.ok(await card.getAttribute('data-unit'));
      assert.ok(!(await keys()).includes(collectedMonitor));

      const grant = db.prepare('INSERT INTO decor_owned(owner,sku) VALUES(?,?)');
      for (const item of furniture) grant.run(owner, item);
      for (const space of ['my', 'dream']) {
        await page.goto(base + '/inventory?' + new URLSearchParams({ space, app: 'thinq' }));
        await page.locator('html[data-inventory-entry=ready] #routineBag[open]').waitFor();
        await bag.locator('[data-bag="furniture"]').tap();
        const items = bag.locator('#bagItems [data-item]');
        assert.deepEqual((await items.evaluateAll(rows => rows.map(row => row.dataset.item))).sort(), [...furniture].sort());
        assert.ok((await items.allTextContents()).every(text => text.includes('보유 가구')));

        await openEditor(space);
        assert.deepEqual(await categories.allTextContents(),
          space === 'my' ? ['가전', '가구'] : ['가전', '가구', '소품', '바닥', '벽', '구조']);
        assert.equal((await keys()).includes(collectedMonitor), space === 'dream');
        await furnitureTab.tap();
        const choices = await keys();
        if (space === 'my') assert.deepEqual([...choices].sort(), [...furniture].sort());
        else assert.ok(furniture.every(item => choices.includes(item)));
        if (process.env.MINIROOM_FURNITURE_SHOTS) {
          await page.screenshot({ path: path.join(process.env.MINIROOM_FURNITURE_SHOTS, 'furniture-' + width + '-' + space + '.png') });
        }

        const before = await layout(space);
        const other = space === 'my' ? 'dream' : 'my';
        const otherBefore = await layout(other);
        for (const item of furniture) {
          if (!await drawer.isVisible()) await openDrawer.tap();
          await drawer.locator('#products [data-key="' + item + '"]').tap();
          await page.evaluate(() => roomStorage.whenSynced());
        }
        const saved = await layout(space);
        for (const item of furniture) {
          assert.equal(saved.filter(row => row.k === item).length, before.filter(row => row.k === item).length + 1, item);
        }
        assert.deepEqual(await layout(other), otherBefore);
        await page.reload();
        await page.locator('body.personal-browse').waitFor();
        assert.deepEqual(await layout(space), saved);
      }
      const wallet = await (await page.request.get(base + '/api/members/wallet')).json();
      assert.deepEqual([...wallet.decor].sort(), [...furniture].sort());
      assert.deepEqual(errors, []);
      await page.close();
      console.log('PASS', width, height, '가구 지급 · 양쪽 인벤토리와 제품 서랍 · 등록 가전 범위 · 방별 저장');
    }
  } finally {
    db.close();
    await browser.close();
  }
}).catch(error => { console.error(error); process.exitCode = 1; });
