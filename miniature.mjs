// Demo bridge between My Room and the Arduino miniature on the presenter's laptop.
// The laptop program (tools/miniature_bridge.py) polls this server, so the miniature only needs
// outgoing internet access. Everything is kept in memory: a restart simply forgets the queue.
import {timingSafeEqual,createHash} from 'node:crypto';

export const miniatureDevices=Object.freeze({tv:'TV',air:'에어컨',purifier:'공기청정기',ceiling:'천장 조명',mood:'침대 간접 조명'});
// The two light groups of the miniature follow every matching light placed in My Room, not one ThinQ unit:
// the wall lights drive the three ceiling lights and the Hejhome mood lamps (GKW-MD082) the two lights behind the bed.
export const miniatureLightOf=item=>!item||item.exhibit||item.bundleId!=null?null:
  item.k==='wall_light'?'ceiling':typeof item.k==='string'&&item.k.startsWith('catalog:')&&item.k.endsWith(':GKW-MD082')?'mood':null;
const lightChannels=new Set(['ceiling','mood']);
// These IDs are the same hashed IDs returned by thinq_inventory.py for the demo inventory.
const fixtureIds={tv:'demo-tv',air:'demo-ac',purifier:'demo-purifier'};
const bindings=Object.fromEntries(Object.entries(fixtureIds).map(([channel,id])=>
  [channel,'thinq-'+createHash('sha256').update(id).digest('hex')]));
// One logical mood lamp controls both bedside emitters at the same brightness.
const validLevel=(level,power)=>Number.isInteger(level)&&level>=0&&level<=100&&(level>0)===(power==='on');
const powers=new Set(['on','off']);
function deviceMode(device,power,mode){
  if(device==='air'){
    if(mode!==undefined&&(power!=='on'||!['cool','dry','fan'].includes(mode)))
      throw Object.assign(Error('에어컨 모드를 확인하세요.'),{status:400});
    return power==='on'?mode??'cool':'off';
  }
  if(mode!==undefined&&(device!=='purifier'||power!=='on'||!['normal','sleep'].includes(mode)))
    throw Object.assign(Error('공기청정기 모드를 확인하세요.'),{status:400});
  if(device==='purifier')return power==='on'?mode??'normal':'off';
}
// The ceiling button on the board reports each of its three lights, for example 110.
const ceilingPattern=/^[01]{3}$/;
// The board answers a bedtime TV OFF only after its routine (about 4 s).
const RESULT_WAIT=9000,ONLINE_WINDOW=30000,LONG_POLL=20000,HISTORY=12;

const list=value=>new Set((value||'').split(',').map(id=>id.trim()).filter(id=>/^\d{8}$/.test(id)));
const fingerprint=value=>createHash('sha256').update(value).digest();

export function createMiniature({owners=list(process.env.MINIROOM_MINIATURE_UIDS),key=process.env.MINIROOM_MINIATURE_KEY||'',now=Date.now}={}){
  const allowed=owners instanceof Set?owners:list(owners);
  let sequence=0,version=0,lastSeen=0;
  const devices=Object.fromEntries(Object.keys(miniatureDevices).map(device=>[device,'off']));
  const patterns={ceiling:'000'};
  let airMode='off',airControl=false;
  let purifierMode='off',purifierControl=false;
  function updatePurifier(mode){
    if(mode!==purifierMode){purifierMode=mode;changed()}
  }
  let moodDimming=false,moodLevel=0;
  function updateMood(power,level){
    const next=level??(power==='on'?100:0);
    if(next!==moodLevel){moodLevel=next;changed()}
  }
  const commands=[];
  let waiters=[];

  const changed=()=>{version++};
  function expire(){
    for(const command of commands)
      if((command.status==='pending'||command.status==='sent')&&now()-command.created>RESULT_WAIT){command.status='timeout';changed()}
  }
  function wake(){
    const ready=commands.filter(c=>c.status==='pending');
    if(!ready.length)return;
    for(const resolve of waiters.splice(0))resolve();
  }
  const view=command=>({id:command.id,device:command.device,power:command.power,...(command.mode?{mode:command.mode}:{}),...(command.pattern!=null?{pattern:command.pattern}:{}),...(command.level!=null?{level:command.level}:{}),status:command.status,reply:command.reply||''});
  function status(){
    expire();
    return {enabled:true,connected:now()-lastSeen<ONLINE_WINDOW,version,bindings,lights:[...lightChannels],airMode,airControl,purifierMode,purifierControl,moodDimming,moodLevel,devices:{...devices},patterns:{...patterns},commands:commands.map(view)};
  }
  // Preserve leading zeros from the switch through /next and the acknowledged state.
  function command(device,power,pattern,level,mode){
    const selected=deviceMode(device,power,mode);
    if(device==='air'&&power==='on'){
      if(mode!==undefined&&!airControl)throw Object.assign(Error('연결된 기기에서 에어컨 모드를 지원하지 않아요.'),{status:409});
      if(airControl)mode=selected;
    }
    if(mode==='sleep'&&!purifierControl)throw Object.assign(Error('현재 연결된 기기에서 취침 모드를 사용할 수 없어요.'),{status:409});
    if(level!==undefined&&(device!=='mood'||!validLevel(level,power)))
      throw Object.assign(Error('무드등 밝기를 0~100으로 지정해 주세요.'),{status:400});
    if(level!=null&&!moodDimming)throw Object.assign(Error('현재 연결된 기기에서 밝기를 조절할 수 없어요.'),{status:409});
    if(!Object.hasOwn(miniatureDevices,device)||!powers.has(power))throw Object.assign(Error('기기 명령을 확인하세요.'),{status:400});
    if(pattern!=null&&(device!=='ceiling'||typeof pattern!=='string'||!ceilingPattern.test(pattern)||pattern.includes('1')!==(power==='on')))
      throw Object.assign(Error('기기 명령을 확인하세요.'),{status:400});
    const entry={id:++sequence,device,power,...(mode?{mode}:{}),status:'pending',created:now(),...(level!=null?{level}:{}),...(pattern!=null?{pattern}:{})};
    commands.push(entry);
    if(commands.length>HISTORY)commands.splice(0,commands.length-HISTORY);
    changed();wake();
    return view(entry);
  }
  async function next(wait=LONG_POLL,signal,dimming=false,modeControl=false,airModes=false,active=()=>true){
    if(airControl!==airModes){airControl=airModes;changed()}
    if(purifierControl!==modeControl){purifierControl=modeControl;changed()}
    if(moodDimming!==dimming){moodDimming=dimming;changed()}
    lastSeen=now();
    expire();
    if(!commands.some(c=>c.status==='pending')&&wait>0){
      await new Promise(resolve=>{
        const done=()=>{clearTimeout(timer);signal?.removeEventListener('abort',done);waiters=waiters.filter(w=>w!==done);resolve()};
        const timer=setTimeout(done,wait);
        waiters.push(done);signal?.addEventListener('abort',done);
      });
      if(signal?.aborted||!active())return {commands:[]};
      lastSeen=now();
      expire();
    }
    // Do not send an explicit level or mode to a bridge that cannot interpret it.
    const ready=commands.filter(c=>c.status==='pending'&&(c.level==null||dimming)&&(c.mode!=='sleep'||modeControl)&&
      (c.device!=='air'||!c.mode||airModes));
    for(const c of ready){c.status='sent';c.sent=now()}
    if(ready.length)changed();
    return {commands:ready.map(view)};
  }
  function result(id,ok,reply=''){
    lastSeen=now();
    const entry=commands.find(c=>c.id===id);
    if(!entry)throw Object.assign(Error('명령을 찾을 수 없어요.'),{status:404});
    if(entry.status!=='sent'&&entry.status!=='pending')return view(entry);
    entry.status=ok?'ok':'failed';entry.reply=String(reply).slice(0,80);
    if(ok&&entry.device==='air')airMode=deviceMode(entry.device,entry.power,entry.mode);
    if(ok&&entry.device==='purifier')updatePurifier(deviceMode(entry.device,entry.power,entry.mode));
    if(ok&&entry.device==='mood')updateMood(entry.power,entry.level);
    if(ok){devices[entry.device]=entry.power;if(entry.device==='ceiling')patterns.ceiling=entry.pattern??(entry.power==='on'?'111':'000')}
    changed();
    return view(entry);
  }
  // A change made on the miniature itself (for example a button on it) moves My Room too.
  function event(device,power,pattern,level,mode){
    const nextMode=deviceMode(device,power,mode);
    if(level!==undefined&&(device!=='mood'||!validLevel(level,power)))
      throw Object.assign(Error('무드등 밝기 값을 확인하세요.'),{status:400});
    lastSeen=now();
    if(!Object.hasOwn(miniatureDevices,device)||!powers.has(power))throw Object.assign(Error('기기 상태를 확인하세요.'),{status:400});
    if(pattern!=null&&(device!=='ceiling'||typeof pattern!=='string'||!ceilingPattern.test(pattern)||pattern.includes('1')!==(power==='on')))
      throw Object.assign(Error('기기 상태를 확인하세요.'),{status:400});
    // A power-only echo does not identify which low-speed mode is active.
    if(device==='air'&&(mode!==undefined||power!==devices.air)&&airMode!==nextMode){
      airMode=nextMode;changed();
    }
    if(device==='purifier')updatePurifier(nextMode);
    if(device==='mood')updateMood(power,level);
    if(device==='ceiling'){
      const next=pattern??(power==='on'?(patterns.ceiling.includes('1')?patterns.ceiling:'111'):'000');
      if(next!==patterns.ceiling){patterns.ceiling=next;if(devices[device]===power)changed()}
    }
    if(devices[device]!==power){devices[device]=power;changed()}
    return status();
  }
  const keyPrint=key&&allowed.size?fingerprint(key):null;
  function bridgeKey(request){
    const header=request.headers.authorization||'';
    if(!keyPrint||!header.startsWith('Bearer '))return false;
    return timingSafeEqual(fingerprint(header.slice(7)),keyPrint);
  }
  return {allowed,status,command,next,result,event,bridgeKey,touch:()=>{lastSeen=now()}};
}

async function body(request){
  let size=0;const chunks=[];
  for await(const chunk of request){
    size+=chunk.length;
    if(size>4096)throw Object.assign(Error('요청이 너무 커요.'),{status:413});
    chunks.push(chunk);
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')}
  catch{throw Object.assign(Error('요청 형식을 확인하세요.'),{status:400})}
}

// hasPlaced(owner,test) tells whether a non-exhibit item passing test is placed in the owner's ThinQ My Room.
export async function serveMiniature(request,response,url,currentUser,miniature,hasPlaced){
  const send=(status,data)=>response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(data));
  try{
    const path=url.pathname.slice('/api/miniature/'.length),method=request.method;
    const user=currentUser(),member=!!user&&miniature.allowed.has(user.id);
    const sameOrigin=request.headers['x-miniroom']==='1'&&(!request.headers.origin||new URL(request.headers.origin).host===request.headers.host);
    // The laptop program uses the bridge key. The simulator page acts as the miniature with the member's own session.
    const keyed=miniature.bridgeKey(request),bridge=keyed||(member&&sameOrigin);
    const stillSignedIn=()=>member&&currentUser()?.id===user.id;
    const bridgeActive=()=>keyed||stillSignedIn();
    if(path==='status'&&method==='GET'){
      if(!member)return send(404,{enabled:false});
      return send(200,miniature.status());
    }
    if(path==='command'&&method==='POST'){
      if(!member)return send(404,{enabled:false});
      if(!sameOrigin)return send(403,{error:'요청 출처를 확인하세요.'});
      const data=await body(request);
      if(!stillSignedIn())return send(401,{error:'다시 로그인하세요.'});
      if(data.levels!==undefined)return send(400,{error:'무드등 밝기는 한 값만 지정해 주세요.'});
      if(lightChannels.has(data.device)){
        if(!hasPlaced(user.id,item=>miniatureLightOf(item)===data.device))
          return send(409,{error:'연결된 조명을 마이룸에 배치해 주세요.'});
      }else{
        if(!Object.hasOwn(bindings,data.device)||bindings[data.device]!==data.deviceId)
          return send(400,{error:'연결된 가전을 확인하세요.'});
        if(!hasPlaced(user.id,item=>item.deviceId===data.deviceId))
          return send(409,{error:'연결된 가전을 마이룸에 배치해 주세요.'});
      }
      return send(200,{command:miniature.command(data.device,data.power,data.pattern,data.level,data.mode),...miniature.status()});
    }
    if(!bridge)return send(miniature.allowed.size?401:404,{error:'연결 키를 확인하세요.'});
    if(path==='next'&&method==='GET'){
      const wait=Math.max(0,Math.min(20000,Number(url.searchParams.get('wait')??20000)||0));
      const aborted=new AbortController();
      response.once('close',()=>aborted.abort());
      return send(200,await miniature.next(wait,aborted.signal,url.searchParams.get("mood")==="level",url.searchParams.get("purifier")==="mode",url.searchParams.get("air")==="mode",bridgeActive));
    }
    if(path==='result'&&method==='POST'){
      const data=await body(request);
      if(!bridgeActive())return send(401,{error:'다시 로그인하세요.'});
      return send(200,miniature.result(Number(data.id),data.ok===true,data.reply));
    }
    if(path==='event'&&method==='POST'){
      const data=await body(request);
      if(!bridgeActive())return send(401,{error:'다시 로그인하세요.'});
      // The previous bridge duplicated a single LIGHT MOOD event into two equal values.
      if(data.levels!==undefined){
        if(!Array.isArray(data.levels)||data.levels.length!==2||data.levels[0]!==data.levels[1]||data.level!==undefined)
          return send(400,{error:'무드등 밝기는 한 값만 지정해 주세요.'});
        data.level=data.levels[0];
      }
      return send(200,miniature.event(data.device,data.power,data.pattern,data.level,data.mode));
    }
    return send(404,{error:'없는 주소예요.'});
  }catch(error){
    return send(error.status||500,{error:error.status?error.message:'기기 제어 요청을 처리하지 못했어요.'});
  }
}
