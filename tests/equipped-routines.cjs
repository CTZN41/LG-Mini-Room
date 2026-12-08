const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const placeDevices=require('./support/placed-routine-devices.cjs');

withServer(async base=>{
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
      await page.locator('#homeRoutinePlay').tap();
      await role(page.locator('#previewRoutines:modal'),names[0]).tap();
      await page.locator('.home-routine-scene').waitFor();
      async function dex(id){
        await page.goto(base+'/editor?space=dream&app=thinq&dex='+id);
        return page.locator('#dreamDex:modal [data-equip="'+id+'"]');
      }
      for(const id of ['B01','B05']){const b=await dex(id);await b.tap();await sync();assert.equal(await b.getAttribute('aria-pressed'),'true')}
      const b=await dex('B01');assert.equal(await b.getAttribute('aria-pressed'),'true');
      await b.tap();await sync();assert.equal(await b.getAttribute('aria-pressed'),'false');
      assert.equal(await (await dex('B05')).getAttribute('aria-pressed'),'true');
      await shelf();await role(row(0),'장착 해제').tap();await sync();await shelf();
      await role(row(0),'설정 후 장착').waitFor();await role(row(1),'장착 해제').waitFor();
      const stored=JSON.parse((await entries())[key]);
      assert.equal(stored.savedRoutines.length,2);assert.equal(stored.equippedRoutines.my.templateId,'custom-tv-1');
      assert.equal(stored.equippedRoutines.dream.templateId,'dex-B05');
      await page.close();
      console.log('PASS',width,height,'기존 장착 복원, 두 방 복수 장착·개별 해제, 홈 미리보기 선택, 서버 재조회');
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
