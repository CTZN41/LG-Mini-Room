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

// The laptop program reads miniroom_v2.ino's lines: sleep and low speeds still count as on, start-up messages are not replies.
function bridgeParsing() {
  const script = "import sys,json;sys.path.insert(0,'tools');import miniature_bridge as b;"+
    "print(json.dumps([b.parse_event(l) for l in sys.argv[1:7]]+[bool(b.REPLY.match(l)) for l in sys.argv[7:]]))";
  const out = execFileSync(python, ['-c', script,
    'EVT TV ON','EVT AIR SLEEP','EVT FAN LOW','EVT FAN OFF','EVT LIGHT MOOD 25','EVT AIR OFF',
    'OK TV OFF -> SLEEP ROUTINE','ERR FAN OFF/LOW/MID/HIGH','LCD OK (0x27)','OLED OK (0x3C)','READY'],
    {cwd:path.join(__dirname,'..'), encoding:'utf8', env:{...process.env, PYTHONDONTWRITEBYTECODE:'1'}});
  assert.deepEqual(JSON.parse(out), [['tv','on'],['purifier','on'],['air','on'],['air','off'],null,['purifier','off'],
    true,true,false,false,false]);
  console.log('PASS 중계 프로그램: miniroom_v2.ino의 EVT·OK·ERR 줄 해석');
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
    [['tv','off'],['tv','off'],['air','off'],['purifier','off'],['air','on']],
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
  assert.deepEqual(state.devices, {tv:'off', air:'off', purifier:'off'});
  assert.equal(state.bindings.tv,linkedTv);
  assert.equal((await member(demo,'command',{device:'tv',deviceId:otherTv,power:'on'})).status,400);
  assert.equal((await member(demo,'command',{device:'tv',deviceId:linkedTv,power:'on'})).status,409);
  const layoutKey='lg-miniroom.dot.my.thinq';
  const db=new DatabaseSync(file);
  try{
    db.prepare('INSERT INTO saves(owner,key,value) VALUES(?,?,?)').run(demo.id,layoutKey,JSON.stringify({layouts:{A:[
      {deviceId:linkedTv,k:'catalog:tv:55LX1QKNA'}, {deviceId:state.bindings.air,k:'catalog:ac:FQ16ET4HSN'}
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

  // A failure leaves the power as it was; a change made on the miniature itself is reported back.
  const failed = (await (await command('air','on')).json()).command;
  await bridge('next?wait=0');
  await bridge('result', {id:failed.id, ok:false, reply:'ERR AC'});
  state = await (await member(demo,'status')).json();
  assert.equal(state.devices.air, 'off');
  assert.equal(state.commands.at(-1).status, 'failed');
  state = await (await bridge('event', {device:'purifier', power:'on'})).json();
  assert.equal(state.devices.purifier, 'on');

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
  console.log('PASS 미니어처 API: 시연 계정만 사용, 명령→보드→결과, 실패·응답 없음, 미니어처 쪽 변경 알림');
}

async function browserFlow(base) {
  // My Room still shows the TV on from before, but the board restarts with everything off when the program opens its port.
  const keyed = (route, body) => fetch(base+'/api/miniature/'+route, {method:body?'POST':'GET',
    headers:{Authorization:'Bearer '+KEY,'Content-Type':'application/json'}, body:body&&JSON.stringify(body)});
  assert.equal((await (await keyed('event',{device:'tv',power:'on'})).json()).devices.tv, 'on');
  // The laptop program in fake mode stands in for the USB board.
  const bridge = spawn(python,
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
      if(original)data.devices.push({...original,id:otherTv,name:'침실 TV'});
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
    await saying('거실 TV 켜짐 · 미니어처 확인 ✓');
    await page.waitForTimeout(600);
    await shot(page,'miniature_1_tv_on');

    // The air conditioner blows wind while it is on; the TV stays on.
    await tap(ids.air);
    await effect(ids.air,'air');
    await saying('거실 에어컨 켜짐 · 미니어처 확인 ✓');
    assert.equal((await page.evaluate(() => window.liveFx))[ids.tv], 'tv-on');
    await page.waitForTimeout(600);
    await shot(page,'miniature_2_air_on');
    assert.match(bridgeLog, /TV ON[\s\S]*FAN HIGH/);

    // Miniature → My Room: the miniature's own button moves the room without a tap.
    const sim = await ctx.newPage();
    await sim.goto(base+'/miniature');
    await sim.locator('#simulate').uncheck();
    await sim.locator('.unit[data-device=tv] .press').click();
    await effect(ids.tv,'tv-off');
    await effect(ids.otherTv,'tv-on');
    await saying('거실 TV 꺼짐 · 미니어처에서 조작했어요');
    await sim.locator('.unit[data-device=purifier] .press').click();
    await effect(ids.purifier,'purifier');
    await saying('거실 공기청정기 켜짐 · 미니어처에서 조작했어요');
    await page.waitForTimeout(600);
    await shot(page,'miniature_3_from_miniature');
    await sim.waitForFunction(() => document.querySelector('.unit[data-device=air]').dataset.power==='on');
    await shot(sim,'miniature_4_simulator');

    // A second tap turns it off. The simulator answers like the board when the laptop program is not running.
    bridge.kill();
    await sim.locator('#simulate').check();
    await page.waitForTimeout(300);
    await tap(ids.air);
    await noEffect(ids.air);
    await saying('거실 에어컨 꺼짐 · 미니어처 확인 ✓');
    await sim.waitForFunction(() => document.querySelector('.unit[data-device=air]').dataset.power==='off');
    // With nobody answering, the room still moves and the presenter is told.
    await sim.close();
    await tap(ids.purifier);
    await noEffect(ids.purifier);
    await saying('미니어처가 응답하지 않았어요.',14000);
    await page.evaluate(()=>roomStorage.whenSynced());
    await page.reload();
    await page.waitForFunction(({linked,other})=>{
      const saved=JSON.parse(roomStorage.getItem('lg-miniroom.state.thinq')||'null')?.appliancePower?.my;
      return saved&&Object.entries(saved).some(([key,on])=>key.endsWith('#'+linked)&&on===false)&&
        Object.entries(saved).some(([key,on])=>key.endsWith('#'+other)&&on===true);
    },{linked:linkedTv,other:otherTv},{timeout:8000});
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
    await withServer(async (base,file) => { await api(base,file); await browserFlow(base); });
  } finally { await fs.rm(dir,{recursive:true,force:true}); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
