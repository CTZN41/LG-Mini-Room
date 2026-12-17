const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');

const camera = 'https://lg-camera-lab.pages.dev/scan?embed=1';
const mock = '<script>const origin=new URL(document.referrer).origin;addEventListener("message",event=>{if(event.data?.type!=="lgcam.photo")return;console.info("handed:"+event.data.file.name)});parent.postMessage({type:"lgcam.ready"},origin)</script>';
const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

withServer(async base => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });
    const signup = await context.request.post(base + '/api/members/join', {
      headers: { 'X-Miniroom': '1' },
      data: { name: '검수', username: 'camera-tabs', password: '123456', nickname: '카메라 검수', completedIntro: true }
    });
    assert.equal(signup.status(), 201);
    await context.route(camera, route => route.fulfill({contentType:'text/html',body:mock}));
    async function open(label) {
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      await page.goto(base + '/miniroom/home?space=dream');
      await page.locator('#roomImage').waitFor();
      const resume = Promise.withResolvers();
      await page.route('**/api/catalog/models?labels=1', async route => {
        if (route.request().frame() === page.mainFrame()) {
          await resume.promise;
        }
        await route.continue();
      });
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('#shoot').tap().then(()=>page.locator('.camera-entry .capture').tap())]);
      const editorRequest = page.waitForRequest(request => request.url().endsWith('/api/catalog/models?labels=1') && request.frame() === page.mainFrame());
      await chooser.setFiles({ name: label, mimeType: 'image/png', buffer: photo });
      await page.waitForURL(url => url.pathname === '/editor');
      await editorRequest;
      return {page, resume};
    }
    const first = await open('fridge-label.png');
    const second = await open('monitor-label.png');
    for (const [tab, name] of [[first,'fridge-label.png'], [second,'monitor-label.png']]) {
      const capture = tab.page.waitForEvent('console', { predicate: message => message.text().startsWith('handed:') });
      tab.resume.resolve();
      assert.equal((await capture).text(), 'handed:' + name);
      assert.equal(await tab.page.evaluate(()=>sessionStorage.getItem('miniroom.camera.photoTicket')),null);
    }
    console.log('PASS two overlapping home camera captures delivered once to the correct tabs');
  } finally { await browser.close(); }
}).catch(error => { console.error(error); process.exitCode = 1; });