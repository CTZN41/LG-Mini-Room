const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');

async function checkHeader(base) {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ isMobile: true, hasTouch: true });
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      for (const pinned of [false, true]) {
        await page.goto(base + '/editor?space=dream');
        await page.locator('#dreamDexOpen:visible').waitFor();
        await page.evaluate(async pinned => {
          const { update } = await import('/state.js');
          update(state => {
            if (pinned) state.dreamDexPin = 'B37';
            else delete state.dreamDexPin;
          });
        }, pinned);
        await page.reload();
        const dex = page.locator('#dreamDexOpen');
        await dex.waitFor();
        assert.equal(await dex.innerText(), '루틴 도감');
        await page.evaluate(() => document.fonts.ready);
        for (const count of ['150종', '3148종']) {
          // Exercise the longest count without adding thousands of catalog rows.
          await page.locator('#roomListCount').evaluate((el, value) => el.textContent = value, count);
          const boxes = await Promise.all(['#roomList header', '#roomListTitle', '#dreamDexOpen', '#roomListAll']
            .map(selector => page.locator(selector).boundingBox()));
          const [header, title, hint, all] = boxes;
          const right = box => box.x + box.width;
          const middle = box => box.y + box.height / 2;
          assert.ok(title.x >= header.x - 1 && right(title) <= hint.x + 1);
          assert.ok(hint.width > 0 && right(hint) <= all.x + 1 && right(all) <= right(header) + 1);
          assert.ok(Math.abs(middle(title) - middle(hint)) < 2 && Math.abs(middle(title) - middle(all)) < 2);
        }
        await dex.tap();
        await page.locator('#dreamDex:modal').getByRole('heading',{name:'드림룸 루틴 도감',exact:true}).waitFor();
        await page.keyboard.press('Escape');
        await page.locator('#roomListAll').tap();
        await page.locator('#routineBag[open]').waitFor();
      }
      console.log('PASS collection header and both actions, width', width);
    }
  } finally {
    await browser.close();
  }
}

withServer(checkHeader).catch(error => { console.error(error); process.exitCode = 1; });
