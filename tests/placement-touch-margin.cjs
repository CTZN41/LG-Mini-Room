const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const units=[['stick','A727TA','무선청소기'],['robot','R560BL1','로봇청소기'],['tv','55LX1QKNA','TV']].map(([family,modelCode,category])=>
  ({id:family,category,modelCode,name:category,k:'catalog:'+family+':'+modelCode}));

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const space of ['dream','my']){
      const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
      await join(p,base,'margin-'+space);
      await p.route('**/api/my-appliances',r=>r.fulfill({json:{mode:'thinq',devices:units}}));
      const owner=(await (await p.request.get(base+'/api/members/me')).json()).user.id;
      const save=async(key,data)=>assert.equal((await p.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},data:{owner,key,before:null,value:JSON.stringify(data)}})).status(),200);
      const key=space==='my'?'lg-miniroom.dot.my.thinq':'dotroom';
      await save(space==='my'?'lg-miniroom.state.thinq':'lg-miniroom.state',{schemaVersion:1,revision:1,collection:units.map(u=>u.k),dreamLayout:{},myLayout:{},savedRoutines:[]});
      const layout=[
        {id:1,k:units[0].k,x:24,y:21,f:0,e:0,deviceId:space==='my'?'stick':undefined},
        {id:2,k:units[1].k,x:69,y:20,f:0,e:0,deviceId:space==='my'?'robot':undefined},
        {id:3,k:'nightstand',x:46,y:30,f:0,e:0},
        {id:4,k:units[2].k,x:5,y:4,f:0,e:0,deviceId:space==='my'?'tv':undefined}
      ];
      await save(key,{layoutVersion:1,room:'A',theme:'pink',layouts:{A:layout}});
      await p.goto(base+'/editor?space='+space+'&app=thinq');
      await p.locator('body.personal-browse').waitFor();
      await p.locator('#overview').tap();await p.locator('#overviewEdit').tap();
      await p.locator('body.personal-edit').waitFor();
      const touch=await p.context().newCDPSession(p);
      const send=(type,points)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints:points});
      async function coords(id,side,margin){
        return p.evaluate(({key,id,side,margin})=>{
          const objects=JSON.parse(roomStorage.getItem(key)).layouts.A;
          const item=objects.find(o=>o.id===id),box=DotScene.place('A','pink',item);
          const canvas=document.querySelector('#scene'),r=canvas.getBoundingClientRect(),k=r.width/canvas.width;
          const ordered=DotScene.sorted('A',objects);
          // Locate the visible silhouette in actual sprite rows, independently of nearbyTarget.
          for(let y=1;y<box.s.h;y++){
            const row=box.y+y+.5;
            for(let i=0;i<box.s.w;i++){
              const x=box.x+(side>0?box.s.w-1-i:i);
              if(DotScene.hits('A','pink',ordered,x+.5,row)[0]?.id!==id)continue;
              const edge=x+(side>0?1:0),px=r.left+edge*k+side*margin,py=r.top+row*k;
              if(document.elementFromPoint(px,py)?.id!=='view')break;
              const nativeX=(px-r.left)/k;
              if(DotScene.hits('A','pink',ordered,nativeX,row).length)break;
              // Exclude a protrusion in another row, or a closer neighbouring object.
              let clear=true;
              for(let dy=-Math.ceil(9/k);dy<=Math.ceil(9/k)&&clear;dy++)
                for(let dx=-Math.ceil(9/k);dx<=Math.ceil(9/k);dx++){
                  const nx=Math.floor(nativeX)+dx,ny=Math.floor(row)+dy;
                  const dist=k*Math.hypot(Math.max(0,Math.abs(nativeX-nx-.5)-.5),Math.max(0,Math.abs(row-ny-.5)-.5));
                  if(dist>=margin-.15)continue;
                  if(DotScene.hits('A','pink',ordered,nx+.5,ny+.5).length){clear=false;break}
                }
              if(clear)return {x:px,y:py,k};
              break;
            }
          }
          throw Error('No unobstructed edge for fixture '+id+' at '+margin+' CSS px');
        },{key,id,side,margin});
      }
      const items=()=>p.evaluate(key=>JSON.parse(roomStorage.getItem(key)).layouts.A,key);
      const left=()=>p.locator('#scene').evaluate(el=>el.getBoundingClientRect().left);
      const zoom=()=>p.locator('#view').getAttribute('data-zoom');
      async function drag(at,dx,dy){
        await send('touchStart',[{x:at.x,y:at.y}]);
        await send('touchMove',[{x:at.x+dx/2,y:at.y+dy/2}]);
        await send('touchMove',[{x:at.x+dx,y:at.y+dy}]);
        await send('touchEnd',[]);
        await p.evaluate(()=>roomStorage.whenSynced());
      }
      async function checkGrab(){
        const at=await coords(1,-1,6.5);
        const before=await items();await drag(at,12*at.k,6*at.k);
        const after=await items();
        assert.deepEqual(after.map(o=>[o.x,o.y]),before.map(o=>[o.x+(o.id===1?6:0),o.y]),'edge grab follows relative delta');
        await p.locator('#undo').tap();await p.evaluate(()=>roomStorage.whenSynced());
        for(const [id,side] of [[2,-1],[3,1]]){
          const point=await coords(id,side,3);
          await p.touchscreen.tap(point.x,point.y);
          const expected=id===2?/로봇청소기/:/협탁/;
          assert.match(await p.locator('#name').textContent(),expected);
        }
      }
      const overlap=await p.evaluate(({key,units})=>{
        const objects=DotScene.sorted('A',JSON.parse(roomStorage.getItem(key)).layouts.A);
        const canvas=document.querySelector('#scene'),rect=canvas.getBoundingClientRect(),scale=rect.width/canvas.width;
        for(const item of objects){
          const box=DotScene.place('A','pink',item);
          for(let y=2;y<box.s.h-2;y++)for(let x=2;x<box.s.w-2;x++){
            const nx=box.x+x+.5,ny=box.y+y+.5;
            const stack=DotScene.hits('A','pink',objects,nx,ny);
            if(stack.length<2||![[1,1],[-1,-1],[1,-1],[-1,1]].every(([dx,dy])=>
              DotScene.hits('A','pink',objects,nx+dx,ny+dy)[0]===stack[0]))continue;
            const front=stack[0],product=DotScene.products[front.k];
            const name=front.deviceId?ProductCatalog.unitTitle(units.find(u=>u.id===front.deviceId),product):ProductCatalog.listTitle(front.k,product.n);
            return {x:rect.left+nx*scale,y:rect.top+ny*scale,name};
          }
        }
        return null;
      },{key,units});
      assert.ok(overlap,'fixture includes visibly overlapping products');
      await p.touchscreen.tap(overlap.x,overlap.y);
      const selectedName=await p.locator('#name').textContent();
      assert.ok(selectedName.includes(overlap.name),selectedName+' expected '+overlap.name);
      await checkGrab();
      const startZoom=await zoom();
      const v=await p.locator('#view').boundingBox(),x=v.x+v.width/2,y=v.y+v.height/2;
      async function pinch(from,to){
        const points=d=>[{id:1,x:x-d,y},{id:2,x:x+d,y}];
        await send('touchStart',points(from));await send('touchMove',points(to));await send('touchEnd',[]);
      }
      await pinch(44,68);assert.ok(Number(await zoom())>Number(startZoom));
      await checkGrab();
      const clear=await coords(1,-1,12),snapshot=await items(),startLeft=await left();
      await drag(clear,-25,0);assert.deepEqual(await items(),snapshot);assert.ok(Math.abs(await left()-startLeft)>5,'empty drag pans');
      await pinch(68,44);assert.ok(Math.abs(Number(await zoom())-Number(startZoom))<.02);
      await checkGrab();
      await p.reload();await p.locator('body.personal-browse').waitFor();
      await p.waitForFunction(key=>JSON.parse(roomStorage.getItem(key)).layouts.A.every(o=>DotScene.products[o.k])&&document.querySelector('#scene').width>300,key);
      const tvPoint=await p.evaluate(key=>{
        const ordered=DotScene.sorted('A',JSON.parse(roomStorage.getItem(key)).layouts.A);
        const tv=ordered.find(o=>o.id===4),q=DotScene.place('A','pink',tv);
        const cv=document.querySelector('#scene'),r=cv.getBoundingClientRect(),k=r.width/cv.width;
        for(let y=2;y<q.s.h-2;y++)for(let x=2;x<q.s.w-2;x++){
          if([[0,0],[2,2],[-2,-2]].every(([dx,dy])=>DotScene.hits('A','pink',ordered,q.x+x+dx,q.y+y+dy)[0]===tv)){
            return {x:r.left+(q.x+x)*k,y:r.top+(q.y+y)*k};
          }
        }
        throw Error('TV not visible');
      },key);
      await p.evaluate(()=>{
        const paint=DotScene.paint;
        DotScene.paint=(...args)=>{if(args[5]?.walking)window.sawCatWalk=true;return paint(...args)};
      });
      await p.touchscreen.tap(tvPoint.x,tvPoint.y);
      await p.waitForFunction(()=>window.sawCatWalk);
      console.log('PASS',space,'6.5 CSS px stick drag; robot/nightstand gap; pinch in/out; 12 px empty drag pans');
      await p.close();
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
