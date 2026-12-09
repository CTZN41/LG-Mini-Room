const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const tapItem=require('./support/tap-room-item.cjs');

const monitor='catalog:monitor:27U411A',tv='catalog:tv:55LX1QKNA';
const fixtures=[
  {id:1,k:'art_03c',x:13,y:18},
  {id:2,k:monitor,x:19,y:21},
  {id:3,k:'art_03d',x:18,y:35,turn:2},
  {id:4,k:tv,x:75,y:22},
  {id:5,k:'art_01b',x:71,y:51,turn:2,variant:'mint'},
  // Closer to the TV, but facing away from the screen.
  {id:6,k:'art_08a',x:98,y:32},
].map(item=>({e:0,f:0,...item}));

withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'}),db=new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=5000');
  try{
    for(const [index,space] of ['dream','my'].entries()){
      const page=await browser.newPage({viewport:index?{width:390,height:844}:{width:360,height:780},isMobile:true,hasTouch:true});
      const errors=[];page.on('pageerror',error=>errors.push(error.message));
      await join(page,base,'screen-seat-'+space);
      const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
      async function post(path,data){
        const response=await page.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data:{owner,...data}});
        assert.ok(response.ok(),await response.text());
      }
      await post('profile-frame',index?{level:1,character:'cat',avatar:'cat'}:{level:1,avatar:'person-buns'});
      for(const fixture of fixtures.filter(item=>item.k.startsWith('art_')))db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,1)').run(owner,fixture.k);
      const items=structuredClone(fixtures);
      if(space==='my'){
        const units=[
          {id:'thinq-monitor-27U411A',key:monitor,k:monitor,modelCode:'27U411A',kind:'monitor',category:'모니터',name:'모니터'},
          {id:'thinq-tv-55LX1QKNA',key:tv,k:tv,modelCode:'55LX1QKNA',kind:'tv',category:'TV',name:'TV'}
        ];
        for(const unit of units)items.find(item=>item.k===unit.k).deviceId=unit.id;
        await page.route(/\/api\/(?:my-appliances|thinq\/devices)(?:\?.*)?$/,route=>route.fulfill({json:{source:'thinq',mode:'thinq',devices:units}}));
      }
      const key=space==='dream'?'dotroom':'lg-miniroom.dot.my.thinq';
      await post('save',{key:'lg-miniroom.state',before:null,value:JSON.stringify({schemaVersion:1,revision:1,collection:[monitor,tv],dreamLayout:{},myLayout:{},savedRoutines:[]})});
      await post('save',{key,before:null,value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:items}})});
      await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
        const paint=DotScene.paint;
        DotScene.paint=function(...args){
          if(args[5]?.cat){window.screenFrame=args[5];window.screenPaint={paint,args}}
          return paint.apply(this,args);
        };
      }));
      await page.goto(base+'/editor?space='+space+'&app=thinq&homeAction=overview');
      await page.locator('body.room-overview').waitFor();
      await page.waitForFunction(()=>window.screenFrame?.cat);
      await page.evaluate(async key=>{
        const layout=JSON.parse(roomStorage.getItem(key)),items=layout.layouts.A;
        if(!DotScene.settleOnFurniture('A',items.find(o=>o.id===2),items))throw Error('Monitor must be on the desk');
        roomStorage.setItem(key,JSON.stringify(layout));
        await roomStorage.whenSynced();
      },key);
      await page.reload();
      await page.waitForFunction(()=>window.screenFrame?.cat);
      const tap=id=>tapItem(page,id,key);
      async function sit(screen,seat){
        await tap(screen);
        await page.waitForFunction(({screen,seat})=>screenFrame?.reaction?.itemId===screen&&screenFrame?.rest?.itemId===seat,{screen,seat},{timeout:5000}).catch(async error=>{
          console.error(space,screen,seat,JSON.stringify(await page.evaluate(()=>({frame:window.screenFrame,items:window.screenPaint?.args[3],dialogs:[...document.querySelectorAll('dialog[open]')].map(d=>d.id),title:document.querySelector('#lifeTitle').textContent}))));
          if(process.env.SCREEN_SEAT_SHOTS)await page.screenshot({path:process.env.SCREEN_SEAT_SHOTS+'/debug.png'});
          throw error;
        });
        const pixels=await page.evaluate(seat=>{
          const {paint,args}=screenPaint;
          const [context,room,tone,items,,fx]=args;
          const item=items.find(o=>o.id===seat),loc=DotScene.place(room,tone,item),point=fx.rest.point;
          const reference=document.createElement('canvas');
          reference.width=context.canvas.width;reference.height=context.canvas.height;
          const below=reference.getContext('2d');
          paint(below,room,tone,items,null,{...fx,cat:null,rest:null},...args.slice(6));
          const x=Math.round(point.x)-11,y=Math.round(point.y)-24;
          const actual=context.getImageData(x,y,23,28).data,empty=below.getImageData(x,y,23,28).data;
          let foreground=0,covered=0,armrest=0,cushion=0,under=0;
          for(let j=0;j<28;j++)for(let i=0;i<23;i++){
            const a=x+i-loc.x,b=y+j-loc.y,k=(j*23+i)*4;
            const ink=a>=0&&a<loc.s.w&&b>=0&&b<loc.s.h&&loc.s.pixels[(b*loc.s.w+(item.f?loc.s.w-1-a:a))*4+3]===255;
            const different=actual.slice(k,k+4).some((v,c)=>v!==empty[k+c]);
            if(j>=24&&different)under++;
            // Sample the facing backrest. The desk chair also has a near armrest beside the body.
            const nearArm=seat===3&&a>=40&&a<=45&&b>=41&&b<=46;
            const inFront=seat===3?(a<=27&&b>=30&&b<=49)||nearArm:a<=37&&b>=25&&b<=43;
            if(ink&&inFront){foreground++;if(!different)covered++}
            if(ink&&nearArm)armrest++;
            if(ink&&different&&j>=18&&j<24)cushion++;
          }
          return {anchor:[point.x-loc.x,point.y-loc.y],foreground,covered,armrest,cushion,under};
        },seat);
        assert.deepEqual(pixels.anchor,seat===3?[34,51]:[48,42],'pose meets the measured cushion in this view');
        assert.ok(pixels.foreground>0,JSON.stringify(pixels));
        if(seat===3)assert.ok(pixels.armrest>0,'near armrest is part of the rendered comparison');
        assert.equal(pixels.covered,pixels.foreground,'backrest and near armrest remain in front');
        assert.ok(pixels.cushion>0,'visible body touches the cushion');
        assert.equal(pixels.under,0,'seated pose never extends below the cushion anchor');
        if(process.env.SCREEN_SEAT_SHOTS){
          const detail=await page.evaluate(()=>{
            const [ctx]=screenPaint.args,{x,y}=screenFrame.rest.point;
            const shot=document.createElement('canvas');
            shot.width=240;shot.height=210;
            const brush=shot.getContext('2d');
            brush.imageSmoothingEnabled=false;
            brush.drawImage(ctx.canvas,x-40,y-50,80,70,0,0,240,210);
            return shot.toDataURL().split(',')[1];
          });
          require('node:fs').writeFileSync(process.env.SCREEN_SEAT_SHOTS+'/'+space+'-'+seat+'-detail.png',Buffer.from(detail,'base64'));
        }
      }
      await sit(2,3);
      await sit(4,5);
      await page.evaluate(async key=>{
        const layout=JSON.parse(roomStorage.getItem(key));
        layout.layouts.A.find(o=>o.id===3).turn=0;
        roomStorage.setItem(key,JSON.stringify(layout));
        await roomStorage.whenSynced();
      },key);
      await page.reload();
      await page.waitForFunction(()=>window.screenFrame?.cat);
      await tap(2);
      await page.waitForFunction(()=>screenFrame?.reaction?.itemId===2);
      assert.equal(await page.evaluate(()=>screenFrame.rest),null,'a distant or backward-facing seat is skipped');
      assert.deepEqual(errors,[]);
      await page.close();
      console.log('PASS',space,'monitor and desk chair, TV and sofa, occluded rear pose');
    }
  }finally{db.close();await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
