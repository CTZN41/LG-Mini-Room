const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const tapItem=require('./support/tap-room-item.cjs');
const {login,arrange}=require('./support/robot-room.cjs');
const robotKey='catalog:robot:R560BL1';

async function check(browser,base,space,width,height){
  const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
  const key=space==='my'?'lg-miniroom.dot.my.thinq':'dotroom';
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  if(space==='my')await p.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'thinq',devices:[
    {id:'robot',category:'로봇청소기',modelCode:'R560BL1',name:'로봇청소기'}]}}));
  await login(p,base,'direction-'+space,space);
  for(let turn=0;turn<4;turn++){
    const o={id:1,k:robotKey,x:28,y:22,turn,f:turn%2,e:0,...(space==='my'?{deviceId:'robot'}:{})};
    const [dx,dy]=[[0,1],[-1,0],[0,-1],[1,0]][turn];
    const chair={id:2,k:'stool',x:o.x+(dx>0?11:dx<0?-8:0),y:o.y+(dy>0?11:dy<0?-8:0),f:0,e:0};
    await arrange(p,key,[o,chair]);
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
    const end=[o.x+3*dx,o.y+3*dy];
    await p.waitForFunction(([x,y])=>track.some(([a,b])=>x===a&&y===b),end);
    const path=await p.evaluate(()=>track);
    const firstEnd=path.findIndex(([x,y])=>x===end[0]&&y===end[1]);
    assert.ok(path.slice(0,firstEnd+1).every(([x,y])=>{
      const n=(x-o.x)*dx+(y-o.y)*dy;
      return n>=0&&n<=3&&x===o.x+n*dx&&y===o.y+n*dy;
    }),'leaves along the placement arrow as far as the chair');
    await p.waitForFunction(()=>window.track.length>2&&document.querySelector('#robotCleaningStop')?.offsetWidth);
    await p.locator('#robotCleaningStop').tap();
    await p.locator('#robotCleaning').waitFor({state:'hidden'});
    assert.deepEqual(await p.evaluate(key=>JSON.parse(roomStorage.getItem(key)).layouts.A.find(o=>o.id===1),key),o);
  }
  const flat=await p.evaluate(k=>{
    const cases=[['B',38,15,3],['B',39,15,3],['B',55,20,1],['A',5,38,0],['A',5,46,2],['A',5,46,3],
      ['C',5,46,0],['C',5,54,2],['C',5,54,3]];
    return cases.every(([room,x,y,turn])=>!DotScene.robotCrossesStep(room,{k,x,y,turn,f:turn%2}));
  },robotKey);
  assert.equal(flat,true,'former entrance and bedroom edges remain level');
  const o={id:1,k:robotKey,x:28,y:22,f:0,turn:0,e:0,...(space==='my'?{deviceId:'robot'}:{})};
  await arrange(p,key,[o]);
  await p.evaluate(()=>DotScene.roomData('A').zones.push([39,0,100,48,4]));
  await tapItem(p,1,key);await p.locator('#ccw').tap();
  assert.match(await p.locator('#notice').innerText(),/단차/);
  assert.deepEqual(await p.evaluate(key=>JSON.parse(roomStorage.getItem(key)).layouts.A[0],key),o);
  assert.deepEqual(errors,[]);await p.context().close();
  console.log('PASS robot directions, obstacle, dock return, flat floor and step rotation',space,width,height);
}

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{await check(browser,base,'dream',390,844);await check(browser,base,'my',320,568)}
  finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
