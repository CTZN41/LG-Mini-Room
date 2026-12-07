// Toggle groups slide their highlight: the home room switch, the editor's 마이룸/드림룸 links, and the
// inventory's 가전/루틴/가구 tabs and scope switches. Also: the home guestbook keeps a little room below it.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const [width,height] of [[390,844],[320,568]]){
      const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
      const join=await context.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{name:'슬',nickname:'슬라이드',username:'slide'+width,password:'012345'}});
      assert.equal(join.status(),201);
      const page=await context.newPage();page.setDefaultTimeout(20000);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      // Highlight position and color inside its group, and the box of the item that is chosen.
      const state=group=>page.evaluate(selector=>{
        const root=document.querySelector(selector),pill=root.querySelector(':scope>.seg-pill');
        const chosen=root.querySelector('[aria-pressed="true"],[aria-current]');
        const box=el=>{const r=el.getBoundingClientRect(),g=root.getBoundingClientRect();return [r.left-g.left,r.top-g.top,r.width,r.height].map(Math.round)};
        return {pill:box(pill),chosen:box(chosen),color:getComputedStyle(pill).backgroundColor,shown:getComputedStyle(pill).display!=='none',
          chosenBackground:getComputedStyle(chosen).backgroundColor,chosenText:chosen.textContent.trim()};
      },group);
      // Sample the highlight's left edge while `action` runs, to prove it passes between the two positions.
      async function watch(group,action){
        const lefts=[];const timer=setInterval(()=>state(group).then(s=>lefts.push(s.pill[0]),()=>{}),20);
        try{await action()}finally{await page.waitForTimeout(400);clearInterval(timer)}   // the slide takes about 0.24s
        return lefts;
      }
      const slid=(lefts,from,to)=>lefts.some(v=>v>Math.min(from,to)+2&&v<Math.max(from,to)-2);

      // --- home: marked room switch ---
      await page.goto(base+'/miniroom/home?space=dream');
      await page.locator('.switch [aria-pressed="true"]').waitFor();await page.waitForTimeout(500);
      let before=await state('.switch');
      assert.ok(before.shown);assert.deepEqual(before.pill,before.chosen,'home: highlight under the chosen room');
      assert.equal(before.chosenBackground,'rgba(0, 0, 0, 0)','the chosen button itself is transparent');
      let lefts=await watch('.switch',()=>page.locator('.switch [data-space=my]').tap());
      let after=await state('.switch');
      assert.deepEqual(after.pill,after.chosen,'home: highlight ends under 마이룸');
      assert.notDeepEqual(after.pill,before.pill);assert.notEqual(after.color,before.color,'the room color changes with it');
      assert.ok(slid(lefts,before.pill[0],after.pill[0]),'home: it passed between the two buttons: '+lefts.join(','));
      assert.equal(await page.locator('.switch [data-space=my]').getAttribute('aria-pressed'),'true');
      // The guestbook is lifted off the bottom of the sheet.
      const book=await page.evaluate(()=>{const sheet=document.querySelector('#sheet'),guest=document.querySelector('.guest');
        return {margin:getComputedStyle(guest).marginBottom,scrolls:sheet.scrollHeight>sheet.clientHeight+1,gap:sheet.getBoundingClientRect().bottom-guest.getBoundingClientRect().bottom};});
      assert.equal(book.margin,'12px','the guestbook keeps room below it');
      // On a tall screen the sheet does not scroll, so the room is visible below the card as well.
      if(!book.scrolls)assert.ok(book.gap>=10,'visible gap below the guestbook: '+book.gap);

      // --- room editor: links, so it slides first and the page changes about 0.2s later ---
      await page.goto(base+'/editor?space=my&app=thinq');
      await page.locator('#spaces .space-switch .seg-pill').waitFor({state:'attached'});await page.waitForTimeout(500);
      before=await state('.space-switch');
      assert.deepEqual(before.pill,before.chosen,'editor: highlight under the current room');
      lefts=await watch('.space-switch',async()=>{await page.locator('#dreamLink').tap();await page.waitForURL('**space=dream**')});
      assert.ok(lefts.length>2&&slid(lefts,before.pill[0],before.pill[0]+58),'editor: it slid before the page changed: '+lefts.join(','));
      await page.locator('#spaces .space-switch .seg-pill').waitFor({state:'attached'});await page.waitForTimeout(500);
      after=await state('.space-switch');
      assert.deepEqual(after.pill,after.chosen,'editor: the new page draws it under 드림룸');
      assert.notEqual(after.color,before.color,'editor: and in the other room color');
      // Two quick taps: the latest wins. Tapping the current room again does nothing.
      await page.locator('#myLink').tap();await page.locator('#dreamLink').tap();
      await page.waitForTimeout(700);assert.match(page.url(),/space=dream/);

      // --- inventory: 가전 / 루틴 / 가구, and the scope switches ---
      await page.goto(base+'/inventory?space=my&app=thinq');
      await page.locator('#routineBag[open]').waitFor();await page.waitForTimeout(700);
      before=await state('#bagFilters');
      assert.ok(before.shown);assert.equal(before.chosenText,'가전');assert.deepEqual(before.pill,before.chosen);
      lefts=await watch('#bagFilters',()=>page.locator('#bagFilters [data-bag=furniture]').tap());
      after=await state('#bagFilters');
      assert.equal(after.chosenText,'가구');assert.deepEqual(after.pill,after.chosen,'inventory: highlight ends under 가구');
      assert.ok(slid(lefts,before.pill[0],after.pill[0]),'inventory: it passed 루틴 on the way: '+lefts.join(','));
      await page.locator('#bagFilters [data-bag=routine]').tap();await page.waitForTimeout(500);
      after=await state('#bagFilters');assert.equal(after.chosenText,'루틴');assert.deepEqual(after.pill,after.chosen);
      const routineScope=await state('#routineScope');
      assert.ok(routineScope.shown,'the routine switch shows its highlight once it appears');
      assert.deepEqual(routineScope.pill,routineScope.chosen);
      await page.locator('#routineScope [data-mode=book]').tap();await page.waitForTimeout(500);
      const bookMode=await state('#routineScope');assert.equal(bookMode.chosenText,'도감');assert.deepEqual(bookMode.pill,bookMode.chosen);
      await page.locator('#bagFilters [data-bag=appliance]').tap();await page.waitForTimeout(500);
      const scope=await state('#applianceScope');
      assert.ok(scope.shown);assert.deepEqual(scope.pill,scope.chosen,'the appliance scope switch has its highlight too');
      assert.deepEqual(await page.locator('#applianceScope button').allTextContents(),['마이룸','드림룸']);
      assert.equal(await page.getByRole('link',{name:'레벨 보기',includeHidden:true}).count(),0);
      await page.locator('#applianceScope [data-scope=dream]').tap();await page.waitForTimeout(500);
      const dream=await state('#applianceScope');assert.equal(dream.chosenText,'드림룸');assert.deepEqual(dream.pill,dream.chosen);
      assert.deepEqual(errors,[]);
      await context.close();
      console.log('PASS sliding toggles: home room switch, editor room links, inventory tabs and scopes',width,height);
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
