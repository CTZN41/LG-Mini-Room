const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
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

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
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
      const errors=[];for(const p of [page,mine]){p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(14000)}

      await mine.goto(base+'/miniroom/home?space=my');
      const homeRows=mine.locator('#rows .unit');
      await homeRows.nth(1).waitFor();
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

      const get=async(ctx,path)=>(await ctx.request.get(base+'/api/members/'+path)).json();
      const fromFriend=await get(guest,'room?space=my&id='+owner);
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
      await mine.locator('#inventoryRoutineDetail:modal').getByRole('button',{name:'루틴 삭제'}).tap();
      await mine.locator('#removeRoutine:modal [value=cancel]').tap();
      assert.equal(await mine.locator('#inventoryRoutineDetail:modal').count(),1);
      await mine.locator('#inventoryRoutineDetail').getByRole('button',{name:'루틴 삭제'}).tap();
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
      await page.goto(base+'/miniroom/home?visit='+owner+'&space=my');
      await page.locator('.switch [data-space=my]:disabled').waitFor();
      assert.equal((await guest.request.get(base+'/api/members/room?space=my&id='+owner)).status(),404);
      assert.deepEqual(errors,[]);
      await host.close();await guest.close();
      console.log('PASS friend appliance lists, placement-only labels and routine removal',width,height);
    }
  }finally{await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
