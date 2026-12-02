const assert = require('node:assert/strict');
const {chromium,webkit} = require('playwright');
const withServer = require('./member-server.cjs');

async function checkScroll(page, sheet, list, first) {
  await first.waitFor();
  await page.evaluate(()=>document.fonts.ready);
  const rings = await sheet.evaluate(el => getComputedStyle(el,'::before').backgroundImage);
  assert.match(rings,/radial-gradient/);
  const box = await sheet.boundingBox();
  const strip = {x:Math.ceil(box.x)+12, y:Math.ceil(box.y)+1, width:Math.floor(box.width)-26, height:17};
  const snapshot = () => page.screenshot({clip:strip});
  const before = await snapshot();
  const moved = await list.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  assert.ok(moved > 100, '긴 목록이 실제로 스크롤됨');
  const firstBox = await first.boundingBox();
  assert.ok(firstBox.y + firstBox.height <= (await list.boundingBox()).y + 17);
  assert.ok(before.equals(await snapshot()), '스크롤 전후 노트 상단 17px의 스프링 그림이 같아야 합니다');
}

withServer(async base => {
  const browser = process.argv.includes('--webkit') ? await webkit.launch() : await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:360,height:780},hasTouch:true,isMobile:true});
    page.setDefaultTimeout(9000);
    const visitor = await browser.newContext();
    async function join(context,name) {
      const response = await context.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{name,username:name,password:'123456',nickname:name,completedIntro:true}});
      assert.equal(response.status(),201);
      return (await response.json()).id;
    }
    const owner = await join(page.context(),'binding-owner'), writer = await join(visitor,'binding-writer');
    const inventory = base+'/inventory?space=dream&app=thinq';
    await page.goto(inventory);
    const bag = page.locator('#routineBag[open]');
    await bag.locator('[data-scope="dream"]').tap();
    const empty = bag.getByText('가전 촬영으로 제품을 모아 보세요.');
    await empty.waitFor();
    assert.ok((await empty.boundingBox()).y >= (await bag.boundingBox()).y+18);
    const catalog = await (await page.request.get(base+'/api/catalog?category='+encodeURIComponent('냉장고'))).json();
    const collection = catalog.rows.slice(0,30).map(row=>'catalog:fridge:'+row.model);
    const saved = await page.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},data:{owner,key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection,dreamLayout:{},myLayout:{},savedRoutines:[]})}});
    assert.ok(saved.ok());
    const guestbook = base+'/members?visit='+owner+'&space=dream#guestbook';
    await page.goto(guestbook);
    const firstNotePrompt = page.getByText('첫 방명록을 남겨 주세요.');
    await firstNotePrompt.waitFor();
    assert.ok((await firstNotePrompt.boundingBox()).y >= (await page.locator('#sheet').boundingBox()).y+18);
    for(let i=0;i<18;i++) {
      const note = await visitor.request.post(base+'/api/members/note',{headers:{'X-Miniroom':'1'},data:{owner:writer,source:owner,space:'dream',message:'방명록 스크롤 확인 '+i}});
      assert.ok(note.ok());
    }
    for(const [width,height] of [[320,568],[360,780],[390,844]]) {
      await page.setViewportSize({width,height});
      await page.goto(base+'/miniroom/home?space=dream');
      const home = page.locator('#sheet');
      if(width===320) await checkScroll(page,home,home,home.locator('.profile'));
      await page.goto(guestbook);
      const sheet = page.locator('#sheet');
      await checkScroll(page,sheet,sheet,page.locator('#notes>li').first());
      await page.goto(inventory);
      await bag.locator('[data-scope="dream"]').tap();
      await bag.locator('[data-family="냉장고"]').tap();
      await checkScroll(page,bag,bag.locator('#bagItems'),bag.locator('.bag-unit').first());
      console.log('PASS',width,height,'방명록·제품 목록 끝까지 스크롤한 뒤 스프링 위치와 그림 일치');
    }
  } finally { await browser.close(); }
}).catch(error=>{console.error(error);process.exitCode=1});
