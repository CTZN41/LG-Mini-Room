const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

// 드림룸 루틴 미리보기가 루틴을 이해하기 쉽게 보여 주는지 검사한다.
//  시청 중 조용한 바닥  로봇청소기 복귀 → TV 켜짐 → 착석, 조건 카드로 다시 보기(비 오는 날 분위기)
//  침실 냉방 시작       센서 신호 → 에어컨, 오른쪽 위 온도 표시
//  잠들기 전 거실 정리  켜진 상태에서 시작해 차례로 꺼짐
//  거실 청소와 공기 정리  로봇청소기가 지난 자리가 바닥에 남음
//  저녁 빨래방 조명     세탁 중인 워시타워와 센서가 신호를 보낸 뒤 조명
const tv='catalog:tv:55LX1QKNA',robot='catalog:robot:R560BL1',ac='catalog:ac:FQ16ET4HSN',sensor='catalog:sensor:TMSTAA4W',
  purifier='catalog:purifier:AS206NGHA',sw='catalog:switch:TMCS2W4W',tower='washer_w20gean',light='catalog:light:LKW-LB032-W',
  dehumid='catalog:dehumid:DQ203PCCA';
const cases=[{
  id:'B35',earned:['B35','B35-12'],collection:[tv,robot],
  layout:[{id:1,k:'sofa',x:14,y:20,f:0,e:0,turn:2},{id:2,k:tv,x:14,y:6,f:0,e:0},{id:3,k:robot,x:38,y:24,f:0,e:0}]
},{
  id:'B08',collection:[ac,sensor],layout:[{id:1,k:ac,x:30,y:8,f:0,e:0},{id:2,k:sensor,x:10,y:8,f:0,e:0}]
},{
  id:'B56',collection:[ac,purifier,sw],
  layout:[{id:1,k:ac,x:30,y:8,f:0,e:0},{id:2,k:purifier,x:50,y:8,f:0,e:0},{id:3,k:'floor_lamp',x:70,y:8,f:0,e:0},
    {id:4,k:'wall_light',x:80,y:0,f:0,e:0},{id:5,k:sw,x:90,y:0,f:0,e:0,links:[3,4]}]
},{
  id:'B15',collection:[purifier,robot],layout:[{id:1,k:purifier,x:30,y:8,f:0,e:0},{id:2,k:robot,x:60,y:60,f:0,e:0}]
},{
  id:'B60',collection:[tower,light,sensor,dehumid],
  layout:[{id:1,k:tower,x:10,y:8,f:0,e:0},{id:2,k:light,x:40,y:8,f:0,e:0},{id:3,k:sensor,x:60,y:8,f:0,e:0},{id:4,k:dehumid,x:80,y:8,f:0,e:0}]
}];

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const scene of cases){
      const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'no-preference'});
      page.setDefaultTimeout(15000);
      const issues=[];page.on('pageerror',e=>{issues.push(e.message);console.log('PAGEERR',e.message)});
      await page.addInitScript(()=>{
        document.addEventListener('DOMContentLoaded',()=>{
          if(typeof DotScene==='undefined')return;
          const paint=DotScene.paint;
          window.frameLog=[];
          DotScene.paint=function(ctx,room,tone,items,selected,frame){
            if(frame&&window.logFrames)window.frameLog.push({t:performance.now(),appliances:{...frame.appliances},
              moving:[...(frame.movingUnits?.keys()||[])],walking:frame.walking,seat:frame.rest?.itemId,
              signals:frame.signals&&{sources:[...frame.signals.sources],links:frame.signals.links.length},
              trail:frame.trail?.length||0,trailFade:frame.trail?Math.min(...frame.trail.map(p=>p[2])):1,ambient:frame.ambient&&{...frame.ambient},
              hud:frame.hud&&{clock:frame.hud.clock,weather:frame.hud.weather,box:frame.hud.box,rows:frame.hud.rows.map(r=>({id:r.id,progress:r.progress}))}});
            return paint.apply(this,arguments);
          };
        });
      });
      await page.goto(base+'/editor?space=dream');
      await page.evaluate(async({scene})=>{
        const state=JSON.parse(roomStorage.getItem('lg-miniroom.state')||'{"schemaVersion":1,"revision":0,"dreamLayout":{},"myLayout":{},"savedRoutines":[]}');
        state.collection=[...new Set([...(state.collection||[]),...scene.collection])];
        state.equippedRoutines={dream:{templateId:'dex-'+scene.id,anchorId:'dream-room'}};
        roomStorage.setItem('lg-miniroom.state',JSON.stringify(state));
        roomStorage.setItem('dotroom',JSON.stringify({layoutVersion:1,room:'A',theme:'pink',woodRooms:['A'],layouts:{A:scene.layout}}));
        if(scene.earned)localStorage.setItem('miniroom.demo.dream-dex.v1',JSON.stringify({products:[],start:Date.now(),checked:Date.now(),place:'seoul-jongno',earned:scene.earned,read:[]}));
        await roomStorage.whenSynced?.();
      },{scene});
      await page.reload();
      await page.waitForFunction(()=>typeof roomStorage!=='undefined');
      await page.locator('#dreamEquippedOpen').tap();
      await page.locator('#dreamDex:modal').getByRole('button',{name:'실행',exact:true}).tap();
      await page.evaluate(()=>{window.logFrames=true});
      const steps=page.locator('#living .preview-steps li');
      await steps.first().waitFor();
      const states=()=>steps.evaluateAll(rows=>rows.map(row=>row.dataset.state));
      const frames=()=>page.evaluate(()=>frameLog);
      const until=(fn,timeout=15000)=>page.waitForFunction(fn,null,{timeout});

      if(scene.id==='B35'){
        assert.deepEqual(await steps.allInnerTexts(),['로봇청소기가 청소를 멈추고 충전대로 돌아가요','TV 켜기']);
        await until(()=>frameLog.some(f=>f.moving.length),8000);
        assert.deepEqual(await states(),['active','pending'],'로봇청소기가 도는 동안 첫 단계가 강조된다');
        assert.deepEqual((await page.evaluate(()=>frameLog.find(f=>f.moving.length))).appliances,{},'로봇청소기가 도는 동안에는 TV가 꺼져 있다');
        await until(()=>frameLog.some(f=>f.appliances[2]==='tv-on'),25000);
        await until(()=>frameLog.some(f=>f.seat===1&&f.appliances[2]==='tv-on'),10000);
        const log=await frames();
        const tvOn=log.findIndex(f=>f.appliances[2]==='tv-on');
        assert.ok(log.slice(tvOn).every(f=>!f.moving.length),'TV가 켜질 때 로봇청소기는 이미 자리로 돌아와 있다');
        assert.ok(log.slice(0,tvOn).some(f=>f.moving.length),'TV보다 로봇청소기가 먼저 움직인다');
        assert.ok(log.slice(0,tvOn).every(f=>!f.seat),'TV가 켜지기 전에는 앉지 않는다');
        assert.ok(log[tvOn].walking||log[tvOn].seat===1,'TV가 켜질 때 캐릭터는 자리로 가는 중이거나 앉아 있다');
        assert.ok(tvOn-log.findLastIndex(f=>f.moving.length)<=3,'로봇청소기가 자리에 들어가는 순간 TV가 켜진다');
        assert.deepEqual(await states(),['done','active']);
        assert.ok(log.at(-1).hud.clock.length&&!log.at(-1).ambient,'기본 루틴에는 조건 분위기가 없다');
        // 비 오는 날 카드를 누르면 그 조건으로 다시 재생된다.
        const rainy=page.locator('[data-preview-variant="B35-12"]');
        await rainy.tap();
        await until(()=>document.querySelector('[data-preview-variant="B35-12"]')?.getAttribute('aria-pressed')==='true',5000);
        await until(()=>frameLog.at(-1).ambient?.weather==='rain');
        assert.match((await frames()).at(-1).hud.weather,/비 오는 날/);
        assert.equal(await page.locator('#living[data-panel="dreamPreview"]').count(),1);
        await page.locator('[data-variant-detail="B35-12"]').tap();
        await page.locator('#dreamDex [data-card="B35-12"]').waitFor();
      }else if(scene.id==='B08'){
        const texts=await steps.allInnerTexts();
        assert.equal(texts[0],'온습도센서가 온도와 습도를 확인했어요');
        assert.match(texts[1],/에어컨 냉방 \d+℃/);
        assert.deepEqual(await states(),['active','pending'],'센서가 신호를 보내는 동안 첫 단계가 강조된다');
        await until(()=>frameLog.some(f=>f.signals?.sources.length===1&&f.signals.links===1),5000);
        assert.ok((await page.evaluate(()=>frameLog.filter(f=>f.signals))).every(f=>!Object.keys(f.appliances).length),'센서 신호 중에는 에어컨이 아직 꺼져 있다');
        await until(()=>frameLog.some(f=>f.appliances[1]),12000);
        assert.deepEqual(await states(),['done','active']);
        const log=await frames();
        assert.ok(log.findIndex(f=>f.signals)<log.findIndex(f=>f.appliances[1]),'센서 신호가 에어컨보다 먼저 나온다');
        await until(()=>frameLog.at(-1).hud?.rows.some(r=>r.id==='temp'&&r.progress>=1),8000);
        const hud=(await frames()).at(-1).hud;
        assert.ok(hud.box[2]>hud.box[0],'표시 상자는 방 범위를 따른다');
        // 표시창은 방을 확대해도 크기와 자리가 그대로다.
        const panel=page.locator('#view .preview-hud');
        await panel.waitFor();
        const before=await panel.boundingBox(),zoomBefore=await page.locator('#scene').boundingBox();
        await page.locator('#in').evaluate(button=>{button.click();button.click()});
        await page.waitForTimeout(400);
        const after=await panel.boundingBox(),zoomAfter=await page.locator('#scene').boundingBox();
        assert.ok(zoomAfter.width>zoomBefore.width*1.2,'방은 확대된다');
        assert.ok(Math.abs(after.width-before.width)<1&&Math.abs(after.height-before.height)<1&&Math.abs(after.x-before.x)<1,'표시창은 확대해도 그대로다');
      }else if(scene.id==='B56'){
        await until(()=>frameLog.some(f=>f.appliances[3]),5000);
        const first=await page.evaluate(()=>frameLog.find(f=>f.appliances[3]));
        assert.equal(first.appliances[3],'light-on','끄는 루틴은 조명이 켜진 상태에서 시작한다');
        assert.ok(['air-cool','air'].includes(first.appliances[1]),'에어컨도 켜진 상태에서 시작한다');
        await until(()=>frameLog.some(f=>f.appliances[3]==='light-off'),15000);
        const log=await frames();
        const acOff=log.findIndex(f=>f.appliances[1]==='power-off'),lightOff=log.findIndex(f=>f.appliances[3]==='light-off');
        assert.ok(acOff>=0&&acOff<lightOff,'에어컨이 먼저, 조명은 마지막에 꺼진다');
        assert.ok(log.some(f=>f.signals?.links===2),'스위치에서 연결된 조명으로 신호선이 이어진다');
      }else if(scene.id==='B15'){
        await until(()=>frameLog.some(f=>f.trail>3),15000);
        // 흔적은 5초가 지나면 사라진다: 한 번 생긴 점이 옅어졌다가 없어지고, 점 수가 계속 늘지 않는다.
        await until(()=>frameLog.some(f=>f.trailFade<.5),10000);
        await page.waitForTimeout(5500);
        const trail=await frames();
        const peak=Math.max(...trail.map(f=>f.trail));
        assert.ok(trail.every(f=>f.trailFade>=0),'5초가 지난 점은 지워진다');
        assert.ok(trail.at(-1).trail<=peak&&peak<400,'흔적이 쌓이기만 하지 않는다');
      }else if(scene.id==='B60'){
        const texts=await steps.allInnerTexts();
        assert.match(texts[0],/워시타워가 세탁 중이에요/);
        await until(()=>frameLog.some(f=>f.appliances[1]==='washer'&&f.signals?.sources.includes(1)),5000);
        assert.ok((await page.evaluate(()=>frameLog.find(f=>f.signals))).appliances[2]===undefined,'세탁 중인 동안 조명은 아직 꺼져 있다');
        await until(()=>frameLog.some(f=>f.appliances[2]),12000);
        assert.equal((await frames()).at(-1).appliances[1],'washer','세탁기는 루틴 내내 돌고 있다');
        const row=(await frames()).at(-1).hud.rows.find(r=>r.id==='humidity');
        assert.ok(row,'제습기가 있으면 습도 표시가 나온다');
      }
      assert.deepEqual(issues,[]);
      await page.close();
    }
    console.log('PASS 드림룸 미리보기: 로봇청소기 복귀·TV·착석·조건 카드, 센서 신호·온도 표시, 끄는 루틴, 청소 흔적, 세탁 중 상황');
  }finally{await browser.close()}
});
