// Members can copy their UID from home. The member profile and social lists omit it.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const headers={'X-Miniroom':'1'};

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const mobile=()=>browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const hostContext=await mobile(),guestContext=await mobile();
    const post=(context,route,data)=>context.request.post(base+'/api/members/'+route,{headers,data});
    const join=async(context,name)=>{
      const r=await post(context,'join',{name,nickname:name,username:name,password:'012345'});
      assert.equal(r.status(),201);return (await r.json()).id;
    };
    const hostId=await join(hostContext,'주인'),guestId=await join(guestContext,'손님');
    assert.ok((await post(hostContext,'status',{owner:hostId,message:'반갑습니다'})).ok());

    const page=await guestContext.newPage();page.setDefaultTimeout(20000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    // Text a person can read on the page. The address bar and data-uid attributes are not part of it.
    const noUid=async(where,ids=[hostId,guestId])=>{
      const text=await page.locator('body').innerText();
      assert.ok(!/\d{8}/.test(text),where+' shows an 8-digit number: '+(text.match(/.{0,20}\d{8}.{0,10}/)||[''])[0]);
      for(const id of ids)assert.ok(!text.includes(id),where+' shows a UID');
    };

    // --- home ---
    await page.goto(base+'/miniroom/home?space=dream');await page.locator('#nickname').getByText('의 방').waitFor();
    assert.equal(await page.locator('#homeUid').count(),0);
    await noUid('home');

    // One tap copies the UID, although the number is not printed.
    await guestContext.grantPermissions(['clipboard-read','clipboard-write'],{origin:base});
    assert.equal(await page.locator('#copyUid').getAttribute('aria-label'),'UID 복사');
    await page.locator('#copyUid').tap();
    await page.locator('#copyUid.copied').waitFor();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),guestId,'the clipboard holds the UID');
    assert.equal(await page.locator('#copyStatus').textContent(),'UID를 복사했어요');
    await noUid('home after copying');
    await page.locator('#copyUid:not(.copied)').waitFor();   // back to the plain icon after a moment
    // Plain http pages have no navigator.clipboard.writeText that works: the fallback still copies.
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:()=>Promise.reject(new Error('blocked'))}}));
    await page.locator('#copyUid').tap();
    await page.locator('#copyUid.copied').waitFor();

    // --- friend search result, outgoing request ---
    await page.goto(base+'/members#search');
    await page.getByLabel('닉네임 또는 회원 ID').fill('주인');await page.getByRole('button',{name:'검색',exact:true}).tap();
    await page.locator('#results article[data-uid="'+hostId+'"]').waitFor();
    assert.match(await page.locator('#results').innerText(),/반갑습니다/,'the status message identifies the person instead');
    await noUid('search results');
    // Searching by UID still works, for people who were given one.
    await page.getByLabel('닉네임 또는 회원 ID').fill(hostId);await page.getByRole('button',{name:'검색',exact:true}).tap();
    await page.locator('#results article[data-uid="'+hostId+'"]').waitFor();
    await noUid('search by UID');
    assert.equal((await post(guestContext,'friend',{owner:guestId,friend:hostId,action:'request'})).status(),200);
    await page.reload();await page.locator('#outgoingFriends article[data-uid="'+hostId+'"]').waitFor();
    await noUid('sent requests');

    // --- friend list, with and without a status message ---
    assert.equal((await post(hostContext,'friend',{owner:hostId,friend:guestId,action:'accept'})).status(),200);
    await page.reload();await page.locator('#friends article[data-uid="'+hostId+'"]').waitFor();
    await noUid('friend list (with status message)');
    assert.ok((await post(hostContext,'status',{owner:hostId,message:''})).ok());
    await page.reload();await page.locator('#friends article[data-uid="'+hostId+'"]').waitFor();
    await noUid('friend list (no status message)');

    // --- a friend's room ---
    await page.goto(base+'/miniroom/home?visit='+hostId+'&space=dream');await page.locator('#nickname').filter({hasText:'의 방'}).waitFor();
    await page.locator('#guest[href]').waitFor();
    const homeText=await page.locator('body').innerText();
    assert.ok(!homeText.includes(hostId)&&!homeText.includes(guestId),'no UID on the visited room');
    await page.locator('#guest').tap();await page.locator('#guestbook:visible').waitFor();
    await noUid('visited guestbook');

    // --- sign-up note on the ThinQ home tab ---
    await page.goto(base+'/?tab=home');
    await page.evaluate(()=>sessionStorage.setItem('miniroom.welcomed','1'));
    await page.reload();
    const note=page.locator('#home [role=status]');await note.waitFor();
    assert.match(await note.innerText(),/내 프로필/);
    await noUid('sign-up note');

    // --- the editable profile opens without a separate nickname and UID line ---
    await page.locator('.thinq-tabs').getByRole('link',{name:'메뉴',exact:true}).tap();
    const profileLink=page.getByRole('link',{name:'프로필',exact:true});
    await profileLink.locator('.framed-portrait').waitFor();
    await noUid('ThinQ menu');
    const cards=await page.locator('#menu .quick > *').evaluateAll(nodes=>nodes.map(n=>[n.offsetWidth,n.offsetHeight]));
    assert.ok(Math.abs(cards[0][0]-cards[1][0])<=1 && cards[0][1]===cards[1][1]);
    await profileLink.tap();
    await page.locator('#profileHeading').waitFor();
    await noUid('profile');
    assert.equal(await page.locator('#profileForm [name=nickname]').inputValue(),'손님');
    const heading=await page.locator('#profileHeading').boundingBox();
    assert.ok(heading && heading.y>=0 && heading.y<page.viewportSize().height/2);
    await page.locator('#chooseFrame').tap();
    await page.locator('#frameDialog[open]').waitFor();
    await page.locator('#closeFrames').tap();

    const anonymous=await mobile();
    const login=await anonymous.newPage();
    await login.goto(base+'/?tab=menu');
    await login.getByRole('link',{name:'프로필',exact:true}).tap();
    await login.locator('#login [name=username]').fill('주인');
    await login.locator('#login [name=password]').fill('012345');
    await login.locator('#login').getByRole('button',{name:'로그인',exact:true}).tap();
    await login.locator('#profileHeading').waitFor();
    const nickname=login.locator('#profileForm [name=nickname]');
    assert.equal(await nickname.inputValue(),'주인');
    await nickname.fill('새별명');
    const saved=login.waitForResponse(r=>r.url()===base+'/api/members/profile'&&r.request().method()==='POST');
    await login.locator('#profileForm button[type=submit],#profileForm button.primary').tap();
    assert.ok((await saved).ok());
    await login.reload();await login.locator('#profileHeading').waitFor();
    assert.equal(await nickname.inputValue(),'새별명');
    assert.ok(!(await login.locator('.account-forms').innerText()).includes(hostId));
    await anonymous.close();
    assert.deepEqual(errors,[]);
    console.log('PASS UID copy, profile entry and edit without UID display, social lists');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
