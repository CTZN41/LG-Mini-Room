const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');

async function verify(base) {
  const browser = await chromium.launch({channel:'chrome', args:['--disable-features=OverlayScrollbar']});
  try {
    const page = await browser.newPage({isMobile:true, hasTouch:true, viewport:{width:390,height:844}});
    page.setDefaultTimeout(8500);
    await page.goto(base + '/editor?space=dream');
    const row = page.locator('#roomListItems');
    await row.getByRole('button').first().waitFor();
    await page.evaluate(() => {
      const key = 'lg-miniroom.state';
      const state = JSON.parse(roomStorage.getItem(key)) || {schemaVersion:1, revision:0, dreamLayout:{}, myLayout:{}, savedRoutines:[]};
      state.collection = ['catalog:tv:55LX1QKNA','catalog:fridge:M876GBC472','catalog:ac:FQ16ET4HSN',
        'catalog:purifier:AS235DWSA','catalog:robot:R560BL1','catalog:hub:HMAK4W'];
      roomStorage.setItem(key, JSON.stringify(state));
    });
    await page.reload();
    const last = row.getByRole('button').last();
    await row.getByRole('button',{name:'로봇청소기'}).waitFor();
    const touch = await page.context().newCDPSession(page);
    for (const [width,height] of [[320,568],[360,780],[390,844]]) {
      await page.setViewportSize({width,height});
      await row.evaluate(el => {el.scrollLeft = 0;});
      const sizes = await row.evaluate(el => {
        const top = el.getBoundingClientRect().top + el.clientTop;
        return {overflow:el.scrollWidth > el.clientWidth, vertical:el.scrollHeight - el.clientHeight,
          labels:[...el.querySelectorAll('button>span:last-child')].map(label => {
            const range = document.createRange();
            range.selectNodeContents(label);
            const rect = range.getBoundingClientRect();
            return [label.textContent, label.scrollWidth - label.clientWidth, top + el.clientHeight - rect.bottom];
          })};
      });
      assert.ok(sizes.overflow);
      assert.ok(sizes.vertical <= 1);
      for (const [name,overflow,gap] of sizes.labels) {
        assert.ok(overflow <= 1 && gap >= 4, JSON.stringify({name,overflow,gap,width}));
      }
      const box = await row.boundingBox();
      const y = Math.round(box.y + box.height / 2);
      const swipe = (type,x) => touch.send('Input.dispatchTouchEvent', {type,touchPoints:x == null ? [] : [{x,y}]});
      await swipe('touchStart',Math.round(box.x + box.width - 12));
      for (let step=1;step<=6;step++) await swipe('touchMove',Math.round(box.x + box.width - 12 - step*(box.width-24)/6));
      await swipe('touchEnd');
      await page.waitForFunction(() => document.getElementById('roomListItems').scrollLeft > 0);
      await last.scrollIntoViewIfNeeded();
      assert.ok(await row.evaluate(el => el.scrollLeft > 0));
      const button = await last.boundingBox(), camera = await page.locator('#scanDream').boundingBox();
      assert.ok(button.x + button.width <= camera.x);
      const family = await last.innerText();
      await last.tap();
      await page.locator('#bagGroupTitle').getByText(family,{exact:true}).waitFor();
      await page.locator('#sideMiniroom').tap();
      await row.getByRole('button').first().waitFor();
      console.log('PASS',width,height,sizes.labels.length,'family labels, last tile opens inventory');
    }
  } finally {await browser.close();}
}

if (require.main === module) withServer(verify).catch(e => {console.error(e);process.exitCode=1;});
module.exports = verify;
