const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async(base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);
  try{
    async function member(username,nickname){
      const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
      const post=(path,data)=>page.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data});
      const join=await post('join',{username,nickname,name:nickname,password:'123456'});
      assert.equal(join.status(),201);const {id}=await join.json();
      return {page,id,post:(route,data)=>post(route,{owner:id,...data})};
    }
    const a=await member('frame-moon','별빛 오르골'),b=await member('frame-light','불 켜진 미니룸'),viewer=await member('frame-view','테두리 비교');
    const get=async(user,path)=>(await user.page.request.get(base+'/api/members/'+path)).json();
    for(const user of [a,b,viewer]){
      await user.page.addLocatorHandler(user.page.locator('body:not(:has(dialog:modal)) .fx-level .fx-close'),button=>button.tap());
    }
    const choose=(level)=>a.page.locator('#frameChoices button[value="'+level+'"]');
    const prefs=()=>get(a,'profile-frames');
    function setLevel(user,level){
      const {half}=db.prepare('SELECT coalesce(sum(half_xp),0) half FROM rewards WHERE owner=?').get(user.id);
      db.prepare('INSERT INTO rewards VALUES(?,?,?,?,?,?)').run(user.id,'test','level-'+level,0,20*(level-1)-half,Date.now());
    }
    assert.equal((await prefs()).equipped,1);
    setLevel(a,9);
    await a.page.goto(base+'/miniroom/home');
    await a.page.locator('.avatar[data-frame="1"]').tap();
    await choose(1).waitFor();
    assert.equal(new URL(a.page.url()).pathname,'/miniroom/home');
    assert.equal(await a.page.locator('#frameChoices button').count(),11);
    assert.ok(await choose(10).isDisabled());
    assert.equal((await a.post('profile-frame',{level:10})).status(),403);
    assert.equal((await a.post('profile-frame',{level:4})).status(),400);
    for(const frame of (await prefs()).frames){
      const image=await a.page.request.get(base+'/profile-frames/'+frame.level+'.png');
      assert.ok(image.ok());const png=await image.body();
      assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20),png[25]],[160,160,6]);
    }
    setLevel(a,10);await a.page.reload();await a.page.locator('.avatar').tap();await choose(10).tap();
    await a.page.locator('#closeFrames').tap();assert.equal((await prefs()).equipped,1);
    await a.page.locator('.avatar').tap();await choose(10).tap();await a.page.locator('#applyFrame').tap();
    await a.page.locator('.avatar[data-frame="10"]').waitFor();
    setLevel(a,45);await a.page.reload();await a.page.locator('.avatar').tap();await choose(1).waitFor();
    assert.equal(await a.page.locator('#frameChoices button:enabled').count(),5);
    assert.equal((await prefs()).equipped,10);
    setLevel(a,98);await a.page.reload();await a.page.locator('.avatar').tap();await choose(1).waitFor();
    assert.ok(await choose(99).isDisabled());assert.equal((await a.post('profile-frame',{level:99})).status(),403);
    await choose(90).tap();await a.page.locator('#applyFrame').tap();await a.page.locator('.avatar[data-frame="90"]').waitFor();
    setLevel(a,99);await a.page.reload();await a.page.locator('.avatar').tap();await choose(1).waitFor();assert.ok(await choose(99).isEnabled());
    assert.equal((await prefs()).equipped,90);
    await a.page.goto(base+'/miniroom/home');await a.page.locator('.avatar[data-frame="90"]').waitFor();
    assert.equal(await a.page.locator('#level').textContent(),'LV.99');
    await a.page.goto(base+'/?tab=menu');
    await a.page.locator('#menuPortrait[data-frame="90"]').waitFor();
    await a.page.goto(base+'/members#profile');
    const settings=a.page.locator('#accountDetails');
    const customize=a.page.locator('.pref-card').getByRole('button',{name:'프로필 꾸미기',exact:true});
    assert.equal(await customize.evaluate(el=>el.previousElementSibling.id),'toneName');
    await settings.locator('summary').tap();
    assert.deepEqual(await settings.getByRole('button').allTextContents(),['설정 저장','로그아웃']);
    const fields=a.page.locator('#profileForm');
    await fields.getByLabel('닉네임',{exact:true}).fill('아침별');
    await fields.getByLabel('상태 메시지').fill('놀러 오세요');
    await fields.getByLabel('내 마이룸도 공개').check();
    await customize.tap();
    const dialog=a.page.getByRole('dialog',{name:'프로필 꾸미기 · 테두리'});
    await dialog.getByRole('button',{name:'아바타',exact:true}).tap();
    await a.page.locator('[data-group=people]').tap();
    await a.page.locator('#avatarChoices').getByRole('button',{name:'여성'}).tap();
    await a.page.locator('#applyFrame').tap();await a.page.locator('#frameDialog').waitFor({state:'hidden'});
    assert.equal((await get(a,'me')).user.nickname,'별빛 오르골');
    assert.equal(await fields.getByLabel('닉네임',{exact:true}).inputValue(),'아침별');
    const writes=[];
    a.page.on('request',r=>{if(r.method()==='POST')writes.push(new URL(r.url()).pathname)});
    await fields.getByRole('button',{name:'설정 저장'}).tap();
    await a.page.getByText('설정을 저장했어요.',{exact:true}).waitFor();
    assert.deepEqual(writes,['/api/members/profile']);
    const expected={nickname:'아침별',myPublic:true,statusMessage:'놀러 오세요',avatar:'woman',frameLevel:90};
    const checkProfile=async()=>{
      const {user}=await get(a,'me');
      for(const [field,value] of Object.entries(expected))assert.equal(user[field],value,field);
    };
    await checkProfile();
    assert.ok((await a.post('profile',{nickname:expected.nickname,myPublic:expected.myPublic})).ok());
    await checkProfile();
    assert.equal((await a.post('profile',{nickname:'실패한 변경',myPublic:false,message:'가'.repeat(61)})).status(),400);
    await checkProfile();
    await a.page.reload();await settings.locator('summary').tap();
    assert.equal(await fields.getByLabel('상태 메시지').inputValue(),expected.statusMessage);
    assert.equal(await fields.getByLabel('닉네임',{exact:true}).inputValue(),expected.nickname);
    assert.ok(await fields.getByLabel('내 마이룸도 공개').isChecked());
    await fields.getByLabel('상태 메시지').fill('');
    await fields.getByRole('button',{name:'설정 저장'}).tap();await a.page.getByText('설정을 저장했어요.',{exact:true}).waitFor();
    assert.equal((await get(a,'me')).user.statusMessage,'');
    setLevel(b,99);assert.equal((await b.post('profile-frame',{level:99})).status(),200);
    for(const peer of [a,b]){
      assert.ok((await viewer.post('friend',{friend:peer.id,action:'request'})).ok());
      assert.ok((await peer.post('friend',{friend:viewer.id,action:'accept'})).ok());
    }
    const p=viewer.page;
    await p.goto(base+'/members?visit='+a.id+'&space=dream');await p.waitForURL('**/miniroom/home?visit='+a.id+'&space=dream');await p.locator('.avatar[data-frame="90"]').waitFor();
    assert.ok((await a.post('note',{source:viewer.id,space:'dream',message:'별빛 테두리 확인'})).ok());
    await p.goto(base+'/members?visit='+viewer.id+'&space=dream#guestbook');
    await p.locator('#notes [data-frame="90"]').waitFor();
    await p.goto(base+'/members#search');
    for(const level of [90,99])await p.locator('#friends [data-frame="'+level+'"]').waitFor();
    const sizes=await p.locator('#friends .framed-portrait').evaluateAll(nodes=>nodes.map(n=>[n.offsetWidth,n.offsetHeight,n.firstChild.offsetWidth,n.firstChild.offsetHeight]));
    for(const face of await p.locator('#friends .portrait-face').all()){
      const box=await face.boundingBox(),image=await face.locator('img').boundingBox();
      assert.ok(image.x>=box.x+2 && image.y>=box.y+2);
      assert.ok(image.x+image.width<=box.x+box.width-2 && image.y+image.height<=box.y+box.height-2);
    }
    assert.equal(sizes.length,2);assert.deepEqual(sizes[0],sizes[1]);
    await p.evaluate(()=>document.fonts.ready);
    if(process.env.FRAME_SCREENSHOT)await p.screenshot({path:process.env.FRAME_SCREENSHOT});
    console.log('PASS: 11 RGBA assets, 9→10, 45, 98→99, lock enforcement, preview cancel/apply, retained selection, home/visit/guestbook/friends; sizes',sizes);
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
