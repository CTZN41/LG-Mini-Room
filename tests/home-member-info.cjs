const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

function prepareDatabase(file){
  const db=new DatabaseSync(file);
  try{
    db.exec("CREATE TABLE members(id TEXT PRIMARY KEY,nickname TEXT NOT NULL,my_public INTEGER NOT NULL DEFAULT 0);INSERT INTO members VALUES('00000007','기존 회원',0)");
  }finally{db.close()}
}

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const context=()=>browser.newContext({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    const host=await context(),visitor=await context();
    const post=(c,path,data)=>c.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data});
    const get=async(c,path)=>{const res=await c.request.get(base+'/api/members/'+path);assert.ok(res.ok());return res.json()};
    const p=await host.newPage(),v=await visitor.newPage(),errors=[];
    for(const page of [p,v]){page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(14000)}
    await p.goto(base+'/login?from=miniroom');
    await p.getByRole('button',{name:'회원가입',exact:true}).tap();
    for(const [field,value] of Object.entries({name:'테스트',username:'p2-owner',password:'123456',nickname:'바람'}))
      await p.locator('#join [name='+field+']').fill(value);
    await p.locator('#join .avatars label').filter({hasText:'대머리'}).tap();
    await p.getByRole('button',{name:'가입하고 시작하기'}).tap();
    await p.waitForURL('**/miniroom/home?space=dream');
    const {user}=await get(host,'me'),id=user.id;
    await p.locator('#nickname').getByText('의 방').waitFor();
    assert.equal(await p.locator('#homeUid').count(),0);
    assert.ok(!(await p.locator('body').innerText()).includes(id),'home does not print the UID');
    assert.equal(user.avatar,'neutral');assert.equal(user.myPublic,false);
    const old=(await get(host,'find?q=00000007')).members[0];assert.equal(old.avatar,'cat');assert.equal(old.nickname,'기존 회원');
    await p.locator('#editMessage').tap();await p.locator('#profileForm [name=message]').fill('주말의 미니룸');
    await p.locator('#profileForm .primary').tap();await p.locator('#toast').getByText('설정을 저장했어요.',{exact:true}).waitFor();
    const settings=p.locator('#accountDetails');
    assert.doesNotMatch(await settings.innerText(),/항상 공개|환경 설정|우리 집 위치|소개 다시 보기|내 계정|가져온 루틴/);
    await settings.getByRole('checkbox',{name:'내 마이룸도 공개'}).waitFor();
    await settings.getByRole('button',{name:'로그아웃'}).waitFor();
    assert.doesNotMatch(await settings.innerText(),/마이룸에 설정한 루틴도|실시간 가전 상태/);
    assert.equal(await p.locator('[data-view=profile]').getByText(/BGM|배경음악 선택/).count(),0);
    assert.ok(await p.locator('#bgm').isHidden());
    await p.locator('.settings-heading a:visible').tap();
    await p.locator('#bgm .pick').tap();
    // Two tracks of the committed library, picked in play order. Playback itself is covered by bgm-playlist.cjs;
    // here only the saved choice and what the bar names matter, so the test also passes without data/bgm/.
    const [first,second]=require('../data/bgm-tracks.json');
    const named=new RegExp(second.title+'|음원을 불러오지 못했어요');
    for(const track of [second,first])await p.locator('.track-row[data-id='+track.id+'] .track').tap();
    await p.locator('#music .apply').tap();await p.locator('#music').waitFor({state:'hidden'});
    assert.deepEqual((await get(host,'music')).bgm,{playlist:[second.id,first.id],repeat:true,shuffle:false});
    await p.goto(base+'/miniroom/home?space=dream');await p.locator('#bgm strong').filter({hasText:named}).waitFor();
    const {id:guest} = await (await post(visitor,'join',{username:'p2-guest',password:'123456',name:'손님',nickname:'새싹'})).json();
    const silent={playlist:[],repeat:true,shuffle:false};
    assert.deepEqual((await get(visitor,'music')).bgm,silent);
    assert.equal((await post(visitor,'status',{owner:id,message:'잘못된 회원'})).status(),409);
    assert.equal((await post(visitor,'visit',{owner:guest,source:id,space:'my'})).status(),404);
    assert.equal((await get(host,'home?space=dream')).visits.total,0);
    const dest=base+'/miniroom/home?visit='+id+'&space=dream';
    assert.deepEqual((await get(visitor,'room?id='+id+'&space=dream')).visits,{today:0,total:0});
    await v.goto(dest);await v.locator('#visits').getByText('TODAY 1 · TOTAL 1',{exact:true}).waitFor();await v.locator('#editMessage').getByText('주말의 미니룸').waitFor();
    await v.locator('#bgm small').filter({hasText:'의 BGM'}).waitFor();   // the visitor hears the owner's playlist, not their own
    await v.locator('#bgm strong').filter({hasText:named}).waitFor();
    assert.deepEqual((await get(visitor,'music')).bgm,silent);
    await v.reload();await v.locator('#guest[href]').waitFor();await v.locator('#guest').tap();
    await v.locator('#guestbook input').fill('반가워요');await v.locator('#guestbook button').tap();
    await v.locator('#notes li').filter({hasText:'반가워요'}).waitFor();
    await p.reload();await p.locator('#noteTotal').getByText('새 글 1개').waitFor();
    assert.equal(await p.locator('#visits').textContent(),'TODAY 1 · TOTAL 1');
    await p.locator('#guest').tap();await p.locator('#notes li').filter({hasText:'반가워요'}).waitFor();
    assert.equal(await p.locator('#guestbook').isVisible(),false,'owner does not write on their own guestbook');
    assert.equal(new URL(p.url()).searchParams.get('from'),'home');
    await p.locator('#noteBack').tap();await p.waitForURL(base+'/miniroom/home?space=dream');
    assert.equal(host.pages().length,1);
    await p.locator('#noteTotal').getByText('새 글 0개').waitFor();
    await p.goto(base+'/members#guestbook');await p.locator('#noteBack').tap();
    await p.waitForURL(base+'/miniroom/home?space=dream');
    await p.locator('.avatar').tap();await p.locator('#closeFrames').tap();
    await p.locator('.settings-tab').tap();await p.locator('#accountDetails summary').tap();
    await p.getByRole('button',{name:'프로필 꾸미기',exact:true}).tap();
    await p.locator('#frameDialog [data-pane=avatarChoices]').tap();
    await p.locator('#avatarChoices button[value=woman]').tap();
    await p.locator('#applyFrame').tap();await p.locator('#frameDialog').waitFor({state:'hidden'});
    await p.locator('#logout').tap();await p.waitForURL('**/login');
    await p.locator('#login [name=username]').fill('p2-owner');await p.locator('#login [name=password]').fill('123456');
    await p.locator('#login .primary').tap();await p.waitForURL(base+'/');
    await p.goto(base+'/miniroom/home?space=my');
    await p.locator('#editMessage').getByText('주말의 미니룸').waitFor();
    await p.locator('.avatar .portrait-face img[src="/characters/woman.png"]').waitFor();
    await p.locator('#bgm strong').filter({hasText:named}).waitFor();
    assert.equal((await get(visitor,'me')).user.statusMessage,'');
    await v.goto(base+'/members#search');
    await v.getByLabel('닉네임 또는 회원 ID').fill('바람');
    await v.getByRole('button',{name:'검색',exact:true}).tap();
    await v.locator('#results .result-avatar img[src="/characters/woman.png"]').waitFor();
    await p.goto(base+'/editor?space=dream&app=thinq');
    await p.locator('body.personal-browse').waitFor();
    const stamp=await p.evaluate(async()=>{
      const mod=await import('/state.js'),key='catalog:tv:55LX1QKNA';
      mod.collect(key,'catalog');const stamp=mod.state.collectedAt[key];mod.collect(key,'catalog');
      await roomStorage.whenSynced();return {stamp,again:mod.state.collectedAt[key]};
    });
    assert.ok(stamp.stamp>0);assert.equal(stamp.stamp,stamp.again);
    await p.goto(base+'/miniroom/home?space=dream');await p.locator('.unit-detail').filter({hasText:'수집'}).waitFor();
    assert.deepEqual(errors,[]);console.log('PASS legacy profile migration, signup, settings, two accounts, public visit, guestbook read, BGM and collection date');
  }finally{await browser.close()}
},{prepareDatabase}).catch(e=>{console.error(e);process.exitCode=1});
