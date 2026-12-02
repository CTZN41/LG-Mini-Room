const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async(base,filename)=>{
  const browser=await chromium.launch({channel:'chrome'}),db=new DatabaseSync(filename);
  try{
    const ctx=await browser.newContext({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    db.exec('PRAGMA busy_timeout=5000');
    const post=(path,data)=>ctx.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data});
    async function ok(path,data){const res=await post(path,data),body=await res.json();assert.ok(res.ok(),path+' '+JSON.stringify(body));return body}
    const {id:owner}=await ok('join',{name:'상점',username:'shopper',password:'012345',nickname:'상점'});
    const tv='catalog:tv:55LX1QKNA',obj=id=>({id,k:tv,x:30,y:20,e:0,f:0,turn:0});
    const personal={schemaVersion:1,revision:0,collection:[tv],collectedAt:{[tv]:1},savedRoutines:[],dreamLayout:{},myLayout:{}};
    const layout={layoutVersion:1,room:'A',theme:'pink',woodRooms:['A','B','C'],layouts:{A:[obj(1)],B:[obj(2)],C:[obj(3)]}};
    const read=key=>JSON.parse(db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(owner,key).value);
    for(const [key,value] of Object.entries({'lg-miniroom.state':personal,dotroom:layout,'lg-miniroom.dot.my':layout}))
      await ok('save',{owner,key,before:null,value:JSON.stringify(value)});
    assert.equal((await ok('claim',{owner})).points,301);
    const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(20000);
    const open=()=>page.goto(base+'/editor?space=dream&app=thinq&homeAction=shop');
    const row=k=>page.locator('#shopGallery li[data-sku="'+k+'"] button');
    await open();await page.locator('#decorShop .close').tap();
    const point=await page.evaluate(key=>{
      const {room,theme,layouts}=JSON.parse(miniroomStorage.getItem('dotroom'));
      const items=DotScene.sorted(room,layouts[room]),o=items.find(i=>i.k===key);
      const q=DotScene.place(room,theme,o),c=document.querySelector('#scene'),r=c.getBoundingClientRect();
      for(let y=3;y<q.s.h-3;y+=2)for(let x=3;x<q.s.w-3;x+=2){
        const X=r.x+(q.x+x+.5)*r.width/c.width,Y=r.y+(q.y+y+.5)*r.height/c.height;
        if(document.querySelector('#view').contains(document.elementFromPoint(X,Y))&&
          DotScene.hits(room,theme,items,q.x+x,q.y+y)[0]===o)return [X,Y];
      }
      throw Error('TV 터치 지점을 찾지 못했어요.');
    },tv);
    await page.touchscreen.tap(...point);
    const pulse=w=>page.waitForResponse(r=>r.url().endsWith('/dream-usage')&&r.request().postDataJSON().weight===w&&r.ok());
    await Promise.all([pulse(1),page.locator('#lifeActions').getByRole('button',{name:'영화 보기',exact:true}).tap()]);
    await Promise.all([pulse(0),page.goBack()]);
    await open();await row('retro-set').tap();await page.locator('#shopSubmit').tap();
    await page.locator('#shopNotice').filter({hasText:'포인트가 부족'}).waitFor();
    await row('decor_coffee').tap();await page.locator('#shopCancel').tap();
    await row('decor_coffee').tap();await page.locator('#shopSubmit').tap();
    await page.locator('#shopBalance').filter({hasText:'201P'}).waitFor();
    await row('decor_coffee').tap();await page.locator('#bagPlaceConfirm').tap();
    await page.evaluate(()=>miniroomStorage.whenSynced());
    assert.ok(Object.values(read('dotroom').layouts).flat().some(o=>o.k==='decor_coffee'));
    await open();await page.locator('[data-shop=sale]').tap();
    await row(tv).tap();await page.locator('#shopPrompt').filter({hasText:'배치 3개'}).waitFor();
    // The server commits, but the browser loses the response. Reuse the original ticket.
    await page.route('**/api/members/trade',async route=>{const result=await route.fetch();assert.equal(result.status(),200);await route.abort('failed')},{times:1});
    await page.locator('#shopSubmit').tap();await page.getByRole('button',{name:'거래 다시 확인'}).tap();
    await page.locator('#shopBalance').filter({hasText:'231P'}).waitFor();
    assert.equal(await row(tv).count(),0);assert.equal(read('lg-miniroom.state').collection.length,0);
    assert.equal(Object.values(read('dotroom').layouts).flat().filter(o=>o.k===tv).length,0);
    assert.deepEqual(read('lg-miniroom.dot.my'),layout);
    assert.equal(db.prepare("SELECT count(*) n FROM rewards WHERE kind='sell' AND owner=?").get(owner).n,1);
    await page.reload();assert.ok(Object.values(read('dotroom').layouts).flat().some(o=>o.k==='decor_coffee'));
    await ctx.close();
    const api=await import('../rewards.mjs'),day=Date.parse('2026-11-29T14:59:00Z');
    for(const task of ['friend-visit','stranger','note','import'])api.markDaily(db,owner,task,day);
    for(let i=0;i<3;i++)api.claimDaily(db,owner,day);
    assert.equal(api.wallet(db,owner).points,411);
    api.claimDaily(db,owner,day+60001);assert.equal(api.wallet(db,owner).points,411);
    const fresh=await browser.newContext();
    const create=await fresh.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{name:'세트',username:'bundles',password:'123456',nickname:'세트'}});
    const second=(await create.json()).id;assert.ok(second);
    db.prepare("INSERT INTO rewards VALUES(?,'tutorial','fixture',350,0,?)").run(second,day);
    const trade={owner:second,kind:'buy',item:'retro-set',ticket:'test-bundle-duplicate'};
    const orders=await Promise.all([1,2].map(()=>fresh.request.post(base+'/api/members/trade',{headers:{'X-Miniroom':'1'},data:trade})));
    assert.ok(orders.every(r=>r.ok()));assert.equal(api.wallet(db,second).decor.length,4);assert.equal(api.wallet(db,second).points,0);
    const used=(session,weight,time)=>api.dreamUsage(db,owner,{session,weight},time);
    const initialXp=api.wallet(db,owner).xp;
    const session='dream-test-owner-1';used(session,1,day);
    assert.equal(used('dream-test-owner-2',1,day+100).active,false);
    for(let i=1;i<=180;i++)used(session,1,day+i*20000);
    used(session,0,day+3600000);used(session,1,day+7200000);
    assert.equal(api.wallet(db,owner).dreamMinutes,60);assert.equal(api.wallet(db,owner).xp,initialXp+0.5);
    assert.deepEqual(errors,[]);console.log('PASS 360x780: shop, placement, sale recovery, isolation, bundle, daily rollover and foreground-time accounting');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
