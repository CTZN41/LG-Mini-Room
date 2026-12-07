const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const {writeFileSync}=require('node:fs');
const {join:joinPath}=require('node:path');

// 사람 아바타가 침대에서 잘 때: 침대 방향을 따라 똑바로 눕고 머리는 머리판 쪽(베개)에 온다. 침대를 네 방향으로 돌려도 같다.
// SLEEP_SHOTS=<folder> 이면 같은 방 영역의 서기 · 자기 · 기상 화면을 저장한다.
const shots=process.env.SLEEP_SHOTS;
withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
  try{
    const H={'X-Miniroom':'1'};
    const portraits=['man','man','man','man','person-glasses','person-bowl','neutral','person-buzz','person-sprout','person-buns','woman','person-sleepy'];
    for(const [i,avatar] of portraits.entries()){
      const turn=i%4,sku=i<4?'art_05a':'art_05b';
      const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
      page.setDefaultTimeout(15000);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await join(page,base,'sleeper'+i);
      const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
      db.prepare('UPDATE members SET avatar=? WHERE id=?').run(avatar,owner);
      db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,2)').run(owner,sku);
      const post=(path,data)=>page.request.post(base+'/api/members/'+path,{headers:H,data:{owner,...data}});
      await post('save',{key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[]})});
      const bed={id:1,k:sku,x:50,y:12,f:turn%2,turn,e:0,variant:i%2?'navy':'base'};
      await post('save',{key:'dotroom',before:null,value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:[bed]}})});
      await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
        const p=DotScene.paint;DotScene.paint=function(...a){if(a[0].canvas.id==='scene'&&a[5])window.fx=a[5];return p.apply(this,a)};
        const draw=CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage=function(tile,...args){
          if(this.canvas.id==='scene'&&tile.width===23&&[19,27].includes(tile.height)){
            const m=this.getTransform(),summary={tile,scaleX:Math.hypot(m.a,m.b),scaleY:Math.hypot(m.c,m.d),args};
            if(tile.height===19)window.sleepDraw=summary;
            else if(args.length===2)window.standDraw=summary;
          }
          return draw.call(this,tile,...args);
        };
      }));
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
      await page.waitForFunction(()=>window.fx?.rest?.kind==='sleep' && window.sleepDraw,null,{timeout:20000,polling:200}).catch(e=>{throw Error('방향 '+turn+'에서 잠들지 않음')});
      // The head is on the pillow end: away from the bed's middle, toward the opposite of its front (foot) side.
      const pose=await page.evaluate(()=>{const r=window.fx.rest,p=r.point;return {dx:p.head.x-p.x,dy:p.head.y-p.y,along:p.along}});
      const toFoot=pose.dx*pose.along[0]+pose.dy*pose.along[1];
      assert.ok(Math.hypot(pose.dx,pose.dy)>15&&toFoot<0,'머리는 머리판 쪽 '+JSON.stringify(pose));
      if(i===0){
        const printErrors=await page.evaluate(()=>{
          const errors=[],scene=document.querySelector('#scene');
          const tile=document.createElement('canvas');tile.width=scene.width;tile.height=scene.height;
          const ctx=tile.getContext('2d');
          for(const bedding of DotScene.beddingIds)for(const turn of [0,1,2,3]){
            const o={id:1,k:'bed',x:50,y:12,e:0,turn,f:turn%2,bedding};
            const p=DotScene.restPoint('A',o);
            const at=(v,w)=>ctx.getImageData(Math.round(p.head.x+p.along[0]*v)-w,Math.round(p.head.y+p.along[1]*v)-w,2*w,2*w).data.join(',');
            DotScene.paint(ctx,'A','pink',[o],null,null);
            const foot=at(22,4),head=at(0,9);
            DotScene.paint(ctx,'A','pink',[o],null,{...fx,time:0,rest:{...fx.rest,point:p}});
            if(at(22,4)!==foot||at(0,9)===head)errors.push([bedding,turn]);
          }
          return errors;
        });
        assert.deepEqual(printErrors,[],'기존 침대의 모든 이불 무늬가 발치까지 유지됨');
      }
      const toggle=()=>page.touchscreen.tap(at.x,at.y);
      const awake=()=>page.waitForFunction(()=>window.fx&&!fx.rest&&!fx.walking);
      await toggle();await awake();
      // Keep the same native room-canvas rectangle before and after sleeping.
      const box=await page.evaluate(bed=>{
        const b=DotScene.place('A','pink',bed),a=fx.cat;
        const x=Math.min(b.x-8,Math.floor(a.x)-15),y=Math.min(b.y-14,Math.floor(a.y)-28);
        return {x,y,w:Math.ceil(Math.max(b.x+b.s.w+8,a.x+15)-x),h:Math.ceil(Math.max(b.y+b.s.h+5,a.y+5)-y)};
      },bed);
      const frame=box=>page.evaluate(({x,y,w,h})=>{
        const tile=document.createElement('canvas');tile.width=w;tile.height=h;
        tile.getContext('2d').drawImage(document.querySelector('#scene'),-x,-y);
        return tile.toDataURL('image/png').split(',')[1];
      },box);
      const portraitBox=await page.evaluate(()=>({x:Math.round(fx.cat.x)-11,y:Math.round(fx.cat.y)-24,w:23,h:27}));
      const portrait=await frame(portraitBox);
      const pixels=await page.evaluate(()=>{
        const {tile,scaleX,scaleY,args}=sleepDraw;
        const read=c=>c.getContext('2d').getImageData(0,0,23,13).data;
        const asleep=read(tile),awake=read(standDraw.tile);
        // Compare visible colour at the canvas' native precision (transparent
        // antialiased edges may round differently after a canvas readback).
        const same=(start,end)=>asleep.subarray(start*23*4,end*23*4).every((value,i)=>{
          const j=start*23*4+i,alpha=awake[j-j%4+3]/255;
          return j%4===3?value===awake[j]:Math.abs(value-awake[j])*alpha<=1;
        });
        return {scaleX,scaleY,native:args.length===2,hair:same(0,7),eyesChanged:!same(8,13)};
      });
      assert.ok(Math.abs(pixels.scaleX-1)<1e-6&&Math.abs(pixels.scaleY-1)<1e-6&&pixels.native,'잠든 머리 도트는 원래 배율');
      assert.ok(pixels.hair,avatar+' 머리 도트');
      assert.equal(pixels.eyesChanged,avatar!=='person-sleepy','원래 감은 눈인 아바타만 기존 눈 유지');
      const saveFrame=async name=>{
        if(shots)writeFileSync(joinPath(shots,sku+'-'+turn+'-'+avatar+'-'+name+'.png'),Buffer.from(await frame(box),'base64'));
      };
      await saveFrame('standing');
      await page.evaluate(()=>{window.sleepDraw=null});
      await toggle();
      await page.waitForFunction(()=>window.fx?.rest?.kind==='sleep' && window.sleepDraw);
      await saveFrame('sleep');await toggle();await awake();
      assert.equal(await frame(portraitBox),portrait,'일어나면 원래 아바타가 같은 픽셀로 복원됨');
      await saveFrame('wake');
      assert.deepEqual(errors,[]);await page.close();
    }
    console.log('PASS 침대 2종 × 네 방향, 사람 아바타 9명의 머리 도트·배율·감은 눈·기상 복원');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
