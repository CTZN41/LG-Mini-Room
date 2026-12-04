const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');

async function verifyZoom(base) {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [space, width, height] of [['dream', 320, 568], ['my', 390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
      try {
        await page.goto(base + '/editor?space=' + space);
        const view = page.locator('#view');
        const zoom = async () => Number(await view.getAttribute('data-zoom'));
        await view.locator('canvas').first().waitFor({ state: 'attached' });
        await page.locator('#overview').tap();
        assert.equal(await zoom(), 1);
        const plus = page.locator('#in');
        const minus = page.locator('#out');
        for (let i = 0; i < 10 && await plus.isEnabled(); i++) await plus.tap();
        assert.equal(await zoom(), 6);
        assert.ok(await plus.isDisabled());

        const cdp = await page.context().newCDPSession(page);
        const box = await view.boundingBox();
        const x = Math.round(box.x + box.width / 2);
        const y = Math.round(box.y + box.height / 2);
        async function pinch(start, end) {
          for (const [type, radius] of [['touchStart', start], ['touchMove', (start + end) / 2], ['touchMove', end], ['touchEnd', 0]]) {
            const touchPoints = radius ? [-1, 1].map((sign, id) => ({ id: id + 1, x: x + sign * radius, y })) : [];
            await cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
          }
        }
        await pinch(20, 100);
        assert.equal(await zoom(), 6);
        await pinch(100, 20);
        assert.ok(await zoom() > 1 && await zoom() < 2);
        await pinch(20, 110);
        assert.equal(await zoom(), 6);
        await page.locator('#overviewEdit').tap();
        await page.locator('body.personal-edit.room-overview').waitFor();
        assert.equal(await zoom(), 6);
        await pinch(100, 12);
        assert.equal(await zoom(), 1);
        assert.ok(await minus.isDisabled());
        assert.ok(await plus.isEnabled());
        console.log('PASS', space, width, height, 'overview and edit, buttons and pinch, 100%-600%');
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

withServer(verifyZoom).catch(error => { console.error(error); process.exitCode = 1; });
