// 퀘스트를 끝낸 그 화면에서 "미션 성공" 카드가 뜬다. 이미 한 퀘스트는 다시 알리지 않는다.
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const page=await ctx.newPage();page.setDefaultTimeout(12000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const join=async(c,username,nickname)=>(await (await c.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{name:'검수',nickname,username,password:'123456'}})).json()).id;
    const me=await join(ctx,'quest-me','주원');
    const others=await browser.newContext();
    const friend=await join(others,'quest-friend','도준'),stranger=await join(await browser.newContext(),'quest-stranger','하늘');
    const db=new DatabaseSync(file);
    try{db.prepare('INSERT INTO member_friends VALUES(?,?),(?,?)').run(me,friend,friend,me)}finally{db.close()}
    const toast=page.locator('#questToast');
    // 친구 드림룸 방문
    await page.goto(base+'/members?visit='+friend+'&space=dream');
    await toast.getByText('친구 드림룸 방문하기 · +30P').waitFor();
    assert.match(await toast.innerText(),/미션 성공[\s\S]*1\/4/);
    if(process.env.QUEST_SHOT){await page.waitForTimeout(500);await page.screenshot({path:process.env.QUEST_SHOT})}
    assert.equal(await toast.getByRole('link',{name:'보상 받기'}).getAttribute('href'),'/members#quests');
    // 같은 날 다시 와도 또 알리지 않는다
    await page.reload();await page.locator('#nickname').filter({hasText:'의 방'}).waitFor();await page.waitForTimeout(800);
    assert.equal(await toast.count(),0,'already done today');
    // 친구 방명록 남기기
    await page.locator('#guest[href]').tap();
    await page.getByLabel('방명록',{exact:true}).fill('놀러 왔어요');await page.getByRole('button',{name:'글 남기기'}).tap();
    await toast.getByText('친구 방명록 남기기 · +20P').waitFor();
    assert.match(await toast.innerText(),/2\/4/);
    // 모르는 사람 드림룸 구경
    await page.goto(base+'/members?visit='+stranger+'&space=dream');
    await toast.getByText('모르는 사람 드림룸 구경하기 · +30P').waitFor();
    await toast.getByRole('button',{name:'닫기'}).tap();await toast.waitFor({state:'hidden'});
    // 퀘스트 화면에서도 3개가 완료로 보인다
    await page.goto(base+'/members#quests');await page.locator('#questDone').getByText('3/4').waitFor();
    const routine={custom:true,templateId:'test-movie',name:'테스트 영화',anchorId:'my-room',
      actions:[{operation:'tv-on',actionId:'a',required:true}],bindings:{a:'host-tv'},exclusions:{}};
    const post=(c,path,owner,data)=>c.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data:{owner,...data}});
    assert.ok((await post(others,'save',friend,{key:'lg-miniroom.state',before:null,
      value:JSON.stringify({schemaVersion:1,revision:0,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[routine]})})).ok());
    assert.ok((await post(others,'profile',friend,{nickname:'도준',myPublic:true})).ok());
    for(const apply of [false,true]){
      const guest=apply?await browser.newContext({viewport:{width:320,height:568},isMobile:true,hasTouch:true}):ctx;
      if(apply){
        const guestId=await join(guest,'quest-apply','민');
        assert.ok((await post(guest,'friend',guestId,{friend,action:'request'})).ok());
        assert.ok((await post(others,'friend',friend,{friend:guestId,action:'accept'})).ok());
      }
      const view=apply?await guest.newPage():page;
      await view.goto(base+'/members?visit='+friend+'&space=my#visit');
      await view.locator('#openBook').tap();
      await view.locator('#recipeGrid').getByRole('button',{name:/사용자 루틴 ·/}).tap();
      await view.locator('#detailActions').getByRole('button',{name:apply?'내 방에 적용':'가져가기'}).tap();
      const coupon=view.locator('#couponDialog[open]');
      await coupon.waitFor();
      const card=view.locator('#questToast');
      assert.equal(await card.isVisible(),false);
      await coupon.getByRole('button',{name:'확인'}).tap();
      if(apply)await view.locator('#living[data-panel=friendMatch]').waitFor();
      else await view.locator('#visitTitle').waitFor();
      await card.getByText('친구 루틴 가져오기 · +50P').waitFor();
      if(!apply)assert.match(await card.innerText(),/오늘 퀘스트를 모두 끝냈어요/);
      await card.getByRole('link',{name:'보상 받기'}).tap({timeout:4000});
      await view.locator('#questDone').getByText(apply?'1/4':'4/4').waitFor();
      // Reload the actual destination to verify the one-shot notice was consumed.
      await view.goBack();await view.reload();
      assert.equal(await card.isVisible(),false);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS quest success card for friend visit, guestbook note and stranger visit, once per day');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
