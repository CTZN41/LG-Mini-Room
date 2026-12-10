import {routineDisplayIcon} from './public/routine-templates.mjs';
import {createHash} from 'node:crypto';
import {equippedRefs,sameRoutine,dexStampIcon,lookupPlan,legacyCards,isPrototypeRecipe} from './public/dream-dex.mjs';
import {localPreparationOperation,powerOperations,commonModes,airOffTimer} from './public/appliance-controls.mjs';

export function visitCounts(conn,owner,day){
  return conn.prepare(`SELECT COUNT(CASE WHEN day=? THEN 1 END) AS today, COUNT(*) AS total
    FROM home_visits WHERE owner=?`).get(day,owner);
}

export function setupCommunity(db){
  db.exec(`CREATE TABLE IF NOT EXISTS guest_notes(
      id INTEGER PRIMARY KEY, room_owner TEXT NOT NULL REFERENCES members(id), space TEXT NOT NULL,
      writer TEXT NOT NULL REFERENCES members(id), message TEXT NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS home_visits(owner TEXT NOT NULL REFERENCES members(id),visitor TEXT NOT NULL REFERENCES members(id),day TEXT NOT NULL,PRIMARY KEY(owner,day,visitor));
    CREATE TABLE IF NOT EXISTS note_reads(owner TEXT NOT NULL REFERENCES members(id),space TEXT NOT NULL,last_note INTEGER NOT NULL,PRIMARY KEY(owner,space));
    CREATE INDEX IF NOT EXISTS notes_by_room ON guest_notes(room_owner,space,id);
    CREATE TABLE IF NOT EXISTS note_comments(
      id INTEGER PRIMARY KEY, note_id INTEGER NOT NULL REFERENCES guest_notes(id), writer TEXT NOT NULL REFERENCES members(id),
      message TEXT NOT NULL, private INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS comments_by_note ON note_comments(note_id,id);
    CREATE TABLE IF NOT EXISTS comment_reads(
      viewer TEXT NOT NULL REFERENCES members(id), owner TEXT NOT NULL REFERENCES members(id),
      last_comment INTEGER NOT NULL, PRIMARY KEY(viewer,owner));
    CREATE TABLE IF NOT EXISTS guestbook_ids(kind TEXT PRIMARY KEY,last_id INTEGER NOT NULL);
    INSERT INTO guestbook_ids VALUES
      ('note',max(coalesce((SELECT max(id) FROM guest_notes),0),coalesce((SELECT max(last_note) FROM note_reads),0))),
      ('comment',max(coalesce((SELECT max(id) FROM note_comments),0),coalesce((SELECT max(last_comment) FROM comment_reads),0)))
      ON CONFLICT(kind) DO UPDATE SET last_id=max(last_id,excluded.last_id);
    CREATE TABLE IF NOT EXISTS news_reads(owner TEXT PRIMARY KEY REFERENCES members(id),cleared INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS member_friends(
      owner TEXT NOT NULL REFERENCES members(id), friend TEXT NOT NULL REFERENCES members(id),
      PRIMARY KEY(owner,friend), CHECK(owner<>friend));
    CREATE TABLE IF NOT EXISTS imports(
      id INTEGER PRIMARY KEY, owner TEXT NOT NULL REFERENCES members(id), source TEXT NOT NULL REFERENCES members(id),
      share TEXT NOT NULL, recipe TEXT NOT NULL, removed INTEGER NOT NULL DEFAULT 0, UNIQUE(owner,source,share));`);
}
// Called inside the member schema transaction. Mutual legacy additions already carry both consents.
export function setupFriendRequests(db){
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='friend_requests'").get())return;
  db.exec(`CREATE TABLE friend_requests(
    sender TEXT NOT NULL REFERENCES members(id), recipient TEXT NOT NULL REFERENCES members(id),
    PRIMARY KEY(sender,recipient), CHECK(sender<>recipient));
    CREATE INDEX friend_requests_received ON friend_requests(recipient,sender);
    INSERT INTO friend_requests(sender,recipient)
      SELECT f.owner,f.friend FROM member_friends f WHERE NOT EXISTS
        (SELECT 1 FROM member_friends r WHERE r.owner=f.friend AND r.friend=f.owner);
    DELETE FROM member_friends WHERE (owner,friend) IN (SELECT sender,recipient FROM friend_requests);`);
}

export const operations={
  'tv-on':['tv','TV 켜기'],'light-dim':['light','조명 30%'],'light-off':['light','조명 끄기'],
  'air-cool':['air','에어컨 냉방'],'air-clean':['purifier','자동 청정'],'air-quiet':['purifier','저소음 청정'],'wash-normal':['washer','표준 세탁'],
  'style-refresh':['styler','의류 리프레시'],'robot-clean':['robot_vacuum','바닥 청소']
};
Object.assign(operations,{'light-on':['light','조명 켜기'],'tv-off':['tv','TV 끄기'],'air-off':['air','냉방 종료'],
  'robot-pause':['robot_vacuum','청소 일시 정지'],'air-on':['air','에어컨 켜기'],'purifier-on':['purifier','공기청정기 켜기']});
for(const {actionId,kind,label} of [...Object.values(powerOperations),...Object.values(commonModes),airOffTimer])operations[actionId]??=[kind,label];

const periods=['아침','점심','활동 시간','저녁','밤'];
function publicPeriod(time){
  if(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))return '시간 제한 없음';
  const hour=Number(time.slice(0,2));
  return hour<6||hour>=21?'밤':hour<11?'아침':hour<17?'점심':'저녁';
}
// Only deliberately published outdoor thresholds belong here, never a weather reading or location.
const weatherLabels={minTemp:'더운 날',maxTemp:'쌀쌀한 날',minHumidity:'습한 날',maxHumidity:'건조한 날',rain:'비 오는 날',precipitation:'눈·진눈깨비'};
function publicWeather(c){
  return Object.entries(weatherLabels).filter(([k])=>c?.[k]!=null&&c[k]!==false).map(([,label])=>label).join(' · ');
}
function importWeather(copy){
  return copy.weatherHint?String(copy.weatherHint).split(' · ').filter(w=>Object.values(weatherLabels).includes(w)).join(' · '):publicWeather(copy.weather);
}
function publicStep(operation,required){
  if(typeof operation!=='string'||localPreparationOperation(operation)||!Object.hasOwn(operations,operation))return null;
  const [kind,label]=operations[operation];
  return {operation,kind,label,required};
}
export function discoveredRecipes(earned,placed,{includeVariants=false}={}){
  return earned.filter(id=>includeVariants||!id.includes('-')).map(lookupPlan).filter(plan=>plan&&
    (!placed||plan.discover.products.every(family=>placed.has(family)))).map(plan=>{
    const steps=plan.steps.map(({family,kind,operation,label,required})=>({family,kind,operation,label,required}));
    const families=new Set([...plan.discover.products,...steps.map(step=>step.family)]);
    const placedProducts=placed&&[...families].flatMap(family=>{
      const item=placed.get(family)?.[0];
      return item?[{family,key:item.k}]:[];
    });
    return {dexId:plan.id,name:plan.name,icon:dexStampIcon(plan.id),steps,...(placedProducts?{placedProducts}:{})};
  });
}
function sharedLabel(operation,label){
  if(operation==='light-dim')return '조명 밝기 조절';
  if(operation==='air-cool')return '에어컨 냉방';
  return label;
}
function sharedIcon(record){
  const icon=routineDisplayIcon(record);
  return icon?{icon}:{};
}
function sharedRoutineTitle(steps){
  return [...new Set(steps.map(step=>step.label).filter(Boolean))].slice(0,2).join(' · ');
}
function sharedActions(record,placedDevices){
  if(!placedDevices)return {};
  const previewActions=record.actions.flatMap(action=>{
    const item=action&&placedDevices.get(record.bindings[action.actionId]);
    const step=item&&publicStep(action.operation||action.actionId,action.required!==false);
    return step?[{...step,label:sharedLabel(step.operation,step.label),itemId:item.id,key:item.k}]:[];
  });
  return {previewActions};
}
export function publicRecipes(saves,{equippedOnly=false,placedDevices}={}){
  const homes=['lg-miniroom.state.thinq','lg-miniroom.state'].map(k=>JSON.parse(saves[k]||'{}'));
  const recipes=[];
  for(const r of homes.flatMap(home=>equippedOnly?(home.savedRoutines||[]).filter(r=>equippedRefs(home,'my').some(ref=>sameRoutine(ref,r))):home.savedRoutines||[])){
    if(!r||isPrototypeRecipe(r)||typeof r.templateId!=='string'||!Array.isArray(r.actions)||!r.bindings)continue;
    const card=lookupPlan(r.dexId||legacyCards[r.sceneId||r.templateId]);
    if(r.dexId&&!card)continue;
    if(card){
      const share=createHash('sha256').update(JSON.stringify([r.templateId,r.anchorId])).digest('hex');
      if(recipes.some(recipe=>recipe.share===share))continue;
      const c=r.condition||{};
      const weatherHint=publicWeather(c);
      recipes.push({share,...sharedIcon(r),...sharedActions(r,placedDevices),dexId:card.id,name:card.name,timeBand:periods.includes(c.band)?c.band:publicPeriod(c.time),weatherHint,
        steps:card.steps.map(({family,kind,operation,label,required})=>({family,kind,operation,label:sharedLabel(operation,label),required}))});
      continue;
    }
    const steps=[];
    for(const a of r.actions){
      if(!a||!Object.hasOwn(r.bindings,a.actionId)||!r.bindings[a.actionId])continue;
      const step=publicStep(a.operation||a.actionId,a.required!==false);
      if(step)steps.push({...step,label:sharedLabel(step.operation,step.label)});
    }
    if(!steps.length||(!r.custom&&!r.personal&&!r.importId))continue;
    const share=createHash('sha256').update(JSON.stringify([r.templateId,r.anchorId])).digest('hex');
    const weatherHint=publicWeather(r.condition);
    if(recipes.some(recipe=>recipe.share===share))continue;
    recipes.push({share,...sharedIcon(r),...sharedActions(r,placedDevices),...(r.personal===true?{personal:true}:{}),name:sharedRoutineTitle(steps),timeBand:periods.includes(r.condition?.band)?r.condition.band:publicPeriod(r.condition?.time),
      ...(weatherHint?{weatherHint}:{}),steps});
  }
  return recipes;
}

// Imports are independent snapshots. Old rows may contain the owner's private title.
const retiredImports=new Map([
  ['영화 보기',{id:'B03',ops:['tv-on','light-dim','curtain-close']}],
  ['쾌적한 방',{id:'B01',ops:['air-cool','air-clean']}],
  ['청소 시간',{id:'B15',ops:['robot-clean','air-clean']}],
  ['의류 관리',{id:null,ops:['wash-normal','style-refresh']}]
]);
function readImport(row){
  const copy=JSON.parse(row.recipe);
  const card=lookupPlan(copy.dexId||legacyCards[copy.sceneId]);
  if(copy.dexId&&!card)return null;
  if(card)return {id:row.id,sourceNickname:row.nickname,share:row.share,...sharedIcon(copy),dexId:card.id,name:card.name,timeBand:periods.includes(copy.timeBand)?copy.timeBand:'시간 제한 없음',
    weatherHint:importWeather(copy),
    steps:card.steps.map(({family,kind,operation,label,required})=>({family,kind,operation,label:sharedLabel(operation,label),required}))};
  if(copy.sceneId)return null;
  const preset=copy.personal!==true&&retiredImports.get(copy.name);
  const actions=copy.steps||[];
  const legacyId=preset&&actions.some(step=>step.operation===preset.ops[0])&&
    actions.every(step=>preset.ops.includes(step.operation))?preset.id:undefined;
  if(legacyId===null)return null;
  // Update named preset snapshots without exposing custom names from old copies.
  const weatherHint=importWeather(copy);
  const steps=actions.map(s=>{const step=publicStep(s.operation,s.required!==false);return step&&{...step,label:sharedLabel(step.operation,step.label)}}).filter(Boolean);
  if(!steps.length)return null;
  return {id:row.id,sourceNickname:row.nickname,share:row.share,...sharedIcon(copy),...(copy.personal===true?{personal:true}:{}),name:lookupPlan(legacyId)?.name||sharedRoutineTitle(steps),
    timeBand:periods.includes(copy.timeBand)||copy.timeBand==='시간 제한 없음'?copy.timeBand:'시간대 미공유',
    ...(weatherHint?{weatherHint}:{}),
    steps};
}
export function notes(db,owner,space){
  return db.prepare(`SELECT n.id,n.space,n.writer AS writerId,m.nickname,m.avatar,m.room_character AS character,m.frame_level AS frameLevel,m.tone,n.message,n.created FROM guest_notes n JOIN members m ON m.id=n.writer
    WHERE room_owner=? AND space=? ORDER BY n.id DESC LIMIT 50`).all(owner,space);
}
// Guestbook tab: both rooms in one list, each entry tagged with its room. My Room notes are only
// included when the viewer may open that room (the owner, or a public My Room).
// Each note carries its comments for this viewer. Only the note's writer and the room owner may comment.
// A private comment is visible to those two; everyone else gets a placeholder with no author or text.
export function allNotes(db,owner,includeMy,viewer=''){
  const rows=db.prepare(`SELECT n.id,n.space,n.writer AS writerId,m.nickname,m.avatar,m.room_character AS character,m.frame_level AS frameLevel,m.tone,n.message,n.created FROM guest_notes n JOIN members m ON m.id=n.writer
    WHERE room_owner=? AND (space='dream' OR ?) ORDER BY n.id DESC LIMIT 50`).all(owner,includeMy?1:0);
  if(!rows.length)return rows;
  const seen=db.prepare('SELECT last_comment FROM comment_reads WHERE viewer=? AND owner=?').get(viewer,owner)?.last_comment??0;
  const byNote=new Map(rows.map(row=>[row.id,[]]));
  for(const c of db.prepare(`SELECT c.id,c.note_id,c.writer AS writerId,m.nickname,m.avatar,c.message,c.private,c.created
      FROM note_comments c JOIN members m ON m.id=c.writer WHERE c.note_id IN (${rows.map(()=>'?').join()}) ORDER BY c.id`).all(...rows.map(row=>row.id)))
    byNote.get(c.note_id).push(c);
  for(const row of rows){
    const participant=viewer===owner||viewer===row.writerId;
    row.canComment=participant;
    row.comments=byNote.get(row.id).map(c=>{
      if(c.private&&!participant)return {id:c.id,private:true,hidden:true};
      return {id:c.id,writerId:c.writerId,nickname:c.nickname,avatar:c.avatar,message:c.message,private:!!c.private,created:c.created,
        canDelete:c.writerId===viewer||viewer===owner,isNew:participant&&c.writerId!==viewer&&c.id>seen};
    });
    row.newComments=row.comments.some(c=>c.isNew);
  }
  return rows;
}
// Remember the newest comment this viewer has seen in this guestbook. It cannot run ahead of real comments.
export function readComments(db,viewer,owner,last){
  const newest=db.prepare(`SELECT max(c.id) AS id FROM note_comments c JOIN guest_notes n ON n.id=c.note_id WHERE n.room_owner=?`).get(owner).id??0;
  db.prepare(`INSERT INTO comment_reads(viewer,owner,last_comment) VALUES(?,?,?) ON CONFLICT(viewer,owner)
    DO UPDATE SET last_comment=max(last_comment,excluded.last_comment)`).run(viewer,owner,Math.min(last,newest));
}
export function listImports(db,owner){
  return db.prepare('SELECT i.id,i.share,i.recipe,m.nickname FROM imports i LEFT JOIN members m ON m.id=i.source WHERE i.owner=? AND i.removed=0 ORDER BY i.id DESC').all(owner)
    .map(readImport).filter(Boolean);
}
