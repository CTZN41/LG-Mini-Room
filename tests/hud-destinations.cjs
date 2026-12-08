const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

async function checkCard(shop){
  const card=shop.locator('#shopGallery li').first();
  const parts=await card.evaluate(el=>({
    display:getComputedStyle(el).display,
    border:getComputedStyle(el).borderTopStyle,
    rects:[...el.children].map(node=>{
      const {top,bottom,left,width}=node.getBoundingClientRect();
      return {top,bottom,center:left+width/2};
    })
  }));
  assert.equal(parts.display,'grid');
  assert.equal(parts.border,'solid');
  assert.equal(parts.rects.length,4);
  for(const [index,rect] of parts.rects.entries()){
    assert.ok(Math.abs(rect.center-parts.rects[0].center)<1);
    if(index)assert.ok(rect.top>=parts.rects[index-1].bottom);
  }
}

async function check(page,base,id){
  const wallet=await (await page.request.get(base+'/api/members/wallet')).json();
  const shopName='상점 열기 · 보유 '+wallet.points+'코인';
  const routes=[
    ['/miniroom/home?space=dream','#level','.hud .quest'],
    ['/editor?space=dream&app=thinq&room=C','#roomLevel','.room-wallet .quest'],
    ['/members?visit='+id+'&space=dream&from=home#guestbook','#level','.hud .quest']
  ];
  for(const [path,level,quest] of routes){
    for(const [action,title] of [['coin','상점'],[level,'내 레벨'],[quest,'퀘스트']]){
      const earlyCoin=action==='coin'&&path.startsWith('/editor');
      let resume;
      const ready=new Promise(resolve=>{resume=resolve});
      const route='**/api/catalog/models*';
      if(earlyCoin)await page.route(route,async r=>{await ready;await r.continue()});
      await page.goto(base+path,{waitUntil:earlyCoin?'domcontentloaded':'load'});
      if(action==='coin'){
        const coin=page.getByRole('link',{name:shopName,exact:true});
        await coin.waitFor();
        const inRoom=path.startsWith('/editor');
        const destination=new URL(page.url());
        if(inRoom)destination.searchParams.delete('room'); // Older layout links resolve to the single studio.
        if(inRoom)await page.evaluate(()=>{window.hudTestDocument=document});
        try{
          await coin.locator(inRoom?'span':'svg').tap();
          if(earlyCoin){
            assert.equal(await coin.getAttribute('data-open-shop'),'pending');
            assert.equal(await page.locator('#decorShop').isVisible(),true);
            await checkCard(page.locator('#decorShop'));
          }else if(!inRoom){
            await page.waitForURL(url=>url.pathname==='/shop');
            assert.equal(await page.locator('#view').isVisible(),false);
          }
        }finally{resume()}
        await page.getByRole('main',{name:title,exact:true}).waitFor();
        assert.equal(await page.locator('#decorShop:modal').count(),0);
        assert.ok(await page.locator('#roomHud').isVisible());
        assert.ok(await page.locator('#roomSide').isVisible());
        assert.ok(await page.locator('.thinq-tabs').isVisible());
        if(earlyCoin)await page.unroute(route);
        assert.equal(await page.locator('#shopTitle').innerText(),title);
        if(inRoom)await page.locator('html:not([data-room-entry]) #shopGallery [data-sku]').first().waitFor();
        if(inRoom)await checkCard(page.locator('#decorShop'));
        const layout=inRoom?await page.evaluate(()=>roomStorage.getItem('dotroom')):null;
        await page.getByRole('button',{name:'상점 닫기'}).tap();
        if(inRoom){
          assert.equal(page.url(),destination.href);
          assert.equal(await page.evaluate(()=>window.hudTestDocument===document),true);
          assert.equal(await page.evaluate(()=>roomStorage.getItem('dotroom')),layout);
          await page.locator('#overview').tap();
          assert.match(await page.locator('#overviewLocation').innerText(),/^A 롱 스튜디오/);
        }else await page.waitForURL(base+path);
      }else{
        await page.locator(action).tap();
        await page.getByRole('heading',{name:title,exact:true}).first().waitFor();
      }
    }
  }
  await page.goto(base+'/members#quests');
  let release;
  const gate=new Promise(resolve=>{release=resolve});
  const delayed='**/dot-editor.js';
  await page.route(delayed,async route=>{await gate;await route.continue().catch(()=>{})});
  try{
    await page.locator('.quest-actions .shop').tap({noWaitAfter:true});
    const shop=page.locator('#decorShop[open]');
    await shop.waitFor();
    assert.equal(await shop.getAttribute('aria-busy'),'true');
    await checkCard(shop);
    const first=shop.locator('#shopGallery li').first();
    await first.locator('small').filter({hasText:/^\d+P$/}).waitFor();
    assert.equal(await first.getByRole('button',{name:'구매',exact:true}).isDisabled(),true);
    assert.equal(await shop.locator('#shopNotice').innerText(),'');
    assert.equal(await shop.locator('#shopGallery').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
    assert.ok(await shop.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.equal(await shop.locator('.close').evaluate(el=>el.matches(':focus-visible')),false);
    assert.equal(await page.locator('#view').isVisible(),false);
    await shop.locator('.close').tap({noWaitAfter:true});
    await page.waitForURL(base+'/members#quests',{waitUntil:'commit'});
  }finally{release();await page.unroute(delayed)}
  console.log('PASS home, Dream Room and guestbook: all nine HUD destinations, coin icon/number, same room and layout after shop closes');
}
module.exports=check;
if(require.main===module)withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
    await join(page,base,'hud-destinations');
    const {user}=await (await page.request.get(base+'/api/members/me')).json();
    await check(page,base,user.id);
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
