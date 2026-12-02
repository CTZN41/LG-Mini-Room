const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const joined = await page.request.post(base+'/api/members/join', {
      headers:{'X-Miniroom':'1'},
      data:{name:'방 전환 검사',username:'room-switch',password:'123456',nickname:'두 방',completedIntro:true}
    });
    assert.equal(joined.status(),201);
    await page.goto(base+'/miniroom/home?space=my');
    await page.locator('#roomImage').waitFor();
    await page.locator('iframe.reader').waitFor({state:'detached'});
    // Check before yielding to a paint or a network response.
    for (const space of ['dream','my','dream']) {
      const result = await page.evaluate(target => {
        document.querySelector('.switch [data-space="'+target+'"]').click();
        const image = document.getElementById('roomImage');
        return {displayed:!image.hidden, room:image.alt, status:document.getElementById('roomStatus').textContent};
      },space);
      assert.ok(result.displayed && result.room.startsWith(space==='my'?'마이룸':'드림룸'));
      assert.equal(result.status,'');
    }
    await page.addInitScript(() => {
      window.sawEntryCard=false;
      function sample() {
        const entry=document.getElementById('roomEntry');
        if(entry?.checkVisibility({visibilityProperty:true}))window.sawEntryCard=true;
        if(!document.body?.classList.contains('personal-browse'))requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    await page.locator('#roomTab').tap();
    const room = space => page.locator('body.personal-browse[data-space="'+space+'"] #view').waitFor();
    await room('dream');
    // Each space has one room, A 롱 스튜디오, and no room switch.
    assert.equal(await page.locator('#rooms button').count(),0);
    await page.evaluate(()=>roomStorage.whenSynced());
    const warm=[];
    for (const space of ['my','dream','my']) {
      await page.locator('#'+space+'Link').tap();
      await room(space);
      const title=page.locator('#roomListTitle');
      await title.waitFor();assert.equal(await title.innerText(),space==='my'?'루틴 목록':'수집한 가전 목록');
      warm.push(await page.evaluate(()=>!window.sawEntryCard));
      assert.match(await page.locator('#overviewLocation').textContent(),/^A 롱 스튜디오/);
    }
    assert.ok(warm.includes(true),'Every warm switch showed the entry card');
    let release;
    const hold=new Promise(resolve=>{release=resolve});
    await page.route('**/api/catalog/models*',async route=>{await hold;await route.continue()});
    try {
      await page.locator('#dreamLink').tap();
      await page.getByRole('status',{name:'미니룸 열기'}).waitFor();
    } finally { release() }
    await room('dream');
    assert.equal(await page.locator('#roomEntry').isVisible(),false);
    assert.deepEqual(errors,[]);
    console.log('PASS home preview switches synchronously, warm editor switches without a loading card: '+warm.filter(Boolean).length+'/'+warm.length+', per-room layouts and slow recovery');
  } finally { await browser.close() }
}).catch(error=>{console.error(error);process.exitCode=1});
