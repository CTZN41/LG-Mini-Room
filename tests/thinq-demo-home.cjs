const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {tmpdir} = require('node:os');
const {chromium} = require('playwright');
const withServer = require('./member-server.cjs');

// Exercise the UID allowlist with the production fixture and an isolated member database.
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
      return (await response.json()).id;
    };
    const demoUid=await join(ctx,'demo-home');
    assert.equal(demoUid,'00000001');
    const units = async () => (await (await ctx.request.get(base+'/api/thinq/devices')).json()).devices;
    assert.deepEqual((await units()).map(d=>[d.room,d.name,d.category]),[
      ['주방','주방 냉장고','냉장고'],['다용도실','세탁기','세탁기'],['다용도실','건조기','건조기'],['거실','거실 TV','TV'],
      ['거실','거실 에어컨','에어컨'],['거실','거실 공기청정기','공기청정기'],['거실','로봇청소기','로봇청소기'],['안방','안방 가습기','가습기'],
      ['거실','무드등 1','조명'],['거실','무드등 2','조명'],['거실','2구 스위치','조명 스위치'],['거실','3구 스위치','조명 스위치']]);
    assert.ok((await units()).every(d=>d.photoId),'모두 실제 제품 사진');

    // The device tab groups them by ThinQ room with product photos.
    await page.goto(base+'/?tab=devices');
    await page.locator('.registered-device').nth(11).waitFor();
    assert.deepEqual(await page.locator('#deviceGroups h2').allTextContents(),['주방1대','다용도실2대','거실8대','안방1대']);
    await page.locator('.registered-device img.ready').nth(3).waitFor();
    await page.waitForTimeout(500);
    await shot(page,'demo_1_device_tab');

    // My Room lists the same twelve as registered appliances; two go into the room from the device tab.
    for (const [count,name] of [[1,'거실 TV'],[2,'거실 에어컨']]) {
      await page.goto(base+'/?tab=devices');
      await page.locator('.registered-device').filter({hasText:name}).tap();
      await page.locator('#registeredDetail[open]').waitFor();
      // A member has one room: no 배치할 방 choice with the old B and C rooms.
      assert.ok(await page.locator('#registeredRoomChoice').isHidden(),'배치할 방 선택 없음');
      assert.deepEqual(await page.locator('#registeredRoom option').allTextContents(),['롱 스튜디오']);
      if (count===1) await shot(page,'demo_2_detail');
      await page.getByRole('button',{name:'방에 놓기'}).tap();
      await page.getByRole('button',{name:'여기에 놓기'}).tap();
      await page.waitForFunction(count=>(JSON.parse(roomStorage.getItem('lg-miniroom.dot.my.thinq')||'null')
        ?.layouts?.A||[]).filter(o=>o.deviceId).length===count,count);
      await page.evaluate(()=>roomStorage.whenSynced?.());
    }
    await shot(page,'demo_3_room');
    assert.deepEqual((await units()).filter(d=>d.placed).map(d=>d.name),['거실 TV','거실 에어컨']);
    await page.goto(base+'/?tab=devices');
    await page.locator('.registered-device').filter({hasText:'거실 TV'}).tap();
    await page.locator('#registeredDetail[open]').waitFor();
    assert.equal(await page.locator('#registeredPlacement').innerText(),'배치');
    await shot(page,'demo_4_detail_placed');

    // An account that is not in the file has no ThinQ appliances.
    const other = await browser.newContext();
    assert.notEqual(await join(other,demoUid),demoUid);
    assert.deepEqual((await (await other.request.get(base+'/api/thinq/devices')).json()).devices,[]);
    assert.equal((await (await other.request.get(base+'/api/my-appliances')).json()).mode,'demo');
    assert.deepEqual(errors,[]);
    console.log('PASS 시연용 ThinQ 계정: UID로 연결, 12대 방별 표시·실제 사진, 마이룸 배치, SDK 없이 동작, 다른 계정 제외');
  } finally {await browser.close();}
}

async function main() {
  const dir = await fs.mkdtemp(path.join(tmpdir(),'miniroom-demo-home-'));
  try {
    // No SDK on the path: the demo home must not need it.
    delete process.env.PYTHONPATH;
    process.env.MINIROOM_THINQ_TOKENS_FILE = path.join(dir,'tokens.json');
    process.env.MINIROOM_THINQ_DEMO_UIDS='00000001';
    await fs.writeFile(process.env.MINIROOM_THINQ_TOKENS_FILE,'{}');
    await withServer(verify);
  } finally {await fs.rm(dir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
