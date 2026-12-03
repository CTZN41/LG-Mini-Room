const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const headers={'X-Miniroom':'1'};
(async()=>{
  // Older versions stored one directed row per add. Only mutual pairs were agreed to by both people.
  const {DatabaseSync}=require('node:sqlite');
  const {setupCommunity,setupFriendRequests}=await import('../community.mjs');
  const legacy=new DatabaseSync(':memory:');
  try{
    legacy.exec("CREATE TABLE members(id TEXT PRIMARY KEY);INSERT INTO members VALUES('A'),('B'),('C')");
    setupCommunity(legacy);
    legacy.exec("INSERT INTO member_friends VALUES('A','B'),('B','A'),('A','C')");
    for(let pass=0;pass<2;pass++){
      legacy.exec('BEGIN IMMEDIATE');setupFriendRequests(legacy);legacy.exec('COMMIT');
      assert.deepEqual(legacy.prepare('SELECT owner||friend AS pair FROM member_friends ORDER BY pair').all().map(row=>row.pair),['AB','BA']);
      assert.deepEqual(legacy.prepare('SELECT sender||recipient AS pair FROM friend_requests').all().map(row=>row.pair),['AC']);
    }
  }finally{legacy.close()}
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const width of [320,390])await withServer(async base=>{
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
      // A visited room is the home layout: the room switch and the page's room color say which room is shown.
      async function checkRoom(space){
        await p.locator('#nickname').filter({hasText:'의 방'}).waitFor();
        await p.locator('body[data-space="'+space+'"] .switch [data-space="'+space+'"][aria-pressed="true"]').waitFor();
        assert.match(p.url(),/\/miniroom\/home\?/);
        assert.equal(await p.locator('.badge').isHidden(),true,'no equipped-routine button on a visit');
        assert.equal(await p.locator('#shoot').count(),0,'no camera button on a visit');
      }
      const friendButton=p.locator('#copyUid');
      const errors=[];
      for(const tab of [p,h]){tab.on('pageerror',e=>errors.push(e.message));tab.setDefaultTimeout(15000)}
      await p.goto(base+'/members#search');await p.getByText('아직 추가한 친구가 없어요.').waitFor();
      await p.getByLabel('닉네임 또는 회원 ID').fill('구름'+width);
      await p.getByRole('button',{name:'검색',exact:true}).tap();
      const userRow=(list,id)=>p.locator('#'+list+' article[data-uid="'+id+'"]');
      await p.locator('#results article').first().waitFor();
      assert.equal(await p.locator('#results article').count(),2);
      const act=(ctx,me,friend,action)=>post(ctx,'friend',{owner:me,friend,action});
      const lists=async ctx=>(await ctx.request.get(base+'/api/members/friends')).json();
      const hostRequest=h.locator('#incomingFriends article[data-uid="'+visitor+'"]');
      await h.goto(base+'/members#search');await h.getByText('아직 추가한 친구가 없어요.').waitFor();
      await userRow('results',owner).getByRole('button',{name:'친구 신청'}).tap();
      await userRow('outgoingFriends',owner).getByText('수락 대기 중').waitFor();
      await p.reload();await userRow('outgoingFriends',owner).waitFor();
      await hostRequest.waitFor();
      assert.equal((await lists(guest)).members.length,0);assert.equal((await lists(host)).members.length,0);
      assert.equal((await act(guest,visitor,owner,'accept')).status(),409);
      assert.equal((await act(other,peer,visitor,'accept')).status(),409);
      assert.equal((await act(guest,owner,visitor,'accept')).status(),409);
      const reverse=await act(host,owner,visitor,'request');
      assert.equal((await reverse.json()).state,'incoming');assert.equal((await lists(host)).members.length,0);
      const duplicates=await Promise.all([act(guest,visitor,owner,'request'),post(guest,'friend',{owner:visitor,friend:owner,add:true})]);
      assert.ok(duplicates.every(r=>r.ok()));assert.equal((await lists(host)).incoming.length,1);
      await hostRequest.getByRole('button',{name:'거절'}).tap();await hostRequest.waitFor({state:'detached'});
      await userRow('outgoingFriends',owner).waitFor({state:'detached'});
      assert.equal((await lists(guest)).members.length,0);
      await act(guest,visitor,owner,'request');await p.reload();
      await userRow('outgoingFriends',owner).getByRole('button',{name:'신청 취소'}).tap();
      await userRow('outgoingFriends',owner).waitFor({state:'detached'});
      assert.equal((await lists(host)).incoming.length,0);assert.equal((await act(host,owner,visitor,'accept')).status(),409);
      await act(guest,visitor,owner,'request');await hostRequest.getByRole('button',{name:'수락'}).tap();
      await h.locator('#friends article[data-uid="'+visitor+'"]').waitFor();
      await userRow('friends',owner).waitFor();await p.reload();await userRow('friends',owner).waitFor();
      assert.equal((await lists(guest)).outgoing.length,0);assert.equal((await lists(host)).incoming.length,0);
      assert.equal((await act(host,owner,visitor,'accept')).status(),200);
      await post(host,'profile',{owner,nickname:'구름'+width,myPublic:true});
      await p.reload();
      await userRow('friends',owner).getByRole('button').tap();
      await p.locator('#friendDetail').getByRole('link',{name:'미니룸 방문'}).tap();
      await checkRoom('dream');
      await p.locator('.switch [data-space=my]').tap();
      await checkRoom('my');
      await post(host,'profile',{owner,nickname:'구름'+width,myPublic:false});
      await p.goto(base+'/members#search');
      await userRow('friends',owner).getByRole('button').tap();
      await p.locator('#friendDetail:modal').getByRole('button',{name:'친구 삭제'}).tap();
      const ask=p.locator('#removeFriendDialog:modal');await ask.getByText('친구를 삭제할까요?').waitFor();
      await ask.getByRole('button',{name:'취소',exact:true}).tap();assert.ok(await p.locator('#friendDetail:modal').isVisible(),'취소하면 친구 유지');
      await p.locator('#friendDetail:modal').getByRole('button',{name:'친구 삭제'}).tap();
      await p.keyboard.press('Escape');await ask.waitFor({state:'hidden'});
      assert.ok((await lists(host)).members.some(m=>m.id===visitor));
      await p.locator('#friendDetail:modal').getByRole('button',{name:'친구 삭제'}).tap();await ask.getByRole('button',{name:'삭제',exact:true}).tap();
      await p.getByText('아직 추가한 친구가 없어요.').waitFor();
      assert.equal((await lists(host)).members.length,0);
      async function befriend(ctx,id){
        assert.ok((await act(guest,visitor,id,'request')).ok());
        assert.ok((await act(ctx,id,visitor,'accept')).ok());
      }
      await befriend(host,owner);
      assert.ok((await post(other,'status',{owner:peer,message:'오늘도 좋은 하루 '.repeat(6).trim()})).ok());
      await post(other,'profile',{owner:peer,nickname:'구름'+width,myPublic:true});
      await p.locator('#randomRoom').tap();await p.waitForURL(u=>new URL(u).pathname==='/miniroom/home'&&new URL(u).searchParams.get('visit')===peer);
      await checkRoom('dream');
      await p.locator('.switch [data-space=my]').tap();
      await checkRoom('my');
      await p.locator('.switch [data-space=dream]').tap();
      await checkRoom('dream');
      const randomRoomUrl=p.url();
      assert.equal(new URL(randomRoomUrl).searchParams.get('random'),'1');
      // The friend's status message is the line under the name; the add-friend button sits beside the name.
      assert.equal(await p.locator('#editMessage').innerText(),'오늘도 좋은 하루 '.repeat(6).trim());
      assert.ok(await p.locator('#editMessage').evaluate(el=>el.scrollWidth>el.clientWidth||el.getBoundingClientRect().right<=innerWidth));
      const control=await friendButton.boundingBox(),nameBox=await p.locator('#nickname').boundingBox();
      assert.ok(control.x>=nameBox.x&&control.x+control.width<=width&&control.width>=28,'the add-friend button is beside the name');
      assert.equal(await friendButton.getAttribute('aria-label'),'친구 추가');
      await friendButton.tap();
      await p.locator('#copyUid[aria-label="친구 신청을 보냈어요"]').waitFor();assert.equal(await friendButton.isDisabled(),true);
      assert.equal((await lists(guest)).outgoing.filter(m=>m.id===peer).length,1);
      await p.reload();await p.locator('#copyUid[aria-label="친구 신청을 보냈어요"]').waitFor();

      await p.locator('#guest[href]').tap();await p.locator('#guestbook:visible').waitFor();
      await p.reload();await p.locator('#noteBack').tap();
      await p.waitForURL(u=>new URL(u).pathname==='/miniroom/home'&&new URL(u).searchParams.get('visit')===peer);
      await p.locator('.next-room').tap();await p.locator('#roomStatus').getByText('지금 구경할 새로운 드림룸이 없어요.').waitFor();
      assert.ok(await p.locator('#nickname').isVisible());
      await post(guest,'friend',{owner:visitor,friend:owner,add:false});
      const layout={layoutVersion:1,room:'A',theme:'pink',layouts:{A:[{id:17,k:'sofa',x:27,y:24,e:0,f:0,turn:0}],B:[],C:[]}};
      assert.ok((await post(host,'save',{owner,key:'dotroom',before:null,value:JSON.stringify(layout)})).ok());
      const response=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/members/room'&&new URL(r.url()).searchParams.get('id')===owner);
      await p.locator('.next-room').tap();
      await p.waitForURL(u=>new URL(u).searchParams.get('visit')===owner);
      await p.locator('#nickname').filter({hasText:'구름'+width+'의 방'}).waitFor();
      await p.locator('#copyUid[aria-label="친구 추가"]').waitFor();
      const rendered=await (await response).json();assert.equal(rendered.owner.id,owner);assert.deepEqual(rendered.items.map(o=>o.k),['sofa']);
      await p.locator('#roomImage:not([hidden])').waitFor();const first=await p.locator('#roomImage').getAttribute('src');
      await p.locator('.next-room').tap();await p.waitForURL(u=>new URL(u).searchParams.get('visit')===peer);
      await p.locator('#roomImage:not([hidden])').waitFor();
      await p.waitForFunction(old=>document.querySelector('#roomImage').getAttribute('src')!==old,first);
      await p.locator('#copyUid[aria-label="친구 신청을 보냈어요"]').waitFor();
      const receiver=await other.newPage();
      await receiver.goto(base+'/members?visit='+visitor+'&space=dream');
      await receiver.waitForURL(u=>new URL(u).pathname==='/miniroom/home');
      await receiver.locator('#copyUid[aria-label="친구 신청 수락"]').tap();
      await receiver.locator('#copyUid').waitFor({state:'hidden'});
      assert.ok((await lists(other)).members.some(m=>m.id===visitor));
      await p.reload();await p.locator('#nickname').filter({hasText:'의 방'}).waitFor();
      await p.locator('#copyUid').waitFor({state:'hidden'});   // already friends: no add-friend button
      // Your own id is not a visit.
      await receiver.goto(base+'/miniroom/home?visit='+peer+'&space=dream');
      await receiver.waitForURL(u=>new URL(u).pathname==='/miniroom/home'&&!new URL(u).searchParams.has('visit'));
      await receiver.close();await befriend(host,owner);
      await p.goto(base+'/members#search');await p.locator('#randomRoom').tap();
      await p.getByText('지금 구경할 새로운 드림룸이 없어요.').waitFor();
      assert.equal((await post(guest,'friend',{owner:visitor,friend:visitor,add:true})).status(),400);
      const dreamLayout={layoutVersion:1,room:'A',theme:'pink',layouts:{
        A:[{id:1,k:'sofa',x:28,y:20,e:0,f:0,turn:0}]
      }};
      assert.ok((await post(host,'save',{owner,key:'dotroom',before:JSON.stringify(layout),value:JSON.stringify(dreamLayout)})).ok());
      await h.goto(base+'/editor?space=dream&app=thinq&homeAction=overview');
      await h.locator('#shareRoom').tap();await h.locator('#shareLink:visible').waitFor();
      const dreamUrl=await h.locator('#shareLink').inputValue();await p.goto(dreamUrl);
      await p.waitForURL(u=>new URL(u).pathname==='/miniroom/home'&&new URL(u).searchParams.get('visit')===owner);
      await checkRoom('dream');
      const shared=await (await guest.request.get(base+'/api/members/room?'+new URLSearchParams({id:owner,space:'dream',layout:'A'}))).json();
      assert.deepEqual(shared.items.map(o=>[o.k,o.x,o.y]),[['sofa',28,20]]);
      const openShare=async()=>{
        await h.goto(base+'/editor?space=my&app=thinq&homeAction=overview');
        await h.locator('#shareRoom').tap();await h.locator('#shareDialog:modal').waitFor();
      };
      await openShare();await h.locator('#shareSettings:visible').waitFor();assert.ok(await h.locator('#shareLink').isHidden());
      await post(host,'profile',{owner,nickname:'구름'+width,myPublic:true});
      await openShare();await h.locator('#shareLink:visible').waitFor();
      const url=await h.locator('#shareLink').inputValue();
      assert.equal(new URL(url).searchParams.get('layout'),'A');
      if(width===390){
        await host.grantPermissions(['clipboard-read','clipboard-write'],{origin:base});
        await h.locator('#copyRoomLink').tap();
        assert.equal(await h.evaluate(()=>navigator.clipboard.readText()),url);
      }
      await p.goto(url);
      await p.waitForURL(u=>new URL(u).pathname==='/miniroom/home'&&new URL(u).searchParams.get('space')==='my');
      await checkRoom('my');
      await p.locator('#guest[href]').tap();await p.locator('#guestbook:visible').waitFor();
      await p.locator('#noteBack').tap();
      await p.waitForURL(u=>new URL(u).pathname==='/miniroom/home'&&new URL(u).searchParams.get('space')==='my');
      await checkRoom('my');
      await p.locator('#guest[href]').tap();await p.locator('#guestbook:visible').waitFor();
      await post(host,'profile',{owner,nickname:'구름'+width,myPublic:false});
      await p.getByLabel('방명록',{exact:true}).fill('철회 후');await p.getByRole('button',{name:'글 남기기'}).tap();
      await p.getByText('방을 열 수 없어요.').waitFor();
      assert.equal((await post(guest,'import',{owner:visitor,source:owner,share:'old'})).status(),404);
      // The shared 마이룸 link now shows the friend's 드림룸 and the 마이룸 button stays dimmed.
      await p.goto(url);await p.waitForURL(u=>new URL(u).pathname==='/miniroom/home');
      await checkRoom('dream');assert.equal(await p.locator('.switch [data-space=my]').isDisabled(),true);
      await post(host,'profile',{owner,nickname:'구름'+width,myPublic:true});
      await post(guest,'logout',{owner:visitor});await p.goto(url);
      await p.locator('#login input[name=username]').fill('guest'+width);
      await p.locator('#login input[name=password]').fill('123456');
      await p.locator('#login button[type=submit],#login button:not([type])').first().tap();
      await p.waitForURL(u=>new URL(u).pathname==='/miniroom/home'&&new URL(u).searchParams.get('visit')===owner);
      await checkRoom('my');
      assert.deepEqual(errors,[]);
      for(const ctx of [host,guest,other])await ctx.close();
      console.log('PASS',width,'동명 회원, 신청·거절·취소·상호 수락·삭제·복원, 무작위 방문과 빈 목록, 현재 방 공유·로그인 복귀·공개 철회');
    });
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
