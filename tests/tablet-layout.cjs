const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright');
const withServer = require('./member-server.cjs');

const sizes = [[390,844], [600,960], [768,1024], [1024,768], [1280,800], [820,1180], [360,780]];

withServer(async base => {
  const engine = process.env.WEBKIT ? webkit : chromium;
  const browser = await engine.launch(engine === chromium ? { channel:'chrome' } : {});
  try {
    const ctx = await browser.newContext({isMobile:true, hasTouch:true});
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const signup = await ctx.request.post(base+'/api/members/join', {
      headers:{'X-Miniroom':'1'},
      data:{name:'검수', username:'tablet-test', password:'123456', nickname:'구름'}
    });
    assert.equal(signup.status(), 201);
    async function check(selector, top, below) {
      await page.locator(selector).first().waitFor();
      for (const [width,height] of sizes) {
        await page.setViewportSize({width,height});
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const bounds = await page.evaluate(([selector,top,below]) => {
          const rect = s => document.querySelector(s).getBoundingClientRect();
          const body = rect('body'), main = rect(selector);
          return {
            w:body.width, h:body.height, overflow:document.documentElement.scrollWidth-innerWidth,
            main:main.width, bottom:main.bottom,
            stacked:!top || rect(top).bottom <= rect(below).top+1
          };
        }, [selector,top,below]);
        const info = selector+' '+width+'×'+height+' '+JSON.stringify(bounds);
        assert.ok(Math.abs(bounds.w-width)<=1 && Math.abs(bounds.h-height)<=1,info);
        assert.ok(bounds.overflow<=1 && bounds.main>=width-110 && bounds.bottom<=height+1,info);
        assert.ok(bounds.stacked,info);
      }
    }
    await page.goto(base+'/?tab=devices');
    await check('#screens');
    await page.goto(base+'/miniroom/home?space=dream');
    await page.locator('#roomImage:not([hidden]), #enter canvas').first().waitFor();
    await check('#sheet','.room','.list');
    for (const space of ['dream','my']) {
      await page.goto(base+'/editor?space='+space);
      await page.locator('#roomList:not([hidden])').waitFor();
      await check('#view','.room-stage','#roomList');
      await page.locator('#overview').tap();
      await check('.room-overview #view');
      await page.locator('#overview').tap();
      await page.locator('#roomList:not([hidden])').waitFor();
    }
    await page.goto(base+'/inventory');
    await check('#routineBag[open]');
    await page.goto(base+'/members');
    await check('#sheet');
    assert.deepEqual(errors,[]);
    console.log('PASS phone/tablet and rotation on '+engine.name());
  } finally {
    await browser.close();
  }
}).catch(error => { console.error(error); process.exitCode=1; });
