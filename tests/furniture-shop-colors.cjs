const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');

withServer(async(base,file)=>{
  const browser=await chromium.launch({channel:'chrome',ignoreDefaultArgs:['--hide-scrollbars']});
  const db=new DatabaseSync(file);
  try{
    const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    page.setDefaultTimeout(12000);
    await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      if(typeof DotScene==='undefined')return;
      const paint=DotScene.paint;
      DotScene.paint=function(...args){
        window.drawnSofas=args[3].filter(item=>item.k==='art_01a').map(item=>item.variant);
        return paint(...args);
      };
    }));
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const join=await page.request.post(base+'/api/members/join',{headers:{'X-Miniroom':'1'},data:{
      name:'가구',nickname:'가구',username:'furniture-colors',password:'123456'}});
    assert.ok(join.ok());
    const {id}=await join.json();
    db.prepare("INSERT INTO rewards VALUES(?,'tutorial','fixture',1000,0,?)").run(id,Date.now());
    const wallet=async()=>(await (await page.request.get(base+'/api/members/wallet')).json()).points;
    const start=await wallet();
    const quantity=sku=>db.prepare('SELECT quantity FROM decor_owned WHERE owner=? AND sku=?').get(id,sku)?.quantity||0;
    const rejected=await page.request.post(base+'/api/members/trade',{headers:{'X-Miniroom':'1'},data:{
      owner:id,ticket:require('node:crypto').randomUUID(),kind:'buy',item:'art_01a_mint'}});
    assert.equal(rejected.status(),409);assert.equal(await wallet(),start);
    let currentSpace;
    const open=async(space='dream')=>{
      currentSpace=space;
      await page.goto(base+(space==='dream'?'/shop?app=thinq':'/editor?space=my&app=thinq&homeAction=shop'));
      await page.locator('#decorShop[open]:not([aria-busy])').waitFor();
    };
    const enterInventory=async()=>{
      await page.goto(base+'/editor?space='+currentSpace+'&app=thinq');
      await page.locator('#overview').tap();await page.locator('#overviewEdit').tap();
      await page.locator('#overviewAdd').tap();await page.locator('#bagFilters [data-bag=furniture]').tap();
    };
    const row=key=>page.locator('#shopGallery [data-sku="'+key+'"] button');
    for(const space of ['dream','my']){
      const response=await page.request.get(base+'/api/members/room?id='+id+'&space='+space);
      assert.deepEqual((await response.json()).items,[]);
    }
    await open();assert.equal(await page.locator('[data-shop=bedding]').count(),0);
    const tabBounds=()=>page.locator('#decorShop>nav').boundingBox();
    const furnitureBounds=await tabBounds();
    await page.locator('[data-shop=sale]').tap();
    assert.deepEqual(await tabBounds(),furnitureBounds,'판매 탭에서도 가구 탭과 위치와 폭이 같음');
    await page.locator('#shopNotice').filter({hasText:'같은 모델을 두 대 이상 수집하면'}).waitFor();
    await page.locator('[data-shop=goods]').tap();
    assert.deepEqual(await tabBounds(),furnitureBounds);
    const shown=await page.locator('#shopGallery [data-sku]').count();
    await page.locator('#shopMore').tap();
    assert.ok(await page.locator('#shopGallery [data-sku]').count()>shown);
    const lastCard=page.locator('#shopGallery [data-sku]').last();
    await lastCard.getByRole('button').tap();
    assert.equal(await lastCard.getByRole('button').getAttribute('aria-expanded'),'true');
    await page.locator('#shopCancel').tap();
    const filter=page.locator('#shopFilter'),picker=page.getByRole('dialog',{name:'종류 필터'});
    const choose=name=>picker.getByRole('checkbox',{name,exact:true}).tap();
    const apply=()=>picker.getByRole('button',{name:'적용',exact:true}).tap();
    const skus=()=>page.locator('#shopGallery [data-sku]').evaluateAll(rows=>rows.map(r=>r.dataset.sku));
    await page.setViewportSize({width:320,height:568});
    await filter.tap();await choose('러그');await page.keyboard.press('Escape');
    assert.ok(await filter.evaluate(el=>el===document.activeElement));assert.equal(await filter.innerText(),'필터');
    await filter.tap();await choose('러그');await apply();
    const rugs=await skus();assert.ok(rugs.length);
    await filter.tap();await choose('소파');await apply();
    assert.equal(await filter.innerText(),'필터 2');
    const both=await skus();assert.equal(both.length,rugs.length+3);assert.ok(rugs.every(key=>both.includes(key)));
    await filter.tap();await picker.getByRole('button',{name:'선택 초기화'}).tap();
    await picker.getByRole('button',{name:'취소'}).tap();assert.deepEqual(await skus(),both);
    await filter.tap();await picker.getByRole('button',{name:'선택 초기화'}).tap();await apply();
    assert.equal(await filter.innerText(),'필터');assert.equal((await skus()).length,shown);
    await filter.tap();await choose('소파');await apply();
    assert.equal(await page.locator('#shopGallery li').count(),3);
    const sofa='art_01a';
    assert.equal(await row(sofa).innerText(),'구매');
    for(const width of [320,360,390]){
      await page.setViewportSize({width,height:780});
      const second=page.locator('#shopGallery [data-sku]').nth(1);
      await second.getByRole('button').tap();
      const confirm=await page.locator('#shopConfirm').boundingBox(),card=await second.boundingBox();
      assert.ok(confirm.y>=card.y+card.height-1 && confirm.y<card.y+card.height+14,'상품 바로 아래 구매 창');
      assert.ok(confirm.x>=0 && confirm.x+confirm.width<=width);
      await page.locator('#shopCancel').tap();
      assert.ok(await row(sofa).evaluate(b=>b.scrollWidth<=b.clientWidth && b.getBoundingClientRect().right<=innerWidth));
    }
    await page.setViewportSize({width:360,height:780});
    assert.equal(await page.locator('#shopBalance').count(),0);
    await row(sofa).tap();await page.locator('#shopSubmit').tap();
    await page.locator('#shopNotice').filter({hasText:'구매했어요'}).waitFor();
    assert.equal((await (await page.request.get(base+'/api/members/room?id='+id+'&space=dream')).json()).items.length,0);
    assert.equal(await wallet(),start-150);assert.equal(quantity(sofa),1);
    await page.locator('#roomPointsValue').filter({hasText:String(start-150)}).waitFor();
    const place=async(color,save=true)=>{
      await enterInventory();await page.locator('#bagItems [data-item="'+sofa+'"] .bag-unit').tap();const select=page.locator('#placementVariant');
      assert.equal(await select.locator('option').count(),8);
      await select.selectOption(color);
      await page.waitForFunction(expected=>window.drawnSofas?.includes(expected),color);
      for(const [width,height] of [[320,568],[390,844],[360,780]]){
        await page.setViewportSize({width,height});
        const view=await page.locator('#view').boundingBox();
        const name=await page.locator('#bagPlacementName').boundingBox();
        const confirm=await page.locator('#bagPlaceConfirm').boundingBox();
        const choice=await select.boundingBox();
        assert.ok(choice.height>=44&&choice.y+choice.height<=confirm.y);
        assert.ok(Math.abs(choice.x+choice.width-confirm.x-confirm.width)<2,'놓기 버튼과 색상 칸 오른쪽 정렬');
        assert.ok(name.y>=view.y+view.height+6,'방 테두리와 가구 이름 사이 여백');
        assert.ok(confirm.y+confirm.height<=height,'배치 버튼이 화면 안에 표시');
        assert.equal(await page.getByText('제품을 끌어 위치를 정하세요.',{exact:true}).count(),0);
      }
      await page.locator(save?'#bagPlaceConfirm':'#bagPlaceCancel').tap();
      await page.locator('#bagPlacement').waitFor({state:'hidden'});
      if(save){
        for(const [width,height] of [[320,568],[390,844],[360,780]]){
          await page.setViewportSize({width,height});
          const colorButton=await page.locator('#selectedColor').boundingBox();
          const done=await page.locator('#overviewEdit').boundingBox();
          assert.ok(colorButton&&done, '색상 변경과 배치 완료 표시');
          assert.ok(Math.abs(colorButton.x-done.x)<1&&Math.abs(colorButton.width-done.width)<1);
          assert.equal(colorButton.height,done.height);
          const gap=done.y-colorButton.y-colorButton.height;
          assert.ok(gap>=4&&gap<=8,'두 버튼 사이 간격 '+gap);
        }
      }
      if(save&&color==='mint'){
        const view=await page.locator('#view').boundingBox();
        assert.ok(await page.locator('#overviewAdd').isHidden());
        assert.ok(await page.locator('.map-zoom').isHidden());
        assert.equal(await page.locator('#name').innerText(),'휴식 좌식 소파');
        const tools=await page.locator('.selection-tools').boundingBox();
        assert.ok(Math.abs(tools.x+tools.width/2-view.x-view.width/2)<3);
        assert.ok(tools.y>view.y+view.height*.7&&tools.y+tools.height<=view.y+view.height);
        const name=await page.locator('#name').boundingBox(),colorButton=await page.locator('#selectedColor').boundingBox();
        assert.ok(name.y>=view.y+view.height&&colorButton.x>=name.x+name.width);
        assert.ok(Math.abs(colorButton.y+colorButton.height/2-name.y-name.height/2)<4);
        const recolor=page.getByLabel('선택한 가구 색상 변경');
        await recolor.selectOption('navy');await page.evaluate(()=>roomStorage.whenSynced());
        const variants=()=>JSON.parse(db.prepare("SELECT value FROM saves WHERE owner=? AND key='dotroom'").get(id).value).layouts.A.filter(o=>o.k===sofa).map(o=>o.variant);
        assert.deepEqual(variants(),['navy']);
        if(process.env.MINIROOM_FURNITURE_SCREENSHOT)await page.screenshot({path:process.env.MINIROOM_FURNITURE_SCREENSHOT});
        await page.locator('#undo').tap();await page.evaluate(()=>roomStorage.whenSynced());assert.deepEqual(variants(),['mint']);
        await page.touchscreen.tap(view.x+24,view.y+view.height*.22);
        const inventory=page.getByRole('button',{name:'인벤토리',exact:true}).and(page.locator('#overviewAdd'));
        await inventory.waitFor();
        const button=await inventory.boundingBox();
        assert.ok(Math.abs(button.x+button.width/2-tools.x-tools.width/2)<3);
        assert.ok(Math.abs(button.y+button.height-tools.y-tools.height)<3);
        assert.ok(await page.locator('#flip').isHidden()&&await page.locator('#selectedColor').isHidden());
      }
      await page.locator('#overviewEdit').tap();
      await page.evaluate(()=>roomStorage.whenSynced());
    };
    async function buyAnother(){
      const before=await wallet(),beforeCount=quantity(sofa);
      await row(sofa).tap();
      const response=page.waitForResponse(r=>r.url().endsWith('/api/members/trade')&&r.request().method()==='POST');
      await page.locator('#shopSubmit').tap();
      const transaction=(await response).request().postDataJSON();
      await page.locator('#shopNotice').filter({hasText:'구매했어요'}).waitFor();
      const retry=await page.request.post(base+'/api/members/trade',{headers:{'X-Miniroom':'1'},data:transaction});
      assert.ok(retry.ok());assert.equal(await wallet(),before-150);assert.equal(quantity(sofa),beforeCount+1);
      await page.locator('#roomPointsValue').filter({hasText:String(before-150)}).waitFor();
    }
    await place('mint');await open();
    assert.equal(await row(sofa).innerText(),'구매');
    const layout=db.prepare("SELECT value FROM saves WHERE owner=? AND key='dotroom'").get(id).value;
    const duplicate=JSON.parse(layout);
    duplicate.layouts.A.push({...duplicate.layouts.A.find(o=>o.k===sofa),id:999});
    const denied=await page.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},
      data:{owner:id,key:'dotroom',before:layout,value:JSON.stringify(duplicate)}});
    assert.equal(denied.status(),409);assert.equal((await denied.json()).code,'furniture-limit');
    await buyAnother();await place('navy');
    await open('my');assert.equal(await row(sofa).innerText(),'구매');
    await buyAnother();await place('charcoal',false);
    const room=async(space)=>(await (await page.request.get(base+'/api/members/room?id='+id+'&space='+space)).json());
    assert.deepEqual((await room('dream')).items.filter(o=>o.k===sofa).map(o=>o.variant),['mint','navy']);
    await open('my');await place('lilac');
    assert.deepEqual((await room('my')).items.filter(o=>o.k===sofa).map(o=>o.variant),['lilac']);
    for(const [space,expected] of [['my',['lilac']],['dream',['mint','navy']]]){
      await page.goto(base+'/editor?space='+space+'&app=thinq');
      await page.reload();
      await page.waitForFunction(colours=>JSON.stringify(window.drawnSofas?.slice().sort())===JSON.stringify(colours),expected);
    }
    assert.equal(await wallet(),start-450);
    await open();
    await page.reload();await page.waitForFunction(()=>typeof DotScene!=='undefined' && document.querySelector('#decorShop[open]:not([aria-busy])'));
    const different=await page.evaluate(()=>{
      const pose={k:'art_01a',x:10,y:10,f:0,turn:0,e:0};
      for(const k of RoomShop.inventoryFurniture){
        for(let turn=0;turn<4;turn++){
          const draw=variant=>DotScene.place('A','pink',{...pose,k,turn,f:turn%2,variant}).s;
          const base=draw('base'),pink=draw('coral'),blue=draw('sky');
          if(base.ax!==pink.ax||base.ay!==pink.ay||base.w!==pink.w||base.h!==pink.h)throw Error(k+' anchor');
          let visible=0,changed=0;
          for(let i=0;i<base.pixels.length;i+=4){
            if(base.pixels[i+3]!==pink.pixels[i+3])throw Error(k+' opacity');
            if(base.pixels[i+3]<128)continue;
            visible++;
            if(Math.abs(pink.pixels[i]-blue.pixels[i])>24)changed++;
          }
          if(changed<visible*.7||!visible)throw Error(k+' body colour '+turn+' '+changed+'/'+visible);
        }
      }
      return true;
    });assert.ok(different);
    await page.locator('[data-shop=finish]').tap();await filter.tap();await choose('벽지');await apply();
    assert.equal(await page.locator('#shopGallery li').count(),3);
    const key='art_09c';
    await row(key).tap();await page.locator('#shopSubmit').tap();await row(key).filter({hasText:'구매 완료'}).waitFor();
    assert.deepEqual((await room('dream')).finishes,{});
    const close=page.getByRole('button',{name:'상점 닫기'});
    assert.ok(await close.evaluate(b=>getComputedStyle(b).borderTopWidth==='0px'&&getComputedStyle(b).boxShadow==='none'&&b.offsetWidth>=44));
    await close.tap();await page.waitForURL(url=>url.pathname!=='/shop');
    await open();await page.locator('[data-shop=finish]').tap();
    assert.ok(await row(key).filter({hasText:'구매 완료'}).isDisabled());
    const finish=await page.request.post(base+'/api/members/trade',{headers:{'X-Miniroom':'1'},data:{
      owner:id,ticket:require('node:crypto').randomUUID(),kind:'buy',item:key}});
    assert.equal(finish.status(),409);assert.equal(await wallet(),start-580);
    await enterInventory();
    const finishes=page.getByRole('group',{name:'보유 가구 분류'});
    await finishes.getByRole('button',{name:'바닥',exact:true}).tap();
    await page.getByText('보유한 바닥재가 없어요.').waitFor();
    await finishes.getByRole('button',{name:'벽지',exact:true}).tap();
    assert.equal(await page.locator('#bagItems [data-item]').count(),0);
    assert.ok(await page.locator('#bagItems [data-finish] canvas').first().evaluate(el=>el.getContext('2d').getImageData(0,0,48,42).data.some(n=>n>0)));
    await page.locator('#bagItems [data-finish="'+key+'"]').getByRole('button',{name:/적용$/}).tap();
    await page.locator('#finishVariant').selectOption('green');await page.locator('#finishApply').tap();
    await page.evaluate(()=>roomStorage.whenSynced());
    assert.deepEqual((await room('dream')).finishes['벽지'],{sku:key,variant:'green'});
    assert.deepEqual((await room('my')).finishes,{});
    assert.equal(await wallet(),start-580);
    await page.goto(base+'/editor?space=dream&app=thinq');await page.locator('html:not([data-room-entry]) #overview').waitFor();
    const pixelsChanged=await page.evaluate(()=>{
      const render=()=>{const source=DotScene.bg('A','pink'),c=document.createElement('canvas');
        c.width=source.width;c.height=source.height;
        DotScene.paint(c.getContext('2d'),'A','pink',[],null,null,false,true,true);return c.toDataURL()};
      const decorated=render();DotScene.setFinishes('A',{});return decorated!==render();
    });
    assert.ok(pixelsChanged,'wallpaper must draw on the room after reload');
    assert.equal(db.prepare('SELECT count(*) AS n FROM decor_owned WHERE owner=?').get(id).n,2);
    await page.goto(base+'/inventory?space=dream&app=thinq');
    await page.locator('#bagFilters [data-bag=furniture]').tap();
    const card=page.locator('#bagItems [data-item="'+sofa+'"]');
    assert.equal(await card.locator('button').count(),1);
    const placeButton=card.getByRole('button',{name:/배치$/});
    assert.equal(await card.locator('.bag-placement-action').innerText(),'배치됨');
    assert.ok(await card.getByRole('button',{name:/배치됨$/}).isDisabled());
    assert.equal(await card.locator('.bag-quantity').innerText(),'×3');
    assert.doesNotMatch(await card.innerText(),/보유|남은 수량/);
    const saved=db.prepare("SELECT value FROM saves WHERE owner=? AND key='dotroom'").get(id).value;
    const packed=JSON.parse(saved);packed.layouts.A.splice(packed.layouts.A.findIndex(o=>o.k===sofa),1);
    assert.ok((await page.request.post(base+'/api/members/save',{headers:{'X-Miniroom':'1'},data:{
      owner:id,key:'dotroom',before:saved,value:JSON.stringify(packed)}})).ok());
    await page.reload();await page.locator('#bagFilters [data-bag=furniture]').tap();
    assert.equal(await card.locator('.bag-quantity').innerText(),'×3');
    assert.ok(await placeButton.isEnabled());
    await placeButton.tap();
    const colors=await page.locator('#placementColor').boundingBox(),confirm=await page.locator('#bagPlaceConfirm').boundingBox();
    assert.ok(colors&&confirm&&colors.y+colors.height<confirm.y);
    await page.locator('#bagPlaceCancel').tap();
    await open();
    assert.equal(await page.locator('[data-sku="'+sofa+'"] small').innerText(),'150P');
    await row(sofa).tap();
    await page.locator('#shopPlus').tap();
    assert.equal(await page.locator('#shopTotal').innerText(),'합계 300P');
    assert.equal(await page.locator('#shopCount').getAttribute('max'),String(Math.floor((await wallet())/150)));
    const post=page.waitForRequest(r=>r.url().endsWith('/trade')&&r.method()==='POST');
    await page.locator('#shopSubmit').tap();
    const bulk=(await post).postDataJSON();
    await page.locator('#shopNotice').filter({hasText:'구매했어요'}).waitFor();
    const trade=data=>page.request.post(base+'/api/members/trade',{headers:{'X-Miniroom':'1'},data});
    assert.equal(bulk.quantity,2);
    assert.ok((await trade(bulk)).ok());
    assert.equal((await trade({...bulk,quantity:1})).status(),409);
    const invalid=data=>trade({...bulk,ticket:require('node:crypto').randomUUID(),...data});
    for(const n of [0,-1,1.5,'2'])assert.equal((await invalid({quantity:n})).status(),400);
    assert.equal((await invalid({quantity:2,item:key})).status(),400);
    assert.equal(quantity(sofa),5);
    assert.equal(await wallet(),start-880);
    const remaining=await wallet();
    db.prepare("INSERT INTO rewards VALUES(?,'fixture','low-balance',?,0,?)").run(id,-remaining,Date.now());
    const beforeQuantity=quantity(sofa);
    await row(sofa).tap();
    await page.locator('#shopLimit').filter({hasText:/부족/}).waitFor();
    assert.ok(await page.locator('#shopSubmit').isDisabled());
    assert.equal((await invalid({quantity:1})).status(),409);
    assert.equal(await wallet(),0);assert.equal(quantity(sofa),beforeQuantity);
    const floor=await page.evaluate(()=>RoomShop.listings.buy.find(sku=>RoomShop.goods[sku].category==='바닥'));
    db.prepare('INSERT INTO decor_owned(owner,sku,quantity) VALUES(?,?,1)').run(id,floor);
    await enterInventory();
    for(const [category,sku] of [['벽지',key],['바닥',floor]]){
      await finishes.getByRole('button',{name:category,exact:true}).tap();
      assert.equal(await page.locator('#bagItems [data-finish="'+sku+'"] .bag-placement-action').innerText(),'적용');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS 360×780 shop filters, repeat purchases, idempotent receipts, shared quantity, server over-placement rejection, independent colors, cancel, both rooms, wallpaper, saved room API and balance');
  }finally{db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
