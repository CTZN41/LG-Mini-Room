const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const { chromium } = require('playwright');
const path = require('node:path');
const withServer = require('./member-server.cjs');

const furniture = ['art_01a', 'art_01b'];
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
      const bag = page.locator('#routineBag');
      async function openFurniture(space) {
        await page.goto(base + '/inventory?' + new URLSearchParams({space, app:'thinq'}));
        await page.locator('html[data-inventory-entry=ready] #routineBag[open]').waitFor();
        await bag.locator('[data-bag="furniture"]').tap();
      }
      const cards = bag.locator('#bagItems [data-item]');
      // The lights are basic pieces that every account has; the rest is what the account owns.
      const keys = () => cards.evaluateAll(items => items.map(item => item.dataset.item).filter(k => !['wall_light', 'floor_lamp'].includes(k)).sort());
      await openFurniture('my');
      assert.deepEqual(await keys(), []);
      const grant = db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,?)');
      for (const item of furniture) grant.run(owner, item, 2);
      grant.run(owner, 'sofa', 1);
      for (const space of ['my','dream']) {
        await openFurniture(space);
        assert.deepEqual(await keys(), furniture);
        for (const item of furniture) {
          await bag.locator('[data-item="'+item+'"] button').tap();
          await page.locator('#bagPlaceConfirm').tap();
          await page.locator('#overviewEdit').tap();
          await page.locator('body.room-overview:not(.personal-edit) #overviewEdit').waitFor();
          await page.evaluate(() => roomStorage.whenSynced());
          await openFurniture(space);
        }
        const result = await page.request.get(base+'/api/members/room?id='+owner+'&space='+space);
        assert.deepEqual((await result.json()).items.map(item=>item.k).sort(),furniture);
        if (process.env.MINIROOM_FURNITURE_SHOTS) {
          await page.screenshot({path:path.join(process.env.MINIROOM_FURNITURE_SHOTS,'furniture-'+width+'-'+space+'.png')});
        }
      }
      const wallet = await (await page.request.get(base + '/api/members/wallet')).json();
      assert.deepEqual([...wallet.decor].sort(), [...furniture,'sofa'].sort());
      assert.deepEqual(errors, []);
      await page.close();
      console.log('PASS', width, height, '가구 지급 · 양쪽 인벤토리 · 기존 소파 제외 · 방별 저장');
    }
  } finally {
    db.close();
    await browser.close();
  }
}).catch(error => { console.error(error); process.exitCode = 1; });
