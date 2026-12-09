const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');
const join = require('./support/join.cjs');

withServer(async (base, file) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const db = new DatabaseSync(file);
  try {
    for (const [width, height] of [[320, 568], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, isMobile: true });
      page.setDefaultTimeout(7000);
      await join(page, base, 'move-floor-' + width);
      const owner = (await (await page.request.get(base + '/api/members/me')).json()).user.id;
      const post = async (path, data) => {
        const response = await page.request.post(base + '/api/members/' + path, { headers: { 'X-Miniroom': '1' }, data: { owner, ...data } });
        assert.ok(response.ok(), await response.text());
      };
      db.prepare("INSERT INTO rewards VALUES(?,'tutorial','fixture',300,0,?)").run(owner, Date.now());
      const robot=width===390?'catalog:robot:B95AWBH':null;
      if(robot)await post('dream-photo',{ticket:randomUUID(),code:'B95AWBH',key:robot});
      else await post('trade', { ticket: randomUUID(), kind: 'buy', item: 'art_01a' });
      db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(owner, 'A', '[[0,0]]', '{"x":20,"y":62,"dir":"front"}');
      const sofa = { id: 1, k: robot||'art_01a', ...(!robot?{variant:'mint'}:{}), x: 75, y: 10, e: 0, f: 0 };
      await post('save', { key: 'dotroom', before: null, value: JSON.stringify({ layoutVersion: 1, room: 'A', theme: 'pink', layouts: { A: [sofa] } }) });
      const move = page.locator('#moveItemFloor');
      const read = () => page.evaluate(() => JSON.parse(roomStorage.getItem('dotroom')).layouts.A);
      const enterEdit = async () => {
        await page.locator('body.personal-browse').waitFor();
        if (!await page.locator('body.room-overview').count()) await page.locator('#overview').tap();
        await page.locator('#overviewEdit').tap();
        await page.locator('body.personal-edit').waitFor();
      };
      const pick = async () => {
        const point = await page.evaluate(() => {
          const item = JSON.parse(roomStorage.getItem('dotroom')).layouts.A[0];
          const pos = DotScene.place('A', 'pink', item);
          const canvas = document.querySelector('#scene'), rect = canvas.getBoundingClientRect();
          for (let y = 1; y < pos.s.h; y++) for (let x = 1; x < pos.s.w; x++) {
            const px = pos.x + x, py = pos.y + y;
            if (!DotScene.hits('A', 'pink', [item], px, py).length) continue;
            const X = rect.x + (px + .5) * rect.width / canvas.width, Y = rect.y + (py + .5) * rect.height / canvas.height;
            if (['scene','view'].includes(document.elementFromPoint(X, Y)?.id)) return [X, Y];
          }
          throw Error('제품 터치 지점을 찾지 못했어요.');
        });
        await page.touchscreen.tap(...point);
      };
      await page.goto(base + '/editor?space=dream&app=thinq');
      await enterEdit();
      await page.locator('#loftViews [data-view=ground]').tap();
      assert.ok(await move.isHidden());
      await pick();
      assert.equal(await move.innerText(), '복층으로 옮기기');
      await move.tap();
      const [upstairs] = await read();
      assert.equal(upstairs.lv, 2);
      assert.equal(upstairs.variant, sofa.variant);
      assert.ok(await page.evaluate(item => DotScene.fitsLoft('A', item), upstairs));
      assert.equal(await page.locator('#loftViews [data-view=loft]').getAttribute('aria-pressed'), 'true');
      const guides=await page.evaluate(item=>{
        const room='A',scene=document.querySelector('#scene'),canvas=document.createElement('canvas');
        canvas.width=scene.width;canvas.height=scene.height;
        const ctx=canvas.getContext('2d'),move=ctx.moveTo.bind(ctx),stroke=ctx.stroke.bind(ctx),image=ctx.drawImage.bind(ctx);
        let start,footprint,arrow;
        ctx.moveTo=(x,y)=>{start=[x-.5,y-.5];move(x,y)};
        ctx.stroke=()=>{if(ctx.strokeStyle==='#40243d')footprint=start;stroke()};
        ctx.drawImage=(source,...args)=>{
          if(source.width===21&&source.height===14){
            const {e,f}=ctx.getTransform();arrow=[e,f];
          }
          image(source,...args);
        };
        DotScene.paint(ctx,room,'pink',[item],item,null,false,false,true);
        const {z,list}=DotScene.loftOf(room),{w,d}=DotScene.dims(item),{w:bw,d:bd}=DotScene.blockSize(room);
        const [ox,oy]=DotScene.project(room,0,0,z);
        const onDeck=arrow&&(()=>{
          const horizontal=(arrow[0]-ox)/2,vertical=arrow[1]-oy,gx=(vertical+horizontal)/2,gy=(vertical-horizontal)/2;
          return Math.abs(gx-item.x-w/2)<=.6&&gy>=item.y+d/2&&list.some(([x,y])=>gx>=x*bw&&gx<(x+1)*bw&&gy>=y*bd&&gy<(y+1)*bd);
        })();
        return {footprint,expected:DotScene.project(room,item.x,item.y,z),onDeck};
      },upstairs);
      assert.deepEqual(guides.footprint,guides.expected,'the selection outline belongs on the loft deck');
      if(robot)assert.ok(guides.onDeck,'the direction arrow belongs on the loft deck');
      await move.tap();
      assert.notEqual((await read())[0].lv, 2);
      await page.locator('#undo').tap();
      assert.deepEqual(await read(), [upstairs]);
      assert.equal(await page.locator('#loftViews [data-view=loft]').getAttribute('aria-pressed'), 'true');
      await page.locator('#overviewEdit').tap();
      await page.locator('#shareRoom').waitFor();
      await page.locator('#overview').tap();
      await page.locator('body.personal-browse:not(.room-overview)').waitFor();
      await page.evaluate(() => roomStorage.whenSynced());
      await page.reload();
      await enterEdit();
      await page.locator('#loftViews [data-view=loft]').tap();
      await pick();
      assert.deepEqual(await read(), [upstairs]);
      assert.equal(await move.innerText(), '1층으로 옮기기');
      console.log('PASS', width, height, '소파/로봇청소기 이동, 같은 층 가이드, 되돌리기, 저장 및 재진입');
      await page.close();
    }
  } finally { db.close(); await browser.close(); }
}).catch(error => { console.error(error); process.exitCode = 1; });
