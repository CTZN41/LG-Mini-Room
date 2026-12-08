const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');
const join = require('./support/join.cjs');

async function checkCrosses(page) {
  const crosses = await page.locator('button').evaluateAll(buttons => buttons
    .filter(button => /^[×✕]$/.test(button.textContent.trim()))
    .map(button => {
      const style = getComputedStyle(button);
      return {
        name: button.getAttribute('aria-label'),
        background: style.backgroundColor,
        image: style.backgroundImage,
        borders: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
        shadow: style.boxShadow
      };
    }));
  assert.ok(crosses.length);
  for (const cross of crosses) {
    assert.ok(cross.name);
    assert.equal(cross.background, 'rgba(0, 0, 0, 0)', cross.name);
    assert.equal(cross.image, 'none', cross.name);
    assert.deepEqual(cross.borders, Array(4).fill('0px'), cross.name);
    assert.equal(cross.shadow, 'none', cross.name);
  }
}

async function dismiss(page, trigger, dialog, button) {
  await page.locator(trigger).tap();
  const modal = page.locator(dialog);
  const close = modal.locator(button);
  await close.waitFor();
  await checkCrosses(page);
  const bounds = await close.boundingBox();
  assert.ok(bounds.width >= 44 && bounds.height >= 44, dialog);
  await close.tap({position: {x: 4, y: 4}});
  await modal.waitFor({state:'hidden'});
}

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({hasTouch:true, isMobile:true});
    await join(page, base, 'cross-audit');
    for (const [width, height] of [[320,568], [390,844]]) {
      await page.setViewportSize({width,height});
      await page.goto(base+'/editor?space=dream');
      await dismiss(page,'#dreamDexOpen','#dreamDex','.close');
      await page.goto(base+'/miniroom/home');
      await dismiss(page,'#bgm .pick','#music','.close');
      await page.goto(base+'/members#profile');
      await dismiss(page,'#chooseFrame','#frameDialog','#closeFrames');
      console.log('PASS',width,height,'computed styles and edge taps');
    }
  } finally {
    await browser.close();
  }
});
