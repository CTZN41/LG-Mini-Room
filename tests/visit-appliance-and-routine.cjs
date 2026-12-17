const assert=require('node:assert/strict');
const assertHomeZoom=require('./support/home-zoom.cjs');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const {chromium,webkit}=require('playwright');
const withServer=require('./member-server.cjs');
const headers={'X-Miniroom':'1'};
const tv='catalog:tv:55LX1QKNA',fridge='catalog:fridge:M876GBC472',monitor='catalog:monitor:27U411A',ac='catalog:ac:FQ16ET4HSN';
const anotherFridge='catalog:fridge:B315DS11';
const layout=(keys,fixtures=false)=>({layoutVersion:1,room:'A',theme:'pink',layouts:{A:keys.map((k,i)=>({
  k,id:i+1,x:6+i*12,y:11,f:0,e:0,...(fixtures?{deviceId:'camera-unit:'+k.split(':')[2]}:{})
}))}});
const appliance=(key,category)=>({modelCode:key.split(':')[2],category,displayName:category});
const record=(i,name)=>({templateId:'custom-tv-'+i,anchorId:'my-room',personal:true,custom:true,name,
  bindings:{'step-0':'camera-unit:55LX1QKNA'},exclusions:{},actions:[{actionId:'step-0',operation:'tv-on',label:'TV 켜기',required:true}]});
const ref=({templateId,anchorId})=>({templateId,anchorId});

withServer(async (base,file)=>{
  const browser=process.env.MINIROOM_TEST_WEBKIT==='1'?await webkit.launch():await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[390,844]]){
      const host=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
      const guest=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
      const post=async(context,path,data)=>{
        const r=await context.request.post(base+'/api/members/'+path,{headers,data});
        assert.ok(r.ok(),path+' '+r.status()+' '+await r.text());
        return r.json();
      };
      const join=(context,user)=>post(context,'join',{name:user,nickname:user,username:user+width,password:'012345'});
      const {id:owner}=await join(host,'roomowner'),{id:visitor}=await join(guest,'roomguest');
      const entries=async()=>JSON.parse((await (await host.request.get(base+'/editor?space=my')).text()).match(/id="account-data">([^<]+)/)[1]).entries;
      const save=async(key,value)=>post(host,'save',{owner,key,before:(await entries())[key]??null,value:JSON.stringify(value)});
      const stateKey='lg-miniroom.state';
      const state={schemaVersion:1,revision:1,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[],
        cameraAppliances:[appliance(tv,'TV'),appliance(monitor,'모니터')]};
      await save(stateKey,state);
      await save('lg-miniroom.dot.my',layout([tv],true));
      const saved=[record(0,'아침 TV'),record(1,'저녁 TV'),record(2,'사용자 루틴')];
      await save(stateKey,{...state,savedRoutines:saved,equippedRoutines:{my:ref(saved[0])}});
      await post(host,'profile',{owner,nickname:'주인',myPublic:true});
      for(const key of [fridge,monitor,ac,anotherFridge])await post(host,'dream-photo',{owner,key,code:key.split(':')[2],ticket:randomUUID()});
      await save('dotroom',layout([fridge,monitor,ac]));
      const page=await guest.newPage(),mine=await host.newPage();
      await page.addInitScript(()=>{
        if(new URL(location.href).searchParams.get('playEquipped')!=='1')return;
        document.addEventListener('DOMContentLoaded',()=>{
          const paint=DotScene.paint;
          DotScene.paint=function(ctx,room,tone,items,selected,fx,...rest){
            if(fx)window.previewEffects={appliances:fx.appliances,reaction:fx.reaction};
            return paint.call(this,ctx,room,tone,items,selected,fx,...rest);
          };
        });
      });
      const errors=[];for(const p of [page,mine]){p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(14000)}

      const status='안녕하세요반가워';
      const statusField=mine.locator('#profileForm [name=message]');
      await mine.goto(base+'/members?edit=status#profile');
      await statusField.waitFor();
      const message=status+'요'.repeat(22);
      await statusField.fill(message+'요');
      assert.equal(await statusField.inputValue(),message);
      await mine.locator('#profileForm button[type=submit], #profileForm button:not([type])').tap();
      await mine.getByText('설정을 저장했어요.',{exact:true}).waitFor();
      await mine.reload();
      await statusField.waitFor();
      assert.equal(await statusField.inputValue(),message);
      const invalid=await host.request.post(base+'/api/members/status',{headers,data:{owner,message:message+'요'}});
      assert.equal(invalid.status(),400);
      const emoji='👨‍👩‍👧‍👦'+message.slice(1);
      assert.equal((await post(host,'status',{owner,message:emoji})).message,emoji);
      const legacyDb=new DatabaseSync(file);
      try{legacyDb.prepare('UPDATE members SET status_message=? WHERE id=?').run(status+'요',owner)}finally{legacyDb.close()}

      await mine.goto(base+'/miniroom/home?space=my');
      const homeRows=mine.locator('#rows .unit');
      await homeRows.nth(1).waitFor();
      assert.equal(await mine.locator('#editMessage').textContent(),status);
      assert.deepEqual((await homeRows.locator('small').allTextContents()).sort(),['미배치','배치']);
      assert.equal(await homeRows.locator('.unit-detail').count(),0);
      assert.doesNotMatch(await mine.locator('#rows').innerText(),/A룸|확인할 수 없음/);

      await mine.goto(base+'/inventory?space=dream&app=thinq&product='+encodeURIComponent(fridge));
      const bag=mine.locator('#bagItems .bag-placement-row');
      await bag.nth(1).waitFor();
      assert.deepEqual((await bag.locator('.bag-model').allTextContents()).sort(),['B315DS11','M876GBC472']);
      const boxes=await bag.evaluateAll(rows=>rows.map(row=>Array.from(row.querySelectorAll('.bag-quantity,.bag-placement-action'),el=>{
        const rect=el.getBoundingClientRect();return [rect.x,rect.width,rect.y+rect.height/2-row.getBoundingClientRect().y].map(Math.round);
      })));
      assert.deepEqual(boxes[0],boxes[1],'the model, stock and action use the same rows and columns');
      const placedFridge=mine.locator('#bagItems [data-item="'+fridge+'"] .bag-unit');
      const storedFridge=mine.locator('#bagItems [data-item="'+anotherFridge+'"] .bag-unit');
      assert.equal(await placedFridge.locator('.bag-placement-action').textContent(),'배치됨');
      assert.equal(await storedFridge.locator('.bag-placement-action').textContent(),'배치');
      assert.equal(await placedFridge.isEnabled(),false);
      assert.equal(await storedFridge.isEnabled(),true);
      assert.deepEqual(await bag.locator('.bag-quantity').allTextContents(),['×1','×1']);

      const visit=base+'/miniroom/home?visit='+owner+'&space=dream';
      await page.goto(visit);
      const all=page.locator('#all'),list=page.locator('#visitAppliances');
      await all.getByText('전체 3', {exact:false}).waitFor();
      assert.equal(await page.locator('#rows .unit').count(),2);
      assert.equal(await page.locator('#editMessage').textContent(),status);
      const roomData=await (await guest.request.get(base+'/api/members/room?id='+owner+'&space=dream')).json();
      assert.equal(roomData.owner.statusMessage,status);
      assert.ok(!Object.hasOwn(roomData.owner,'statusMessageDraft'));
      assert.equal(await page.locator('#editMessage').evaluate(b=>getComputedStyle(b).whiteSpace),'nowrap');
      await all.tap();
      await list.waitFor();
      assert.equal(page.url(),visit);
      assert.equal(await list.locator('.unit').count(),3);
      assert.match(await list.innerText(),/M876GBC472/);
      assert.match(await list.innerText(),/27U411A/);
      assert.match(await list.innerText(),/FQ16ET4HSN/);
      assert.doesNotMatch(await list.innerText(),/[ABC]룸|배치됨/);
      const box=await list.boundingBox();assert.ok(box.width<=width&&box.height<=height);
      await list.getByRole('button',{name:'가전 목록 닫기'}).tap();
      await page.locator('.switch [data-space=my]').tap();
      await all.getByText('전체 1', {exact:false}).waitFor();
      await all.tap();
      await list.locator('.unit').waitFor();
      assert.match(await list.innerText(),/55LX1QKNA/);
      assert.doesNotMatch(await list.innerText(),/27U411A|[ABC]룸/);
      await list.getByRole('button',{name:'가전 목록 닫기'}).tap();
      await page.locator('.switch [data-space=dream]').tap();
      await all.getByText('전체 3', {exact:false}).waitFor();
      await page.locator('#full').tap();
      await page.waitForURL('**homeAction=overview**');
      assert.doesNotMatch(await page.locator('#overviewLocation').innerText(),/[ABC] 롱/);
      await page.locator('#view:not([aria-busy])').waitFor();
      await page.locator('#overview').focus();
      const fullRoom=await page.evaluate(()=>{
        const close=document.querySelector('#overview'),view=document.querySelector('#view').getBoundingClientRect();
        const header=document.querySelector('#overviewSpace').getBoundingClientRect();
        const box=close.getBoundingClientRect(),style=getComputedStyle(close),body=getComputedStyle(document.body);
        return {close:{top:box.top,bottom:box.bottom,w:box.width,h:box.height},outline:style.outlineStyle,border:style.borderTopWidth,
          headerTop:header.top,viewTop:view.top,gap:innerHeight-view.bottom,corners:[body.borderTopLeftRadius,body.borderTopRightRadius],
          color:document.querySelector('meta[name="theme-color"]').content};
      });
      assert.ok(fullRoom.close.top>=20&&fullRoom.close.bottom<fullRoom.viewTop&&fullRoom.headerTop>=20);
      assert.ok(fullRoom.close.w>=44&&fullRoom.close.h>=44);
      assert.deepEqual([fullRoom.outline,fullRoom.border,fullRoom.corners,fullRoom.color],['none','0px',['0px','0px'],'#7bbcf2']);
      assert.ok(fullRoom.gap<=12,'friend view uses the height of the phone');
      assert.equal(await page.locator('#view').evaluate(el=>getComputedStyle(el,'::after').content),'none');
      await page.locator('#in').tap();assert.ok(Number(await page.locator('#view').getAttribute('data-zoom'))>1);
      await page.locator('#out').tap();assert.equal(Number(await page.locator('#view').getAttribute('data-zoom')),1);
      await page.locator('#overview').tap();
      await page.waitForURL(u=>u.pathname==='/miniroom/home'&&u.searchParams.get('visit')===owner);
      await all.getByText('전체 3', {exact:false}).waitFor();


      const get=async(ctx,path)=>(await ctx.request.get(base+'/api/members/'+path)).json();
      const db=new DatabaseSync(file);
      try{db.prepare('INSERT OR IGNORE INTO dex_award(owner,card) VALUES(?,?)').run(owner,'B16')}finally{db.close()}
      await post(host,'dream-photo',{owner,key:tv,code:tv.split(':')[2],ticket:randomUUID()});
      await save('dotroom',layout([fridge,monitor,ac,tv]));
      const hostState=JSON.parse((await entries())[stateKey]);
      await save(stateKey,{...hostState,equippedRoutines:{...hostState.equippedRoutines,dream:{templateId:'dex-B16',anchorId:'dream-room'}}});
      await post(host,'appearance',{owner,key:'tone',value:'green'});
      await page.reload();
      const badge=page.locator('.profile .badge'),switcher=page.locator('.room .switch');
      await badge.filter({hasText:'장착 1개'}).waitFor();
      await switcher.locator('[data-space=dream][aria-pressed=true]').waitFor();
      assert.equal(await page.locator('.profile .avatar').getAttribute('data-avatar-tone'),'green');
      assert.equal(await page.locator('.profile .portrait-face').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(179, 229, 205)');
      const switchHit=await switcher.evaluate(el=>{
        const r=el.getBoundingClientRect();
        const stack=document.elementsFromPoint(r.left+r.width*.25,r.top+r.height/2);
        return {hit:el.contains(stack[0]),bounds:[r.x,r.y,r.width,r.height],inline:el.getAttribute("style"),position:getComputedStyle(el).position,room:el.parentElement.getBoundingClientRect().toJSON(),stack:stack.slice(0,6).map(n=>n.id||n.className)};
      });
      assert.ok(switchHit.hit,JSON.stringify(switchHit));
      await badge.tap();
      await page.locator('#friendBook[open] h2').getByText('주인의 장착 루틴').waitFor();
      await page.locator('#recipeGrid .orb').getByText('홈시네마 냉방').waitFor();
      await page.locator('#friendBook[open] [data-close]').tap();
      const preview=page.locator('#homeRoutinePlay'),walletBefore=(await get(guest,'wallet')).xp;
      const equippedList=page.locator('#friendBook[open]');
      const friendDetail=page.locator('#recipeDetail[open]');
      const openRoutine=async name=>{
        await page.locator('#visitRoutines').tap();
        await equippedList.getByText(name,{exact:true}).tap();
        await friendDetail.waitFor();
        assert.deepEqual(await friendDetail.locator('#detailActions button').allTextContents(),['미리보기','내 루틴에 가져오기']);
      };
      const calls=[];
      page.context().on('request',req=>{if(req.method()==='POST')calls.push(new URL(req.url()).pathname)});
      await openRoutine('홈시네마 냉방');
      await friendDetail.getByRole('button',{name:'미리보기',exact:true}).tap();
      await assertHomeZoom(page);
      const previewFrame=()=>page.frames().find(f=>f.url().includes('playEquipped=1'));
      await previewFrame().waitForFunction(()=>previewEffects?.reaction?.directTap);
      await preview.tap();
      await page.locator('.home-routine-scene').waitFor({state:'detached'});
      assert.equal((await get(guest,'wallet')).xp,walletBefore,'visitor preview does not grant experience');
      assert.ok(!calls.some(path=>/save|routine-experience/.test(path)),'visitor preview never edits either account');
      await switcher.locator('[data-space=my]').tap();
      await page.waitForFunction(()=>document.body.dataset.space==='my'&&!document.querySelector('.badge').hidden);
      assert.ok(await preview.isHidden(),'public My Room lists routines without a live preview');

      await post(host,'friend',{owner,friend:visitor,action:'request'});
      await page.reload();
      await badge.waitFor();
      await page.getByRole('button',{name:'친구 신청 수락',exact:true}).tap();
      await badge.waitFor({state:'hidden'});
      const roomRoutines=page.locator('#visitRoutines');
      await roomRoutines.getByText('장착한 루틴 1개',{exact:true}).waitFor();
      await openRoutine('TV 켜기');
      assert.equal(await equippedList.locator('.orb').count(),1,'saved but unequipped My Room routines stay out of the list');
      await friendDetail.getByRole('button',{name:'미리보기',exact:true}).tap();
      await page.locator('.home-routine-scene').waitFor();
      await page.locator('#homePlayingDevices').getByText('TV · 켜기',{exact:true}).waitFor();
      assert.deepEqual(await previewFrame().evaluate(()=>previewEffects.appliances),{'1':'tv-on'});
      assert.equal((await get(guest,'wallet')).xp,walletBefore);
      assert.ok(!calls.some(path=>/save|routine-experience|control|command/.test(path)));
      await switcher.locator('[data-space=dream]').tap();
      await page.locator('.home-routine-scene').waitFor({state:'detached'});
      await roomRoutines.getByText('장착한 루틴 1개',{exact:true}).waitFor();
      assert.ok(await badge.isHidden(),'friend Dream Room hides the equipment badge');
      const featured=(await get(guest,'room?space=dream&id='+owner)).equippedRoutines[0];
      await openRoutine(featured.name);
      await friendDetail.getByRole('button',{name:'내 루틴에 가져오기',exact:true}).tap();
      await friendDetail.waitFor({state:'hidden'});
      const [dreamCopy]= (await get(guest,'imports')).imports;
      assert.equal(dreamCopy.name,featured.name);
      assert.equal(dreamCopy.dexId,featured.dexId);
      const blocked=await guest.request.post(base+'/api/members/import',{headers,data:{owner:visitor,source:owner,space:'my',share:featured.share}});
      assert.equal(blocked.status(),404,'a Dream Room share cannot import through My Room');
      const duplicate=await post(guest,'import',{owner:visitor,source:owner,space:'dream',share:featured.share});
      assert.equal(duplicate.id,dreamCopy.id);
      await page.locator('#couponDialog[open] [data-close]').tap();
      await post(guest,'routine-delete',{owner:visitor,importId:dreamCopy.id});
      assert.deepEqual((await get(guest,'imports')).imports,[]);
      await mine.goto(base+'/miniroom/home?space=my');
      await mine.locator('.profile .badge').getByText('장착 중').waitFor();

      const fromFriend=await get(guest,'room?space=my&id='+owner);
      assert.equal(fromFriend.equippedRoutines.length,1);
      assert.deepEqual(fromFriend.equippedRoutines[0].previewActions.map(a=>[a.itemId,a.key,a.operation]),[[1,tv,'tv-on']]);
      assert.doesNotMatch(JSON.stringify(fromFriend.equippedRoutines),/camera-unit:/);
      const unequipped=fromFriend.recipes.find(r=>r.share!==fromFriend.equippedRoutines[0].share);
      const blockedImport=await guest.request.post(base+'/api/members/import',{headers,data:{owner:visitor,source:owner,space:'my',share:unequipped.share}});
      assert.equal(blockedImport.status(),404);
      assert.ok(fromFriend.recipes.length);
      assert.ok(fromFriend.recipes.every(r=>r.name==='TV 켜기'));
      const copy=await post(guest,'import',{owner:visitor,source:owner,space:'my',share:fromFriend.recipes[0].share});
      const denied=await host.request.post(base+'/api/members/routine-delete',{headers,data:{owner,importId:copy.id}});
      assert.equal(denied.status(),404);
      await page.goto(base+'/inventory?space=dream&app=thinq');
      await page.locator('#bagFilters [data-bag=routine]').tap();
      const detail=page.locator('#inventoryRoutineDetail:modal');
      const imported=page.locator('#savedRoutineList [data-import-id="'+copy.id+'"]');
      await imported.getByRole('button',{name:'상세',exact:true}).tap();
      await detail.getByRole('heading',{name:'TV 켜기'}).waitFor();
      await detail.getByRole('button',{name:'루틴 삭제'}).tap();
      await page.locator('#removeRoutine:modal [value=remove]').tap();
      await imported.waitFor({state:'detached'});
      assert.deepEqual((await get(guest,'imports')).imports,[]);
      const balance=(await get(guest,'wallet')).points;
      const restored=await post(guest,'import',{owner:visitor,source:owner,space:'my',share:fromFriend.recipes[0].share});
      assert.equal(restored.id,copy.id);
      assert.equal((await get(guest,'wallet')).points,balance);

      await mine.goto(base+'/editor?space=my&app=thinq');
      await mine.locator('#roomListAll').tap();
      const row=(i)=>mine.locator('.shelf-row[data-routine-id="custom-tv-'+i+'"]');
      const look=async button=>button.evaluate(e=>{const s=getComputedStyle(e);return [s.backgroundColor,s.borderRadius,s.boxShadow,e.offsetWidth,e.offsetHeight]});
      const add=mine.getByRole('button',{name:'＋ 추가',exact:true});
      const equipped=row(0).getByRole('button',{name:'장착 해제',exact:true}),ready=row(1).getByRole('button',{name:'장착',exact:true});
      await equipped.waitFor();
      const style=await look(equipped);
      assert.deepEqual(style,await look(ready));
      assert.equal(style[0],(await look(add))[0]);
      assert.doesNotMatch(await mine.locator('#lifeActions').innerText(),/사용자 루틴/);

      await row(0).getByRole('button',{name:'상세'}).tap();
      await mine.locator('#inventoryRoutineDetail:modal').getByRole('button',{name:'삭제',exact:true}).tap();
      await mine.locator('#removeRoutine:modal [value=cancel]').tap();
      assert.equal(await mine.locator('#inventoryRoutineDetail:modal').count(),1);
      await mine.locator('#inventoryRoutineDetail').getByRole('button',{name:'삭제',exact:true}).tap();
      await mine.locator('#removeRoutine:modal [value=remove]').tap();
      await row(0).waitFor({state:'detached'});
      const updated=JSON.parse((await entries())[stateKey]);
      assert.ok(!updated.equippedRoutines?.my);
      assert.deepEqual(updated.savedRoutines.map(r=>r.templateId),saved.slice(1).map(r=>r.templateId));
      await mine.reload();
      await mine.locator('#roomListAll').tap();
      await row(1).waitFor();
      assert.equal(await row(0).count(),0);

      await post(host,'profile',{owner,nickname:'주인',myPublic:false});
      assert.equal((await guest.request.post(base+'/api/members/import',{headers,data:{owner:visitor,source:owner,space:'my',share:fromFriend.equippedRoutines[0].share}})).status(),404);
      await page.goto(base+'/miniroom/home?visit='+owner+'&space=my');
      await page.locator('.switch [data-space=my]:disabled').waitFor();
      assert.equal((await guest.request.get(base+'/api/members/room?space=my&id='+owner)).status(),404);
      assert.deepEqual(errors,[]);
      await host.close();await guest.close();
      console.log('PASS friend appliance lists, placement-only labels and routine removal',width,height);
    }
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
