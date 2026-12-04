import {movieTemplate,applianceTemplates} from './public/routine-templates.mjs';
import {createHash} from 'node:crypto';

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
      share TEXT NOT NULL, recipe TEXT NOT NULL, UNIQUE(owner,source,share));`);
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

const templates=[movieTemplate,...applianceTemplates];
const titles=Object.fromEntries(templates.map(t=>[t.id,t.name]));
export const operations={
  'tv-on':['tv','TV 켜기'],'light-dim':['light','조명 30%'],'light-off':['light','조명 끄기'],'curtain-close':['curtain','커튼 닫기'],
  'air-cool':['air','에어컨 냉방'],'air-clean':['purifier','자동 청정'],'wash-normal':['washer','표준 세탁'],
  'style-refresh':['styler','의류 리프레시'],'robot-clean':['robot_vacuum','바닥 청소']
};
// Publish only catalog descriptions. The discovery source and personal configurations stay private.
export function discoveredRecipes(saves){
  return templates.filter(t=>['collection','my_room','example_room'].includes(saves['lg-miniroom.discovered.'+t.id]))
    .map(t=>({name:t.name,steps:t.actions.map(a=>({
      operation:a.actionId,label:operations[a.actionId][1],required:a.required
    }))}));
}
export function publicRecipes(saves){
  const home=JSON.parse(saves['lg-miniroom.state']||saves['lg-miniroom.state.thinq']||'{}');
  const recipes=[];
  for(const r of home.savedRoutines||[]){
    if(!r||typeof r.templateId!=='string'||!Array.isArray(r.actions)||!r.bindings)continue;
    const steps=[];
    for(const a of r.actions){
      const operation=a?.operation||a?.actionId;
      if(!Object.hasOwn(operations,operation)||!r.bindings[a.actionId])continue;
      steps.push({operation,required:a.required!==false,label:operations[operation][1]});
    }
    const name=r.custom?r.name:titles[r.templateId];
    if(!steps.length||typeof name!=='string')continue;
    // No private device ID, account display name, schedule or room-item ID leaves the owner's snapshot.
    const share=createHash('sha256').update(JSON.stringify([r.templateId,r.anchorId])).digest('hex');
    recipes.push({share,name:name.slice(0,32),steps});
  }
  return recipes;
}
export function notes(db,owner,space){
  return db.prepare(`SELECT n.id,n.space,n.writer AS writerId,m.nickname,m.avatar,m.room_character AS character,m.frame_level AS frameLevel,n.message,n.created FROM guest_notes n JOIN members m ON m.id=n.writer
    WHERE room_owner=? AND space=? ORDER BY n.id DESC LIMIT 50`).all(owner,space);
}
// Guestbook tab: both rooms in one list, each entry tagged with its room. My Room notes are only
// included when the viewer may open that room (the owner, or a public My Room).
// Each note carries its comments for this viewer. Only the note's writer and the room owner may comment.
// A private comment is visible to those two; everyone else gets a placeholder with no author or text.
export function allNotes(db,owner,includeMy,viewer=''){
  const rows=db.prepare(`SELECT n.id,n.space,n.writer AS writerId,m.nickname,m.avatar,m.room_character AS character,m.frame_level AS frameLevel,n.message,n.created FROM guest_notes n JOIN members m ON m.id=n.writer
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
  return db.prepare('SELECT id,recipe FROM imports WHERE owner=? ORDER BY id DESC').all(owner)
    .map(r=>({id:r.id,...JSON.parse(r.recipe)}));
}
