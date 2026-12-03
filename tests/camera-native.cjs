// 가전 촬영 → 휴대폰 기본 카메라 → 미니룸 안에 띄운 LG 카메라(/scan?embed=1)가 판독 → 결과 처리
// 실제 카메라 대신 같은 메시지 규칙(lgcam.ready → lgcam.photo → lgcam.result)을 따르는 가짜 카메라를 띄운다.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const base=process.argv[2]||'http://127.0.0.1:4174';
const camera='https://lg-camera-lab.pages.dev';
const capture=require('./support/capture-appliance.cjs');
async function check(browser,reply){
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(9000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'demo'}}));
  await page.goto(base+'/editor?space=dream');
  await capture(page,reply.item);
  return {page,errors};
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const fridge={status:'registered',item:{id:'x',modelCode:'M876GBC472',displayName:'LG 냉장고',fullCode:'',category:'냉장고'}};
    // 드림룸: 수집 확인 화면
    let {page,errors}=await check(browser,fridge);
    await page.waitForFunction(()=>/어디에 둘까요/.test(document.getElementById('library')?.innerText||''));
    assert.deepEqual(errors,[]);await page.close();
    // 모니터: 라벨 전체 코드(-BD)와 함께 넘어와도 수집하고, 모니터 도트로 방에 놓는다
    const monitor={status:'registered',item:{id:'x',modelCode:'27U411A',displayName:'LG PC 모니터',fullCode:'27U411A-BD.CKRRMV',category:'모니터'}};
    ({page,errors}=await check(browser,monitor));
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
    // 마이룸에는 촬영 진입점이 없고 드림룸만 촬영할 수 있다.
    page=await browser.newPage();
    await page.goto(base+'/editor?space=my');await page.locator('body.personal-browse').waitFor();
    assert.equal(await page.locator('#openCamera:visible,#scanDream:visible').count(),0);
    await page.close();
    // 카메라에서 취소
    ({page}=await check(browser,{status:'cancelled'}));
    await page.waitForFunction(()=>/촬영을 취소/.test(document.getElementById('notice').textContent));await page.close();
    // DB에 없는 모델을 드림룸에서 접수할 수 있다
    ({page}=await check(browser,{status:'registered',item:{id:'x',modelCode:'ZZTEST9999',displayName:'x',fullCode:'',category:'냉장고'}}));
    await page.locator('#productRequest[open]').waitFor();assert.equal(await page.locator('#requestForm [name=code]').inputValue(),'ZZTEST9999');await page.close();
    // 누른 순간이 아니면(다른 화면에서 넘어온 촬영) 카메라 페이지로 가지 않고 [카메라 열기]를 한 번 더 누르면 기본 카메라
    page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    await page.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'demo'}}));
    let leftForPage=false;
    await page.route(camera+'/scan?returnTo=**',r=>{leftForPage=true;r.fulfill({contentType:'text/html',body:'old camera page'})});
    // 실제 폰처럼 화면을 누른 순간에만 "누른 상태"가 되게 한다 (시험용 크롬은 페이지를 열 때 이미 누른 상태로 칠 때가 있다)
    await page.addInitScript(()=>{
      let tapped=0;addEventListener('pointerdown',()=>{tapped=Date.now()},true);
      Object.defineProperty(navigator,'userActivation',{get:()=>({isActive:Date.now()-tapped<1000,hasBeenActive:tapped>0})});
    });
    await page.goto(base+'/editor?space=dream&homeAction=scan');
    await page.locator('dialog.camera-ask[open]').waitFor();
    const [ask]=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:'📷 카메라 열기'}).tap()]);
    assert.equal(await ask.element().getAttribute('capture'),'environment','한 번 더 누르면 기본 카메라');
    assert.ok(page.url().startsWith(base)&&!leftForPage,'카메라 페이지로 이동하지 않음');
    await page.close();
    console.log('PASS native camera on tap, embedded camera handoff, dream collect, no My Room camera, cancel, catalog rejection and tap prompt instead of the camera page');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
