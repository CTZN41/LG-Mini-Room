// 가전 촬영 → 휴대폰 기본 카메라 → 미니룸 안에 띄운 LG 카메라(/scan?embed=1)가 판독 → 결과 처리
// 실제 카메라 대신 같은 메시지 규칙(lgcam.ready → lgcam.photo → lgcam.result)을 따르는 가짜 카메라를 띄운다.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.argv[2]||'http://127.0.0.1:4174';
const camera='https://lg-camera-lab.pages.dev';
const photo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
// 가짜 카메라: 준비를 알리고, 받은 사진 크기를 기록한 뒤 정해진 결과를 돌려준다
const fakeCamera=(reply)=>`<!doctype html><script>
const room=location.ancestorOrigins?.[0]||new URL(document.referrer).origin;
addEventListener('message',e=>{
  if(e.origin!==room||e.source!==parent||e.data?.type!=='lgcam.photo')return;
  parent.postMessage({type:'lgcam.result',...${JSON.stringify(reply)},received:e.data.file instanceof Blob&&e.data.file.size},room);
});
parent.postMessage({type:'lgcam.ready'},room);
</script>`;
async function check(browser,reply,space,button){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(9000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'demo'}}));
  await page.route(camera+'/scan?embed=1',r=>r.fulfill({contentType:'text/html',body:fakeCamera(reply)}));
  await page.route(camera+'/scan?returnTo=**',r=>r.fulfill({contentType:'text/html',body:'old camera page'}));
  await page.goto(base+'/editor?space='+space);
  if(space==='my')await page.getByRole('button',{name:'등록 가전',exact:true}).tap();
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.locator(button).tap()]);
  assert.equal(await chooser.element().getAttribute('capture'),'environment','버튼을 누른 순간 기본 카메라');
  assert.ok(page.url().startsWith(base),'카메라 페이지로 이동하지 않음');
  await chooser.setFiles({name:'label.png',mimeType:'image/png',buffer:photo});
  await page.waitForSelector('dialog.camera-frame',{state:'detached'});
  return {page,errors};
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const fridge={status:'registered',item:{id:'x',modelCode:'M876GBC472',displayName:'LG 냉장고',fullCode:'',category:'냉장고'}};
    // 드림룸: 수집 확인 화면
    let {page,errors}=await check(browser,fridge,'dream','#scanDream');
    await page.waitForFunction(()=>/어디에 둘까요/.test(document.getElementById('library')?.innerText||''));
    assert.deepEqual(errors,[]);await page.close();
    // 모니터: 라벨 전체 코드(-BD)와 함께 넘어와도 수집하고, 모니터 도트로 방에 놓는다
    const monitor={status:'registered',item:{id:'x',modelCode:'27U411A',displayName:'LG PC 모니터',fullCode:'27U411A-BD.CKRRMV',category:'모니터'}};
    ({page,errors}=await check(browser,monitor,'dream','#scanDream'));
    await page.waitForFunction(()=>/어디에 둘까요/.test(document.getElementById('library')?.innerText||''));
    await page.locator('#placeCollected').tap();
    await page.getByRole('button',{name:'여기에 놓기',exact:true}).tap();
    const placedMonitor=()=>{
      const saved=JSON.parse(localStorage.getItem('dotroom')||'{}');
      return saved.layouts?.[saved.room]?.find(item=>item.k==='catalog:monitor:27U411A');
    };
    await page.waitForFunction(placedMonitor);
    const placement=await page.evaluate(placedMonitor);
    await page.reload();await page.locator('#scanDream').waitFor();
    assert.deepEqual(await page.evaluate(placedMonitor),placement);
    if(process.env.SHOT)await page.screenshot({path:process.env.SHOT});
    assert.deepEqual(errors,[]);await page.close();
    // 마이룸: 등록 가전에 추가
    ({page,errors}=await check(browser,fridge,'my','#openCamera'));
    await page.waitForFunction(()=>/등록/.test(document.getElementById('libraryStatus').textContent));
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage['lg-miniroom.state']).cameraAppliances.map(u=>u.modelCode)),['M876GBC472']);
    assert.deepEqual(errors,[]);await page.close();
    // 카메라에서 취소
    ({page}=await check(browser,{status:'cancelled'},'dream','#scanDream'));
    await page.waitForFunction(()=>/촬영을 취소/.test(document.getElementById('notice').textContent));await page.close();
    // DB에 없는 모델은 기존 검증대로 거절
    ({page}=await check(browser,{status:'registered',item:{id:'x',modelCode:'ZZTEST9999',displayName:'x',fullCode:'',category:'냉장고'}},'dream','#scanDream'));
    await page.waitForFunction(()=>/일치하는 수집 모델이 없어요/.test(document.getElementById('notice').textContent));await page.close();
    // 누른 순간이 아니면(홈 화면에서 넘어온 촬영) 예전처럼 카메라 페이지로 이동
    page=await browser.newPage();
    await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'demo'}}));
    await page.route(camera+'/scan?returnTo=**',r=>r.fulfill({contentType:'text/html',body:'old camera page'}));
    await page.goto(base+'/editor?space=dream&homeAction=scan');
    await page.waitForURL(camera+'/scan?returnTo=**');await page.close();
    console.log('PASS native camera on tap, embedded camera handoff, dream collect, my register, cancel, catalog rejection and page fallback');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
