const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

// 홈 화면 방 카드의 [전체 · 1층 · 복층]: 복층이 있는 드림룸이면 버튼이 나오고, 누를 때마다 그 층 사진으로 바뀐다.
// 복층이 없는 방에서는 버튼이 없다. HOME_SHOTS=<folder> 이면 화면을 저장한다.
const shots=process.env.HOME_SHOTS;
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
  try{
    const H={'X-Miniroom':'1'};
    async function account(name,loft){
      const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
      page.setDefaultTimeout(25000);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await join(page,base,name);
      const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
      const post=(path,data)=>page.request.post(base+'/api/members/'+path,{headers:H,data:{owner,...data}});
      const floor=[];for(let x=0;x<5;x++)for(let y=0;y<4;y++)if(x>1||y>1)floor.push([x,y]);
      db.prepare('INSERT INTO room_cells VALUES(?,?,?)').run(owner,'A',JSON.stringify(floor));
      if(loft)db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(owner,'A',JSON.stringify([[0,0],[1,0],[2,0]]),JSON.stringify({x:20,y:32,dir:'front'}));
      for(const sku of ['art_05a','art_08a'])db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,2)').run(owner,sku);
      await post('save',{key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[]})});
      await post('save',{key:'dotroom',before:null,value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',
        layouts:{A:[{id:1,k:'art_05a',x:68,y:3,f:1,turn:3,e:0,lv:loft?2:undefined},{id:2,k:'art_08a',x:120,y:80,f:0,e:0}]}})});
      await page.goto(base+'/miniroom/home?space=dream');
      await page.locator('#roomImage:not([hidden])').waitFor();
      return {page,errors};
    }

    const {page,errors}=await account('home-loft',true);
    await page.locator('#floorViews:not([hidden])').waitFor();
    assert.deepEqual(await page.locator('#floorViews button').allInnerTexts(),['전체','1층','복층']);
    const src=()=>page.locator('#roomImage').getAttribute('src');
    const all=await src();
    if(shots)await page.locator('.room').screenshot({path:shots+'/home_all.png'});
    await page.locator('#floorViews [data-view=ground]').tap();
    const ground=await src();
    assert.notEqual(ground,all,'1층 사진으로 바뀜');
    assert.equal(await page.locator('#floorViews [data-view=ground]').getAttribute('aria-pressed'),'true');
    if(shots)await page.locator('.room').screenshot({path:shots+'/home_ground.png'});
    await page.locator('#floorViews [data-view=loft]').tap();
    const loft=await src();
    assert.ok(loft!==all&&loft!==ground,'복층 사진으로 바뀜');
    if(shots)await page.locator('.room').screenshot({path:shots+'/home_loft.png'});
    await page.locator('#floorViews [data-view=all]').tap();
    assert.equal(await src(),all,'전체로 돌아옴');
    assert.ok(page.url().includes('/miniroom/home'),'버튼을 눌러도 방으로 넘어가지 않음');
    assert.deepEqual(errors,[]);await page.close();

    const plain=await account('home-plain',false);
    await plain.page.waitForTimeout(500);
    assert.ok(await plain.page.locator('#floorViews').isHidden(),'복층 없는 방에는 버튼 없음');
    assert.deepEqual(plain.errors,[]);
    console.log('PASS 홈 방 카드 층 보기: 복층 있으면 전체·1층·복층 사진 전환, 방으로 안 넘어감, 복층 없으면 버튼 없음');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
