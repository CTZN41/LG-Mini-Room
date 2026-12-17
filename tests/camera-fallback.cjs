// 카메라가 안 열리거나, 판독이 오래 걸리거나, 촬영을 닫아도 미니룸에서 계속할 수 있다.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const endpoint='https://lg-camera-lab.pages.dev/scan?embed=1';
const shots=process.env.SHOTS;
const photo=Buffer.from('label-photo');
// 사진을 받으면 크기를 화면에 남기고 결과는 보내지 않는 카메라
const silent=`<body style="margin:0;background:#eef"><p id="got"></p><script>
  const origin=new URL(document.referrer).origin;
  addEventListener('message',e=>{if(e.data?.type==='lgcam.photo')document.getElementById('got').textContent='사진 '+e.data.file.size});
  parent.postMessage({type:'lgcam.ready'},origin);
</script>`;
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const page=await context.newPage();page.setDefaultTimeout(9000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await join(page,base,'camera-fallback');
    await page.clock.install();
    await page.goto(base+'/editor?space=dream');
    await page.waitForFunction(()=>typeof document.getElementById('libraryButton')?.onclick==='function');
    const shot=name=>shots&&page.screenshot({path:shots+'/'+name+'.png'});
    const frame=page.locator('dialog.camera-frame'),wait=frame.locator('.camera-frame-wait'),help=frame.locator('.camera-frame-help');
    const shoot=async tap=>{
      const [picker]=await Promise.all([page.waitForEvent('filechooser'),tap()]);
      await picker.setFiles({name:'label.jpg',mimeType:'image/jpeg',buffer:photo});await frame.waitFor();
    };
    const scan=async()=>{await page.locator('#scanDream').tap();await shoot(()=>page.locator('.camera-entry .capture').tap())};
    const got=page.frameLocator('dialog.camera-frame iframe').locator('#got');
    const block=route=>route.abort();

    // 1. 카메라가 안 열림: 8초 뒤 다른 방법을 보여 준다.
    await page.route(endpoint,block);
    await scan();
    await wait.getByText('카메라를 연결하고 있어요').waitFor();
    assert.equal(await wait.getByRole('button').count(),0);
    await page.clock.runFor(8100);
    await wait.getByRole('button',{name:'모델명으로 찾기'}).waitFor();await shot('1_camera_not_open');
    // 다시 시도하면 같은 사진을 다시 찍지 않고 넘긴다.
    await page.unroute(endpoint,block);
    await page.route(endpoint,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:silent}));
    await wait.getByRole('button',{name:'다시 시도'}).tap();
    await got.getByText('사진 '+photo.length).waitFor();
    assert.equal(await wait.isVisible(),false);

    // 2. 판독이 오래 걸림: 카메라 화면을 가리지 않고 아래에 안내를 붙인다.
    await page.clock.runFor(20000);assert.equal(await help.isVisible(),false);
    await page.clock.runFor(5100);await help.waitFor();await shot('2_reading_slow');
    const [view,bar]=[await frame.locator('iframe').boundingBox(),await help.boundingBox()];
    assert.ok(view.height>600&&view.y+view.height<=bar.y+1,'카메라 화면과 안내가 겹치지 않음');
    await help.getByRole('button',{name:'다시 시도'}).tap();
    await got.getByText('사진 '+photo.length).waitFor();assert.equal(await help.isVisible(),false);

    // 3. 촬영을 닫음: 다시 찍기와 모델명 찾기를 묻는다.
    const ask=page.locator('dialog.camera-ask');
    await page.getByRole('button',{name:'카메라 닫기'}).tap();
    await ask.waitFor();await shot('3_after_close');
    await shoot(()=>ask.getByRole('button',{name:'📷 다시 찍기'}).tap());
    await got.getByText('사진 '+photo.length).waitFor();
    await page.getByRole('button',{name:'카메라 닫기'}).tap();
    await ask.getByRole('button',{name:'그만하기'}).tap();await ask.waitFor({state:'detached'});

    // 모델명으로 찾아 방에 놓기까지 이어진다.
    await scan();await got.getByText('사진 '+photo.length).waitFor();
    await page.getByRole('button',{name:'카메라 닫기'}).tap();
    await ask.getByRole('button',{name:'모델명으로 찾기'}).tap();
    await page.locator('#correctionQuery:enabled').fill('27U411A');await page.locator('#correctionSubmit').tap();
    await page.locator('#correctionMatches [data-model="27U411A"]').waitFor();await shot('4_search_by_model');
    await page.locator('#correctionMatches [data-model="27U411A"]').tap();
    await page.locator('#placeCollected').waitFor();await page.clock.runFor(1000);await shot('5_found');
    await page.locator('#placeCollected').tap();
    await page.getByRole('button',{name:'여기에 놓기',exact:true}).tap();
    await page.clock.runFor(3000);await shot('6_placed');
    // 새로고침해도 수집한 가전 목록에 남아 있다.
    await page.reload();
    await page.waitForFunction(()=>document.body.innerText.includes('수집한 가전 목록')&&document.body.innerText.includes('모니터'));
    assert.deepEqual(errors,[]);
    console.log('PASS camera blocked, slow reading and closed capture all lead to retry or search, through placement');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
