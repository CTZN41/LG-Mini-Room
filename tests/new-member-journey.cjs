const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const camera='https://lg-camera-lab.pages.dev/scan';
const tv={id:'fixture-tv',category:'TV',modelCode:'55LX1QKNA',displayName:'침실 TV'};
const tvKey='catalog:tv:55LX1QKNA';
const liveCamera=process.env.MINIROOM_LIVE_CAMERA==='1';

async function scanTestLabel(page,code,embedded=false){
  const data=await page.evaluate(code=>{
    const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=450;
    const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1000,450);
    ctx.fillStyle='black';ctx.font='48px sans-serif';ctx.fillText('LG Electronics',80,150);
    ctx.fillText('MODEL: '+code,80,245);ctx.fillText(code+'.AKOR',80,338);return canvas.toDataURL().split(',')[1];
  },code);
  const picker=page.waitForEvent('filechooser');
  if(embedded){await page.locator('#scanDream').tap();await page.locator('.camera-entry .capture').tap()}
  else await page.getByRole('button',{name:'앨범에서 선택'}).tap();
  await (await picker).setFiles({name:'test-model.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
  const scanner=embedded?page.frameLocator('dialog.camera-frame iframe'):page;
  const confirm=scanner.getByRole('button',{name:'확인',exact:true});
  const recognized=scanner.getByText(code,{exact:true});
  if(embedded){
    await recognized.or(confirm).first().waitFor({timeout:45000});
    if(await confirm.isVisible())await confirm.tap();
  }else await confirm.tap();
  await recognized.waitFor({timeout:45000});
  const register=scanner.getByRole('button',{name:/등록/});
  console.log('카메라 인식',code,await register.innerText());await register.tap();
}

withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
    const p=await context.newPage();p.setDefaultTimeout(6500);
    // Collecting appliances raises the level: close the level-up card whenever it covers a control.
    await p.addLocatorHandler(p.locator('.fx-level .fx-close'),async close=>{await close.tap()});
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    const tap=name=>p.getByRole('button',{name,exact:true}).tap();
    const miniroom=()=>p.getByRole('navigation',{name:'ThinQ 하단 메뉴'}).getByRole('link',{name:'마이룸',exact:true}).tap();
    const read=key=>p.evaluate(key=>JSON.parse(roomStorage.getItem(key)||'null'),key);
    async function scan(item){
      if(!liveCamera)return require('./support/capture-appliance.cjs')(p,item);
      if(item && process.env.MINIROOM_CAMERA_HANDOFF!=='redirect'){
        await scanTestLabel(p,item.modelCode,true);
        await p.locator('#library:modal').waitFor();
        assert.equal(new URL(p.url()).origin,base);
        return;
      }
      // The home shortcut uses the separate scanner when there is no file gesture.
      await p.goto(base+'/miniroom/home?space=dream');await p.locator('#shoot').tap();await p.locator('.camera-entry .capture').tap();await p.waitForURL(camera+'?**');
      if(item)await scanTestLabel(p,item.modelCode);
      else await p.getByRole('button').filter({hasText:'✕'}).tap();
      await p.waitForURL(url=>url.origin===base && url.pathname==='/editor' && !url.searchParams.has('camera'));
    }
    async function openShelf(page){
      await page.locator('#roomListAll').tap();
      await page.locator('#routineTools').waitFor();
    }
    await p.goto(base+'/editor?camera=resume&ticket=unused&lgcam=registered');
    await p.getByRole('link',{name:'ThinQ 홈 열기'}).waitFor();
    assert.equal((await (await p.request.get(base+'/api/members/me')).json()).user,null);
    await p.goto(base+'/experience/qr');await p.locator('#entry').tap();
    await p.getByRole('link',{name:'문 열고 들어가기'}).tap();await tap('건너뛰기');await tap('회원가입');
    const join=p.locator('#join');
    for(const [label,value] of [['이름','신규 테스트'],['아이디','new-member'],['비밀번호','123456'],['닉네임','첫 방문']]){
      await join.getByLabel(label,{exact:true}).fill(value);
    }
    await tap('가입하고 시작하기');await p.waitForURL('**/miniroom/home?space=dream',{waitUntil:'domcontentloaded'});
    const nav=p.getByRole('navigation',{name:'ThinQ 하단 메뉴'});
    for(const name of ['디바이스','케어','메뉴','홈']){
      const tab=nav.getByRole('link',{name,exact:true});await tab.tap();assert.equal(await tab.getAttribute('aria-current'),'page');
    }
    await miniroom();await p.waitForURL('**/miniroom/home?space=dream');
    await p.locator('#roomTab').tap();await p.getByRole('button',{name:'＋ 가전 촬영'}).waitFor();
    await p.locator('html:not([data-room-entry]) #view:not([inert])').waitFor();
    const initial=await read('dotroom');
    await scan(null);
    await p.locator('dialog.camera-ask').getByRole('button',{name:'그만하기'}).tap();assert.ok(await p.locator('#library').isHidden());
    await scan(tv);await tap('인벤토리에 보관');await tap('인벤토리 보기');
    assert.deepEqual((await read('lg-miniroom.state')).collection,[tvKey]);
    const collectedLayout=await read('dotroom');
    if(initial)assert.deepEqual(collectedLayout,initial);
    else assert.ok(!Object.values(collectedLayout?.layouts||{}).flat().some(o=>o.k===tvKey));
    await p.locator('#bagItems .bag-unit').tap();await tap('여기에 놓기');await tap('배치 완료');
    await p.locator('#overviewEdit').filter({hasText:'배치 편집'}).waitFor();
    await p.locator('#overview').tap();
    await p.locator('#dreamDexOpen').waitFor();
    // Tap an opaque, visible pixel on the TV that this new member actually placed.
    const tvPoint=await p.evaluate(key=>{
      const layout=JSON.parse(roomStorage.getItem('dotroom'));
      const items=DotScene.sorted(layout.room,layout.layouts[layout.room]);
      const tv=items.find(item=>item.k===key),pos=DotScene.place(layout.room,layout.theme,tv);
      const canvas=document.querySelector('#scene'),rect=canvas.getBoundingClientRect();
      for(let y=2;y<pos.s.h-2;y++)for(let x=2;x<pos.s.w-2;x++){
        if(![[0,0],[-2,0],[2,0],[0,-2],[0,2]].every(([dx,dy])=>DotScene.hits(layout.room,layout.theme,items,pos.x+x+dx,pos.y+y+dy)[0]===tv))continue;
        const point=[rect.left+(pos.x+x+.5)*rect.width/canvas.width,rect.top+(pos.y+y+.5)*rect.height/canvas.height];
        return point;
      }
      throw Error('배치한 TV를 터치할 수 없습니다.');
    },tvKey);
    const view=await p.locator('#view').boundingBox();
    await p.locator('#view').tap({position:{x:tvPoint[0]-view.x,y:tvPoint[1]-view.y}});
    assert.equal(await p.getByRole('button',{name:'재생 종료',exact:true}).count(),0);
    await tap('이 제품의 루틴 조합');await p.locator('[data-dex-id=B03]').tap();
    assert.equal(await p.locator('[data-register-card=B03]').count(),0);
    assert.match(await p.locator('#dreamDex:modal').innerText(),/조명 스위치 놓기/);
    await require('./support/place-movie-lighting.cjs')(p,base);
    await p.goto(base+'/inventory?space=dream&book=1');
    await tap('드림룸 도감 열기');await p.locator('[data-dex-id=B03]').tap();
    await p.locator('[data-register-card=B03]').tap();
    await p.locator('#lifeActions [data-routine-id=dex-B03]').waitFor();
    assert.deepEqual((await read('lg-miniroom.state')).savedRoutines[0].bindings,{});

    assert.equal(await p.locator('#scanDream').count(),0);
    await p.locator('html:not([data-room-entry]) body.personal-browse[data-space=my]').waitFor();
    const myLayout=await read('lg-miniroom.dot.my');
    await p.goto(base+'/editor?space=my&homeAction=registered&app=thinq');
    await p.locator('#library:modal').waitFor();
    assert.equal(await p.locator('#libraryItems [data-product]').count(),0);
    assert.deepEqual(await read('lg-miniroom.dot.my'),myLayout);
    await p.locator('#libraryDemo').tap();await p.locator('#library .close').tap();
    const bag=p.locator('#routineBag'),unitId='my-tv-2';
    await p.locator('#sideInventory').tap();await bag.locator('[data-family=TV]').tap();
    const bedroom=bag.locator('[data-unit="my-tv-2"] .bag-unit');
    if(await bedroom.isEnabled()){
      await bedroom.tap();await p.locator('#bagPlaceConfirm').tap();await tap('배치 완료');
      await p.locator('#overviewEdit').filter({hasText:'배치 편집'}).waitFor();
      await p.locator('#overview').tap();
    }else{
      assert.ok(Object.values((await read('lg-miniroom.dot.my')).layouts).flat().some(o=>o.deviceId===unitId));
      await p.locator('#sideMiniroom').tap();
    }
    await openShelf(p);await tap('내 설정');
    const settings=p.locator('#dexPersonal:modal');
    await settings.getByLabel('TV 켜기 · 필수').selectOption(unitId);
    await settings.getByRole('button',{name:'내 루틴에 저장'}).tap();
    await tap('영화 보기');await tap('재생 종료');
    await p.evaluate(()=>roomStorage.whenSynced());
    const state=await read('lg-miniroom.state'),movie=state.savedRoutines[0];
    assert.equal(state.cameraAppliances?.length||0,0);assert.equal(state.savedRoutines.length,1);
    assert.equal(movie.templateId,'dex-B03');assert.equal(movie.bindings.TV,unitId);assert.equal(movie.exclusions['커튼'],'no_device');
    // A full session store must leave the signed-in account and the editor in agreement.
    const layoutKey='lg-miniroom.dot.my',beforeStow=await read(layoutKey);
    await p.goto(base+'/editor?space=my&homeAction=device&deviceId='+unitId);
    await p.locator('#registeredPlace').filter({hasText:'방에서 보기'}).tap();
    await p.evaluate(()=>{
      const original=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){
        if(this===sessionStorage&&key.startsWith('miniroom.account.draft.')){
          Storage.prototype.setItem=original;throw Error('테스트 계정 임시 저장 실패');
        }
        return original.call(this,key,value);
      };
    });
    await tap('수납');assert.deepEqual(await read(layoutKey),beforeStow,'계정 저장 실패 뒤 배치를 유지해야 합니다.');
    await tap('수납');await p.evaluate(()=>roomStorage.whenSynced());
    assert.ok(!(await read(layoutKey)).layouts.A.some(o=>o.deviceId===movie.bindings.TV));
    await p.locator('#undo').tap();await p.evaluate(()=>roomStorage.whenSynced());
    assert.deepEqual(await read(layoutKey),beforeStow);
    await tap('배치 완료');
    await p.evaluate(()=>roomStorage.whenSynced());
    await context.close();
    const again=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    const next=await again.newPage();await next.goto(base+'/miniroom/start');await next.getByRole('link',{name:'문 열고 들어가기'}).tap();await next.getByRole('button',{name:'건너뛰기'}).tap();await next.locator('#login').getByLabel('아이디').fill('new-member');
    await next.locator('#login').getByLabel('비밀번호').fill('123456');await next.getByRole('button',{name:'로그인',exact:true}).tap();
    await next.locator('#roomTab').tap();
    await next.locator('#myLink').tap();
    // The room link slides first and opens the page about 0.2s later.
    await next.locator('html:not([data-room-entry]) body.personal-browse[data-space=my]').waitFor();await openShelf(next);
    await next.getByRole('button',{name:'영화 보기',exact:true}).tap();
    assert.match(await next.locator('#lifeDetail').innerText(),/침실 TV/);assert.deepEqual(errors,[]);
    console.log('PASS fresh signup, camera cancellation and dream collection, registered appliance isolation, placement, custom routine and separate-browser replay');
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
