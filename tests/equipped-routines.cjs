const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const placeDevices=require('./support/placed-routine-devices.cjs');

withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[360,780],[390,844]]){
      const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
      page.setDefaultTimeout(9000);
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
      await page.getByRole('button',{name:'장착 루틴',exact:true}).tap();
      await page.locator('#dreamDex:modal').getByText('아직 장착한 루틴이 없어요.').waitFor();
      await page.locator('#dreamDex .close').tap();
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
      const shelf=async()=>{
        await page.goto(base+'/editor?space=my&app=thinq&homeAction=equipped');
        await page.locator('.shelf-row').first().waitFor();
      };
      const row=i=>page.locator('.shelf-row[data-routine-id="custom-tv-'+i+'"]');
      const role=(where,name)=>where.getByRole('button',{name,exact:true});
      const sync=()=>page.evaluate(()=>roomStorage.whenSynced());
      await shelf();
      await role(row(0),'장착 해제').waitFor();
      await role(row(1),'설정 후 장착').tap();
      const form=page.locator('#dexPersonal:modal');
      await role(form,'저장하고 장착').tap();
      await form.waitFor({state:'hidden'});await sync();await shelf();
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
      for(const [id,rate] of [['B01',1],['B05',1.5]]){
        const b=await dex(id);await b.tap();await sync();
        assert.equal(await b.getAttribute('aria-pressed'),'true');
        assert.equal((await wallet()).dreamHourlyXp,rate);
      }
      const {dreamEquipWeight,catalog}=await import('../public/dream-dex.mjs');
      const ref=card=>({anchorId:'dream-room',templateId:'dex-'+card.id});
      assert.equal(dreamEquipWeight({equippedRoutines:{dream:catalog.slice(0,3).map(ref)}}),4);
      assert.equal(dreamEquipWeight({equippedRoutines:{dream:[ref(catalog[0]),ref(catalog[0].variants[0])]}}),2);
      assert.equal(dreamEquipWeight({equippedRoutines:{dream:catalog.map(ref)}}),catalog.length+1);
      const db=new (require('node:sqlite').DatabaseSync)(file);
      db.prepare('INSERT OR IGNORE INTO dex_award(owner,card) VALUES(?,?)').run(user.id,'B01-01');
      const {setDreamEquipmentWeight,dreamUsage}=await import('../rewards.mjs');
      // Settle the old half-EXP rate at the changeover, then advance the one- and two-routine rates.
      const usage=()=>db.prepare('SELECT last_ms,weight,weighted_ms FROM dream_usage WHERE owner=?').get(user.id);
      const xp=()=>db.prepare("SELECT COALESCE(SUM(half_xp),0) n FROM rewards WHERE owner=? AND kind='dream-time'").get(user.id).n;
      const {last_ms:t,weighted_ms:baseline}=usage(),initialXp=xp(),minute=60000;
      setDreamEquipmentWeight(db,user.id,1,t);
      setDreamEquipmentWeight(db,user.id,2,t+30*minute);
      assert.equal(usage().weighted_ms,baseline+30*minute);
      const beforePulse=usage();
      assert.equal(dreamUsage(db,user.id,{session:'foreground-test-session',weight:8}).active,true);
      assert.deepEqual(usage(),beforePulse);
      setDreamEquipmentWeight(db,user.id,3,t+90*minute);
      assert.equal(usage().weighted_ms,baseline+150*minute);
      setDreamEquipmentWeight(db,user.id,0,t+150*minute);
      const settled=usage().weighted_ms;
      assert.equal(settled,baseline+330*minute);
      assert.equal(xp()-initialXp,Math.floor(settled/(60*minute))-Math.floor(baseline/(60*minute)));
      const settledXp=xp();
      setDreamEquipmentWeight(db,user.id,null,t+210*minute);
      assert.equal(usage().weighted_ms,settled);
      assert.equal(xp(),settledXp);
      db.close();
      await dex('B01');
      const variant=page.locator('#dreamDex [data-card="B01-01"]');
      await variant.locator('summary').tap();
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
      await page.locator('.home-routine-scene').waitFor();await play.tap();
      await dex('B01');await page.locator('#dreamDex [data-equip="B01"]').tap();await sync();
      const closeDex=()=>page.locator('#dreamDex .close').tap();
      await closeDex();
      await page.locator('#dreamEquippedOpen').tap();
      const list=page.locator('#dreamDex .equipped-dream-row');
      assert.equal(await list.count(),2);
      await role(list.first(),'실행').tap();
      await page.locator('#living[data-panel="dreamPreview"]').waitFor();
      await role(page,'미리보기 종료').tap();
      await page.locator('#dreamEquippedOpen').waitFor();
      const b=await dex('B01');assert.equal(await b.getAttribute('aria-pressed'),'true');
      await b.tap();await sync();assert.equal(await b.getAttribute('aria-pressed'),'false');
      assert.equal(await (await dex('B05')).getAttribute('aria-pressed'),'true');
      await shelf();await role(row(0),'장착 해제').tap();await sync();await shelf();
      await role(row(0),'설정 후 장착').waitFor();await role(row(1),'장착 해제').waitFor();
      const stored=JSON.parse((await entries())[key]);
      assert.equal(stored.savedRoutines.length,2);assert.equal(stored.equippedRoutines.my.templateId,'custom-tv-1');
      assert.equal(stored.equippedRoutines.dream.templateId,'dex-B05');
      await page.goto(base+'/members#balance');
      await page.getByRole('heading',{name:'내 레벨',exact:true}).waitFor();
      assert.ok(await page.locator('#dreamHourlyXp').getByText('시간당 1 EXP',{exact:true}).isVisible());
      assert.equal(await page.locator('.way').getByText('마이룸',{exact:true}).count(),0);
      await page.close();
      console.log('PASS',width,height,'기존 장착 복원, 두 방 복수 장착·개별 해제, 홈 미리보기 선택, 서버 재조회');
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
