// BGM playlist: API limits, audio serving, owner editing UI, autoplay in a friend's room, repeat/shuffle.
// Uses six 3-second tones in a temp folder instead of the real library, so it runs without data/bgm/.
const assert=require('node:assert/strict');
const {mkdtemp,writeFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {chromium}=require('playwright');
const withServer=require('./member-server.cjs');
const headers={'X-Miniroom':'1'};

function wav(seconds,frequency){
  const rate=8000,n=rate*seconds,buffer=Buffer.alloc(44+n*2);
  buffer.write('RIFF',0);buffer.writeUInt32LE(36+n*2,4);buffer.write('WAVEfmt ',8);buffer.writeUInt32LE(16,16);
  buffer.writeUInt16LE(1,20);buffer.writeUInt16LE(1,22);buffer.writeUInt32LE(rate,24);buffer.writeUInt32LE(rate*2,28);
  buffer.writeUInt16LE(2,32);buffer.writeUInt16LE(16,34);buffer.write('data',36);buffer.writeUInt32LE(n*2,40);
  for(let i=0;i<n;i++)buffer.writeInt16LE(Math.round(Math.sin(2*Math.PI*frequency*i/rate)*3000),44+i*2);
  return buffer;
}
const ids=['t1','t2','t3','t4','t5','t6'];

(async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'miniroom-bgm-'));
  const manifest=ids.map((id,index)=>({id,title:'테스트 곡 '+(index+1),originalTitle:'Test '+(index+1),artist:'Tester',
    category:index<3?'밝고 경쾌':'잔잔·휴식',durationSec:3,license:'CC0',sourceUrl:'https://example.test/'+id,file:id+'.wav',bytes:0,sha256:'x'}));
  for(const [index,id] of ids.entries())await writeFile(path.join(dir,id+'.wav'),wav(3,330+index*110));
  await writeFile(path.join(dir,'tracks.json'),JSON.stringify(manifest));
  process.env.MINIROOM_BGM_DIR=dir;process.env.MINIROOM_BGM_MANIFEST=path.join(dir,'tracks.json');
  try{
    await withServer(async base=>{
      const post=(context,route,data)=>context.request.post(base+'/api/members/'+route,{headers,data});
      const requested=page=>{const files=[];page.on('request',r=>{const m=new URL(r.url()).pathname.match(/^\/bgm\/(.+)$/);if(m)files.push(decodeURIComponent(m[1]))});return files};
      const title=page=>page.locator('#bgm strong');
      const pressed=page=>page.locator('#bgm .transport').getAttribute('aria-pressed');
      const launch=args=>chromium.launch({channel:'chrome',args});
      let hostId;
      const browser=await launch(['--autoplay-policy=no-user-gesture-required']);
      try{
        const mobile=()=>browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
        const host=await mobile(),guest=await mobile(),anonymous=await mobile();
        const join=async(context,name)=>{
          const r=await post(context,'join',{name,nickname:name,username:name,password:'012345'});
          assert.equal(r.status(),201);return (await r.json()).id;
        };
        hostId=await join(host,'호스트');await join(guest,'손님');

        // --- library and audio files ---
        const library=await (await anonymous.request.get(base+'/api/bgm/tracks')).json();
        assert.equal(library.tracks.length,6);
        assert.deepEqual(Object.keys(library.tracks[0]).sort(),['artist','category','durationSec','file','id','license','originalTitle','sourceUrl','title']);
        const full=await anonymous.request.get(base+'/bgm/t1.wav');
        assert.equal(full.status(),200);assert.equal(full.headers()['accept-ranges'],'bytes');assert.equal(full.headers()['content-type'],'audio/wav');
        const part=await anonymous.request.get(base+'/bgm/t1.wav',{headers:{Range:'bytes=0-99'}});
        assert.equal(part.status(),206);assert.match(part.headers()['content-range'],/^bytes 0-99\/\d+$/);assert.equal((await part.body()).length,100);
        assert.equal((await anonymous.request.get(base+'/bgm/t1.wav',{headers:{Range:'bytes=9999999-'}})).status(),416);
        for(const bad of ['/bgm/nope.wav','/bgm/..%2Ftracks.json','/bgm/%E0%A4%A','/bgm/tracks.json'])
          assert.equal((await anonymous.request.get(base+bad)).status(),404,bad);

        // --- saving a playlist: 1-5 known tracks, no repeats, switches required ---
        assert.equal((await post(anonymous,'music',{playlist:['t1'],repeat:true,shuffle:false})).status(),401);
        assert.deepEqual((await (await host.request.get(base+'/api/members/music')).json()).bgm,{playlist:[],repeat:true,shuffle:false});
        const save=(playlist,repeat=true,shuffle=false)=>post(host,'music',{owner:hostId,playlist,repeat,shuffle});
        assert.equal((await save(ids)).status(),200,'there is no track limit');
        assert.equal((await save(['t1','t2'],true,true)).status(),400,'repeat and shuffle are exclusive');
        assert.equal((await save(['t1','nope'])).status(),400,'unknown track');
        assert.equal((await save(['t1','t1'])).status(),400,'duplicate track');
        assert.equal((await post(host,'music',{owner:hostId,playlist:['t1']})).status(),400,'missing switches');
        assert.equal((await post(host,'music',{owner:hostId,playlist:'t1',repeat:true,shuffle:false})).status(),400,'not a list');
        assert.equal((await save(['t1','t2','t3','t4','t5'],false,true)).status(),200,'5 tracks');
        assert.deepEqual((await (await host.request.get(base+'/api/members/music')).json()).bgm,{playlist:['t1','t2','t3','t4','t5'],repeat:false,shuffle:true});
        assert.equal((await save(['t3'])).status(),200,'1 track');
        assert.equal((await save([])).status(),200,'cleared');
        assert.equal((await save(['t1','t2','t3'],true,false)).status(),200);
        assert.deepEqual((await (await guest.request.get(base+'/api/members/music')).json()).bgm,{playlist:[],repeat:true,shuffle:false},'only the caller changes');
        const room=await (await guest.request.get(base+'/api/members/room?id='+hostId+'&space=dream')).json();
        assert.deepEqual(room.bgm,{playlist:['t1','t2','t3'],repeat:true,shuffle:false},'visitors read the owner playlist');

        // --- the owner picks tracks on the phone ---
        const mine=await host.newPage();mine.setDefaultTimeout(20000);
        const mineErrors=[];mine.on('pageerror',e=>mineErrors.push(e.message));
        const mineFiles=requested(mine);
        await save([]);
        await mine.goto(base+'/miniroom/home?space=dream');
        await mine.locator('#bgm .pick').click();
        await mine.locator('#music').waitFor();
        assert.ok(await mine.locator('#music .count').isHidden());
        assert.doesNotMatch(await mine.locator('#music').innerText(),/0곡/);
        assert.equal(await mine.locator('#music .track-row').count(),6);
        await mine.locator('#music .cats').getByRole('button',{name:'잔잔·휴식'}).click();
        assert.equal(await mine.locator('#music .track-row:visible').count(),3);
        await mine.locator('#music .cats').getByRole('button',{name:'전체'}).click();
        const row=id=>mine.locator('#music .track-row[data-id='+id+']');
        for(const id of ['t3','t1','t2'])await row(id).locator('.track').click();
        assert.equal(await row('t3').locator('em').innerText(),'1');assert.equal(await row('t2').locator('em').innerText(),'3');
        assert.equal(await mine.locator('#music .count').innerText(),'3곡');
        assert.equal(await mine.locator('#music > p').innerText(),'','no instruction text under the title');
        for(const id of ['t4','t5','t6'])await row(id).locator('.track').click();
        assert.equal(await mine.locator('#music .count').innerText(),'6곡','there is no limit');
        assert.equal(await row('t6').locator('em').innerText(),'6');
        for(const id of ['t4','t5','t6'])await row(id).locator('.track').click();
        assert.equal(await mine.locator('#music .queue-toggle').innerText(),'플레이리스트 3곡');
        // Repeat and random play are alternatives: turning one on turns the other off; both off is allowed.
        const on=mode=>mine.locator('#music [data-mode='+mode+']').getAttribute('aria-checked');
        assert.equal(await on('repeat'),'true');assert.equal(await on('shuffle'),'false');
        await mine.locator('#music [data-mode=shuffle]').click();
        assert.equal(await on('shuffle'),'true');assert.equal(await on('repeat'),'false','shuffle turns repeat off');
        await mine.locator('#music [data-mode=repeat]').click();
        assert.equal(await on('repeat'),'true');assert.equal(await on('shuffle'),'false','repeat turns shuffle off');
        await mine.locator('#music [data-mode=repeat]').click();
        assert.equal(await on('repeat'),'false');assert.equal(await on('shuffle'),'false','both can be off');
        await mine.locator('#music [data-mode=shuffle]').click();
        // The playlist button shows every chosen track at once, in play order, and reorders or removes them.
        const queue=mine.locator('#music .queue-row');
        await mine.locator('#music .queue-toggle').click();
        assert.equal(await mine.locator('#music .track-row:visible').count(),0,'the list is replaced by the playlist');
        assert.deepEqual(await queue.evaluateAll(rows=>rows.map(r=>r.dataset.id)),['t3','t1','t2']);
        const order=()=>queue.evaluateAll(rows=>rows.map(r=>r.dataset.id));
        assert.equal(await queue.nth(0).getByRole('button',{name:/위로|아래로/}).count(),0,'no arrow buttons');
        assert.equal(await queue.nth(0).getByRole('button',{name:/빼기/}).count(),1);
        // Drag the first row below the second one.
        const drag=async(from,to)=>{
          const grip=await queue.nth(from).locator('.grip').boundingBox(),target=await queue.nth(to).boundingBox();
          const x=grip.x+grip.width/2,y=grip.y+grip.height/2;
          await mine.mouse.move(x,y);await mine.mouse.down();
          await mine.mouse.move(x,y+(from<to?1:-1)*8,{steps:3});
          await mine.mouse.move(x,target.y+target.height/2+(from<to?6:-6),{steps:10});
          await mine.mouse.up();
        };
        await drag(0,1);
        assert.deepEqual(await order(),['t1','t3','t2']);
        await drag(2,0);
        assert.deepEqual(await order(),['t2','t1','t3']);
        // The arrow keys on a focused grip do the same, and focus stays on the moved track.
        await queue.nth(0).locator('.grip').focus();await mine.keyboard.press('ArrowDown');await mine.keyboard.press('ArrowDown');
        assert.deepEqual(await order(),['t1','t3','t2']);
        assert.equal(await mine.evaluate(()=>document.activeElement.closest('.queue-row')?.dataset.id),'t2');
        // The cross removes a track; choosing it again puts it at the end.
        await queue.nth(2).getByRole('button',{name:/빼기/}).click();
        assert.deepEqual(await order(),['t1','t3']);
        await mine.locator('#music .queue-toggle').click();
        assert.equal(await row('t2').locator('em').isVisible(),false,'no label on tracks that are not chosen');
        await row('t2').locator('.track').click();
        await mine.locator('#music .queue-toggle').click();
        assert.deepEqual(await order(),['t1','t3','t2']);
        await mine.locator('#music .queue-toggle').click();
        assert.equal(await row('t1').locator('em').innerText(),'1');assert.equal(await row('t3').locator('em').innerText(),'2');
        await row('t1').locator('.preview').click();
        await mine.waitForFunction(()=>document.querySelector('#music .track-row[data-id=t1] .preview').textContent==='■');
        await mine.locator('#music .apply').click();
        await mine.locator('#music').waitFor({state:'hidden'});
        assert.deepEqual((await (await host.request.get(base+'/api/members/music')).json()).bgm,{playlist:['t1','t3','t2'],repeat:false,shuffle:true});
        // Saving starts the new playlist at once, and the bar shows what is playing.
        await mine.waitForFunction(()=>document.querySelector('#bgm .transport').getAttribute('aria-pressed')==='true');
        assert.match(await mine.locator('#bgm small').innerText(),/BGM · 미니룸 · \d\/3/);
        assert.ok(mineFiles.includes('t1.wav'),'preview played');

        // --- own home starts by itself, round after round ---
        assert.equal((await save(['t1','t2'],false,false)).status(),200);
        mineFiles.length=0;
        await mine.goto(base+'/miniroom/home?space=dream');
        await title(mine).getByText('테스트 곡 1',{exact:true}).waitFor();
        await mine.waitForFunction(()=>document.querySelector('#bgm .transport').getAttribute('aria-pressed')==='true');
        await title(mine).getByText('테스트 곡 2',{exact:true}).waitFor({timeout:6000});
        // Repeat is off: after the last track the music ends and the bar waits for a tap.
        await mine.waitForFunction(()=>document.querySelector('#bgm .transport').getAttribute('aria-pressed')==='false',null,{timeout:6000});
        assert.deepEqual(mineFiles,['t1.wav','t2.wav']);
        // The bar follows the theme color chosen in settings (html[data-tone]).
        const barColors=()=>mine.evaluate(()=>[getComputedStyle(document.querySelector('#bgm')).backgroundColor,getComputedStyle(document.querySelector('#bgm .music-meter i')).backgroundColor]);
        const pink=await barColors();
        await mine.evaluate(()=>document.documentElement.setAttribute('data-tone','blue'));
        const blue=await barColors();assert.notDeepEqual(blue,pink,'blue theme changes the bar');
        await mine.evaluate(()=>document.documentElement.setAttribute('data-tone','gold'));
        assert.notDeepEqual(await barColors(),blue,'gold theme changes the bar');

        // --- friends hear the owner's playlist as soon as they enter the room ---
        assert.equal((await save(['t1','t2','t3'],true,false)).status(),200);
        const visit=await guest.newPage();visit.setDefaultTimeout(20000);
        const visitErrors=[];visit.on('pageerror',e=>visitErrors.push(e.message));
        const visitFiles=requested(visit);
        await visit.goto(base+'/members?visit='+hostId+'&space=dream');
        await visit.locator('#nickname').filter({hasText:'호스트의 방'}).waitFor();
        await visit.waitForFunction(()=>document.querySelector('#bgm .transport').getAttribute('aria-pressed')==='true');
        await title(visit).getByText('테스트 곡 1',{exact:true}).waitFor();
        assert.match(await visit.locator('#bgm small').innerText(),/호스트의 BGM · 1\/3/);
        // Moving from the room to its guestbook is a page change; the room keeps playing.
        await visit.locator('#guest[href]').click();await visit.locator('#guestbook:visible').waitFor();
        assert.equal(await pressed(visit),'true');
        // Repeat is on: 1 -> 2 -> 3 -> 1 again.
        await title(visit).getByText('테스트 곡 3',{exact:true}).waitFor({timeout:9000});
        await title(visit).getByText('테스트 곡 1',{exact:true}).waitFor({timeout:6000});
        // The next button skips ahead; the transport button pauses and resumes.
        await visit.locator('#bgm .skip').click();
        await title(visit).getByText('테스트 곡 2',{exact:true}).waitFor();
        assert.equal(await visit.locator('#bgm .transport rect').count(),2,'playing shows a pause icon, not a text mark');
        await visit.locator('#bgm .transport').click();
        assert.equal(await pressed(visit),'false');
        assert.equal(await visit.locator('#bgm .transport rect').count(),0,'paused shows a play icon');
        await visit.locator('#bgm .transport').click();
        await visit.waitForFunction(()=>document.querySelector('#bgm .transport').getAttribute('aria-pressed')==='true');
        // Leaving the room for the friend list ends the music.
        await visit.goto(base+'/members#search');
        await visit.locator('#friends').waitFor({state:'attached'});
        assert.equal(await pressed(visit),'false');

        // --- shuffle plays every track once per round ---
        assert.equal((await save(['t1','t2','t3'],false,true)).status(),200);
        // Remember which track the bar showed at each position of the first round (the browser caches repeats, so
        // network requests are not a reliable count).
        await visit.addInitScript(()=>addEventListener('DOMContentLoaded',()=>{
          window.__round={};
          new MutationObserver(()=>{
            const place=document.querySelector('#bgm small').textContent.match(/ · (\d)\/3/);
            if(place)window.__round[place[1]]??=document.querySelector('#bgm strong').textContent;
          }).observe(document.querySelector('#bgm'),{subtree:true,childList:true,characterData:true});
        }));
        await visit.goto(base+'/members?visit='+hostId+'&space=dream');
        await visit.waitForFunction(()=>Object.keys(window.__round).length===3,null,{timeout:9000});
        assert.deepEqual(Object.values(await visit.evaluate(()=>window.__round)).sort(),['테스트 곡 1','테스트 곡 2','테스트 곡 3'],'one round covers every track once');

        // --- a missing audio folder is reported, not silent (t6 was never fetched, so it cannot come from cache) ---
        assert.equal((await save(['t6'],true,false)).status(),200);
        await rm(path.join(dir,'t6.wav'));
        await visit.goto(base+'/members?visit='+hostId+'&space=dream');
        await title(visit).getByText('음원을 불러오지 못했어요',{exact:true}).waitFor();

        // Leave the owner with a playable list for the strict-browser check below.
        assert.equal((await save(['t2'],true,false)).status(),200);

        // --- no pages threw ---
        assert.deepEqual(mineErrors,[]);assert.deepEqual(visitErrors,[]);
        await host.close();await guest.close();await anonymous.close();
      }finally{await browser.close()}

      // --- browsers that refuse sound before a tap: the room waits, then plays on the first tap ---
      const strict=await launch(['--autoplay-policy=document-user-activation-required']);
      try{
        const context=await strict.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
        const join=await post(context,'join',{name:'조용',nickname:'조용',username:'strict',password:'012345'});
        assert.equal(join.status(),201);
        // Chrome decides by its own history whether a page may start sound; make the refusal certain so this test checks the room's behavior.
        await context.addInitScript(()=>{
          let tapped=false;const play=HTMLMediaElement.prototype.play;
          for(const type of ['pointerup','keydown'])addEventListener(type,()=>{tapped=true},true);
          HTMLMediaElement.prototype.play=function(){return tapped?play.apply(this,arguments):Promise.reject(new DOMException('blocked','NotAllowedError'))};
        });
        const hostPage=await context.newPage();hostPage.setDefaultTimeout(20000);
        await hostPage.goto(base+'/members?visit='+hostId+'&space=dream');
        await hostPage.locator('#nickname').filter({hasText:'호스트의 방'}).waitFor();
        await hostPage.locator('#bgm small').getByText('탭하면 재생').waitFor();
        assert.equal(await hostPage.locator('#bgm .transport').getAttribute('aria-pressed'),'false');
        await hostPage.locator('#nickname').tap();
        await hostPage.waitForFunction(()=>document.querySelector('#bgm .transport').getAttribute('aria-pressed')==='true');
        assert.ok(!(await hostPage.locator('#bgm small').innerText()).includes('탭하면 재생'));
        await context.close();
      }finally{await strict.close()}
      console.log('PASS BGM playlist: limits, audio serving, picker, autoplay in friend rooms, repeat, shuffle, missing files, blocked autoplay');
    });
  }finally{await rm(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
