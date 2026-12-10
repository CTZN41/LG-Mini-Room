const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const withServer = require('./member-server.cjs');
const tapItem = require('./support/tap-room-item.cjs');

const groups = [
  [['tv','TV','55LX1QKNA','tv'],['fridge','냉장고','M876GBC472','fridge'],['stick','무선청소기','A727TA','vacuum']],
  [['purifier','공기청정기','AS065CWHA','purifier'],['robot','로봇청소기','R560BL1','robot_vacuum'],['ac','에어컨','FQ16ET4HSN','air']],
  [['monitor','모니터','27U411A','monitor'],['humid','가습기','AW141YBW','humidifier'],['dehumid','제습기','DQ203PCCA','dehumidifier']],
  [['washer','세탁기','WL2521WDUR','washer'],['dryer','건조기','RD20WNR','washer'],['hub','AI 홈 허브','HMAK4W','inspect']]
];
const positions = [[15,12],[4,54],[78,8]];

withServer(async base => {
  const browser = await chromium.launch({channel:'chrome'});
  const deployed = process.env.CHECK_DEPLOYED_ART ? await browser.newContext() : null;
  try {
    for(const space of ['my','dream']){
      const layoutKey=space==='dream'?'dotroom':'lg-miniroom.dot.my.thinq';
      for(const [index,products] of groups.entries()){
        const viewport = index ? {width:360,height:780} : {width:390,height:844};
        const page = await browser.newPage({viewport,isMobile:true,hasTouch:true,reducedMotion:!index||(space==='dream'&&index===1)?'no-preference':'reduce'});
        if(deployed){
          for(const file of ['dot-scene.js','dot-editor.js']){
            const response = await deployed.request.get('https://54.116.181.56/'+file);
            assert.ok(response.ok());
            const source = await response.body();
            await page.route(new RegExp('/'+file.replace('.','\\.')+'(?:\\?.*)?$'),route=>route.fulfill({contentType:'text/javascript',body:source}));
          }
        }
        const errors = [];
        page.on('pageerror',error=>errors.push(error.message));
        const post = (path,data)=>page.request.post(base+'/api/members/'+path,{headers:{'X-Miniroom':'1'},data});
        const join = await post('join',{username:space+'-actor-'+index,name:'테스트',nickname:'체험',password:'123456',completedIntro:true});
        assert.equal(join.status(),201);
        const {id:owner} = await join.json();
        for(const [, , code] of products){
          const result=await page.request.get(base+'/api/catalog/scan?code='+encodeURIComponent(code));
          assert.equal((await result.json()).model,code);
        }
        const items = products.map(([slug,,code],i)=>({id:i+1,k:slug==='washer'?'washer_wl2521wdur':'catalog:'+slug+':'+code,...(space==='my'?{deviceId:'unit-'+i}:{}),
          x:positions[i][0],y:positions[i][1],e:0,f:0}));
        if(space==='dream'){
          const power={};
          const screen=products.findIndex(product=>['tv','monitor'].includes(product[3]));
          if(screen>=0)power[items[screen].k+'#'+items[screen].id]=false;
          const air=products.findIndex(product=>product[3]==='air');
          if(air>=0)power[items[air].k+'#'+items[air].id]=true;
          const result=await post('save',{owner,key:'lg-miniroom.state',before:null,value:JSON.stringify({
            schemaVersion:1,revision:1,collection:items.map(item=>item.k),dreamLayout:{},myLayout:{},savedRoutines:[],
            appliancePower:{dream:power}})});
          assert.ok(result.ok(),await result.text());
        }
        await page.route('**/api/my-appliances',route=>route.fulfill({json:{mode:'thinq',
          devices:products.map(([,category,modelCode],i)=>({id:'unit-'+i,category,modelCode,name:category}))}}));
        assert.ok((await post('save',{owner,key:layoutKey,before:null,
          value:JSON.stringify({layoutVersion:1,room:'A',theme:'pink',woodRooms:['A'],layouts:{A:items}})})).ok());
        await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
          if(typeof DotScene==='undefined')return;
          const paint=DotScene.paint;
          DotScene.paint=function(...args){
            if(args[5]?.cat){window.observed=args[5];if(args[5].walking)window.walked=true}
            return paint.apply(this,args);
          };
        }));
        for(const avatar of index===1?['cat','rabbit','woman','neutral']:['man']){
          const animal=['cat','rabbit'].includes(avatar);
          assert.ok((await post('profile-frame',{owner,level:1,avatar:animal?'cat':avatar,...(animal?{character:avatar}:{})})).ok());
          await page.goto(base+'/editor?space='+space+'&app=thinq');
          await page.waitForFunction(()=>window.observed?.cat);
          await page.locator('#overview').tap();
          for(const [i,product] of products.entries()){
            const kind=product[3], id=items[i].id;
            await tapItem(page,id,layoutKey);
            if(space==='dream'&&['tv','monitor'].includes(kind)){
              assert.equal(await page.evaluate(()=>observed.tv),id);
              assert.equal(await page.locator('#lifeDetail').textContent(),'켜짐');
            }
            await page.waitForFunction(({id,kind})=>window.observed.reaction?.itemId===id&&observed.reaction.kind===kind,{id,kind},{timeout:8000});
            const state=await page.evaluate(()=>({human:DotScene.isHuman(),direct:observed.actorTap,tv:observed.tv,perch:observed.reaction.perchPose,dryer:observed.reaction.dryer}));
            assert.equal(state.human,!animal);
            assert.equal(state.direct,true);
            if(kind==='washer')assert.equal(state.dryer,product[0]==='dryer');
            if(kind==='tv')assert.equal(state.tv,id);
            if(kind==='purifier')assert.equal(Boolean(state.perch),avatar==='cat');
            if(!index){
              await page.waitForFunction(()=>observed.reaction.once===1);
              if(process.env.PET_SHOTS)await page.screenshot({path:process.env.PET_SHOTS+'/'+space+'-'+kind+'.png'});
            }
          }
          if(index===1&&space==='dream'){
            await page.waitForFunction(()=>!observed.reaction&&!observed.appliances?.[3]);
          }
          if(!index||index===2){
            if(space==='dream')await page.evaluate(async key=>{
              const {setRoomPower}=await import('/state.js');
              setRoomPower('dream',[[key,true]]);
            },items[0].k+'#'+items[0].id);
            // A second tap while the actor is still walking must select the new appliance.
            await tapItem(page,1,layoutKey);
            await tapItem(page,2,layoutKey);
            await page.waitForFunction(kind=>observed.reaction?.kind===kind,products[1][3]);
            const screen=await page.evaluate(()=>({tv:observed.tv,effect:observed.appliances?.[1]}));
            assert.equal(screen.tv,undefined);
            if(space==='dream')assert.equal(screen.effect,undefined);
          }
          if(!index)assert.equal(await page.evaluate(()=>window.walked),true);
          console.log('PASS',space,viewport.width+'×'+viewport.height,avatar,products.map(x=>x[3]).join(', '));
        }
        assert.deepEqual(errors,[]);
        await page.close();
      }
    }
  } finally { await browser.close() }
}).catch(error=>{console.error(error);process.exitCode=1});
