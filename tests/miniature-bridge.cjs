const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {execFileSync,spawn} = require('node:child_process');
const {createHash} = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');
const {tmpdir} = require('node:os');
const {chromium} = require('playwright');
const withServer = require('./member-server.cjs');
const python = process.env.MINIROOM_PYTHON || (process.platform==='win32'?'python':'python3');

// The laptop program reads miniroom_v3.ino's lines: sleep and low speeds still count as on, start-up messages are not replies.
// Lights: the ceiling button reports lights 1·2·3 (EVT CEILING 110), the mood button and the bedtime routine a brightness.
function bridgeParsing() {
  const events = ['EVT TV ON','EVT AIR SLEEP','EVT FAN LOW','EVT FAN OFF','EVT LIGHT MOOD 25','EVT AIR OFF',
    'EVT LIGHT MOOD2 30 80','EVT LIGHT MOOD2 0 0','EVT LIGHT MOOD2 20 101','EVT CEILING 110','EVT CEILING 000','EVT LIGHT CEILING 0','EVT LIGHT MOOD 0','EVT LIGHT MOOD 10','EVT LIGHT ALL 50','EVT CEILING 12'];
  const script = "import sys,json;sys.path.insert(0,'tools');import miniature_bridge as b;n=int(sys.argv[1]);"+
    "print(json.dumps([b.parse_event(l) for l in sys.argv[2:2+n]]+[bool(b.REPLY.match(l)) for l in sys.argv[2+n:]]+"+
    "[b.COMMANDS['ceiling'],b.COMMANDS['mood']]))";
  const out = execFileSync(python, ['-c', script, String(events.length), ...events,
    'OK TV OFF -> SLEEP ROUTINE','ERR FAN OFF/LOW/MID/HIGH','OK LIGHT CEILING 100','LCD OK (0x27)','OLED OK (0x3C)','READY'],
    {cwd:path.join(__dirname,'..'), encoding:'utf8', env:{...process.env, PYTHONDONTWRITEBYTECODE:'1'}});
  assert.deepEqual(JSON.parse(out), [['tv','on'],['purifier','on','sleep'],['air','on'],['air','off'],['mood','on',25],['purifier','off'],
    null,null,null,['ceiling','on','110'],['ceiling','off','000'],['ceiling','off'],['mood','off',0],['mood','on',10],null,null,
    true,true,true,false,false,false,
    {on:'LIGHT CEILING 100',off:'LIGHT CEILING 0'},{on:'LIGHT MOOD 100',off:'LIGHT MOOD 0'}]);
  console.log('PASS 중계 프로그램: miniroom_v3.ino의 EVT·OK·ERR 줄 해석(천장·간접 조명 포함)');
}

function bridgeStartup() {
  const script = `
import json, os, sys
from types import SimpleNamespace
from unittest.mock import patch
sys.path.insert(0, "tools")
import miniature_bridge as bridge

def simulate(ready):
    calls = []
    fail_once = True
    class Server:
        def call(self, path, body=None, timeout=10):
            nonlocal fail_once
            if path.startswith("next"):
                raise KeyboardInterrupt
            if ready and body == {"device": "air", "power": "off"} and fail_once:
                fail_once = False
                raise OSError("temporary disconnect")
            calls.append([body["device"], body["power"]])

    server = Server()
    board = SimpleNamespace(ready=SimpleNamespace(is_set=lambda: ready))
    def forward(server, board):
        device, power = bridge.parse_event("EVT FAN LOW")
        server.call("event", {"device": device, "power": power})
    def thread(target, args, daemon):
        return SimpleNamespace(start=lambda: target(*args))

    with patch.object(bridge, "Server", return_value=server), \\
         patch.object(bridge, "Board", return_value=board), \\
         patch.object(bridge, "forward_events", forward), \\
         patch.object(bridge.threading, "Thread", thread), \\
         patch.object(bridge.time, "sleep"), patch.object(bridge, "log"):
        try:
            bridge.main()
        except KeyboardInterrupt:
            return calls

os.environ["MINIROOM_MINIATURE_KEY"] = "test-miniature-key"
sys.argv = ["bridge", "--server", "http://127.0.0.1", "--port", "TEST"]
bridge.COMMANDS["extra"] = {"on": "EXTRA ON"}
print(json.dumps([simulate(True), simulate(False)]))
`;
  const out = execFileSync(python, ['-c', script], {
    cwd:path.join(__dirname,'..'), encoding:'utf8', env:{...process.env, PYTHONDONTWRITEBYTECODE:'1'}
  });
  assert.deepEqual(JSON.parse(out), [
    [['tv','off'],['tv','off'],['air','off'],['purifier','off'],['ceiling','off'],['mood','off'],['air','on']],
    [['air','on']]
  ]);
  console.log('PASS bridge applies queued state after startup sync and preserves the board state without READY');
}

// My Room ↔ Arduino miniature: commands go out through the laptop program, the miniature's own changes come back.
const KEY = 'test-miniature-key';
const shots = process.env.MINIATURE_SHOTS;
const shot = async (page,name) => { if (shots) await page.screenshot({path:path.join(shots,name+'.png')}); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const unitId = demoId => 'thinq-' + createHash('sha256').update(demoId).digest('hex');
const linkedTv = unitId('demo-tv'), otherTv = unitId('demo-tv-2');
const lightUnits = [[unitId('demo-mood-1'),'GKW-MD082','조명','침대 무드등 1'],[unitId('demo-mood-2'),'GKW-MD082','조명','침대 무드등 2'],
  ['thinq-switch-3','TMCS3W4W','조명 스위치','천장 3구 스위치'],['thinq-switch-2','TMCS2W4W','조명 스위치','침대 2구 스위치']];

async function api(base,file) {
  const bridge = (route, body) => fetch(base+'/api/miniature/'+route, {method:body?'POST':'GET',
    headers:{Authorization:'Bearer '+KEY,'Content-Type':'application/json'}, body:body&&JSON.stringify(body)});
  const join = async username => {
    const response = await fetch(base+'/api/members/join', {method:'POST', headers:{'X-Miniroom':'1','Content-Type':'application/json'},
      body:JSON.stringify({name:'시연', nickname:'시연', username, password:'012345'})});
    assert.ok(response.ok);
    return {id:(await response.json()).id, cookie:response.headers.get('set-cookie').split(';')[0]};
  };
  const demo = await join('miniature-demo'), other = await join('someone-else');
  assert.equal(demo.id, '00000001');
  const member = (who, route, body, headers={'X-Miniroom':'1'}) => fetch(base+'/api/miniature/'+route, {method:body?'POST':'GET',
    headers:{Cookie:who.cookie,'Content-Type':'application/json',...headers}, body:body&&JSON.stringify(body)});

  // Only the listed demo account sees the miniature; other accounts and strangers do not.
  assert.equal((await member(other,'status')).status, 404);
  assert.equal((await fetch(base+'/api/miniature/status')).status, 404);
  assert.equal((await member(demo,'command',{device:'tv',power:'on'},{})).status, 403, '출처 헤더 없는 명령 거절');
  assert.equal((await fetch(base+'/api/miniature/next?wait=0',{headers:{Authorization:'Bearer wrong'}})).status, 401);
  assert.equal((await member(demo,'command',{device:'fridge',power:'on'})).status, 400);
  let state = await (await member(demo,'status')).json();
  assert.equal(state.connected, false);
  assert.deepEqual(state.devices, {tv:'off', air:'off', purifier:'off', ceiling:'off', mood:'off'});
  assert.deepEqual(state.patterns, {ceiling:'000'});
  assert.equal((await member(demo,'command',{device:'ceiling',power:'on'})).status,409,'벽 조명을 놓기 전에는 천장 조명 명령 거절');
  assert.equal(state.bindings.tv,linkedTv);
  assert.equal((await member(demo,'command',{device:'tv',deviceId:otherTv,power:'on'})).status,400);
  assert.equal((await member(demo,'command',{device:'tv',deviceId:linkedTv,power:'on'})).status,409);
  const layoutKey='lg-miniroom.dot.my.thinq';
  const db=new DatabaseSync(file);
  try{
    db.prepare('INSERT INTO saves(owner,key,value) VALUES(?,?,?)').run(demo.id,layoutKey,JSON.stringify({layouts:{A:[
      {deviceId:linkedTv,k:'catalog:tv:55LX1QKNA'}, {deviceId:state.bindings.air,k:'catalog:ac:SQ06BCJWBJ'},
      {id:7,k:'wall_light'}, {id:8,k:'catalog:light:GKW-MD082',deviceId:unitId('demo-mood-1')}, {id:9,k:'catalog:light:GKW-MD082',exhibit:true}
    ]}}));
  }finally{db.close()}
  const command=(device,power)=>member(demo,'command',{device,power,deviceId:state.bindings[device]});

  // A command waits for the board; the board's answer confirms the power.
  const waiting = bridge('next?wait=5000');
  await wait(100);
  const sent = (await (await command('tv','on')).json()).command;
  const {commands} = await (await waiting).json();
  assert.deepEqual(commands.map(c => [c.id, c.device, c.power]), [[sent.id, 'tv', 'on']]);
  await bridge('result', {id:sent.id, ok:true, reply:'OK TV ON'});
  state = await (await member(demo,'status')).json();
  assert.equal(state.connected, true);
  assert.equal(state.devices.tv, 'on');
  assert.equal(state.commands.at(-1).status, 'ok');

  const air=(mode,power='on')=>member(demo,'command',{device:'air',power,mode,deviceId:state.bindings.air});
  assert.equal((await air('sleep')).status,400);
  assert.equal((await air('dry','off')).status,400);
  assert.equal((await air('dry')).status,409);
  await bridge('next?wait=0&air=mode');
  for(const mode of ['cool','dry','fan']){
    const {command:sent}=await (await air(mode)).json();
    assert.equal(sent.mode,mode);
    assert.equal((await (await bridge('next?wait=0')).json()).commands.length,0);
    const [next]=(await (await bridge('next?wait=0&air=mode')).json()).commands;
    assert.deepEqual([next.id,next.mode],[sent.id,mode]);
    await bridge('result',{id:sent.id,ok:true,reply:mode==='cool'?'OK FAN MID':'OK FAN LOW'});
    assert.equal((await (await bridge('event',{device:'air',power:'on'})).json()).airMode,mode);
  }
  await bridge('event',{device:'air',power:'off'});
  // A failure leaves the power as it was; a change made on the miniature itself is reported back.
  const failed = (await (await command('air','on')).json()).command;
  await bridge('next?wait=0');
  await bridge('result', {id:failed.id, ok:false, reply:'ERR AC'});
  state = await (await member(demo,'status')).json();
  assert.equal(state.devices.air, 'off');
  assert.equal(state.commands.at(-1).status, 'failed');
  state = await (await bridge('event', {device:'purifier', power:'on'})).json();
  assert.equal(state.devices.purifier, 'on');

  for(const pattern of [111,['100']]){
    assert.equal((await member(demo,'command',{device:'ceiling',power:'on',pattern})).status,400);
    assert.equal((await bridge('event',{device:'ceiling',power:'on',pattern})).status,400);
  }
  // Lights: wall lights drive the three ceiling lights, mood lamps the bed lights, each on its own.
  assert.equal((await member(demo,'command',{device:'ceiling',power:'on',pattern:'000'})).status,400,'켜기인데 모두 꺼진 모양');
  const ceiling=(await (await member(demo,'command',{device:'ceiling',power:'on',pattern:'100'})).json()).command;
  const mood=(await (await member(demo,'command',{device:'mood',power:'on'})).json()).command;
  const outgoing=(await (await bridge('next?wait=0')).json()).commands;
  assert.deepEqual(outgoing.map(c=>[c.device,c.power,c.pattern]),[['ceiling','on','100'],['mood','on',undefined]]);
  assert.equal(Object.hasOwn(outgoing[1],'pattern'),false);
  await bridge('result',{id:ceiling.id,ok:true,reply:'OK LIGHT CEILING 100'});
  await bridge('result',{id:mood.id,ok:true,reply:'OK LIGHT MOOD 100'});
  state = await (await member(demo,'status')).json();
  assert.equal(state.devices.ceiling,'on');assert.equal(state.devices.mood,'on');
  assert.equal(state.patterns.ceiling,'100','마이룸이 켠 벽 조명 모양을 그대로 기억');
  for(const pattern of ['110','111','011','001','000','010','101']){
    const power=pattern==='000'?'off':'on';
    const result=await member(demo,'command',{device:'ceiling',power,pattern});
    assert.equal(result.status,200);
    const {commands}=await (await bridge('next?wait=0')).json();
    assert.deepEqual(commands.map(c=>[c.device,c.power,c.pattern]),[['ceiling',power,pattern]]);
    await bridge('result',{id:commands[0].id,ok:true});
    assert.equal((await (await member(demo,'status')).json()).patterns.ceiling,pattern);
  }
  // The ceiling button on the board steps through its lights; the bedtime routine turns the ceiling off and dims the bed lights.
  assert.equal((await bridge('event',{device:'ceiling',power:'on',pattern:'011'})).status,200);
  state = await (await member(demo,'status')).json();
  assert.equal(state.patterns.ceiling,'011');
  assert.equal((await bridge('event',{device:'ceiling',power:'off',pattern:'110'})).status,400);
  assert.equal((await bridge('event',{device:'mood',power:'on',pattern:'110'})).status,400);
  state = await (await bridge('event',{device:'ceiling',power:'off'})).json();
  assert.equal(state.devices.ceiling,'off');assert.equal(state.patterns.ceiling,'000');
  state = await (await bridge('event',{device:'mood',power:'off'})).json();
  assert.equal(state.devices.mood,'off');
  assert.equal(state.devices.tv,'on','조명은 TV와 따로 움직임');

  const sendLevel=level=>member(demo,'command',{device:'mood',power:'on',level});
  assert.equal((await sendLevel(40)).status,409,'Power-only bridge cannot adjust brightness');
  await bridge('next?wait=0&mood=level');
  for(const level of [[],[100],101,-1,2.5,'10',0,null]){
    assert.equal((await sendLevel(level)).status,400);
  }
  assert.equal((await member(demo,'command',{device:'mood',power:'on',levels:[30,80]})).status,400);
  assert.equal((await bridge('event',{device:'mood',power:'on',levels:[30,80]})).status,400);
  assert.equal((await (await bridge('event',{device:'mood',power:'on',levels:[35,35]})).json()).moodLevel,35);
  await bridge('event',{device:'mood',power:'off',level:0});
  assert.equal((await sendLevel(45)).status,200);
  assert.equal((await (await bridge('next?wait=0')).json()).commands.length,0);
  const shared=(await (await bridge('next?wait=0&mood=level')).json()).commands[0];
  assert.equal(shared.level,45);
  await bridge('result',{id:shared.id,ok:false});
  assert.equal((await (await member(demo,'status')).json()).moodLevel,0);
  await bridge('next?wait=0');
  // Without anyone answering, a command times out after nine seconds.
  const lost = (await (await command('tv','off')).json()).command;
  await wait(9300);
  state = await (await member(demo,'status')).json();
  assert.equal(state.commands.find(c => c.id === lost.id).status, 'timeout');
  assert.equal(state.devices.tv, 'on');
  await bridge('event', {device:'tv', power:'off'});
  await bridge('event', {device:'purifier', power:'off'});
  const cleanup=new DatabaseSync(file);
  try{cleanup.prepare('DELETE FROM saves WHERE owner=? AND key=?').run(demo.id,layoutKey)}
  finally{cleanup.close()}
  console.log('PASS 미니어처 API: 시연 계정만 사용, 명령→보드→결과, 실패·응답 없음, 기기 상태 동기화');
}

async function browserFlow(base,file) {
  // My Room still shows the TV on from before, but the board restarts with everything off when the program opens its port.
  const keyed = (route, body) => fetch(base+'/api/miniature/'+route, {method:body?'POST':'GET',
    headers:{Authorization:'Bearer '+KEY,'Content-Type':'application/json'}, body:body&&JSON.stringify(body)});
  assert.equal((await (await keyed('event',{device:'tv',power:'on'})).json()).devices.tv, 'on');
  // The laptop program in fake mode stands in for the USB board.
  let bridge = spawn(python,
    [path.join(__dirname,'..','tools','miniature_bridge.py'), '--server', base, '--fake'],
    {env:{...process.env, MINIROOM_MINIATURE_KEY:KEY, PYTHONIOENCODING:'utf-8'}, windowsHide:true, stdio:['ignore','pipe','pipe']});
  let bridgeLog = '';
  bridge.stdout.on('data', chunk => bridgeLog += chunk);
  bridge.stderr.on('data', chunk => bridgeLog += chunk);
  for (let i = 0; !bridgeLog.includes('모두 꺼짐'); i++) { assert.ok(i < 100, '시작 동기화 없음: '+bridgeLog); await wait(100); }
  assert.equal((await (await keyed('event',{device:'air',power:'off'})).json()).devices.tv, 'off', '중계 프로그램 시작 시 모두 꺼짐');
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const ctx = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
    const page = await ctx.newPage();
    const errors = [];page.on('pageerror', e => errors.push(e.message));
    const addTv = async route => {
      const response = await route.fetch();
      if(!response.ok())return route.fulfill({response});
      const data = await response.json();
      const original = data.devices?.find(device=>device.id===linkedTv);
      if(original)data.devices=data.devices.filter(d=>!lightUnits.some(([id])=>id===d.id));
      if(original)data.devices.push({...original,id:otherTv,name:'침실 TV'},
        // The demo home's Hejhome mood lamps and the two switches, as the demo account has them.
        ...lightUnits.map(([id,modelCode,category,name])=>({...original,id,modelCode,category,name,kind:undefined,capability:undefined})));
      await route.fulfill({response,json:data});
    };
    await page.route('**/api/thinq/devices',addTv);
    await page.route('**/api/my-appliances',addTv);
    const login = await ctx.request.post(base+'/api/members/login', {headers:{'X-Miniroom':'1'}, data:{username:'miniature-demo', password:'012345'}});
    assert.ok(login.ok());

    for (const [count,name] of [[1,'거실 TV'],[2,'거실 에어컨'],[3,'거실 공기청정기'],[4,'침실 TV']]) {
      await page.goto(base+'/?tab=devices');
      await page.locator('.registered-device').filter({hasText:name}).tap();
      await page.locator('#registeredDetail[open]').waitFor();
      await page.getByRole('button',{name:'방에 놓기'}).tap();
      await page.getByRole('button',{name:'여기에 놓기'}).tap();
      await page.waitForFunction(count => (JSON.parse(roomStorage.getItem('lg-miniroom.dot.my.thinq')||'null')
        ?.layouts?.A||[]).filter(o => o.deviceId).length === count, count);
      await page.evaluate(() => roomStorage.whenSynced?.());
    }
    // Spread the three apart so each one can be tapped.
    await page.evaluate(async duplicateId => {
      const layout = JSON.parse(roomStorage.getItem('lg-miniroom.dot.my.thinq'));
      const spots = [[30,40],[66,34],[44,74],[57,49]];
      layout.layouts.A.filter(o => o.deviceId).forEach((o,i) => { [o.x,o.y] = spots[i]; });
      const duplicate=layout.layouts.A.findIndex(item=>item.deviceId===duplicateId);
      if(duplicate<0)throw Error('Second TV was not placed');
      layout.layouts.A.unshift(...layout.layouts.A.splice(duplicate,1));
      roomStorage.setItem('lg-miniroom.dot.my.thinq', JSON.stringify(layout));
      await roomStorage.whenSynced?.();
    },otherTv);
    await page.goto(base+'/editor?space=my&app=thinq');
    await page.getByRole('button',{name:'배치 편집',exact:true}).waitFor();
    await page.evaluate(() => {
      const paint = DotScene.paint;
      DotScene.paint = function(ctx,room,tone,items,selected,fx){ window.liveFx = fx?.appliances || {}; paint(ctx,room,tone,items,selected,fx); };
    });
    const placed = await page.evaluate(() => JSON.parse(roomStorage.getItem('lg-miniroom.dot.my.thinq')).layouts.A.filter(o => o.deviceId));
    const ids = {tv:placed.find(o=>o.deviceId===linkedTv)?.id, otherTv:placed.find(o=>o.deviceId===otherTv)?.id,
      air:placed.find(o => /ac/i.test(o.k))?.id, purifier:placed.find(o => /puri/i.test(o.k))?.id};
    assert.ok(ids.tv && ids.otherTv && ids.air && ids.purifier);

    async function tap(id){
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const point = await page.evaluate(id => {
        const {room,theme,layouts} = JSON.parse(roomStorage.getItem('lg-miniroom.dot.my.thinq'));
        const items = DotScene.sorted(room,layouts[room]), o = items.find(obj => obj.id===id);
        const q = DotScene.place(room,theme,o), c = document.querySelector('#scene'), r = c.getBoundingClientRect();
        for (let y=4;y<q.s.h-4;y+=2) for (let x=4;x<q.s.w-4;x+=2) {
          const X = r.x+(q.x+x+.5)*r.width/c.width, Y = r.y+(q.y+y+.5)*r.height/c.height;
          if (!document.querySelector('#view').contains(document.elementFromPoint(X,Y))) continue;
          if ([[0,0],[3,3],[-3,-3],[3,-3],[-3,3]].every(([dx,dy]) => DotScene.hits(room,theme,items,q.x+x+dx,q.y+y+dy)[0]===o)) return [X,Y];
        }
        throw Error('No visible tap point for '+o.k);
      }, id);
      await page.touchscreen.tap(...point);
    }
    const saying = (text,timeout=8000) => page.waitForFunction(text => document.querySelector('#placementSaved').textContent.includes(text), text, {timeout})
      .catch(async error => { throw Error('알림 "'+text+'" 대신 "'+await page.locator('#placementSaved').innerText()+'" · '+error.message); });
    const effect = (id,kind) => page.waitForFunction(([id,kind]) => (window.liveFx||{})[id]===kind, [id,kind], {timeout:8000});
    // An appliance turned off keeps its saved power, drawn as the 'power-off' effect.
    const noEffect = id => page.waitForFunction(id => ['power-off',undefined].includes((window.liveFx||{})[id]), id, {timeout:8000});

    // The second TV has the same model code but remains a local control.
    const channelStatus=async()=> (await page.request.get(base+'/api/miniature/status')).json();
    // Check real command results and screen effects, without depending on a success toast.
    const confirmed = async (device,power) => {
      for(let i=0;i<100;i++){
        const last=(await channelStatus()).commands.filter(c=>c.device===device).at(-1);
        if(last?.status==='ok'&&last.power===power)return;
        await wait(80);
      }
      assert.fail('기기 응답 없음: '+device+' '+power);
    };
    const quiet = async () => {
      const text=await page.locator('#placementSaved, #notice').allTextContents();
      assert.doesNotMatch(text.join(' '),/미니어[처쳐]|브리지|에서 조작했어요|켜는 중…|끄는 중…|취침 전환 중…|확인 ✓/);
    };
    const beforeTv=(await channelStatus()).commands.length;
    await page.locator('#overview').tap();
    await page.locator('body.personal-browse:not(.room-overview)').waitFor();
    await tap(ids.otherTv);
    const tvControls=page.locator('#lifeActions');
    const powerOn=tvControls.getByRole('button',{name:'TV 켜기',exact:true});
    const powerOff=tvControls.getByRole('button',{name:'TV 끄기',exact:true});
    if(await powerOff.isVisible())await powerOff.tap();
    await powerOn.tap();
    await effect(ids.otherTv,'tv-on');
    assert.equal((await channelStatus()).commands.length,beforeTv);
    assert.equal((await channelStatus()).devices.tv,'off');

    // My Room → miniature: only the paired TV sends a command.
    await page.locator('#overview').tap();
    await page.locator('body.room-overview').waitFor();
    await tap(ids.tv);
    await effect(ids.tv,'tv-on');
    await confirmed('tv','on');
    await quiet();
    await page.waitForTimeout(600);
    await shot(page,'miniature_1_tv_on');

    // An AC button event from a power-only board still works.
    await keyed('event',{device:'air',power:'on'});
    await effect(ids.air,'air-cool');
    await quiet();
    assert.equal((await page.evaluate(() => window.liveFx))[ids.tv], 'tv-on');
    await page.waitForTimeout(600);
    await shot(page,'miniature_2_air_on');
    assert.match(bridgeLog, /TV ON/);

    // Miniature → My Room: the miniature's own button moves the room without a tap.
    const sim = await ctx.newPage();
    await sim.goto(base+'/miniature');
    await sim.locator('#simulate').uncheck();
    assert.doesNotMatch(await sim.locator('body').innerText(), /미니어[처쳐]|아두이노|브리지/);
    await sim.locator('.unit[data-device=tv] .press').click();
    await effect(ids.tv,'tv-off');
    await effect(ids.otherTv,'tv-on');
    await quiet();
    await sim.locator('.unit[data-device=purifier] .press').click();
    await effect(ids.purifier,'purifier');
    await quiet();
    await page.waitForTimeout(600);
    await shot(page,'miniature_3_from_miniature');
    await sim.waitForFunction(() => document.querySelector('.unit[data-device=air]').dataset.power==='on');
    await shot(sim,'miniature_4_simulator');
    const ledColor=async rgb=>sim.waitForFunction(rgb=>getComputedStyle(document.querySelector('.purifier .led'),'::after').backgroundColor===rgb,rgb,{timeout:5000});
    const dotColor=async rgb=>page.waitForFunction(([id,rgb])=>{
      const {room,theme,layouts}=JSON.parse(roomStorage.getItem('lg-miniroom.dot.my.thinq'));
      const {x,y,s}=DotScene.place(room,theme,layouts[room].find(item=>item.id===id));
      const {data}=document.querySelector('#scene').getContext('2d').getImageData(x,y,s.w,s.h);
      for(let i=0;i<data.length;i+=4)if(data[i]===rgb[0]&&data[i+1]===rgb[1]&&data[i+2]===rgb[2])return true;
      return false;
    },[ids.purifier,rgb],{timeout:5000});
    await ledColor('rgb(93, 255, 159)');
    await dotColor([0,234,131]);
    const modeCommand=async mode=>{
      const res=await ctx.request.post(base+'/api/miniature/command',{headers:{'X-Miniroom':'1'},
        data:{device:'purifier',deviceId:unitId('demo-purifier'),power:'on',mode}});
      assert.equal(res.status(),200);
    };
    await shot(page,'purifier-green');
    await modeCommand('sleep');
    await effect(ids.purifier,'air-quiet');
    await ledColor('rgb(88, 166, 255)');await dotColor([37,131,255]);
    assert.match(bridgeLog,/AIR SLEEP/);
    await shot(page,'purifier-blue');
    await modeCommand('normal');
    await effect(ids.purifier,'air-clean');
    await ledColor('rgb(93, 255, 159)');
    assert.match(bridgeLog,/AIR GREEN/);
    await keyed('event',{device:'purifier',power:'on',mode:'sleep'});
    await effect(ids.purifier,'air-quiet');
    await ledColor('rgb(88, 166, 255)');await dotColor([37,131,255]);
    await keyed('event',{device:'purifier',power:'off'});
    await noEffect(ids.purifier);await ledColor('rgb(85, 89, 110)');
    await shot(page,'purifier-off');
    await keyed('event',{device:'purifier',power:'on'});
    await effect(ids.purifier,'air-clean');
    await ledColor('rgb(93, 255, 159)');await dotColor([0,234,131]);

    // A second tap turns it off. The simulator answers like the board when the laptop program is not running.
    bridge.kill();
    await sim.locator('#simulate').check();
    await page.waitForTimeout(300);
    await tap(ids.air);
    await noEffect(ids.air);
    await confirmed('air','off');
    await quiet();
    await sim.waitForFunction(() => document.querySelector('.unit[data-device=air]').dataset.power==='off');
    // With nobody answering, the room still moves and the presenter is told.
    await sim.close();
    await tap(ids.purifier);
    await noEffect(ids.purifier);
    await saying('기기가 응답하지 않았어요.',14000);
    await page.evaluate(()=>roomStorage.whenSynced());
    await page.reload();
    await page.waitForFunction(({linked,other})=>{
      const saved=JSON.parse(roomStorage.getItem('lg-miniroom.state.thinq')||'null')?.appliancePower?.my;
      return saved&&Object.entries(saved).some(([key,on])=>key.endsWith('#'+linked)&&on===false)&&
        Object.entries(saved).some(([key,on])=>key.endsWith('#'+other)&&on===true);
    },{linked:linkedTv,other:otherTv},{timeout:8000});
    // ---- Lights: wall lights ↔ the three ceiling lights, one mood lamp ↔ both bed lights ----
    let state;
    // A fresh laptop program in fake mode answers for the board again.
    bridgeLog = '';
    bridge = spawn(python, [path.join(__dirname,'..','tools','miniature_bridge.py'), '--server', base, '--fake'],
      {env:{...process.env, MINIROOM_MINIATURE_KEY:KEY, PYTHONIOENCODING:'utf-8'}, windowsHide:true, stdio:['ignore','pipe','pipe']});
    bridge.stdout.on('data', chunk => bridgeLog += chunk);
    bridge.stderr.on('data', chunk => bridgeLog += chunk);
    for (let i = 0; !bridgeLog.includes('모두 꺼짐'); i++) { assert.ok(i < 100, '시작 동기화 없음: '+bridgeLog); await wait(100); }
    const keys = await page.evaluate(() => ({
      mood:Object.keys(DotScene.products).find(k=>DotScene.products[k].modelCode==='GKW-MD082'),
      sw3:'catalog:switch:TMCS3W4W', sw2:'catalog:switch:TMCS2W4W'}));
    assert.ok(keys.mood, '무드등 제품 키');
    {
      const db = new DatabaseSync(file);
      try {
        const row = db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get('00000001','lg-miniroom.dot.my.thinq');
        const layout = JSON.parse(row.value);
        layout.layouts.A.push(
          {id:101,k:'wall_light',x:12,y:0,f:0,turn:0,e:0},{id:102,k:'wall_light',x:34,y:0,f:0,turn:0,e:0},{id:103,k:'wall_light',x:0,y:22,f:1,turn:3,e:0},
          {id:104,k:keys.sw3,deviceId:'thinq-switch-3',x:22,y:0,f:0,turn:0,e:0,links:[101,102,103]},
          {id:105,k:keys.mood,deviceId:unitId('demo-mood-2'),x:20,y:62,f:0,turn:0,e:0});
        db.prepare('UPDATE saves SET value=? WHERE owner=? AND key=?').run(JSON.stringify(layout),'00000001','lg-miniroom.dot.my.thinq');
      } finally { db.close(); }
    }
    await page.goto(base+'/editor?space=my&app=thinq&homeAction=overview');
    await page.locator('body.room-overview').waitFor();
    await page.evaluate(() => {
      const paint = DotScene.paint;
      DotScene.paint = function(ctx,room,tone,items,selected,fx){ window.liveFx = fx?.appliances || {}; window.lit=[...(fx?.litLamps||[])].sort((a,b)=>a-b); paint(ctx,room,tone,items,selected,fx); };
    });
    await page.waitForTimeout(1500);
    const lit = ids => page.waitForFunction(ids => JSON.stringify(window.lit||[])===JSON.stringify(ids), ids, {timeout:8000})
      .catch(async error => { throw Error('켜진 조명 '+JSON.stringify(ids)+' 대신 '+JSON.stringify(await page.evaluate(()=>window.lit))+' · '+error.message); });
    const status = async () => (await page.request.get(base+'/api/miniature/status')).json();
    // My Room → miniature: the three-button switch lights wall light 1, so the ceiling lights come on.
    await tap(104);
    await lit([101]);
    const confirmedPattern = async pattern => {
      for(let i=0;i<100;i++){
        const state=await status();
        const last=state.commands.filter(c=>c.device==='ceiling').at(-1);
        if(state.patterns.ceiling===pattern && last?.pattern===pattern && last.status==='ok')return;
        await wait(80);
      }
      assert.fail('천장 조명 응답 없음: '+pattern);
    };
    await confirmedPattern('100');
    await quiet();
    assert.match(bridgeLog, /LIGHT CEILING 100/);
    assert.equal((await status()).patterns.ceiling, '100');
    for(const pattern of ['110','111','011','001','000','100','110']){
      await tap(104);
      await lit([101,102,103].filter((_,i)=>pattern[i]==='1'));
      await confirmedPattern(pattern);
    }
    const levelIs=async a=>{
      for(let i=0;i<100;i++){
        const s=await status();
        if(s.moodLevel===a)return;
        await wait(60);
      }
      assert.fail('무드등 밝기 불일치 '+JSON.stringify((await status()).moodLevel));
    };
    assert.equal((await status()).moodDimming,true);
    await tap(105);await levelIs(100);
    await tap(105);await levelIs(0);
    await page.locator('#overview').tap();
    await page.locator('body:not(.room-overview)').waitFor();
    const setBrightness=async (id,level)=>{
      await tap(id);
      const input=page.getByRole('slider',{name:'무드등 밝기'});
      await input.evaluate((el,value)=>{el.value=value;el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'))},level);
    };
    await setBrightness(105,30);await levelIs(30);
    await setBrightness(105,80);await levelIs(80);
    assert.match(bridgeLog,/LIGHT MOOD 30/);
    assert.match(bridgeLog,/LIGHT MOOD 80/);
    await keyed('event',{device:'mood',power:'on',level:45});
    await page.waitForFunction(()=>document.querySelector('.mood-level input')?.value==='45');
    await keyed('event',{device:'mood',power:'on',level:100});
    await page.waitForFunction(()=>document.querySelector('.mood-level input')?.value==='100');
    await keyed('event',{device:'mood',power:'off',level:0});
    await lit([101,102]);
    await page.locator('#overview').tap();
    await page.locator('body.room-overview').waitFor();
    // One mood lamp lights both emitters without a two-gang switch.
    await tap(105);
    await lit([101,102,105]);
    await confirmed('mood','on');
    await quiet();
    await levelIs(100);
    assert.match(bridgeLog, /LIGHT MOOD 100/);
    state = await status();
    assert.equal(state.devices.ceiling,'on'); assert.equal(state.devices.mood,'on');
    await shot(page,'miniature_5_lights_on');
    // Miniature → My Room: the ceiling button steps to lights 2·3, the mood button turns the bed lights off.
    await keyed('event',{device:'ceiling',power:'on',pattern:'011'});
    await lit([102,103,105]);
    await keyed('event',{device:'mood',power:'off'});
    await lit([102,103]);
    await quiet();
    // The switch carries on from the board's step: 2·3 → 3.
    await tap(104);
    await lit([103]);
    await confirmedPattern('001');
    await confirmed('ceiling','on');
    await quiet();
    // The bedtime routine on the board: ceiling off, bed lights dimmed (still on).
    await keyed('event',{device:'ceiling',power:'off'});
    await keyed('event',{device:'mood',power:'on'});
    await lit([105]);
    await quiet();
    await shot(page,'miniature_6_bedtime');
    // Lights do not move the TV, air conditioner or purifier.
    state = await status();
    assert.deepEqual([state.devices.tv,state.devices.air,state.devices.purifier],['off','off','off']);
    // A fresh page starts from the miniature's state (the saved power agrees).
    await page.evaluate(() => roomStorage.whenSynced());
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
      const paint = DotScene.paint;
      DotScene.paint = function(ctx,room,tone,items,selected,fx){ window.lit=[...(fx?.litLamps||[])].sort((a,b)=>a-b); return paint(ctx,room,tone,items,selected,fx); };
    }));
    await page.goto(base+'/editor?space=my&app=thinq&homeAction=overview');
    await page.locator('body.room-overview').waitFor();
    await lit([105]);
    const sim2 = await ctx.newPage();
    await sim2.goto(base+'/miniature');
    await sim2.waitForFunction(() => document.querySelector('.unit[data-device=mood]').dataset.power==='on' &&
      document.querySelector('.unit[data-device=ceiling]').dataset.power==='off');
    const simSlider=sim2.getByRole('slider',{name:'무드등 밝기'});
    await simSlider.evaluate(el=>{el.value='55';el.dispatchEvent(new Event('change'))});
    await levelIs(55);
    await sim2.waitForFunction(()=>Array.from(document.querySelectorAll('.lamps.mood span')).filter(el=>el.dataset.lit==='on'&&Math.abs(Number(el.style.opacity)-.7075)<.001).length===2);
    assert.equal(await sim2.locator('#moodLevel input').count(),1);
    await shot(sim2,'miniature_7_simulator_lights');
    await sim2.close();
    // A smart routine in My Room: its switch steps move the miniature like a tap does.
    {
      const db = new DatabaseSync(file);
      try {
        const row = db.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get('00000001','lg-miniroom.state.thinq');
        const saved = JSON.parse(row.value);
        saved.savedRoutines = [...(saved.savedRoutines||[]), {anchorId:'my-room',templateId:'bed-lights',name:'잘 자요 조명',custom:true,personal:true,
          actions:[{actionId:'ceiling',operation:'switch-on',kind:'switch',family:'조명스위치',label:'천장 조명 켜기',required:true},
            {actionId:'bed',operation:'light-dim',value:0,kind:'light',family:'조명',label:'침대 조명 끄기',required:true}],
          bindings:{ceiling:'thinq-switch-3',bed:unitId('demo-mood-2')},exclusions:{}},
          {anchorId:'my-room',templateId:'dim-mood',name:'무드등 밝기 조절',custom:true,personal:true,
            actions:[{actionId:'level',operation:'light-dim',kind:'light',family:'조명',label:'조명 밝기 조절',value:30,required:true}],
            bindings:{level:unitId('demo-mood-2')},exclusions:{}}];
        saved.revision++;
        db.prepare('UPDATE saves SET value=? WHERE owner=? AND key=?').run(JSON.stringify(saved),'00000001','lg-miniroom.state.thinq');
      } finally { db.close(); }
    }
    const registerLights=()=>{
      const db=new DatabaseSync(file);
      try{
        const stored=db.prepare('SELECT devices FROM thinq_light_grants WHERE owner=?').get('00000001');
        const devices=JSON.parse(stored?.devices||'[]').filter(d=>!lightUnits.some(([id])=>id===d.id));
        const lamps=lightUnits.map(([id,modelCode,category,name])=>({id,modelCode,category,name}));
        db.prepare("INSERT OR REPLACE INTO thinq_light_grants(owner,gangs,light_ids,devices) VALUES(?,?,?,?)")
          .run('00000001',3,JSON.stringify(lamps.slice(0,2).map(l=>l.id)),JSON.stringify([...devices,...lamps]));
      }finally{db.close()}
    };
    // The demo account uses a switch, a dimmable lamp and three appliances in one routine.
    await page.goto(base+'/editor?space=my&app=thinq');
    await page.locator('#roomListAll').waitFor();
    registerLights();
    await page.evaluate(async ids=>{
      const model=await import('/state.js');
      const ops=['tv-off','air-dry','air-quiet','light-dim','switch-off'];
      const record=model.customRoutine('시연용 연동 확인',ops.map((operation,i)=>({operation,deviceId:ids[i]})));
      record.actions[3].value=10;
      model.saveRoutines([{...record,personal:true}]);
      await roomStorage.whenSynced();
    },[linkedTv,unitId('demo-ac'),unitId('demo-purifier'),unitId('demo-mood-2'),'thinq-switch-3']);
    await page.goto(base+'/inventory?space=dream&app=thinq');
    await page.locator('#bagFilters [data-bag=routine]').tap();
    const inventoryRow=page.locator('#savedRoutineList [data-routine-id]').filter({hasText:'시연용 연동 확인'});
    await inventoryRow.waitFor();
    assert.equal(await inventoryRow.getByRole('button',{name:'마이룸',exact:true}).isEnabled(),true);
    await inventoryRow.getByRole('button',{name:'상세'}).tap();
    const detail=page.locator('#inventoryRoutineDetail:modal');
    await detail.waitFor();
    assert.deepEqual(await detail.locator('footer button').allTextContents(),['실행','수정','삭제']);
    await detail.getByRole('button',{name:'수정',exact:true}).tap();
    const edit=page.locator('#dexPersonal:modal');
    await edit.waitFor();
    assert.deepEqual(await edit.getByLabel('동작',{exact:true}).evaluateAll(inputs=>inputs.map(el=>el.value)),
      ['tv-off','air-dry','air-quiet','light-dim','switch-off']);
    await edit.getByRole('button',{name:'설정 닫기'}).tap();
    console.log('PASS demo: five actions restored via Dream Room inventory without running the routine');
    const ceilingOnBefore = (bridgeLog.match(/LIGHT CEILING 100/g)||[]).length;
    await page.goto(base+'/editor?space=my&app=thinq');
    await page.locator('#roomListAll').tap();
    registerLights();
    await page.getByRole('button',{name:'잘 자요 조명',exact:true}).tap();
    await lit([101,102,103]);
    for (let i = 0; !/LIGHT MOOD 0/.test(bridgeLog) || (bridgeLog.match(/LIGHT CEILING 100/g)||[]).length === ceilingOnBefore; i++) {
      assert.ok(i < 100, '루틴이 미니어처로 가지 않음: '+bridgeLog.slice(-400)); await wait(100);
    }
    await levelIs(0);
    state = await status();
    assert.equal(state.devices.ceiling,'on'); assert.equal(state.devices.mood,'off'); assert.equal(state.patterns.ceiling,'111');
    await shot(page,'miniature_8_routine');
    await page.goto(base+'/editor?space=my&app=thinq');
    await page.locator('#roomListAll').tap();
    registerLights();
    await page.getByRole('button',{name:'무드등 밝기 조절',exact:true}).tap();
    await levelIs(30);
    assert.match(bridgeLog,/LIGHT MOOD 30/);
    assert.doesNotMatch(bridgeLog,/LIGHT MOOD2/);
    // The bundled Python fake predates air=mode. Test the new wire format via the web simulator.
    bridge.kill();
    const airSim=await ctx.newPage();
    await airSim.goto(base+'/miniature');
    await airSim.locator('#simulate').check();
    for(let i=0;!(await status()).airControl;i++){assert.ok(i<100,'air=mode');await wait(80)}
    await page.goto(base+'/editor?space=my&app=thinq');
    await page.locator('#roomListAll').waitFor();
    await page.evaluate(async deviceId=>{
      const model=await import('/state.js');
      const record=model.customRoutine('취침 제습 시험',[{operation:'air-dry',deviceId}]);
      model.saveRoutines([{...record,personal:true}]);
      await roomStorage.whenSynced();
    },unitId('demo-ac'));
    await page.reload();
    await page.locator('#roomListAll').tap();
    const beforeDry=(await status()).commands.at(-1)?.id||0;
    await page.getByRole('button',{name:'취침 제습 시험',exact:true}).tap();
    let lastAir=beforeDry;
    async function expectFan(mode,speed){
      for(let i=0;i<100;i++){
        const snapshot=await status();
        const cmd=snapshot.commands.find(c=>c.id>lastAir&&c.device==='air');
        if(cmd?.status==='ok'){
          assert.deepEqual([cmd.mode,cmd.reply,snapshot.airMode],[mode,'OK FAN '+speed,mode||'off']);
          lastAir=cmd.id;return;
        }
        await wait(80);
      }
      assert.fail('에어컨 응답 없음 '+mode+' '+JSON.stringify((await status()).commands.slice(-2))+' '+errors);
    }
    await expectFan('dry','LOW');
    await page.getByRole('button',{name:'나가기',exact:true}).tap();
    await page.locator('#runResults').waitFor({state:'hidden'});
    await tap(ids.air);
    await expectFan(undefined,'OFF');
    const acButtons=page.locator('#lifeActions');
    const selectMode=acButtons.locator('.appliance-mode');
    const toggleAir=async name=>acButtons.getByRole('button',{name,exact:true}).tap({timeout:12000});
    await toggleAir('켜기');await expectFan('cool','MID');
    assert.equal(await selectMode.inputValue(),'air-cool');
    for(const [mode,speed] of [['dry','LOW'],['fan','LOW'],['cool','MID']]){
      await selectMode.selectOption('air-'+mode);
      await expectFan(mode,speed);
    }
    await toggleAir('끄기');await expectFan(undefined,'OFF');
    await selectMode.selectOption('air-fan');await expectFan('fan','LOW');
    await toggleAir('끄기');await expectFan(undefined,'OFF');
    await tap(ids.air);await expectFan('cool','MID');
    await tap(ids.air);await expectFan(undefined,'OFF');
    console.log('PASS 루틴 제습 LOW → 나가기 OFF · 개별 MID LOW LOW MID OFF · 송풍 후 재시작 MID');
    // Leaving a routine restores the old room selection, which may be empty or a different appliance.
    await page.goto(base+'/editor?space=my&app=thinq');
    await page.locator('#roomListAll').tap();
    registerLights();
    await page.getByRole('button',{name:'시연용 연동 확인',exact:true}).tap();
    await levelIs(10);
    await page.waitForFunction(()=>document.querySelectorAll('#runResults li').length===5);
    assert.equal(await page.locator('#runResultTitle').innerText(),'루틴 설정 내용');
    assert.deepEqual(await page.locator('#runResults li span').allTextContents(),
      ['TV · 꺼짐','에어컨 · 제습','공기청정기 · 취침','무드등 · 밝기 10%','천장 조명 · 전체 꺼짐']);
    const running=await status();
    assert.equal(running.purifierMode,'sleep');
    assert.equal(running.devices.air,'on');
    await page.getByRole('button',{name:'나가기',exact:true}).tap();
    await page.locator('#runResults').waitFor({state:'hidden'});
    for(const [id,device,mode] of [[ids.purifier,'purifier','air-quiet'],[ids.air,'air',''],[105,'mood',null]]){
      const previous=(await status()).commands.at(-1).id;
      await tap(id);
      await page.locator('#lifeDetail').filter({hasText:'꺼짐'}).waitFor({timeout:3500})
        .catch(async err=>{throw Error(device+' 정보창: '+await page.locator('#lifeDetail').textContent()+' '+errors+' '+err.message)});
      if(mode!==null)assert.equal(await page.locator('#lifeActions .appliance-mode').inputValue(),mode);
      else assert.equal(await page.getByRole('slider',{name:'무드등 밝기'}).inputValue(),'0');
      for(let i=0;i<100;i++){
        const current=await status();
        const sent=current.commands.filter(c=>c.id>previous&&c.device===device);
        if(sent.some(c=>c.status==='ok')){
          assert.deepEqual(sent.map(c=>c.power),['off']);
          assert.equal(current.devices[device],'off');
          break;
        }
        assert.ok(i<99,device+' OFF 미응답');await wait(80);
      }
    }
    console.log('PASS 나가기 후 첫 터치: 공기청정기·에어컨·무드등 제어창과 보드 OFF 응답');
    // A different routine turns on the TV and all switch channels.
    await page.goto(base+'/editor?space=my&app=thinq');
    await page.locator('#roomListAll').waitFor();
    registerLights();
    await page.evaluate(async deviceId=>{
      const model=await import('/state.js');
      const record=model.customRoutine('TV와 조명 켜기',[{operation:'tv-on',deviceId},{operation:'switch-on',deviceId:'thinq-switch-3'}]);
      model.saveRoutines([{...record,personal:true}]);
      await roomStorage.whenSynced();
    },linkedTv);
    await page.reload();
    await page.locator('#roomListAll').tap();
    registerLights();
    await page.getByRole('button',{name:'TV와 조명 켜기',exact:true}).tap();
    await confirmedPattern('111');
    assert.equal((await status()).devices.tv,'on');
    await page.getByRole('button',{name:'나가기',exact:true}).tap();
    await page.locator('#runResults').waitFor({state:'hidden'});
    await tap(ids.tv);
    await page.locator('#lifeActions').getByRole('button',{name:'TV 켜기',exact:true}).waitFor({timeout:4000});
    for(let i=0;(await status()).devices.tv!=='off';i++){
      assert.ok(i<100,'TV OFF 미응답');await wait(80);
    }
    await tap(104);
    await confirmedPattern('000');
    await lit([]);
    await tap(104);
    await confirmedPattern('100');
    console.log('PASS 다른 루틴: TV와 연결 조명 끄기, 이후 3구 순차 점등');
    console.log('PASS shared mood level: touch, slider, board, 0% and 30% routines');
    console.log('PASS 미니어처 조명: 벽 조명↔천장 3개, 무드등↔침대 간접 2개 함께, 스위치 단계·보드 버튼·취침 루틴·스마트 루틴 양방향');

    assert.deepEqual(errors, []);
    console.log('PASS 미니어처 화면: 같은 모델 TV 두 대 분리, 보드 응답·버튼, 새로고침 후 전원 유지');
  } finally {
    bridge.kill();
    await browser.close();
  }
}

async function main() {
  const dir = await fs.mkdtemp(path.join(tmpdir(),'miniroom-miniature-'));
  try {
    delete process.env.PYTHONPATH;
    process.env.MINIROOM_THINQ_TOKENS_FILE = path.join(dir,'tokens.json');
    process.env.MINIROOM_THINQ_DEMO_UIDS = '00000001';
    process.env.MINIROOM_MINIATURE_UIDS = '00000001';
    process.env.MINIROOM_MINIATURE_KEY = KEY;
    await fs.writeFile(process.env.MINIROOM_THINQ_TOKENS_FILE,'{}');
    bridgeParsing();
    bridgeStartup();
    await withServer(async (base,file) => { await api(base,file); await browserFlow(base,file); });
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
