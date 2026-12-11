const assert=require('node:assert/strict');
const assertHomeZoom=require('./support/home-zoom.cjs');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const placeDevices=require('./support/placed-routine-devices.cjs');

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'miniroom-equipment-clock-'));
const clock=path.join(dir,'now'),loader=path.join(dir,'clock.cjs');
const hour=3600000,start=Date.parse('2026-12-09T12:00:00+09:00');
const setTime=ms=>fs.writeFileSync(clock,String(ms));
setTime(start);
fs.writeFileSync(loader,'Date.now=()=>Number(require("node:fs").readFileSync('+JSON.stringify(clock)+',"utf8"));');

withServer(async (base,file)=>{
  const {setupRewards,setDreamEquipmentWeight}=await import('../rewards.mjs');
  const migrated=new DatabaseSync(':memory:');
  try{
    migrated.exec(`CREATE TABLE members(id TEXT PRIMARY KEY);
      INSERT INTO members VALUES('legacy');
      CREATE TABLE dream_usage(owner TEXT PRIMARY KEY,session TEXT,last_ms INTEGER,weight INTEGER NOT NULL,weighted_ms INTEGER NOT NULL);`);
    const minute=60000;
    migrated.prepare('INSERT INTO dream_usage VALUES(?,?,?,?,?)').run('legacy','@equipped',start,2,64*minute);
    setupRewards(migrated);
    assert.equal(migrated.prepare('SELECT elapsed_ms FROM dream_usage').get().elapsed_ms,0,'weighted history is never shown as real minutes');
    migrated.prepare('INSERT INTO rewards VALUES(?,?,?,?,?,?)').run('legacy','dream-time','1',0,1,start);
    migrated.prepare('UPDATE dream_usage SET elapsed_ms=? WHERE owner=?').run(32*minute,'legacy');
    const paid=()=>migrated.prepare("SELECT SUM(half_xp) n FROM rewards WHERE owner='legacy' AND kind='dream-time'").get().n;
    setDreamEquipmentWeight(migrated,'legacy',null,start+27*minute);
    assert.equal(paid(),1);
    setDreamEquipmentWeight(migrated,'legacy',null,start+28*minute);
    assert.equal(paid(),2,'the first full hour credits only the remaining half EXP after migration');
    setDreamEquipmentWeight(migrated,'legacy',null,start+28*minute);
    assert.equal(paid(),2);
  }finally{migrated.close()}
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[320,568],[360,780],[390,844]]){
      const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
      page.setDefaultTimeout(12000);
      let now=start+(width===390?24*hour:0);
      setTime(now);
      await page.clock.install({time:new Date(now)});
      await join(page,base,'equip-'+width);
      const {user}=await (await page.request.get(base+'/api/members/me')).json();
      const post=(path,body)=>page.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data:{owner:user.id,...body}});
      const key='lg-miniroom.state';
      async function entries(){
        const html=await (await page.request.get(base+'/editor?space=my')).text();
        return JSON.parse(html.match(/id="account-data">([^<]+)</)[1]).entries;
      }
      async function save(key,value){
        const before=(await entries())[key]??null;
        const res=await post('save',{key,before,value:JSON.stringify(value)});
        assert.ok(res.ok(),await res.text());
      }
      await page.goto(base+'/editor?space=dream&app=thinq');
      const equippedOpen=page.getByRole('button',{name:'장착 루틴',exact:true});
      const equippedDialog=page.locator('#dreamDex:modal');
      const equippedClose=page.locator('#dreamDex .close');
      await equippedOpen.tap();
      await equippedDialog.getByText('아직 장착한 루틴이 없어요.').waitFor();
      assert.equal(await page.evaluate(()=>document.activeElement.id),'dreamDexTitle');
      assert.equal(await equippedClose.evaluate(b=>getComputedStyle(b).textDecorationLine),'none');
      await equippedClose.tap();
      await equippedOpen.press('Enter');
      await equippedDialog.waitFor();
      assert.equal(await page.evaluate(()=>document.activeElement.id),'dreamDexTitle');
      const closeAppearance=()=>equippedClose.evaluate(b=>{
        const style=getComputedStyle(b);
        return [style.color,style.textShadow,style.textDecorationLine,style.outlineStyle];
      });
      const idleAppearance=await closeAppearance();
      await page.keyboard.press('Tab');
      assert.ok(await equippedClose.evaluate(b=>b===document.activeElement&&b.matches(':focus-visible')));
      assert.deepEqual(await closeAppearance(),[idleAppearance[0],'none','none','none']);
      await page.keyboard.press('Enter');
      await equippedDialog.waitFor({state:'hidden'});
      const my=await placeDevices(base,page.context(),user.id,[['tv','TV','55LX1QKNA']]);
      const names=['아침 TV','저녁 TV'];
      my.savedRoutines=names.map((name,i)=>({templateId:'custom-tv-'+i,anchorId:'my-room',personal:true,custom:true,name,
        condition:{time:i?'20:00':'08:00',days:'daily'},bindings:{'step-0':'camera-unit:55LX1QKNA'},exclusions:{},
        actions:[{actionId:'step-0',operation:'tv-on',label:'TV 켜기',required:true}]}));
      // Existing accounts may have a single equipped object on disk.
      my.equippedRoutines={my:{templateId:'custom-tv-0',anchorId:'my-room'}};
      await save(key,my);
      const products=['catalog:ac:FQ16ET4HSN','catalog:hub:HMAK4W','catalog:purifier:AS206NGHA'];
      for(const k of products){
        const res=await post('dream-photo',{ticket:randomUUID(),code:k.split(':')[2],key:k});
        assert.ok(res.ok(),await res.text());
      }
      await save('dotroom',{room:'A',theme:'pink',layouts:{A:products.map((k,i)=>({k,id:i+1,x:10+i*9,y:10,f:0,e:0}))}});
      const db=new DatabaseSync(file);
      db.exec('PRAGMA busy_timeout=2000');
      try{
        db.prepare('INSERT OR IGNORE INTO dex_award(owner,card) VALUES(?,?)').run(user.id,'B01-01');
        const other=db.prepare("SELECT id FROM members WHERE id<>? LIMIT 1").get(user.id)?.id||user.id;
        db.prepare('INSERT INTO imports(owner,source,share,recipe) VALUES(?,?,?,?)')
          .run(user.id,other,'inventory-copy',JSON.stringify({dexId:'B01',name:'거실 공기 맞추기'}));
      }finally{db.close()}

      async function verifyInventory(placed){
        await page.goto(base+'/inventory?space=dream&app=thinq');
        await page.locator('#bagFilters [data-bag=routine]').tap();
        const rows=page.locator('#savedRoutineList .inventory-routine-row');
        await rows.last().getByRole('button',{name:'상세',exact:true}).waitFor();
        assert.equal(await rows.count(),3);
        const columns=await rows.evaluateAll(list=>list.map(row=>[...row.querySelectorAll('button')].map(b=>Math.round(b.getBoundingClientRect().x))));
        assert.ok(columns.every(pair=>String(pair)===String(columns[0])),'my room and detail line up');
        const copy=rows.filter({hasText:'거실 공기 맞추기'});
        assert.ok(await copy.getByRole('button',{name:'마이룸',exact:true}).isDisabled());
        const saved=rows.filter({hasText:names[0]});
        assert.equal(await saved.getByRole('button',{name:'마이룸',exact:true}).isEnabled(),placed);
        for(const [row,title,clue] of [[copy,'거실 공기 맞추기','공기청정기'],[saved,names[0],'08:00']]){
          await row.getByRole('button',{name:'상세',exact:true}).tap();
          const detail=page.locator('#inventoryRoutineDetail:modal');
          await detail.getByRole('heading',{name:title,exact:true}).waitFor();
          assert.ok((await detail.innerText()).includes(clue));
          await detail.getByRole('button',{name:'상세 닫기'}).tap();
        }
      }
      await verifyInventory(true);
      const myKey='lg-miniroom.dot.my';
      const placedLayout=JSON.parse((await entries())[myKey]);
      await save(myKey,{...placedLayout,layouts:{...placedLayout.layouts,A:[]}});
      await verifyInventory(false);
      await save(myKey,placedLayout);

      const shelf=async()=>{
        await page.goto(base+'/editor?space=my&app=thinq');
        await page.locator('#roomListAll').tap();
        await page.locator('.shelf-row').first().waitFor();
      };
      const row=i=>page.locator('.shelf-row[data-routine-id="custom-tv-'+i+'"]');
      const role=(where,name)=>where.getByRole('button',{name,exact:true});
      const sync=()=>page.evaluate(()=>roomStorage.whenSynced());
      await shelf();
      await role(row(0),'장착 해제').waitFor();
      const shelfCopy=page.locator('.shelf-row[data-import-id]');
      assert.ok(await role(shelfCopy,'설정 후 장착').isDisabled());
      const color=button=>button.evaluate(b=>getComputedStyle(b).backgroundColor);
      const primary=await color(role(page.locator('#routineTools'),'＋ 추가'));
      assert.equal(await color(role(row(1),'장착')),primary);
      assert.equal(await color(role(row(0),'장착 해제')),primary);
      const layout=await page.locator('#roomBelow').evaluate(list=>{
        const rows=[...list.querySelectorAll('.shelf-row')],bottom=list.getBoundingClientRect().bottom;
        return {visible:rows.every(row=>row.getBoundingClientRect().bottom<=bottom),
          gap:bottom-rows.at(-1).getBoundingClientRect().bottom};
      });
      assert.ok(layout.visible&&layout.gap<=16,'three rows fit without an empty tail under the shelf: '+JSON.stringify(layout));
      const form=page.locator('#dexPersonal:modal');
      for(const [entry,clue] of [[shelfCopy,'공기청정기'],[row(1),'20:00']]){
        await role(entry,'상세').tap();
        const detail=page.locator('#inventoryRoutineDetail:modal');
        await detail.waitFor();assert.ok((await detail.innerText()).includes(clue));
        if(clue==='20:00'){
          await role(detail,'내 설정').tap();
          await form.waitFor();
          await role(form,'설정 닫기').tap();
        }else await role(detail,'상세 닫기').tap();
      }
      await role(row(1),'장착').tap();
      await role(row(1),'장착 해제').waitFor();
      assert.ok(await form.isHidden());await sync();await shelf();
      for(const i of [0,1])await role(row(i),'장착 해제').waitFor();
      await page.goto(base+'/miniroom/home?space=my');
      await role(page,'장착 중 · '+names.join(', ')).waitFor();
      assert.ok(await page.locator('#homeRoutinePlay').isHidden());
      async function dex(id){
        await page.goto(base+'/editor?space=dream&app=thinq&dex='+id);
        return page.locator('#dreamDex:modal [data-equip="'+id+'"]');
      }
      const wallet=async()=> (await (await page.request.get(base+'/api/members/wallet')).json());
      const myRun=await post('routine-experience',{space:'my',action:'run',templateId:'custom-tv-0',product:'catalog:tv:55LX1QKNA'});
      assert.equal((await myRun.json()).xp,0,'마이룸 루틴 실행에도 경험치를 주지 않아요.');
      assert.equal((await wallet()).dreamHourlyXp,0,'마이룸 루틴 장착에도 경험치를 주지 않아요.');
      const first=await dex('B01');await first.tap();await sync();
      assert.equal(await first.getAttribute('aria-pressed'),'true');
      const oneRoutine=await wallet(),equippedAt=now;
      assert.equal(oneRoutine.dreamHourlyXp,1);
      for(const [minute,delta] of [[0,0],[29,0],[30,0],[59,0],[60,1]]){
        now=equippedAt+minute*60000;setTime(now);
        const current=await wallet();
        assert.equal(current.xp-oneRoutine.xp,delta,'one equipped routine after '+minute+' minutes');
        assert.equal(current.dreamMinutes,minute,'actual minutes are independent of EXP weighting');
      }
      assert.equal((await wallet()).xp-oneRoutine.xp,1,'refresh does not pay the first hour again');
      const second=await dex('B05');await second.tap();await sync();
      assert.equal(await second.getAttribute('aria-pressed'),'true');
      assert.equal((await wallet()).dreamHourlyXp,1.5);
      async function verifyOneHour(rate){
        const before=await wallet();
        assert.equal(before.dreamHourlyXp,rate);
        const room=await page.request.get(base+'/api/members/dream-discoveries');
        assert.ok(room.ok());
        now+=hour;setTime(now);
        const refresh=page.waitForResponse(response=>response.url().endsWith('/api/members/wallet'));
        await page.clock.fastForward(60000);
        const tick=await (await refresh).json(),after=await wallet();
        assert.equal(tick.xp-before.xp,rate,'the open Dream Room refreshes EXP after server time advances');
        assert.equal(after.xp,before.xp+rate,'reading wallet repeatedly never pays twice');
        assert.equal(after.dreamMinutes,before.dreamMinutes+60,'extra routines do not accelerate the clock');
        await page.waitForFunction(expected=>document.querySelector('#roomXp')?.value===expected,after.xp%10);
      }
      await verifyOneHour(1.5);
      const third=await dex('B04');await third.tap();await sync();
      await verifyOneHour(2);
      await third.tap();await sync();
      const {dreamEquipWeight,catalog}=await import('../public/dream-dex.mjs');
      const ref=card=>({anchorId:'dream-room',templateId:'dex-'+card.id});
      assert.equal(dreamEquipWeight({equippedRoutines:{dream:catalog.slice(0,3).map(ref)}}),4);
      assert.equal(dreamEquipWeight({equippedRoutines:{dream:[ref(catalog[0]),ref(catalog[0].variants[0])]}}),2);
      assert.equal(dreamEquipWeight({equippedRoutines:{dream:catalog.map(ref)}}),catalog.length+1);
      const timingDb=new DatabaseSync(file);
      timingDb.exec('PRAGMA busy_timeout=2000');
      try{
        const {setDreamEquipmentWeight,dreamUsage}=await import('../rewards.mjs');
        // Settle the old half-EXP rate at the changeover, then advance the one- and two-routine rates.
        const usage=()=>timingDb.prepare('SELECT last_ms,weight,weighted_ms,elapsed_ms FROM dream_usage WHERE owner=?').get(user.id);
        const xp=()=>timingDb.prepare("SELECT COALESCE(SUM(half_xp),0) n FROM rewards WHERE owner=? AND kind='dream-time'").get(user.id).n;
        const {last_ms:t,weighted_ms:baseline,elapsed_ms:baseElapsed}=usage(),initialXp=xp(),minute=60000;
        setDreamEquipmentWeight(timingDb,user.id,1,t);
        setDreamEquipmentWeight(timingDb,user.id,2,t+30*minute);
        assert.equal(usage().weighted_ms,baseline+30*minute);
        assert.equal(usage().elapsed_ms,baseElapsed+30*minute);
        assert.equal(xp(),initialXp);
        const beforePulse=usage();
        assert.equal(dreamUsage(timingDb,user.id,{session:'foreground-test-session',weight:8}).active,true);
        assert.deepEqual(usage(),beforePulse);
        setDreamEquipmentWeight(timingDb,user.id,3,t+90*minute);
        assert.equal(usage().weighted_ms,baseline+150*minute);
        setDreamEquipmentWeight(timingDb,user.id,0,t+150*minute);
        const settled=usage().weighted_ms;
        assert.equal(settled,baseline+330*minute);
        assert.equal(usage().elapsed_ms,baseElapsed+150*minute);
        assert.equal(xp()-initialXp,4,'only the first two full hours settle at their actual weights');
        const settledXp=xp();
        setDreamEquipmentWeight(timingDb,user.id,null,t+210*minute);
        assert.equal(usage().weighted_ms,settled);
        assert.equal(usage().elapsed_ms,baseElapsed+150*minute);
        assert.equal(xp(),settledXp);
        setDreamEquipmentWeight(timingDb,user.id,2,t+210*minute);
        setDreamEquipmentWeight(timingDb,user.id,null,t+240*minute);
        assert.equal(usage().elapsed_ms,baseElapsed+180*minute);
        assert.equal(xp()-settledXp,2,'resume completes the previous partial hour without counting the pause');
        now=t+240*minute;setTime(now);
      }finally{timingDb.close()}
      await dex('B01');
      const variant=page.locator('#dreamDex [data-card="B01-01"]');
      const headings=page.locator('#dreamDex section h3');
      await headings.first().getByText(/발견 · 미확인/).waitFor();
      await variant.locator('.dex-unread').waitFor();
      await variant.locator('summary').tap();
      await variant.locator('.dex-unread').waitFor({state:'detached'});
      const dexStatus=await (await page.request.get(base+'/api/members/dream-discoveries')).json();
      assert.ok(dexStatus.dex.read.includes('B01-01'));
      await variant.locator('[data-equip]').tap();await sync();
      assert.equal(await page.locator('#dreamDex [data-equip="B01"]').getAttribute('aria-pressed'),'false');
      const conflicting=JSON.parse((await entries())[key]);
      const wrong=structuredClone(conflicting);
      wrong.equippedRoutines.dream.push({templateId:'dex-B01',anchorId:'dream-room'});
      const denied=await post('save',{key,before:JSON.stringify(conflicting),value:JSON.stringify(wrong)});
      assert.equal(denied.status(),409);
      await page.goto(base+'/miniroom/home?space=dream');
      const play=page.locator('#homeRoutinePlay');
      await play.tap();
      await role(page.locator('#previewRoutines:modal'),'상쾌한 기상').tap();
      await assertHomeZoom(page);await play.tap();
      await page.locator('.room:not(.playing)').waitFor();assert.ok(await page.locator('.home-zoom-reset').isHidden());
      await dex('B01');await page.locator('#dreamDex [data-equip="B01"]').tap();await sync();
      const closeDex=()=>page.locator('#dreamDex .close').tap();
      await closeDex();
      await page.locator('#dreamEquippedOpen').tap();
      const list=page.locator('#dreamDex .equipped-dream-row');
      assert.equal(await list.count(),2);
      const sizes=await list.first().locator('button').evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().width));
      assert.ok(Math.abs(sizes[0]-sizes[1])<1,'equipped actions have matching widths');
      await role(list.first(),'실행').tap();
      await page.locator('#living[data-panel="dreamPreview"]').waitFor();
      await role(page,'미리보기 종료').tap();
      await page.locator('#dreamEquippedOpen').waitFor();
      const b=await dex('B01');assert.equal(await b.getAttribute('aria-pressed'),'true');
      await b.tap();await sync();assert.equal(await b.getAttribute('aria-pressed'),'false');
      assert.equal(await (await dex('B05')).getAttribute('aria-pressed'),'true');
      await shelf();await role(row(0),'장착 해제').tap();await sync();await shelf();
      await role(row(0),'장착').waitFor();await role(row(1),'장착 해제').waitFor();
      const stored=JSON.parse((await entries())[key]);
      assert.equal(stored.savedRoutines.length,2);assert.equal(stored.equippedRoutines.my.templateId,'custom-tv-1');
      assert.equal(stored.equippedRoutines.dream.templateId,'dex-B05');
      await page.goto(base+'/members#balance');
      await page.getByRole('heading',{name:'내 레벨',exact:true}).waitFor();
      assert.ok(await page.locator('#dreamHourlyXp').getByText('시간당 1 EXP',{exact:true}).isVisible());
      assert.match(await page.locator('#dreamMinutes').innerText(),/^누적 장착 시간 \d+시간 \d+분$/);
      assert.equal(await page.locator('.way').getByText('마이룸',{exact:true}).count(),0);
      const minutesAtEntry=(await wallet()).dreamMinutes;
      now+=60000;setTime(now);
      await page.clock.fastForward(60000);
      const nextMinutes=minutesAtEntry+1;
      await page.locator('#dreamMinutes').getByText('누적 장착 시간 '+Math.floor(nextMinutes/60)+'시간 '+nextMinutes%60+'분',{exact:true}).waitFor();
      await page.close();
      console.log('PASS',width,height,'인벤토리 상세와 배치 확인, 장착 1개 30분 0 EXP·60분 1 EXP / 2개 1.5 EXP / 3개 2 EXP, 도감 읽기 순서, 복수 장착·해제');
    }
  }finally{await browser.close()}
},{nodeArgs:['--require',loader]}).catch(e=>{console.error(e);process.exitCode=1})
  .finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
