const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');
const tapItem=require('./support/tap-room-item.cjs');

const tableTargets=[
  ['hub','HMAK4W','AI 홈 허브','art_03a',7,10,10,22],
  ['sensor','TMSTAA4W','센서','art_07a',36,8,29,28],
  ['monitor','27U411A','모니터','art_02a',37,36,50,25]
].map(([slug,modelCode,category,support,x,y,deviceX,deviceY],index)=>({
  id:'unit-'+index,category,modelCode,name:category,k:'catalog:'+slug+':'+modelCode,
  support,x,y,deviceX,deviceY
}));

withServer(async (base,file)=>{
  const browser=await chromium.launch({channel:'chrome'});
  const db=new DatabaseSync(file);db.exec('PRAGMA busy_timeout=5000');
  try{
    for(const [space,width,height] of [['my',360,780],['dream',390,844]]){
      const targets=[...tableTargets,{id:'unit-lamp',category:'조명',modelCode:'GKW-MD082',name:'침대 무드등',
        k:'catalog:light:GKW-MD082',support:space==='my'?'bedside_bamboo':'bedside_steel',x:78,y:18,deviceX:78,deviceY:33}];
      const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
      page.setDefaultTimeout(9000);
      const errors=[];page.on('pageerror',error=>errors.push(error.message));
      await join(page,base,'tabletop-'+space);
      const {user}=await (await page.request.get(base+'/api/members/me')).json();
      const profile=await page.request.post(base+'/api/members/profile-frame',{headers:{'X-Miniroom':'1'},
        data:{owner:user.id,level:1,...(space==='my'?{avatar:'person-buns'}:{character:'cat',avatar:'cat'})}});
      assert.ok(profile.ok());
      await page.route('**/api/my-appliances',route=>route.fulfill({json:{mode:'thinq',devices:targets}}));
      const save=async(key,value)=>{
        const result=await page.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},
          data:{owner:user.id,key,before:null,value:JSON.stringify(value)}});
        assert.ok(result.ok(),await result.text());
      };
      const key=space==='my'?'lg-miniroom.dot.my.thinq':'dotroom';
      const items=targets.flatMap((t,index)=>{
        db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,1)').run(user.id,t.support);
        const id=index*2+1;
        return [
          {id,k:t.support,x:t.x,y:t.y,f:0,e:0},
          {id:id+1,k:t.k,x:t.deviceX,y:t.deviceY,f:0,e:0,...(space==='my'?{deviceId:t.id}:{})}
        ];
      });
      for(const [i,k] of (space==='my'?['clock_oak','clock_station']:['clock_sun','clock_chalet']).entries()){
        db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,1)').run(user.id,k);
        items.push({id:9+i,k,x:i?0:54,y:i?39:0,f:i,turn:i?3:0,e:0});
      }
      await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
        const paint=DotScene.paint;
        DotScene.paint=function(...args){
          if(args[5]?.cat)window.roomFrame=args[5];
          return paint.apply(this,args);
        };
      }));
      await save('lg-miniroom.state',{schemaVersion:1,revision:1,collection:targets.map(t=>t.k),dreamLayout:{},myLayout:{},savedRoutines:[]});
      await save(key,{layoutVersion:1,room:'A',theme:'pink',layouts:{A:items}});
      await page.goto(base+'/editor?space='+space+'&app=thinq');
      await page.locator('body.personal-browse').waitFor();
      await page.locator('#overview').tap();
      await page.locator('#overviewEdit').tap();
      await page.locator('body.personal-edit').waitFor();
      const cdp=await page.context().newCDPSession(page);
      const layout=()=>page.evaluate(key=>JSON.parse(roomStorage.getItem(key)).layouts.A,key);
      const drag=async (id,supportId,offset)=>{
        const coords=await page.evaluate(({key,id,supportId,offset})=>{
          const layout=JSON.parse(roomStorage.getItem(key));
          const {theme}=layout,items=layout.layouts.A;
          const item=items.find(o=>o.id===id),support=items.find(o=>o.id===supportId),size=DotScene.dims(item);
          const from=DotScene.project('A',item.x+size.w/2,item.y+size.d/2,DotScene.elevation('A',item));
          let to;
          if(support){
            const d=DotScene.dims(support);
            const x=support.x+Math.max(1,Math.floor(d.w*.18)),y=support.y+Math.max(1,Math.floor(d.d*.18));
            const top=DotScene.topElevation('A',support);
            to=DotScene.project('A',x,y,top);
            // The ground-plane projection would land behind the furniture.
            const floorAt=DotScene.project('A',x,y,0);
            if(floorAt[1]-to[1]<=Math.min(x-support.x,y-support.y)*2)throw Error('Test needs a raised target');
          }else to=DotScene.project('A',item.x+size.w/2+offset[0],item.y+size.d/2+offset[1],DotScene.elevation('A',item));
          const scene=document.querySelector('#scene'),rect=scene.getBoundingClientRect(),scale=rect.width/scene.width;
          const spot=DotScene.place('A',theme,item),order=DotScene.sorted('A',items);
          for(let y=spot.y;y<spot.y+spot.s.h;y++)for(let x=spot.x;x<spot.x+spot.s.w;x++){
            if(DotScene.hits('A',theme,order,x+.5,y+.5)[0]?.id!==id)continue;
            return {x:rect.left+(x+.5)*scale,y:rect.top+(y+.5)*scale,
              dx:(to[0]-from[0])*scale,dy:(to[1]-from[1])*scale};
          }
          throw Error('No visible pixel for product '+id);
        },{key,id,supportId,offset});
        const point=t=>({id:1,x:coords.x+t*coords.dx,y:coords.y+t*coords.dy});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(0)]});
        for(let step=1;step<=12;step++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(step/12)]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await page.evaluate(()=>roomStorage.whenSynced());
      };

      for(let id=1;id<=7;id+=2){
        await drag(id+1,id);
        const placed=(await layout()).find(o=>o.id===id+1);
        assert.ok(placed.e>0,space+' '+placed.k+' on its visible tabletop '+JSON.stringify(placed));
      }
      const checkTops=()=>page.evaluate(key=>{
        const items=JSON.parse(roomStorage.getItem(key)).layouts.A,order=DotScene.sorted('A',items);
        return [1,3,5,7].every(id=>{
          const support=items.find(o=>o.id===id),device=items.find(o=>o.id===id+1);
          return DotScene.restingOn('A',support,items).includes(device)&&
            order.indexOf(support)<order.indexOf(device)&&!DotScene.placementBlocker(device,items,'A')&&
            Math.abs(DotScene.elevation('A',device)-DotScene.topElevation('A',support))<.01;
        });
      },key);
      assert.equal(await checkTops(),true);
      const before=await layout(),hub=before.find(o=>o.id===2);
      await drag(1,null,[0,5]);
      const moved=(await layout()).find(o=>o.id===2);
      assert.equal(moved.y,hub.y+5);
      assert.equal(moved.e,hub.e);
      const mood=(await layout()).find(o=>o.id===8);
      const table=(await layout()).find(o=>o.id===7);
      assert.deepEqual([mood.x-table.x,mood.y-table.y],[3,2]);
      await drag(7,null,[0,5]);
      assert.equal((await layout()).find(o=>o.id===8).y,mood.y+5);
      await page.locator('#overviewEdit').tap();
      await page.locator('body:not(.personal-edit)').waitFor();
      const saved=await layout();
      await page.reload();
      await page.locator('body.room-overview.personal-browse #view[data-zoom]').waitFor();
      assert.deepEqual(await layout(),saved);
      assert.equal(await checkTops(),true);
      for(const lit of [true,false]){
        await tapItem(page,8,key);
        await page.waitForFunction(lit=>window.roomFrame.litLamps.has(8)===lit,lit);
      }
      await page.locator('body.room-overview #overview').tap();
      await page.locator('body.personal-browse:not(.room-overview)').waitFor();
      await tapItem(page,8,key);
      await page.locator('#living[data-panel=product]').waitFor();
      for(const [label,lit] of [['조명 켜기',true],['조명 끄기',false]]){
        await page.locator('#lifeActions').getByRole('button',{name:label,exact:true}).tap();
        await page.waitForFunction(lit=>window.roomFrame.litLamps.has(8)===lit,lit);
      }
      assert.equal(await page.evaluate(()=>DotScene.isHuman()),space==='my');
      for(const id of [9,10]){
        const before=await page.evaluate(()=>window.roomFrame.cat);
        await tapItem(page,id,key);
        await page.waitForFunction(id=>window.roomFrame?.reaction?.kind==='clock'&&window.roomFrame.reaction.itemId===id,id);
        const pose=await page.evaluate(()=>({at:roomFrame.cat,away:roomFrame.facingAway,left:roomFrame.facingLeft}));
        assert.ok(pose.away&&pose.left===(id===10),JSON.stringify(pose));
        assert.ok(Math.hypot(pose.at.gx-before.gx,pose.at.gy-before.gy)>1,'walk to clock');
        assert.ok((id===9?pose.at.gy:pose.at.gx)<=14,'close to wall');
        assert.deepEqual(await layout(),saved);
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
    console.log('PASS mobile My/Dream: tabletop drag, move and reload, bedside light on/off, walk to both clock walls');
  }finally{db.close();await browser.close()}
}).catch(error=>{console.error(error);process.exitCode=1});
