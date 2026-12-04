const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const withServer = require('./member-server.cjs');
const tapItem = require('./support/tap-room-item.cjs');

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:360,height:780},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
    page.setDefaultTimeout(10000);
    const post = (path,data) => page.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data});
    const join = await post('join',{username:'pet-tower',nickname:'탑',name:'테스트',password:'123456',completedIntro:true});
    assert.equal(join.status(),201);
    const {id:owner} = await join.json();
    const preferences = await (await page.request.get(base+'/api/members/profile-frames')).json();
    const ids = preferences.characters.map(x=>x.id);
    assert.equal(new Set(ids).size,12);
    for(const character of ['man','woman','neutral']){
      assert.equal((await post('profile-frame',{owner,level:1,character})).status(),400);
    }
    const tower='catalog:purifier:AS065CWHA', tv='catalog:tv:55LX1QKNA', air='catalog:ac:FQ16ET4HSN';
    const models=await (await page.request.get(base+'/api/catalog/models')).json();
    for(const key of [tower,tv,air])assert.ok(models.some(([,code])=>code===key.split(':').at(-1)),key);
    const items=[{id:1,k:tower,x:15,y:12},{id:2,k:tv,x:4,y:54},{id:3,k:air,x:78,y:8}].map(i=>({...i,f:0,e:0}));
    const state={schemaVersion:1,revision:1,collection:[tower,tv,air],dreamLayout:{},myLayout:{},savedRoutines:[]};
    for(const [key,value] of [['lg-miniroom.state',state],['dotroom',{layoutVersion:1,room:'A',theme:'pink',woodRooms:['A'],layouts:{A:items}}]]){
      assert.ok((await post('save',{owner,key,before:null,value:JSON.stringify(value)})).ok());
    }
    await page.goto(base+'/miniroom/home');
    await page.locator('.avatar[data-frame]').tap();
    await page.locator('[data-pane="avatarChoices"]').tap();
    assert.equal(await page.locator('#characterChoices button:visible').count(),12);
    assert.equal(await page.locator('#avatarChoices button:visible').count(),0);
    await page.locator('[data-group=people]').tap();
    assert.deepEqual(await page.locator('#avatarChoices button:visible').allTextContents(),['남성','여성','대머리','도준','동현','민정','유민','주원','민']);
    assert.equal(await page.locator('#characterChoices button:visible').count(),0);
    for(const person of preferences.people){
      await page.locator('#avatarChoices button[value="'+person.id+'"]').tap();
      await page.locator('#framePreview img').evaluate(image=>image.decode());
      assert.equal(await page.locator('#frameName').textContent(),person.name);
      if(person.id==='neutral'){
        for(const selector of ['#avatarChoices [value="neutral"] img','#framePreview img']){
          assert.deepEqual(await page.locator(selector).evaluate(img=>[img.clientWidth,img.clientHeight]),[28,36]);
        }
        if(process.env.PET_SHOTS)await page.screenshot({path:process.env.PET_SHOTS+'/neutral.png'});
      }
    }
    if(process.env.PET_SHOTS)await page.screenshot({path:process.env.PET_SHOTS+'/people.png'});
    await page.locator('[data-group=characters]').tap();
    await page.locator('#characterChoices [value="rabbit"]').tap();
    assert.equal(await page.locator('#characterChoices button').count(),12);
    await page.locator('#framePreview img').evaluate(image=>image.decode());
    if(process.env.PET_SHOTS)await page.screenshot({path:process.env.PET_SHOTS+'/picker.png'});
    await page.locator('[data-pane="avatarChoices"]').tap();
    assert.equal(await page.locator('#framePreview .portrait-face img').getAttribute('src'),'/characters/rabbit-face.png');
    assert.equal(await page.locator('#characterChoices [aria-pressed=true]').getAttribute('value'),'rabbit');
    await page.locator('[data-group=people]').tap();
    await page.locator('#avatarChoices [value="person-glasses"]').tap();
    assert.equal(await page.locator('#characterChoices button:visible').count(),0);
    assert.equal(await page.locator('#characterChoices [aria-pressed=true]').count(),0);
    await page.locator('#applyFrame').tap();
    await page.locator('#frameDialog').waitFor({state:'hidden'});
    await page.reload();
    await page.locator('.avatar img[src="/characters/person-glasses.png"]').waitFor();
    await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      if(typeof DotScene==='undefined')return;
      const paint=DotScene.paint;
      DotScene.paint=function(...args){
        if(args[5]?.cat)window.rendered=args[5];
        return paint.apply(this,args);
      };
    }));
    for(const {id:avatar} of preferences.people){
      assert.ok((await post('profile-frame',{owner,level:1,avatar})).ok());
      for(const space of ['my','dream']){
        await page.goto(base+'/editor?space='+space+'&app=thinq');await page.waitForFunction(()=>window.rendered?.cat);
        assert.equal(await page.evaluate(()=>DotScene.isHuman()),true);
        if(space==='my')continue;
        await page.locator('#overview').tap();
        const at=await page.evaluate(()=>rendered.cat);
        for(const id of [1,2,3]){
          await tapItem(page,id,'dotroom');
          assert.deepEqual(await page.evaluate(()=>rendered.cat),at);
          assert.equal(await page.evaluate(()=>rendered.reaction),null);
          assert.equal(await page.evaluate(()=>rendered.walking),false);
        }
      }
    }
    await page.goto(base+'/members#profile');
    await page.getByRole('button',{name:'프로필 꾸미기',exact:true}).tap();
    await page.locator('#frameDialog [data-pane=avatarChoices]').tap();
    await page.locator('[data-group=characters]').tap();
    assert.equal(await page.locator('#characterChoices button:visible').count(),12);
    await page.locator('#characterChoices button[value=shiba]').tap();
    await page.locator('#applyFrame').tap();
    await page.locator('#frameDialog').waitFor({state:'hidden'});
    const updated=await (await page.request.get(base+'/api/members/me')).json();
    assert.equal(updated.user.sceneCharacter,'shiba');
    await page.reload();await page.getByRole('button',{name:'프로필 꾸미기',exact:true}).tap();
    await page.locator('#frameDialog [data-pane=avatarChoices]').tap();
    await page.locator('#characterChoices [value=shiba][aria-pressed=true]').waitFor();
    assert.equal(await page.locator('#avatarChoices [aria-pressed=true]').count(),0);
    await page.locator('#closeFrames').tap();
    for(const character of ids){
      assert.ok((await post('profile-frame',{owner,level:1,character})).ok());
      await page.goto(base+'/editor?space=dream&app=thinq');
      await page.locator('body.personal-browse').waitFor();
      await page.waitForFunction(()=>window.rendered?.cat);
      assert.equal(await page.evaluate(()=>DotScene.canClimbCatTower()),character==='cat',character);
      await page.locator('#overview').tap();
      await tapItem(page,1,'dotroom');
      await page.waitForFunction(cat=>rendered.reaction?.kind==='purifier' && !rendered.walking &&
        (cat?rendered.reaction.perchPose==='seated':!rendered.reaction.perchPose),character==='cat');
      if(process.env.PET_SHOTS&&['cat','rabbit'].includes(character))await page.screenshot({path:process.env.PET_SHOTS+'/'+character+'-tower.png'});
      await tapItem(page,2,'dotroom');
      await page.waitForFunction(()=>rendered.tv===2&&!rendered.walking);
      await tapItem(page,3,'dotroom');
      await page.waitForFunction(()=>rendered.reaction?.kind==='air'&&!rendered.walking);
      console.log('PASS',character,'tower, television, air conditioner');
    }
    const {user}=await (await page.request.get(base+'/api/members/me')).json();
    assert.equal(user.character,'chick');assert.equal(user.avatar,'cat');
    await page.goto(base+'/editor?space=my&app=thinq');
    await page.waitForFunction(()=>window.rendered?.cat);
    assert.equal(await page.evaluate(()=>DotScene.canClimbCatTower()),false);
    const guest=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    const joined=await guest.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{
      username:'pet-guest',nickname:'방문',name:'방문',password:'123456',completedIntro:true}});
    assert.equal(joined.status(),201);
    assert.ok((await post('profile-frame',{owner,level:1,avatar:'person-glasses'})).ok());
    await guest.goto(base+'/miniroom/home?visit='+owner+'&space=dream');
    await guest.locator('.avatar img[src="/characters/person-glasses.png"]').waitFor();
    assert.ok((await post('profile-frame',{owner,level:1,avatar:'cat'})).ok());
    await Promise.all([guest.waitForResponse(r=>r.url().endsWith('/characters/chick.png')&&r.ok()),guest.reload()]);
    await guest.locator('.avatar img[src="/characters/chick-face.png"]').waitFor();
    console.log('PASS My Room, saved human avatar and visitor seeing the selected animal face');
  } finally {await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
