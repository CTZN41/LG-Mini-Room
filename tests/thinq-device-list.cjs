const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {tmpdir} = require('node:os');
const {chromium} = require('playwright');
const withServer = require('./member-server.cjs');

async function verify(base) {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const ctx = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const page = await ctx.newPage();
    const list = base + '/?tab=devices';
    const endpoint = base + '/api/thinq/devices';
    async function join(context, username) {
      const response = await context.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},
        data:{name:'검수',nickname:'검수',username,password:'012345'}});
      assert.ok(response.ok());
      return (await response.json()).id;
    }
    await page.goto(list);
    await page.locator('#deviceGroups a').getByText('로그인').waitFor();
    assert.equal((await ctx.request.get(endpoint)).status(),401);
    const owner = await join(ctx,'device-test');
    const getUnits = async () => (await (await ctx.request.get(endpoint)).json()).devices;
    const tvs = await getUnits();
    assert.deepEqual(tvs.map(d=>d.name),['거실 TV','침실 TV']);
    assert.notEqual(tvs[0].id,tvs[1].id);
    const save = async (key,value) => {
      const res = await ctx.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},
        data:{owner,key,before:null,value:JSON.stringify(value)}});
      assert.ok(res.ok(),await res.text());
    };
    await save('lg-miniroom.state.thinq',{schemaVersion:1,revision:1,collection:['catalog:robot:R560BL1'],dreamLayout:{},myLayout:{},
      savedRoutines:[],cameraAppliances:[{modelCode:'M876GBC472',category:'냉장고',displayName:'주방 냉장고'}]});
    await save('lg-miniroom.dot.my.thinq',{layoutVersion:1,room:'A',theme:'pink',woodRooms:['A'],layouts:{
      A:[{id:8,k:'catalog:tv:55LX1QKNA',x:12,y:12,f:0,e:0,deviceId:tvs[1].id}]}});
    const units = await getUnits();
    assert.deepEqual(units.map(d=>[d.name,d.placed]),[['거실 TV',false],['침실 TV',true],['주방 냉장고',false]]);
    assert.ok(units.every(d=>d.photoId));
    for (const [width,height] of [[390,844],[320,568]]) {
      await page.setViewportSize({width,height});
      await page.goto(list);
      const cards = page.locator('.registered-device');
      await cards.last().waitFor();
      assert.equal(await cards.count(),3);
      assert.deepEqual(await page.locator('#deviceGroups h2').allTextContents(),['거실1대','침실1대','등록 가전1대']);
      assert.equal(await page.locator('#deviceGroups').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
      await cards.first().locator('img.ready').waitFor();
      if(width===390)await page.screenshot({path:path.join(tmpdir(),'thinq-device-cards-390.png')});
      await cards.filter({hasText:'침실 TV'}).tap();
      await page.locator('#registeredDetail[open]').waitFor();
      assert.equal(await page.locator('#registeredTitle').innerText(),'침실 TV');
      assert.equal(await page.locator('#registeredModel').innerText(),'55LX1QKNA');
      assert.equal(await page.locator('#registeredPlacement').innerText(),'배치');
      assert.doesNotMatch(await page.locator('#registeredDetail').innerText(),/가동 상태|확인할 수 없음|루틴 만들기/);
      assert.match(page.url(),/space=my/);
    }
    const longNames=['LG 울트라기어 게이밍모니터','LG 코드제로 M9 로봇청소기','LG 오브제컬렉션 워시타워',
      'LG 디오스 오브제컬렉션 일반냉장고','초장문공백없는가전명도모바일카드안에서표시해야합니다'];
    const devices=longNames.map((name,i)=>({id:'wide-'+i,name,category:'가전'}));
    await page.route('**/api/thinq/devices',route=>route.fulfill({json:{devices}}));
    for(const [width,height] of [[390,844],[320,568]]){
      await page.setViewportSize({width,height});
      await page.goto(list);
      const names=page.locator('.registered-device strong');
      await names.last().waitFor();
      assert.deepEqual(await names.allTextContents(),longNames);
      assert.ok(await names.evaluateAll(elements=>elements.every(el=>el.scrollWidth<=el.clientWidth)));
      const positions=await names.nth(0).evaluate(el=>{
        const node=el.firstChild,word='게이밍모니터',start=node.data.indexOf(word);
        const range=document.createRange();
        range.setStart(node,start);range.setEnd(node,start+word.length);
        return [...range.getClientRects()].length;
      });
      assert.equal(positions,1,'게이밍모니터 moves as a word');
    }
    await page.unroute('**/api/thinq/devices');
    await page.route('**/api/thinq/devices',route=>route.fulfill({status:503,body:'{}'}));
    await page.goto(list);
    const retry=page.getByRole('button',{name:'다시 시도'});
    await retry.waitFor();
    await page.unroute('**/api/thinq/devices');
    await retry.click();
    await page.getByText('주방 냉장고',{exact:true}).click();
    await page.locator('#registeredDetail[open]').waitFor();
    assert.equal(await page.locator('#registeredModel').innerText(),'M876GBC472');
    assert.equal(await page.locator('#registeredPlacement').innerText(),'미배치');
    assert.doesNotMatch(await page.locator('#registeredDetail').innerText(),/가동 상태|확인할 수 없음|루틴 만들기/);
    const other=await browser.newContext();
    await join(other,'other-home');
    const p=await other.newPage();
    await p.goto(list);
    await p.getByText('마이룸에 등록된 가전이 없어요.').waitFor();
    assert.deepEqual((await (await other.request.get(endpoint)).json()).devices,[]);
    console.log('PASS registered units, room groups, same-model IDs, placement, actual catalog photos, Dream Room exclusion, account isolation, retry and My Room detail at 320×568 and 390×844');
  } finally {await browser.close();}
}

async function main() {
  // Emulate only the ThinQ SDK. The real Python adapter, member store, catalog, and browser still run.
  const dir = await fs.mkdtemp(path.join(tmpdir(),'miniroom-sdk-'));
  try {
    await fs.mkdir(path.join(dir,'thinqconnect'));
    await fs.writeFile(path.join(dir,'thinqconnect','__init__.py'),'');
    await fs.writeFile(path.join(dir,'aiohttp.py'),'class ClientSession:\n async def __aenter__(self): return self\n async def __aexit__(self,*args): pass\n');
    await fs.writeFile(path.join(dir,'thinqconnect','thinq_api.py'),`class ThinQApi:
 def __init__(self,**kwargs): pass
 async def async_get_device_list(self):
  return [{"deviceId":str(i),"deviceInfo":{"deviceType":"DEVICE_TV","alias":r+" TV","modelCode":"55LX1QKNA","roomName":r}} for i,r in enumerate(["거실","침실"])]
`);
    process.env.PYTHONPATH=dir;
    process.env.MINIROOM_THINQ_TOKENS_FILE=path.join(dir,'tokens.json');
    await fs.writeFile(process.env.MINIROOM_THINQ_TOKENS_FILE,JSON.stringify({'00000001':'test-only'}));
    await withServer(verify);
  } finally {await fs.rm(dir,{recursive:true,force:true});}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
