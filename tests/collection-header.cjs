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
        const header=page.locator('#roomList header');
        const title=page.locator('#roomListTitle');
        assert.doesNotMatch(await header.innerText(),/ALL|\d+종/);
        const font=el=>getComputedStyle(el).font;
        assert.equal(await dex.evaluate(font),await title.evaluate(font));
        const [row,left,right]=await Promise.all([header,title,dex].map(el=>el.boundingBox()));
        assert.ok(left.x+left.width<=right.x);
        assert.ok(Math.abs(right.x+right.width-row.x-row.width)<2);
        assert.ok(Math.abs(left.y+left.height/2-right.y-right.height/2)<2);
        await dex.tap();
        await page.locator('#dreamDex:modal').getByRole('heading',{name:'드림룸 루틴 도감',exact:true}).waitFor();
        await page.keyboard.press('Escape');
        await page.locator('#roomListItems button').first().tap();
        await page.locator('#routineBag[open]').waitFor();
      }
      console.log('PASS collection header and both actions, width', width);
    }
  } finally {
    await browser.close();
  }
}

withServer(checkHeader).catch(error => { console.error(error); process.exitCode = 1; });
