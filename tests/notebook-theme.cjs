const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');

const gray = 'rgb(173, 196, 213)';
const palette = {
  pink: 'rgb(255, 121, 171)',
  blue: 'rgb(118, 178, 237)',
  gold: 'rgb(255, 207, 120)'
};
const pages = [
  { tab: '홈', frame: '#sheet', first: '.profile', cards: ['.room', '.avatar'] },
  { tab: '미니룸', frame: '#spaces', first: '#personalRoomName', cards: ['.room-stage'] },
  { tab: '인벤토리', frame: '#routineBag[open]', first: '#routineBag > header' },
  { tab: '방명록', frame: '#sheet', first: '#noteBack' },
  { tab: '친구', frame: '#sheet', first: '.friend-heading' }
];

async function checkPage(page, { tab, frame, first, cards = [] }, tone, home) {
  const nav = page.getByRole('navigation', { name: '미니홈피 메뉴' });
  await page.locator(first).waitFor();
  const tabs = await nav.locator('a').evaluateAll(links => {
    const pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    function luminance(color) {
      pixel.fillStyle = color;
      pixel.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...pixel.getImageData(0, 0, 1, 1).data].slice(0, 3).map(value => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    return links.map(link => {
      const css = getComputedStyle(link);
      const { x, y, width, height } = link.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(link);
      const label = range.getBoundingClientRect();
      const brightness = [luminance(css.backgroundColor), luminance(css.color)].sort((a, b) => b - a);
      return {
        name: link.classList.contains('settings-tab') ? '설정' : link.textContent.trim(),
        active: link.getAttribute('aria-current') === 'page',
        background: css.backgroundColor,
        border: css.borderTopColor,
        position: [x, y, width, height],
        contrast: (brightness[0] + 0.05) / (brightness[1] + 0.05),
        fits: label.top >= y && label.bottom <= y + height
      };
    });
  });
  assert.deepEqual(tabs.map(t => t.name), [...pages.map(p => p.tab), '설정']);
  assert.deepEqual(tabs.filter(t => t.active).map(t => t.name), [tab]);
  for (const entry of tabs) {
    assert.equal(entry.background, entry.active ? 'rgb(255, 255, 255)' : entry.name === '설정' ? 'rgb(247, 246, 250)' : palette[tone], entry.name);
    assert.equal(entry.border, entry.name === '설정' && entry.active ? 'rgb(131, 151, 174)' : gray);
    assert.ok(entry.contrast >= 4.5 && entry.fits, entry.name + ' label needs contrast and room');
  }
  const positions = tabs.map(t => t.position);
  if (home) assert.deepEqual(positions, home.tabs, 'tabs line up with the home');

  for (const selector of [frame, ...cards]) {
    assert.deepEqual(await page.locator(selector).evaluate(el => {
      const css = getComputedStyle(el);
      return [css.borderTopWidth, css.borderTopStyle, css.borderTopColor];
    }), ['1px', 'solid', gray], selector);
  }

  const rings = await page.locator('#sheet, #spaces, #routineBag, .notebook').evaluateAll(elements =>
    elements.flatMap(el => {
      const binding = getComputedStyle(el, '::before');
      if (!el.getClientRects().length || !binding.backgroundImage.includes('radial-gradient')) return [];
      return [el.getBoundingClientRect().top + parseFloat(binding.height)];
    }));
  assert.equal(rings.length, 1, tab + ' has one row of binding rings');
  assert.ok((await page.locator(first).boundingBox()).y >= rings[0], tab + ' content clears the rings');

  const upper = await page.locator(frame).boundingBox();
  let bottom = upper.y + upper.height;
  if (tab === '미니룸') {
    assert.equal(await page.locator(frame).evaluate(el => getComputedStyle(el).borderBottomWidth), '0px');
    const lower = await page.locator('body > main').boundingBox();
    bottom = lower.y + lower.height;
  }
  const paper = [upper.x, upper.y, upper.width, bottom];
  if (home) assert.deepEqual(paper, home.paper, 'paper edges line up with the home');
  if (tab === '홈') {
    assert.equal(await page.locator('.guest').evaluate(el => getComputedStyle(el).borderTopStyle), 'dashed');
  }
  return { tabs: positions, paper };
}

withServer(async base => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [width, height, changedTone, swatch] of [[360, 780, 'blue', '블루'], [390, 844, 'gold', '옐로']]) {
      const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
      const joined = await page.request.post(base + '/api/members/join', {
        headers: { 'X-Miniroom': '1' },
        data: { name: '노트 검수', username: 'notebook-theme-' + width, password: '012345', nickname: '구름', completedIntro: true }
      });
      assert.equal(joined.status(), 201);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const nav = page.getByRole('navigation', { name: '미니홈피 메뉴' });
      let home;
      async function browse(tone) {
        await page.goto(base + '/miniroom/home?space=dream');
        for (const [index, current] of pages.entries()) {
          if (index > 0) await nav.locator('a').nth(index).tap();
          await page.locator('html[data-tone="' + tone + '"]').waitFor({ state: 'attached' });
          const geometry = await checkPage(page, current, tone, home);
          if (index === 0) home = geometry;
          if (process.env.MINIROOM_THEME_SHOTS) {
            await page.screenshot({ path: path.join(process.env.MINIROOM_THEME_SHOTS, 'notebook-' + width + '-' + tone + '-' + index + '.png') });
          }
        }
      }
      await browse('pink');
      await nav.getByRole('link', { name: '설정', exact: true }).tap();
      await page.getByRole('button', { name: swatch, exact: true }).tap();
      await page.locator('html[data-tone="' + changedTone + '"]').waitFor({ state: 'attached' });
      await page.reload();
      const savedTheme = page.getByRole('button', { name: swatch, exact: true, pressed: true });
      await savedTheme.waitFor();
      await checkPage(page, { tab: '설정', frame: '#sheet', first: '[data-view=profile] .settings-heading' }, changedTone, home);
      await browse(changedTone);
      assert.deepEqual(errors, []);
      await page.close();
      console.log('PASS', width, height, '공통 실선·스프링·탭 위치와 활성 표시, 핑크 및 ' + swatch + ' 저장 후 복원');
    }
  } finally {
    await browser.close();
  }
}).catch(error => { console.error(error); process.exitCode = 1; });
