const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const tapItem=require('./support/tap-room-item.cjs');

withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'}),db=new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=5000');
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'no-preference'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await join(page,base,'rest-retap');
    const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
    async function post(path,data){
      const res=await page.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data:{owner,...data}});
      assert.ok(res.ok(),await res.text());
    }
    await post('profile-frame',{level:1,avatar:'person-buns'});
    db.prepare("INSERT INTO rewards VALUES(?,'test','furniture-budget',500,0,?)").run(owner,Date.now());
    const chair='art_08a',bed='art_05a';
    await post('trade',{kind:'buy',item:chair,ticket:'rest-retap-chair-purchase'});
    await post('trade',{kind:'buy',item:bed,ticket:'rest-retap-bed-purchase'});
    const items=[{id:1,k:chair,x:99,y:80,f:0,e:0},{id:2,k:bed,x:55,y:14,f:0,e:0}];
    await post('save',{key:'dotroom',before:null,value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:items}})});
    await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      if(typeof DotScene==='undefined')return;
      const paint=DotScene.paint;
      window.restFrames=[];
      DotScene.paint=function(...args){
        const fx=args[5];
        if(fx?.cat)restFrames.push({cat:fx.cat,walking:fx.walking,rest:fx.rest});
        return paint.apply(this,args);
      };
    }));
    await page.goto(base+'/editor?space=dream&app=thinq&homeAction=overview');
    await page.locator('body.room-overview').waitFor();
    const tap=id=>tapItem(page,id,'dotroom');
    const last=()=>page.evaluate(()=>restFrames.at(-1));
    const waitForSeat=id=>page.waitForFunction(id=>restFrames.at(-1)?.rest?.itemId===id,id,{timeout:3500});
    const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
    const clearFrames=()=>page.evaluate(()=>{restFrames.length=0});
    const firstWalk=()=>page.evaluate(()=>restFrames.find(f=>f.walking&&!f.rest));

    await tap(1);
    await page.waitForFunction(()=>restFrames.at(-1)?.walking);
    await tap(1);
    assert.ok((await last()).walking,'a repeated tap on the way must not jump to the chair');
    if(process.env.REST_RETAP_SHOT)await page.locator('#view').screenshot({path:process.env.REST_RETAP_SHOT});
    await waitForSeat(1);

    const firstSeat=(await last()).rest.point;
    await clearFrames();
    await tap(1);
    const gettingUp=await firstWalk();
    assert.ok(gettingUp&&distance(gettingUp.cat,firstSeat)<=3,'getting up starts at the visible seat');
    await page.waitForFunction(()=>!restFrames.at(-1)?.walking&&!restFrames.at(-1)?.rest);

    await tap(2);await waitForSeat(2);
    const asleep=(await last()).rest;
    assert.equal(asleep.kind,'sleep');
    await clearFrames();
    await tap(1);
    const walkingBack=await firstWalk();
    assert.ok(walkingBack&&distance(walkingBack.cat,asleep.point)<=3,'walking back starts at the bed');
    await waitForSeat(1);
    assert.deepEqual(errors,[]);
    console.log('PASS repeated tap during approach, getting up, and walking back to a previously used chair');
  }finally{db.close();await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
