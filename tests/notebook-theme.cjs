const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const sharp = require('sharp');
const withServer = require('./member-server.cjs');

const gray = 'rgb(173, 196, 213)';
const palette = {
  pink: 'rgb(255, 121, 171)',
  blue: 'rgb(118, 178, 237)',
  purple: 'rgb(178, 153, 226)',
  green: 'rgb(119, 203, 165)',
  gold: 'rgb(255, 207, 120)'
};
const pages = [
  { tab: '홈', frame: '#sheet', first: '.profile', cards: ['.room', '.avatar'] },
  { tab: '미니룸', frame: '#spaces', first: '#personalRoomName', cards: ['.room-stage'] },
  { tab: '인벤토리', frame: '#routineBag[open]', first: '#routineBag > header' },
  { tab: '방명록', frame: '#sheet', first: '#noteBack' },
  { tab: '친구', frame: '#sheet', first: '.friend-heading' }
];

const accents = {
  pink: ['#442639', '#8dd6b1'],
  blue: ['#203755', '#ffc28a'],
  purple: ['#392c50', '#c4da8d'],
  gold: ['#503b19', '#a9b8f3'],
  green: ['#213e34', '#f3a3bc']
};

async function checkAccents(page, tone, tab) {
  const colors = await page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d', {willReadFrequently:true});
    function hex(color) {
      ctx.fillStyle=color; ctx.fillRect(0,0,1,1);
      return '#' + [...ctx.getImageData(0,0,1,1).data].slice(0,3).map(channel=>channel.toString(16).padStart(2,'0')).join('');
    }
    const color = (s,prop) => hex(getComputedStyle(document.querySelector(s))[prop]);
    const meter = Array.from(document.querySelectorAll('#bgm .music-meter i'), el=>hex(getComputedStyle(el).backgroundColor));
    return {quest:color('.quest svg','color'),button:color('.quest','backgroundColor'),bar:color('#bgm','backgroundColor'),
      text:color('#bgm strong','color'),hint:color('#bgm small','color'),play:color('#bgm .transport','color'),meter};
  });
  if(tab==='홈'){
    const image=await page.locator('.quest svg').screenshot();
    const {data,info}=await sharp(image).removeAlpha().raw().toBuffer({resolveWithObject:true});
    const ink=Buffer.from(colors.quest.slice(1),'hex');
    let matching=0;
    for(let i=0;i<data.length;i+=info.channels){
      if(ink.every((channel,j)=>Math.abs(channel-data[i+j])<=2)) matching++;
    }
    assert.ok(matching>=3,'rendered SVG uses the quest button ink');
  }
  const [bar,dream]=accents[tone];
  assert.equal(colors.button,'#ffffff');
  assert.equal(colors.bar,bar);
  const toneHex='#'+palette[tone].match(/\d+/g).map(n=>Number(n).toString(16).padStart(2,'0')).join('');
  assert.equal(colors.meter[0],toneHex);
  assert.deepEqual(colors.meter,[toneHex,colors.meter[1],toneHex,colors.meter[1]]);
  function luminance(hex) {
    const [r,g,b]=hex.slice(1).match(/../g).map(n=>parseInt(n,16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
    return .2126*r+.7152*g+.0722*b;
  }
  assert.ok(luminance(colors.meter[1])>luminance(toneHex));
  assert.ok(1.05/(luminance(colors.quest)+.05)>=3,'white quest button contrast');
  for(const ink of [colors.text,colors.hint,colors.play]) assert.ok((luminance(ink)+.05)/(luminance(bar)+.05)>=4.5,'BGM contrast');
  if(tab==='홈'||tab==='미니룸'){
    const isHome=tab==='홈';
    for(const space of ['my','dream']){
      const toggle=page.locator(isHome?`.switch button[data-space="${space}"]`:(space==='my'?'#myLink':'#dreamLink'));
      await toggle.tap();
      await page.locator('body[data-space="'+space+'"]').waitFor();
      // The chosen item is transparent; the highlight that slides under it carries the color (give the slide time to end).
      await page.waitForTimeout(400);
      const selected=await toggle.evaluate(el=>getComputedStyle(el.parentElement.querySelector(':scope>.seg-pill')).backgroundColor);
      const rgb=space==='my'?palette[tone]:'rgb('+dream.slice(1).match(/../g).map(n=>parseInt(n,16)).join(', ')+')';
      assert.equal(selected,rgb,tab+' '+space);
      if(isHome){
        const badge=await page.locator('[data-equipped] b').evaluate(el=>{
          const css=getComputedStyle(el);
          return [css.backgroundColor,css.backgroundImage];
        });
        assert.deepEqual(badge,[selected,'none'],'장착 루틴 배경이 선택된 방 색과 일치');
      }
      assert.equal(await page.locator('#bgm').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb('+bar.slice(1).match(/../g).map(n=>parseInt(n,16)).join(', ')+')');
    }
  }
  return colors.quest;
}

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
      const questColors=new Map();
      async function browse(tone) {
        await page.goto(base + '/miniroom/home?space=dream');
        for (const [index, current] of pages.entries()) {
          if (index > 0) await nav.locator('a').nth(index).tap();
          await page.locator('html[data-tone="' + tone + '"]').waitFor({ state: 'attached' });
          const geometry = await checkPage(page, current, tone, home);
          const questColor=await checkAccents(page,tone,current.tab);
          if(index===0){
            assert.ok(![...questColors.values()].includes(questColor),'quest icon changes with the selected theme');
            questColors.set(tone,questColor);
            home=geometry;
          }else assert.equal(questColor,questColors.get(tone));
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
      if(width===360) for(const [tone,label] of [['purple','퍼플'],['green','민트']]){
        await nav.getByRole('link',{name:'설정',exact:true}).tap();
        await page.getByRole('button',{name:label,exact:true}).tap();
        await page.locator('html[data-tone="'+tone+'"]').waitFor({state:'attached'});
        await browse(tone);
      }
      assert.deepEqual(errors, []);
      await page.close();
      console.log('PASS', width, height, '공통 실선·스프링·탭 위치와 활성 표시, 핑크 및 ' + swatch + ' 저장 후 복원');
    }
  } finally {
    await browser.close();
  }
}).catch(error => { console.error(error); process.exitCode = 1; });
