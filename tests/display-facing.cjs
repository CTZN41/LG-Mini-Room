const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const withServer = require('./member-server.cjs');
const tapItem = require('./support/tap-room-item.cjs');

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for (const avatar of ['neutral', 'cat']) {
      for (const turn of [0, 1, 2, 3]) {
        const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
        const post = (path,data) => page.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data});
        const username = 'viewer-'+avatar+turn;
        const joined = await post('join',{username,nickname:username,name:'Viewer',password:'123456',completedIntro:true});
        assert.equal(joined.status(),201);
        const {id:owner} = await joined.json();
        assert.ok((await post('profile-frame',{owner,level:1,avatar})).ok());
        const key = 'catalog:monitor:27U411A';
        const item = {id:1,k:key,x:28,y:28,turn,f:turn%2,e:0};
        const state = {schemaVersion:1,revision:1,collection:[key],dreamLayout:{},myLayout:{},savedRoutines:[]};
        const layout = {layoutVersion:1,room:'A',theme:'pink',woodRooms:['A'],layouts:{A:[item]}};
        for (const [key,value] of [['lg-miniroom.state',state],['dotroom',layout]]) {
          assert.ok((await post('save',{owner,key,before:null,value:JSON.stringify(value)})).ok());
        }
        await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
          const paint = DotScene.paint;
          DotScene.paint = function(...args){
            if (args[5]?.cat) window.frameState = args[5];
            return paint.apply(this,args);
          };
        }));
        await page.goto(base+'/editor?space=dream&app=thinq');
        await page.locator('#overview').tap();
        await tapItem(page,1,'dotroom');
        await page.waitForFunction(()=>window.frameState?.reaction?.kind==='monitor' && !frameState.walking);
        const view = await page.evaluate(item=>{
          const {cat,facingAway,facingLeft} = frameState;
          const {w,d} = DotScene.dims(item);
          const loc = DotScene.place('A','pink',item);
          const [nx,ny] = DotScene.frontStep(item.turn);
          return {facingAway,facingLeft,
            forward:(cat.gx-item.x-w/2)*nx+(cat.gy-item.y-d/2)*ny-(nx?w:d)/2,
            clearance:nx>ny?cat.x-loc.x-loc.s.w:loc.x-cat.x};
        },item);
        assert.equal(view.facingAway,turn===0||turn===3);
        assert.equal(view.facingLeft,turn===2||turn===3);
        assert.ok(view.forward>0 && view.clearance>=9,JSON.stringify(view));
        if (process.env.DISPLAY_SHOTS && avatar==='neutral' && turn===2)
          await page.locator('#view').screenshot({path:process.env.DISPLAY_SHOTS});
        console.log('PASS',avatar,'monitor turn',turn,view);
        await page.close();
      }
    }
  } finally { await browser.close(); }
}).catch(error=>{console.error(error);process.exitCode=1});
