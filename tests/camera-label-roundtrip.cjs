// Run against the local camera build linked to the same Mini Room catalog.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const path=require('node:path');
const {tmpdir}=require('node:os');

async function checkViewfinder(browser,base,width,height){
  const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,permissions:['camera']});
  try{
    const page=await context.newPage();
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const dream=base+'/editor?space=dream';
    await page.goto(dream);
    await page.getByRole('button',{name:'＋ 가전 촬영',exact:true}).tap();
    await page.waitForURL('**/scan?**');
    assert.equal(new URL(page.url()).searchParams.get('view'),'miniroom');
    const shutter=page.getByTestId('shutter');
    await page.locator('.mini-camera .camera-video.is-ready').waitFor();
    assert.ok(await shutter.isEnabled());
    for(const control of [page.getByTestId('album'),shutter,page.getByRole('button',{name:'카탈로그에서 직접 찾기'})]){
      const b=await control.boundingBox();
      assert.ok(b.width>=44 && b.height>=44 && b.x>=0 && b.x+b.width<=width+1 && b.y>=0 && b.y+b.height<=height+1);
    }
    const crop=await page.evaluate(()=>{
      const v=document.querySelector('video'),r=v.getBoundingClientRect();
      const g=document.querySelector('[data-testid=guide]').getBoundingClientRect();
      const s=Math.max(r.width/v.videoWidth,r.height/v.videoHeight);
      return {inside:g.left>=r.left&&g.right<=r.right&&g.top>=r.top&&g.bottom<=r.bottom,
        width:Math.round(g.width/s),height:Math.round(g.height/s)};
    });
    assert.ok(crop.inside);
    if(process.env.MINIROOM_C01_SHOT)await page.screenshot({path:path.join(tmpdir(),'miniroom-c01-'+width+'.png')});
    await shutter.tap();
    const photo=page.getByAltText('촬영한 사진');
    await photo.waitFor();await photo.evaluate(im=>im.decode());
    assert.deepEqual(await photo.evaluate(im=>[im.naturalWidth,im.naturalHeight]),[crop.width,crop.height]);
    await page.getByRole('button',{name:'다시 촬영',exact:true}).tap();
    await page.locator('.mini-camera .camera-video.is-ready').waitFor();
    await page.getByTestId('close').tap();await page.waitForURL(dream);
    if(width===320){
      await page.addInitScript(()=>{
        navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('test permission denied','NotAllowedError')};
      });
      await page.getByRole('button',{name:'＋ 가전 촬영',exact:true}).tap();
      await page.getByText('카메라 권한이 없습니다',{exact:true}).waitFor();
      assert.ok(await shutter.isDisabled());
      const chooser=page.waitForEvent('filechooser');
      await page.getByTestId('album').tap();
      const file=await chooser;
      const image=await page.evaluate(()=>{
        const c=document.createElement('canvas');c.width=120;c.height=60;
        return c.toDataURL().split(',')[1];
      });
      await file.setFiles({name:'example.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
      await page.getByTestId('confirm').waitFor();
      await page.getByRole('button',{name:'카탈로그에서 직접 찾기'}).tap();
      await page.locator('#correctionQuery:enabled').waitFor();
      console.log('PASS permission denied, gallery file chooser and Dream Room catalog fallback');
    }
    assert.deepEqual(errors,[]);
    console.log(width+'×'+height,'PASS virtual camera shutter, crop, reachable controls, retake and return');
  }finally{await context.close()}
}

(async()=>{
  const base=process.argv[2]||'http://127.0.0.1:4190';
  const browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream']});
  try{
    for(const [width,height] of [[320,568],[360,780],[390,844]])await checkViewfinder(browser,base,width,height);
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(15000);
    await page.goto(base+'/editor?space=my');
    const button=name=>page.getByRole('button',{name,exact:true});
    async function photograph(lines){
      await button('등록 가전').tap();await button('＋ 추가하기').tap();
      await page.waitForURL('**/scan?returnTo=*');
      const png=await page.evaluate(lines=>{
      const c=document.createElement('canvas');c.width=1200;c.height=620;
      const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
      g.fillStyle='black';g.font='bold 52px Arial, Malgun Gothic';
      g.fillText('LG Electronics',80,120);
      lines.forEach((line,i)=>g.fillText(line,80,250+115*i));
      return c.toDataURL().split(',')[1];
      },lines);
      await page.getByTestId('album-input').setInputFiles({name:'label.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
      await page.getByTestId('confirm').click();
    }
    await photograph(['모델명 : RD21GSGR','모델코드 : RD21GSGR.BAD']);
    await page.getByTestId('register').waitFor({timeout:120000});
    assert.equal(await page.getByTestId('model-code').textContent(),'RD21GSGR');
    await page.getByTestId('register').click();
    await page.locator('#scanReview[open]').waitFor();
    const records=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('lg-miniroom.state')||'{}').cameraAppliances||[]);
    assert.equal((await records()).length,0);
    await button('이 제품이 맞아요').tap();await page.getByText(/등록 완료 · 등록 가전에 추가됐어요/).waitFor();
    assert.deepEqual((await records()).map(r=>r.modelCode),['RD21GSGR']);
    assert.ok(!JSON.stringify(await records()).includes('.BAD'));
    await page.reload();assert.equal((await records()).length,1);
    await photograph(['모델명 : RD21GSGR','모델코드 : RD21GSGR.AKOR']);
    await page.getByTestId('register').click({timeout:120000});
    await page.getByText('이미 등록된 가전입니다.').waitFor();
    await page.waitForURL(base+'/?tab=home');
    assert.equal((await records()).length,1);
    await page.goto(base+'/editor?space=my');
    await photograph(['모델명 : RD21GSGR.BAD','모델코드 : RD21GSGR.BAD']);
    await page.locator('[data-status]').first().waitFor({timeout:120000});
    assert.equal(await page.getByTestId('register').count(),0);
    console.log('PASS verified label deduplicated; unknown full code alone ineligible for registration');
    console.log('PASS synthetic label PNG → real OCR → shared catalog → model photo confirmation → one saved dryer');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
