const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const {login}=require('./support/robot-room.cjs');
const tapItem=require('./support/tap-room-item.cjs');
const dock='catalog:robot:B95AWBH';

async function check(browser,base,width,height){
  const p=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
  p.setDefaultTimeout(6500);

  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await login(p,base,'corner-'+width,'dream');
  const owner=(await (await p.request.get(base+'/api/members/me')).json()).user.id;
  for(const key of [dock,'catalog:robot:R585WKA','catalog:humid:HY705RWUA']){
    const response=await p.request.post(base+'/api/members/dream-photo',{headers:{'X-Miniroom':'1'},data:{
      owner,key,code:key.split(':')[2],ticket:randomUUID()
    }});
    assert.ok(response.ok(),await response.text());
  }
  async function arrange(items){
    const before=await p.evaluate(()=>roomStorage.getItem('dotroom'));
    const value=JSON.stringify({layoutVersion:1,room:'A',theme:'pink',layouts:{A:items}});
    const response=await p.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},data:{owner,key:'dotroom',before,value}});
    assert.ok(response.ok(),await response.text());
    await p.reload();
    await p.locator('#view:not([aria-busy])').waitFor();
    await p.locator('#overview').tap();
    await p.locator('#overviewEdit').tap();
  }
  await p.reload();
  await p.locator('#view:not([aria-busy])').waitFor();
  for(const turn of [0,1,2,3]){
    const room='A';
    const {W,D}=await p.evaluate(()=>DotScene.roomData('A'));
    const x=W-8,y=D-8;
    const items=[
      {id:1,k:dock,x,y,turn,f:turn%2,e:0},
      {id:2,k:'catalog:robot:R585WKA',x:x-13,y,turn:0,f:0,e:0},
      {id:3,k:'catalog:humid:HY705RWUA',x:x-8,y:y-19,turn:0,f:0,e:0}
    ];
    await arrange(items);
    await p.locator('#overviewEdit').tap();await p.locator('#overview').tap();
    await p.locator('body.personal-browse:not(.room-overview) #view:not([aria-busy])').waitFor();
    const saved=await p.evaluate(()=>roomStorage.getItem('dotroom'));
    await p.evaluate(()=>{
      const draw=DotScene.paint;
      const buffers=Array.from({length:3},()=>{
        const c=document.createElement('canvas');c.width=c.height=40;return c.getContext('2d',{willReadFrequently:true});
      });
      window.measures=[];
      DotScene.paint=function(ctx,r,t,objects,selected,fx,...rest){
        if(fx&&(fx.reaction?.itemId===1||fx.walking)){
          const samples=buffers.map((buf,i)=>{
            buf.setTransform(1,0,0,1,20-Math.round(fx.cat.x),28-Math.round(fx.cat.y));
            draw(buf,r,t,i===1?objects:[],null,i===2?fx:null,...rest);
            return new Uint32Array(buf.getImageData(0,0,40,40).data.buffer);
          });
          const [bg,furniture,cat]=samples;
          const overlap=cat.reduce((n,v,i)=>n+Number(v!==bg[i]&&furniture[i]!==bg[i]),0);
          measures.push({overlap,walk:fx.walking,progress:fx.reaction?.progress});
        }
        return draw.apply(this,arguments);
      };
    });
    await tapItem(p,1,'dotroom');
    await p.waitForFunction(()=>measures.length>0);
    await p.waitForFunction(()=>measures.some(f=>!f.walk&&f.progress>.3));
    const frames=await p.evaluate(()=>measures);
    const settled=frames.filter(f=>!f.walk);
    assert.equal(Math.max(...settled.map(f=>f.overlap)),0,room+' '+turn+' settled silhouette');
    const walking=frames.filter(f=>f.walk);
    assert.ok(walking.length);
    assert.equal(Math.max(...walking.map(f=>f.overlap)),0,room+' '+turn+' approach');
    assert.equal(await p.locator('#robotCleaning').count(),0);
    assert.equal(await p.evaluate(()=>roomStorage.getItem('dotroom')),saved);
  }
  await arrange([{id:1,k:dock,x:24,y:39,turn:0,f:0,e:0}]);
  await p.evaluate(()=>{
    const draw=DotScene.paint;
    DotScene.paint=function(...args){
      if(args[5]?.cat)window.idleCat=args[5].cat;
      return draw(...args);
    };
  });
  await p.locator('#overviewEdit').tap();
  await p.waitForFunction(()=>window.idleCat);
  assert.ok(await p.evaluate(()=>{
    const {room,theme,layouts}=JSON.parse(roomStorage.getItem('dotroom')),o=layouts[room][0];
    const q=DotScene.place(room,theme,o),cat=window.idleCat;
    for(let y=0;y<q.s.h;y++)for(let x=0;x<q.s.w;x++){
      if(q.s.pixels[(y*q.s.w+x)*4+3]&&Math.abs(q.x+x-cat.x)<=15&&q.y+y>=cat.y-25&&q.y+y<=cat.y+2)return false;
    }
    return true;
  }),'idle cat overlaps dock after placement');
  assert.deepEqual(errors,[]);await p.context().close();console.log('PASS corner robot',width,height,'four headings, fixed dock, neighbours, tap and cleaning');
}
withServer(async base=>{const b=await chromium.launch({channel:'chrome'});try{
  await check(b,base,390,844);await check(b,base,320,568);
}finally{await b.close()}}).catch(e=>{console.error(e);process.exitCode=1});
