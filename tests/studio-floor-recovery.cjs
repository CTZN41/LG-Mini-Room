const assert=require('node:assert/strict');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const join=require('./support/join.cjs');

withServer(async(base,file)=>{
  const {restoreStudios}=await import('../room-floor-history.mjs');
  const browser=await chromium.launch({channel:'chrome'}),db=new DatabaseSync(file);
  let backup;
  try{
    const rectangle=(width,depth)=>Array.from({length:width*depth},(_,i)=>[i%width,Math.floor(i/width)]).filter(([x,y])=>x>=2||y>=2);
    const threeDeck=[[0,0],[1,0],[1,1]];
    const fourDeck=[[0,0],[1,0],[0,1],[1,1]];
    async function member(name,width,depth,deck,stair,phoneWidth=390){
      const page=await browser.newPage({viewport:{width:phoneWidth,height:phoneWidth===360?780:844},isMobile:true,hasTouch:true});
      await join(page,base,name);
      const owner=(await (await page.request.get(base+'/api/members/me')).json()).user.id;
      const items=[{id:1,k:'floor_lamp',x:5,y:36,f:0,e:0}];
      const layout={room:'A',theme:'pink',layouts:{A:items},stash:[]};
      db.prepare("INSERT INTO saves VALUES(?,'dotroom',?)").run(owner,JSON.stringify(layout));
      const cells=rectangle(width,depth);
      if(cells.length)db.prepare("INSERT INTO room_cells VALUES(?,'A',?)").run(owner,JSON.stringify(cells));
      if(deck)db.prepare("INSERT INTO room_lofts VALUES(?,'A',?,?)").run(owner,JSON.stringify(deck),JSON.stringify(stair));
      return {page,owner,cells};
    }
    const narrow=await member('compat-eight',2,4,threeDeck,{x:0,y:32,dir:'front'},360);
    const long=await member('compat-long',3,6,fourDeck,{x:124,y:48,dir:'right'});
    const flat=await member('compat-flat',2,4,null);
    const furnished=await member('compat-base',2,2,null);
    const changed=await member('compat-edited',2,4,null);
    const state=id=>JSON.parse(db.prepare("SELECT value FROM saves WHERE owner=? AND key='dotroom'").get(id).value);
    const write=(id,s)=>db.prepare("UPDATE saves SET value=? WHERE owner=? AND key='dotroom'").run(JSON.stringify(s),id);
    const backupFile=path.join(path.dirname(file),'before.sqlite');
    db.prepare('VACUUM INTO ?').run(backupFile);
    backup=new DatabaseSync(backupFile);
    backup.exec('DROP TABLE room_geometry_versions; DROP TABLE studio_floors');
    for(const m of [narrow,long,flat,changed]){
      const s=state(m.owner);
      Object.assign(s.layouts.A[0],{x:6,y:m===changed?68:66});
      write(m.owner,s);
    }
    db.exec("UPDATE room_lofts SET stair=json_set(stair,'$.y',json_extract(stair,'$.y')+30)");
    const fresh=await member('compat-new',2,2,null);
    const empty=await member('compat-empty',2,2,null);write(empty.owner,{room:'A',layouts:{A:[]}});
    const open=async(m,space='dream',suffix='')=>{
      await m.page.goto(base+'/editor?app=thinq&space='+space+suffix);
      await m.page.waitForFunction(()=>typeof DotScene!=='undefined'&&DotScene.bg('A','pink')&&document.querySelector('#view').getAttribute('aria-busy')!=='true'&&document.querySelector('#scene').width>1);
      return m.page.evaluate(()=>{const r=DotScene.roomData('A');return [r.W,r.D]});
    };
    const shot=async(m,name)=>{
      if(process.env.STUDIO_SHOTS)await m.page.screenshot({path:path.join(process.env.STUDIO_SHOTS,name+'.png')});
    };
    assert.deepEqual(await open(narrow),[124,248]);await shot(narrow,'loft-before');
    assert.deepEqual(await open(flat),[124,248]);await shot(flat,'single-before');
    const dry=restoreStudios(backup,db);
    assert.deepEqual(dry,{eligible:4,withLoft:2,withoutLoft:2,alreadyRestored:0,changedSinceBackup:1});
    assert.equal(state(narrow.owner).layouts.A[0].y,66);
    db.exec('BEGIN IMMEDIATE');
    assert.deepEqual(restoreStudios(backup,db,{apply:true}),dry);
    db.exec('COMMIT');
    assert.equal(restoreStudios(backup,db,{apply:true}).alreadyRestored,4);
    assert.deepEqual([state(flat.owner).layouts.A[0].x,state(flat.owner).layouts.A[0].y],[6,36]);
    assert.equal(state(changed.owner).layouts.A[0].y,68);
    const shrink=async m=>{
      await m.page.locator('#overview').tap();await m.page.locator('#overviewEdit').tap();
      await m.page.locator('#overviewExpand').tap();await m.page.locator('[data-mode=shrink]').tap();
    };
    const selectEnd=async m=>m.page.getByRole('button',{name:'줄일 수 있는 끝 칸 선택'}).tap();
    const confirm=async m=>{
      const res=m.page.waitForResponse(r=>r.url().endsWith('/room-shrink')&&r.request().postDataJSON().quote!==true);
      await m.page.locator('#expandBuy:enabled').tap();assert.equal((await res).status(),200);
    };
    assert.deepEqual(await open(narrow),[124,128]);await shot(narrow,'loft-after');await shrink(narrow);
    assert.match(await narrow.page.locator('#shrinkDetail').innerText(),/먼저 복층을 4평/);
    await narrow.page.locator('[data-layer=loft]').tap();await selectEnd(narrow);await confirm(narrow);
    await narrow.page.locator('[data-layer=ground]').tap();await selectEnd(narrow);await confirm(narrow);
    assert.equal(db.prepare("SELECT json_array_length(cells) AS n FROM room_cells WHERE owner=? AND room='A'").get(narrow.owner).n,3);
    assert.deepEqual(await open(long),[186,192]);await shrink(long);await selectEnd(long);await confirm(long);
    assert.deepEqual(await open(flat),[124,128]);await shot(flat,'single-after');await shrink(flat);await selectEnd(flat);await confirm(flat);
    await open(flat);
    assert.equal(await flat.page.evaluate(()=>DotScene.blocksOf('A').length),3);
    assert.deepEqual(await open(flat,'my'),[124,124]);
    assert.deepEqual(await open(furnished),[124,64]);await shrink(furnished);
    assert.match(await furnished.page.locator('#shrinkDetail').innerText(),/기본 8평/);
    assert.deepEqual(await open(fresh),[124,124]);assert.deepEqual(await open(empty),[124,124]);
    assert.deepEqual(await open(fresh,'dream','&visit='+long.owner),[186,192]);
    assert.equal(await fresh.page.locator('#overviewEdit').isVisible(),false);
    // The two standalone editor layouts have no purchasable floor grid.
    assert.deepEqual(await fresh.page.evaluate(async()=>{
      await DotScene.load(['B','C']);
      return ['B','C'].map(room=>{
        const {W,D}=DotScene.roomData(room);
        const applied=DotScene.setExpansion(room,{cells:[[0,2]],geometry:'studio'});
        const after=DotScene.roomData(room);
        return !applied&&after.W===W&&after.D===D;
      });
    }),[true,true]);
    console.log('PASS 스튜디오 복원 · 복층 두 평면/단층 확장/기존 기본/신규 빈 방/마이룸/방문 · 360×780 및 390×844');
  }finally{backup?.close();db.close();await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
