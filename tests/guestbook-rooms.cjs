const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const headers={'X-Miniroom':'1'};
const empty=()=>({schemaVersion:1,revision:0,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[]});
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const [width,height]=(process.argv[2]||'390x844').split('x').map(Number);
    const ctx=()=>browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
    const open=await ctx(),closed=await ctx(),friend=await ctx();
    const post=(context,path,data)=>context.request.post(base+'/api/members/'+path,{headers,data});
    const get=async(context,path)=>(await context.request.get(base+'/api/members/'+path)).json();
    const join=async(context,nickname,myPublic)=>{
      const r=await post(context,'join',{name:nickname,username:nickname,password:'012345',nickname});
      assert.equal(r.status(),201);const {id}=await r.json();
      assert.ok((await post(context,'save',{owner:id,key:'lg-miniroom.state',value:JSON.stringify(empty()),before:null})).ok());
      if(myPublic)assert.ok((await post(context,'profile',{owner:id,nickname,myPublic:true})).ok());
      return id;
    };
    const publicOwner=await join(open,'공개집',true),privateOwner=await join(closed,'비공개집',false),visitor=await join(friend,'손님',false);

    // 마이룸이 비공개이면 마이룸에는 글을 달 수 없고, 그 방의 마이룸 글은 목록에도 내려오지 않는다.
    assert.equal((await post(friend,'note',{owner:visitor,source:privateOwner,space:'my',message:'몰래'})).status(),404);
    assert.equal((await post(closed,'note',{owner:privateOwner,source:privateOwner,space:'my',message:'주인만 보는 글'})).status(),201);
    assert.ok((await post(friend,'note',{owner:visitor,source:privateOwner,space:'dream',message:'드림룸 글'})).ok());
    const hidden=await get(friend,'room?'+new URLSearchParams({id:privateOwner,space:'dream'}));
    assert.deepEqual(hidden.guestbook.map(n=>[n.space,n.message]),[['dream','드림룸 글']]);
    const ownerView=await get(closed,'room?'+new URLSearchParams({id:privateOwner,space:'dream'}));
    assert.deepEqual(ownerView.guestbook.map(n=>n.space).sort(),['dream','my']);

    const page=await friend.newPage();page.setDefaultTimeout(20000);
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(base+'/members?visit='+privateOwner+'&space=dream#guestbook');
    const myButton=page.locator('#noteTarget [data-note-space=my]');
    await myButton.waitFor();
    assert.equal(await myButton.isDisabled(),true);assert.equal(await myButton.innerText(),'마이룸 · 비공개');
    assert.equal(await page.locator('#notes li .note-room').allInnerTexts().then(t=>t.join()),'드림룸');

    // 공개 마이룸: 버튼으로 달 방을 고르고, 목록에는 두 방 글이 방 이름과 함께 보인다.
    await page.goto(base+'/members?visit='+publicOwner+'&space=dream#guestbook');
    await myButton.waitFor();assert.equal(await myButton.isDisabled(),false);
    const dreamButton=page.locator('#noteTarget [data-note-space=dream]');
    assert.equal(await dreamButton.getAttribute('aria-pressed'),'true');
    assert.match(await page.locator('#guestbook input').getAttribute('placeholder'),/^드림룸에/);
    await myButton.tap();
    assert.equal(await myButton.getAttribute('aria-pressed'),'true');assert.equal(await dreamButton.getAttribute('aria-pressed'),'false');
    assert.match(await page.locator('#guestbook input').getAttribute('placeholder'),/^마이룸에/);
    await page.locator('#guestbook input').fill('마이룸에 남겨요');await page.getByRole('button',{name:'글 남기기'}).click();
    await page.locator('#notes li').filter({hasText:'마이룸에 남겨요'}).locator('.note-room',{hasText:'마이룸'}).waitFor();
    assert.equal(await page.locator('#status').innerText(),'마이룸 방명록에 남겼어요.');
    await dreamButton.tap();
    await page.locator('#guestbook input').fill('드림룸에도 남겨요 '+'아주 긴 글 '.repeat(8));await page.getByRole('button',{name:'글 남기기'}).click();
    await page.locator('#notes li').filter({hasText:'드림룸에도 남겨요'}).locator('.note-room',{hasText:'드림룸'}).waitFor();
    assert.equal(await page.locator('#status').innerText(),'드림룸 방명록에 남겼어요.');
    assert.deepEqual(await page.locator('#notes li .note-room').allInnerTexts(),['드림룸','마이룸']);
    await page.reload();await page.locator('#notes li').nth(1).waitFor();
    assert.deepEqual(await page.locator('#notes li .note-room').allInnerTexts(),['드림룸','마이룸']);
    const stored=await get(open,'home?space=my');
    assert.deepEqual(stored.notes.map(n=>n.message),['마이룸에 남겨요']);
    assert.equal(stored.unread,1);

    // 홈: 고른 방의 글만, 한 줄에 닉네임과 글 내용, 길면 …, 누르면 방명록 탭(같은 방)으로 이동한다.
    const home=await open.newPage();home.setDefaultTimeout(20000);home.on('pageerror',error=>errors.push(error.message));
    await home.goto(base+'/miniroom/home?space=dream');
    const row=home.locator('#notes p');await row.first().waitFor();
    assert.equal(await row.count(),1);
    const shape=await row.evaluate(node=>({height:node.getBoundingClientRect().height,cut:node.scrollWidth>node.clientWidth,name:node.querySelector('b').textContent}));
    assert.ok(shape.height<26,'한 줄');assert.ok(shape.cut,'긴 글은 …로 줄임');assert.equal(shape.name,'손님');
    await home.locator('#noteTotal').getByText('새 글 1개').waitFor();
    await row.tap();await home.waitForURL(/\/members\?.*space=dream.*#guestbook/);
    await home.locator('#notes li').nth(1).waitFor();
    assert.deepEqual(await home.locator('#notes li .note-room').allInnerTexts(),['드림룸','마이룸']);
    assert.equal(await home.locator('#noteTarget [data-note-space=dream]').getAttribute('aria-pressed'),'true');
    // 내 방명록에서는 글 남기는 창과 방 선택 버튼이 없다.
    assert.equal(await home.locator('#guestbook').isVisible(),false);assert.equal(await home.locator('#noteTarget').isVisible(),false);
    // 방명록 탭에서 두 방 글을 다 읽었으므로 두 방의 새 글 표시가 모두 사라진다.
    assert.equal((await get(open,'home?space=dream')).unread,0);assert.equal((await get(open,'home?space=my')).unread,0);
    await home.goto(base+'/miniroom/home?space=my');
    assert.equal(await home.locator('#notes p').count(),1);assert.match(await home.locator('#notes p').innerText(),/마이룸에 남겨요/);
    await home.locator('#notes p').tap();await home.waitForURL(/\/members\?.*space=my.*#guestbook/);
    await home.locator('#noteTarget [data-note-space=my][aria-pressed=true]').waitFor({state:'attached'});
    assert.deepEqual(errors,[]);
    console.log(width+'x'+height,'PASS 방명록 방 선택, 두 방 목록과 방 이름, 비공개 마이룸 차단, 홈 한 줄 목록과 이동, 읽음 처리');
  }finally{await browser.close()}
});
