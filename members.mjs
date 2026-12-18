import {characters,people,sceneCharacter} from './room-characters.mjs';
import {lookupHomeAddress,validPoint} from './home-address.mjs';
import {currentWeatherGrid} from './weather.mjs';
import {frames} from './profile-frames.mjs';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes, createHash, timingSafeEqual, scrypt} from 'node:crypto';
import {isDeepStrictEqual,promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

const filepath=process.env.MINIROOM_MEMBERS_DB||fileURLToPath(new URL('./data/miniroom-members.sqlite',import.meta.url));
const digest=value=>createHash('sha256').update(value).digest('hex');
const derive=promisify(scrypt);
const fail=(status,message,code)=>{throw Object.assign(new Error(message),{status,code})};
import {visitCounts,setupCommunity,setupFriendRequests,publicRecipes,discoveredRecipes,notes,allNotes,readComments,listImports} from './community.mjs';
import shop from './public/shop-catalog.js';
import {knownTrack} from './bgm.mjs';
import {limitStatusMessage,statusMessageLimit,statusMessagePreviewLimit} from './public/status-message.mjs';
import {demoReadings, runDemoStep} from './demo-run.mjs';
import {stockKey} from './public/dream-stock.mjs';
import {airOffTimer,applianceKind,controlledLights,powerOperations,commonModes,validTimerHours} from './public/appliance-controls.mjs';
import {setupFurnitureStock,decorQuantities,verifyFurnitureLayout,setupDreamStock,verifyDreamLayout,receiveDreamPhoto,routineExperience,creditFirstPlacement,setupRewards,setupCollectionBackfill,creditCollection,settleOldCollection,rewardImport,claim,wallet,walletSummary,trade,ownedDecor,claimDaily,markDaily,dreamUsage,setDreamEquipmentWeight,atomic,migrateSquareFloors,expandRoom,roomFloors,shrinkRoom,buildLoft,moveLoftStair,expandLoft,roomLofts} from './rewards.mjs';
import {setupSchedules, tickSchedules,tickDexSchedules, lastScheduledRun} from './demo-schedules.mjs';
import {checkDreamScenes,tickDreamScenes,setupSceneHistory,syncPlacementWindows,recordObservation} from './dream-discoveries.mjs';
import {hasPlacedBindings} from './public/routine-templates.mjs';
import {lookupPlan,equippedRefs,dreamCategory,dreamEquipWeight,sameRoutine,reconcileSavedCards,isPrototypeRecipe,migrateFurnitureLinks,unsupportedRoutineStep,writeEquipment} from './public/dream-dex.mjs';
import {dexStatus,placedDexProducts,readDexCards} from './dream-dex-history.mjs';
let db,lookupSceneWeather;
export function memberHomePoint(request){
  const owner=memberFor(request)?.id;
  return owner&&database().prepare('SELECT latitude, longitude FROM member_home_locations WHERE owner=?').get(owner);
}
export function archiveWeather(sample){if(sample?.weather)recordObservation(database(),sample,Date.now())}
export function startDemoScheduler(weatherContext){
  lookupSceneWeather=weatherContext;
  let checking=false,lastCheck=-Infinity;
  function tick(){
    if(!checking&&Date.now()-lastCheck>=60_000){
      checking=true;lastCheck=Date.now();
      Promise.all([tickDreamScenes(database(),weatherContext),tickDexSchedules(database(),new Date(),weatherContext)])
        .catch(e=>console.error('드림룸 조건 확인 실패',e.name)).finally(()=>{checking=false});
    }
    try{tickSchedules(database(),new Date())}
    catch(error){console.error('미니룸 체험 예약 확인 실패',error.code||error.name)}
  }
  tick();
  const timer=setInterval(tick,10000);
  timer.unref();
  return ()=>clearInterval(timer);
}
function database(){
  if(db)return db;
  const conn=new DatabaseSync(filepath);
  conn.exec(`PRAGMA busy_timeout=2000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS members(id TEXT PRIMARY KEY,nickname TEXT NOT NULL,my_public INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS member_home_locations(
      owner TEXT PRIMARY KEY REFERENCES members(id) ON DELETE CASCADE,
      latitude REAL NOT NULL CHECK(latitude BETWEEN -90 AND 90),
      longitude REAL NOT NULL CHECK(longitude BETWEEN -180 AND 180));
    CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES members(id),expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS demo_power(owner TEXT NOT NULL REFERENCES members(id),device_id TEXT NOT NULL,power TEXT NOT NULL,PRIMARY KEY(owner,device_id));
    CREATE TABLE IF NOT EXISTS saves(owner TEXT NOT NULL REFERENCES members(id),key TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(owner,key));`);
  conn.exec(`CREATE TABLE IF NOT EXISTS member_credentials(
    owner TEXT PRIMARY KEY REFERENCES members(id), real_name TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE, salt TEXT NOT NULL, password_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, window_end INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS uid_sequence(singleton INTEGER PRIMARY KEY CHECK(singleton=1), last_uid INTEGER NOT NULL);
    INSERT OR IGNORE INTO uid_sequence VALUES(1,0);`);
  setupSceneHistory(conn);setupCommunity(conn);setupRewards(conn);setupSchedules(conn);
  conn.exec('BEGIN IMMEDIATE');
  try{
    if(!conn.prepare('PRAGMA table_info(sessions)').all().some(col=>col.name==='replaced')){
      // Fixed lifetime: latest expiry wins, with insertion order breaking ties.
      conn.exec(`ALTER TABLE sessions ADD COLUMN replaced INTEGER NOT NULL DEFAULT 0;
        UPDATE sessions SET replaced=1 WHERE rowid IN (
          SELECT rowid FROM (SELECT rowid, row_number() OVER (PARTITION BY owner ORDER BY expires DESC,rowid DESC) AS rank FROM sessions)
          WHERE rank>1
        );`);
    }
    conn.exec('CREATE UNIQUE INDEX IF NOT EXISTS one_current_session ON sessions(owner) WHERE replaced=0');
    if(!conn.prepare('PRAGMA table_info(thinq_light_grants)').all().some(col=>col.name==='devices'))
      conn.exec("ALTER TABLE thinq_light_grants ADD COLUMN devices TEXT NOT NULL DEFAULT '[]'");
    if(!conn.prepare('PRAGMA table_info(member_home_locations)').all().some(col=>col.name==='label'))
      conn.exec("ALTER TABLE member_home_locations ADD COLUMN label TEXT NOT NULL DEFAULT ''");
    const saveRoutineState=conn.prepare('UPDATE saves SET value=? WHERE owner=? AND key=?');
    for(const row of conn.prepare("SELECT owner,key,value FROM saves WHERE key IN ('lg-miniroom.state','lg-miniroom.state.thinq')").all()){
      const state=JSON.parse(row.value);
      if(reconcileSavedCards(state))saveRoutineState.run(JSON.stringify(state),row.owner,row.key);
      if(row.key==='lg-miniroom.state')setDreamEquipmentWeight(conn,row.owner,dreamEquipWeight(state));
    }
    for(const row of conn.prepare("SELECT owner,key,value FROM saves WHERE key IN ('lg-miniroom.dot.my','lg-miniroom.dot.my.thinq') AND instr(value,'routineIds')>0").all()){
      const layout=JSON.parse(row.value);
      if(migrateFurnitureLinks(layout))saveRoutineState.run(JSON.stringify(layout),row.owner,row.key);
    }
    setupFriendRequests(conn);
    if(!conn.prepare('PRAGMA table_info(imports)').all().some(col=>col.name==='removed'))
      conn.exec('ALTER TABLE imports ADD COLUMN removed INTEGER NOT NULL DEFAULT 0');
    setupCollectionBackfill(conn);
    setupDreamStock(conn);
    setupFurnitureStock(conn);
    migrateSquareFloors(conn);
    if(conn.prepare('PRAGMA table_info(members)').all().some(col=>col.name==='login_hash'))
      conn.exec('ALTER TABLE members DROP COLUMN login_hash');
    const columns=new Set(conn.prepare('PRAGMA table_info(members)').all().map(col=>col.name));
    if(!columns.has('frame_level'))conn.exec('ALTER TABLE members ADD COLUMN frame_level INTEGER NOT NULL DEFAULT 1');
    if(!columns.has('intro_seen'))conn.exec('ALTER TABLE members ADD COLUMN intro_seen INTEGER NOT NULL DEFAULT 0');
    for(const [name,initial] of [['avatar','cat'],['room_character','cat'],['status_message',''],['bgm',''],['bgm_playlist','[]'],['bgm_repeat','on'],['bgm_shuffle','off'],['skin','sky'],['tone','pink'],['note_alert','on']]){
      if(!columns.has(name))conn.exec(`ALTER TABLE members ADD COLUMN ${name} TEXT NOT NULL DEFAULT '${initial}'`);
    }
    conn.exec('COMMIT');
  }catch(error){conn.exec('ROLLBACK');conn.close();throw error}
  db=conn;
  return db;
}
const validKey=key=>typeof key==='string'&&/^(?:(?:dotroom|lg-miniroom\.dot\.my(?:\.thinq)?)(?:\.before-(?:wood|unit-limit))?|lg-miniroom\.(?:state(?:\.thinq)?|dot\.dream\.retro-c|discovered\.[\w-]{1,80}|placement-clue\.[\w.-]{1,120}))$/.test(key);
// A member's BGM: any number of track ids (ids missing from the library are dropped) and the repeat/shuffle switches.
// Repeat and shuffle are exclusive: shuffle keeps playing in a new random order, repeat keeps the saved order, neither plays once.
function bgmOf(row){
  let playlist=[];
  try{playlist=JSON.parse(row.bgm_playlist||'[]')}catch{}
  playlist=Array.isArray(playlist)?[...new Set(playlist.filter(id=>typeof id==='string'&&knownTrack(id)))]:[];
  const shuffle=row.bgm_shuffle==='on';
  return {playlist,repeat:row.bgm_repeat!=='off'&&!shuffle,shuffle};
}
const profile=row=>({id:row.id,nickname:row.nickname,myPublic:!!row.my_public,avatar:row.avatar,character:row.room_character,sceneCharacter:sceneCharacter(row),frameLevel:row.frame_level,tone:row.tone,statusMessage:limitStatusMessage(row.status_message||'',statusMessagePreviewLimit)});
const ownProfile=row=>({...profile(row),statusMessageDraft:row.status_message||''});
function avatar(value){
  if(value!=='cat'&&!people.has(value))fail(400,'아바타를 다시 선택하세요.');
  return value;
}
function koreaDay(){return new Date(Date.now()+9*3600000).toISOString().slice(0,10)}
function statusMessage(raw){
  const message=typeof raw==='string'?raw.trim():'';
  if(typeof raw!=='string'||raw.length>512||/[\x00-\x1f\u2028\u2029]/.test(raw)||limitStatusMessage(message)!==message)
    fail(400,`상태 메시지는 한 줄, ${statusMessageLimit}자까지 입력하세요.`);
  return message;
}
function nickname(raw){
  if(typeof raw!=='string'||!raw.trim()||raw.trim().length>30||/[\x00-\x1f]/.test(raw))fail(400,'닉네임을 1~30자로 입력하세요.');
  return raw.trim();
}
function token(request){return /(?:^|;\s*)miniroom_session=([0-9a-f]{64})(?:;|$)/.exec(request.headers.cookie||'')?.[1]}
function nextUid(conn){
  let n=conn.prepare('SELECT last_uid FROM uid_sequence WHERE singleton=1').get().last_uid;
  const used=conn.prepare('SELECT 1 FROM members WHERE id=?');
  while(++n<=99999999){
    const id=String(n).padStart(8,'0');
    if(used.get(id))continue;
    conn.prepare('UPDATE uid_sequence SET last_uid=? WHERE singleton=1').run(n);
    return id;
  }
  fail(409,'발급 가능한 UID가 모두 사용됐어요.');
}
const loginName=value=>typeof value==='string'?value.normalize('NFKC').trim().toLowerCase():'';
async function credentials(data){
  const username=loginName(data.username),name=typeof data.name==='string'?data.name.trim():'';
  if(!name||name.length>60||/[\x00-\x1f]/.test(name))fail(400,'이름을 1~60자로 입력하세요.');
  if(!/^[\p{L}\p{N}_.-]{1,40}$/u.test(username))fail(400,'아이디는 1~40자의 문자, 숫자, 점, 밑줄, 하이픈으로 입력하세요.');
  if(typeof data.password!=='string'||!/^\d{6}$/.test(data.password))fail(400,'비밀번호는 숫자 6자리로 입력하세요.');
  const salt=randomBytes(16).toString('hex');
  return [name,username,salt,(await derive(data.password,salt,64)).toString('hex')];
}
function setCredentials(conn,id,fields){
  if(conn.prepare('SELECT 1 FROM member_credentials WHERE username=?').get(fields[1]))fail(409,'이미 사용 중인 아이디예요.');
  conn.prepare('INSERT INTO member_credentials(owner,real_name,username,salt,password_hash) VALUES(?,?,?,?,?)').run(id,...fields);
}
// A page tag isolates pending writes across logins. It cannot authenticate a request.
export function sessionStamp(request){
  const value=token(request);
  return value?digest('miniroom-page:'+value).slice(0,24):'';
}
export function memberFor(request){
  const value=token(request);
  const page=request.headers['x-miniroom-page'];
  if(!value||(page&&page!==sessionStamp(request)))return null;
  return database().prepare('SELECT m.* FROM sessions s JOIN members m ON m.id=s.owner WHERE token_hash=? AND replaced=0 AND expires>?').get(digest(value),Date.now());
}
function markIntroSeen(conn,id){
  conn.prepare('UPDATE members SET intro_seen=1 WHERE id=? AND intro_seen=0').run(id);
}
function entries(id){
  return Object.fromEntries(database().prepare('SELECT key,value FROM saves WHERE owner=? AND key NOT LIKE \'lg-miniroom.discovered.%\'').all(id).map(r=>[r.key,r.value]));
}
export function myDeviceRegistration(owner,mode){
  const suffix=mode==='thinq'?'.thinq':'';
  const read=database().prepare('SELECT value FROM saves WHERE owner=? AND key=?');
  const saved=key=>JSON.parse(read.get(owner,key+suffix)?.value||'null');
  return {records:saved('lg-miniroom.state')?.cameraAppliances||[],
    layouts:saved('lg-miniroom.dot.my')?.layouts||{}};
}
export function saveThinQLights(owner,devices){
  if(!devices){
    database().prepare('DELETE FROM thinq_light_grants WHERE owner=?').run(owner);
    return;
  }
  const lightIds=[...new Set(devices.filter(d=>d.category==='조명'&&d.id).map(d=>d.id))];
  database().prepare('INSERT INTO thinq_light_grants(owner,gangs,light_ids,devices) VALUES(?,?,?,?) ON CONFLICT(owner) DO UPDATE SET gangs=excluded.gangs,light_ids=excluded.light_ids,devices=excluded.devices')
    .run(owner,shop.switchGrant(devices),JSON.stringify(lightIds),JSON.stringify(devices.map(({id,modelCode,category})=>({id,modelCode,category}))));
}
function verifyRoutineEdits(conn,owner,stateKey,previous,next){
  const categories=equippedRefs(next,'dream').map(dreamCategory).filter(Boolean);
  if(categories.length!==new Set(categories).size)fail(409,'같은 도감 카테고리에는 루틴 하나만 장착할 수 있어요.');
  const changed=next.savedRoutines.filter(record=>!previous?.savedRoutines?.some(old=>isDeepStrictEqual(record,old)));
  for(const space of ['my','dream']){
    const prior=equippedRefs(previous,space);
    const added=equippedRefs(next,space).filter(ref=>!prior.some(old=>sameRoutine(old,ref)));
    if(!added.length)continue;
    if(space==='dream'){
      const status=dexStatus(conn,owner);
      for(const ref of added){
        const id=typeof ref?.templateId==='string'?ref.templateId.slice(4):'',plan=lookupPlan(id);
        if(ref?.anchorId!=='dream-room'||ref.templateId!=='dex-'+id||!status.earned.includes(id)||!plan)
          fail(409,'발견한 드림룸 루틴을 선택해 주세요.');
        if(!plan.discover.products.every(product=>status.products.includes(product)))fail(409,'루틴에 필요한 가전을 먼저 배치해 주세요.');
      }
    }else for(const ref of added){
      const target=next.savedRoutines.find(r=>sameRoutine(r,ref));
      if(!target)fail(409,'내 기기와 조건을 먼저 설정해 주세요.');
      if(!changed.includes(target))changed.push(target);
    }
  }
  if(!changed.length)return;
  const thinq=stateKey.endsWith('.thinq');
  const layout=conn.prepare('SELECT value FROM saves WHERE owner=? AND key=?')
    .get(owner,'lg-miniroom.dot.my'+(thinq?'.thinq':''));
  const units=new Map();
  if(thinq){
    const grant=conn.prepare('SELECT devices FROM thinq_light_grants WHERE owner=?').get(owner);
    for(const unit of JSON.parse(grant?.devices||'[]'))units.set(unit.id,unit);
  }
  for(const unit of next.cameraAppliances||[])if(unit?.modelCode)units.set('camera-unit:'+unit.modelCode,unit);
  const items=JSON.parse(layout?.value||'null')?.layouts?.A||[];
  const placed=new Map();
  for(const item of items){
    const unit=units.get(item?.deviceId);
    if(!unit||item.bundleId!=null||item.exhibit)continue;
    const code=stockKey(item.k)?.split(':').at(-1);
    if(code===unit.modelCode||code===encodeURIComponent(unit.modelCode)||item.k==='floor_lamp'&&unit.category==='조명')placed.set(item.deviceId,item);
  }
  const placedIds=new Set(placed.keys());
  for(const record of changed){
    if(record?.importId&&!record.dexId){
      const source=listImports(conn,owner).find(copy=>copy.id===record.importId);
      const selected=(record.actions||[]).filter(step=>placedIds.has(record.bindings?.[step.actionId]));
      if(!source||source.dexId||!['dex-import-'+source.id,'friend-import-'+source.id].includes(record.templateId)||!source.steps.filter(s=>s.required).every(step=>{
        const index=selected.findIndex(s=>s.operation===step.operation);
        if(index<0)return false;
        selected.splice(index,1);return true;
      }))fail(409,'가져온 루틴의 필수 기기를 먼저 연결해 주세요.','routine_device_not_placed');
    }
    const steps=record?.dexId?lookupPlan(record.dexId)?.steps:record?.actions;
    if(!record||!steps||!hasPlacedBindings(record,placedIds,steps))
      fail(409,'루틴에 사용할 가전을 마이룸에 먼저 배치해 주세요.','routine_device_not_placed');
    for(const step of record.actions||steps){
      const deviceId=record.bindings?.[step.actionId];
      if(!deviceId)continue;
      const item=placed.get(deviceId);
      const timedOff=step.operation===airOffTimer.actionId;
      const mode=timedOff?airOffTimer:commonModes[step.operation];
      if(mode&&applianceKind(units.get(deviceId))!==mode.kind&&applianceKind(item)!==mode.kind)
        fail(409,'이 제품군에서 설정할 수 있는 운전 모드를 골라 주세요.','routine_mode_not_supported');
      if(timedOff&&!validTimerHours(step.value))fail(409,'꺼짐 예약 시간을 1~8시간으로 설정해 주세요.','routine_mode_invalid_value');
      const kind=powerOperations[step.operation]?.kind;
      if(!['hub','switch'].includes(kind))continue;
      if(applianceKind(item)!==kind||!controlledLights(item,items).length)
        fail(409,'연결한 조명과 스위치를 확인해 주세요.','routine_device_not_linked');
    }
  }
}
export const notebookBalance=id=>walletSummary(database(),id);
export function bootstrap(request){
  const user=memberFor(request);
  const grant=user&&database().prepare('SELECT gangs,light_ids FROM thinq_light_grants WHERE owner=?').get(user.id);
  return user?{user:profile(user),bgm:bgmOf(user),floors:roomFloors(database(),user.id),lofts:roomLofts(database(),user.id),
    switchGrant:grant?.gangs||0,registeredLightIds:JSON.parse(grant?.light_ids||'[]'),
    routineImports:listImports(database(),user.id),decor:ownedDecor(database(),user.id),decorQuantities:decorQuantities(database(),user.id),entries:entries(user.id)}:null;
}
function sessionCookie(request,value,maxAge){
  const secure=request.socket.encrypted || process.env.MINIROOM_HTTPS==='1';
  return 'miniroom_session='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+maxAge+(secure?'; Secure':'');
}
function session(request,response,id){
  const secret=randomBytes(32).toString('hex'),ttl=30*86400;
  // Join and login both issue the replacement inside a transaction.
  const conn=database(),now=Date.now();
  conn.prepare('DELETE FROM sessions WHERE expires<=?').run(now);
  conn.prepare('UPDATE sessions SET replaced=1 WHERE owner=? AND replaced=0').run(id);
  conn.prepare('INSERT INTO sessions(token_hash,owner,expires) VALUES(?,?,?)').run(digest(secret),id,now+ttl*1000);
  response.setHeader('Set-Cookie',sessionCookie(request,secret,ttl));
}
async function payload(request){
  const chunks=[];let length=0;
  for await(const part of request){
    length+=part.length;if(length>3_000_000)fail(413,'방 데이터가 너무 큽니다.');
    chunks.push(part);
  }
  try{const data=JSON.parse(Buffer.concat(chunks));if(data&&typeof data==='object'&&!Array.isArray(data))return data}catch{}
  fail(400,'입력 형식을 확인하세요.');
}
function validateEntry(key,value){
  if(!validKey(key)||typeof value!=='string'||Buffer.byteLength(value)>900000)fail(400,'방 저장 항목을 확인하세요.');
  if(key.includes('.discovered.')||key.includes('.placement-clue.'))return;
  let raw;try{raw=JSON.parse(value)}catch{}
  if(!raw||typeof raw!=='object'||Array.isArray(raw))fail(400,'방 저장 형식을 확인하세요.');
  if(key.includes('.state')&&(!Array.isArray(raw.collection)||!Array.isArray(raw.savedRoutines)||raw.schemaVersion!==1))fail(400,'인벤토리 저장 형식을 확인하세요.');
  if(!key.includes('.state')&&(!raw.layouts||!['A','B','C'].includes(raw.room)))fail(400,'배치 저장 형식을 확인하세요.');
}
// Keep old links, retries and read markers from targeting a newer post after a deletion.
function nextGuestbookId(conn,kind){
  return conn.prepare('UPDATE guestbook_ids SET last_id=last_id+1 WHERE kind=? RETURNING last_id').get(kind).last_id;
}
function roomPreview(id,space,viewer,room='A'){
  if(room!=='A')fail(400,'방 구조를 확인해 주세요.');
  const row=database().prepare('SELECT * FROM members WHERE id=?').get(id);
  if(!row||!['my','dream'].includes(space)||(space==='my'&&viewer!==id&&!row.my_public))fail(404,'방을 열 수 없어요.');
  const saves=entries(id);
  const layout=JSON.parse((space==='my'?saves['lg-miniroom.dot.my']||saves['lg-miniroom.dot.my.thinq']:saves.dotroom)||'null');
  const theme=layout?.theme==='lime'?'lime':'pink';
  const owned=new Set(ownedDecor(database(),id));
  const shown=(layout?.layouts?.[room]??[]).filter(o=>o&&typeof o.k==='string'&&!o.k.startsWith('camera:')&&!shop.retiredRugs.includes(o.k)&&
    (shop.isLight(o.k)||!Object.hasOwn(shop.goods,o.k)||owned.has(o.k)));
  // Items are numbered again for visitors; a smart switch keeps its links by the new numbers.
  const renumbered=new Map(shown.map((o,index)=>[o.id,index+1]));
  const items=shown.map((o,index)=>({
    id:index+1,k:o.k,x:o.x,y:o.y,e:o.e||0,f:o.f||0,turn:o.turn||0,...(o.lv===2?{lv:2}:{}),
    ...(Array.isArray(o.links)&&o.links.length&&o.links.every(link=>renumbered.has(link))?{links:o.links.map(link=>renumbered.get(link))}:{}),
    ...(o.mount==='wall'&&/^catalog:light:LKW-LB032-[WR]$/.test(o.k)?{mount:'wall'}:{}),
    // A bed shows the bedding its owner bought; anything else falls back to the plain blanket.
    ...(shop.goods[o.k]?.variants&&Object.hasOwn(shop.goods[o.k].variants,o.variant)?{variant:o.variant}:{}),
    ...(o.k==='bed'&&Object.hasOwn(shop.bedding,o.bedding)&&owned.has(o.bedding)?{bedding:o.bedding}:{})
  }));
  const floor=roomFloors(database(),id)[space==='my'?'my-'+room:room]||null,loft=space==='dream'?roomLofts(database(),id)[room]||null:null;
  const finishes={};
  for(const group of ['벽지','바닥']){
    const choice=layout?.finishes?.[room]?.[group],good=choice&&shop.goods[choice.sku];
    if(good?.category===group&&owned.has(choice.sku)&&Object.hasOwn(good.variants,choice.variant))
      finishes[group]={sku:choice.sku,variant:choice.variant};
  }
  // 복층 꾸미기 (free finishes, one per part).
  const loftChoice=layout?.finishes?.[room]?.loft;
  if(loftChoice&&typeof loftChoice==='object'){
    const kept=Object.entries(loftChoice).filter(([part,set])=>['floor','stair','rail'].includes(part)&&['terrazzo','midnight','terracotta'].includes(set));
    if(kept.length)finishes.loft=Object.fromEntries(kept);
  }
  const state=JSON.parse(saves['lg-miniroom.state']||'null');
  const earned=space==='dream'?dexStatus(database(),row.id).earned:[];
  const placed=space==='dream'?placedDexProducts(shown,state):null;
  const equippedIds=equippedRefs(state,'dream').filter(dreamCategory).map(ref=>ref.templateId.slice(4)).filter(id=>earned.includes(id));
  const placedDevices=new Map(shown.flatMap((item,index)=>item.deviceId?[[item.deviceId,items[index]]]:[]));
  const equippedRoutines=space==='dream'
    ?discoveredRecipes(equippedIds,placed,{includeVariants:true}).map(recipe=>({...recipe,share:digest('dream:'+recipe.dexId)}))
    :publicRecipes(saves,{equippedOnly:true,placedDevices});
  return {owner:profile(row),bgm:bgmOf(row),space,room,theme,floor,loft,items,finishes,notes:notes(database(),id,space),
    guestbook:guestbook(database(),row,viewer),discoveries:discoveredRecipes(earned,viewer===id?null:placed),
    recipes:space==='my'?publicRecipes(saves):[],equippedRoutines};
}
const guestbook=(conn,owner,viewer)=>allNotes(conn,owner.id,viewer===owner.id||!!owner.my_public,viewer);

export async function serveMembers(request,response,url,weatherContext){
  const send=(status,body)=>response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(body));
  try{
    const path=url.pathname.slice('/api/members/'.length),method=request.method;
    const conn=database();
    if(method==='GET'&&path==='session'){
      const value=token(request);
      const row=value&&conn.prepare('SELECT replaced FROM sessions WHERE token_hash=? AND expires>?').get(digest(value),Date.now());
      if(!row||row.replaced)return send(401,{code:row?'session_replaced':'session_expired'});
      return send(200,{stamp:sessionStamp(request)});
    }
    if(method==='GET'){
      const user=memberFor(request);
      if(path==='me')return send(200,{user:user?ownProfile(user):null,needsCredentials:!!user&&!conn.prepare('SELECT 1 FROM member_credentials WHERE owner=?').get(user.id)});
      if(!user)fail(401,'먼저 로그인하세요.');
      if(path==='home-location'){
        const home=conn.prepare('SELECT latitude,longitude,label FROM member_home_locations WHERE owner=?').get(user.id);
        return send(200,{owner:user.id,home:home??null});
      }
      if(path==='dream-discoveries')return send(200,{dex:{...dexStatus(conn,user.id),read:readDexCards(conn,user.id)}});
      if(path==='profile-frames')return send(200,{equipped:user.frame_level,level:walletSummary(conn,user.id).level,people:[...people].map(([id,name])=>({id,name})),characters:[...characters].map(([id,name])=>({id,name})),frames:[...frames].map(([level,name])=>({level,name}))});
      if(path==='schedule-result')return send(200,{run:lastScheduledRun(conn,user.id,url.searchParams.get('routine')||'')});
      if(path==='device-status'){
        return send(200,{owner:user.id,source:'demo',readings:demoReadings(conn,user.id)});
      }
      if(path==='friends'){
        const rows=conn.prepare('SELECT m.* FROM member_friends f JOIN members m ON m.id=f.friend WHERE f.owner=? ORDER BY m.nickname,m.id').all(user.id);
        const incoming=conn.prepare('SELECT m.* FROM friend_requests r JOIN members m ON m.id=r.sender WHERE r.recipient=? ORDER BY m.nickname,m.id').all(user.id);
        const outgoing=conn.prepare('SELECT m.* FROM friend_requests r JOIN members m ON m.id=r.recipient WHERE r.sender=? ORDER BY m.nickname,m.id').all(user.id);
        const day=koreaDay();
        const counts=visitCounts(conn,user.id,day);
        const visitors=conn.prepare('SELECT m.id,m.nickname,m.avatar,m.room_character AS character,m.frame_level AS frameLevel,m.tone FROM home_visits v JOIN members m ON m.id=v.visitor WHERE v.owner=? AND v.day=? ORDER BY v.rowid DESC LIMIT 3').all(user.id,day);
        const news=conn.prepare(`SELECT m.id,m.nickname,m.avatar,m.room_character AS character,m.frame_level AS frameLevel,m.tone,r.kind,r.created,
          CASE WHEN r.kind='collection' AND instr(r.event,'/')>1 THEN substr(r.event,1,instr(r.event,'/')-1) END AS family
          FROM member_friends f
          JOIN members m ON m.id=f.friend JOIN rewards r ON r.owner=f.friend
          WHERE f.owner=? AND r.kind IN ('collection','friend')
            AND r.created>COALESCE((SELECT cleared FROM news_reads WHERE owner=f.owner),0)
          ORDER BY r.created DESC,r.rowid DESC LIMIT 3`).all(user.id);
        return send(200,{visits:{...counts,visitors},news,members:rows.map(profile),incoming:incoming.map(profile),outgoing:outgoing.map(profile)});
      }
      if(path==='random-room'){
        const member=conn.prepare(`SELECT id FROM members m WHERE id<>? AND id<>? AND NOT EXISTS
          (SELECT 1 FROM member_friends f WHERE f.owner=? AND f.friend=m.id) ORDER BY random() LIMIT 1`).get(user.id,url.searchParams.get('exclude')||'',user.id);
        return send(200,{id:member?.id??null});
      }
      if(path==='find'){
        const q=(url.searchParams.get('q')||'').trim().slice(0,32);
        const mode=url.searchParams.get('by');
        const rows=!q?[]:mode==='id'?conn.prepare('SELECT * FROM members WHERE id=?').all(q):
          mode==='nickname'?conn.prepare('SELECT * FROM members WHERE nickname=? ORDER BY id LIMIT 30').all(q):
          conn.prepare('SELECT * FROM members WHERE id=? OR nickname=? ORDER BY id LIMIT 30').all(q,q);
        return send(200,{members:rows.map(profile)});
      }
      if(path==='home'){
        const space=url.searchParams.get('space')==='my'?'my':'dream';
        return send(200,{user:profile(user),wallet:wallet(conn,user.id),notes:notes(conn,user.id,space),
          visits:visitCounts(conn,user.id,koreaDay()),
          unread:conn.prepare(`SELECT count(*) AS n FROM guest_notes WHERE room_owner=? AND space=? AND writer<>? AND id>
            COALESCE((SELECT last_note FROM note_reads WHERE owner=? AND space=?),0)`).get(user.id,space,user.id,user.id,space).n});
      }
      if(path==='music')return send(200,{owner:user.id,bgm:bgmOf(user)});
      if(path==='wallet')return send(200,wallet(conn,user.id));
      if(path==='imports')return send(200,{imports:listImports(conn,user.id)});
      if(path==='room'){
        const peer=url.searchParams.get('id');
        const room=roomPreview(peer,url.searchParams.get('space'),user.id,url.searchParams.get('layout')??'A');
        const relationship=peer===user.id?'self':conn.prepare(`SELECT CASE
          WHEN EXISTS(SELECT 1 FROM member_friends WHERE owner=:viewer AND friend=:owner) THEN 'friends'
          WHEN EXISTS(SELECT 1 FROM friend_requests WHERE sender=:viewer AND recipient=:owner) THEN 'outgoing'
          WHEN EXISTS(SELECT 1 FROM friend_requests WHERE sender=:owner AND recipient=:viewer) THEN 'incoming'
          ELSE 'none' END AS state`).get({viewer:user.id,owner:peer}).state;
        return send(200,{...room,relationship,visits:visitCounts(conn,peer,koreaDay())});
      }
      fail(404,'경로를 찾을 수 없어요.');
    }
    if(method!=='POST')fail(405,'지원하지 않는 방식입니다.');
    if(request.headers['x-miniroom']!=='1'||(request.headers.origin&&new URL(request.headers.origin).host!==request.headers.host))fail(403,'요청 출처를 확인하세요.');
    const data=await payload(request);
    // A login can finish while the previous device is still sending its request body.
    const user=memberFor(request);
    if(path==='join'){
      if(user)fail(409,'다른 계정을 만들려면 먼저 로그아웃하세요.');
      const name=nickname(data.nickname),fields=await credentials(data);
      conn.exec('BEGIN IMMEDIATE');
      try{
        const id=nextUid(conn);
        if(data.myPublic!==undefined && typeof data.myPublic!=='boolean')fail(400,'방 공개 설정을 확인하세요.');
        conn.prepare('INSERT INTO members(id,nickname,avatar,my_public) VALUES(?,?,?,?)').run(id,name,avatar(data.avatar??'cat'),Number(data.myPublic??false));
        setCredentials(conn,id,fields);
        if(data.completedIntro===true)markIntroSeen(conn,id);
        session(request,response,id);conn.exec('COMMIT');
        return send(201,{id});
      }catch(error){conn.exec('ROLLBACK');throw error}
    }
    if(path==='login'){
        const row=conn.prepare('SELECT * FROM member_credentials WHERE username=?').get(loginName(data.username));
        const invalid=()=>fail(401,'아이디와 비밀번호를 확인하세요.');
        if(!row||typeof data.password!=='string'||!/^\d{6}$/.test(data.password))invalid();
        const now=Date.now();
        if(row.window_end>now&&row.attempts>=10)fail(429,'잠시 후 다시 로그인해 주세요.');
        conn.prepare('UPDATE member_credentials SET attempts=?,window_end=? WHERE owner=?').run(row.window_end>now?row.attempts+1:1,row.window_end>now?row.window_end:now+300000,row.owner);
        const hash=await derive(data.password,row.salt,64);
        if(!timingSafeEqual(Buffer.from(row.password_hash,'hex'),hash))invalid();
        atomic(conn,()=>{
          conn.prepare('UPDATE member_credentials SET attempts=0,window_end=0 WHERE owner=?').run(row.owner);
          if(data.completedIntro===true)markIntroSeen(conn,row.owner);
          session(request,response,row.owner);
        });
        return send(200,{user:profile(conn.prepare('SELECT * FROM members WHERE id=?').get(row.owner))});
    }
    if(!user)fail(401,'다시 로그인하세요.');
    if(data.owner!==user.id && !(path==='note-delete' && data.owner===undefined))fail(409,'로그인한 계정이 변경됐어요.');
    if(path==='home-address')return send(200,await lookupHomeAddress(data));
    if(path==='current-weather'){
      const grid=currentWeatherGrid(data.point);
      if(!grid)fail(400,'현재 위치의 날씨를 확인할 수 없어요.');
      return send(200,await weatherContext(grid));
    }
    if(path==='home-location'){
      if(data.home===null){
        conn.prepare('DELETE FROM member_home_locations WHERE owner=?').run(user.id);
        return send(200,{owner:user.id,home:null});
      }
      const {latitude,longitude}=data.home??{};
      if(!validPoint(data.home))
        fail(400,'위치를 다시 확인해 주세요.');
      const label=data.home.label??'';
      if(typeof label!=='string'||label.length>200)fail(400,'주소를 다시 선택해 주세요.');
      const home={latitude:Number(latitude.toFixed(5)),longitude:Number(longitude.toFixed(5)),label:label.trim()};
      conn.prepare(`INSERT INTO member_home_locations(owner,latitude,longitude,label) VALUES(?,?,?,?)
        ON CONFLICT(owner) DO UPDATE SET latitude=excluded.latitude,longitude=excluded.longitude,label=excluded.label`).run(user.id,home.latitude,home.longitude,home.label);
      return send(200,{owner:user.id,home});
    }
    if(path==='intro-complete'){markIntroSeen(conn,user.id);return send(200,{ok:true})}
    if(path==='demo-routine-step'){
      const result=atomic(conn,()=>runDemoStep(conn,user.id,data));
      // The demo lamp acknowledges brightness changes later than the TV.
      if(result.status==='confirmed'&&result.operation.startsWith('light-'))await new Promise(resolve=>setTimeout(resolve,1100));
      return send(200,result);
    }
    if(path==='trade'){
      const receipt=trade(conn,user.id,data);syncPlacementWindows(conn,user.id,Date.now());
      return send(200,receipt.kind==='buy'?{...receipt,decorQuantities:decorQuantities(conn,user.id)}:receipt);
    }
    if(path==='dream-photo')return send(200,receiveDreamPhoto(conn,user.id,data));
    if(path==='room-expand')return send(200,expandRoom(conn,user.id,data));
    if(path==='loft-build')return send(200,buildLoft(conn,user.id,data));
    if(path==='loft-expand')return send(200,expandLoft(conn,user.id,data));
    if(path==='loft-stair')return send(200,moveLoftStair(conn,user.id,data));
    if(path==='room-shrink')return send(200,shrinkRoom(conn,user.id,data));
    if(path==='daily-claim')return send(200,atomic(conn,()=>{claimDaily(conn,user.id);return wallet(conn,user.id)}));
    if(path==='routine-experience')return send(200,routineExperience(conn,user.id,data));
    if(path==='dream-usage')return send(200,dreamUsage(conn,user.id,data));
    if(path==='credentials'){
      const fields=await credentials(data);
      if(memberFor(request)?.id!==user.id)fail(401,'다시 로그인하세요.');
      if(conn.prepare('SELECT 1 FROM member_credentials WHERE owner=?').get(user.id))fail(409,'이미 로그인 정보가 설정됐어요.');
      setCredentials(conn,user.id,fields);return send(200,{ok:true});
    }
    if(path==='news-clear'){
      // Hide friend news up to the newest item the member saw; later news still appears.
      if(!Number.isSafeInteger(data.before)||data.before<0||data.before>Date.now()+60000)fail(400,'지울 소식을 확인해 주세요.');
      conn.prepare('INSERT INTO news_reads VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET cleared=max(cleared,excluded.cleared)').run(user.id,data.before);
      return send(200,{ok:true});
    }
    if(path==='appearance'){
      const choices={skin:['sky','sunset','night','blossom'],tone:['pink','blue','purple','gold','green'],note_alert:['on','off']};
      if(!Object.hasOwn(choices,data.key)||!choices[data.key].includes(data.value))fail(400,'설정값을 다시 선택하세요.');
      conn.prepare('UPDATE members SET '+data.key+'=? WHERE id=?').run(data.value,user.id);
      return send(200,{ok:true});
    }
    if(path==='friend'){
      const peer=data.friend,me=user.id;
      const action=data.action??(data.add===true?'request':data.add===false?'remove':null);
      if(typeof peer!=='string'||!/^\d{8}$/.test(peer)||!['request','accept','decline','cancel','remove'].includes(action))fail(400,'친구 정보를 확인해 주세요.');
      if(peer===me)fail(400,'자신에게 친구 신청을 보낼 수 없어요.');
      const state=atomic(conn,()=>{
        if(!conn.prepare('SELECT 1 FROM members WHERE id=?').get(peer))fail(404,'회원을 찾을 수 없어요.');
        const friends=conn.prepare('SELECT 1 FROM member_friends WHERE owner=? AND friend=?').get(me,peer);
        const drop=conn.prepare('DELETE FROM friend_requests WHERE sender=? AND recipient=?');
        if(action==='remove'){
          conn.prepare('DELETE FROM member_friends WHERE (owner=? AND friend=?) OR (owner=? AND friend=?)').run(me,peer,peer,me);
          return 'none';
        }
        if(friends)return 'friends';
        if(action==='cancel'){drop.run(me,peer);return 'none'}
        if(action==='decline'){drop.run(peer,me);return 'none'}
        if(action==='accept'){
          if(!drop.run(peer,me).changes)fail(409,'받은 친구 신청이 없어요. 목록을 다시 확인해 주세요.');
          conn.prepare('INSERT INTO member_friends(owner,friend) VALUES(?,?),(?,?)').run(me,peer,peer,me);
          return 'friends';
        }
        if(conn.prepare('SELECT 1 FROM friend_requests WHERE sender=? AND recipient=?').get(peer,me))return 'incoming';
        conn.prepare('INSERT OR IGNORE INTO friend_requests(sender,recipient) VALUES(?,?)').run(me,peer);
        return 'outgoing';
      });
      return send(200,{ok:true,state});
    }
    if(path==='visit'){
      const room=conn.prepare('SELECT my_public FROM members WHERE id=?').get(data.source);
      if(!room||!['dream','my'].includes(data.space)||(data.space==='my'&&data.source!==user.id&&!room.my_public))fail(404,'방을 열 수 없어요.');
      const day=koreaDay();
      let quest=null;
      if(data.source!==user.id)atomic(conn,()=>{
        conn.prepare('INSERT OR IGNORE INTO home_visits(owner,visitor,day) VALUES(?,?,?)').run(data.source,user.id,day);
        if(data.space==='dream'){
          const friend=conn.prepare('SELECT 1 FROM member_friends WHERE owner=? AND friend=?').get(user.id,data.source);
          quest=markDaily(conn,user.id,friend?'friend-visit':'stranger');
        }
      });
      return send(200,{ok:true,quest,visits:visitCounts(conn,data.source,day)});
    }
    if(path==='read-notes'){
      const note=conn.prepare('SELECT id FROM guest_notes WHERE id=? AND room_owner=? AND space=?').get(data.lastNote,user.id,data.space);
      if(!note)fail(400,'방명록 글을 확인하세요.');
      conn.prepare(`INSERT INTO note_reads(owner,space,last_note) VALUES(?,?,?) ON CONFLICT(owner,space)
        DO UPDATE SET last_note=max(last_note,excluded.last_note)`).run(user.id,data.space,note.id);
      return send(200,{ok:true});
    }
    if(path==='status'){
      const message=statusMessage(data.message);
      conn.prepare('UPDATE members SET status_message=? WHERE id=?').run(message,user.id);
      return send(200,{message});
    }
    if(path==='music'){
      const list=data.playlist;
      if(!Array.isArray(list)||new Set(list).size!==list.length||!list.every(id=>typeof id==='string'&&knownTrack(id)))
        fail(400,'목록에 있는 곡을 한 번씩만 골라 주세요.');
      if(typeof data.repeat!=='boolean'||typeof data.shuffle!=='boolean')fail(400,'반복과 랜덤 설정을 확인해 주세요.');
      if(data.repeat&&data.shuffle)fail(400,'반복 재생과 랜덤 재생은 하나만 켤 수 있어요.');
      conn.prepare('UPDATE members SET bgm_playlist=?,bgm_repeat=?,bgm_shuffle=? WHERE id=?')
        .run(JSON.stringify(list),data.repeat?'on':'off',data.shuffle?'on':'off',user.id);
      return send(200,{bgm:bgmOf({bgm_playlist:JSON.stringify(list),bgm_repeat:data.repeat?'on':'off',bgm_shuffle:data.shuffle?'on':'off'})});
    }
    if(path==='note-delete'){
      if(!Number.isSafeInteger(data.noteId)||data.noteId<1)fail(400,'방명록 글을 확인해 주세요.');
      atomic(conn,()=>{
        const note=conn.prepare('SELECT room_owner FROM guest_notes WHERE id=?').get(data.noteId);
        if(!note)fail(404,'방명록 글을 찾을 수 없어요.');
        if(note.room_owner!==user.id)fail(403,'방 주인만 글을 삭제할 수 있어요.');
        conn.prepare('DELETE FROM note_comments WHERE note_id=?').run(data.noteId);
        conn.prepare('DELETE FROM guest_notes WHERE id=?').run(data.noteId);
      });
      return send(200,{ok:true});
    }
    if(path==='note'){
      roomPreview(data.source,data.space,user.id);
      const message=typeof data.message==='string'?data.message.trim():'';
      if(!message||message.length>200)fail(400,'방명록은 1~200자로 입력하세요.');
      let quest=null;
      atomic(conn,()=>{
        const id=nextGuestbookId(conn,'note');
        conn.prepare('INSERT INTO guest_notes(id,room_owner,space,writer,message,created) VALUES(?,?,?,?,?,?)')
        .run(id,data.source,data.space,user.id,message,Date.now());
        if(conn.prepare('SELECT 1 FROM member_friends WHERE owner=? AND friend=?').get(user.id,data.source))quest=markDaily(conn,user.id,'note');
      });
      return send(201,{quest,notes:notes(conn,data.source,data.space),
        guestbook:guestbook(conn,conn.prepare('SELECT * FROM members WHERE id=?').get(data.source),user.id)});
    }
    // Comments on a guestbook note: only the note's writer and the room owner may write them.
    if(path==='comment'||path==='comment-delete'||path==='read-comments'){
      if(typeof data.source!=='string')fail(400,'방 정보를 확인해 주세요.');
      const owner=conn.prepare('SELECT * FROM members WHERE id=?').get(data.source);
      if(!owner)fail(404,'방을 찾을 수 없어요.');
      if(path==='read-comments'){
        if(!Number.isSafeInteger(data.lastComment)||data.lastComment<0)fail(400,'댓글 정보를 확인해 주세요.');
        readComments(conn,user.id,owner.id,data.lastComment);
        return send(200,{ok:true});
      }
      if(path==='comment'){
        if(!Number.isSafeInteger(data.noteId))fail(400,'방명록 글을 확인해 주세요.');
        const note=conn.prepare('SELECT * FROM guest_notes WHERE id=? AND room_owner=?').get(data.noteId,owner.id);
        if(!note)fail(404,'방명록 글을 찾을 수 없어요.');
        roomPreview(owner.id,note.space,user.id);
        if(user.id!==owner.id&&user.id!==note.writer)fail(403,'방명록 작성자와 방 주인만 댓글을 달 수 있어요.');
        const message=typeof data.message==='string'?data.message.trim():'';
        if(!message||message.length>200)fail(400,'댓글은 1~200자로 입력하세요.');
        atomic(conn,()=>{
          const id=nextGuestbookId(conn,'comment');
          conn.prepare('INSERT INTO note_comments(id,note_id,writer,message,private,created) VALUES(?,?,?,?,?,?)')
            .run(id,note.id,user.id,message,data.private===true?1:0,Date.now());
        });
        return send(201,{guestbook:guestbook(conn,owner,user.id)});
      }
      if(!Number.isSafeInteger(data.commentId))fail(400,'댓글을 확인해 주세요.');
      const comment=conn.prepare(`SELECT c.id,c.writer FROM note_comments c JOIN guest_notes n ON n.id=c.note_id
        WHERE c.id=? AND n.room_owner=?`).get(data.commentId,owner.id);
      if(!comment)fail(404,'댓글을 찾을 수 없어요.');
      if(comment.writer!==user.id&&owner.id!==user.id)fail(403,'댓글을 지울 수 없어요.');
      conn.prepare('DELETE FROM note_comments WHERE id=?').run(comment.id);
      return send(200,{guestbook:guestbook(conn,owner,user.id)});
    }
    if(path==='routine-delete'){
      const id=data.importId;
      const key=data.key;
      const ref={templateId:data.templateId,anchorId:data.anchorId};
      if((id!==undefined&&(!Number.isSafeInteger(id)||id<1))||
        (id===undefined&&(!['lg-miniroom.state','lg-miniroom.state.thinq'].includes(key)||
        typeof ref.templateId!=='string'||typeof ref.anchorId!=='string')))
        fail(400,'삭제할 루틴을 확인해 주세요.');
      const changes=atomic(conn,()=>{
        const keys=['lg-miniroom.state','lg-miniroom.state.thinq'];
        if(id!==undefined&&!conn.prepare('UPDATE imports SET removed=1 WHERE owner=? AND id=?').run(user.id,id).changes)
          fail(404,'가져온 루틴을 찾을 수 없어요.');
        const updates=[];
        for(const stateKey of id===undefined?[key]:keys){
          const before=conn.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(user.id,stateKey)?.value;
          if(!before)continue;
          const state=JSON.parse(before);
          const removed=state.savedRoutines.filter(r=>id===undefined?sameRoutine(r,ref):
            r.importId===id||r.templateId==='friend-import-'+id||r.templateId==='dex-import-'+id);
          if(!removed.length)continue;
          state.savedRoutines=state.savedRoutines.filter(r=>!removed.includes(r));
          for(const space of ['my','dream']){
            const refs=equippedRefs(state,space);
            const kept=refs.filter(item=>!removed.some(record=>sameRoutine(item,record)));
            if(kept.length!==refs.length)writeEquipment(state,space,kept);
          }
          state.revision++;
          const value=JSON.stringify(state);
          conn.prepare('UPDATE saves SET value=? WHERE owner=? AND key=?').run(value,user.id,stateKey);
          if(stateKey==='lg-miniroom.state')setDreamEquipmentWeight(conn,user.id,dreamEquipWeight(state));
          updates.push({key:stateKey,before,value});
          const layoutKey=stateKey.replace('.state','.dot.my');
          const layoutBefore=conn.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(user.id,layoutKey)?.value;
          if(!layoutBefore)continue;
          const layout=JSON.parse(layoutBefore);
          const unlink=new Set(removed.map(record=>record.templateId).filter(templateId=>!state.savedRoutines.some(r=>r.templateId===templateId)));
          let changed=false;
          for(const items of Object.values(layout?.layouts||{}))for(const item of Array.isArray(items)?items:[]){
            if(!Array.isArray(item?.routineIds)||!item.routineIds.some(routineId=>unlink.has(routineId)))continue;
            item.routineIds=item.routineIds.filter(routineId=>!unlink.has(routineId));
            changed=true;
          }
          if(changed){
            const layoutValue=JSON.stringify(layout);
            conn.prepare('UPDATE saves SET value=? WHERE owner=? AND key=?').run(layoutValue,user.id,layoutKey);
            updates.push({key:layoutKey,before:layoutBefore,value:layoutValue});
          }
        }
        return updates;
      });
      return send(200,{changes,imports:listImports(conn,user.id)});
    }
    if(path==='import'){
      const space=data.space??'my';
      if(!['my','dream'].includes(space))fail(400,'방을 확인해 주세요.');
      if(data.source===user.id)fail(400,'친구의 방에서 루틴을 가져오세요.');
      const room=roomPreview(data.source,space,user.id);
      const equipped=room.equippedRoutines.find(r=>r.share===data.share);
      if(!equipped)fail(404,'장착한 루틴을 찾을 수 없어요.');
      const {previewActions,placedProducts,...recipe}=equipped;
      conn.exec('BEGIN IMMEDIATE');
      try{
        const inserted=conn.prepare('INSERT INTO imports(owner,source,share,recipe) VALUES(?,?,?,?) ON CONFLICT DO NOTHING')
          .run(user.id,data.source,recipe.share,JSON.stringify(recipe));
        const copy=conn.prepare('SELECT id,recipe FROM imports WHERE owner=? AND source=? AND share=?').get(user.id,data.source,recipe.share);
        conn.prepare('UPDATE imports SET removed=0 WHERE owner=? AND id=? AND removed=1').run(user.id,copy.id);
        const quest=inserted.changes&&conn.prepare('SELECT 1 FROM member_friends WHERE owner=? AND friend=?').get(user.id,data.source)?markDaily(conn,user.id,'import'):null;
        rewardImport(conn,user.id,copy.id,JSON.parse(copy.recipe));
        conn.exec('COMMIT');return send(200,{id:copy.id,quest});
      }catch(error){conn.exec('ROLLBACK');throw error}
    }
    if(path==='claim'){
      conn.exec('BEGIN IMMEDIATE');
      try{const firstPlacement=claim(conn,user.id);const result={...wallet(conn,user.id),firstPlacement};conn.exec('COMMIT');return send(200,result)}
      catch(error){conn.exec('ROLLBACK');throw error}
    }
    if(path==='logout'){
      conn.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(token(request)));
      response.setHeader('Set-Cookie',sessionCookie(request,'',0));
      return send(200,{ok:true});
    }
    if(path==='profile-frame'){
      if(!frames.has(data.level))fail(400,'테두리를 다시 선택해 주세요.');
      if(data.level>walletSummary(conn,user.id).level)fail(403,'Lv.'+data.level+'에 열려요.');
      if(data.character!==undefined&&!characters.has(data.character))fail(400,'방 캐릭터를 다시 선택해 주세요.');
      const face=data.avatar===undefined?null:avatar(data.avatar);
      conn.prepare('UPDATE members SET frame_level=?,room_character=COALESCE(?,room_character),avatar=COALESCE(?,avatar) WHERE id=?')
        .run(data.level,data.character??null,face,user.id);
      return send(200,{equipped:data.level,user:profile(conn.prepare('SELECT * FROM members WHERE id=?').get(user.id))});
    }
    if(path==='profile'){
      if(typeof data.myPublic!=='boolean')fail(400,'방 공개 설정을 확인하세요.');
      if(data.character!==undefined&&!characters.has(data.character))fail(400,'선택할 수 없는 캐릭터예요.');
      conn.prepare('UPDATE members SET nickname=?,my_public=?,avatar=COALESCE(?,avatar),room_character=COALESCE(?,room_character),status_message=COALESCE(?,status_message) WHERE id=?')
        .run(nickname(data.nickname),Number(data.myPublic),data.avatar===undefined?null:avatar(data.avatar),data.character??null,
          data.message===undefined?null:statusMessage(data.message),user.id);
      return send(200,{ok:true,user:ownProfile(conn.prepare('SELECT * FROM members WHERE id=?').get(user.id))});
    }
    if(path==='dream-discoveries'){
      await checkDreamScenes(conn,user.id,lookupSceneWeather);
      return send(200,{dex:{...dexStatus(conn,user.id),read:readDexCards(conn,user.id)}});
    }
    if(path==='save'){
      if(typeof data.key==='string'&&data.key.startsWith('lg-miniroom.discovered.'))
        fail(400,'루틴 도감은 저장된 드림룸 배치에서 확인해요.');
      if(!validKey(data.key))fail(400,'알 수 없는 저장 항목입니다.');
      if(data.value!==null)validateEntry(data.key,data.value);
      const result=atomic(conn,()=>{
        const prior=conn.prepare('SELECT value FROM saves WHERE owner=? AND key=?').get(user.id,data.key)?.value??null;
        if(prior!==data.value&&prior!==data.before)fail(409,'더 최근에 저장된 변경이 있어요.','save_conflict');
        const collectionState=data.key==='lg-miniroom.state'||data.key==='lg-miniroom.state.thinq';
        if(collectionState)settleOldCollection(conn,user.id);
        let firstPlacement=false;
        if(prior!==data.value){
          if(['dotroom','lg-miniroom.dot.my','lg-miniroom.dot.my.thinq'].includes(data.key))
            verifyFurnitureLayout(conn,user.id,data.key,JSON.parse(prior),JSON.parse(data.value));
          if(data.key==='dotroom')verifyDreamLayout(conn,user.id,JSON.parse(prior),JSON.parse(data.value));
          if(data.key==='lg-miniroom.state'){
            const stock=JSON.parse(prior)?.stock||{},next=JSON.parse(data.value);
            if(JSON.stringify(stock)!==JSON.stringify(next?.stock||{})||Object.keys(stock).some(k=>!next?.collection?.some(item=>stockKey(item)===k)))
              fail(409,'수집 수량이 바뀌었어요. 새로고침해 주세요.');
          }
          if(collectionState&&data.value){
            const next=JSON.parse(data.value),previous=JSON.parse(prior);
            if(next.savedRoutines?.some(r=>r?.actions?.some(unsupportedRoutineStep)))fail(409,'루틴 목록이 변경됐어요. 새로고침해 주세요.');
            verifyRoutineEdits(conn,user.id,data.key,previous,next);
            if(next.savedRoutines.some(isPrototypeRecipe))fail(409,'루틴 도감에서 사용할 루틴을 선택해 주세요.');
            const cards=next.savedRoutines.filter(r=>r?.dexId);
            if(cards.length){
              const earned=new Set(dexStatus(conn,user.id).earned);
              const imports=new Map(listImports(conn,user.id).map(r=>[r.id,r.dexId]));
              for(const card of cards){
                const valid=card.importId?imports.get(card.importId)===card.dexId&&card.templateId==='dex-import-'+card.importId:
                  card.templateId==='dex-'+card.dexId&&(earned.has(card.dexId)||
                    previous?.savedRoutines?.some(r=>sameRoutine(r,card)&&r.dexId===card.dexId&&!r.importId));
                if(!valid)fail(409,'발견했거나 가져온 도감 카드를 확인해 주세요.');
              }
            }
            const oldKeys=new Set(previous?.collection||[]);
            creditCollection(conn,user.id,next.collection.filter(key=>!oldKeys.has(key)));
          }
          if(data.value===null)conn.prepare('DELETE FROM saves WHERE owner=? AND key=?').run(user.id,data.key);
          else conn.prepare('INSERT INTO saves VALUES(?,?,?) ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value').run(user.id,data.key,data.value);
          if(data.key==='lg-miniroom.state')setDreamEquipmentWeight(conn,user.id,dreamEquipWeight(JSON.parse(data.value)));
          if(data.key==='dotroom'||data.key==='lg-miniroom.state')syncPlacementWindows(conn,user.id,Date.now());
          if(data.value&&(data.key==='dotroom'||collectionState))firstPlacement=creditFirstPlacement(conn,user.id);
        }
        return {ok:true,collectionState,firstPlacement};
      });
      return send(200,result);
    }
    fail(404,'경로를 찾을 수 없어요.');
  }catch(error){return send(error.status||500,{error:error.status?error.message:'회원 저장소를 열 수 없어요.',code:error.status?error.code:undefined,need:error.status?error.need:undefined,floor:error.status?error.floor:undefined,loft:error.status?error.loft:undefined,blockers:error.status?error.blockers:undefined})}
}
