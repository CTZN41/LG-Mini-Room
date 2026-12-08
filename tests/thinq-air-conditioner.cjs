const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {tmpdir} = require('node:os');
const {chromium} = require('playwright');
const withServer = require('./member-server.cjs');

// 실제 ThinQ 계정처럼 에어컨이 판매 모델명 대신 내부 코드(CST_…)로 오면, 종류(에어컨)로 디바이스 탭과 마이룸에 보이고
// 에어컨 기본 도트로 방에 놓을 수 있다. 같은 코드의 두 대는 따로 놓인다. THINQ_AC_SHOTS=<folder> 이면 화면을 저장한다.
const shots = process.env.THINQ_AC_SHOTS;
async function verify(base) {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const ctx = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const page = await ctx.newPage();
    const errors = [];page.on('pageerror',e=>errors.push(e.message));
    const join = await ctx.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},
      data:{name:'검수',nickname:'검수',username:'ac-owner',password:'012345'}});
    assert.ok(join.ok());
    const {id:owner}=await join.json();
    const other=await browser.newContext();
    const otherJoin=await other.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},
      data:{name:'분리 검수',nickname:'분리 검수',username:owner,password:'012345'}});
    assert.equal(otherJoin.status(),201);
    assert.notEqual((await otherJoin.json()).id,owner);
    assert.deepEqual((await (await other.request.get(base+'/api/thinq/devices')).json()).devices,[]);
    assert.equal((await (await other.request.get(base+'/api/my-appliances')).json()).mode,'demo');
    await other.close();
    const units = async () => (await (await ctx.request.get(base+'/api/thinq/devices')).json()).devices;
    assert.deepEqual((await units()).map(d=>[d.name,d.category,d.modelCode,d.placed]),
      [['거실 에어컨','에어컨','CST_570004_WW',false],['안방 에어컨','에어컨','CST_570004_WW',false]]);

    for (const [count,name] of [[1,'거실 에어컨'],[2,'안방 에어컨']]) {
      await page.goto(base+'/?tab=devices');
      await page.locator('.registered-device').filter({hasText:name}).tap();
      await page.locator('#registeredDetail[open]').waitFor();
      assert.equal(await page.locator('#registeredTitle').innerText(),name);
      await page.getByRole('button',{name:'방에 놓기'}).tap();
      await page.getByRole('button',{name:'여기에 놓기'}).tap();
      await page.waitForFunction(count=>(JSON.parse(roomStorage.getItem('lg-miniroom.dot.my.thinq')||'null')
        ?.layouts?.A||[]).filter(o=>o.deviceId).length===count,count);
      await page.evaluate(()=>roomStorage.whenSynced?.());
    }
    if (shots) await page.screenshot({path:path.join(shots,'thinq_ac_room.png')});
    assert.deepEqual((await units()).map(d=>d.placed),[true,true]);
    const placed = await page.evaluate(()=>JSON.parse(roomStorage.getItem('lg-miniroom.dot.my.thinq')).layouts.A.filter(o=>o.deviceId));
    assert.equal(new Set(placed.map(o=>o.deviceId)).size,2,'두 대가 각각 놓임');
    assert.ok(placed.every(o=>o.k==='camera:CST_570004_WW'),'에어컨 기본 도트 '+placed.map(o=>o.k));
    await page.goto(base+'/?tab=devices');
    await page.locator('.device-placement.placed').nth(1).waitFor();
    if (shots) await page.screenshot({path:path.join(shots,'thinq_ac_devices.png')});
    assert.deepEqual(errors,[]);
    console.log('PASS ThinQ 내부 코드 에어컨 2대: 디바이스 탭 표시, 마이룸에 각각 배치, 배치됨 표시');
  } finally {await browser.close();}
}

async function main() {
  // Emulate only the ThinQ SDK with the shape a real account returned (deviceType and alias, an internal model name).
  const dir = await fs.mkdtemp(path.join(tmpdir(),'miniroom-sdk-'));
  try {
    await fs.mkdir(path.join(dir,'thinqconnect'));
    await fs.writeFile(path.join(dir,'thinqconnect','__init__.py'),'');
    await fs.writeFile(path.join(dir,'aiohttp.py'),'class ClientSession:\n async def __aenter__(self): return self\n async def __aexit__(self,*args): pass\n');
    await fs.writeFile(path.join(dir,'thinqconnect','thinq_api.py'),`class ThinQApi:
 def __init__(self,**kwargs): pass
 async def async_get_device_list(self):
  return [{"deviceId":"ac-"+str(i),"deviceInfo":{"deviceType":"DEVICE_AIR_CONDITIONER","modelName":"CST_570004_WW","alias":r+" 에어컨","reportable":True}} for i,r in enumerate(["거실","안방"])]
`);
    process.env.PYTHONPATH=dir;
    process.env.MINIROOM_THINQ_DEMO_UIDS='00000001'; // The real connection wins for this UID.
    process.env.MINIROOM_THINQ_TOKENS_FILE=path.join(dir,'tokens.json');
    await fs.writeFile(process.env.MINIROOM_THINQ_TOKENS_FILE,JSON.stringify({'00000001':'test-only'}));
    await withServer(verify);
  } finally {await fs.rm(dir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
