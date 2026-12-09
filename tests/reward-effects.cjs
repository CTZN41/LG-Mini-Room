// Reward effects: an EXP card and floating numbers when the HUD gains, a "NEW!" burst for a collected appliance,
// and a level-up celebration that names a newly opened profile frame. The HUD is the single source, so the
// test drives it the way the pages do (changing the numbers) and checks what the player sees.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height,reducedMotion] of [[390,844,'no-preference'],[320,568,'no-preference'],[390,844,'reduce']]){
      const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion});
      const join=await context.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{name:'효',nickname:'효과',username:'fx'+width+reducedMotion.slice(0,2),password:'012345'}});
      assert.equal(join.status(),201);
      const ownerId=(await join.json()).id;
      const page=await context.newPage();page.setDefaultTimeout(20000);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto(base+'/miniroom/home');
      await page.locator('#nickname').filter({hasText:'의 방'}).waitFor();
      await page.waitForFunction(()=>document.querySelector('header[aria-label="미니룸 현황"]').dataset.owner);
      // The HUD takes its numbers the way a page does after a wallet refresh.
      const hud=(level,val,points)=>page.evaluate(([level,val,points])=>{
        document.getElementById('level').textContent='LV.'+level;
        document.getElementById('xp').value=val;document.getElementById('xpText').textContent=val+'/10';
        if(points!=null)document.getElementById('coinsValue').textContent=points;
      },[level,val,points]);
      const shown=()=>page.evaluate(()=>({level:document.getElementById('level').textContent,xp:document.getElementById('xp').value,text:document.getElementById('xpText').textContent}));
      const base0=await shown();assert.equal(base0.level,'LV.1');assert.equal(base0.xp,0);

      // --- EXP and coins: the card shows the gain, the bar fills ---
      await page.evaluate(()=>{
        window.fxWidths=new Set();
        new MutationObserver(records=>{
          for(const {target} of records) if(target.matches('.fx-fill')) window.fxWidths.add(target.style.width);
        }).observe(document.body,{subtree:true,attributes:true,attributeFilter:['style']});
      });
      await hud(1,6,20);
      const chip=page.locator('.fx-chip');
      await chip.waitFor();
      assert.match(await chip.innerText(),/\+6 EXP/);assert.match(await chip.innerText(),/\+20 코인/);
      assert.equal(await chip.locator('.fx-lv').innerText(),'LV.1');
      const box=await chip.boundingBox();
      assert.ok(box.x>=0&&box.x+box.width<=width&&box.y>=0,'the card fits the screen');
      if(reducedMotion==='no-preference'){
        // The bar of the card and the HUD fill step by step, not at once.
        await page.waitForFunction(()=>window.fxWidths.size>=3);
      }
      await page.locator('.fx-chip').waitFor({state:'detached'});
      assert.deepEqual(await shown(),{level:'LV.1',xp:6,text:'6/10'},'the HUD ends on the real numbers');

      // --- a collected appliance adds the NEW! burst ---
      await page.evaluate(()=>window.dispatchEvent(new CustomEvent('miniroom-collection-saved',{detail:{addedModel:true}})));
      await hud(2,6,40);   // 10 EXP: the next level, same bar position
      await page.locator('.fx-collected').waitFor();
      assert.match(await page.locator('.fx-collected').innerText(),/NEW!/);
      assert.match(await page.locator('.fx-collected').innerText(),/\+10 EXP/);
      await page.locator('.fx-collected').waitFor({state:'detached'});

      const frameCard=page.locator('.fx-level');
      await chip.waitFor({state:'detached'});
      assert.equal(await frameCard.count(),0,'regular levels do not block the current screen');

      // Open a real modal beneath the reward so both buttons must work by touch.
      await page.evaluate(()=>{
        const dex=document.createElement('dialog');dex.id='rewardTestDex';
        const close=document.createElement('button');close.textContent='도감 닫기';
        close.onclick=()=>dex.close();dex.append(close);document.body.append(dex);dex.showModal();
      });
      await hud(9,5,40);
      await chip.waitFor({state:'visible'});await chip.waitFor({state:'detached'});
      assert.equal(await frameCard.count(),0);
      await hud(10,1,40);
      await frameCard.waitFor();
      assert.match(await frameCard.locator('strong').innerText(),/Lv\.10/);
      assert.match(await frameCard.locator('.fx-unlock').innerText(),/민트 전원등/);
      assert.equal(await frameCard.locator('.fx-go').getAttribute('href'),'/members?edit=frames#profile');
      assert.equal(await frameCard.evaluate(el=>el.matches(':modal')),true);
      const sheet=await frameCard.locator('.fx-card').boundingBox();
      assert.ok(sheet.x>=0&&sheet.x+sheet.width<=width&&sheet.y>=0&&sheet.y+sheet.height<=height);
      await frameCard.locator('.fx-close').tap();
      await frameCard.waitFor({state:'detached'});
      const dex=page.locator('#rewardTestDex[open]');
      await dex.getByRole('button',{name:'도감 닫기'}).tap();
      await dex.waitFor({state:'hidden'});
      await page.waitForFunction(()=>!document.querySelector('.fx-chip'));

      for(const [level,frame] of [[11,null],[20,'물방울 유리'],[98,'별빛 오르골'],[99,'불 켜진 미니룸']]){
        await hud(level,1,40);
        if(!frame){
          await chip.waitFor({state:'visible'});await chip.waitFor({state:'detached'});
          assert.equal(await frameCard.count(),0);
          continue;
        }
        await frameCard.waitFor();
        assert.ok((await frameCard.locator('.fx-unlock').innerText()).includes(frame));
        await page.keyboard.press('Escape');
        await frameCard.waitFor({state:'detached'});
        await page.waitForFunction(()=>!document.querySelector('.fx-chip'));
      }

      // --- gains made while the page was closed are shown on arrival ---
      await page.evaluate(owner=>localStorage.setItem('miniroom.fx.seen.'+owner,JSON.stringify({level:1,val:0,points:0})),ownerId);
      await page.goto('about:blank');
      const state={schemaVersion:1,revision:1,collection:['catalog:fridge:M876GBC472'],collectedAt:{},savedRoutines:[],dreamLayout:{},myLayout:{}};
      const saved=await context.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},data:{owner:ownerId,key:'lg-miniroom.state',before:null,value:JSON.stringify(state)}});
      assert.equal(saved.status(),200);   // a real appliance reward: 10 EXP and 20 coins
      await page.goto(base+'/miniroom/home',{waitUntil:'domcontentloaded'});
      await page.locator('.fx-chip').waitFor();
      assert.match(await page.locator('.fx-chip').innerText(),/\+10 EXP/);
      await chip.waitFor({state:'detached'});
      assert.equal(await frameCard.count(),0);

      // --- the other pages with the HUD use the same effects ---
      await page.goto(base+'/members#quests');
      await page.waitForFunction(()=>document.querySelector('#dailyTasks li') && document.getElementById('level').textContent==='LV.2');
      await page.evaluate(()=>{const m=document.getElementById('level').textContent.match(/\d+/)[0];document.getElementById('xp').value=Math.min(9,document.getElementById('xp').value+3);document.getElementById('xpText').textContent='x'});
      await page.locator('.fx-chip').waitFor();
      // A later wallet refresh during the animation must remain the authoritative HUD.
      await page.evaluate(()=>{document.getElementById('xp').value=7;document.getElementById('xpText').textContent='7/10'});
      await page.waitForFunction(()=>!document.querySelector('.fx-gain'));
      assert.equal(await page.locator('#xp').evaluate(el=>el.value),7);
      await page.evaluate(()=>{
        dispatchEvent(new CustomEvent('miniroom-collection-saved',{detail:{addedModel:false}}));
        const coin=document.getElementById('coinsValue');coin.textContent=Number(coin.textContent)+150;
      });
      await page.locator('.fx-coin-float').filter({hasText:/^\+150$/}).waitFor();
      assert.equal(await page.locator('.fx-collected').count(),0,'a room shrink refund is not a new collection');
      assert.deepEqual(errors,[]);
      await context.close();
      console.log('PASS reward effects: EXP card, NEW! burst, level-up with frame, arrival catch-up',width,height,reducedMotion);
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
