import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {chromium} from 'playwright';
import withServer from './member-server.cjs';

const robot='catalog:robot:R560BL1',sensor='catalog:sensor:TMSMAA4W';
const owner='00000001';
const original={layoutVersion:1,room:'A',theme:'pink',layouts:{A:[
  {id:1,k:robot,x:10,y:10,f:0,e:0},{id:2,k:sensor,x:20,y:20,f:0,e:0}
]}};
const stowed={...original,layouts:{A:original.layouts.A.slice(1)}};
const blank={...original,layouts:{A:[]}};
const empty=JSON.stringify(blank);
const headers={'X-Miniroom':'1'};

await withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const post=(ctx,path,data)=>ctx.request.post(base+'/api/members/'+path,{headers,data});
    const host=await browser.newContext();
    const join=async(ctx,username,nickname)=>{
      const reply=await post(ctx,'join',{username,name:nickname,nickname,password:'012345'});
      assert.equal(reply.status(),201,await reply.text());return (await reply.json()).id;
    };
    assert.equal(await join(host,'dexhost','도감 주인'),owner);
    const save=async(key,value,before=null)=>{
      const reply=await post(host,'save',{owner,key,before,value:JSON.stringify(value)});
      assert.ok(reply.ok(),await reply.text());
    };
    await save('lg-miniroom.state',{schemaVersion:1,revision:1,collection:[robot,sensor],savedRoutines:[]});
    // Seed a retired discovery key and an invalid historic award. Neither is a public card.
    const db=new DatabaseSync(file);
    try{
      db.prepare('INSERT INTO saves VALUES(?,?,?)').run(owner,'lg-miniroom.discovered.clothes-care','collection');
      db.prepare('INSERT INTO dex_award VALUES(?,?)').run(owner,'movie-night');
    }finally{db.close()}

    for(const width of [320,390]){
      const height=width===320?568:844;
      const visitor=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
      const visitorId=await join(visitor,'dexguest'+width,'도감 손님');
      assert.ok((await post(visitor,'friend',{owner:visitorId,friend:owner,action:'request'})).ok());
      assert.ok((await post(host,'friend',{owner,friend:visitorId,action:'accept'})).ok());
      const imports=new DatabaseSync(file);
      try{
        const insert=imports.prepare('INSERT INTO imports(owner,source,share,recipe) VALUES(?,?,?,?)');
        insert.run(visitorId,owner,'old-comfort',JSON.stringify({name:'쾌적한 방',steps:[{operation:'air-cool'}]}));
        insert.run(visitorId,owner,'old-clothes',JSON.stringify({name:'의류 관리',steps:[{operation:'wash-normal'}]}));
        insert.run(visitorId,owner,'current-dex',JSON.stringify({dexId:'B13',name:'바닥 청소 시작'}));
      }finally{imports.close()}
      const copies=await (await visitor.request.get(base+'/api/members/imports')).json();
      assert.deepEqual(copies.imports.map(r=>r.name),['바닥 청소 시작','거실 공기 맞추기']);
      const room=async()=> (await visitor.request.get(base+'/api/members/room?id='+owner+'&space=dream')).json();
      assert.deepEqual((await room()).discoveries,[]);
      await save('dotroom',original,width===320?null:empty);
      const discovered=(await room()).discoveries;
      assert.deepEqual(discovered.map(r=>r.dexId),['B13']);
      assert.deepEqual(discovered[0].placedProducts,[{family:'로봇청소기',key:robot},{family:'모션·조도센서',key:sensor}]);

      const page=await visitor.newPage();
      const errors=[];page.on('pageerror',error=>errors.push(error.message));
      await page.goto(base+'/members#search');
      await page.locator('#friends [data-uid="'+owner+'"] button').tap();
      await page.locator('#friendActions').getByRole('link',{name:'미니룸 방문'}).tap();
      await page.locator('#roomImage:visible').waitFor();
      const poster=await page.locator('#roomImage').getAttribute('src');
      const friendHome=page.url();
      const friendFull='/editor?space=dream&app=thinq&homeAction=overview&visit='+owner;
      assert.equal(await page.locator('#roomTab').getAttribute('href'),friendFull);
      let release,requested;
      const held=new Promise(resolve=>{release=resolve});
      const loading=new Promise(resolve=>{requested=resolve});
      const roomRequest=route=>{
        if(route.request().frame()!==page.mainFrame()||
           !new URL(page.url()).pathname.endsWith('/editor'))return route.continue();
        requested();
        return held.then(()=>route.continue());
      };
      await page.route('**/api/members/room?*',roomRequest);
      try{
        await page.locator(width===320?'#full':'#roomTab').tap();
        await loading;
        await page.locator('html[data-visit-entry=dream] body.room-overview.visit-room').waitFor();
        assert.equal(new URL(page.url()).searchParams.get('visit'),owner);
        assert.equal(await page.locator('#personalRoomName').isVisible(),false);
        assert.equal(await page.locator('#roomList').isVisible(),false);
        assert.equal(await page.locator('#overviewSpace').innerText(),'드림룸');
        assert.equal(await page.locator('#entryPoster:visible').getAttribute('src'),poster);
      }finally{release()}
      await page.waitForFunction(()=>!document.documentElement.dataset.visitEntry);
      assert.equal(await page.locator('#entryPoster').isHidden(),true);
      await page.unroute('**/api/members/room?*',roomRequest);
      await page.locator('#overview').tap();
      await page.waitForURL(friendHome);
      await page.locator('#visitRoutines').getByText('루틴 도감 1개').tap();
      await page.locator('#friendBook').getByRole('button',{name:/바닥 청소 시작/}).tap();
      const detail=page.locator('#recipeDetail[open]');
      await detail.getByText('로봇청소기',{exact:true}).waitFor();
      await detail.getByText('바닥 청소 · 필수').waitFor();
      await detail.getByText(/R560BL1/).waitFor();
      await detail.getByText('모션·조도센서',{exact:true}).waitFor();
      await detail.getByText('발견 조건').waitFor();
      assert.doesNotMatch(await detail.innerText(),/실행 시간은 내 방에서/);
      await detail.getByRole('button',{name:'상세 닫기'}).tap();
      await page.locator('#friendBook [data-close]').tap();
      await save('dotroom',stowed,JSON.stringify(original));
      await page.locator('#visitRoutines').tap();
      await page.locator('#friendBook[open]').getByText('아직 발견한 루틴이 없어요.').waitFor();
      assert.deepEqual((await room()).discoveries,[]);
      const status=await (await host.request.get(base+'/api/members/dream-discoveries')).json();
      assert.ok(status.dex.earned.includes('B13'),'stowing leaves the owner’s discovery intact');
      await page.locator('#friendBook [data-close]').tap();
      await save('dotroom',original,JSON.stringify(stowed));
      await page.locator('#visitRoutines').tap();
      await page.locator('#friendBook').getByRole('button',{name:/바닥 청소 시작/}).waitFor();
      await save('dotroom',blank,JSON.stringify(original));
      assert.deepEqual(errors,[]);
      await visitor.close();
    }
  }finally{await browser.close()}
});
console.log('PASS friend list → visit → direct overview with delayed room data → current Dream Room discoveries at 320×568 and 390×844');
