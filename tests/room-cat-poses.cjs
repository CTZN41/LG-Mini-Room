const assert = require('node:assert/strict');
const path = require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const { chromium } = require('playwright');
const withServer = require('./member-server.cjs');
const tapItem = require('./support/tap-room-item.cjs');

const tv = 'catalog:tv:55LX1QKNA';
const otherTV = 'catalog:tv:27LX6TPGA';
const perch = 'catalog:purifier:AS065CWHA';
const air = 'catalog:ac:FQ16ET4HSN';
const monitor = 'catalog:monitor:27U411A';
const headers = {'X-Miniroom':'1'};

function layout(items) {
  return {layoutVersion:1,room:'A',theme:'pink',woodRooms:['A'],layouts:{A:items}};
}
function item(id,k,x,y,props={}) { return {id,k,x,y,f:0,e:0,...props}; }

async function capture(page,name) {
  if(!process.env.CAT_SHOTS)return;
  const base=path.join(process.env.CAT_SHOTS,name);
  await page.screenshot({path:base+'.png'});
  const clip=await page.evaluate(()=>{
    const canvas=document.querySelector('#scene'), rect=canvas.getBoundingClientRect();
    const scale=rect.width/canvas.width, {x,y}=window.frame.cat;
    return {x:Math.round(Math.max(0,Math.min(innerWidth-126,rect.x+x*scale-63))),
      y:Math.round(Math.max(0,Math.min(innerHeight-82,rect.y+y*scale-54))),width:126,height:82};
  });
  await page.screenshot({path:base+'-detail.png',clip});
}

async function session(browser,base,width,height,file) {
  const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  page.setDefaultTimeout(9000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try {
    const joined=await page.request.post(base+'/api/members/join',{headers,data:{
      username:'cat'+width,nickname:'미니',name:'미니',password:'123456',completedIntro:true
    }});
    assert.equal(joined.status(),201);
    const owner=(await joined.json()).id;
    const models=await (await page.request.get(base+'/api/catalog/models')).json();
    for(const key of [tv,otherTV,air,perch,monitor])
      assert.ok(models.some(([,code])=>code===key.split(':').at(-1)),key);
    const db=new DatabaseSync(file);
    try{db.prepare("INSERT INTO rewards VALUES(?,'tutorial','fixture',2000,0,?)").run(owner,Date.now())}
    finally{db.close()}
    for(const item of ['art_01a','art_01a','art_05a']){
      const purchase=await page.request.post(base+'/api/members/trade',{headers,data:{owner,ticket:randomUUID(),kind:'buy',item}});
      assert.equal(purchase.status(),200,item);
    }
    const items=[item(1,tv,4,54,{turn:3,f:1,deviceId:'my-tv-1'}),item(2,'art_01a',28,53,{turn:1,f:1}),
      item(3,otherTV,78,6,{deviceId:'my-tv-2'})];
    const dream=[...items,item(4,'art_05a',51,13),item(5,perch,15,12),item(6,air,3,4),
      item(7,monitor,67,47)];
    const state={schemaVersion:1,revision:1,collection:[tv,otherTV,perch,air,monitor],
      myFixtureId:'sample-home-v1',registeredTvIds:['my-tv-1','my-tv-2'],dreamLayout:{},myLayout:{},savedRoutines:[]};
    for(const [key,value] of [['lg-miniroom.state',state],['dotroom',layout(dream)],['lg-miniroom.dot.my',layout(items)]]){
      const res=await page.request.post(base+'/api/members/save',{headers,data:{owner,key,before:null,value:JSON.stringify(value)}});
      assert.equal(res.status(),200,key);
    }
    await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      if(location.pathname!=='/editor')return;
      const paint=DotScene.paint;
      window.perchFrames=[];
      DotScene.paint=function(...args){
        const frame=args[5];
        if(frame?.cat){
          window.frame=frame;
          if(frame.walking) window.walked=true;
          const pose=frame.reaction?.perchPose;
          if(pose && pose!==window.perchFrames.at(-1)?.pose) window.perchFrames.push({pose,x:frame.cat.x,y:frame.cat.y});
        }
        return paint.apply(this,args);
      };
    }));
    const ready=()=>page.waitForFunction(()=>window.frame?.cat&&!window.frame.walking);
    const open=async space=>{
      await page.goto(base+'/editor?space='+space+'&app=thinq');
      await page.locator('body.personal-browse').waitFor();await ready();
    };
    if(process.env.CAT_BEFORE_JS){
      await page.route('**/dot-scene.js*',route=>route.fulfill({path:process.env.CAT_BEFORE_JS,contentType:'text/javascript'}));
      await open('dream');await capture(page,width+'-before');
      await page.unroute('**/dot-scene.js*');
    }
    for(const space of ['my','dream']){
      await open(space);
      await capture(page,width+'-'+space+'-idle');
      await page.locator('#overview').tap();await page.locator('body.room-overview').waitFor();
      await ready();await capture(page,width+'-'+space+'-overview');
      const key=space==='my'?'lg-miniroom.dot.my':'dotroom';
      const tap=id=>tapItem(page,id,key);
      await tap(1);
      await page.waitForFunction(()=>window.frame.tv===1 && !window.frame.walking);
      const near=await page.evaluate(()=>({x:frame.cat.gx,y:frame.cat.gy}));
      const couch=item(2,'art_01a',28,53);
      const size=await page.evaluate(o=>DotScene.dims(o),couch);
      assert.ok(near.x<couch.x||near.x>couch.x+size.w||near.y<couch.y||near.y>couch.y+size.d);
      await capture(page,width+'-'+space+'-tv');
      await tap(2);
      await page.waitForTimeout(750);
      assert.deepEqual(await page.evaluate(()=>({x:frame.cat.gx,y:frame.cat.gy,tv:frame.tv})),{...near,tv:1});

      await tap(3);
      await page.waitForFunction(()=>window.frame.tv===3 && !window.frame.walking );
      assert.ok(await page.evaluate(()=>window.walked));
      console.log('PASS',width,space,'browse, overview, walk, stands at both TVs, sofa tap keeps TV active');
      if(space==='my')continue;
      await tap(5);await page.waitForFunction(()=>window.frame.reaction?.perchPose==='seated');
      assert.deepEqual(await page.evaluate(()=>perchFrames.map(f=>f.pose)),['jump','step','jump','seated']);
      await capture(page,width+'-perch');
      await page.evaluate(()=>perchFrames.length=0);
      await tap(6);await page.waitForFunction(()=>window.frame.reaction?.kind==='air' && !window.frame.walking);
      assert.ok(await page.evaluate(()=>perchFrames.some(f=>f.pose==='step')));
      await capture(page,width+'-wind');
      await tap(7);await page.waitForFunction(()=>window.frame.reaction?.kind==='monitor'&&!window.frame.walking);
      await capture(page,width+'-monitor');
      await tap(4);
      await page.waitForTimeout(750);
      assert.equal(await page.evaluate(()=>frame.reaction?.kind),'monitor');
      await page.goto('about:blank');
      await open('dream');
      await page.locator('#entryPoster').waitFor({state:'hidden'});
      const origin=await page.evaluate(()=>[frame.cat.x,frame.cat.y]);
      await tap(4);
      await page.waitForTimeout(750);
      assert.deepEqual(await page.evaluate(()=>[frame.cat.x,frame.cat.y]),origin);
      assert.equal(await page.evaluate(()=>!!window.walked),false);
      console.log('PASS',width,'perch ascent/descent, air, monitor and no reaction to bed');
    }
    assert.deepEqual(errors,[]);
  } finally {await page.context().close();}
}
withServer(async(base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{for(const [w,h] of [[360,780],[390,844]])await session(browser,base,w,h,file)}
  finally{await browser.close();}
}).catch(e=>{console.error(e);process.exitCode=1});
