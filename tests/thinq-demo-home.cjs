const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {tmpdir} = require('node:os');
const {chromium} = require('playwright');
const withServer = require('./member-server.cjs');

// 시연용 ThinQ 계정: 서버 토큰 파일에 아이디(로그인 ID)로 "demo"를 적으면, LG 계정 대신 data/thinq-demo-home.json의
// 가전 8대가 실제 ThinQ 목록과 같은 변환을 거쳐 디바이스 탭과 마이룸 등록 가전에 나온다. LG SDK가 없어도 된다.
// 파일에 없는 계정에는 나오지 않는다. THINQ_DEMO_SHOTS=<folder> 이면 화면을 저장한다.
const shots = process.env.THINQ_DEMO_SHOTS;
const shot = async (page,name) => { if (shots) await page.screenshot({path:path.join(shots,name+'.png')}); };
async function verify(base) {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const ctx = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    const page = await ctx.newPage();
    const errors = [];page.on('pageerror',e=>errors.push(e.message));
    const join = async (context,username) => {
      const response = await context.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},
        data:{name:'시연',nickname:'시연',username,password:'012345'}});
      assert.ok(response.ok());
    };
    await join(ctx,'demo-home');
    const units = async () => (await (await ctx.request.get(base+'/api/thinq/devices')).json()).devices;
    assert.deepEqual((await units()).map(d=>[d.room,d.name,d.category]),[
      ['주방','주방 냉장고','냉장고'],['다용도실','세탁기','세탁기'],['다용도실','건조기','건조기'],['거실','거실 TV','TV'],
      ['거실','거실 에어컨','에어컨'],['거실','거실 공기청정기','공기청정기'],['거실','로봇청소기','로봇청소기'],['안방','안방 가습기','가습기']]);
    assert.ok((await units()).every(d=>d.photoId),'모두 실제 제품 사진');

    // The device tab groups them by ThinQ room with product photos.
    await page.goto(base+'/?tab=devices');
    await page.locator('.registered-device').nth(7).waitFor();
    assert.deepEqual(await page.locator('#deviceGroups h2').allTextContents(),['주방1대','다용도실2대','거실4대','안방1대']);
    await page.locator('.registered-device img.ready').nth(3).waitFor();
    await page.waitForTimeout(500);
    await shot(page,'demo_1_device_tab');

    // My Room lists the same eight as registered appliances; two go into the room from the device tab.
    for (const [count,name] of [[1,'거실 TV'],[2,'거실 에어컨']]) {
      await page.goto(base+'/?tab=devices');
      await page.locator('.registered-device').filter({hasText:name}).tap();
      await page.locator('#registeredDetail[open]').waitFor();
      if (count===1) await shot(page,'demo_2_detail');
      await page.getByRole('button',{name:'방에 놓기'}).tap();
      await page.getByRole('button',{name:'여기에 놓기'}).tap();
      await page.waitForFunction(count=>(JSON.parse(roomStorage.getItem('lg-miniroom.dot.my.thinq')||'null')
        ?.layouts?.A||[]).filter(o=>o.deviceId).length===count,count);
      await page.evaluate(()=>roomStorage.whenSynced?.());
    }
    await shot(page,'demo_3_room');
    assert.deepEqual((await units()).filter(d=>d.placed).map(d=>d.name),['거실 TV','거실 에어컨']);

    // An account that is not in the file has no ThinQ appliances.
    const other = await browser.newContext();
    await join(other,'someone-else');
    assert.deepEqual((await (await other.request.get(base+'/api/thinq/devices')).json()).devices,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS 시연용 ThinQ 계정: 아이디로 연결, 8대 방별 표시·실제 사진, 마이룸 배치, SDK 없이 동작, 다른 계정 제외');
  } finally {await browser.close();}
}

async function main() {
  const dir = await fs.mkdtemp(path.join(tmpdir(),'miniroom-demo-home-'));
  try {
    // No SDK on the path: the demo home must not need it.
    delete process.env.PYTHONPATH;
    process.env.MINIROOM_THINQ_TOKENS_FILE = path.join(dir,'tokens.json');
    await fs.writeFile(process.env.MINIROOM_THINQ_TOKENS_FILE,JSON.stringify({'demo-home':'demo'}));
    await withServer(verify);
  } finally {await fs.rm(dir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
