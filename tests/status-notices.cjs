const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    const joined = await page.request.post(base+'/api/members/join', {headers:{'X-Miniroom':'1'},
      data:{name:'검수',nickname:'검수',username:'status-notices',password:'123456'}});
    assert.equal(joined.status(),201);
    for (const [width,height] of [[320,568],[360,780],[390,844]]) {
      await page.setViewportSize({width,height});
      let reference;
      for (const [path,selector] of [['/members#profile','#toast'],['/editor?space=dream','#notice'],['/miniroom/home','#copyStatus']]) {
        await page.goto(base+path);
        const result = await page.locator(selector).evaluate(box => {
          const check = message => {
            showStatusNotice(box,message);
            const rect=box.getBoundingClientRect(),style=getComputedStyle(box);
            const range=document.createRange();range.selectNodeContents(box);
            return {width:rect.width,left:rect.left,right:rect.right,lines:range.getClientRects().length,
              overflow:box.scrollWidth>box.clientWidth,
              skin:[style.font,style.backgroundColor,style.color,style.border,style.borderRadius,style.boxShadow]};
          };
          const short=check('설정을 저장했어요.');
          const long=check('배치를 저장하지 못했어요. 기존 배치를 확인한 다음 다시 시도해 주세요.\n제품 모델 '+ 'ABC123'.repeat(12));
          const dialog=document.createElement('dialog');
          dialog.style.cssText='inset:0;margin:0;width:100%;height:100%;max-width:none;max-height:none;background:#222';
          document.body.append(dialog);dialog.showModal();
          showStatusNotice(box,'저장 결과를 확인해 주세요.');
          return {short,long};
        });
        assert.equal(result.short.lines,1);
        assert.ok(result.long.lines>=3 && !result.long.overflow);
        assert.ok(result.long.left>=0 && result.long.right<=width);
        const box=page.locator(selector);
        const clip=await box.boundingBox();
        const visible=await page.screenshot({clip});
        await box.evaluate(node=>showStatusNotice(node,''));
        assert.ok(await box.isHidden());
        const dismissed=await page.screenshot({clip});
        assert.ok(!visible.equals(dismissed),'알림이 열린 대화상자 위에 그려짐');
        reference ??= result.short.skin;
        assert.deepEqual(result.short.skin,reference);
      }
      console.log('PASS',width,height,'설정·에디터·홈 알림 스타일, 한 줄·긴 문장·모델 코드·명시적 줄바꿈');
    }
  } finally { await browser.close(); }
}).catch(error => { console.error(error); process.exitCode=1; });
