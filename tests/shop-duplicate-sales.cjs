const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

async function run(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'miniroom-shop-catalog-'));
  const previous=process.env.MINIROOM_CATALOG_DB;
  const filename=path.join(dir,'catalog.db');
  try{
    fs.copyFileSync(previous||path.join(__dirname,'../data/lg_appliances.db'),filename);
    process.env.MINIROOM_CATALOG_DB=filename;
    await withServer(async(base,memberFile)=>{
      const browser=await chromium.launch({channel:'chrome'});
      const catalog=new DatabaseSync(filename),members=new DatabaseSync(memberFile);
      try{
        const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
        await join(page,base,'duplicate-shop');
        const {user}=await (await page.request.get(base+'/api/members/me')).json();
        const shop=()=>page.goto(base+'/shop?app=thinq&shopTab=sale');
        const notice=page.locator('#shopNotice'),rows=page.locator('#shopGallery [data-sku]');
        await shop();await notice.filter({hasText:'두 대 이상'}).waitFor();

        // Add a model after the server and catalog cache have already been used.
        const code='QASHOP-DUP-01',key='catalog:monitor:'+code,single='catalog:fridge:M876GBC472';
        const scan=()=>page.request.get(base+'/api/catalog/scan?code='+code).then(r=>r.json());
        assert.equal((await scan()).status,'not_found');
        catalog.prepare(`INSERT INTO products(category,product_name,model_name,title_model,group_id,image_id,image_filename,photo_review_status)
          SELECT category,product_name,?,?,group_id,image_id,image_filename,photo_review_status FROM products WHERE model_name='27U411A' LIMIT 1`).run(code,code);
        assert.equal((await scan()).status,'collectible');
        const stateKey='lg-miniroom.state';
        const put=members.prepare('INSERT INTO saves(owner,key,value) VALUES(?,?,?) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value');
        const read=key=>JSON.parse(members.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(user.id,key).value);
        put.run(user.id,stateKey,JSON.stringify({schemaVersion:1,revision:1,collection:[key,single],stock:{[key]:5,[single]:1},dreamLayout:{},myLayout:{},savedRoutines:[]}));
        const item=id=>({id,k:key,x:25+id*12,y:20,e:0,f:0,turn:0});
        const layout={layoutVersion:1,room:'A',theme:'pink',layouts:{A:[1,2,3,4,5].map(item)}};
        put.run(user.id,'dotroom',JSON.stringify(layout));
        const sell=(item,ticket=randomUUID(),quantity=1)=>page.request.post(base+'/api/members/trade',{headers:{'X-Miniroom':'1'},data:{owner:user.id,kind:'sell',item,ticket,quantity}});
        for(const invalid of ['catalog:monitor:NOT-IN-DB','floor_lamp','catalog:fridge:'+code,'catalog:monitor:%']){
          assert.equal((await (await sell(invalid)).json()).code,'item-unlisted');
        }
        await shop();await rows.getByRole('button',{name:'수납 후 판매'}).waitFor();
        assert.equal(await rows.count(),1);assert.ok(await rows.getByRole('button').isDisabled());
        assert.equal((await (await sell(key)).json()).code,'stock-in-use');
        assert.equal((await (await sell(single)).json()).code,'last-unit');
        layout.layouts.A=layout.layouts.A.slice(0,2);
        put.run(user.id,'dotroom',JSON.stringify(layout));
        await shop();await rows.getByRole('button',{name:'판매 +30P'}).click();
        const count=page.getByRole('spinbutton',{name:'판매 수량'});
        assert.equal(await count.getAttribute('max'),'3');
        for(const invalid of [0,1.5,4]){
          await count.fill(String(invalid));assert.ok(await page.locator('#shopSubmit').isDisabled());
          assert.ok(!(await sell(key,randomUUID(),invalid)).ok());
        }
        await page.getByRole('button',{name:'취소',exact:true}).click();
        assert.equal(read(stateKey).stock[key],5);
        await rows.getByRole('button',{name:'판매 +30P'}).click();
        assert.equal(await count.inputValue(),'1');
        await page.getByRole('button',{name:'수량 늘리기'}).click();
        await page.getByRole('button',{name:'수량 늘리기'}).click();
        assert.ok(await page.getByRole('button',{name:'수량 늘리기'}).isDisabled());
        assert.equal(await page.locator('#shopTotal').innerText(),'받을 포인트 90P');
        assert.deepEqual(await page.locator('.shop-offer-actions button').allTextContents(),['판매','취소']);
        const tradeRequest=page.waitForRequest(r=>r.url().endsWith('/api/members/trade')&&r.method()==='POST');
        await page.locator('#shopSubmit').click();
        const {ticket}= (await tradeRequest).postDataJSON();
        await notice.filter({hasText:'90P를 받고 판매했어요'}).waitFor();
        assert.ok((await sell(key,ticket,3)).ok());
        assert.equal((await sell(key,ticket,2)).status(),409);
        assert.equal(read(stateKey).stock[key],2);
        layout.layouts.A=layout.layouts.A.slice(0,1);
        put.run(user.id,'dotroom',JSON.stringify(layout));
        const responses=await Promise.all([sell(key),sell(key)]);
        assert.deepEqual(responses.map(r=>r.status()).sort(),[200,409]);
        assert.equal((await responses.find(r=>r.status()===409).json()).code,'last-unit');
        await shop();await notice.filter({hasText:'두 대 이상'}).waitFor();
        assert.equal(await rows.count(),0);assert.equal(read(stateKey).stock[key],1);
        assert.deepEqual(read(stateKey).collection,[key,single]);
        assert.deepEqual(read('dotroom'),layout);
        assert.equal(members.prepare("SELECT sum(points) n FROM rewards WHERE owner=? AND kind='sell'").get(user.id).n,120);
        console.log('PASS new live catalog model, duplicate-only shop, placed and last units protected, concurrent sales and balance');
      }finally{members.close();catalog.close();await browser.close()}
    });
  }finally{
    if(previous===undefined)delete process.env.MINIROOM_CATALOG_DB;else process.env.MINIROOM_CATALOG_DB=previous;
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});
