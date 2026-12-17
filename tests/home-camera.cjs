// 미니홈 카메라 버튼: 누른 순간 홈에서 기본 카메라를 열고, 찍은 사진을 드림룸 안 LG 카메라로 넘겨 판독한다.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const camera='https://lg-camera-lab.pages.dev';
const photo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
// 가짜 카메라: 준비를 알리고, 받은 사진 크기를 기록한 뒤 냉장고를 판독했다고 돌려준다
const fakeCamera=`<!doctype html><script>
const room=location.ancestorOrigins?.[0]||new URL(document.referrer).origin;
addEventListener('message',e=>{
  if(e.origin!==room||e.source!==parent||e.data?.type!=='lgcam.photo')return;
  parent.postMessage({type:'lgcam.result',status:'registered',received:e.data.file instanceof Blob&&e.data.file.size,
    item:{id:'x',modelCode:'M876GBC472',displayName:'LG 냉장고',fullCode:'',category:'냉장고'}},room);
});
parent.postMessage({type:'lgcam.ready'},room);
</script>`;
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const page=await ctx.newPage();page.setDefaultTimeout(15000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    let leftForPage=false,received=null;
    await page.route(camera+'/scan?embed=1',r=>r.fulfill({contentType:'text/html',body:fakeCamera}));
    await page.route(camera+'/scan?returnTo=**',r=>{leftForPage=true;r.fulfill({contentType:'text/html',body:'old camera page'})});
    page.on('console',m=>{if(m.text().startsWith('received:'))received=m.text()});
    const join=await ctx.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{name:'검수',nickname:'홈 카메라',username:'home-camera',password:'123456'}});
    assert.equal(join.status(),201);
    await page.goto(base+'/miniroom/home?space=dream');
    const shoot=page.locator('#shoot');await shoot.waitFor();
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),shoot.tap().then(()=>page.locator('.camera-entry .capture').tap())]);
    assert.equal(await chooser.element().getAttribute('capture'),'environment','홈에서 누른 순간 기본 카메라');
    assert.ok(page.url().includes('/miniroom/home'),'사진을 고르기 전에는 홈에 머문다');
    await chooser.setFiles({name:'label.png',mimeType:'image/png',buffer:photo});
    await page.waitForURL(url=>url.pathname==='/editor'&&url.searchParams.get('space')==='dream');
    // 판독 결과가 실제로 화면에 나올 때까지 (숨은 안내 글자만으로는 끝난 게 아니다)
    await page.locator('#placeCollected').waitFor();
    assert.match(await page.locator('#library').innerText(),/어디에 둘까요/);
    assert.ok(!leftForPage,'카메라 페이지로 이동하지 않음');
    // 사진은 한 번만 쓰인다
    assert.equal(await page.evaluate(()=>new Promise(r=>{const o=indexedDB.open('miniroom-camera',1);
      o.onsuccess=()=>{const g=o.result.transaction('photo').objectStore('photo').count();g.onsuccess=()=>{o.result.close();r(g.result)}}})),0);
    assert.deepEqual(errors,[]);
    console.log('PASS mini home camera opens the phone camera on tap and the Dream Room reads the photo in place');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
