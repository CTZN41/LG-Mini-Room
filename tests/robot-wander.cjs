const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const tapItem=require('./support/tap-room-item.cjs');

withServer(async(base,file)=>{
  const browser=await chromium.launch({channel:'chrome'}),db=new DatabaseSync(file);
  try{
    for(const [width,height] of [[320,568],[390,844]]){
      const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});
      page.setDefaultTimeout(9000);
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await join(page,base,'robot-wander-'+width);
      const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
      const post=async(path,data)=>{
        const result=await page.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data:{owner,...data}});
        assert.ok(result.ok(),await result.text());
      };
      // One deck with a staircase and an appliance across the cleaner's first lane.
      const corner=width===390;
      if(corner)await page.route('**/dot-editor.js',async route=>{
        const response=await route.fetch();
        const code=await response.text();
        // Fix the return frame, so a random cleaning route cannot miss the blocked dock.
        const fixture=`window.blockCleanerDock=()=>{
          const run=wanders.get(1),now=performance.now(),loft=M.loftOf(room());
          const dock=robotBody(run.home,run.home.x,run.home.y,M.heading(run.home));
          const blocker=floorPoint(dock.x+12,dock.y+6,loft.z);
          if(!robotOverlapsCharacter(dock,blocker))throw Error('The fixture must block the dock');
          standing=blocker;lastCat=blocker;walking=false;start=null;resting=null;reaction=null;
          run.body=robotBody(run.home,dock.x+35,dock.y+8,1);
          if(!robotFree(run.home,run.body.x,run.body.y,1))throw Error('The fixture must start on an open tile');
          run.leftDock=true;run.until=now;run.next=now;run.leg=null;
          return {x:blocker.gx,y:blocker.gy,z:blocker.gz};
        };\n`;
        await route.fulfill({response,body:code.replace('  function startCleaning(',fixture+'  function startCleaning(')});
      });
      db.prepare('INSERT INTO room_lofts VALUES(?,?,?,?)').run(owner,'A',corner?'[[1,0]]':'[[0,0]]',
        corner?'{"x":110,"y":62,"dir":"front"}':'{"x":24,"y":62,"dir":"front"}');
      const robot='catalog:robot:'+(corner?'B72WW':'B95AWBH'),humidifier='catalog:humid:HY705RWUA';
      for(const k of [robot,humidifier])await post('dream-photo',{ticket:randomUUID(),code:k.split(':')[2],key:k});
      const cleaner={id:1,k:robot,x:corner?62:22,y:corner?0:10,turn:0,f:0,e:0,lv:2};
      const humid={id:2,k:humidifier,x:corner?107:42,y:corner?13:36,turn:0,f:0,e:0,lv:2};
      const layout={layoutVersion:1,room:'A',theme:'pink',layouts:{A:[cleaner,humid]}};
      await post('save',{key:'dotroom',before:null,value:JSON.stringify(layout)});
      await page.clock.install();
      await page.goto(base+'/editor?space=dream&app=thinq');
      await page.locator('#view:not([aria-busy])').waitFor();
      await page.evaluate(()=>{
        const paint=DotScene.paint;
        window.samples=[];window.left=false;
        DotScene.paint=function(ctx,r,t,objects,selected,fx,...options){
          if(fx){
            window.frame=fx;
            const moving=fx.movingUnits.get(1);
            if(moving){
              window.left=true;
              const loc=DotScene.place(r,t,moving),cat=fx.cat,loft=DotScene.loftOf(r);
              let overlap=false;
              if(Math.abs((cat.gz||0)-loft.z)<=8){
                for(let j=0;j<loc.s.h&&!overlap;j++)for(let i=0;i<loc.s.w;i++){
                  if(Math.abs(loc.x+i-cat.x)>10||loc.y+j<cat.y-22||loc.y+j>cat.y+2)continue;
                  const pixel=moving.f?loc.s.w-1-i:i;
                  if(loc.s.pixels[(j*loc.s.w+pixel)*4+3]>10){overlap=true;break}
                }
              }
              samples.push({xy:[moving.x,moving.y],deck:DotScene.fitsLoft(r,moving),inset:DotScene.fitsLoft(r,moving,moving.x,moving.y,3),
                overlap,other:fx.reaction?.itemId===2});
            }
          }
          return paint.call(this,ctx,r,t,objects,selected,fx,...options);
        };
      });
      await tapItem(page,1,'dotroom');
      await page.clock.runFor(450);
      await page.waitForFunction(()=>left);
      assert.equal(await page.locator('#robotCleaning').count(),0);
      await tapItem(page,2,'dotroom');
      await page.clock.runFor(6500);
      const samples=await page.evaluate(()=>window.samples);
      assert.ok(samples.some(f=>f.other),'the humidifier interaction runs while the cleaner moves');
      const firstInset=samples.findIndex(f=>f.inset);
      assert.ok(firstInset>=0,'the corner dock can reach a safe inner lane');
      assert.ok(samples.every(f=>f.deck&&!f.overlap),'the moving robot stays on the deck and clear of the character');
      assert.ok(samples.slice(firstInset).every(f=>f.inset),'the robot stays clear of the railing after leaving the corner');
      assert.ok(new Set(samples.map(f=>f.xy.join(','))).size>=4,'the robot visits several locations');

      await page.clock.fastForward(108000);
      await page.waitForFunction(()=>frame?.movingUnits.has(1));
      await page.clock.fastForward(6500);
      for(let i=0;i<18&&await page.evaluate(()=>frame?.movingUnits.has(1));i++)await page.clock.fastForward(2500);
      assert.equal(await page.evaluate(()=>frame?.movingUnits.has(1)),false,'returns after two minutes');
      if(corner){
        await tapItem(page,1,'dotroom');
        const blocked=await page.evaluate(()=>blockCleanerDock());
        await page.clock.runFor(1500);
        const moved=await page.evaluate(()=>({x:frame.cat.gx,y:frame.cat.gy,z:frame.cat.gz}));
        assert.equal(moved.z,blocked.z,'the character stays on the loft while yielding');
        const sidestep=Math.hypot(moved.x-blocked.x,moved.y-blocked.y);
        assert.ok(sidestep>0&&sidestep<=20,'the character clears the dock with a short sidestep');
        for(let i=0;i<15&&await page.evaluate(()=>frame?.movingUnits.has(1));i++)await page.clock.fastForward(1500);
        assert.equal(await page.evaluate(()=>frame?.movingUnits.has(1)),false,'returns to the formerly blocked dock');
        assert.ok((await page.evaluate(()=>samples)).every(f=>f.deck&&!f.overlap));
      }
      const saved=await page.evaluate(()=>JSON.parse(roomStorage.getItem('dotroom')).layouts.A);
      assert.deepEqual(saved,[cleaner,humid],'cleaning never edits the saved placement');
      assert.deepEqual(errors,[]);
      console.log('PASS',width,height,'loft cleaner, guard rail, no overlap, simultaneous appliance interaction, two-minute round');
      await page.close();
    }
  }finally{db.close();await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
