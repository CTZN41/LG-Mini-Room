// Visiting a friend opens their room in the home layout: no equipped-routine or camera buttons, the UID button
// becomes add-friend, and the zoom (full room) view is read-only but its appliances still respond.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const withServer=require('./member-server.cjs');
const headers={'X-Miniroom':'1'};
const fridge='catalog:fridge:M876GBC472',ac='catalog:ac:FQ16ET4HSN';

withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[390,844]]){
      const options={viewport:{width,height},isMobile:true,hasTouch:true};
      const host=await browser.newContext(options),guest=await browser.newContext(options);
      const post=(ctx,path,data)=>ctx.request.post(base+'/api/members/'+path,{headers,data});
      const join=async(ctx,name,nickname)=>{const r=await post(ctx,'join',{username:name+width,nickname,name,password:'012345'});assert.equal(r.status(),201);return (await r.json()).id};
      const hostId=await join(host,'vh','주인'),guestId=await join(guest,'vg','손님');
      const db=new DatabaseSync(file);
      try{for(const id of [hostId,guestId])db.prepare("INSERT INTO rewards VALUES(?,'tutorial','fixture',1000,0,?)").run(id,Date.now())}finally{db.close()}
      for(const item of ['art_03d','art_03a']){
        assert.ok((await post(host,'trade',{owner:hostId,ticket:randomUUID(),kind:'buy',item})).ok(),item);
      }
      assert.ok((await post(host,'profile-frame',{owner:hostId,level:1,avatar:width===390?'man':'cat'})).ok());
      const layout={layoutVersion:1,room:'A',theme:'lime',layouts:{A:[{id:1,k:'art_03d',x:69,y:37,f:0,e:0},{id:2,k:fridge,x:5,y:5,f:0,e:0},{id:3,k:ac,x:35,y:5,f:0,e:0},{id:4,k:'art_03a',x:70,y:8,f:0,e:0}]}};
      const state={schemaVersion:1,revision:1,collection:[fridge,ac],collectedAt:{},savedRoutines:[{templateId:'custom-tv',anchorId:'my-room',personal:true,custom:true,actions:[{actionId:'tv-on',required:true}],bindings:{'tv-on':'camera-unit:55LX1QKNA'}}],dreamLayout:{},myLayout:{}};
      state.cameraAppliances=[{category:'TV',modelCode:'55LX1QKNA',displayName:'거실 TV'}];
      const myLayout={...layout,layouts:{A:[{id:1,k:'catalog:tv:55LX1QKNA',x:12,y:12,f:0,e:0,deviceId:'camera-unit:55LX1QKNA'}]}};
      for(const [key,value] of [['lg-miniroom.dot.my',myLayout],['lg-miniroom.state',state],['dotroom',layout]])assert.ok((await post(host,'save',{owner:hostId,key,before:null,value:JSON.stringify(value)})).ok(),key);
      assert.ok((await post(host,'save',{owner:hostId,key:'lg-miniroom.state',before:JSON.stringify(state),
        value:JSON.stringify({...state,equippedRoutines:{my:{templateId:'custom-tv',anchorId:'my-room'}}})})).ok());
      assert.ok((await post(host,'status',{owner:hostId,message:'놀러 오세요'})).ok());
      assert.ok((await post(guest,'trade',{owner:guestId,ticket:randomUUID(),kind:'buy',item:'art_03a'})).ok());
      const ownLayout={layoutVersion:1,room:'A',theme:'pink',layouts:{A:[{id:1,k:'art_03a',x:20,y:20,turn:1,f:1,e:0}]}};
      assert.ok((await post(guest,'save',{owner:guestId,key:'dotroom',before:null,value:JSON.stringify(ownLayout)})).ok());

      const page=await guest.newPage();page.setDefaultTimeout(20000);
      await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
        if(typeof DotScene==='undefined')return;
        const paint=DotScene.paint;
        DotScene.paint=function(ctx,room,tone,items,selected,fx,...rest){
          if(fx)window.visitFrame={room,tone,items,fx};
          return paint.call(this,ctx,room,tone,items,selected,fx,...rest);
        };
      }));
      const errors=[],writes=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{if(r.method()==='POST'&&/\/api\/members\/(save|dream-usage|claim|import)/.test(r.url()))writes.push(new URL(r.url()).pathname)});
      const home=base+'/miniroom/home?visit='+hostId+'&space=dream';

      // --- the visit home ---
      await page.goto(home);
      await page.locator('#nickname').filter({hasText:'주인의 방'}).waitFor();
      await page.locator('#roomImage:not([hidden])').waitFor();
      assert.equal(await page.locator('#editMessage').innerText(),'놀러 오세요');
      await page.locator('.badge').getByText('장착 0개',{exact:true}).waitFor();
      assert.equal(await page.locator('#shoot').count(),0,'no camera button');
      assert.equal(await page.locator('.avatar').getAttribute('href'),null,'the avatar does not open my settings');
      assert.ok(!(await page.locator('body').innerText()).includes(hostId),'no UID on the page');
      const rows=page.locator('#rows .unit');
      await rows.first().waitFor();
      assert.equal(await rows.count(),2);assert.equal(await rows.evaluateAll(list=>list.every(row=>row.tagName==='DIV')),true,'the friend\'s appliances are only shown');
      assert.match(await page.locator('#rows').innerText(),/냉장고/);
      assert.equal(await page.locator('#all').innerText(),'전체 2 ›');
      assert.equal(await rows.locator('.unit-detail').count(),0);
      const notes=await page.locator('#notes').boundingBox(),book=await page.locator('#sheet').boundingBox();
      assert.ok(notes.y+notes.height<=book.y+book.height,'친구 홈에서도 방명록을 바로 읽을 수 있음 '+JSON.stringify({width,notes,book}));
      assert.equal(await page.locator('.switch [data-space=my]').isDisabled(),true,'a private 마이룸 is dimmed');
      assert.equal(await page.locator('#full').getAttribute('href'),'/editor?space=dream&app=thinq&homeAction=overview&visit='+hostId);
      const picture=await page.locator('#roomImage').getAttribute('src');
      assert.ok(picture.startsWith('data:image/png'));

      await page.locator('#visitRoutines').tap();
      await page.locator('#friendBook[open]').waitFor();assert.match(await page.locator('#bookTitle').innerText(),/장착 루틴/);
      const sheet=page.locator('#friendBook'),url=page.url();
      assert.equal(url,home);await sheet.getByText('아직 장착한 루틴이 없어요.').waitFor();
      await sheet.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished)));
      const bounds=await sheet.boundingBox();assert.ok(Math.abs(bounds.y+bounds.height-height)<2,'sheet at bottom: '+JSON.stringify(bounds)+' / '+height);
      await sheet.locator('[data-close]').tap();
      assert.equal(await page.locator('#roomImage').getAttribute('src'),picture);
      const awards=new DatabaseSync(file);
      try{for(const card of ['B03','B05'])awards.prepare('INSERT OR IGNORE INTO dex_award(owner,card) VALUES(?,?)').run(hostId,card)}finally{awards.close()}
      await page.locator('#visitRoutines').tap();
      await sheet.getByText('아직 장착한 루틴이 없어요.').waitFor();
      assert.equal(await page.locator('#bookCount').textContent(),'0개','discovered routines are not equipped');
      await sheet.locator('[data-close]').tap();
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
      // Use the host's visible sprites even though the visitor doesn't own the chair or fridge.
      async function tapProduct(key){
        await page.waitForFunction(()=>window.visitFrame?.items.length);
        const point=await page.evaluate(key=>{
          const {room,tone,items}=window.visitFrame,o=items.find(item=>item.k===key);
          const canvas=document.querySelector('#scene'),rect=canvas.getBoundingClientRect();
          const {x,y,s}=DotScene.place(room,tone,o);
          for(let py=Math.floor(s.h/3);py<s.h;py++)for(let px=2;px<s.w-2;px++){
            if(DotScene.hits(room,tone,items,x+px,y+py)[0]===o)
              return [rect.x+(x+px+.5)*rect.width/canvas.width,rect.y+(y+py+.5)*rect.height/canvas.height];
          }
          throw Error('제품을 누를 위치가 없어요 '+key);
        },key);
        await page.touchscreen.tap(...point);
      }
      await tapProduct(fridge);await tapProduct(fridge);
      await page.waitForFunction(()=>visitFrame.fx.reaction?.kind==='fridge'&&visitFrame.fx.reaction.directTap);
      assert.equal(await page.evaluate(()=>visitFrame.fx.reaction.human),width===390);
      await tapProduct('art_03d');await tapProduct('art_03d');
      assert.ok(await page.evaluate(()=>visitFrame.fx.walking),'이동 중 다시 탭해도 걷기가 이어짐');
      await page.waitForFunction(()=>visitFrame.fx.rest?.kind==='sit');
      assert.deepEqual(writes,[],'a friend\'s room never writes to my account');
      assert.deepEqual(await page.evaluate(()=>JSON.parse(document.getElementById('account-data').textContent).entries.dotroom&&JSON.parse(JSON.parse(document.getElementById('account-data').textContent).entries.dotroom).layouts.A.length),1);
      // Closing goes back to the friend's home, not mine.
      await page.locator('#overview').tap();
      await page.waitForURL(u=>new URL(u).pathname==='/miniroom/home'&&new URL(u).searchParams.get('visit')===hostId);
      await page.locator('#nickname').filter({hasText:'주인의 방'}).waitFor();

      assert.ok((await post(host,'profile',{owner:hostId,nickname:'주인',myPublic:true})).ok());
      await page.goto(home+'&random=1');await page.locator('.next-room').waitFor();
      await page.locator('.switch [data-space=my]').tap();
      const trigger=page.locator('#visitRoutines');await trigger.getByText('장착한 루틴 1개').waitFor();
      await page.locator('#roomImage[alt^="마이룸"]:visible').waitFor();
      const myUrl=page.url();await trigger.tap();
      await sheet.getByRole('button',{name:/TV 켜기/}).tap();
      await page.locator('#recipeDetail[open] #detailActions').getByRole('button',{name:'내 루틴에 가져오기'}).waitFor();
      await page.keyboard.press('Escape');await sheet.locator('[data-close]').tap();
      assert.equal(page.url(),myUrl);assert.equal(await page.locator('[data-space=my][aria-pressed=true]').count(),1);
      assert.equal(await page.locator('.next-room').isVisible(),true);
      // --- my own room is unchanged ---
      const mine=await (await guest.request.get(base+'/api/members/room?id='+guestId+'&space=dream')).json();
      assert.deepEqual(mine.items.map(o=>o.k),['art_03a']);
      const back=page.getByRole('link',{name:'친구 목록으로 돌아가기'});
      const friendTile=page.locator('#friends [data-uid="'+hostId+'"] button');
      await back.tap();
      await page.waitForURL(u=>u.pathname==='/members'&&u.hash==='#search');
      await friendTile.tap();
      await page.locator('#friendActions').getByRole('link',{name:'미니룸 방문'}).tap();
      await page.locator('#nickname').filter({hasText:'주인의 방'}).waitFor();
      const profile=page.locator('.profile'), avatar=profile.locator('.avatar');
      async function checkVisitorHeader(random){
        const arrow=await back.boundingBox(), portrait=await avatar.boundingBox();
        const info=await profile.locator('.who').boundingBox();
        assert.ok(arrow.width>=(width<=360?40:44) && arrow.height>=44 && arrow.x+arrow.width<=portrait.x+1);
        assert.ok(portrait.x+portrait.width<=info.x+1);
        const middle=box=>box.y+box.height/2;
        assert.ok(Math.abs(middle(arrow)-middle(portrait))<=1 && Math.abs(middle(arrow)-middle(info))<=1);
        if(random){
          const next=await profile.locator('.next-room').boundingBox();
          assert.ok(info.x+info.width<=next.x+1 && Math.abs(middle(arrow)-middle(next))<=1);
        }
      }
      await checkVisitorHeader(false);
      await back.tap();
      await friendTile.waitFor();
      for(const name of ['wave1','wave2']){
        const stranger=await browser.newContext(options);
        try{await join(stranger,name,name)}finally{await stranger.close()}
      }
      await page.locator('#randomRoom').tap();
      await page.locator('.next-room').waitFor();
      await checkVisitorHeader(true);
      const firstStop=new URL(page.url()).searchParams.get('visit');
      assert.ok(firstStop && firstStop!==hostId && firstStop!==guestId);
      await page.locator('.next-room').tap();
      await page.waitForURL(u=>u.pathname==='/miniroom/home' && u.searchParams.get('random')==='1' && u.searchParams.get('visit')!==firstStop);
      await back.tap();
      await page.waitForURL(u=>u.pathname==='/members' && u.hash==='#search');
      await friendTile.waitFor();
      await page.goto(home);
      await page.locator('.side').getByRole('link',{name:'홈',exact:true}).tap();
      await page.locator('#nickname').filter({hasText:'손님의 방'}).waitFor();
      assert.equal(await profile.locator('.visit-back,.visit-owner,.next-room').count(),0);
      assert.equal(await page.locator('.badge').isVisible(),true,'my own home still has its equipped-routine button');
      assert.equal(await page.locator('#copyUid').getAttribute('aria-label'),'UID 복사');
      assert.deepEqual(writes,[]);
      await page.goto(base+'/members?visit='+hostId+'&space=my&book=1#visit');
      await page.waitForURL(u=>u.pathname==='/miniroom/home' && u.searchParams.get('space')==='my');
      await sheet.getByRole('button',{name:/TV 켜기/}).tap();
      await page.locator('#recipeDetail').getByRole('button',{name:'내 루틴에 가져오기',exact:true}).tap();
      await page.waitForFunction(()=>!document.querySelector('#recipeDetail').open);
      assert.deepEqual(writes,['/api/members/import']);
      assert.equal((await (await guest.request.get(base+'/api/members/imports')).json()).imports.length,1);
      assert.deepEqual(errors,[]);
      await host.close();await guest.close();
      console.log('PASS visit home: layout, add-friend button, read-only full view, nothing written',width,height);
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
