const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const headers={'X-Miniroom':'1'};
const empty=()=>({schemaVersion:1,revision:0,collection:[],dreamLayout:{},myLayout:{},savedRoutines:[]});
withServer(async (base,dbFile)=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const [width,height]=(process.argv[2]||'390x844').split('x').map(Number);
    const ctx=()=>browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true});
    const [host,writer,other]=[await ctx(),await ctx(),await ctx()];
    const post=(c,path,data)=>c.request.post(base+'/api/members/'+path,{headers,data});
    const get=async(c,path)=>(await c.request.get(base+'/api/members/'+path)).json();
    const join=async(c,nickname)=>{
      const r=await post(c,'join',{name:nickname,username:nickname,password:'012345',nickname});
      assert.equal(r.status(),201);const {id}=await r.json();
      assert.ok((await post(c,'save',{owner:id,key:'lg-miniroom.state',value:JSON.stringify(empty()),before:null})).ok());
      return id;
    };
    const owner=await join(host,'주인'),author=await join(writer,'작성자'),stranger=await join(other,'제3자');
    const room=(c)=>get(c,'room?'+new URLSearchParams({id:owner,space:'dream'}));
    const note=await (await post(writer,'note',{owner:author,source:owner,space:'dream',message:'놀러왔어요'})).json();
    const noteId=note.guestbook[0].id;
    const comment=(c,id,data)=>post(c,'comment',{owner:id,source:owner,noteId,...data});

    // 댓글은 방명록 작성자와 방 주인만 달 수 있다.
    assert.equal((await comment(other,stranger,{message:'끼어들기'})).status(),403);
    assert.equal((await comment(host,owner,{message:'어서 와요',private:false})).status(),201);
    assert.equal((await comment(writer,author,{message:'둘만 아는 얘기',private:true})).status(),201);
    assert.equal((await comment(host,owner,{message:'주인의 비밀 답',private:true})).status(),201);
    assert.equal((await comment(host,owner,{message:'  '})).status(),400);
    assert.equal((await comment(host,owner,{message:'가'.repeat(201)})).status(),400);
    assert.equal((await post(writer,'comment',{owner:author,source:owner,noteId:99999,message:'없는 글'})).status(),404);

    // 비공개 댓글은 작성자·주인에게만 보이고, 다른 사람에게는 내용도 작성자도 없는 자리표시만 내려간다.
    const forStranger=(await room(other)).guestbook[0];
    assert.equal(forStranger.canComment,false);
    assert.deepEqual(forStranger.comments.map(c=>[c.hidden??false,c.message??null,c.nickname??null]),[[false,'어서 와요','주인'],[true,null,null],[true,null,null]]);
    assert.doesNotMatch(JSON.stringify(forStranger),/둘만 아는 얘기|주인의 비밀 답/);
    for(const c of [host,writer]){
      const seen=(await room(c)).guestbook[0];
      assert.equal(seen.canComment,true);
      assert.deepEqual(seen.comments.map(x=>x.message),['어서 와요','둘만 아는 얘기','주인의 비밀 답']);
      assert.deepEqual(seen.comments.map(x=>x.private),[false,true,true]);
    }

    // 삭제: 본인 댓글만, 주인은 모두.
    const ids=(await room(host)).guestbook[0].comments.map(c=>c.id);
    assert.equal((await post(writer,'comment-delete',{owner:author,source:owner,commentId:ids[0]})).status(),403);
    assert.equal((await post(other,'comment-delete',{owner:stranger,source:owner,commentId:ids[1]})).status(),403);
    assert.equal((await post(writer,'comment-delete',{owner:author,source:owner,commentId:ids[1]})).status(),200);
    assert.equal((await post(host,'comment-delete',{owner:owner,source:owner,commentId:ids[2]})).status(),200);
    assert.deepEqual((await room(host)).guestbook[0].comments.map(c=>c.message),['어서 와요']);

    // 새 댓글 표시: 읽은 곳까지만 지워지고, 읽음 표시가 앞서 나가 이후 댓글을 가리지 못한다.
    const fresh=async c=>(await room(c)).guestbook[0].newComments;
    assert.equal(await fresh(writer),true,'작성자는 주인의 댓글이 새 댓글');assert.equal(await fresh(host),false,'내가 쓴 댓글은 새 댓글이 아님');
    assert.equal((await post(writer,'read-comments',{owner:author,source:owner,lastComment:1e9})).status(),200);
    assert.equal(await fresh(writer),false);
    assert.equal((await comment(host,owner,{message:'한 번 더',private:false})).status(),201);
    assert.equal(await fresh(writer),true,'읽음 표시는 실제 댓글을 넘지 못한다');
    assert.equal(await fresh(other),false,'참여자가 아니면 새 댓글 표시가 없다');
    assert.equal((await post(writer,'read-comments',{owner:author,source:owner,lastComment:-1})).status(),400);

    // 화면: 참여자에게만 댓글 입력, 비공개 체크박스, 삭제, 새 댓글 표시.
    const errors=[];
    const wp=await writer.newPage(),hp=await host.newPage(),op=await other.newPage();
    for(const p of [wp,hp,op]){p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(e.message))}
    const book=base+'/members?visit='+owner+'&space=dream#guestbook';
    await op.goto(book);await op.locator('#notes li').first().waitFor();
    assert.equal(await op.locator('.note-reply').count(),0,'제3자는 댓글 입력이 없다');
    assert.equal(await op.locator('.note-delete').count(),0);

    await wp.goto(book);await wp.locator('#notes li .note-new').waitFor();
    await wp.locator('.note-reply summary').tap();
    await wp.locator('.note-reply input[name=message]').fill('보라색 방 예뻐요');
    await wp.locator('.note-private input').check();
    await wp.locator('.note-reply button').tap();
    await wp.locator('.note-comment',{hasText:'보라색 방 예뻐요'}).locator('.note-lock').waitFor();
    assert.equal(await wp.locator('#status').innerText(),'비공개 댓글을 남겼어요.');
    await op.reload();await op.locator('#notes li').first().waitFor();
    assert.equal(await op.locator('.note-comment[data-hidden]').count(),1);
    assert.equal(await op.locator('.note-comment[data-hidden]').innerText(),'🔒 비공개 댓글이에요');
    assert.doesNotMatch(await op.locator('#notes').innerText(),/보라색 방 예뻐요/);
    await wp.reload();await wp.locator('#notes li').first().waitFor();
    assert.equal(await wp.locator('.note-new').count(),0,'한 번 본 댓글은 다음에 NEW가 아니다');

    // 주인: 내 방명록에는 글 입력이 없고 새 댓글 표시와 답글, 모든 댓글 삭제가 있다.
    await hp.goto(book);await hp.locator('#notes li .note-new').waitFor();
    assert.equal(await hp.locator('#guestbook').isVisible(),false);assert.equal(await hp.locator('#noteTarget').isVisible(),false);
    assert.equal(await hp.locator('.note-comment').count(),3);
    const commentCard=hp.locator('.note-comment',{hasText:'보라색 방 예뻐요'});
    const commentTrash=commentCard.getByRole('button',{name:'작성자의 댓글 삭제',exact:true});
    assert.equal(await commentTrash.innerText(),'');
    assert.equal(await commentTrash.locator('use').getAttribute('href'),'/home-icons.svg#trash');
    const [cardBox,trashBox]=await Promise.all([commentCard.boundingBox(),commentTrash.boundingBox()]);
    assert.ok(trashBox.x>=cardBox.x+cardBox.width/2 && trashBox.x+trashBox.width<=cardBox.x+cardBox.width);
    assert.ok(trashBox.y>=cardBox.y && trashBox.y+trashBox.height<=cardBox.y+cardBox.height);
    hp.once('dialog',d=>d.dismiss());
    await hp.locator('.note-comment',{hasText:'보라색 방 예뻐요'}).locator('.note-delete').tap();
    assert.equal(await hp.locator('.note-comment').count(),3,'취소하면 지워지지 않는다');
    hp.once('dialog',d=>d.accept());
    await hp.locator('.note-comment',{hasText:'보라색 방 예뻐요'}).locator('.note-delete').tap();
    await hp.locator('.note-comment',{hasText:'보라색 방 예뻐요'}).waitFor({state:'detached'});
    assert.equal(await hp.locator('.note-comment').count(),2);
    // Keep a separate private My Room post while deleting the Dream Room thread.
    assert.ok((await post(host,'profile',{owner,nickname:'주인',myPublic:true})).ok());
    const otherNote=await (await post(writer,'note',{owner:author,source:owner,space:'my',message:'남겨둘 글'})).json();
    const keepId=otherNote.guestbook[0].id;
    assert.ok((await post(writer,'comment',{owner:author,source:owner,noteId:keepId,message:'남겨둘 댓글'})).ok());
    for(const [viewer,id] of [[writer,author],[other,stranger]]){
      assert.equal((await post(viewer,'note-delete',{owner:id,noteId})).status(),403);
    }
    assert.equal(await wp.getByRole('button',{name:'글 삭제',exact:true}).count(),0);
    assert.equal(await op.getByRole('button',{name:'글 삭제',exact:true}).count(),0);
    const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(dbFile);
    try{
      db.exec("CREATE TRIGGER test_stop_delete BEFORE DELETE ON guest_notes BEGIN SELECT RAISE(ABORT,'rollback test'); END");
      assert.equal((await post(host,'note-delete',{owner,noteId})).status(),500);
      assert.equal(db.prepare('SELECT count(*) n FROM note_comments WHERE note_id=?').get(noteId).n,2);
      db.exec('DROP TRIGGER test_stop_delete');
      await hp.goto(book.replace('space=dream','space=my'));
      const original=hp.locator('li.note').filter({hasText:'놀러왔어요'});
      const remove=original.getByRole('button',{name:'글 삭제',exact:true});
      const header=original.locator('header.note-top');
      assert.equal(await header.locator('button svg use').getAttribute('href'),'/home-icons.svg#trash');
      assert.equal(await remove.innerText(),'');
      const [bar,icon]=await Promise.all([header.boundingBox(),remove.boundingBox()]);
      assert.ok(icon.x>=bar.x+bar.width/2 && icon.x+icon.width<=bar.x+bar.width+1);
      assert.ok(icon.y>=bar.y && icon.y+icon.height<=bar.y+bar.height+1);
      await remove.tap();
      const dialog=hp.getByRole('dialog',{name:'작성자 님이 남긴 방명록 글을 삭제할까요?'});
      assert.equal(await dialog.locator('p').innerText(),'이 글에 달린 댓글 2개도 함께 삭제돼요.');
      await dialog.getByRole('button',{name:'취소'}).tap();assert.ok(await original.isVisible());
      await remove.tap();await dialog.getByRole('button',{name:'삭제',exact:true}).tap();
      await original.waitFor({state:'detached'});
      assert.equal(db.prepare('SELECT count(*) n FROM note_comments WHERE note_id=?').get(noteId).n,0);
      for(const p of [hp,wp,op]){
        await p.reload();await p.locator('#notes li').getByText('남겨둘 글',{exact:true}).waitFor();
        assert.equal(await p.locator('#notes li.note').count(),1);
        assert.equal(await p.locator('#notes .note-comment p').innerText(),'남겨둘 댓글');
      }
      assert.ok((await post(host,'note-delete',{noteId:keepId})).ok());
      const next=await (await post(writer,'note',{owner:author,source:owner,space:'dream',message:'다음 글'})).json();
      assert.ok(next.guestbook[0].id>keepId);
      assert.equal((await post(host,'note-delete',{noteId:keepId})).status(),404);
    }finally{db.close()}
    assert.deepEqual(errors,[]);
    console.log(width+'x'+height,'PASS 방명록 댓글: 작성자·주인만 작성, 비공개 자리표시, 삭제 권한, 새 댓글 표시, 내 방 입력창 숨김');
  }finally{await browser.close()}
});
