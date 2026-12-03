// Visiting a friend opens their room in the home layout: no equipped-routine or camera buttons, the UID button
// becomes add-friend, and the zoom (full room) view is read-only but its appliances still respond.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const headers={'X-Miniroom':'1'};
const fridge='catalog:fridge:M876GBC472',ac='catalog:ac:FQ16ET4HSN';

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[390,844],[320,568]]){
      const options={viewport:{width,height},isMobile:true,hasTouch:true};
      const host=await browser.newContext(options),guest=await browser.newContext(options);
      const post=(ctx,path,data)=>ctx.request.post(base+'/api/members/'+path,{headers,data});
      const join=async(ctx,name,nickname)=>{const r=await post(ctx,'join',{username:name+width,nickname,name,password:'012345'});assert.equal(r.status(),201);return (await r.json()).id};
      const hostId=await join(host,'vh','주인'),guestId=await join(guest,'vg','손님');
      const layout={layoutVersion:1,room:'A',theme:'lime',layouts:{A:[{id:1,k:'sofa',x:46,y:26,turn:1,f:1,e:0},{id:2,k:fridge,x:30,y:20,f:0,e:0},{id:3,k:ac,x:56,y:44,f:0,e:0}]}};
      const state={schemaVersion:1,revision:1,collection:[fridge,ac],collectedAt:{},savedRoutines:[{templateId:'movie-night',anchorId:'sofa',actions:[{actionId:'tv-on',required:true}],bindings:{'tv-on':'host-tv'}}],dreamLayout:{},myLayout:{}};
      for(const [key,value] of [['lg-miniroom.state',state],['dotroom',layout]])assert.ok((await post(host,'save',{owner:hostId,key,before:null,value:JSON.stringify(value)})).ok(),key);
      assert.ok((await post(host,'status',{owner:hostId,message:'놀러 오세요'})).ok());
      const ownLayout={layoutVersion:1,room:'A',theme:'pink',layouts:{A:[{id:1,k:'sofa',x:20,y:20,turn:1,f:1,e:0}]}};
      assert.ok((await post(guest,'save',{owner:guestId,key:'dotroom',before:null,value:JSON.stringify(ownLayout)})).ok());

      const page=await guest.newPage();page.setDefaultTimeout(20000);
      const errors=[],writes=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{if(r.method()==='POST'&&/\/api\/members\/(save|dream-usage|claim|import)/.test(r.url()))writes.push(new URL(r.url()).pathname)});
      const home=base+'/miniroom/home?visit='+hostId+'&space=dream';

      // --- the visit home ---
      await page.goto(home);
      await page.locator('#nickname').filter({hasText:'주인의 방'}).waitFor();
      await page.locator('#roomImage:not([hidden])').waitFor();
      assert.equal(await page.locator('#editMessage').innerText(),'놀러 오세요');
      assert.equal(await page.locator('.badge').isHidden(),true,'no equipped-routine button');
      assert.equal(await page.locator('#shoot').count(),0,'no camera button');
      assert.equal(await page.locator('.avatar').getAttribute('href'),null,'the avatar does not open my settings');
      assert.ok(!(await page.locator('body').innerText()).includes(hostId),'no UID on the page');
      const rows=page.locator('#rows .unit');
      await rows.first().waitFor();
      assert.equal(await rows.count(),2);assert.equal(await rows.evaluateAll(list=>list.every(row=>row.tagName==='DIV')),true,'the friend\'s appliances are only shown');
      assert.match(await page.locator('#rows').innerText(),/냉장고/);
      assert.equal(await page.locator('#all').innerText(),'ALL 2 ›');
      assert.equal(await page.locator('.switch [data-space=my]').isDisabled(),true,'a private 마이룸 is dimmed');
      assert.equal(await page.locator('#full').getAttribute('href'),'/editor?space=dream&app=thinq&homeAction=overview&visit='+hostId);
      const picture=await page.locator('#roomImage').getAttribute('src');
      assert.ok(picture.startsWith('data:image/png'));

      await page.locator('#visitRoutines').tap();
      await page.locator('#friendBook[open]').waitFor();assert.match(await page.locator('#bookTitle').innerText(),/루틴 도감/);
      const sheet=page.locator('#friendBook'),url=page.url();
      assert.equal(url,home);await sheet.getByText('아직 발견한 루틴이 없어요.').waitFor();
      await sheet.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
      const bounds=await sheet.boundingBox();assert.ok(Math.abs(bounds.y+bounds.height-height)<2,'sheet at bottom: '+JSON.stringify(bounds)+' / '+height);
      await sheet.locator('[data-close]').tap();
      assert.equal(await page.locator('#roomImage').getAttribute('src'),picture);
      assert.ok((await post(host,'save',{owner:hostId,key:'lg-miniroom.discovered.movie-night',before:null,value:'collection'})).ok());
      assert.ok((await post(host,'save',{owner:hostId,key:'lg-miniroom.discovered.room-comfort',before:null,value:'collection'})).ok());
      await page.locator('#visitRoutines').tap();await sheet.getByRole('button',{name:/쾌적한 방/}).waitFor();
      assert.equal(await page.locator('#bookCount').textContent(),'2개');
      await sheet.getByRole('button',{name:/영화 보기/}).tap();
      await page.locator('#recipeDetail[open] #detailTitle').getByText('영화 보기').waitFor();
      await page.locator('#recipeDetail [data-close]').tap();await sheet.locator('[data-close]').tap();
      assert.equal(page.url(),home);
      // --- the UID button is the add-friend button ---
      const add=page.locator('#copyUid');
      assert.equal(await add.getAttribute('aria-label'),'친구 추가');
      assert.ok((await add.boundingBox()).width>=28);
      await add.tap();
      await page.locator('#copyUid[aria-label="친구 신청을 보냈어요"]').waitFor();
      assert.equal(await add.isDisabled(),true);
      assert.equal((await (await guest.request.get(base+'/api/members/friends')).json()).outgoing.filter(m=>m.id===hostId).length,1);
      assert.ok((await post(host,'friend',{owner:hostId,friend:guestId,action:'accept'})).ok());
      await page.reload();await page.locator('#nickname').filter({hasText:'주인의 방'}).waitFor();
      await add.waitFor({state:'hidden'});   // friends already: no button

      // --- the full room view: read-only, appliances respond, nothing of mine is written ---
      await page.locator('#full').tap();
      await page.waitForURL(u=>new URL(u).pathname==='/editor'&&new URL(u).searchParams.get('visit')===hostId);
      await page.locator('body.room-overview.visit-room').waitFor();
      await page.locator('#overviewTools').waitFor();
      for(const hidden of ['#overviewEdit','#shareRoom','#overviewHint','#editMode'])assert.equal(await page.locator(hidden).isVisible(),false,hidden+' is hidden');
      assert.equal(await page.locator('#overviewSpace').innerText(),'드림룸');
      const canvas=page.locator('#scene,canvas#scene,#view canvas').first();
      await canvas.waitFor();
      const lit=await page.evaluate(()=>[...document.querySelectorAll('#view canvas')].some(c=>{const x=c.getContext('2d');const d=x.getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i])n++;return n>2000}));
      assert.ok(lit,'the friend\'s room is drawn');
      // Tap the middle of the room: the cat reacts to appliances; nothing may be saved or reported.
      const box=await page.locator('#view').boundingBox();
      await page.touchscreen.tap(box.x+box.width*.45,box.y+box.height*.52);
      await page.waitForTimeout(800);
      assert.deepEqual(writes,[],'a friend\'s room never writes to my account');
      assert.deepEqual(await page.evaluate(()=>JSON.parse(document.getElementById('account-data').textContent).entries.dotroom&&JSON.parse(JSON.parse(document.getElementById('account-data').textContent).entries.dotroom).layouts.A.length),1);
      // Closing goes back to the friend's home, not mine.
      await page.locator('#overview').tap();
      await page.waitForURL(u=>new URL(u).pathname==='/miniroom/home'&&new URL(u).searchParams.get('visit')===hostId);
      await page.locator('#nickname').filter({hasText:'주인의 방'}).waitFor();

      assert.ok((await post(host,'profile',{owner:hostId,nickname:'주인',myPublic:true})).ok());
      await page.goto(home+'&random=1');await page.locator('.next-room').waitFor();
      await page.locator('.switch [data-space=my]').tap();
      const trigger=page.locator('#visitRoutines');await trigger.getByText('설정한 루틴 1개').waitFor();
      const myUrl=page.url();await trigger.tap();await sheet.getByRole('button',{name:/영화 보기/}).tap();
      await page.locator('#recipeDetail[open] #detailActions').getByRole('button',{name:'가져가기'}).waitFor();
      await page.keyboard.press('Escape');await sheet.locator('[data-close]').tap();
      assert.equal(page.url(),myUrl);assert.equal(await page.locator('[data-space=my][aria-pressed=true]').count(),1);
      assert.equal(await page.locator('.next-room').isVisible(),true);
      // --- my own room is unchanged ---
      const mine=await (await guest.request.get(base+'/api/members/room?id='+guestId+'&space=dream')).json();
      assert.deepEqual(mine.items.map(o=>o.k),['sofa']);
      await page.goto(base+'/miniroom/home?space=dream');
      await page.locator('#nickname').filter({hasText:'손님의 방'}).waitFor();
      assert.equal(await page.locator('.badge').isVisible(),true,'my own home still has its equipped-routine button');
      assert.equal(await page.locator('#copyUid').getAttribute('aria-label'),'UID 복사');
      assert.deepEqual(writes,[]);
      await page.goto(base+'/members?visit='+hostId+'&space=my&book=1#visit');
      await page.waitForURL(u=>u.pathname==='/miniroom/home' && u.searchParams.get('space')==='my');
      await sheet.getByRole('button',{name:/영화 보기/}).tap();
      await page.locator('#recipeDetail').getByRole('button',{name:'가져가기',exact:true}).tap();
      await page.waitForFunction(()=>!document.querySelector('#recipeDetail').open);
      assert.deepEqual(writes,['/api/members/import']);
      assert.equal((await (await guest.request.get(base+'/api/members/imports')).json()).imports.length,1);
      assert.deepEqual(errors,[]);
      await host.close();await guest.close();
      console.log('PASS visit home: layout, add-friend button, read-only full view, nothing written',width,height);
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
