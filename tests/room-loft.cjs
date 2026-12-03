const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const fridge='catalog:fridge:M876GBC472';

// 복층 1단계: 40평 드림룸에 ㄱ자 16평 복층과 계단.
// 추천 크기, 냉장고가 막는 계단 자리, 계단 옮기기, 한 번만 차감, 새로고침과 친구 화면, 계단 자리 배치 금지.
withServer(async (base,file)=>{
  const shots=require('node:path').dirname(file)+require('node:path').sep;
  const browser=await chromium.launch({channel:'chrome'});
  let db;
  try{
    db=new DatabaseSync(file);
    const H={'X-Miniroom':'1'};
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3});
    page.setDefaultTimeout(9000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await join(page,base,'loft-one');
    const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
    const save=(key,value)=>page.request.post(base+'/api/members/save',{headers:H,data:{owner,key,before:null,value:JSON.stringify(value)}});
    // 40평 바닥: 2평 칸 5 x 4
    const cells=[];for(let x=0;x<5;x++)for(let y=0;y<4;y++)if(x>1||y>1)cells.push([x,y]);
    db.prepare('INSERT INTO room_cells VALUES(?,?,?)').run(owner,'A',JSON.stringify(cells));
    assert.ok((await save('lg-miniroom.state',{schemaVersion:1,revision:1,collection:[fridge],dreamLayout:{},myLayout:{},savedRoutines:[]})).ok());
    const items=[{id:1,k:fridge,x:0,y:40,f:0,e:0},{id:2,k:'sofa',x:130,y:96,f:0,e:0},{id:3,k:'desk',x:150,y:40,f:0,e:0}];
    assert.ok((await save('dotroom',{layoutVersion:1,room:'A',theme:'pink',layouts:{A:items}})).ok());
    const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
    db.prepare("INSERT INTO rewards VALUES(?,'test','top',?,0,?)").run(owner,2000-await wallet(),Date.now());

    await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();
    await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
    await page.locator('body.room-overview.personal-edit').waitFor();
    await page.locator('#overviewLoft').tap();await page.locator('#loftPanel').waitFor();
    assert.deepEqual(await page.locator('#loftPresets button').allInnerTexts(),['침실형 8평','ㄱ자형 16평'],'40평에 추천 두 가지');
    assert.equal(await page.locator('#loftSize').innerText(),'ㄱ자형 16평');
    await page.locator('#loftWallet').filter({hasText:'보유 코인 2000'}).waitFor();
    assert.equal(await page.locator('#loftBuy').innerText(),'복층 16평 · 1200코인');
    const stair=()=>page.evaluate(()=>DotScene.loftOf('A').stair);
    const first=await stair();
    assert.deepEqual([first.dir,first.y],['front',32],'왼쪽 벽 쪽 계단');
    assert.ok(first.x0>=15,'냉장고를 피해 옮겨진 계단: x='+first.x0);
    assert.ok(await page.locator('#loftBuy').isEnabled());
    // Move back onto the refrigerator: the stair turns invalid and buying stops.
    for(let i=0;i<20&&!(await page.locator('#loftNote.bad').count());i++)await page.locator('#loftPrev').tap();
    assert.match(await page.locator('#loftNote').innerText(),/냉장고.*막고 있어요/);
    assert.ok(await page.locator('#loftBuy').isDisabled(),'유효한 자리가 아니면 구매 불가');
    while(await page.locator('#loftNote.bad').count())await page.locator('#loftNext').tap();
    assert.deepEqual(await stair(),first,'다시 빈 자리로');
    // The design view: the stair's first step on the floor, the last one at the loft opening.
    const box=await page.evaluate(()=>{
      const s=DotScene.loftOf('A').stair,z=DotScene.loftOf('A').z,c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width;
      const pts=[[s.x0,s.y0,z+10],[s.x1,s.y0,z+10],[s.x0,s.y1,0],[s.x1,s.y1,0]].map(([x,y,zz])=>DotScene.project('A',x,y,zz));
      const xs=pts.map(p=>r.x+p[0]*k),ys=pts.map(p=>r.y+p[1]*k);
      return {x:Math.min(...xs)-40,y:Math.min(...ys)-30,width:Math.max(...xs)-Math.min(...xs)+120,height:Math.max(...ys)-Math.min(...ys)+60};
    });
    await page.locator('#loftBuy').evaluate(b=>{b.click();b.click();b.click()});
    await page.locator('#loftPanel').waitFor({state:'hidden'});
    assert.equal(await wallet(),800,'연속 탭에도 1200코인 한 번');
    assert.equal(await page.locator('#overviewLoft').innerText(),'복층 넓히기','복층을 만든 뒤에는 넓히기로 바뀜');
    await page.screenshot({path:shots+'loft_stair_zoom.png',clip:box});
    await page.screenshot({path:shots+'loft_overview.png'});
    // The stair takes its floor: furniture cannot be put there.
    assert.equal(await page.evaluate(()=>{const s=DotScene.loftOf('A').stair;return DotScene.loftObstacle('A',{k:'sofa',x:s.x0,y:s.y0+5,f:0})}),'계단');
    // Reload and a friend's view keep the loft and its stair.
    await page.reload();await page.locator('body.personal-browse').waitFor();
    assert.deepEqual(await page.evaluate(()=>DotScene.loftOf('A').stair),first);
    assert.equal(await page.evaluate(()=>DotScene.loftOf('A').list.length),8);
    const view=await (await page.request.get(base+'/api/members/room?'+new URLSearchParams({id:owner,space:'dream',layout:'A'}))).json();
    assert.equal(view.loft.cells.length,8);assert.deepEqual(view.loft.stair,{x:first.x,y:first.y,dir:first.dir});
    // The server refuses a stair that does not reach the loft, and a second loft.
    const bad=await page.request.post(base+'/api/members/loft-build',{headers:H,data:{owner,room:'A',ticket:'eeeeeeeeeeeeeeee-again',cells:[[0,0],[1,0]],stair:{x:20,y:32,dir:'front'}}});
    assert.equal(bad.status(),409);assert.equal(await wallet(),800);
    assert.deepEqual(errors,[]);
    console.log('PASS 복층 1단계: 추천 크기·냉장고 피해 계단·옮기기·한 번 차감·새로고침·친구 화면·계단 자리');
  }finally{db?.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
