const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const tapItem=require('./support/tap-room-item.cjs');
const {login}=require('./support/robot-room.cjs');
const robotKey='catalog:robot:R560BL1';

async function check(browser,base,db,space,width,height){
  const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
  const key=space==='my'?'lg-miniroom.dot.my.thinq':'dotroom';
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  if(space==='my')await p.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'thinq',devices:[
    {id:'robot',category:'로봇청소기',modelCode:'R560BL1',name:'로봇청소기'}]}}));
  await login(p,base,'direction-'+space,space);
  const owner=(await (await p.request.get(base+'/api/members/me')).json()).user.id;
  const post=async(path,data)=>{
    const response=await p.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data:{owner,...data}});
    assert.ok(response.ok(),await response.text());
  };
  db.prepare("INSERT INTO rewards VALUES(?,'tutorial','fixture',300,0,?)").run(owner,Date.now());
  await post('trade',{ticket:randomUUID(),kind:'buy',item:'art_01a'});
  if(space==='dream')await post('dream-photo',{ticket:randomUUID(),code:'R560BL1',key:robotKey});
  async function arrange(items){
    const before=await p.evaluate(key=>roomStorage.getItem(key),key);
    const value=JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:items}});
    await post('save',{key,before,value});
    await p.reload();
    await p.locator('#view:not([aria-busy])').waitFor();
    await p.locator('#overview').tap();
    await p.locator('#overviewEdit').tap();
  }
  await p.reload();
  await p.locator('#view:not([aria-busy])').waitFor();
  for(let turn=0;turn<4;turn++){
    const o={id:1,k:robotKey,x:31,y:14,turn,f:turn%2,e:0,...(space==='my'?{deviceId:'robot'}:{})};
    const [dx,dy]=[[0,1],[-1,0],[0,-1],[1,0]][turn];
    const {w,d}=await p.evaluate(k=>DotScene.dims({k,f:0}),'art_01a');
    const span=await p.evaluate(o=>DotScene.dims(o),o);
    const chair={id:2,k:'art_01a',variant:'mint',x:o.x+(dx>0?span.w+4:dx<0?-w-4:0),y:o.y+(dy>0?span.d+4:dy<0?-d-4:0),f:0,e:0};
    await arrange([o,chair]);
    await p.locator('#overviewEdit').tap();await p.locator('#overview').tap();
    await p.locator('body.personal-browse:not(.room-overview)').waitFor();
    await p.evaluate(()=>{
      const paint=DotScene.paint;
      window.track=[];
      DotScene.paint=function(...args){
        const body=args[5]?.movingUnits?.get(1);
        if(body)track.push([body.x,body.y]);
        return paint(...args);
      };
    });
    await tapItem(p,1,key);
    await p.waitForFunction(([x,y])=>track.some(([a,b])=>x!==a||y!==b),[o.x,o.y],{timeout:7000});
    const path=await p.evaluate(()=>track);
    assert.deepEqual(path.find(([x,y])=>x!==o.x||y!==o.y),[o.x+dx,o.y+dy],
      'the cleaner leaves in the indicated direction before reacting to the character or furniture');
    assert.ok(path.every(([x,y])=>x+span.w<=chair.x||chair.x+w<=x||y+span.d<=chair.y||chair.y+d<=y),
      'the cleaner never enters the furniture footprint');
    assert.equal(await p.locator('#robotCleaning').count(),0);
    assert.deepEqual(await p.evaluate(key=>JSON.parse(roomStorage.getItem(key)).layouts.A.find(o=>o.id===1),key),o);
  }
  const flat=await p.evaluate(k=>{
    const cases=[['B',38,15,3],['B',39,15,3],['B',55,20,1],['A',5,38,0],['A',5,46,2],['A',5,46,3],
      ['C',5,46,0],['C',5,54,2],['C',5,54,3]];
    return cases.every(([room,x,y,turn])=>!DotScene.robotCrossesStep(room,{k,x,y,turn,f:turn%2}));
  },robotKey);
  assert.equal(flat,true,'former entrance and bedroom edges remain level');
  const o={id:1,k:robotKey,x:28,y:22,f:0,turn:0,e:0,...(space==='my'?{deviceId:'robot'}:{})};
  await arrange([o]);
  await p.evaluate(()=>DotScene.roomData('A').zones.push([39,0,100,48,4]));
  await tapItem(p,1,key);await p.locator('#ccw').tap();
  assert.match(await p.locator('#notice').innerText(),/단차/);
  assert.deepEqual(await p.evaluate(key=>JSON.parse(roomStorage.getItem(key)).layouts.A[0],key),o);
  assert.deepEqual(errors,[]);await p.context().close();
  console.log('PASS robot directions, obstacle, dock return, flat floor and step rotation',space,width,height);
}

withServer(async(base,file)=>{
  const browser=await chromium.launch({channel:'chrome'}),db=new DatabaseSync(file);
  try{await check(browser,base,db,'dream',390,844);await check(browser,base,db,'my',320,568)}
  finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
