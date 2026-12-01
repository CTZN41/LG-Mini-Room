const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const prior=[];
const headers={'X-Miniroom':'1'};
withServer(async base=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const width of [320,390]){
      const opts={viewport:{width,height:width===320?568:844},isMobile:true,hasTouch:true};
      const host=await browser.newContext(opts),guest=await browser.newContext(opts),other=await browser.newContext(opts);
      const post=(ctx,path,data)=>ctx.request.post(base+'/api/members/'+path,{headers,data});
      async function join(ctx,name,nickname){
        const res=await post(ctx,'join',{username:name+width,nickname,name,password:'123456'});
        assert.equal(res.status(),201);return (await res.json()).id;
      }
      const owner=await join(host,'host','구름'+width);
      const visitor=await join(guest,'guest','손님'+width);
      const peer=await join(other,'peer','구름'+width);
      const p=await guest.newPage(),h=await host.newPage();
      const errors=[];
      for(const tab of [p,h]){tab.on('pageerror',e=>errors.push(e.message));tab.setDefaultTimeout(15000)}
      await p.goto(base+'/members#search');await p.getByText('아직 추가한 친구가 없어요.').waitFor();
      await p.getByLabel('닉네임 또는 회원 ID').fill('구름'+width);
      await p.getByRole('button',{name:'검색',exact:true}).tap();
      const userRow=(list,id)=>p.locator('#'+list+' article[data-uid="'+id+'"]');
      await p.locator('#results article').first().waitFor();
      assert.equal(await p.locator('#results article').count(),2);
      await userRow('results',owner).getByText('친구 추가').tap();
      await userRow('friends',owner).waitFor();await p.reload();await userRow('friends',owner).waitFor();
      const request=await post(guest,'friend',{owner:visitor,friend:owner,add:true});
      assert.ok(request.ok());
      assert.equal((await (await guest.request.get(base+'/api/members/friends')).json()).members.length,1);
      await userRow('friends',owner).getByRole('button',{name:'친구 삭제'}).tap();
      await p.getByText('아직 추가한 친구가 없어요.').waitFor();
      await post(guest,'friend',{owner:visitor,friend:owner,add:true});
      // Exclude earlier viewport accounts so exactly one stranger is eligible.
      for(const id of prior)await post(guest,'friend',{owner:visitor,friend:id,add:true});
      await p.locator('#randomRoom').tap();await p.locator('#visitUid').waitFor();
      assert.equal(new URL(p.url()).searchParams.get('visit'),peer);
      await p.locator('#nextRandomRoom').tap();await p.getByText('지금 구경할 새로운 드림룸이 없어요.').waitFor();
      assert.ok(await p.locator('#visit').isVisible());
      await post(guest,'friend',{owner:visitor,friend:owner,add:false});
      const layout={layoutVersion:1,room:'A',theme:'pink',layouts:{A:[{id:17,k:'sofa',x:27,y:24,e:0,f:0,turn:0}],B:[],C:[]}};
      assert.ok((await post(host,'save',{owner,key:'dotroom',before:null,value:JSON.stringify(layout)})).ok());
      const response=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/members/room'&&new URL(r.url()).searchParams.get('id')===owner);
      await p.locator('#nextRandomRoom').tap();
      await p.locator('#visitUid').getByText('#'+owner,{exact:true}).waitFor();
      assert.match(await p.locator('#visitTitle').innerText(),new RegExp('구름'+width));
      const rendered=await (await response).json();assert.equal(rendered.owner.id,owner);assert.deepEqual(rendered.items.map(o=>o.k),['sofa']);
      await p.locator('#preview:not([aria-busy])').waitFor();const first=await p.locator('#preview').evaluate(c=>c.toDataURL());
      await p.locator('#nextRandomRoom').tap();await p.locator('#visitUid').getByText('#'+peer,{exact:true}).waitFor();
      await p.locator('#preview:not([aria-busy])').waitFor();assert.notEqual(await p.locator('#preview').evaluate(c=>c.toDataURL()),first);
      await post(guest,'friend',{owner:visitor,friend:owner,add:true});
      await post(guest,'friend',{owner:visitor,friend:peer,add:true});
      await p.goto(base+'/members#search');await p.locator('#randomRoom').tap();
      await p.getByText('지금 구경할 새로운 드림룸이 없어요.').waitFor();
      assert.equal((await post(guest,'friend',{owner:visitor,friend:visitor,add:true})).status(),400);
      const dreamLayout={layoutVersion:1,room:'C',theme:'pink',layouts:{
        A:[],B:[],C:[{id:1,k:'sofa',x:28,y:20,e:0,f:0,turn:0}]
      }};
      assert.ok((await post(host,'save',{owner,key:'dotroom',before:JSON.stringify(layout),value:JSON.stringify(dreamLayout)})).ok());
      await h.goto(base+'/editor?space=dream&app=thinq&homeAction=overview&room=C');
      await h.locator('#shareRoomTool').tap();await h.locator('#shareLink:visible').waitFor();
      const dreamUrl=await h.locator('#shareLink').inputValue();await p.goto(dreamUrl);
      await p.getByText('#'+owner+' · C 현관 투존').waitFor();
      const shared=await (await guest.request.get(base+'/api/members/room?'+new URLSearchParams({id:owner,space:'dream',layout:'C'}))).json();
      assert.deepEqual(shared.items.map(o=>[o.k,o.x,o.y]),[['sofa',28,20]]);
      const openShare=async()=>{
        await h.goto(base+'/editor?space=my&app=thinq&homeAction=overview&room=B');
        await h.locator('#shareRoom').tap();await h.locator('#shareDialog:modal').waitFor();
      };
      await openShare();await h.locator('#shareSettings:visible').waitFor();assert.ok(await h.locator('#shareLink').isHidden());
      await post(host,'profile',{owner,nickname:'구름'+width,myPublic:true});
      await openShare();await h.locator('#shareLink:visible').waitFor();
      const url=await h.locator('#shareLink').inputValue();
      assert.equal(new URL(url).searchParams.get('layout'),'B');
      if(width===390){
        await host.grantPermissions(['clipboard-read','clipboard-write'],{origin:base});
        await h.locator('#copyRoomLink').tap();
        assert.equal(await h.evaluate(()=>navigator.clipboard.readText()),url);
      }
      await p.goto(url);await p.getByText('#'+owner+' · B L자 거실').waitFor();
      await p.locator('#visitNotes').tap();await p.locator('#guestbook:visible').waitFor();
      await post(host,'profile',{owner,nickname:'구름'+width,myPublic:false});
      await p.getByLabel('방명록',{exact:true}).fill('철회 후');await p.getByRole('button',{name:'글 남기기'}).tap();
      await p.getByText('방을 열 수 없어요.').waitFor();
      assert.equal((await post(guest,'import',{owner:visitor,source:owner,share:'old'})).status(),404);
      await p.goto(url);await p.getByText('방을 열 수 없어요.').waitFor();assert.ok(await p.locator('#visit').isHidden());
      await post(host,'profile',{owner,nickname:'구름'+width,myPublic:true});
      await post(guest,'logout',{owner:visitor});await p.goto(url);
      await p.locator('#login input[name=username]').fill('guest'+width);
      await p.locator('#login input[name=password]').fill('123456');
      await p.locator('#login button[type=submit],#login button:not([type])').first().tap();
      await p.waitForURL(url);await p.getByText('#'+owner+' · B L자 거실').waitFor();
      assert.deepEqual(errors,[]);prior.push(owner,visitor,peer);
      for(const ctx of [host,guest,other])await ctx.close();
      console.log('PASS',width,'동명 회원, 추가·삭제·복원, 무작위 방문과 빈 목록, 현재 방 공유·로그인 복귀·공개 철회');
    }
  }finally{await browser.close()}
}).catch(e=>{console.error(e);process.exitCode=1});
