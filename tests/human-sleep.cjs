const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

// 사람 아바타가 침대에서 잘 때: 침대 방향을 따라 똑바로 눕고 머리는 머리판 쪽(베개)에 온다. 침대를 네 방향으로 돌려도 같다.
// SLEEP_SHOTS=<folder> 이면 방향마다 화면을 저장한다.
const shots=process.env.SLEEP_SHOTS;
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
  try{
    const H={'X-Miniroom':'1'};
    for(const turn of [0,1,2,3]){
      const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
      page.setDefaultTimeout(15000);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await join(page,base,'sleeper'+turn);
      const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
      db.prepare("UPDATE members SET avatar='person-bowl' WHERE id=?").run(owner);
      db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,2)').run(owner,'art_05a');
      const post=(path,data)=>page.request.post(base+'/api/members/'+path,{headers:H,data:{owner,...data}});
      await post('save',{key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[]})});
      const bed={id:1,k:'art_05a',x:50,y:12,f:turn%2,turn,e:0};
      await post('save',{key:'dotroom',before:null,value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:[bed]}})});
      await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{const p=DotScene.paint;DotScene.paint=function(...a){if(a[5])window.fx=a[5];return p.apply(this,a)}}));
      await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('body.personal-browse').waitFor();
      assert.ok(await page.evaluate(()=>DotScene.isHuman()),'사람 아바타');
      // The full view shows the whole room, so every turned bed can be tapped.
      await page.locator('#overview').tap();await page.waitForTimeout(500);
      const at=await page.evaluate(()=>{
        // returns undefined when no visible bed pixel lies inside the room view
        const all=JSON.parse(roomStorage.getItem('dotroom')).layouts.A,o=all[0],c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width,b=DotScene.place('A','pink',o);
        // A visible pixel of the bed that lies inside the room view (the picture can reach past its edge).
        for(let y=b.y+2;y<b.y+b.s.h-2;y++)for(let x=b.x+2;x<b.x+b.s.w-2;x++){
          const px=r.x+(x+.5)*k,py=r.y+(y+.5)*k,el=document.elementFromPoint(px,py);
          if(DotScene.hits('A','pink',DotScene.sorted('A',all),x,y)[0]?.id===1&&(el?.id==='view'||el?.id==='scene'))return {x:px,y:py};
        }
      });
      assert.ok(at,'방향 '+turn+': 화면 안에 보이는 침대 자리가 없음');
      await page.touchscreen.tap(at.x,at.y);
      await page.waitForFunction(()=>window.fx?.rest?.kind==='sleep',null,{timeout:20000,polling:200}).catch(e=>{throw Error('방향 '+turn+'에서 잠들지 않음')});
      // The head is on the pillow end: away from the bed's middle, toward the opposite of its front (foot) side.
      const pose=await page.evaluate(()=>{const r=window.fx.rest,p=r.point;return {dx:p.head.x-p.x,dy:p.head.y-p.y,along:p.along}});
      const toFoot=pose.dx*pose.along[0]+pose.dy*pose.along[1];
      assert.ok(Math.hypot(pose.dx,pose.dy)>15&&toFoot<0,'머리는 머리판 쪽 '+JSON.stringify(pose));
      if(shots){
        await page.waitForTimeout(300);
        const box=await page.evaluate(()=>{
          const o=JSON.parse(roomStorage.getItem('dotroom')).layouts.A[0],c=document.querySelector('#scene'),r=c.getBoundingClientRect(),k=r.width/c.width,b=DotScene.place('A','pink',o);
          return {x:r.x+(b.x-12)*k,y:r.y+(b.y-24)*k,width:(b.s.w+24)*k,height:(b.s.h+30)*k};
        });
        await page.screenshot({path:shots+'/sleep_turn'+turn+'.png',clip:box});
      }
      assert.deepEqual(errors,[]);await page.close();
    }
    console.log('PASS 사람 아바타 잠: 네 방향 모두 침대를 따라 눕고 머리는 머리판 쪽');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
